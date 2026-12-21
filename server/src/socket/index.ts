import { requiresAdminTotp } from '../../../shared/types';
import { registerPollHandlers } from './registerPollHandlers';
import { sessionToken } from '../services/session';
import { digestToken } from '../lib/auth';
import { onEvent } from './validation';
import { userChannel, type SocketContext } from './context';
import { registerAdminHandlers } from './registerAdminHandlers';
import { registerFriendHandlers } from './registerFriendHandlers';
import { registerMessageHandlers } from './registerMessageHandlers';
import { registerRoomHandlers } from './registerRoomHandlers';

export function attachSocketServer(ctx: SocketContext): void {
  const { io, db, presence, typing, config } = ctx;

  io.use((socket, next) => {
    const token = sessionToken(socket.handshake.headers.cookie, socket.handshake.auth?.token);
    if (!token) {
      next(new Error('UNAUTHORIZED'));
      return;
    }
    const user = db.auth.getUserByToken(token);
    if (!user || user.mustChangePassword || requiresAdminTotp(user)) {
      next(new Error('UNAUTHORIZED'));
      return;
    }
    socket.data.sessionId = digestToken(token);
    socket.data.user = user;
    next();
  });

  io.on('connection', (socket) => {
    const valid = () => {
      const fresh = db.auth.getUserBySessionId(socket.data.sessionId);
      return fresh && !fresh.mustChangePassword && !requiresAdminTotp(fresh);
    };
    socket.use((_packet, proceed) => {
      if (!valid()) {
        socket.disconnect(true);
        return;
      }
      proceed();
    });
    const timer = setInterval(() => {
      if (!valid()) socket.disconnect(true);
    }, 15000);
    timer.unref();
    socket.once('disconnect', () => clearInterval(timer));
    const authUser = socket.data.user;
    presence.addSocket(socket.id, authUser);
    socket.join(userChannel(authUser.id));

    console.log(`ユーザーが接続しました: ${authUser.loginId} (${socket.id})`);
    ctx.notifyFriendsPresenceChanged(authUser.id);

    onEvent(socket, 'session:init', (payload, callback) => {
      const entry = presence.getSocket(socket.id);
      if (!entry) {
        callback({ ok: false, error: 'セッションの初期化に失敗しました。' });
        return;
      }

      const preferredRoomId = payload?.preferredRoomId;
      let activeRoomId: string | null = null;
      if (preferredRoomId && db.rooms.canAccessRoom(preferredRoomId, entry.user.id)) {
        const moved = ctx.moveSocketToRoom(socket, preferredRoomId);
        if (moved.ok) {
          activeRoomId = preferredRoomId;
        }
      }

      const freshUser = db.users.getUserById(entry.user.id) ?? entry.user;
      presence.syncUser(freshUser);
      socket.data.user = freshUser;

      const onlineIds = presence.getOnlineUserIds();
      callback({
        ok: true,
        user: freshUser,
        currentRoomId: activeRoomId,
        rooms: ctx.buildGroupRoomSummariesForUser(freshUser.id),
        dms: db.rooms.listDmSummariesForUser(freshUser.id, onlineIds),
        friendsState: db.friends.getFriendsState(freshUser.id, onlineIds),
        blockedUsers: db.users.listBlockedUsers(freshUser.id),
        activities: db.notifications.listActivitiesForUser(freshUser.id),
        announcements: db.notifications.listAnnouncements(freshUser.role === 'admin'),
        allowedReactions: config.reactions,
        messages: activeRoomId ? db.messages.getRoomMessages(activeRoomId) : [],
        pinnedMessages: activeRoomId ? db.messages.getPinnedMessages(activeRoomId) : [],
        members:
          activeRoomId && db.rooms.getRoomById(activeRoomId)?.mode === 'standard'
            ? presence.getRoomMembers(activeRoomId)
            : [],
        participants: activeRoomId ? ctx.visibleParticipants(activeRoomId, freshUser.id) : [],
        mentionGroups: activeRoomId ? db.rooms.listMentionGroupsForRoom(activeRoomId) : [],
      });
    });

    registerFriendHandlers(socket, ctx);
    registerRoomHandlers(socket, ctx);
    registerMessageHandlers(socket, ctx);
    registerPollHandlers(socket, ctx);
    registerAdminHandlers(socket, ctx);

    socket.on('disconnect', () => {
      const removed = presence.removeSocket(socket.id);
      if (removed) {
        if (removed.roomId) {
          typing.clearRoomForUser(removed.roomId, removed.user.id);
          const room = db.rooms.getRoomById(removed.roomId);
          if (room?.type === 'group' && room.mode === 'standard') {
            const leaveMsg = db.messages.appendMessage({
              roomId: removed.roomId,
              type: 'system',
              text: `${removed.user.displayName} さんが退出しました`,
              senderId: 'system',
              senderName: 'system',
            });
            io.to(removed.roomId).emit('message:new', leaveMsg);
            ctx.emitRoomsUpdatedForRoom(removed.roomId);
          }
          if (room?.mode === 'standard')
            io.to(removed.roomId).emit('room:members', presence.getRoomMembers(removed.roomId));
        }
        ctx.notifyFriendsPresenceChanged(removed.user.id);
        console.log(`ユーザーが切断しました: ${removed.user.loginId} (${socket.id})`);
      }
    });
  });
}
