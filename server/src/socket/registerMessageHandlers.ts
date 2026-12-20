import { extractMentionHandles, resolveMentions } from '../services/mentions';
import { onEvent } from './validation';
import {
  canAttach,
  finishUpload,
  isValidLocalUploadUrl,
  removeUploadedImageIfExists,
} from '../lib/uploads';
import { truncatePreview, userChannel, type ChatSocket, type SocketContext } from './context';

const MAX_MESSAGE_LENGTH = 2000;
export function registerMessageHandlers(socket: ChatSocket, ctx: SocketContext): void {
  const { db, io, presence, typing, config } = ctx;

  onEvent(socket, 'activity:mark-read', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback?.({ ok: false, error: '認証が必要です。' });
      return;
    }

    db.notifications.markActivitiesRead(entry.user.id, payload?.activityId);
    ctx.emitActivitiesUpdatedForUser(entry.user.id);
    callback?.({ ok: true });
  });

  onEvent(socket, 'typing:update', (payload) => {
    const entry = presence.getSocket(socket.id);
    if (!entry || !entry.roomId || payload?.roomId !== entry.roomId) {
      return;
    }
    const parentMessageId =
      typeof payload?.parentMessageId === 'string' && payload.parentMessageId.trim()
        ? payload.parentMessageId.trim()
        : null;
    if (payload.isTyping) {
      typing.setTyping(entry.roomId, entry.user.id, entry.user.displayName, parentMessageId);
    } else {
      typing.clearScope(entry.roomId, entry.user.id, parentMessageId);
    }
  });

  onEvent(socket, 'thread:load', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }
    const result = db.messages.getThreadReplies(payload?.parentMessageId ?? '', entry.user.id);
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }
    callback({
      ok: true,
      parentMessage: result.parentMessage,
      replies: result.replies,
    });
  });

  onEvent(socket, 'message:pin', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }
    const result = db.messages.setMessagePinned(
      payload?.messageId ?? '',
      entry.user.id,
      Boolean(payload?.pinned)
    );
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    io.to(result.roomId).emit('message:updated', result.message);
    io.to(result.roomId).emit('room:pins-updated', {
      roomId: result.roomId,
      pinnedMessages: result.pinnedMessages,
    });
    callback({
      ok: true,
      message: result.message,
      pinnedMessages: result.pinnedMessages,
    });
  });

  onEvent(socket, 'message:send', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry || !entry.roomId) {
      callback?.({ ok: false, error: 'ルームに参加していません。' });
      return;
    }

    const room = db.rooms.getRoomById(entry.roomId);
    if (!room || !db.rooms.canAccessRoom(entry.roomId, entry.user.id)) {
      callback?.({ ok: false, error: 'このルームへの送信権限がありません。' });
      return;
    }

    if (room.type === 'dm') {
      const participants = db.rooms.getRoomParticipantIds(room.id);
      const peerId = participants.find((id) => id !== entry.user.id);
      if (
        !peerId ||
        db.users.isBlockedEitherWay(entry.user.id, peerId) ||
        !db.friends.areFriends(entry.user.id, peerId)
      ) {
        callback?.({
          ok: false,
          error: 'フレンド解除またはブロック中のためメッセージを送信できません。',
        });
        return;
      }
    }

    const rawParentId =
      typeof payload?.parentMessageId === 'string' ? payload.parentMessageId.trim() : '';
    let parentMessageId: string | null = null;
    if (rawParentId) {
      const parentMsg = db.messages.getHydratedMessageById(rawParentId);
      if (
        !parentMsg ||
        parentMsg.roomId !== entry.roomId ||
        parentMsg.type !== 'chat' ||
        parentMsg.parentMessageId !== null
      ) {
        callback?.({ ok: false, error: '返信先のスレッド元メッセージが見つかりません。' });
        return;
      }
      parentMessageId = parentMsg.id;
    }

    const trimmed = (payload?.text ?? '').trim();
    const rawImageUrl = typeof payload?.imageUrl === 'string' ? payload.imageUrl.trim() : '';
    let imageUrl: string | null = null;
    if (rawImageUrl) {
      if (!isValidLocalUploadUrl(rawImageUrl) || !canAttach(rawImageUrl, entry.user.id)) {
        callback?.({ ok: false, error: '不正な画像URLです。' });
        return;
      }
      imageUrl = rawImageUrl;
    }

    if (!trimmed && !imageUrl) {
      callback?.({ ok: false, error: 'メッセージが空です。' });
      return;
    }
    if (trimmed.length > MAX_MESSAGE_LENGTH) {
      callback?.({
        ok: false,
        error: `メッセージは${MAX_MESSAGE_LENGTH}文字以内で入力してください。`,
      });
      return;
    }

    typing.clearScope(entry.roomId, entry.user.id, parentMessageId);

    const message = db.messages.appendMessage({
      roomId: entry.roomId,
      type: 'chat',
      text: trimmed,
      imageUrl,
      parentMessageId,
      senderId: entry.user.id,
      senderName: entry.user.displayName,
      senderAvatarColor: entry.user.avatarColor,
    });

    if (imageUrl) finishUpload(imageUrl);
    io.to(entry.roomId).emit('message:new', message);

    if (parentMessageId) {
      const meta = db.messages.getThreadMeta(parentMessageId);
      io.to(entry.roomId).emit('thread:meta-updated', {
        roomId: entry.roomId,
        parentMessageId,
        replyCount: meta.replyCount,
        lastReplyTime: meta.lastReplyTime,
      });
    }

    const roomParticipants = db.rooms.getRoomParticipants(entry.roomId);
    for (const participant of roomParticipants) {
      if (
        participant.id === entry.user.id ||
        presence.isUserViewingRoom(participant.id, entry.roomId)
      ) {
        db.rooms.markRoomRead(participant.id, entry.roomId, message.createdAt);
      }
      if (room.type === 'group') {
        ctx.emitRoomsUpdatedForUser(participant.id);
      } else {
        ctx.emitDmsUpdatedForUser(participant.id);
      }
    }

    const mentionedHandles = extractMentionHandles(trimmed);
    const mentionTargets = resolveMentions(
      mentionedHandles,
      entry.user.id,
      room.type === 'group',
      roomParticipants,
      mentionedHandles.size && room.type === 'group'
        ? db.rooms.listMentionGroupsForRoom(entry.roomId)
        : []
    );
    if (mentionTargets.size > 0) {
      const displayRoomName = room.type === 'dm' ? entry.user.displayName : room.name;
      for (const [targetUserId, mentionLabel] of mentionTargets.entries()) {
        const placeLabel = room.type === 'dm' ? '個人チャット' : `「${room.name}」`;
        db.notifications.addActivity({
          userId: targetUserId,
          kind: 'mention',
          actorName: entry.user.displayName,
          actorLoginId: entry.user.loginId,
          roomId: room.id,
          roomName: displayRoomName,
          messageId: message.id,
          summary: `${entry.user.displayName} さんが ${placeLabel} で ${mentionLabel} をメンション: ${truncatePreview(trimmed)}`,
        });
        ctx.emitActivitiesUpdatedForUser(targetUserId);

        io.to(userChannel(targetUserId)).emit('mention:notify', {
          roomId: room.id,
          roomName: displayRoomName,
          isDm: room.type === 'dm',
          senderName: entry.user.displayName,
          senderLoginId: entry.user.loginId,
          mentionLabel,
          text: trimmed,
        });
      }
    }

    if (room.type === 'dm') {
      for (const participant of roomParticipants) {
        if (
          participant.id !== entry.user.id &&
          !mentionTargets.has(participant.id) &&
          !presence.isUserViewingRoom(participant.id, room.id)
        ) {
          io.to(userChannel(participant.id)).emit('dm:notify', {
            roomId: room.id,
            senderId: entry.user.id,
            senderName: entry.user.displayName,
            text: trimmed || '[画像]',
          });
        }
      }
    }

    callback?.({ ok: true });
  });

  onEvent(socket, 'message:edit', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const result = db.messages.editMessage(
      payload?.messageId ?? '',
      entry.user.id,
      payload?.text ?? ''
    );
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    io.to(result.message.roomId).emit('message:updated', result.message);
    if (result.message.pinnedAt) {
      io.to(result.message.roomId).emit('room:pins-updated', {
        roomId: result.message.roomId,
        pinnedMessages: db.messages.getPinnedMessages(result.message.roomId),
      });
    }
    const room = db.rooms.getRoomById(result.message.roomId);
    if (room?.type === 'dm') {
      for (const participantId of db.rooms.getRoomParticipantIds(room.id)) {
        ctx.emitDmsUpdatedForUser(participantId);
      }
    }
    callback({ ok: true, message: result.message });
  });

  onEvent(socket, 'message:delete', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const result = db.transaction(() =>
      db.messages.deleteMessage(payload.messageId, entry.user.id)
    );
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    for (const imgUrl of result.deletedImageUrls) {
      removeUploadedImageIfExists(imgUrl);
    }
    io.to(result.roomId).emit('message:deleted', {
      roomId: result.roomId,
      messageId: payload.messageId,
      parentMessageId: result.parentMessageId,
    });

    if (result.parentMessageId) {
      const meta = db.messages.getThreadMeta(result.parentMessageId);
      io.to(result.roomId).emit('thread:meta-updated', {
        roomId: result.roomId,
        parentMessageId: result.parentMessageId,
        replyCount: meta.replyCount,
        lastReplyTime: meta.lastReplyTime,
      });
    }

    if (result.wasPinned) {
      io.to(result.roomId).emit('room:pins-updated', {
        roomId: result.roomId,
        pinnedMessages: db.messages.getPinnedMessages(result.roomId),
      });
    }

    const room = db.rooms.getRoomById(result.roomId);
    if (room?.type === 'dm') {
      for (const participantId of db.rooms.getRoomParticipantIds(room.id)) {
        ctx.emitDmsUpdatedForUser(participantId);
      }
    }
    callback({ ok: true });
  });

  onEvent(socket, 'message:react', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback?.({ ok: false, error: '認証が必要です。' });
      return;
    }

    const result = db.messages.toggleMessageReaction(
      payload?.messageId ?? '',
      entry.user.id,
      payload?.emoji ?? '',
      config.reactions
    );
    if (!result.ok) {
      callback?.({ ok: false, error: result.error });
      return;
    }

    io.to(result.roomId).emit('message:reactions', {
      roomId: result.roomId,
      messageId: result.messageId,
      reactions: result.reactions,
    });

    if (result.added) {
      const targetMsg = db.messages.getMessageById(result.messageId);
      if (targetMsg && targetMsg.senderId !== entry.user.id) {
        const room = db.rooms.getRoomById(result.roomId);
        const roomLabel = room?.type === 'dm' ? '個人チャット' : `「${room?.name ?? ''}」`;
        db.notifications.addActivity({
          userId: targetMsg.senderId,
          kind: 'reaction',
          actorName: entry.user.displayName,
          actorLoginId: entry.user.loginId,
          roomId: result.roomId,
          roomName: room?.type === 'dm' ? entry.user.displayName : (room?.name ?? null),
          messageId: targetMsg.id,
          summary: `${entry.user.displayName} さんが ${roomLabel} のあなたのメッセージに ${payload.emoji} でリアクションしました`,
        });
        ctx.emitActivitiesUpdatedForUser(targetMsg.senderId);
      }
    }

    callback?.({ ok: true });
  });

  onEvent(socket, 'message:search', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const result = db.messages.searchRoomMessages(
      payload?.roomId ?? '',
      entry.user.id,
      payload?.query ?? ''
    );
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }
    callback({ ok: true, messages: result.messages });
  });
}
