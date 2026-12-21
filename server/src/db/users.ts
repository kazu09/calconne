import {
  FRIEND_CODE_PATTERN,
  createRandomFriendCode,
  PublicUserRow,
  normalizeAvatarColor,
  normalizeTheme,
  normalizeUserRole,
} from './models';

import { randomUUID } from 'node:crypto';

import { DatabaseSync } from 'node:sqlite';
import {
  hashPassword,
  LOGIN_ID_PATTERN,
  MAX_DISPLAY_NAME_LENGTH,
  MIN_PASSWORD_LENGTH,
} from '../lib/auth';

import {
  THEME_NAMES,
  type AdminUserItem,
  type AuthUser,
  type BlockedUserItem,
  type ThemeName,
  type UserRole,
} from '../../../shared/types';

export class UsersRepository {
  constructor(private readonly db: DatabaseSync) {}
  generateUniqueFriendCode(): string {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const candidate = createRandomFriendCode();
      const exists = this.db.prepare('SELECT 1 FROM users WHERE friend_code = ?').get(candidate);
      if (!exists) {
        return candidate;
      }
    }
    return `CC-${randomUUID()
      .replace(/-/g, '')
      .slice(0, 8)
      .toUpperCase()
      .replace(/^(.{4})(.{4})$/, '$1-$2')}`;
  }

  mapRowToAuthUser(row: PublicUserRow): AuthUser {
    return {
      id: row.id,
      loginId: row.login_id,
      displayName: row.display_name,
      avatarColor: normalizeAvatarColor(row.avatar_color),
      theme: normalizeTheme(row.theme),
      role: normalizeUserRole(row.role),
      friendCode: row.friend_code,
      allowIdFriendRequest: row.allow_id_friend_request === 1,
      totpEnabled: row.totp_enabled === 1,
      mustChangePassword: row.must_change_password === 1,
    };
  }

  // ===== 企業・登録ポリシー設定 =====

  getUserById(userId: string): AuthUser | null {
    const row = this.db
      .prepare(
        `SELECT id, login_id, display_name, avatar_color, theme, role,
                friend_code, allow_id_friend_request, is_banned, totp_enabled, must_change_password
         FROM users WHERE id = ?`
      )
      .get(userId) as PublicUserRow | undefined;

    if (!row) {
      return null;
    }
    return this.mapRowToAuthUser(row);
  }

  getPublicUserRowByLoginId(rawLoginId: string): PublicUserRow | null {
    const loginId = rawLoginId.trim().replace(/^@/, '');
    if (!loginId) {
      return null;
    }
    const row = this.db
      .prepare(
        `SELECT id, login_id, display_name, avatar_color, theme, role,
                friend_code, allow_id_friend_request, is_banned, totp_enabled, must_change_password
         FROM users WHERE login_id = ?`
      )
      .get(loginId) as PublicUserRow | undefined;
    return row ?? null;
  }

  getPublicUserRowByFriendCode(rawCode: string): PublicUserRow | null {
    const normalized = rawCode.trim().toUpperCase();
    if (!FRIEND_CODE_PATTERN.test(normalized)) {
      return null;
    }
    const row = this.db
      .prepare(
        `SELECT id, login_id, display_name, avatar_color, theme, role,
                friend_code, allow_id_friend_request, is_banned, totp_enabled, must_change_password
         FROM users WHERE friend_code = ?`
      )
      .get(normalized) as PublicUserRow | undefined;
    return row ?? null;
  }

  getUserByLoginId(rawLoginId: string): AuthUser | null {
    const row = this.getPublicUserRowByLoginId(rawLoginId);
    return row ? this.mapRowToAuthUser(row) : null;
  }

  checkRoleChange(
    rawLoginId: string,
    role: UserRole
  ): { ok: true; user: AuthUser } | { ok: false; error: string } {
    const target = this.getPublicUserRowByLoginId(rawLoginId);
    if (!target) return { ok: false, error: 'ログインIDが見つかりません。' };
    if (target.role === role) {
      return {
        ok: false,
        error: role === 'admin' ? 'すでに管理者です。' : 'すでに一般ユーザーです。',
      };
    }
    if (target.is_banned && role === 'admin') {
      return { ok: false, error: '利用停止中のユーザーには管理者権限を付与できません。' };
    }
    if (role === 'user' && !target.is_banned && this.countActiveAdmins() <= 1) {
      return { ok: false, error: '最後の管理者です。先に別のユーザーを管理者にしてください。' };
    }
    return { ok: true, user: this.mapRowToAuthUser(target) };
  }

  setUserRoleByLoginId(rawLoginId: string, role: UserRole, expectedId?: string) {
    // 確認入力の間はロックせず、更新直前に対象と管理者数を再確認する。
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const check = this.checkRoleChange(rawLoginId, role);
      if (!check.ok || (expectedId && check.user.id !== expectedId)) {
        this.db.exec('ROLLBACK');
        return {
          ok: false as const,
          error: check.ok ? '対象が変わりました。操作をやり直してください。' : check.error,
        };
      }
      this.db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, check.user.id);
      this.db.exec('COMMIT');
      return { ok: true as const, user: { ...check.user, role } };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  countActiveAdmins(): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_banned = 0`)
      .get() as { cnt: number };
    return Number(row?.cnt ?? 0);
  }

  bootstrapInitialAdmin(
    params: {
      loginId?: string;
      password?: string;
      displayName?: string;
    } | null
  ):
    | { status: 'skipped_already_initialized' }
    | { status: 'skipped_unconfigured' }
    | { status: 'created'; loginId: string }
    | { status: 'error'; error: string } {
    // すでに管理者が1人以上存在する場合は何もしない（2人目以降は管理者パネルから管理）
    if (this.countActiveAdmins() > 0) {
      return { status: 'skipped_already_initialized' };
    }

    const loginId = (params?.loginId ?? '').trim().replace(/^@/, '');
    if (!loginId) {
      return { status: 'skipped_unconfigured' };
    }
    if (!LOGIN_ID_PATTERN.test(loginId)) {
      return {
        status: 'error',
        error:
          'config.json の initialAdmin.loginId は3〜20文字の半角英数字・記号（_ -）で指定してください。',
      };
    }

    const existing = this.getPublicUserRowByLoginId(loginId);
    if (existing) {
      return {
        status: 'error',
        error: '初期管理者IDが既に存在します。admin:set で明示的に指定してください。',
      };
    }
    const password = params?.password ?? '';
    if (password.length < MIN_PASSWORD_LENGTH) {
      return { status: 'error', error: '初期パスワードは12文字以上必要です。' };
    }

    const rawDisplayName = (params?.displayName ?? '管理者').trim();
    const displayName =
      rawDisplayName && rawDisplayName.length <= MAX_DISPLAY_NAME_LENGTH
        ? rawDisplayName
        : '管理者';

    const userId = randomUUID();
    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);
    const friendCode = this.generateUniqueFriendCode();

    this.db
      .prepare(
        `INSERT INTO users
           (id, login_id, display_name, avatar_color, role, friend_code, allow_id_friend_request, is_banned, must_change_password, password_hash, created_at)
         VALUES (?, ?, ?, 'amber', 'admin', ?, 0, 0, 1, ?, ?)`
      )
      .run(userId, loginId, displayName, friendCode, passwordHash, now);

    return { status: 'created', loginId };
  }

  listAllUserIds(): string[] {
    const rows = this.db.prepare('SELECT id FROM users WHERE is_banned = 0').all() as Array<{
      id: string;
    }>;
    return rows.map((r) => r.id);
  }

  regenerateFriendCode(
    userId: string
  ): { ok: true; user: AuthUser } | { ok: false; error: string } {
    const current = this.getUserById(userId);
    if (!current) {
      return { ok: false, error: 'ユーザーが見つかりません。' };
    }
    const nextCode = this.generateUniqueFriendCode();
    this.db.prepare('UPDATE users SET friend_code = ? WHERE id = ?').run(nextCode, userId);
    return {
      ok: true,
      user: { ...current, friendCode: nextCode },
    };
  }

  updateFriendPrivacy(
    userId: string,
    allowIdFriendRequest: boolean
  ): { ok: true; user: AuthUser } | { ok: false; error: string } {
    const current = this.getUserById(userId);
    if (!current) {
      return { ok: false, error: 'ユーザーが見つかりません。' };
    }
    this.db
      .prepare('UPDATE users SET allow_id_friend_request = ? WHERE id = ?')
      .run(allowIdFriendRequest ? 1 : 0, userId);
    return {
      ok: true,
      user: { ...current, allowIdFriendRequest },
    };
  }

  // ===== ブロック管理 =====

  isBlocked(blockerId: string, blockedId: string): boolean {
    const row = this.db
      .prepare('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?')
      .get(blockerId, blockedId);
    return Boolean(row);
  }

  isBlockedEitherWay(userIdA: string, userIdB: string): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 FROM user_blocks
         WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`
      )
      .get(userIdA, userIdB, userIdB, userIdA);
    return Boolean(row);
  }

  listBlockedUsers(blockerId: string): BlockedUserItem[] {
    const rows = this.db
      .prepare(
        `SELECT u.id, u.login_id, u.display_name, u.avatar_color, b.created_at AS blocked_at
         FROM user_blocks b
         JOIN users u ON u.id = b.blocked_id
         WHERE b.blocker_id = ?
         ORDER BY b.created_at DESC`
      )
      .all(blockerId) as Array<{
      id: string;
      login_id: string;
      display_name: string;
      avatar_color: string;
      blocked_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      loginId: row.login_id,
      displayName: row.display_name,
      avatarColor: normalizeAvatarColor(row.avatar_color),
      blockedAt: row.blocked_at,
    }));
  }

  blockUser(
    blockerId: string,
    targetUserId: string
  ): { ok: true; targetUser: AuthUser } | { ok: false; error: string } {
    if (!targetUserId || blockerId === targetUserId) {
      return { ok: false, error: '自分自身はブロックできません。' };
    }
    const targetUser = this.getUserById(targetUserId);
    if (!targetUser) {
      return { ok: false, error: '対象のユーザーが見つかりません。' };
    }

    this.db
      .prepare(
        `INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id, created_at)
         VALUES (?, ?, ?)`
      )
      .run(blockerId, targetUserId, new Date().toISOString());

    this.db
      .prepare(
        `DELETE FROM friendships
         WHERE (requester_id = ? AND addressee_id = ?)
            OR (requester_id = ? AND addressee_id = ?)`
      )
      .run(blockerId, targetUserId, targetUserId, blockerId);

    return { ok: true, targetUser };
  }

  unblockUser(
    blockerId: string,
    targetUserId: string
  ): { ok: true } | { ok: false; error: string } {
    const res = this.db
      .prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?')
      .run(blockerId, targetUserId);
    if (res.changes === 0) {
      return { ok: false, error: 'ブロック対象が見つかりません。' };
    }
    return { ok: true };
  }

  // ===== 管理者ユーザー管理（プライバシー境界: ルームやDMの中身には一切触れない） =====

  listUsersForAdmin(onlineUserIds: Set<string>): AdminUserItem[] {
    const rows = this.db
      .prepare(
        `SELECT id, login_id, display_name, avatar_color, role, is_banned,
                totp_enabled, must_change_password, created_at
         FROM users
         ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END ASC, created_at ASC`
      )
      .all() as Array<{
      id: string;
      login_id: string;
      display_name: string;
      avatar_color: string;
      role: string;
      is_banned: number;
      totp_enabled: number;
      must_change_password: number;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      loginId: row.login_id,
      displayName: row.display_name,
      avatarColor: normalizeAvatarColor(row.avatar_color),
      role: normalizeUserRole(row.role),
      isBanned: row.is_banned === 1,
      totpEnabled: row.totp_enabled === 1,
      mustChangePassword: row.must_change_password === 1,
      online: row.is_banned === 0 && onlineUserIds.has(row.id),
      createdAt: row.created_at,
    }));
  }

  setUserRoleById(
    adminUser: AuthUser,
    targetUserId: string,
    nextRole: UserRole
  ): { ok: true; user: AuthUser } | { ok: false; error: string } {
    if (adminUser.role !== 'admin') {
      return { ok: false, error: '管理者権限が必要です。' };
    }
    if (nextRole !== 'admin' && nextRole !== 'user') {
      return { ok: false, error: '不正な権限指定です。' };
    }
    const targetRow = this.db
      .prepare(
        `SELECT id, login_id, display_name, avatar_color, theme, role,
                friend_code, allow_id_friend_request, is_banned, totp_enabled, must_change_password
         FROM users WHERE id = ?`
      )
      .get(targetUserId) as PublicUserRow | undefined;
    if (!targetRow) {
      return { ok: false, error: '対象のユーザーが見つかりません。' };
    }
    if (targetRow.is_banned === 1 && nextRole === 'admin') {
      return { ok: false, error: '利用停止中のユーザーには管理者権限を付与できません。' };
    }
    if (targetRow.id === adminUser.id && nextRole === 'user') {
      return { ok: false, error: '自分自身の管理者権限はここでは解除できません。' };
    }
    if (targetRow.role === 'admin' && nextRole === 'user') {
      const adminCountRow = this.db
        .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_banned = 0`)
        .get() as { cnt: number };
      if (Number(adminCountRow?.cnt ?? 0) <= 1) {
        return { ok: false, error: '最後の管理者を一般ユーザーに戻すことはできません。' };
      }
    }

    this.db.prepare('UPDATE users SET role = ? WHERE id = ?').run(nextRole, targetUserId);
    return {
      ok: true,
      user: this.mapRowToAuthUser({ ...targetRow, role: nextRole }),
    };
  }

  setUserBanned(
    adminUser: AuthUser,
    targetUserId: string,
    isBanned: boolean
  ): { ok: true; targetUser: AuthUser } | { ok: false; error: string } {
    if (adminUser.role !== 'admin') {
      return { ok: false, error: '管理者権限が必要です。' };
    }
    if (targetUserId === adminUser.id) {
      return { ok: false, error: '自分自身を利用停止にすることはできません。' };
    }
    const targetRow = this.db
      .prepare(
        `SELECT id, login_id, display_name, avatar_color, theme, role,
                friend_code, allow_id_friend_request, is_banned, totp_enabled, must_change_password
         FROM users WHERE id = ?`
      )
      .get(targetUserId) as PublicUserRow | undefined;
    if (!targetRow) {
      return { ok: false, error: '対象のユーザーが見つかりません。' };
    }
    if (isBanned && targetRow.role === 'admin') {
      return {
        ok: false,
        error: '管理者は直接利用停止にできません。先に一般ユーザーへ変更してください。',
      };
    }

    this.db
      .prepare('UPDATE users SET is_banned = ? WHERE id = ?')
      .run(isBanned ? 1 : 0, targetUserId);

    if (isBanned) {
      this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetUserId);
    }

    return {
      ok: true,
      targetUser: this.mapRowToAuthUser({ ...targetRow, is_banned: isBanned ? 1 : 0 }),
    };
  }

  adminResetUserTotp(
    adminUser: AuthUser,
    targetUserId: string
  ): { ok: true; user: AuthUser } | { ok: false; error: string } {
    if (adminUser.role !== 'admin') {
      return { ok: false, error: '管理者権限が必要です。' };
    }
    if (targetUserId === adminUser.id) {
      return {
        ok: false,
        error: '自分自身の二要素認証は「設定 → アカウント」から解除してください。',
      };
    }
    const targetRow = this.db
      .prepare(
        `SELECT id, login_id, display_name, avatar_color, theme, role,
                friend_code, allow_id_friend_request, is_banned, totp_enabled, must_change_password
         FROM users WHERE id = ?`
      )
      .get(targetUserId) as PublicUserRow | undefined;
    if (!targetRow) {
      return { ok: false, error: '対象のユーザーが見つかりません。' };
    }
    if (targetRow.role === 'admin')
      return { ok: false, error: '管理者の二段階認証は解除できません。' };
    if (targetRow.totp_enabled !== 1) {
      return { ok: false, error: 'このユーザーは二要素認証が有効になっていません。' };
    }

    this.db
      .prepare(
        `UPDATE users
         SET totp_secret = NULL, totp_pending_secret = NULL, totp_enabled = 0, totp_last_used_step = NULL
         WHERE id = ?`
      )
      .run(targetUserId);

    return {
      ok: true,
      user: this.mapRowToAuthUser({ ...targetRow, totp_enabled: 0 }),
    };
  }

  adminResetUserPassword(
    adminUser: AuthUser,
    targetUserId: string,
    temporaryPassword: string,
    nextHash: string
  ):
    | { ok: true; loginId: string; displayName: string; temporaryPassword: string }
    | { ok: false; error: string } {
    if (adminUser.role !== 'admin') {
      return { ok: false, error: '管理者権限が必要です。' };
    }
    if (targetUserId === adminUser.id) {
      return {
        ok: false,
        error: '自分自身のパスワード変更は「設定 → アカウント」から行ってください。',
      };
    }
    const targetRow = this.db
      .prepare(
        `SELECT id, login_id, display_name, is_banned
         FROM users WHERE id = ?`
      )
      .get(targetUserId) as
      { id: string; login_id: string; display_name: string; is_banned: number } | undefined;
    if (!targetRow) {
      return { ok: false, error: '対象のユーザーが見つかりません。' };
    }
    if (targetRow.is_banned === 1) {
      return { ok: false, error: '利用停止中のユーザーには仮パスワードを発行できません。' };
    }
    this.db
      .prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?')
      .run(nextHash, targetUserId);
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetUserId);

    return {
      ok: true,
      loginId: targetRow.login_id,
      displayName: targetRow.display_name,
      temporaryPassword,
    };
  }

  adminCreateUser(
    adminUser: AuthUser,
    rawLoginId: string,
    rawDisplayName: string,
    temporaryPassword: string,
    passwordHash: string
  ): { ok: true; user: AuthUser; temporaryPassword: string } | { ok: false; error: string } {
    if (adminUser.role !== 'admin') {
      return { ok: false, error: '管理者権限が必要です。' };
    }

    const loginId = rawLoginId.trim().replace(/^@/, '');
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

    const friendCode = this.generateUniqueFriendCode();

    this.db
      .prepare(
        `INSERT INTO users
           (id, login_id, display_name, avatar_color, role, friend_code, allow_id_friend_request, is_banned, must_change_password, password_hash, created_at)
         VALUES (?, ?, ?, 'amber', 'user', ?, 0, 0, 1, ?, ?)`
      )
      .run(userId, loginId, displayName, friendCode, passwordHash, now);

    return {
      ok: true,
      temporaryPassword,
      user: {
        id: userId,
        loginId,
        displayName,
        avatarColor: 'amber',
        theme: 'yellow',
        role: 'user',
        friendCode,
        allowIdFriendRequest: false,
        totpEnabled: false,
        mustChangePassword: true,
      },
    };
  }

  updateUserProfile(
    userId: string,
    rawDisplayName: string,
    rawAvatarColor?: string
  ): { ok: true; oldName: string; user: AuthUser } | { ok: false; error: string } {
    const displayName = rawDisplayName.trim();
    if (!displayName || displayName.length > MAX_DISPLAY_NAME_LENGTH) {
      return {
        ok: false,
        error: `表示名は1〜${MAX_DISPLAY_NAME_LENGTH}文字で入力してください。`,
      };
    }

    const current = this.getUserById(userId);
    if (!current) {
      return { ok: false, error: 'ユーザーが見つかりません。' };
    }

    const avatarColor = rawAvatarColor ? normalizeAvatarColor(rawAvatarColor) : current.avatarColor;

    this.db
      .prepare('UPDATE users SET display_name = ?, avatar_color = ? WHERE id = ?')
      .run(displayName, avatarColor, userId);

    return {
      ok: true,
      oldName: current.displayName,
      user: {
        ...current,
        displayName,
        avatarColor,
      },
    };
  }

  updateUserTheme(
    userId: string,
    rawTheme: unknown
  ): { ok: true; user: AuthUser } | { ok: false; error: string } {
    if (typeof rawTheme !== 'string' || !(THEME_NAMES as readonly string[]).includes(rawTheme)) {
      return { ok: false, error: '不正なテーマ指定です。' };
    }
    const current = this.getUserById(userId);
    if (!current) {
      return { ok: false, error: 'ユーザーが見つかりません。' };
    }
    const theme = rawTheme as ThemeName;
    this.db.prepare('UPDATE users SET theme = ? WHERE id = ?').run(theme, userId);
    return {
      ok: true,
      user: {
        ...current,
        theme,
      },
    };
  }
}
