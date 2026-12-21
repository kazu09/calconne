import { onEvent } from './validation';
import type { ChatSocket, SocketContext } from './context';

export function registerRoomHandlers(socket: ChatSocket, ctx: SocketContext): void {
  const { db, io, presence } = ctx;

  onEvent(socket, 'room:join', (payload, callback) => {
    const targetRoomId = payload?.roomId;
    if (!targetRoomId) {
      callback({ ok: false, error: 'ルームを指定してください。' });
      return;
    }

    const moved = ctx.moveSocketToRoom(socket, targetRoomId);
    if (!moved.ok) {
      callback({ ok: false, error: moved.error });
      return;
    }

    callback({
      ok: true,
      roomId: targetRoomId,
      messages: db.messages.getRoomMessages(targetRoomId),
      pinnedMessages: db.messages.getPinnedMessages(targetRoomId),
      members:
        db.rooms.getRoomById(targetRoomId)?.mode === 'standard'
          ? presence.getRoomMembers(targetRoomId)
          : [],
      participants: ctx.visibleParticipants(targetRoomId, socket.data.user.id),
      mentionGroups: db.rooms.listMentionGroupsForRoom(targetRoomId),
    });
  });

  onEvent(socket, 'room:create', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const result = db.transaction(() =>
      db.rooms.createPrivateGroupRoom({
        mode: payload.mode,
        rawName: payload?.name ?? '',
        createdByUserId: entry.user.id,
        memberIds: Array.isArray(payload?.memberIds) ? payload.memberIds : [],
      })
    );
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    for (const invitedUserId of result.invitedUserIds) {
      if (invitedUserId !== entry.user.id && result.room.mode === 'standard') {
        db.notifications.addActivity({
          userId: invitedUserId,
          kind: 'room_invite',
          actorName: entry.user.displayName,
          actorLoginId: entry.user.loginId,
          roomId: result.room.id,
          roomName: result.room.name,
          summary: `${entry.user.displayName} さんがルーム「${result.room.name}」に招待しました`,
        });
        ctx.emitActivitiesUpdatedForUser(invitedUserId);
      }
      ctx.emitRoomsUpdatedForUser(invitedUserId);
    }

    callback({
      ok: true,
      room: {
        id: result.room.id,
        name: result.room.name,
        type: 'group',
        mode: result.room.mode,
        memberCount: 0,
        unreadCount: 0,
        isDefault: false,
        isPrivate: true,
        createdBy: entry.user.id,
        invitedUserIds: result.invitedUserIds,
      },
    });
  });

  onEvent(socket, 'room:invite', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const result = db.rooms.inviteFriendToRoom(
      payload?.roomId ?? '',
      entry.user.id,
      payload?.targetUserId ?? ''
    );
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    if (db.rooms.getRoomById(payload.roomId)?.mode === 'standard') {
      const inviteMsg = db.messages.appendMessage({
        roomId: payload.roomId,
        type: 'system',
        text: `${result.targetUser.displayName} さんがルームに招待されました`,
        senderId: 'system',
        senderName: 'system',
      });
      io.to(payload.roomId).emit('message:new', inviteMsg);

      db.notifications.addActivity({
        userId: result.targetUser.id,
        kind: 'room_invite',
        actorName: entry.user.displayName,
        actorLoginId: entry.user.loginId,
        roomId: payload.roomId,
        roomName: result.roomName,
        summary: `${entry.user.displayName} さんがルーム「${result.roomName}」に招待しました`,
      });
      ctx.emitActivitiesUpdatedForUser(result.targetUser.id);
    }
    ctx.emitParticipants(payload.roomId);
    ctx.emitRoomsUpdatedForRoom(payload.roomId);
    callback({ ok: true });
  });

  onEvent(socket, 'room:rename', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const targetRoomId = payload?.roomId ?? '';
    const result = db.rooms.renameGroupRoom(targetRoomId, entry.user.id, payload?.name ?? '');
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    if (result.oldName !== result.name) {
      if (db.rooms.getRoomById(targetRoomId)?.mode === 'standard') {
        const sysMsg = db.messages.appendMessage({
          roomId: targetRoomId,
          type: 'system',
          text: `${entry.user.displayName} さんがルーム名を「${result.name}」に変更しました`,
          senderId: 'system',
          senderName: 'system',
        });
        io.to(targetRoomId).emit('message:new', sysMsg);
      }
      ctx.emitRoomsUpdatedForRoom(targetRoomId);
    }

    callback({ ok: true, name: result.name });
  });

  onEvent(socket, 'room:remove-member', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const targetRoomId = payload?.roomId ?? '';
    const targetUserId = payload?.targetUserId ?? '';
    const result = db.rooms.removeMemberFromGroupRoom(targetRoomId, entry.user.id, targetUserId);
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    for (const userSocketId of presence.getSocketsForUser(targetUserId)) {
      const sockEntry = presence.getSocket(userSocketId);
      if (sockEntry?.roomId === targetRoomId) {
        presence.clearSocketRoom(userSocketId);
        const sock = io.sockets.sockets.get(userSocketId);
        if (sock) {
          sock.leave(targetRoomId);
          sock.emit('room:deleted', {
            deletedRoomId: targetRoomId,
            deletedRoomName: result.roomName,
          });
        }
      }
    }

    if (db.rooms.getRoomById(targetRoomId)?.mode === 'standard') {
      const sysMsg = db.messages.appendMessage({
        roomId: targetRoomId,
        type: 'system',
        text: `${result.targetUser.displayName} さんがルームから除外されました`,
        senderId: 'system',
        senderName: 'system',
      });
      io.to(targetRoomId).emit('message:new', sysMsg);
      io.to(targetRoomId).emit('room:members', presence.getRoomMembers(targetRoomId));
    }
    ctx.emitParticipants(targetRoomId);
    io.to(targetRoomId).emit(
      'room:mention-groups',
      db.rooms.listMentionGroupsForRoom(targetRoomId)
    );

    ctx.emitRoomsUpdatedForRoom(targetRoomId);
    ctx.emitRoomsUpdatedForUser(targetUserId);

    callback({ ok: true });
  });

  onEvent(socket, 'room:leave', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const targetRoomId = payload?.roomId ?? '';
    const participantIdsBefore = db.rooms.getRoomParticipantIds(targetRoomId);
    const result = db.rooms.leavePrivateRoom(targetRoomId, entry.user.id);
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    for (const userSocketId of presence.getSocketsForUser(entry.user.id)) {
      const sockEntry = presence.getSocket(userSocketId);
      if (sockEntry?.roomId === targetRoomId) {
        presence.clearSocketRoom(userSocketId);
        const sock = io.sockets.sockets.get(userSocketId);
        sock?.leave(targetRoomId);
      }
    }

    if (db.rooms.getRoomById(targetRoomId)?.mode === 'standard') {
      const leaveMsg = db.messages.appendMessage({
        roomId: targetRoomId,
        type: 'system',
        text: `${entry.user.displayName} さんがルームから退出しました`,
        senderId: 'system',
        senderName: 'system',
      });
      io.to(targetRoomId).emit('message:new', leaveMsg);
      io.to(targetRoomId).emit('room:members', presence.getRoomMembers(targetRoomId));
    }
    ctx.emitParticipants(targetRoomId);
    io.to(targetRoomId).emit(
      'room:mention-groups',
      db.rooms.listMentionGroupsForRoom(targetRoomId)
    );

    for (const participantId of participantIdsBefore) {
      ctx.emitRoomsUpdatedForUser(participantId);
    }

    callback({ ok: true });
  });

  onEvent(socket, 'room:delete', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const targetRoomId = payload?.roomId;
    if (!targetRoomId) {
      callback({ ok: false, error: '削除するルームを指定してください。' });
      return;
    }

    const displacedSocketIds = presence.getSocketsInRoom(targetRoomId);
    const participantIdsBefore = db.rooms.getRoomParticipantIds(targetRoomId);
    const result = db.rooms.deleteGroupRoom(targetRoomId, entry.user.id);
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    for (const displacedId of displacedSocketIds) {
      presence.clearSocketRoom(displacedId);
      const displacedSocket = io.sockets.sockets.get(displacedId);
      if (displacedSocket) {
        displacedSocket.leave(targetRoomId);
        displacedSocket.emit('room:deleted', {
          deletedRoomId: targetRoomId,
          deletedRoomName: result.deletedRoomName,
        });
      }
    }

    for (const participantId of participantIdsBefore) {
      ctx.emitRoomsUpdatedForUser(participantId);
    }

    callback({ ok: true });
  });

  onEvent(socket, 'mention-group:save', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const result = db.rooms.saveMentionGroup({
      roomId: payload?.roomId ?? '',
      requesterUserId: entry.user.id,
      groupId: payload?.groupId,
      rawHandle: payload?.handle ?? '',
      memberIds: Array.isArray(payload?.memberIds) ? payload.memberIds : [],
    });
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    const updatedGroups = db.rooms.listMentionGroupsForRoom(payload.roomId);
    io.to(payload.roomId).emit('room:mention-groups', updatedGroups);
    callback({ ok: true, group: result.group, groups: updatedGroups });
  });

  onEvent(socket, 'mention-group:delete', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const result = db.rooms.deleteMentionGroup(
      payload?.roomId ?? '',
      payload?.groupId ?? '',
      entry.user.id
    );
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    const updatedGroups = db.rooms.listMentionGroupsForRoom(payload.roomId);
    io.to(payload.roomId).emit('room:mention-groups', updatedGroups);
    callback({ ok: true, groups: updatedGroups });
  });

  onEvent(socket, 'dm:open', (payload, callback) => {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      callback({ ok: false, error: '認証が必要です。' });
      return;
    }

    const targetUserId = payload?.targetUserId;
    if (!targetUserId) {
      callback({ ok: false, error: '相手ユーザーを指定してください。' });
      return;
    }

    const dmResult = db.transaction(() => db.rooms.getOrCreateDmRoom(entry.user.id, targetUserId));
    if (!dmResult.ok) {
      callback({ ok: false, error: dmResult.error });
      return;
    }

    const moved = ctx.moveSocketToRoom(socket, dmResult.roomId);
    if (!moved.ok) {
      callback({ ok: false, error: moved.error });
      return;
    }

    ctx.emitDmsUpdatedForUser(entry.user.id);
    ctx.emitDmsUpdatedForUser(targetUserId);

    const onlineIds = presence.getOnlineUserIds();
    const myDms = db.rooms.listDmSummariesForUser(entry.user.id, onlineIds);
    const dm = myDms.find((item) => item.roomId === dmResult.roomId);

    callback({
      ok: true,
      roomId: dmResult.roomId,
      dm,
      messages: db.messages.getRoomMessages(dmResult.roomId),
      pinnedMessages: db.messages.getPinnedMessages(dmResult.roomId),
      members: presence.getRoomMembers(dmResult.roomId),
      participants: db.rooms.getRoomParticipants(dmResult.roomId),
      mentionGroups: [],
    });
  });
}
