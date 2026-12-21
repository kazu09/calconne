import {
  MENTION_GROUP_HANDLE_PATTERN,
  RoomRow,
  DmRoomRow,
  normalizeAvatarColor,
  formatTimeFromIso,
  buildDmKey,
} from './models';

import { randomUUID } from 'node:crypto';

import { DatabaseSync } from 'node:sqlite';

import {
  type RoomMode,
  type AuthUser,
  type DmSummary,
  type MentionGroup,
  type RoomParticipantProfile,
} from '../../../shared/types';

import type { UsersRepository } from './users';
import type { FriendsRepository } from './friends';
export class RoomsRepository {
  constructor(
    private readonly db: DatabaseSync,
    private readonly users: UsersRepository,
    private readonly friends: FriendsRepository
  ) {}
  getRoomById(roomId: string): RoomRow | null {
    const row = this.db
      .prepare(
        'SELECT id, name, type, mode, is_default, is_private, created_by, dm_key, created_at FROM rooms WHERE id = ?'
      )
      .get(roomId) as RoomRow | undefined;
    return row ?? null;
  }

  canAccessRoom(roomId: string, userId: string): boolean {
    const room = this.getRoomById(roomId);
    if (!room) {
      return false;
    }
    if (room.mode === 'personal' && room.created_by !== userId) return false;
    const participant = this.db
      .prepare('SELECT 1 FROM room_participants WHERE room_id = ? AND user_id = ?')
      .get(roomId, userId);
    return Boolean(participant);
  }

  canPost(roomId: string, userId: string) {
    if (!this.canAccessRoom(roomId, userId)) return false;
    if (this.getRoomById(roomId)?.type !== 'dm') return true;
    const peer = this.getRoomParticipantIds(roomId).find((id) => id !== userId);
    return Boolean(
      peer && this.friends.areFriends(userId, peer) && !this.users.isBlockedEitherWay(userId, peer)
    );
  }

  getRoomParticipantIds(roomId: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT rp.user_id FROM room_participants rp JOIN rooms r ON rp.room_id=r.id WHERE room_id = ? AND (r.mode<>'personal' OR r.created_by=rp.user_id)`
      )
      .all(roomId) as Array<{ user_id: string }>;
    return rows.map((row) => row.user_id);
  }

  getRoomParticipants(roomId: string): RoomParticipantProfile[] {
    const rows = this.db
      .prepare(
        `SELECT u.id, u.login_id, u.display_name, u.avatar_color
         FROM room_participants rp
         JOIN users u ON u.id = rp.user_id
         JOIN rooms r ON r.id=rp.room_id
         WHERE rp.room_id = ? AND (r.mode<>'personal' OR r.created_by=rp.user_id)
         ORDER BY u.display_name COLLATE NOCASE ASC`
      )
      .all(roomId) as Array<{
      id: string;
      login_id: string;
      display_name: string;
      avatar_color: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      loginId: row.login_id,
      displayName: row.display_name,
      avatarColor: normalizeAvatarColor(row.avatar_color),
    }));
  }

  listVisibleGroupRoomsForUser(userId: string): RoomRow[] {
    return this.db
      .prepare(
        `SELECT r.id, r.name, r.type, r.mode, r.is_default, r.is_private, r.created_by, r.dm_key, r.created_at
         FROM rooms r
         JOIN room_participants rp
           ON rp.room_id = r.id AND rp.user_id = ?
         WHERE r.type = 'group' AND (r.mode<>'personal' OR r.created_by=rp.user_id)
         ORDER BY r.created_at ASC`
      )
      .all(userId) as unknown as RoomRow[];
  }

  createPrivateGroupRoom(params: {
    rawName: string;
    mode?: RoomMode;
    createdByUserId: string;
    memberIds?: string[];
  }): { ok: true; room: RoomRow; invitedUserIds: string[] } | { ok: false; error: string } {
    const mode = params.mode ?? 'standard';
    if (mode === 'personal' && params.memberIds?.length)
      return { ok: false, error: '個人スペースには招待できません。' };
    if (mode === 'anonymous' && this.users.getUserById(params.createdByUserId)?.role !== 'admin') {
      return { ok: false, error: '匿名チャンネルは管理者だけが作成できます。' };
    }
    const name = params.rawName.trim();
    if (!name) {
      return { ok: false, error: 'ルーム名を入力してください。' };
    }
    if (name.length > 24) {
      return { ok: false, error: 'ルーム名は24文字以内で入力してください。' };
    }

    const id = randomUUID().slice(0, 8);
    const createdAt = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO rooms (id, name, type, mode, is_default, is_private, created_by, dm_key, created_at)
         VALUES (?, ?, 'group', ?, 0, 1, ?, NULL, ?)`
      )
      .run(id, name, mode, params.createdByUserId, createdAt);

    const insertParticipant = this.db.prepare(
      'INSERT OR IGNORE INTO room_participants (room_id, user_id) VALUES (?, ?)'
    );
    insertParticipant.run(id, params.createdByUserId);

    const invitedUserIds: string[] = [params.createdByUserId];
    for (const candidateId of new Set(params.memberIds ?? [])) {
      if (candidateId === params.createdByUserId) {
        continue;
      }
      if (this.friends.areFriends(params.createdByUserId, candidateId)) {
        insertParticipant.run(id, candidateId);
        invitedUserIds.push(candidateId);
      }
    }

    return {
      ok: true,
      room: {
        id,
        name,
        type: 'group',
        mode,
        is_default: 0,
        is_private: 1,
        created_by: params.createdByUserId,
        dm_key: null,
        created_at: createdAt,
      },
      invitedUserIds,
    };
  }

  inviteFriendToRoom(
    roomId: string,
    requesterUserId: string,
    targetUserId: string
  ): { ok: true; targetUser: AuthUser; roomName: string } | { ok: false; error: string } {
    const room = this.getRoomById(roomId);
    if (!room || room.type !== 'group' || room.mode === 'personal') {
      return { ok: false, error: '対象のグループルームが見つかりません。' };
    }
    if (room.created_by !== requesterUserId) {
      return { ok: false, error: 'メンバーの招待はルームの作成者のみ行えます。' };
    }
    if (!this.friends.areFriends(requesterUserId, targetUserId)) {
      return { ok: false, error: '承認済みのフレンドのみ招待できます。' };
    }

    const targetUser = this.users.getUserById(targetUserId);
    if (!targetUser) {
      return { ok: false, error: '招待するユーザーが見つかりません。' };
    }

    const existing = this.db
      .prepare('SELECT 1 FROM room_participants WHERE room_id = ? AND user_id = ?')
      .get(roomId, targetUserId);
    if (existing) {
      return { ok: false, error: 'このユーザーはすでにメンバーです。' };
    }

    this.db
      .prepare('INSERT INTO room_participants (room_id, user_id) VALUES (?, ?)')
      .run(roomId, targetUserId);

    return { ok: true, targetUser, roomName: room.name };
  }

  renameGroupRoom(
    roomId: string,
    requesterUserId: string,
    rawName: string
  ): { ok: true; oldName: string; name: string } | { ok: false; error: string } {
    const room = this.getRoomById(roomId);
    if (!room || room.type !== 'group') {
      return { ok: false, error: '対象のグループルームが見つかりません。' };
    }
    if (room.created_by !== requesterUserId) {
      return { ok: false, error: 'ルーム名の変更は作成者のみ行えます。' };
    }
    const name = rawName.trim();
    if (!name || name.length > 24) {
      return { ok: false, error: 'ルーム名は1〜24文字で入力してください。' };
    }

    this.db.prepare('UPDATE rooms SET name = ? WHERE id = ?').run(name, roomId);
    return { ok: true, oldName: room.name, name };
  }

  removeMemberFromGroupRoom(
    roomId: string,
    requesterUserId: string,
    targetUserId: string
  ): { ok: true; targetUser: AuthUser; roomName: string } | { ok: false; error: string } {
    const room = this.getRoomById(roomId);
    if (!room || room.type !== 'group' || room.mode === 'personal') {
      return { ok: false, error: '対象のグループルームが見つかりません。' };
    }
    if (room.created_by !== requesterUserId) {
      return { ok: false, error: 'メンバーの除外は作成者のみ行えます。' };
    }
    if (targetUserId === requesterUserId) {
      return { ok: false, error: '作成者自身は除外できません。' };
    }

    const targetUser = this.users.getUserById(targetUserId);
    if (!targetUser) {
      return { ok: false, error: '対象のユーザーが見つかりません。' };
    }

    const res = this.db
      .prepare('DELETE FROM room_participants WHERE room_id = ? AND user_id = ?')
      .run(roomId, targetUserId);
    if (res.changes === 0) {
      return { ok: false, error: 'このユーザーはルームのメンバーではありません。' };
    }

    this.db
      .prepare(
        `DELETE FROM room_mention_group_members
         WHERE user_id = ?
           AND group_id IN (SELECT id FROM room_mention_groups WHERE room_id = ?)`
      )
      .run(targetUserId, roomId);

    return { ok: true, targetUser, roomName: room.name };
  }

  leavePrivateRoom(
    roomId: string,
    userId: string
  ): { ok: true; roomName: string } | { ok: false; error: string } {
    const room = this.getRoomById(roomId);
    if (!room || room.type !== 'group') {
      return { ok: false, error: '対象のグループルームが見つかりません。' };
    }
    if (!this.canAccessRoom(roomId, userId)) return { ok: false, error: '参加していません。' };
    if (room.created_by === userId) {
      return {
        ok: false,
        error: '作成者は退出できません（不要な場合はルームを削除してください）。',
      };
    }

    this.db
      .prepare('DELETE FROM room_participants WHERE room_id = ? AND user_id = ?')
      .run(roomId, userId);

    this.db
      .prepare(
        `DELETE FROM room_mention_group_members
         WHERE user_id = ?
           AND group_id IN (SELECT id FROM room_mention_groups WHERE room_id = ?)`
      )
      .run(userId, roomId);

    return { ok: true, roomName: room.name };
  }

  deleteGroupRoom(
    roomId: string,
    requesterUserId: string
  ): { ok: true; deletedRoomName: string } | { ok: false; error: string } {
    const room = this.getRoomById(roomId);
    if (!room || room.type !== 'group') {
      return { ok: false, error: '指定されたルームが見つかりません。' };
    }
    if (room.created_by !== requesterUserId) {
      return { ok: false, error: 'ルームの削除は作成者のみ行えます。' };
    }

    this.db.prepare('DELETE FROM rooms WHERE id = ?').run(roomId);
    return {
      ok: true,
      deletedRoomName: room.name,
    };
  }

  getOrCreateDmRoom(
    userIdA: string,
    userIdB: string
  ): { ok: true; roomId: string } | { ok: false; error: string } {
    if (userIdA === userIdB) {
      return { ok: false, error: '自分自身とは個人チャットを作成できません。' };
    }
    if (this.users.isBlockedEitherWay(userIdA, userIdB)) {
      return { ok: false, error: 'このユーザーとは個人チャットを開始できません。' };
    }
    if (!this.friends.areFriends(userIdA, userIdB)) {
      return { ok: false, error: '承認済みのフレンドとのみ個人チャットを開始できます。' };
    }
    const targetUser = this.users.getUserById(userIdB);
    if (!targetUser) {
      return { ok: false, error: '指定されたユーザーが見つかりません。' };
    }

    const dmKey = buildDmKey(userIdA, userIdB);
    const existing = this.db.prepare('SELECT id FROM rooms WHERE dm_key = ?').get(dmKey) as
      { id: string } | undefined;

    if (existing) {
      return { ok: true, roomId: existing.id };
    }

    const roomId = `dm_${randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO rooms (id, name, type, is_default, is_private, created_by, dm_key, created_at)
         VALUES (?, 'DM', 'dm', 0, 1, ?, ?, ?)`
      )
      .run(roomId, userIdA, dmKey, now);

    const insertParticipant = this.db.prepare(
      'INSERT OR IGNORE INTO room_participants (room_id, user_id) VALUES (?, ?)'
    );
    insertParticipant.run(roomId, userIdA);
    insertParticipant.run(roomId, userIdB);

    return { ok: true, roomId };
  }

  listDmSummariesForUser(userId: string, onlineUserIds: Set<string>): DmSummary[] {
    const rows = this.db
      .prepare(
        `SELECT
           r.id AS room_id,
           r.created_at AS room_created_at,
           u.id AS peer_id,
           u.login_id AS peer_login_id,
           u.display_name AS peer_display_name,
           u.avatar_color AS peer_avatar_color,
           (
             SELECT CASE
               WHEN TRIM(m.text) != '' THEN m.text
               WHEN m.image_url IS NOT NULL THEN '[画像]'
               ELSE ''
             END
             FROM messages m
             WHERE m.room_id = r.id AND m.type = 'chat'
             ORDER BY m.created_at DESC
             LIMIT 1
           ) AS last_text,
           (
             SELECT m.created_at
             FROM messages m
             WHERE m.room_id = r.id AND m.type = 'chat'
             ORDER BY m.created_at DESC
             LIMIT 1
           ) AS last_created_at
         FROM rooms r
         JOIN room_participants self_p
           ON self_p.room_id = r.id AND self_p.user_id = ?
         JOIN room_participants peer_p
           ON peer_p.room_id = r.id AND peer_p.user_id != ?
         JOIN users u
           ON u.id = peer_p.user_id
         WHERE r.type = 'dm'
         ORDER BY COALESCE(last_created_at, r.created_at) DESC`
      )
      .all(userId, userId) as unknown as DmRoomRow[];

    return rows.map((row) => ({
      roomId: row.room_id,
      peerUser: {
        id: row.peer_id,
        loginId: row.peer_login_id,
        displayName: row.peer_display_name,
        avatarColor: normalizeAvatarColor(row.peer_avatar_color),
        online: this.friends.areFriends(userId, row.peer_id) && onlineUserIds.has(row.peer_id),
      },
      lastMessageText: row.last_text,
      lastMessageTime: row.last_created_at ? formatTimeFromIso(row.last_created_at) : null,
      lastActivityAt: row.last_created_at ?? row.room_created_at,
      unreadCount: this.getUnreadCountForRoom(userId, row.room_id),
    }));
  }

  // ===== 未読管理 =====

  markRoomRead(userId: string, roomId: string, readAt?: string): void {
    const timestamp = readAt || new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO room_reads (user_id, room_id, last_read_at)
         VALUES (?, ?, ?)
         ON CONFLICT(user_id, room_id) DO UPDATE SET last_read_at = excluded.last_read_at`
      )
      .run(userId, roomId, timestamp);
  }

  getUnreadCountForRoom(userId: string, roomId: string): number {
    const readRow = this.db
      .prepare('SELECT last_read_at FROM room_reads WHERE user_id = ? AND room_id = ?')
      .get(userId, roomId) as { last_read_at: string } | undefined;

    if (!readRow) {
      const row = this.db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM messages
           WHERE room_id = ? AND type = 'chat' AND sender_id != ?`
        )
        .get(roomId, userId) as { cnt: number };
      return Number(row?.cnt ?? 0);
    }

    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM messages
         WHERE room_id = ? AND type = 'chat' AND sender_id != ? AND created_at > ?`
      )
      .get(roomId, userId, readRow.last_read_at) as { cnt: number };
    return Number(row?.cnt ?? 0);
  }

  // ===== カスタムグループメンション =====

  listMentionGroupsForRoom(roomId: string): MentionGroup[] {
    const groupRows = this.db
      .prepare(
        `SELECT id, room_id, handle, created_by
         FROM room_mention_groups
         WHERE room_id = ?
         ORDER BY handle COLLATE NOCASE ASC`
      )
      .all(roomId) as Array<{
      id: string;
      room_id: string;
      handle: string;
      created_by: string | null;
    }>;

    if (groupRows.length === 0) {
      return [];
    }

    const placeholders = groupRows.map(() => '?').join(', ');
    const memberRows = this.db
      .prepare(
        `SELECT group_id, user_id
         FROM room_mention_group_members
         WHERE group_id IN (${placeholders})`
      )
      .all(...groupRows.map((g) => g.id)) as Array<{ group_id: string; user_id: string }>;

    const membersByGroup = new Map<string, string[]>();
    for (const m of memberRows) {
      let list = membersByGroup.get(m.group_id);
      if (!list) {
        list = [];
        membersByGroup.set(m.group_id, list);
      }
      list.push(m.user_id);
    }

    return groupRows.map((g) => ({
      id: g.id,
      roomId: g.room_id,
      handle: g.handle,
      memberIds: membersByGroup.get(g.id) ?? [],
      createdBy: g.created_by,
    }));
  }

  saveMentionGroup(params: {
    roomId: string;
    requesterUserId: string;
    groupId?: string;
    rawHandle: string;
    memberIds: string[];
  }): { ok: true; group: MentionGroup } | { ok: false; error: string } {
    const room = this.getRoomById(params.roomId);
    if (
      !room ||
      room.type !== 'group' ||
      room.mode !== 'standard' ||
      !this.canAccessRoom(params.roomId, params.requesterUserId)
    ) {
      return { ok: false, error: 'このルームでメンショングループを編集する権限がありません。' };
    }

    const handle = params.rawHandle.trim().replace(/^@/, '');
    if (!MENTION_GROUP_HANDLE_PATTERN.test(handle)) {
      return {
        ok: false,
        error: 'グループ名は2〜20文字の半角英数字・記号（_ -）で入力してください。',
      };
    }
    if (handle.toLowerCase() === 'all' || handle.toLowerCase() === 'here') {
      return { ok: false, error: `@${handle} は予約語のため使用できません。` };
    }

    const roomParticipantSet = new Set(this.getRoomParticipantIds(params.roomId));
    const validMemberIds = Array.from(new Set(params.memberIds)).filter((id) =>
      roomParticipantSet.has(id)
    );
    if (validMemberIds.length === 0) {
      return { ok: false, error: 'グループに含めるメンバーを1人以上選択してください。' };
    }

    const duplicate = this.db
      .prepare('SELECT id FROM room_mention_groups WHERE room_id = ? AND handle = ?')
      .get(params.roomId, handle) as { id: string } | undefined;

    if (duplicate && duplicate.id !== params.groupId) {
      return { ok: false, error: `このルームにはすでに @${handle} グループが存在します。` };
    }

    let groupId = params.groupId;
    if (groupId) {
      const existing = this.db
        .prepare('SELECT id FROM room_mention_groups WHERE id = ? AND room_id = ?')
        .get(groupId, params.roomId);
      if (!existing) {
        return { ok: false, error: '編集対象のグループが見つかりません。' };
      }
      this.db
        .prepare('UPDATE room_mention_groups SET handle = ? WHERE id = ?')
        .run(handle, groupId);
      this.db.prepare('DELETE FROM room_mention_group_members WHERE group_id = ?').run(groupId);
    } else {
      groupId = randomUUID().slice(0, 8);
      this.db
        .prepare(
          `INSERT INTO room_mention_groups (id, room_id, handle, created_by, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(groupId, params.roomId, handle, params.requesterUserId, new Date().toISOString());
    }

    const insertMember = this.db.prepare(
      'INSERT OR IGNORE INTO room_mention_group_members (group_id, user_id) VALUES (?, ?)'
    );
    for (const memberId of validMemberIds) {
      insertMember.run(groupId, memberId);
    }

    return {
      ok: true,
      group: {
        id: groupId,
        roomId: params.roomId,
        handle,
        memberIds: validMemberIds,
        createdBy: params.requesterUserId,
      },
    };
  }

  deleteMentionGroup(
    roomId: string,
    groupId: string,
    requesterUserId: string
  ): { ok: true } | { ok: false; error: string } {
    if (!this.canAccessRoom(roomId, requesterUserId)) {
      return { ok: false, error: 'このルームで操作する権限がありません。' };
    }
    const res = this.db
      .prepare('DELETE FROM room_mention_groups WHERE id = ? AND room_id = ?')
      .run(groupId, roomId);
    if (res.changes === 0) {
      return { ok: false, error: '対象のグループが見つかりません。' };
    }
    return { ok: true };
  }

  // ===== 管理者お知らせ =====
}
