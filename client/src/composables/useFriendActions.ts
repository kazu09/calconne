import type { Ref } from 'vue';
import type { Socket } from 'socket.io-client';
import type {
  AuthUser,
  BlockedUserItem,
  ServerToClientEvents,
  ClientToServerEvents,
} from '@/types/chat';
export function useFriendActions(
  getSocket: () => Socket<ServerToClientEvents, ClientToServerEvents> | null,
  currentUser: Ref<AuthUser | null>,
  blockedUsers: Ref<BlockedUserItem[]>,
  sidebarError: Ref<string>,
  sidebarSuccess: Ref<string>
) {
  function handleRequestFriend(targetLoginId: string): void {
    const socket = getSocket();
    if (!socket) {
      return;
    }
    sidebarError.value = '';
    sidebarSuccess.value = '';
    socket.emit('friend:request', { targetLoginId }, (res) => {
      if (!res.ok) {
        sidebarError.value = res.error ?? 'フレンド申請に失敗しました。';
        return;
      }
      sidebarSuccess.value = res.message ?? 'フレンド申請を送りました。';
    });
  }

  function handleAcceptFriend(requestId: string): void {
    const socket = getSocket();
    if (!socket) {
      return;
    }
    sidebarError.value = '';
    socket.emit('friend:accept', { requestId }, (res) => {
      if (!res.ok) {
        sidebarError.value = res.error ?? 'フレンド申請の承認に失敗しました。';
      }
    });
  }

  function handleRejectFriend(requestId: string): void {
    const socket = getSocket();
    if (!socket) {
      return;
    }
    sidebarError.value = '';
    socket.emit('friend:reject', { requestId }, (res) => {
      if (!res.ok) {
        sidebarError.value = res.error ?? '操作に失敗しました。';
      }
    });
  }

  function handleRemoveFriend(friendUserId: string): void {
    const socket = getSocket();
    if (!socket) {
      return;
    }
    sidebarError.value = '';
    socket.emit('friend:remove', { friendUserId }, (res) => {
      if (!res.ok) {
        sidebarError.value = res.error ?? 'フレンド解除に失敗しました。';
      }
    });
  }

  function handleBlockUser(targetUserId: string): void {
    const socket = getSocket();
    if (!socket) {
      return;
    }
    sidebarError.value = '';
    sidebarSuccess.value = '';
    socket.emit('user:block', { targetUserId }, (res) => {
      if (!res.ok) {
        sidebarError.value = res.error ?? 'ブロックに失敗しました。';
        return;
      }
      if (res.blockedUsers) {
        blockedUsers.value = res.blockedUsers;
      }
      sidebarSuccess.value = 'ユーザーをブロックしました（設定 → プライバシーから解除できます）。';
    });
  }

  function handleUnblockUser(targetUserId: string): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      const socket = getSocket();
      if (!socket) {
        resolve({ ok: false, error: 'サーバーに接続されていません。' });
        return;
      }
      socket.emit('user:unblock', { targetUserId }, (res) => {
        if (res.ok && res.blockedUsers) {
          blockedUsers.value = res.blockedUsers;
        }
        resolve(res);
      });
    });
  }

  function handleRegenerateFriendCode(): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      const socket = getSocket();
      if (!socket) {
        resolve({ ok: false, error: 'サーバーに接続されていません。' });
        return;
      }
      socket.emit('user:regenerate-friend-code', (res) => {
        if (res.ok && res.user) {
          currentUser.value = res.user;
        }
        resolve(res);
      });
    });
  }

  function handleUpdateFriendPrivacy(
    allowIdFriendRequest: boolean
  ): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      const socket = getSocket();
      if (!socket) {
        resolve({ ok: false, error: 'サーバーに接続されていません。' });
        return;
      }
      socket.emit('user:update-friend-privacy', { allowIdFriendRequest }, (res) => {
        if (res.ok && res.user) {
          currentUser.value = res.user;
        }
        resolve(res);
      });
    });
  }

  return {
    handleRequestFriend,
    handleAcceptFriend,
    handleRejectFriend,
    handleRemoveFriend,
    handleBlockUser,
    handleUnblockUser,
    handleRegenerateFriendCode,
    handleUpdateFriendPrivacy,
  };
}
