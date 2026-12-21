import fs from 'node:fs';
import { initialPasswordFile } from '../paths';
import express from 'express';
import QRCode from 'qrcode';
import { hashPasswordAsync, MIN_PASSWORD_LENGTH, digestToken } from '../lib/auth';
import { clearSession, issueSession, requireSession } from '../services/session';
import { verifiedHash } from '../services/credentials';
import { z } from 'zod';
import { SlidingWindowRateLimiter } from '../lib/rateLimit';
import type { SocketContext } from '../socket/context';

export function createAuthRouter(
  ctx: SocketContext,
  authLimiter: SlidingWindowRateLimiter
): express.Router {
  const router = express.Router();
  const { db, io, presence } = ctx;

  function disconnectOtherSessions(userId: string, token: string) {
    for (const id of presence.getSocketsForUser(userId)) {
      const socket = io.sockets.sockets.get(id);
      if (socket && socket.data.sessionId !== digestToken(token)) socket.disconnect(true);
    }
  }

  const ipLimiter = new SlidingWindowRateLimiter(60000, 40);
  const credentials = z.object({
    loginId: z.string().max(80).optional(),
    displayName: z.string().max(80).optional(),
    inviteCode: z.string().max(100).optional(),
    rememberMe: z.boolean().optional(),
    password: z.string().max(4096).optional(),
    currentPassword: z.string().max(4096).optional(),
    newPassword: z.string().max(4096).optional(),
    code: z.string().max(20).optional(),
    totpCode: z.string().max(20).optional(),
  });
  router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'POST') {
      if (req.path !== '/logout' && !ipLimiter.consume(String(req.ip))) {
        res.status(429).json({ error: 'しばらく待ってから再試行してください。' });
        return;
      }
      const body = credentials.safeParse(req.body ?? {});
      if (!body.success) {
        res.status(400).json({ error: '入力内容が不正です。' });
        return;
      }
      req.body = body.data;
    }
    next();
  });

  router.get('/policy', (_req, res) => {
    res.json({ registrationMode: db.auth.getRegistrationMode() });
  });

  router.post('/register', async (req, res) => {
    const { loginId = '', password = '', displayName = '', inviteCode } = req.body ?? {};
    if (password.length < MIN_PASSWORD_LENGTH || db.auth.getRegistrationMode() === 'closed') {
      res.status(400).json({ error: '新規登録停止中、またはパスワードが12文字未満です。' });
      return;
    }
    if (!authLimiter.consume(`register:${req.ip}`)) {
      res.status(429).json({
        error: '短時間に登録試行が集中しています。しばらく待ってから再度お試しください。',
      });
      return;
    }

    const hashed = await hashPasswordAsync(password);
    const result = db.transaction(() =>
      db.auth.registerUser(
        String(loginId),
        hashed,
        String(displayName),
        typeof inviteCode === 'string' ? inviteCode : undefined
      )
    );
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json({
      token: issueSession(res, result.token, req.body.rememberMe === true),
      user: result.user,
    });
  });

  router.post('/login', async (req, res) => {
    const { loginId = '', password = '', totpCode } = req.body ?? {};
    const rateKey = `login:${req.ip}:${String(loginId).trim().toLowerCase()}`;
    if (!authLimiter.consume(rateKey)) {
      res.status(429).json({
        error: '短時間にログイン試行が集中しています。しばらく待ってから再度お試しください。',
      });
      return;
    }

    const result = db.auth.loginUser(
      String(loginId),
      await verifiedHash(db, 'login_id', loginId.trim(), password),
      typeof totpCode === 'string' ? totpCode : undefined
    );
    if (!result.ok) {
      res.status(401).json({ error: result.error });
      return;
    }
    if (result.requiresTotp) {
      res.json({ requiresTotp: true });
      return;
    }
    res.json({
      requiresTotp: false,
      token: issueSession(res, result.token, req.body.rememberMe === true),
      user: result.user,
    });
  });

  router.get('/me', requireSession(db, 'account'), async (_req, res) => {
    const user = res.locals.user;
    res.json({ user });
  });

  router.post('/totp/setup', requireSession(db, 'totp'), async (_req, res) => {
    const user = res.locals.user;

    const setup = db.auth.beginTotpSetup(user.id);
    if (!setup.ok) {
      res.status(400).json({ error: setup.error });
      return;
    }

    try {
      const qrDataUrl = await QRCode.toDataURL(setup.otpauthUri, {
        width: 220,
        margin: 2,
        color: { dark: '#111827', light: '#ffffff' },
      });
      res.json({
        secret: setup.secret,
        otpauthUri: setup.otpauthUri,
        qrDataUrl,
      });
    } catch {
      res.status(500).json({ error: 'QRコードの生成に失敗しました。' });
    }
  });

  router.post('/totp/enable', requireSession(db, 'totp'), async (req, res) => {
    const user = res.locals.user;

    const { code = '' } = req.body ?? {};
    const result = db.transaction(() => {
      const enabled = db.auth.enableTotp(user.id, String(code));
      // 登録前にパスワードだけで発行された別セッションには権限を引き継がせない。
      if (enabled.ok) db.auth.revokeOtherSessions(user.id, res.locals.token);
      return enabled;
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    disconnectOtherSessions(user.id, res.locals.token);
    ctx.syncUpdatedUserToSockets(result.user);
    res.json({ ok: true, user: result.user });
  });

  router.post('/totp/disable', requireSession(db), async (req, res) => {
    const user = res.locals.user;

    const { password = '', code = '' } = req.body ?? {};
    const checked = await verifiedHash(db, 'id', user.id, password);
    if (!db.auth.getUserByToken(res.locals.token)) {
      res.sendStatus(401);
      return;
    }
    const result = db.auth.disableTotp(user.id, checked, String(code));
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    ctx.syncUpdatedUserToSockets(result.user);
    res.json({ ok: true, user: result.user });
  });

  router.post('/reset-password-totp', async (req, res) => {
    const { loginId = '', totpCode = '', newPassword = '' } = req.body ?? {};
    const rateKey = `reset:${req.ip}:${String(loginId).trim().toLowerCase()}`;
    if (!authLimiter.consume(rateKey)) {
      res.status(429).json({
        error: '短時間にリセット試行が集中しています。しばらく待ってから再度お試しください。',
      });
      return;
    }

    const nextHash = await hashPasswordAsync(newPassword);
    const result = db.transaction(() =>
      db.auth.resetPasswordWithTotp(
        String(loginId),
        String(totpCode),
        String(newPassword),
        nextHash
      )
    );
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    for (const sockId of presence.getSocketsForUser(result.userId)) {
      io.sockets.sockets.get(sockId)?.disconnect(true);
    }

    res.json({ ok: true });
  });

  router.post('/change-password', requireSession(db, 'account'), async (req, res) => {
    const user = res.locals.user;

    const { currentPassword = '', newPassword = '' } = req.body ?? {};
    if (currentPassword === newPassword) {
      res.status(400).json({ error: '現在と異なるパスワードを指定してください。' });
      return;
    }
    const checked = await verifiedHash(db, 'id', user.id, currentPassword);
    if (!checked) {
      res.status(400).json({ error: '現在のパスワードが正しくありません。' });
      return;
    }
    const hash = await hashPasswordAsync(newPassword);
    if (!db.auth.getUserByToken(res.locals.token)) {
      res.sendStatus(401);
      return;
    }
    const result = db.transaction(() => {
      const changed = db.auth.changePassword(user.id, checked, newPassword, hash);
      if (changed.ok) db.auth.revokeOtherSessions(user.id, res.locals.token);
      return changed;
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    if (user.mustChangePassword && user.loginId === ctx.config.initialAdmin?.loginId) {
      try {
        if (
          fs.existsSync(initialPasswordFile) &&
          fs.readFileSync(initialPasswordFile, 'utf8').trim() === currentPassword
        )
          fs.unlinkSync(initialPasswordFile);
      } catch {
        console.warn('変更済みの仮パスワードファイルを削除してください。');
      }
    }
    disconnectOtherSessions(user.id, res.locals.token);
    ctx.syncUpdatedUserToSockets(result.user);
    res.json({ ok: true, user: result.user });
  });

  router.post('/logout', requireSession(db, 'account'), (_req, res) => {
    const token = res.locals.token;
    db.auth.deleteSession(token);
    clearSession(res);
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.sessionId === digestToken(token)) socket.disconnect(true);
    }
    res.json({ ok: true });
  });

  router.post('/delete-account', requireSession(db), async (req, res) => {
    const user = res.locals.user;

    const { password = '' } = req.body ?? {};
    const checked = await verifiedHash(db, 'id', user.id, password);
    if (!db.auth.getUserByToken(res.locals.token)) {
      res.sendStatus(401);
      return;
    }
    if (db.users.getUserById(user.id)?.role === 'admin' && db.users.countActiveAdmins() === 1) {
      res.status(400).json({ error: '先に別の管理者を指定してください。' });
      return;
    }
    const result = db.transaction(() => db.auth.deleteAccount(user.id, checked));
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    clearSession(res);
    for (const socketId of presence.getSocketsForUser(user.id)) {
      io.sockets.sockets.get(socketId)?.disconnect(true);
    }

    for (const dmRoomId of result.deletedDmRoomIds) {
      const displacedSocketIds = presence.getSocketsInRoom(dmRoomId);
      for (const displacedId of displacedSocketIds) {
        presence.clearSocketRoom(displacedId);
        const displacedSocket = io.sockets.sockets.get(displacedId);
        if (displacedSocket) {
          displacedSocket.leave(dmRoomId);
          displacedSocket.emit('room:deleted', {
            deletedRoomId: dmRoomId,
            deletedRoomName: `${result.deletedDisplayName} さんとのDM`,
          });
        }
      }
    }

    for (const relatedUserId of result.relatedUserIds) {
      ctx.emitFriendsUpdatedForUser(relatedUserId);
      ctx.emitDmsUpdatedForUser(relatedUserId);
      ctx.emitRoomsUpdatedForUser(relatedUserId);
    }

    res.json({ ok: true });
  });

  return router;
}
