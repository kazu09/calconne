import { onEvent } from './validation';
import { userChannel, type ChatSocket, type SocketContext } from './context';

export function registerFriendHandlers(socket: ChatSocket, ctx: SocketContext): void {
  const { db, io, presence, friendRequestLimiter } = ctx;

  onEvent(socket, 'user:update-profile', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: 'ユーザー情報が見つかりません。' });
      return;
    }

    const result = db.users.updateUserProfile(
      entry.user.id,
      payload?.displayName ?? '',
      payload?.avatarColor
    );
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    const affectedRooms = presence.updateUserProfile(
      entry.user.id,
      result.user.displayName,
      result.user.avatarColor
    );
    socket.data.user = result.user;

    const profileEvent = {
      userId: result.user.id,
      displayName: result.user.displayName,
      avatarColor: result.user.avatarColor,
    };

    const userRoomIds = new Set<string>([
      ...affectedRooms,
      ...db.friends.listRoomIdsForUser(result.user.id),
    ]);

    for (const roomId of affectedRooms) {
      const room = db.rooms.getRoomById(roomId);
      if (room?.mode !== 'standard') continue;
      if (room?.type === 'group' && result.oldName !== result.user.displayName) {
        const renameMsg = db.messages.appendMessage({
          roomId,
          type: 'system',
          text: `${result.oldName} さんが名前を ${result.user.displayName} に変更しました`,
          senderId: 'system',
          senderName: 'system',
        });
        io.to(roomId).emit('message:new', renameMsg);
      }
      io.to(roomId).emit('room:members', presence.getRoomMembers(roomId));
    }

    for (const roomId of userRoomIds) {
      if (db.rooms.getRoomById(roomId)?.mode !== 'standard') continue;
      io.to(roomId).emit('room:participants', db.rooms.getRoomParticipants(roomId));
      io.to(roomId).emit('user:profile-updated', profileEvent);
    }

    io.to(userChannel(result.user.id)).emit('user:profile-updated', profileEvent);
    io.to(userChannel(result.user.id)).emit('auth:user-updated', result.user);

    for (const relatedUserId of db.friends.getRelatedFriendshipUserIds(entry.user.id)) {
      ctx.emitFriendsUpdatedForUser(relatedUserId);
      ctx.emitDmsUpdatedForUser(relatedUserId);
    }

    callback({ ok: true, user: result.user });
  });

  onEvent(socket, 'user:update-theme', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const result = db.users.updateUserTheme(entry.user.id, payload?.theme);
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    presence.syncUser(result.user);
    socket.data.user = result.user;
    io.to(userChannel(result.user.id)).emit('auth:user-updated', result.user);

    callback({ ok: true, user: result.user });
  });

  onEvent(socket, 'user:regenerate-friend-code', (callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const result = db.users.regenerateFriendCode(entry.user.id);
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    ctx.syncUpdatedUserToSockets(result.user);
    callback({ ok: true, user: result.user });
  });

  onEvent(socket, 'user:update-friend-privacy', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const result = db.users.updateFriendPrivacy(
      entry.user.id,
      Boolean(payload?.allowIdFriendRequest)
    );
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    ctx.syncUpdatedUserToSockets(result.user);
    callback({ ok: true, user: result.user });
  });

  onEvent(socket, 'user:block', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const targetUserId = payload?.targetUserId ?? '';
    const result = db.users.blockUser(entry.user.id, targetUserId);
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    ctx.emitFriendsUpdatedForUser(entry.user.id);
    ctx.emitFriendsUpdatedForUser(targetUserId);
    ctx.emitDmsUpdatedForUser(entry.user.id);
    ctx.emitDmsUpdatedForUser(targetUserId);
    ctx.emitBlockedUpdatedForUser(entry.user.id);

    callback({ ok: true, blockedUsers: db.users.listBlockedUsers(entry.user.id) });
  });

  onEvent(socket, 'user:unblock', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const result = db.users.unblockUser(entry.user.id, payload?.targetUserId ?? '');
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    const blockedUsers = db.users.listBlockedUsers(entry.user.id);
    ctx.emitBlockedUpdatedForUser(entry.user.id);
    callback({ ok: true, blockedUsers });
  });

  onEvent(socket, 'friend:request', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    if (!friendRequestLimiter.consume(entry.user.id)) {
      callback({
        ok: false,
        error: '短時間に申請が集中しています。1分ほど待ってから再度お試しください。',
      });
      return;
    }

    const result = db.friends.sendFriendRequest(entry.user.id, payload?.targetLoginId ?? '');
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    ctx.emitFriendsUpdatedForUser(entry.user.id);
    ctx.emitFriendsUpdatedForUser(result.targetUser.id);

    if (result.autoAccepted) {
      ctx.emitDmsUpdatedForUser(entry.user.id);
      ctx.emitDmsUpdatedForUser(result.targetUser.id);
      db.notifications.addActivity({
        userId: result.targetUser.id,
        kind: 'friend_accepted',
        actorName: entry.user.displayName,
        actorLoginId: entry.user.loginId,
        summary: `${entry.user.displayName} (@${entry.user.loginId}) さんとフレンドになりました`,
      });
      ctx.emitActivitiesUpdatedForUser(result.targetUser.id);
      io.to(userChannel(result.targetUser.id)).emit('friend:notify', {
        type: 'request_accepted',
        fromUserName: entry.user.displayName,
        fromLoginId: entry.user.loginId,
      });
      callback({
        ok: true,
        message: `${result.targetUser.displayName} さんとフレンドになりました！`,
      });
      return;
    }

    db.notifications.addActivity({
      userId: result.targetUser.id,
      kind: 'friend_request',
      actorName: entry.user.displayName,
      actorLoginId: entry.user.loginId,
      summary: `${entry.user.displayName} (@${entry.user.loginId}) さんからフレンド申請が届きました`,
    });
    ctx.emitActivitiesUpdatedForUser(result.targetUser.id);

    io.to(userChannel(result.targetUser.id)).emit('friend:notify', {
      type: 'request_received',
      fromUserName: entry.user.displayName,
      fromLoginId: entry.user.loginId,
    });
    callback({
      ok: true,
      message: 'フレンド申請を送信しました。相手が承認するとフレンドに追加されます。',
    });
  });

  onEvent(socket, 'friend:accept', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const result = db.friends.acceptFriendRequest(payload?.requestId ?? '', entry.user.id);
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    ctx.emitFriendsUpdatedForUser(entry.user.id);
    ctx.emitFriendsUpdatedForUser(result.requesterId);
    ctx.emitDmsUpdatedForUser(entry.user.id);
    ctx.emitDmsUpdatedForUser(result.requesterId);

    db.notifications.addActivity({
      userId: result.requesterId,
      kind: 'friend_accepted',
      actorName: entry.user.displayName,
      actorLoginId: entry.user.loginId,
      summary: `${entry.user.displayName} (@${entry.user.loginId}) さんがフレンド申請を承認しました`,
    });
    ctx.emitActivitiesUpdatedForUser(result.requesterId);

    io.to(userChannel(result.requesterId)).emit('friend:notify', {
      type: 'request_accepted',
      fromUserName: entry.user.displayName,
      fromLoginId: entry.user.loginId,
    });

    callback({ ok: true });
  });

  onEvent(socket, 'friend:reject', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const result = db.friends.rejectOrCancelFriendRequest(payload?.requestId ?? '', entry.user.id);
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    ctx.emitFriendsUpdatedForUser(entry.user.id);
    ctx.emitFriendsUpdatedForUser(result.otherUserId);
    callback({ ok: true });
  });

  onEvent(socket, 'friend:remove', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const friendUserId = payload?.friendUserId ?? '';
    const result = db.friends.removeFriend(entry.user.id, friendUserId);
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    ctx.emitFriendsUpdatedForUser(entry.user.id);
    ctx.emitFriendsUpdatedForUser(friendUserId);
    ctx.emitDmsUpdatedForUser(entry.user.id);
    ctx.emitDmsUpdatedForUser(friendUserId);
    callback({ ok: true });
  });
}
