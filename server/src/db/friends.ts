import {
  FRIEND_CODE_PATTERN,
  GENERIC_FRIEND_REQUEST_ERROR,
  FriendshipRow,
  normalizeAvatarColor,
} from './models';

import { randomUUID } from 'node:crypto';

import { DatabaseSync } from 'node:sqlite';

import {
  type AuthUser,
  type FriendRequestItem,
  type FriendsStatePayload,
  type FriendUser,
} from '../../../shared/types';

import type { UsersRepository } from './users';
export class FriendsRepository {
  constructor(
    private readonly db: DatabaseSync,
    private readonly users: UsersRepository
  ) {}
  listRoomIdsForUser(userId: string): string[] {
    const rows = this.db
      .prepare('SELECT room_id FROM room_participants WHERE user_id = ?')
      .all(userId) as Array<{ room_id: string }>;
    return rows.map((r) => r.room_id);
  }

  // ===== フレンド申請・承認 =====

  areFriends(userIdA: string, userIdB: string): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 FROM friendships
         WHERE status = 'accepted'
           AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))`
      )
      .get(userIdA, userIdB, userIdB, userIdA);
    return Boolean(row);
  }

  getFriendUserIds(userId: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END AS friend_id
         FROM friendships
         WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)`
      )
      .all(userId, userId, userId) as Array<{ friend_id: string }>;
    return rows.map((r) => r.friend_id);
  }

  getRelatedFriendshipUserIds(userId: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END AS other_id
         FROM friendships
         WHERE requester_id = ? OR addressee_id = ?`
      )
      .all(userId, userId, userId) as Array<{ other_id: string }>;
    return rows.map((r) => r.other_id);
  }

  getFriendsState(userId: string, onlineUserIds: Set<string>): FriendsStatePayload {
    const friendRows = this.db
      .prepare(
        `SELECT u.id, u.login_id, u.display_name, u.avatar_color
         FROM friendships f
         JOIN users u
           ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
         WHERE f.status = 'accepted' AND (f.requester_id = ? OR f.addressee_id = ?)
         ORDER BY u.display_name COLLATE NOCASE ASC`
      )
      .all(userId, userId, userId) as Array<{
      id: string;
      login_id: string;
      display_name: string;
      avatar_color: string;
    }>;

    const incomingRows = this.db
      .prepare(
        `SELECT f.id AS request_id, f.created_at, u.id, u.login_id, u.display_name, u.avatar_color
         FROM friendships f
         JOIN users u ON u.id = f.requester_id
         WHERE f.addressee_id = ? AND f.status = 'pending'
         ORDER BY f.created_at DESC`
      )
      .all(userId) as Array<{
      request_id: string;
      created_at: string;
      id: string;
      login_id: string;
      display_name: string;
      avatar_color: string;
    }>;

    const outgoingRows = this.db
      .prepare(
        `SELECT f.id AS request_id, f.created_at, u.id, u.login_id, u.display_name, u.avatar_color
         FROM friendships f
         JOIN users u ON u.id = f.addressee_id
         WHERE f.requester_id = ? AND f.status = 'pending'
         ORDER BY f.created_at DESC`
      )
      .all(userId) as Array<{
      request_id: string;
      created_at: string;
      id: string;
      login_id: string;
      display_name: string;
      avatar_color: string;
    }>;

    const friends: FriendUser[] = friendRows.map((row) => ({
      id: row.id,
      loginId: row.login_id,
      displayName: row.display_name,
      avatarColor: normalizeAvatarColor(row.avatar_color),
      online: onlineUserIds.has(row.id),
    }));

    const incomingRequests: FriendRequestItem[] = incomingRows.map((row) => ({
      requestId: row.request_id,
      createdAt: row.created_at,
      user: {
        id: row.id,
        loginId: row.login_id,
        displayName: row.display_name,
        avatarColor: normalizeAvatarColor(row.avatar_color),
      },
    }));

    const outgoingRequests: FriendRequestItem[] = outgoingRows.map((row) => ({
      requestId: row.request_id,
      createdAt: row.created_at,
      user: {
        id: row.id,
        loginId: row.login_id,
        // 承認前の表示名リークを防ぐ（承認後に正式な表示名が表示される）
        displayName: '',
        avatarColor: normalizeAvatarColor(row.avatar_color),
      },
    }));

    return { friends, incomingRequests, outgoingRequests };
  }

  sendFriendRequest(
    requesterId: string,
    rawIdentifier: string
  ):
    | { ok: true; autoAccepted: boolean; targetUser: AuthUser; matchedByCode: boolean }
    | { ok: false; error: string } {
    const trimmed = rawIdentifier.trim();
    if (!trimmed) {
      return { ok: false, error: 'フレンド招待コードまたは @ユーザーID を入力してください。' };
    }

    const matchedByCode = FRIEND_CODE_PATTERN.test(trimmed);
    const targetRow = matchedByCode
      ? this.users.getPublicUserRowByFriendCode(trimmed)
      : this.users.getPublicUserRowByLoginId(trimmed);

    // 存在しない / 利用停止中 / ID申請OFF の場合は同じ汎用エラーを返しアカウント列挙を防ぐ
    if (!targetRow || targetRow.is_banned === 1) {
      return { ok: false, error: GENERIC_FRIEND_REQUEST_ERROR };
    }

    if (targetRow.id === requesterId) {
      return { ok: false, error: '自分自身にはフレンド申請できません。' };
    }

    if (this.users.isBlocked(requesterId, targetRow.id)) {
      return {
        ok: false,
        error:
          'ブロック中のユーザーにはフレンド申請できません。設定からブロックを解除してください。',
      };
    }

    // 相手からブロックされている場合もブロック事実を漏らさない汎用エラーにする
    if (this.users.isBlocked(targetRow.id, requesterId)) {
      return { ok: false, error: GENERIC_FRIEND_REQUEST_ERROR };
    }

    if (!matchedByCode && targetRow.allow_id_friend_request !== 1) {
      return { ok: false, error: GENERIC_FRIEND_REQUEST_ERROR };
    }

    const target = this.users.mapRowToAuthUser(targetRow);

    const existing = this.db
      .prepare(
        `SELECT id, requester_id, addressee_id, status, created_at
         FROM friendships
         WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`
      )
      .get(requesterId, target.id, target.id, requesterId) as FriendshipRow | undefined;

    if (existing) {
      if (existing.status === 'accepted') {
        return { ok: false, error: 'すでにフレンドです。' };
      }
      if (existing.requester_id === requesterId) {
        return { ok: false, error: 'すでにフレンド申請を送信済みです。' };
      }
      // 相手からすでに申請が来ていた場合は自動承認してフレンド成立
      this.db
        .prepare(`UPDATE friendships SET status = 'accepted', updated_at = ? WHERE id = ?`)
        .run(new Date().toISOString(), existing.id);
      return { ok: true, autoAccepted: true, targetUser: target, matchedByCode };
    }

    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO friendships (id, requester_id, addressee_id, status, created_at, updated_at)
         VALUES (?, ?, ?, 'pending', ?, ?)`
      )
      .run(randomUUID(), requesterId, target.id, now, now);

    return { ok: true, autoAccepted: false, targetUser: target, matchedByCode };
  }

  acceptFriendRequest(
    requestId: string,
    userId: string
  ): { ok: true; requesterId: string } | { ok: false; error: string } {
    const row = this.db
      .prepare(
        'SELECT id, requester_id, addressee_id, status, created_at FROM friendships WHERE id = ?'
      )
      .get(requestId) as FriendshipRow | undefined;

    if (!row || row.status !== 'pending' || row.addressee_id !== userId) {
      return { ok: false, error: '対象のフレンド申請が見つかりません。' };
    }

    if (this.users.isBlockedEitherWay(userId, row.requester_id)) {
      this.db.prepare('DELETE FROM friendships WHERE id = ?').run(requestId);
      return { ok: false, error: 'この申請は承認できません。' };
    }

    this.db
      .prepare(`UPDATE friendships SET status = 'accepted', updated_at = ? WHERE id = ?`)
      .run(new Date().toISOString(), requestId);

    return { ok: true, requesterId: row.requester_id };
  }

  rejectOrCancelFriendRequest(
    requestId: string,
    userId: string
  ): { ok: true; otherUserId: string } | { ok: false; error: string } {
    const row = this.db
      .prepare(
        'SELECT id, requester_id, addressee_id, status, created_at FROM friendships WHERE id = ?'
      )
      .get(requestId) as FriendshipRow | undefined;

    if (
      !row ||
      row.status !== 'pending' ||
      (row.addressee_id !== userId && row.requester_id !== userId)
    ) {
      return { ok: false, error: '対象のフレンド申請が見つかりません。' };
    }

    this.db.prepare('DELETE FROM friendships WHERE id = ?').run(requestId);
    const otherUserId = row.requester_id === userId ? row.addressee_id : row.requester_id;
    return { ok: true, otherUserId };
  }

  removeFriend(userId: string, friendUserId: string): { ok: true } | { ok: false; error: string } {
    const result = this.db
      .prepare(
        `DELETE FROM friendships
         WHERE status = 'accepted'
           AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))`
      )
      .run(userId, friendUserId, friendUserId, userId);

    if (result.changes === 0) {
      return { ok: false, error: 'フレンド関係が見つかりません。' };
    }
    return { ok: true };
  }

  // ===== ルーム・DM =====
}
