import QRCode from 'qrcode';
import { buildOtpAuthUri } from '../lib/totp';
import { Router, json } from 'express';
import { existsSync, unlinkSync } from 'node:fs';
import { z } from 'zod';
import type { ChatDatabase } from '../db';
import { extractBearerToken, MIN_PASSWORD_LENGTH } from '../lib/auth';
import { SlidingWindowRateLimiter } from '../lib/rateLimit';
import {
  issueSession,
  clearSession,
  requireSession,
  sessionToken,
  cookieName,
} from '../services/session';
import { auditSetupFile } from '../paths';

const auditorCookie = cookieName + '-audit';
const otp = z
  .string()
  .trim()
  .regex(/^\d{6}$/);
const password = z.string().min(MIN_PASSWORD_LENGTH).max(4096);
const setup = z.strictObject({
  password,
  secret: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z2-7]{32}$/),
});
const login = z.strictObject({ password, totp: otp, newPassword: password.optional() });
const reset = z.strictObject({
  code: z.string().trim().min(1).max(100),
  totp: otp,
  newPassword: password,
});
const identification = z.strictObject({
  reportId: z.string().uuid(),
  reason: z.string().trim().min(1).max(500),
});

export function createAuditRouter(db: ChatDatabase) {
  const router = Router();
  const limiter = new SlidingWindowRateLimiter(300000, 10);
  router.use(json({ limit: '24kb' }));
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  router.use('/admin', requireSession(db), (_req, res, next) => {
    if (res.locals.user.role !== 'admin') {
      res.sendStatus(403);
      return;
    }
    next();
  });
  router.get('/admin/reports', (_req, res) => {
    res.json(db.audit.reports(res.locals.user.id));
  });
  router.post('/admin/recovery', (_req, res) => {
    if (!limiter.consume('issue:' + res.locals.user.id)) {
      res.sendStatus(429);
      return;
    }
    const code = db.audit.issueRecovery();
    if (!code) {
      res.status(409).json({ error: '監査担当者の初期設定が必要です。' });
      return;
    }
    res.json(code);
  });
  router.post('/setup', async (req, res) => {
    if (!limiter.consume('login:' + req.ip)) {
      res.sendStatus(429);
      return;
    }
    const data = setup.safeParse(req.body);
    if (!data.success || !(await db.audit.verifySetup(data.data.password, data.data.secret))) {
      res
        .status(401)
        .json({
          error:
            '初回設定ができません。仮パスワードとシークレットキーをご確認ください。設定済みの場合は監査ログインを選んでください。',
        });
      return;
    }
    // 初回設定の案内だけを返す。認証コードを確認するまでセッションは発行しない。
    const qrDataUrl = await QRCode.toDataURL(buildOtpAuthUri('監査用', data.data.secret), {
      width: 240,
      margin: 4,
    });
    res.json({ qrDataUrl });
  });
  router.post('/login', async (req, res) => {
    if (!limiter.consume('login:' + req.ip)) {
      res.sendStatus(429);
      return;
    }
    const data = login.safeParse(req.body);
    const result =
      data.success &&
      (await db.audit.login(data.data.password, data.data.totp, data.data.newPassword));
    if (!result) {
      res
        .status(401)
        .json({ error: '監査パスワード・新しい認証コード・初回設定をご確認ください。' });
      return;
    }
    if (result.first && existsSync(auditSetupFile)) {
      try {
        unlinkSync(auditSetupFile);
      } catch {
        console.warn('監査用初期設定ファイルを削除してください。');
      }
    }
    res.json({ token: issueSession(res, result.token, false, auditorCookie) });
  });
  router.post('/recover', async (req, res) => {
    if (!limiter.consume('recover:' + req.ip)) {
      res.sendStatus(429);
      return;
    }
    const data = reset.safeParse(req.body);
    if (
      !data.success ||
      !(await db.audit.recover(data.data.code, data.data.totp, data.data.newPassword))
    ) {
      res
        .status(400)
        .json({ error: '復旧できません。コード・有効期限・パスワードをご確認ください。' });
      return;
    }
    clearSession(res, auditorCookie);
    res.json({ ok: true });
  });
  router.use((req, res, next) => {
    const token = sessionToken(
      req.headers.cookie,
      extractBearerToken(req.headers.authorization),
      auditorCookie
    );
    if (!token || !db.audit.authenticated(token)) {
      res.sendStatus(401);
      return;
    }
    next();
  });
  router.post('/logout', (_req, res) => {
    db.audit.logout();
    clearSession(res, auditorCookie);
    res.json({ ok: true });
  });
  router.get('/reports', (_req, res) => {
    res.json(db.audit.reports());
  });
  router.post('/identify', (req, res) => {
    const data = identification.safeParse(req.body);
    if (!data.success) {
      res.status(400).json({ error: '対象と理由を入力してください。' });
      return;
    }
    const author = db.transaction(() => db.audit.identify(data.data.reportId, data.data.reason));
    if (!author) {
      res.sendStatus(404);
      return;
    }
    res.json(author);
  });
  return router;
}
