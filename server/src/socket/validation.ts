import { z } from 'zod';
import type { ClientToServerEvents } from '../../../shared/types';
import type { ChatSocket } from './context';
import { SlidingWindowRateLimiter } from '../lib/rateLimit';

const id = z.string().min(1).max(100);
const flag = z.boolean();
const roomId = id,
  targetUserId = id,
  messageId = id,
  groupId = id,
  announcementId = id;
const room = { roomId },
  target = { targetUserId };
const memberIds = z.array(id).max(500);
const text = z.string().max(2000);
const reason = z.string().trim().min(1).max(500);
const cursor = z.strictObject({ id, createdAt: z.string().min(1).max(64) });
const fields = {
  'message:history': {
    roomId,
    parentMessageId: id.optional(),
    before: cursor.optional(),
    after: cursor.optional(),
    around: id.optional(),
  },
  'message:forward': { messageId, destinationId: roomId, save: flag },
  'message:sources': { roomId, messageIds: z.array(id).min(1).max(100) },
  'poll:create': {
    roomId,
    question: z.string().trim().min(1).max(200),
    options: z.array(z.string().trim().min(1).max(80)).min(2).max(4),
  },
  'poll:vote': { roomId, messageId, option: z.number().int().min(0).max(3) },
  'poll:close': { roomId, messageId },
  'session:init': { preferredRoomId: id.optional() },
  'user:update-profile': {
    displayName: id,
    avatarColor: z.enum(['amber', 'coral', 'emerald', 'sky', 'violet', 'slate']).optional(),
  },
  'user:update-theme': { theme: z.enum(['yellow', 'ocean', 'dark']) },
  'user:regenerate-friend-code': null,
  'user:update-friend-privacy': { allowIdFriendRequest: flag },
  'user:block': target,
  'user:unblock': target,
  'admin:list-users': null,
  'admin:get-registration-policy': null,
  'admin:update-registration-policy': {
    registrationMode: z.enum(['open', 'closed', 'invite']).optional(),
    regenerateInviteCode: flag.optional(),
  },
  'admin:set-role': { targetUserId, role: z.enum(['admin', 'user']) },
  'admin:set-banned': { targetUserId, isBanned: flag },
  'admin:reset-totp': target,
  'admin:reset-password': { targetUserId, reason },
  'admin:create-user': { loginId: id, displayName: id, reason },
  'friend:request': { targetLoginId: id },
  'friend:accept': { requestId: id },
  'friend:reject': { requestId: id },
  'friend:remove': { friendUserId: id },
  'room:join': room,
  'room:delete': room,
  'room:leave': room,
  'room:create': {
    mode: z.enum(['standard', 'anonymous', 'personal']).optional(),
    name: id,
    memberIds: memberIds.optional(),
  },
  'room:rename': { roomId, name: id },
  'room:invite': { roomId, targetUserId },
  'room:remove-member': { roomId, targetUserId },
  'mention-group:save': { roomId, groupId: groupId.optional(), handle: id, memberIds },
  'mention-group:delete': { roomId, groupId },
  'activity:mark-read': { activityId: id.optional() },
  'announcement:create': {
    title: z.string().max(200),
    body: z.string().max(5000),
    severity: z.enum(['info', 'warning', 'maintenance']),
  },
  'announcement:toggle': { announcementId, isActive: flag },
  'announcement:delete': { announcementId },
  'dm:open': target,
  'message:report': { messageId, reason: z.string().trim().min(1).max(500) },
  'message:send': {
    roomId: roomId.optional(),
    text: text.optional(),
    imageUrl: id.optional(),
    parentMessageId: id.optional(),
  },
  'thread:load': { parentMessageId: id },
  'message:pin': { messageId, pinned: flag },
  'typing:update': { roomId, isTyping: flag, parentMessageId: id.nullish() },
  'message:edit': { messageId, text },
  'message:delete': { messageId },
  'message:react': { messageId, emoji: z.string().max(16) },
  'message:search': { roomId, query: z.string().max(200) },
} satisfies Record<keyof ClientToServerEvents, z.ZodRawShape | null>;

const events = new SlidingWindowRateLimiter(10000, 100);
const sends = new SlidingWindowRateLimiter(10000, 15);

export function onEvent<K extends keyof ClientToServerEvents>(
  socket: ChatSocket,
  event: K,
  handle: ClientToServerEvents[K]
) {
  const shape = fields[event];
  const schema = shape && z.strictObject(shape);
  const listener = async (...args: unknown[]) => {
    const last = args.at(-1);
    const ack =
      typeof last === 'function' ? (args.pop() as (response: unknown) => void) : undefined;
    const reject = (error: string) => ack?.({ ok: false, error });
    try {
      const key = socket.data.user.id;
      if (
        !events.consume(key) ||
        (['message:send', 'message:forward', 'poll:create', 'poll:close'].includes(event) &&
          !sends.consume(key))
      )
        return reject('操作が集中しています。少し待ってください。');
      if (args.length !== (schema ? 1 : 0)) return reject('引数が不正です。');
      const parsed = schema?.safeParse(args[0]);
      if (parsed && !parsed.success) return reject('入力内容を確認してください。');
      const callback = ack ?? (() => {});
      await Reflect.apply(handle, undefined, parsed ? [parsed.data, callback] : [callback]);
    } catch {
      console.error('イベント処理エラー', event);
      reject('処理に失敗しました。');
    }
  };
  socket.on(event as keyof ClientToServerEvents, listener);
}
