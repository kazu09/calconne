import { randomBytes } from 'node:crypto';

import fs from 'node:fs';
import { createAuditRouter } from './routes/auditRoutes';
import { auditSetupFile, initialPasswordFile } from './paths';
import cors from 'cors';
import express from 'express';
import http from 'node:http';
import { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '../../shared/types';
import { config } from './runtimeConfig';
import { ChatDatabase } from './db';
import { SlidingWindowRateLimiter } from './lib/rateLimit';
import {
  cleanupOrphanUploadFiles,
  ensureUploadsDir,
  removeUploadedImageIfExists,
} from './lib/uploads';
import { createAuthRouter } from './routes/authRoutes';
import { createUploadRouter } from './routes/uploadRoutes';
import { attachSocketServer } from './socket';
import { SocketContext, type SocketData } from './socket/context';
import { PresenceStore } from './socket/presenceStore';
import { TypingStore } from './socket/typingStore';

const IMAGE_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const ORPHAN_UPLOAD_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const TYPING_EXPIRE_MS = 5000;

process.umask(0o077);
ensureUploadsDir();

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; connect-src 'self'; img-src 'self' blob: data:; font-src 'self' https://fonts.gstatic.com data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; frame-ancestors 'none'; object-src 'none'; base-uri 'self'"
  );
  if (req.headers.origin && req.headers.origin !== config.clientOrigin) {
    res.sendStatus(403);
    return;
  }
  next();
});
app.use(cors({ origin: config.clientOrigin, credentials: true }));
app.use('/api/auth', express.json({ limit: '32kb' }));

const server = http.createServer(app);
const io = new Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>(server, {
  maxHttpBufferSize: 65536,
  allowRequest: (req, done) =>
    done(null, !req.headers.origin || req.headers.origin === config.clientOrigin),
  cors: {
    credentials: true,
    origin: config.clientOrigin,
    methods: ['GET', 'POST'],
  },
});

const db = new ChatDatabase();
db.auth.initRegistrationPolicy({
  registrationMode: config.registrationMode,
  registrationInviteCode: config.registrationInviteCode,
});

if (!db.users.countActiveAdmins()) {
  if (!config.initialAdmin) throw Error('initialAdmin が必要です。');
  const password = process.env.INITIAL_ADMIN_PASSWORD || randomBytes(24).toString('base64url');
  const file = initialPasswordFile;
  if (password.length < 12 || password.length > 4096)
    throw Error('初期パスワードは12〜4096文字で設定してください。');
  if (!process.env.INITIAL_ADMIN_PASSWORD)
    fs.writeFileSync(file, password + '\n', { mode: 0o600, flag: 'wx' });
  const admin = db.users.bootstrapInitialAdmin({ ...config.initialAdmin, password });
  if (admin.status !== 'created') {
    if (!process.env.INITIAL_ADMIN_PASSWORD) fs.unlinkSync(file);
    throw Error(admin.status === 'error' ? admin.error : '初期管理者を作成できません。');
  }
  console.log(
    '[Admin]',
    admin.loginId,
    process.env.INITIAL_ADMIN_PASSWORD
      ? '環境変数から作成'
      : file + ' に仮パスワードを保存しました。変更後に削除してください。'
  );
}

if (db.audit.bootstrap(auditSetupFile))
  console.log(
    '[監査] 初期設定情報を作成しました。監査担当者だけに渡してください。',
    auditSetupFile
  );
function runImageCleanup(): void {
  const { expiredImageUrls } = db.messages.cleanupExpiredImages(config.imageRetentionDays);
  for (const url of expiredImageUrls) {
    removeUploadedImageIfExists(url);
  }
  const orphanRemoved = cleanupOrphanUploadFiles(
    db.messages.listReferencedImageUrls(),
    ORPHAN_UPLOAD_MAX_AGE_MS
  );
  if (expiredImageUrls.length > 0 || orphanRemoved > 0) {
    console.log(
      `[Uploads Cleanup] 期限切れ画像 ${expiredImageUrls.length}件・孤立ファイル ${orphanRemoved}件を削除しました（保存期間: ${config.imageRetentionDays}日）`
    );
  }
}

runImageCleanup();
setInterval(runImageCleanup, IMAGE_CLEANUP_INTERVAL_MS).unref();

const presence = new PresenceStore();
const typing = new TypingStore(TYPING_EXPIRE_MS, (payload) => {
  io.to(payload.roomId).emit('room:typing', payload);
});
const friendRequestLimiter = new SlidingWindowRateLimiter(60_000, 5);
const authLimiter = new SlidingWindowRateLimiter(5 * 60_000, 10);

const socketContext = new SocketContext(io, db, presence, typing, config, friendRequestLimiter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});
app.use('/api/auth', createAuthRouter(socketContext, authLimiter));
app.use('/api/audit', createAuditRouter(db));
app.use('/api/uploads', createUploadRouter(db));

if (process.env.CLIENT_DIST) app.use(express.static(process.env.CLIENT_DIST));
attachSocketServer(socketContext);

app.use(((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status === 413 ? 413 : err.status === 400 ? 400 : 500;
  if (status === 500) console.error('HTTP処理エラー', err.name);
  res.status(status).json({ error: 'リクエストを処理できませんでした。' });
}) as express.ErrorRequestHandler);
server.listen(config.port, process.env.HOST || '127.0.0.1', () => {
  const address = server.address();
  if (process.env.CLIENT_DIST) console.log('CalConne', config.clientOrigin);
  console.log(
    `サーバーがポート ${typeof address === 'object' ? address?.port : config.port} で起動しました。`
  );
});
