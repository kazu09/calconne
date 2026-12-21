import type { Server, Socket } from 'socket.io';
import type { ServerConfig } from '../config';
import type { ChatDatabase } from '../db';
import type { SlidingWindowRateLimiter } from '../lib/rateLimit';
import type { PresenceStore } from './presenceStore';
import type { TypingStore } from './typingStore';
import type {
  AuthUser,
  ChatMessage,
  ClientToServerEvents,
  RoomSummary,
  ServerToClientEvents,
} from '../../../shared/types';

export interface SocketData {
  sessionId: string;
  user: AuthUser;
}

export type ChatServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

export type ChatSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

export function userChannel(userId: string): string {
  return `user:${userId}`;
}

export function truncatePreview(text: string, maxLength = 60): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= maxLength) {
    return singleLine;
  }
  return `${singleLine.slice(0, maxLength)}…`;
}

export class SocketContext {
  constructor(
    readonly io: ChatServer,
    readonly db: ChatDatabase,
    readonly presence: PresenceStore,
    readonly typing: TypingStore,
    readonly config: ServerConfig,
    readonly friendRequestLimiter: SlidingWindowRateLimiter
  ) {}

  buildGroupRoomSummariesForUser(userId: string): RoomSummary[] {
    return this.db.rooms.listVisibleGroupRoomsForUser(userId).map((room) => ({
      id: room.id,
      name: room.name,
      type: 'group',
      mode: room.mode,
      memberCount: room.mode !== 'standard' ? 0 : this.presence.getRoomMemberCount(room.id),
      unreadCount:
        room.mode === 'personal' ? 0 : this.db.rooms.getUnreadCountForRoom(userId, room.id),
      isDefault: false,
      isPrivate: true,
      createdBy: room.mode === 'anonymous' && userId !== room.created_by ? null : room.created_by,
      invitedUserIds:
        room.mode === 'anonymous' && userId !== room.created_by
          ? []
          : this.db.rooms.getRoomParticipantIds(room.id),
    }));
  }

  visibleParticipants(roomId: string, userId: string) {
    const room = this.db.rooms.getRoomById(roomId);
    return room?.mode === 'anonymous' && room.created_by !== userId
      ? []
      : this.db.rooms.getRoomParticipants(roomId);
  }

  emitParticipants(roomId: string) {
    const room = this.db.rooms.getRoomById(roomId);
    if (room?.mode === 'anonymous') {
      for (const id of this.presence.getSocketsInRoom(roomId)) {
        const sock = this.io.sockets.sockets.get(id);
        if (sock?.data.user.id === room.created_by)
          sock.emit('room:participants', this.db.rooms.getRoomParticipants(roomId));
      }
    } else this.io.to(roomId).emit('room:participants', this.db.rooms.getRoomParticipants(roomId));
  }

  refreshAfterPost(message: ChatMessage, senderId: string) {
    const room = this.db.rooms.getRoomById(message.roomId);
    if (!room) return;
    for (const id of this.db.rooms.getRoomParticipantIds(room.id)) {
      if (id === senderId || this.presence.isUserViewingRoom(id, room.id))
        this.db.rooms.markRoomRead(id, room.id, message.createdAt);
      if (room.type === 'group') this.emitRoomsUpdatedForUser(id);
      else this.emitDmsUpdatedForUser(id);
    }
  }

  emitRoomsUpdatedForUser(userId: string): void {
    this.io
      .to(userChannel(userId))
      .emit('rooms:updated', this.buildGroupRoomSummariesForUser(userId));
  }

  emitRoomsUpdatedForRoom(roomId: string): void {
    for (const participantId of this.db.rooms.getRoomParticipantIds(roomId)) {
      this.emitRoomsUpdatedForUser(participantId);
    }
  }

  emitFriendsUpdatedForUser(userId: string): void {
    const onlineIds = this.presence.getOnlineUserIds();
    this.io
      .to(userChannel(userId))
      .emit('friends:updated', this.db.friends.getFriendsState(userId, onlineIds));
  }

  emitBlockedUpdatedForUser(userId: string): void {
    this.io.to(userChannel(userId)).emit('blocked:updated', this.db.users.listBlockedUsers(userId));
  }

  emitDmsUpdatedForUser(userId: string): void {
    const onlineIds = this.presence.getOnlineUserIds();
    this.io
      .to(userChannel(userId))
      .emit('dms:updated', this.db.rooms.listDmSummariesForUser(userId, onlineIds));
  }

  emitActivitiesUpdatedForUser(userId: string): void {
    this.io
      .to(userChannel(userId))
      .emit('activities:updated', this.db.notifications.listActivitiesForUser(userId));
  }

  syncUpdatedUserToSockets(user: AuthUser): void {
    this.presence.syncUser(user);
    for (const sockId of this.presence.getSocketsForUser(user.id)) {
      const sock = this.io.sockets.sockets.get(sockId);
      if (sock) {
        sock.data.user = user;
      }
    }
    this.io.to(userChannel(user.id)).emit('auth:user-updated', user);
  }

  broadcastAnnouncements(): void {
    const activeOnly = this.db.notifications.listAnnouncements(false);
    const allForAdmin = this.db.notifications.listAnnouncements(true);
    for (const userId of this.presence.getOnlineUserIds()) {
      const user = this.db.users.getUserById(userId);
      this.io
        .to(userChannel(userId))
        .emit('announcements:updated', user?.role === 'admin' ? allForAdmin : activeOnly);
    }
  }

  notifyFriendsPresenceChanged(userId: string): void {
    const friendIds = this.db.friends.getFriendUserIds(userId);
    for (const friendId of friendIds) {
      this.emitFriendsUpdatedForUser(friendId);
      this.emitDmsUpdatedForUser(friendId);
    }
  }

  moveSocketToRoom(
    socket: ChatSocket,
    targetRoomId: string
  ): { ok: boolean; error?: string; previousRoomId?: string | null } {
    const entry = this.presence.getSocket(socket.id);
    if (!entry) {
      return { ok: false, error: '接続セッションが見つかりません。' };
    }
    if (!this.db.rooms.canAccessRoom(targetRoomId, entry.user.id)) {
      return { ok: false, error: 'このルームにはアクセスできません。' };
    }

    socket.emit('poll:state', this.db.polls.state(targetRoomId, entry.user.id));
    const previousRoomId = entry.roomId;
    if (previousRoomId === targetRoomId) {
      this.db.rooms.markRoomRead(entry.user.id, targetRoomId);
      const currentRoom = this.db.rooms.getRoomById(targetRoomId);
      if (currentRoom?.type === 'dm') {
        this.emitDmsUpdatedForUser(entry.user.id);
      } else {
        this.emitRoomsUpdatedForUser(entry.user.id);
      }
      return { ok: true, previousRoomId };
    }

    const moved = this.presence.setSocketRoom(socket.id, targetRoomId);
    if (!moved) {
      return { ok: false, error: 'ルーム移動に失敗しました。' };
    }

    if (previousRoomId) {
      this.typing.clearRoomForUser(previousRoomId, entry.user.id);
      socket.leave(previousRoomId);
      const prevRoom = this.db.rooms.getRoomById(previousRoomId);
      if (prevRoom?.type === 'group' && prevRoom.mode === 'standard') {
        const leaveMsg = this.db.messages.appendMessage({
          roomId: previousRoomId,
          type: 'system',
          text: `${entry.user.displayName} さんが退出しました`,
          senderId: 'system',
          senderName: 'system',
        });
        this.io.to(previousRoomId).emit('message:new', leaveMsg);
        this.emitRoomsUpdatedForRoom(previousRoomId);
      }
      if (prevRoom?.mode === 'standard')
        this.io
          .to(previousRoomId)
          .emit('room:members', this.presence.getRoomMembers(previousRoomId));
    }

    socket.join(targetRoomId);
    this.db.rooms.markRoomRead(entry.user.id, targetRoomId);

    const targetRoom = this.db.rooms.getRoomById(targetRoomId);
    if (targetRoom?.type === 'group' && targetRoom.mode === 'standard') {
      const joinMsg = this.db.messages.appendMessage({
        roomId: targetRoomId,
        type: 'system',
        text: `${entry.user.displayName} さんが参加しました`,
        senderId: 'system',
        senderName: 'system',
      });
      socket.to(targetRoomId).emit('message:new', joinMsg);
      this.emitRoomsUpdatedForRoom(targetRoomId);
    } else if (targetRoom?.type === 'dm') {
      this.emitDmsUpdatedForUser(entry.user.id);
    }

    if (targetRoom?.mode === 'standard')
      socket.to(targetRoomId).emit('room:members', this.presence.getRoomMembers(targetRoomId));
    return { ok: true, previousRoomId };
  }
}
