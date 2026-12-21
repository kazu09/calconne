import { onEvent } from './validation';
import type { ChatSocket, SocketContext } from './context';
import type { ActionResult } from '../../../shared/types';

export function registerPollHandlers(socket: ChatSocket, ctx: SocketContext) {
  const { db, io, presence } = ctx;
  const userId = socket.data.user.id;
  // 回答済みかどうか、作成者かどうかは本人の接続にだけ返す。
  function operate(
    roomId: string,
    action: (user: ChatSocket['data']['user']) => ReturnType<typeof db.polls.create>,
    reply: (res: ActionResult) => void
  ) {
    if (presence.getSocket(socket.id)?.roomId !== roomId)
      return reply({ ok: false, error: '対象のルームを開いてください。' });
    const result = db.transaction(() => action(socket.data.user));
    if (!result.ok) return reply(result);
    if (result.updated) {
      io.to(roomId).emit('message:updated', result.updated);
      if (result.updated.pinnedAt)
        io.to(roomId).emit('room:pins-updated', {
          roomId,
          pinnedMessages: db.messages.getPinnedMessages(roomId),
        });
    }
    for (const id of presence.getSocketsForUser(userId)) {
      if (presence.getSocket(id)?.roomId === roomId)
        io.sockets.sockets.get(id)?.emit('poll:state', db.polls.state(roomId, userId));
    }
    if (result.message) {
      io.to(roomId).emit('message:new', result.message);
      ctx.refreshAfterPost(result.message, userId);
    }
    reply({ ok: true });
  }
  onEvent(socket, 'poll:create', (p, reply) =>
    operate(p.roomId, (user) => db.polls.create(db.messages, p.roomId, user, p), reply)
  );
  onEvent(socket, 'poll:vote', (p, reply) =>
    operate(p.roomId, (user) => db.polls.vote(p.roomId, user.id, p.messageId, p.option), reply)
  );
  onEvent(socket, 'poll:close', (p, reply) =>
    operate(p.roomId, (user) => db.polls.close(db.messages, p.roomId, user, p.messageId), reply)
  );
}
