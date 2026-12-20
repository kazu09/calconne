import type { AuthUser, AvatarColor, RoomMember } from '../../../shared/types';

interface SocketPresence {
  user: AuthUser;
  roomId: string | null;
}

export class PresenceStore {
  private readonly sockets = new Map<string, SocketPresence>();
  private readonly userSockets = new Map<string, Set<string>>();
  private readonly roomSockets = new Map<string, Set<string>>();

  addSocket(socketId: string, user: AuthUser): void {
    this.sockets.set(socketId, { user, roomId: null });
    let set = this.userSockets.get(user.id);
    if (!set) {
      set = new Set();
      this.userSockets.set(user.id, set);
    }
    set.add(socketId);
  }

  getSocket(socketId: string): SocketPresence | undefined {
    return this.sockets.get(socketId);
  }

  setSocketRoom(socketId: string, targetRoomId: string): { previousRoomId: string | null } | null {
    const entry = this.sockets.get(socketId);
    if (!entry) {
      return null;
    }

    const previousRoomId = entry.roomId;
    if (previousRoomId && previousRoomId !== targetRoomId) {
      const prevSet = this.roomSockets.get(previousRoomId);
      prevSet?.delete(socketId);
      if (prevSet && prevSet.size === 0) {
        this.roomSockets.delete(previousRoomId);
      }
    }

    let targetSet = this.roomSockets.get(targetRoomId);
    if (!targetSet) {
      targetSet = new Set();
      this.roomSockets.set(targetRoomId, targetSet);
    }
    targetSet.add(socketId);
    entry.roomId = targetRoomId;

    return { previousRoomId };
  }

  clearSocketRoom(socketId: string): string | null {
    const entry = this.sockets.get(socketId);
    if (!entry || !entry.roomId) {
      return null;
    }
    const previousRoomId = entry.roomId;
    const prevSet = this.roomSockets.get(previousRoomId);
    prevSet?.delete(socketId);
    if (prevSet && prevSet.size === 0) {
      this.roomSockets.delete(previousRoomId);
    }
    entry.roomId = null;
    return previousRoomId;
  }

  updateUserProfile(userId: string, displayName: string, avatarColor: AvatarColor): string[] {
    const affectedRooms = new Set<string>();
    const socketIds = this.userSockets.get(userId);
    if (!socketIds) {
      return [];
    }
    for (const socketId of socketIds) {
      const entry = this.sockets.get(socketId);
      if (entry) {
        entry.user = { ...entry.user, displayName, avatarColor };
        if (entry.roomId) {
          affectedRooms.add(entry.roomId);
        }
      }
    }
    return Array.from(affectedRooms);
  }

  syncUser(user: AuthUser): void {
    const socketIds = this.userSockets.get(user.id);
    if (!socketIds) {
      return;
    }
    for (const socketId of socketIds) {
      const entry = this.sockets.get(socketId);
      if (entry) {
        entry.user = { ...user };
      }
    }
  }

  removeSocket(socketId: string): SocketPresence | null {
    const entry = this.sockets.get(socketId);
    if (!entry) {
      return null;
    }

    if (entry.roomId) {
      const roomSet = this.roomSockets.get(entry.roomId);
      roomSet?.delete(socketId);
      if (roomSet && roomSet.size === 0) {
        this.roomSockets.delete(entry.roomId);
      }
    }

    const userSet = this.userSockets.get(entry.user.id);
    userSet?.delete(socketId);
    if (userSet && userSet.size === 0) {
      this.userSockets.delete(entry.user.id);
    }

    this.sockets.delete(socketId);
    return entry;
  }

  getOnlineUserIds(): Set<string> {
    return new Set(this.userSockets.keys());
  }

  getSocketsInRoom(roomId: string): string[] {
    return Array.from(this.roomSockets.get(roomId) ?? []);
  }

  getSocketsForUser(userId: string): string[] {
    return Array.from(this.userSockets.get(userId) ?? []);
  }

  getRoomMemberCount(roomId: string): number {
    const socketIds = this.roomSockets.get(roomId);
    if (!socketIds) {
      return 0;
    }
    const uniqueUsers = new Set<string>();
    for (const socketId of socketIds) {
      const entry = this.sockets.get(socketId);
      if (entry) {
        uniqueUsers.add(entry.user.id);
      }
    }
    return uniqueUsers.size;
  }

  getRoomMembers(roomId: string): RoomMember[] {
    const socketIds = this.roomSockets.get(roomId);
    if (!socketIds) {
      return [];
    }
    const seenUsers = new Set<string>();
    const members: RoomMember[] = [];
    for (const socketId of socketIds) {
      const entry = this.sockets.get(socketId);
      if (entry && !seenUsers.has(entry.user.id)) {
        seenUsers.add(entry.user.id);
        members.push({
          socketId,
          userId: entry.user.id,
          loginId: entry.user.loginId,
          userName: entry.user.displayName,
          avatarColor: entry.user.avatarColor,
        });
      }
    }
    return members;
  }

  isUserViewingRoom(userId: string, roomId: string): boolean {
    const socketIds = this.userSockets.get(userId);
    if (!socketIds) {
      return false;
    }
    for (const socketId of socketIds) {
      if (this.sockets.get(socketId)?.roomId === roomId) {
        return true;
      }
    }
    return false;
  }
}
