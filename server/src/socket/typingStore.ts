import type { TypingUser } from '../../../shared/types';

export interface TypingBroadcastPayload {
  roomId: string;
  parentMessageId: string | null;
  users: TypingUser[];
}

export class TypingStore {
  private readonly scopes = new Map<
    string,
    Map<string, { displayName: string; timer: ReturnType<typeof setTimeout> }>
  >();

  constructor(
    private readonly expireMs: number,
    private readonly onBroadcast: (payload: TypingBroadcastPayload) => void
  ) {}

  private scopeKey(roomId: string, parentMessageId?: string | null): string {
    return parentMessageId ? `${roomId}::${parentMessageId}` : roomId;
  }

  private parseScopeKey(key: string): { roomId: string; parentMessageId: string | null } {
    const sep = key.indexOf('::');
    if (sep === -1) {
      return { roomId: key, parentMessageId: null };
    }
    return { roomId: key.slice(0, sep), parentMessageId: key.slice(sep + 2) };
  }

  private broadcastScope(scopeKey: string): void {
    const { roomId, parentMessageId } = this.parseScopeKey(scopeKey);
    const scopeMap = this.scopes.get(scopeKey);
    const users: TypingUser[] = scopeMap
      ? Array.from(scopeMap.entries()).map(([userId, info]) => ({
          userId,
          displayName: info.displayName,
        }))
      : [];
    this.onBroadcast({ roomId, parentMessageId, users });
  }

  setTyping(
    roomId: string,
    userId: string,
    displayName: string,
    parentMessageId?: string | null
  ): void {
    const key = this.scopeKey(roomId, parentMessageId);
    let scopeMap = this.scopes.get(key);
    if (!scopeMap) {
      scopeMap = new Map();
      this.scopes.set(key, scopeMap);
    }
    const existing = scopeMap.get(userId);
    if (existing) {
      clearTimeout(existing.timer);
    }
    const timer = setTimeout(() => {
      this.clearScope(roomId, userId, parentMessageId);
    }, this.expireMs);
    scopeMap.set(userId, { displayName, timer });
    if (!existing) {
      this.broadcastScope(key);
    }
  }

  clearScope(roomId: string, userId: string, parentMessageId?: string | null): void {
    const key = this.scopeKey(roomId, parentMessageId);
    const scopeMap = this.scopes.get(key);
    if (!scopeMap) {
      return;
    }
    const existing = scopeMap.get(userId);
    if (!existing) {
      return;
    }
    clearTimeout(existing.timer);
    scopeMap.delete(userId);
    if (scopeMap.size === 0) {
      this.scopes.delete(key);
    }
    this.broadcastScope(key);
  }

  clearRoomForUser(roomId: string, userId: string): void {
    const prefix = `${roomId}::`;
    for (const key of Array.from(this.scopes.keys())) {
      if (key === roomId || key.startsWith(prefix)) {
        const { parentMessageId } = this.parseScopeKey(key);
        this.clearScope(roomId, userId, parentMessageId);
      }
    }
  }
}
