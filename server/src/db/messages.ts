import {
  MAX_ROOM_MESSAGES_FETCH,
  MessageRow,
  ReactionRow,
  normalizeAvatarColor,
  formatTimeFromIso,
} from './models';

import { randomUUID } from 'node:crypto';

import { DatabaseSync } from 'node:sqlite';

import {
  type AvatarColor,
  type ChatMessage,
  type MessageReaction,
  type MessageType,
} from '../../../shared/types';

import type { PollsRepository } from './polls';
import type { RoomsRepository } from './rooms';
export class MessagesRepository {
  constructor(
    private readonly db: DatabaseSync,
    private readonly rooms: RoomsRepository,
    private readonly polls: PollsRepository
  ) {}
  getMessageById(messageId: string): {
    id: string;
    roomId: string;
    senderId: string;
    text: string;
    type: MessageType;
  } | null {
    const row = this.db
      .prepare('SELECT id, room_id, sender_id, text, type FROM messages WHERE id = ?')
      .get(messageId) as
      | { id: string; room_id: string; sender_id: string; text: string; type: MessageType }
      | undefined;
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      roomId: row.room_id,
      senderId: row.sender_id,
      text: row.text,
      type: row.type,
    };
  }

  // ===== メッセージ・スレッド・ピン留め・リアクション =====

  private hydrateMessages(rows: MessageRow[]): ChatMessage[] {
    if (rows.length === 0) {
      return [];
    }

    const ids = rows.map((r) => r.id);
    const placeholders = ids.map(() => '?').join(', ');

    const cards = this.polls.cards(ids);
    const reactionsByMsg = new Map<string, ReactionRow[]>();
    const reactionRows = this.db
      .prepare(
        `SELECT message_id, user_id, emoji
         FROM message_reactions
         WHERE message_id IN (${placeholders})
         ORDER BY created_at ASC`
      )
      .all(...ids) as unknown as ReactionRow[];

    for (const r of reactionRows) {
      let list = reactionsByMsg.get(r.message_id);
      if (!list) {
        list = [];
        reactionsByMsg.set(r.message_id, list);
      }
      list.push(r);
    }

    const threadStatsByParent = new Map<string, { count: number; lastCreatedAt: string }>();
    const threadStatRows = this.db
      .prepare(
        `SELECT parent_message_id, COUNT(*) AS cnt, MAX(created_at) AS last_created_at
         FROM messages
         WHERE parent_message_id IN (${placeholders})
         GROUP BY parent_message_id`
      )
      .all(...ids) as Array<{
      parent_message_id: string;
      cnt: number;
      last_created_at: string;
    }>;

    for (const s of threadStatRows) {
      threadStatsByParent.set(s.parent_message_id, {
        count: Number(s.cnt ?? 0),
        lastCreatedAt: s.last_created_at,
      });
    }

    return rows.map((row) => {
      const anonymous = row.sender_id === 'anonymous';
      const stat = threadStatsByParent.get(row.id);
      return {
        id: row.id,
        poll: cards.get(row.id),
        roomId: row.room_id,
        type: row.type,
        text: row.text,
        imageUrl: row.image_url,
        imageExpired: row.image_expired === 1,
        editedAt: row.edited_at,
        parentMessageId: row.parent_message_id ?? null,
        replyCount: stat ? stat.count : 0,
        lastReplyTime: stat ? formatTimeFromIso(stat.lastCreatedAt) : null,
        pinnedAt: row.pinned_at ?? null,
        pinnedByName: anonymous ? null : (row.pinned_by_name ?? null),
        senderId: row.sender_id,
        senderName: row.sender_name,
        senderAvatarColor: anonymous ? 'slate' : normalizeAvatarColor(row.sender_avatar_color),
        time: formatTimeFromIso(row.created_at),
        createdAt: row.created_at,
        reactions: this.groupReactionsByEmoji(reactionsByMsg.get(row.id) ?? [], anonymous),
      };
    });
  }

  getHydratedMessageById(messageId: string): ChatMessage | null {
    const row = this.db
      .prepare(
        `SELECT
           m.id,
           m.room_id,
           m.type,
           m.text,
           m.image_url,
           m.image_expired,
           m.edited_at,
           m.parent_message_id,
           m.pinned_at,
           pb.display_name AS pinned_by_name,
           m.sender_id,
           CASE
             WHEN m.type = 'chat' THEN COALESCE(u.display_name, m.sender_name)
             ELSE m.sender_name
           END AS sender_name,
           COALESCE(u.avatar_color, 'amber') AS sender_avatar_color,
           m.created_at
         FROM messages m
         LEFT JOIN users u ON u.id = m.sender_id
         LEFT JOIN users pb ON pb.id = m.pinned_by
         WHERE m.id = ?`
      )
      .get(messageId) as MessageRow | undefined;

    if (!row) {
      return null;
    }
    return this.hydrateMessages([row])[0] ?? null;
  }

  appendMessage(params: {
    roomId: string;
    type: MessageType;
    text: string;
    imageUrl?: string | null;
    parentMessageId?: string | null;
    senderId: string;
    senderName: string;
    senderAvatarColor?: AvatarColor;
  }): ChatMessage {
    const anonymous =
      this.rooms.getRoomById(params.roomId)?.mode === 'anonymous' && params.type === 'chat';
    if (anonymous) {
      const senderId = params.senderId;
      return this.insertAnonymous(params, senderId);
    }
    return this.insertMessage(params);
  }

  private insertAnonymous(
    params: Parameters<MessagesRepository['appendMessage']>[0],
    senderId: string
  ) {
    const message = this.insertMessage({
      ...params,
      senderId: 'anonymous',
      senderName: '匿名',
      senderAvatarColor: 'slate',
    });
    const author = this.db
      .prepare(
        `INSERT INTO anonymous_authors(message_id,user_id,login_id,display_name)
      SELECT ?,id,login_id,display_name FROM users WHERE id=?`
      )
      .run(message.id, senderId);
    if (!author.changes) throw Error('投稿者が見つかりません。');
    return message;
  }

  private insertMessage(params: Parameters<MessagesRepository['appendMessage']>[0]): ChatMessage {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const imageUrl = params.imageUrl ?? null;
    const parentMessageId = params.parentMessageId ?? null;

    this.db
      .prepare(
        `INSERT INTO messages
           (id, room_id, type, text, image_url, edited_at, parent_message_id, pinned_at, pinned_by, sender_id, sender_name, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?, NULL, NULL, ?, ?, ?)`
      )
      .run(
        id,
        params.roomId,
        params.type,
        params.text,
        imageUrl,
        parentMessageId,
        params.senderId,
        params.senderName,
        createdAt
      );

    return {
      id,
      roomId: params.roomId,
      type: params.type,
      text: params.text,
      imageUrl,
      imageExpired: false,
      editedAt: null,
      parentMessageId,
      replyCount: 0,
      lastReplyTime: null,
      pinnedAt: null,
      pinnedByName: null,
      senderId: params.senderId,
      senderName: params.senderName,
      senderAvatarColor: params.senderAvatarColor ?? 'amber',
      time: formatTimeFromIso(createdAt),
      createdAt,
      reactions: [],
    };
  }

  getThreadMeta(parentMessageId: string): { replyCount: number; lastReplyTime: string | null } {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt, MAX(created_at) AS last_created_at
         FROM messages
         WHERE parent_message_id = ?`
      )
      .get(parentMessageId) as { cnt: number; last_created_at: string | null };

    return {
      replyCount: Number(row?.cnt ?? 0),
      lastReplyTime: row?.last_created_at ? formatTimeFromIso(row.last_created_at) : null,
    };
  }

  getThreadParticipantIds(parentMessageId: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT sender_id
         FROM messages
         WHERE (id = ? OR parent_message_id = ?) AND type = 'chat'`
      )
      .all(parentMessageId, parentMessageId) as Array<{ sender_id: string }>;
    return rows.map((r) => r.sender_id);
  }

  getThreadReplies(
    parentMessageId: string,
    userId: string
  ):
    | { ok: true; parentMessage: ChatMessage; replies: ChatMessage[] }
    | { ok: false; error: string } {
    const parentMessage = this.getHydratedMessageById(parentMessageId);
    if (!parentMessage || parentMessage.type !== 'chat' || parentMessage.parentMessageId !== null) {
      return { ok: false, error: 'スレッド元のメッセージが見つかりません。' };
    }
    if (!this.rooms.canAccessRoom(parentMessage.roomId, userId)) {
      return { ok: false, error: 'このスレッドを閲覧する権限がありません。' };
    }

    const rows = this.db
      .prepare(
        `SELECT
           m.id,
           m.room_id,
           m.type,
           m.text,
           m.image_url,
           m.image_expired,
           m.edited_at,
           m.parent_message_id,
           m.pinned_at,
           pb.display_name AS pinned_by_name,
           m.sender_id,
           COALESCE(u.display_name, m.sender_name) AS sender_name,
           COALESCE(u.avatar_color, 'amber') AS sender_avatar_color,
           m.created_at
         FROM messages m
         LEFT JOIN users u ON u.id = m.sender_id
         LEFT JOIN users pb ON pb.id = m.pinned_by
         WHERE m.parent_message_id = ?
         ORDER BY m.created_at ASC
         LIMIT 200`
      )
      .all(parentMessageId) as unknown as MessageRow[];

    return {
      ok: true,
      parentMessage,
      replies: this.hydrateMessages(rows),
    };
  }

  getPinnedMessages(roomId: string): ChatMessage[] {
    const rows = this.db
      .prepare(
        `SELECT
           m.id,
           m.room_id,
           m.type,
           m.text,
           m.image_url,
           m.image_expired,
           m.edited_at,
           m.parent_message_id,
           m.pinned_at,
           pb.display_name AS pinned_by_name,
           m.sender_id,
           COALESCE(u.display_name, m.sender_name) AS sender_name,
           COALESCE(u.avatar_color, 'amber') AS sender_avatar_color,
           m.created_at
         FROM messages m
         LEFT JOIN users u ON u.id = m.sender_id
         LEFT JOIN users pb ON pb.id = m.pinned_by
         WHERE m.room_id = ?
           AND m.type = 'chat'
           AND m.parent_message_id IS NULL
           AND m.pinned_at IS NOT NULL
         ORDER BY m.pinned_at DESC
         LIMIT 50`
      )
      .all(roomId) as unknown as MessageRow[];

    return this.hydrateMessages(rows);
  }

  setMessagePinned(
    messageId: string,
    userId: string,
    pinned: boolean
  ):
    | { ok: true; roomId: string; message: ChatMessage; pinnedMessages: ChatMessage[] }
    | { ok: false; error: string } {
    const existing = this.db
      .prepare('SELECT id, room_id, type, parent_message_id FROM messages WHERE id = ?')
      .get(messageId) as
      | { id: string; room_id: string; type: MessageType; parent_message_id: string | null }
      | undefined;

    if (!existing || existing.type !== 'chat') {
      return { ok: false, error: '対象のメッセージが見つかりません。' };
    }
    if (existing.parent_message_id !== null) {
      return {
        ok: false,
        error: 'スレッド返信はピン留めできません（親メッセージをピン留めしてください）。',
      };
    }
    if (!this.rooms.canAccessRoom(existing.room_id, userId)) {
      return { ok: false, error: 'このルームのメッセージをピン留めする権限がありません。' };
    }

    if (pinned) {
      this.db
        .prepare('UPDATE messages SET pinned_at = ?, pinned_by = ? WHERE id = ?')
        .run(
          new Date().toISOString(),
          this.rooms.getRoomById(existing.room_id)?.mode === 'anonymous' ? null : userId,
          messageId
        );
    } else {
      this.db
        .prepare('UPDATE messages SET pinned_at = NULL, pinned_by = NULL WHERE id = ?')
        .run(messageId);
    }

    const updated = this.getHydratedMessageById(messageId);
    if (!updated) {
      return { ok: false, error: 'メッセージの取得に失敗しました。' };
    }

    return {
      ok: true,
      roomId: existing.room_id,
      message: updated,
      pinnedMessages: this.getPinnedMessages(existing.room_id),
    };
  }

  editMessage(
    messageId: string,
    userId: string,
    rawText: string
  ): { ok: true; message: ChatMessage } | { ok: false; error: string } {
    const existing = this.db
      .prepare('SELECT id, room_id, type, sender_id, image_url FROM messages WHERE id = ?')
      .get(messageId) as
      | {
          id: string;
          room_id: string;
          type: MessageType;
          sender_id: string;
          image_url: string | null;
        }
      | undefined;

    if (
      !existing ||
      existing.type !== 'chat' ||
      !this.rooms.canAccessRoom(existing.room_id, userId)
    ) {
      return { ok: false, error: '対象のメッセージが見つかりません。' };
    }
    if (existing.sender_id !== userId) {
      return { ok: false, error: '自分のメッセージのみ編集できます。' };
    }

    if (this.polls.cards([messageId]).has(messageId))
      return { ok: false, error: '集計は編集できません。' };
    const trimmed = rawText.trim();
    if (!trimmed && !existing.image_url) {
      return { ok: false, error: 'メッセージを入力してください。' };
    }
    if (trimmed.length > 2000) {
      return { ok: false, error: 'メッセージは2000文字以内で入力してください。' };
    }

    const editedAt = new Date().toISOString();
    this.db
      .prepare('UPDATE messages SET text = ?, edited_at = ? WHERE id = ?')
      .run(trimmed, editedAt, messageId);

    const updated = this.getHydratedMessageById(messageId);
    if (!updated) {
      return { ok: false, error: 'メッセージの取得に失敗しました。' };
    }
    return { ok: true, message: updated };
  }

  deleteMessage(
    messageId: string,
    userId: string
  ):
    | {
        ok: true;
        roomId: string;
        parentMessageId: string | null;
        deletedImageUrls: string[];
        wasPinned: boolean;
      }
    | { ok: false; error: string } {
    const existing = this.db
      .prepare(
        'SELECT id, room_id, type, sender_id, image_url, parent_message_id, pinned_at FROM messages WHERE id = ?'
      )
      .get(messageId) as
      | {
          id: string;
          room_id: string;
          type: MessageType;
          sender_id: string;
          image_url: string | null;
          parent_message_id: string | null;
          pinned_at: string | null;
        }
      | undefined;

    if (
      !existing ||
      existing.type !== 'chat' ||
      !this.rooms.canAccessRoom(existing.room_id, userId)
    ) {
      return { ok: false, error: '対象のメッセージが見つかりません。' };
    }
    const canModerate =
      this.rooms.getRoomById(existing.room_id)?.mode === 'anonymous' &&
      this.db
        .prepare("SELECT 1 FROM users WHERE id=? AND role='admin' AND is_banned=0")
        .get(userId);
    if (!canModerate && this.polls.cards([messageId]).has(messageId))
      return { ok: false, error: '集計は削除できません。' };
    if (existing.sender_id !== userId && !canModerate) {
      return { ok: false, error: 'この投稿は削除できません。' };
    }

    const deletedImageUrls: string[] = [];
    if (existing.image_url) {
      deletedImageUrls.push(existing.image_url);
    }

    // 親メッセージ削除時は配下のスレッド返信と添付画像も合わせて削除
    if (existing.parent_message_id === null) {
      const replyImages = this.db
        .prepare(
          'SELECT image_url FROM messages WHERE parent_message_id = ? AND image_url IS NOT NULL'
        )
        .all(messageId) as Array<{ image_url: string }>;
      for (const row of replyImages) {
        deletedImageUrls.push(row.image_url);
      }
      this.db.prepare('DELETE FROM messages WHERE parent_message_id = ?').run(messageId);
    }

    this.db.prepare('DELETE FROM messages WHERE id = ?').run(messageId);
    return {
      ok: true,
      roomId: existing.room_id,
      parentMessageId: existing.parent_message_id,
      deletedImageUrls,
      wasPinned: Boolean(existing.pinned_at),
    };
  }

  private groupReactionsByEmoji(rows: ReactionRow[], anonymous = false): MessageReaction[] {
    const byEmoji = new Map<string, string[]>();
    for (const row of rows) {
      let list = byEmoji.get(row.emoji);
      if (!list) {
        list = [];
        byEmoji.set(row.emoji, list);
      }
      list.push(row.user_id);
    }
    return Array.from(byEmoji.entries()).map(([emoji, userIds]) => ({
      emoji,
      ...(anonymous ? { count: userIds.length, userIds: [] } : { userIds }),
    }));
  }

  getReactionsForMessage(messageId: string): MessageReaction[] {
    const rows = this.db
      .prepare(
        `SELECT message_id, user_id, emoji
         FROM message_reactions
         WHERE message_id = ?
         ORDER BY created_at ASC`
      )
      .all(messageId) as unknown as ReactionRow[];
    return this.groupReactionsByEmoji(
      rows,
      this.getMessageById(messageId)?.senderId === 'anonymous'
    );
  }

  toggleMessageReaction(
    messageId: string,
    userId: string,
    emoji: string,
    allowedReactions: readonly string[]
  ):
    | { ok: true; roomId: string; messageId: string; added: boolean; reactions: MessageReaction[] }
    | { ok: false; error: string } {
    if (!allowedReactions.includes(emoji)) {
      return { ok: false, error: '使用できないリアクションです。' };
    }

    const msg = this.db
      .prepare('SELECT id, room_id, type FROM messages WHERE id = ?')
      .get(messageId) as { id: string; room_id: string; type: MessageType } | undefined;

    if (!msg || msg.type !== 'chat') {
      return { ok: false, error: '対象のメッセージが見つかりません。' };
    }
    if (!this.rooms.canAccessRoom(msg.room_id, userId)) {
      return { ok: false, error: 'このメッセージにはリアクションできません。' };
    }

    const existing = this.db
      .prepare('SELECT 1 FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
      .get(messageId, userId, emoji);

    if (existing) {
      this.db
        .prepare('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
        .run(messageId, userId, emoji);
    } else {
      this.db
        .prepare(
          'INSERT INTO message_reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)'
        )
        .run(messageId, userId, emoji, new Date().toISOString());
    }

    return {
      ok: true,
      roomId: msg.room_id,
      messageId,
      added: !existing,
      reactions: this.getReactionsForMessage(messageId),
    };
  }

  getRoomMessages(roomId: string): ChatMessage[] {
    const rows = this.db
      .prepare(
        `SELECT
           m.id,
           m.room_id,
           m.type,
           m.text,
           m.image_url,
           m.image_expired,
           m.edited_at,
           m.parent_message_id,
           m.pinned_at,
           pb.display_name AS pinned_by_name,
           m.sender_id,
           CASE
             WHEN m.type = 'chat' THEN COALESCE(u.display_name, m.sender_name)
             ELSE m.sender_name
           END AS sender_name,
           COALESCE(u.avatar_color, 'amber') AS sender_avatar_color,
           m.created_at
         FROM (
           SELECT * FROM messages
           WHERE room_id = ? AND parent_message_id IS NULL
           ORDER BY created_at DESC
           LIMIT ?
         ) m
         LEFT JOIN users u ON u.id = m.sender_id
         LEFT JOIN users pb ON pb.id = m.pinned_by
         ORDER BY m.created_at ASC`
      )
      .all(roomId, MAX_ROOM_MESSAGES_FETCH) as unknown as MessageRow[];

    return this.hydrateMessages(rows);
  }

  listReferencedImageUrls(): Set<string> {
    const rows = this.db
      .prepare('SELECT image_url FROM messages WHERE image_url IS NOT NULL')
      .all() as Array<{ image_url: string }>;
    return new Set(rows.map((r) => r.image_url));
  }

  canUserAccessUploadedImage(userId: string, imageUrl: string): boolean {
    const row = this.db
      .prepare(
        `SELECT 1
         FROM messages m
         JOIN room_participants rp ON rp.room_id = m.room_id
         JOIN rooms r ON r.id=m.room_id
         WHERE m.image_url = ? AND rp.user_id = ? AND (r.mode<>'personal' OR r.created_by=rp.user_id)
         LIMIT 1`
      )
      .get(imageUrl, userId);
    return Boolean(row);
  }

  cleanupExpiredImages(
    retentionDays: number,
    nowMs = Date.now()
  ): { expiredImageUrls: string[]; affectedMessageIds: string[] } {
    if (!Number.isFinite(retentionDays) || retentionDays <= 0) {
      return { expiredImageUrls: [], affectedMessageIds: [] };
    }
    const cutoffIso = new Date(nowMs - retentionDays * 24 * 60 * 60 * 1000).toISOString();
    const expiredRows = this.db
      .prepare(
        `SELECT id, image_url
         FROM messages
         WHERE image_url IS NOT NULL AND created_at < ?`
      )
      .all(cutoffIso) as Array<{ id: string; image_url: string }>;

    if (expiredRows.length === 0) {
      return { expiredImageUrls: [], affectedMessageIds: [] };
    }

    const updateStmt = this.db.prepare(
      'UPDATE messages SET image_url = NULL, image_expired = 1 WHERE id = ?'
    );
    for (const row of expiredRows) {
      updateStmt.run(row.id);
    }

    return {
      expiredImageUrls: expiredRows.map((r) => r.image_url),
      affectedMessageIds: expiredRows.map((r) => r.id),
    };
  }

  searchRoomMessages(
    roomId: string,
    userId: string,
    rawQuery: string
  ): { ok: true; messages: ChatMessage[] } | { ok: false; error: string } {
    if (!this.rooms.canAccessRoom(roomId, userId)) {
      return { ok: false, error: 'このルームのメッセージを検索する権限がありません。' };
    }

    const query = rawQuery.trim();
    if (!query) {
      return { ok: true, messages: [] };
    }

    const escaped = query.replace(/[\\%_]/g, (ch) => `\\${ch}`);
    const pattern = `%${escaped}%`;

    const rows = this.db
      .prepare(
        `SELECT
           m.id,
           m.room_id,
           m.type,
           m.text,
           m.image_url,
           m.image_expired,
           m.edited_at,
           m.parent_message_id,
           m.pinned_at,
           pb.display_name AS pinned_by_name,
           m.sender_id,
           COALESCE(u.display_name, m.sender_name) AS sender_name,
           COALESCE(u.avatar_color, 'amber') AS sender_avatar_color,
           m.created_at
         FROM messages m
         LEFT JOIN users u ON u.id = m.sender_id
         LEFT JOIN users pb ON pb.id = m.pinned_by
         WHERE m.room_id = ?
           AND m.type = 'chat'
           AND (
             m.text LIKE ? ESCAPE '\\'
             OR COALESCE(u.display_name, m.sender_name) LIKE ? ESCAPE '\\'
           )
         ORDER BY m.created_at DESC
         LIMIT 50`
      )
      .all(roomId, pattern, pattern) as unknown as MessageRow[];

    return {
      ok: true,
      messages: this.hydrateMessages(rows),
    };
  }
}
