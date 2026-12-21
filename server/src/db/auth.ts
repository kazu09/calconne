import { SESSION_TTL_DAYS, createRandomOrgInviteCode, UserRow, PublicUserRow } from './models';

import { randomUUID, timingSafeEqual } from 'node:crypto';

import { DatabaseSync } from 'node:sqlite';
import {
  createSessionToken,
  LOGIN_ID_PATTERN,
  MAX_DISPLAY_NAME_LENGTH,
  MIN_PASSWORD_LENGTH,
  digestToken,
} from '../lib/auth';
import { buildOtpAuthUri, generateTotpSecret, verifyTotpCode } from '../lib/totp';

import {
  type AdminRegistrationPolicy,
  type AuthUser,
  type AvatarColor,
  type RegistrationMode,
  type UserRole,
} from '../../../shared/types';

import type { UsersRepository } from './users';
import type { FriendsRepository } from './friends';
export class AuthRepository {
  constructor(
    private readonly db: DatabaseSync,
    private readonly users: UsersRepository,
    private readonly friends: FriendsRepository
  ) {}
  passwordHash(by: 'id' | 'login_id', value: string): string | undefined {
    return this.db.prepare('SELECT password_hash FROM users WHERE ' + by + ' = ?').get(value)
      ?.password_hash as string | undefined;
  }

  revokeOtherSessions(userId: string, token: string) {
    this.db
      .prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?')
      .run(userId, digestToken(token));
  }

  private getSetting(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
      { value: string } | undefined;
    return row ? row.value : null;
  }

  private setSetting(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run(key, value, new Date().toISOString());
  }

  initRegistrationPolicy(defaults: {
    registrationMode: RegistrationMode;
    registrationInviteCode?: string | null;
  }): void {
    if (!this.getSetting('registration_mode')) {
      this.setSetting('registration_mode', defaults.registrationMode);
    }
    if (!this.getSetting('registration_invite_code')) {
      const code =
        defaults.registrationInviteCode && defaults.registrationInviteCode.trim()
          ? defaults.registrationInviteCode.trim().toUpperCase()
          : createRandomOrgInviteCode();
      this.setSetting('registration_invite_code', code);
    }
  }

  getRegistrationMode(): RegistrationMode {
    const val = this.getSetting('registration_mode');
    if (val === 'invite' || val === 'open') {
      return val;
    }
    return 'closed';
  }

  getAdminRegistrationPolicy(): AdminRegistrationPolicy {
    let inviteCode = this.getSetting('registration_invite_code');
    if (!inviteCode) {
      inviteCode = createRandomOrgInviteCode();
      this.setSetting('registration_invite_code', inviteCode);
    }
    return {
      registrationMode: this.getRegistrationMode(),
      registrationInviteCode: inviteCode,
    };
  }

  updateRegistrationPolicy(
    adminUser: AuthUser,
    patch: { registrationMode?: RegistrationMode; regenerateInviteCode?: boolean }
  ): { ok: true; policy: AdminRegistrationPolicy } | { ok: false; error: string } {
    if (adminUser.role !== 'admin') {
      return { ok: false, error: '管理者権限が必要です。' };
    }
    if (patch.registrationMode !== undefined) {
      if (
        patch.registrationMode !== 'open' &&
        patch.registrationMode !== 'invite' &&
        patch.registrationMode !== 'closed'
      ) {
        return { ok: false, error: '不正な登録モード指定です。' };
      }
      this.setSetting('registration_mode', patch.registrationMode);
    }
    if (patch.regenerateInviteCode) {
      this.setSetting('registration_invite_code', createRandomOrgInviteCode());
    }
    return {
      ok: true,
      policy: this.getAdminRegistrationPolicy(),
    };
  }

  registerUser(
    rawLoginId: string,
    passwordHash: string,
    rawDisplayName: string,
    rawInviteCode?: string
  ): { ok: true; token: string; user: AuthUser } | { ok: false; error: string } {
    const mode = this.getRegistrationMode();
    if (mode === 'closed') {
      return {
        ok: false,
        error: '現在、新規登録は停止されています。管理者にアカウント発行をご依頼ください。',
      };
    }
    if (mode === 'invite') {
      const provided = (rawInviteCode ?? '').trim().toUpperCase();
      const expected = this.getAdminRegistrationPolicy().registrationInviteCode.toUpperCase();
      const providedBuf = Buffer.from(provided, 'utf-8');
      const expectedBuf = Buffer.from(expected, 'utf-8');
      const matches =
        providedBuf.length === expectedBuf.length && timingSafeEqual(providedBuf, expectedBuf);
      if (!provided || !matches) {
        return {
          ok: false,
          error: '企業・組織の招待コードが正しくありません。管理者にご確認ください。',
        };
      }
    }

    const loginId = rawLoginId.trim();
    const displayName = rawDisplayName.trim();

    if (!LOGIN_ID_PATTERN.test(loginId)) {
      return {
        ok: false,
        error: 'ユーザーIDは3〜20文字の半角英数字・記号（_ -）で入力してください。',
      };
    }
    if (!displayName || displayName.length > MAX_DISPLAY_NAME_LENGTH) {
      return {
        ok: false,
        error: `表示名は1〜${MAX_DISPLAY_NAME_LENGTH}文字で入力してください。`,
      };
    }

    const existing = this.db.prepare('SELECT id FROM users WHERE login_id = ?').get(loginId);
    if (existing) {
      return { ok: false, error: 'このユーザーIDはすでに使われています。' };
    }

    const userId = randomUUID();
    const now = new Date().toISOString();

    const avatarColor: AvatarColor = 'amber';
    const friendCode = this.users.generateUniqueFriendCode();
    const role: UserRole = 'user';

    this.db
      .prepare(
        `INSERT INTO users
           (id, login_id, display_name, avatar_color, role, friend_code, allow_id_friend_request, is_banned, must_change_password, password_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?)`
      )
      .run(userId, loginId, displayName, avatarColor, role, friendCode, passwordHash, now);

    const token = this.createSession(userId);
    return {
      ok: true,
      token,
      user: {
        id: userId,
        loginId,
        displayName,
        avatarColor,
        theme: 'yellow',
        role,
        friendCode,
        allowIdFriendRequest: false,
        totpEnabled: false,
        mustChangePassword: false,
      },
    };
  }

  loginUser(
    rawLoginId: string,
    verifiedPasswordHash: string,
    rawTotpCode?: string
  ):
    | { ok: true; requiresTotp: true }
    | { ok: true; requiresTotp: false; token: string; user: AuthUser }
    | { ok: false; error: string } {
    const loginId = rawLoginId.trim();
    if (!loginId) {
      return { ok: false, error: 'ユーザーIDとパスワードを入力してください。' };
    }

    const row = this.db
      .prepare(
        `SELECT id, login_id, display_name, avatar_color, theme, role, friend_code,
                allow_id_friend_request, is_banned, totp_enabled, must_change_password,
                totp_secret, totp_last_used_step, password_hash
         FROM users WHERE login_id = ?`
      )
      .get(loginId) as UserRow | undefined;

    if (!row || verifiedPasswordHash !== row.password_hash) {
      return { ok: false, error: 'ユーザーIDまたはパスワードが正しくありません。' };
    }

    if (row.is_banned === 1) {
      return { ok: false, error: 'このアカウントは管理者により利用停止されています。' };
    }

    if (row.totp_enabled === 1 && row.totp_secret) {
      const code = (rawTotpCode ?? '').trim();
      if (!code) {
        return { ok: true, requiresTotp: true };
      }
      const verified = verifyTotpCode(row.totp_secret, code, {
        lastUsedStep: row.totp_last_used_step,
      });
      if (!verified.valid) {
        return {
          ok: false,
          error: '認証コードが正しくないか、すでに使用済み・有効期限切れです。',
        };
      }
      this.db
        .prepare('UPDATE users SET totp_last_used_step = ? WHERE id = ?')
        .run(verified.step, row.id);
    }

    const token = this.createSession(row.id);
    return {
      ok: true,
      requiresTotp: false,
      token,
      user: this.users.mapRowToAuthUser(row),
    };
  }

  // ===== TOTP 二要素認証 & パスワード自己リセット =====

  beginTotpSetup(
    userId: string
  ): { ok: true; secret: string; otpauthUri: string } | { ok: false; error: string } {
    const user = this.users.getUserById(userId);
    if (!user) {
      return { ok: false, error: 'ユーザーが見つかりません。' };
    }
    if (user.totpEnabled) {
      return { ok: false, error: '二要素認証はすでに有効になっています。' };
    }

    const secret = generateTotpSecret();
    this.db.prepare('UPDATE users SET totp_pending_secret = ? WHERE id = ?').run(secret, userId);

    return {
      ok: true,
      secret,
      otpauthUri: buildOtpAuthUri(user.loginId, secret),
    };
  }

  enableTotp(
    userId: string,
    rawCode: string
  ): { ok: true; user: AuthUser } | { ok: false; error: string } {
    const row = this.db
      .prepare(
        `SELECT id, login_id, display_name, avatar_color, theme, role, friend_code,
                allow_id_friend_request, is_banned, totp_enabled, must_change_password,
                totp_pending_secret
         FROM users WHERE id = ?`
      )
      .get(userId) as (PublicUserRow & { totp_pending_secret: string | null }) | undefined;

    if (!row) {
      return { ok: false, error: 'ユーザーが見つかりません。' };
    }
    if (!row.totp_pending_secret) {
      return {
        ok: false,
        error: '先にQRコードを発行してから6桁の認証コードを入力してください。',
      };
    }

    const verified = verifyTotpCode(row.totp_pending_secret, rawCode);
    if (!verified.valid) {
      return {
        ok: false,
        error:
          '6桁の認証コードが正しくありません。アプリに表示されている最新のコードを入力してください。',
      };
    }

    this.db
      .prepare(
        `UPDATE users
         SET totp_secret = ?, totp_pending_secret = NULL, totp_enabled = 1, totp_last_used_step = ?
         WHERE id = ?`
      )
      .run(row.totp_pending_secret, verified.step, userId);

    return {
      ok: true,
      user: this.users.mapRowToAuthUser({ ...row, totp_enabled: 1 }),
    };
  }

  disableTotp(
    userId: string,
    verifiedPasswordHash: string,
    rawCode: string
  ): { ok: true; user: AuthUser } | { ok: false; error: string } {
    const row = this.db
      .prepare(
        `SELECT id, login_id, display_name, avatar_color, theme, role, friend_code,
                allow_id_friend_request, is_banned, totp_enabled, must_change_password,
                totp_secret, totp_last_used_step, password_hash
         FROM users WHERE id = ?`
      )
      .get(userId) as UserRow | undefined;

    if (!row) {
      return { ok: false, error: 'ユーザーが見つかりません。' };
    }
    if (row.role === 'admin') return { ok: false, error: '管理者の二段階認証は解除できません。' };
    if (row.totp_enabled !== 1 || !row.totp_secret) {
      return { ok: false, error: '二要素認証は有効になっていません。' };
    }
    if (!verifiedPasswordHash || verifiedPasswordHash !== row.password_hash) {
      return { ok: false, error: '現在のパスワードが正しくありません。' };
    }

    const verified = verifyTotpCode(row.totp_secret, rawCode, {
      lastUsedStep: row.totp_last_used_step,
    });
    if (!verified.valid) {
      return {
        ok: false,
        error: '認証コードが正しくないか、すでに使用済みです。',
      };
    }

    this.db
      .prepare(
        `UPDATE users
         SET totp_secret = NULL, totp_pending_secret = NULL, totp_enabled = 0, totp_last_used_step = NULL
         WHERE id = ?`
      )
      .run(userId);

    return {
      ok: true,
      user: this.users.mapRowToAuthUser({ ...row, totp_enabled: 0 }),
    };
  }

  resetPasswordWithTotp(
    rawLoginId: string,
    rawCode: string,
    newPassword: string,
    nextHash: string
  ): { ok: true; userId: string } | { ok: false; error: string } {
    const loginId = rawLoginId.trim().replace(/^@/, '');
    if (!loginId || !rawCode.trim()) {
      return { ok: false, error: 'ユーザーIDと6桁の認証コードを入力してください。' };
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      return {
        ok: false,
        error: `新しいパスワードは${MIN_PASSWORD_LENGTH}文字以上で入力してください。`,
      };
    }

    const genericError =
      'ユーザーIDまたは認証コードが正しくありません（認証アプリ未登録の場合は管理者にお問い合わせください）。';

    const row = this.db
      .prepare(
        `SELECT id, is_banned, totp_enabled, totp_secret, totp_last_used_step
         FROM users WHERE login_id = ?`
      )
      .get(loginId) as
      | {
          id: string;
          is_banned: number;
          totp_enabled: number;
          totp_secret: string | null;
          totp_last_used_step: number | null;
        }
      | undefined;

    if (!row || row.is_banned === 1 || row.totp_enabled !== 1 || !row.totp_secret) {
      return { ok: false, error: genericError };
    }

    const verified = verifyTotpCode(row.totp_secret, rawCode, {
      lastUsedStep: row.totp_last_used_step,
    });
    if (!verified.valid) {
      return { ok: false, error: genericError };
    }

    this.db
      .prepare(
        `UPDATE users
         SET password_hash = ?, totp_last_used_step = ?, must_change_password = 0
         WHERE id = ?`
      )
      .run(nextHash, verified.step, row.id);

    // 既存セッションをすべて無効化
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.id);

    return { ok: true, userId: row.id };
  }

  changePassword(
    userId: string,
    verifiedCurrentHash: string,
    newPassword: string,
    nextHash: string
  ): { ok: true; user: AuthUser } | { ok: false; error: string } {
    if (!verifiedCurrentHash || !newPassword) {
      return { ok: false, error: '現在のパスワードと新しいパスワードを入力してください。' };
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      return {
        ok: false,
        error: `新しいパスワードは${MIN_PASSWORD_LENGTH}文字以上で入力してください。`,
      };
    }

    const row = this.db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId) as
      { password_hash: string } | undefined;

    if (!row || verifiedCurrentHash !== row.password_hash) {
      return { ok: false, error: '現在のパスワードが正しくありません。' };
    }

    this.db
      .prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?')
      .run(nextHash, userId);

    const updatedUser = this.users.getUserById(userId);
    if (!updatedUser) {
      return { ok: false, error: 'ユーザー情報の取得に失敗しました。' };
    }
    return { ok: true, user: updatedUser };
  }

  deleteAccount(
    userId: string,
    verifiedPasswordHash: string
  ):
    | {
        ok: true;
        deletedDisplayName: string;
        deletedDmRoomIds: string[];
        relatedUserIds: string[];
      }
    | { ok: false; error: string } {
    if (!verifiedPasswordHash) {
      return { ok: false, error: '確認のためパスワードを入力してください。' };
    }

    const row = this.db
      .prepare('SELECT id, display_name, password_hash FROM users WHERE id = ?')
      .get(userId) as { id: string; display_name: string; password_hash: string } | undefined;

    if (!row || verifiedPasswordHash !== row.password_hash) {
      return { ok: false, error: 'パスワードが正しくありません。' };
    }

    const relatedUserIds = this.friends.getRelatedFriendshipUserIds(userId);

    const dmRoomRows = this.db
      .prepare(
        `SELECT r.id
         FROM rooms r
         JOIN room_participants rp ON rp.room_id = r.id
         WHERE r.type = 'dm' AND rp.user_id = ?`
      )
      .all(userId) as Array<{ id: string }>;
    const deletedDmRoomIds = dmRoomRows.map((item) => item.id);

    for (const dmRoomId of deletedDmRoomIds) {
      this.db.prepare('DELETE FROM rooms WHERE id = ?').run(dmRoomId);
    }

    this.db.prepare("DELETE FROM rooms WHERE mode='personal' AND created_by=?").run(userId);
    this.db.prepare('UPDATE rooms SET created_by = NULL WHERE created_by = ?').run(userId);

    this.db.prepare('DELETE FROM users WHERE id = ?').run(userId);

    this.db.exec(`
      DELETE FROM rooms
      WHERE type = 'group'
        AND is_private = 1
        AND id NOT IN (SELECT DISTINCT room_id FROM room_participants);
    `);

    return {
      ok: true,
      deletedDisplayName: row.display_name,
      deletedDmRoomIds,
      relatedUserIds,
    };
  }

  private createSession(userId: string): string {
    const token = createSessionToken();
    const now = new Date();
    const expires = new Date(now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
    this.db
      .prepare(
        `INSERT INTO sessions (token, user_id, created_at, expires_at)
         VALUES (?, ?, ?, ?)`
      )
      .run(digestToken(token), userId, now.toISOString(), expires.toISOString());
    return token;
  }

  getUserByToken(token: string): AuthUser | null {
    return this.getUserBySessionId(digestToken(token));
  }

  getUserBySessionId(sessionId: string): AuthUser | null {
    const row = this.db
      .prepare(
        `SELECT u.id, u.login_id, u.display_name, u.avatar_color, u.theme, u.role,
                u.friend_code, u.allow_id_friend_request, u.is_banned,
                u.totp_enabled, u.must_change_password, s.expires_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token = ?`
      )
      .get(sessionId) as (PublicUserRow & { expires_at: string }) | undefined;

    if (!row) {
      return null;
    }

    if (row.is_banned === 1) {
      return null;
    }

    if (new Date(row.expires_at).getTime() <= Date.now()) {
      this.db.prepare('DELETE FROM sessions WHERE token = ?').run(sessionId);
      return null;
    }

    return this.users.mapRowToAuthUser(row);
  }

  deleteSession(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token = ?').run(digestToken(token));
  }
}
