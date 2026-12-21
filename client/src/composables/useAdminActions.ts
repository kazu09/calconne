import type { Socket } from 'socket.io-client';
import type {
  AdminRegistrationPolicy,
  AdminTempPasswordResponse,
  AdminUserItem,
  RegistrationMode,
  UserRole,
  ServerToClientEvents,
  ClientToServerEvents,
} from '@/types/chat';
export function useAdminActions(
  getSocket: () => Socket<ServerToClientEvents, ClientToServerEvents> | null
) {
  function handleFetchAdminUsers(): Promise<{
    ok: boolean;
    error?: string;
    users?: AdminUserItem[];
  }> {
    return new Promise((resolve) => {
      const socket = getSocket();
      if (!socket) {
        resolve({ ok: false, error: 'サーバーに接続されていません。' });
        return;
      }
      socket.emit('admin:list-users', (res) => resolve(res));
    });
  }

  function handleSetUserRole(payload: {
    targetUserId: string;
    role: UserRole;
  }): Promise<{ ok: boolean; error?: string; users?: AdminUserItem[] }> {
    return new Promise((resolve) => {
      const socket = getSocket();
      if (!socket) {
        resolve({ ok: false, error: 'サーバーに接続されていません。' });
        return;
      }
      socket.emit('admin:set-role', payload, (res) => resolve(res));
    });
  }

  function handleSetUserBanned(payload: {
    targetUserId: string;
    isBanned: boolean;
  }): Promise<{ ok: boolean; error?: string; users?: AdminUserItem[] }> {
    return new Promise((resolve) => {
      const socket = getSocket();
      if (!socket) {
        resolve({ ok: false, error: 'サーバーに接続されていません。' });
        return;
      }
      socket.emit('admin:set-banned', payload, (res) => resolve(res));
    });
  }

  function handleResetUserTotp(
    targetUserId: string
  ): Promise<{ ok: boolean; error?: string; users?: AdminUserItem[] }> {
    return new Promise((resolve) => {
      const socket = getSocket();
      if (!socket) {
        resolve({ ok: false, error: 'サーバーに接続されていません。' });
        return;
      }
      socket.emit('admin:reset-totp', { targetUserId }, (res) => resolve(res));
    });
  }

  function handleResetUserPassword(
    targetUserId: string,
    reason: string
  ): Promise<AdminTempPasswordResponse> {
    return new Promise((resolve) => {
      const socket = getSocket();
      if (!socket) {
        resolve({ ok: false, error: 'サーバーに接続されていません。' });
        return;
      }
      socket.emit('admin:reset-password', { targetUserId, reason }, (res) => resolve(res));
    });
  }

  function handleCreateAdminUser(payload: {
    reason: string;
    loginId: string;
    displayName: string;
  }): Promise<AdminTempPasswordResponse> {
    return new Promise((resolve) => {
      const socket = getSocket();
      if (!socket) {
        resolve({ ok: false, error: 'サーバーに接続されていません。' });
        return;
      }
      socket.emit('admin:create-user', payload, (res) => resolve(res));
    });
  }

  function handleFetchRegistrationPolicy(): Promise<{
    ok: boolean;
    error?: string;
    policy?: AdminRegistrationPolicy;
  }> {
    return new Promise((resolve) => {
      const socket = getSocket();
      if (!socket) {
        resolve({ ok: false, error: 'サーバーに接続されていません。' });
        return;
      }
      socket.emit('admin:get-registration-policy', (res) => resolve(res));
    });
  }

  function handleUpdateRegistrationPolicy(payload: {
    registrationMode?: RegistrationMode;
    regenerateInviteCode?: boolean;
  }): Promise<{ ok: boolean; error?: string; policy?: AdminRegistrationPolicy }> {
    return new Promise((resolve) => {
      const socket = getSocket();
      if (!socket) {
        resolve({ ok: false, error: 'サーバーに接続されていません。' });
        return;
      }
      socket.emit('admin:update-registration-policy', payload, (res) => resolve(res));
    });
  }

  return {
    handleFetchAdminUsers,
    handleSetUserRole,
    handleSetUserBanned,
    handleResetUserTotp,
    handleResetUserPassword,
    handleCreateAdminUser,
    handleFetchRegistrationPolicy,
    handleUpdateRegistrationPolicy,
  };
}
