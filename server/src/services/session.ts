import { requiresAdminTotp } from '../../../shared/types';
import type { RequestHandler, Response } from 'express';
import type { ChatDatabase } from '../db';
import { digestToken, extractBearerToken } from '../lib/auth';

import { config } from '../runtimeConfig';
const secure = process.env.COOKIE_SECURE === 'true' || config.clientOrigin.startsWith('https://');
export const cookieName = secure ? '__Host-calconne' : 'calconne';
const options = { secure, httpOnly: true, sameSite: 'strict' as const, path: '/' };

// Web Storage には照合用の値だけを返す。Cookie と両方そろった場合だけ認証する。
export function issueSession(
  res: Response,
  token: string,
  remember: boolean,
  name = cookieName
): string {
  res.cookie(name, token, { ...options, ...(remember ? { maxAge: 30 * 86400000 } : {}) });
  return digestToken('client:' + token);
}

export function clearSession(res: Response, name = cookieName) {
  res.clearCookie(name, options);
}

export function sessionToken(cookie: string | undefined, proof: unknown, name = cookieName) {
  const value = cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(name + '='))
    ?.slice(name.length + 1);
  return value && /^[0-9a-f]{64}$/.test(value) && proof === digestToken('client:' + value)
    ? value
    : null;
}

export function requireSession(
  db: ChatDatabase,
  access: 'full' | 'account' | 'totp' = 'full'
): RequestHandler {
  return (req, res, next) => {
    const token = sessionToken(req.headers.cookie, extractBearerToken(req.headers.authorization));
    const user = token && db.auth.getUserByToken(token);
    if (!user) {
      res.status(401).json({ error: '再ログインしてください。' });
      return;
    }
    if (user.mustChangePassword && access !== 'account') {
      res.status(403).json({ error: '先にパスワードを変更してください。' });
      return;
    }
    if (access === 'full' && requiresAdminTotp(user)) {
      res.status(403).json({ error: '管理者は二段階認証の設定が必要です。' });
      return;
    }
    res.locals.user = user;
    res.locals.token = token;
    next();
  };
}
