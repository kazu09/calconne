import { onEvent } from './validation';
import type { ChatSocket, SocketContext } from './context';
import { duplicateUploadedImage, removeUploadedImageIfExists } from '../lib/uploads';
import type { ChatMessage } from '../../../shared/types';

export function registerHistoryHandlers(socket: ChatSocket, ctx: SocketContext) {
  const { db, io, presence } = ctx;
  const userId = socket.data.user.id;
  const denied = { ok: false, error: '対象のメッセージを利用できません。' };
  function viewing(roomId: string) {
    return (
      presence.getSocket(socket.id)?.roomId === roomId && db.rooms.canAccessRoom(roomId, userId)
    );
  }

  onEvent(socket, 'message:history', (request, reply) => {
    if (!viewing(request.roomId)) return reply(denied);
    if (request.parentMessageId) {
      const parent = db.messages.getHydratedMessageById(request.parentMessageId);
      if (
        !parent ||
        parent.roomId !== request.roomId ||
        parent.parentMessageId ||
        parent.type !== 'chat'
      )
        return reply(denied);
    }
    const page = db.messages.history(request);
    reply(page ? { ok: true, page } : denied);
  });

  onEvent(socket, 'message:sources', ({ roomId, messageIds }, reply) => {
    if (!viewing(roomId)) return reply(denied);
    reply({ ok: true, sources: db.messages.visibleSources(roomId, messageIds, userId) });
  });

  onEvent(socket, 'message:forward', ({ messageId, destinationId, save }, reply) => {
    const user = socket.data.user;
    const roomId = presence.getSocket(socket.id)?.roomId;
    if (
      !roomId ||
      roomId === destinationId ||
      !viewing(roomId) ||
      db.rooms.getRoomById(roomId)?.mode === 'anonymous'
    )
      return reply(denied);
    const destination = db.rooms.getRoomById(destinationId);
    if (
      !destination ||
      destination.mode === 'anonymous' ||
      (destination.mode === 'personal') !== save ||
      !db.rooms.canPost(destinationId, userId)
    )
      return reply(denied);
    const source = db.messages.getHydratedMessageById(messageId);
    if (!source || source.roomId !== roomId || source.type !== 'chat' || source.poll)
      return reply(denied);
    if (!source.text && !source.imageUrl)
      return reply({ ok: false, error: '保存期限が切れた画像はコピーできません。' });
    let imageUrl: string | undefined;
    if (source.imageUrl) {
      const copy = duplicateUploadedImage(source.imageUrl, userId);
      if (!copy.ok) return reply(copy);
      imageUrl = copy.imageUrl;
    }
    let message: ChatMessage;
    try {
      message = db.transaction(() => {
        const snapshot = db.messages.appendMessage({
          roomId: destinationId,
          type: 'chat',
          senderId: user.id,
          senderName: user.displayName,
          senderAvatarColor: user.avatarColor,
          text: source.text,
          imageUrl,
        });
        db.messages.recordForward(snapshot.id, source.id);
        return { ...snapshot, forwarded: true };
      });
    } catch (error) {
      removeUploadedImageIfExists(imageUrl);
      throw error;
    }
    // 元の投稿IDはこの共有イベントに含めない。本文のメンションも再通知しない。
    io.to(destinationId).emit('message:new', message);
    ctx.refreshAfterPost(message, userId);
    reply({ ok: true });
  });
}
