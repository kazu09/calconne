import { useMessageSharing } from './useMessageSharing';
import { useHistory } from './useHistory';
import type { HistoryRequest } from '@/types/chat';
import { requiresAdminTotp } from '@/types/chat';
import { useFriendActions } from './useFriendActions';
import { useAdminActions } from './useAdminActions';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { io, type Socket } from 'socket.io-client';
import { clearSavedToken, fetchCurrentUser, getSavedToken, logoutAccount } from '@/api/auth';
import { revokeProtectedImageCache } from '@/api/uploads';
import type {
  ActionResult,
  PollDraft,
  PollState,
  ActivityItem,
  AnnouncementItem,
  AnnouncementSeverity,
  AuthUser,
  AvatarColor,
  BlockedUserItem,
  ChatMessage,
  ClientToServerEvents,
  CreateRoomPayload,
  DmSummary,
  FriendsStatePayload,
  MentionGroup,
  RoomMember,
  RoomParticipantProfile,
  RoomSummary,
  SendKeyMode,
  ServerToClientEvents,
  ThemeName,
  TypingUser,
  UserProfileUpdatedEvent,
} from '@/types/chat';
import { playNotificationSound, showDesktopNotification } from '@/utils/notifications';

import { SERVER_URL } from '@/api/http';
const SEND_KEY_STORAGE_PREFIX = 'calconne_send_key:';
const DESKTOP_NOTIFY_STORAGE_PREFIX = 'calconne_desktop_notify:';
const SOUND_NOTIFY_STORAGE_PREFIX = 'calconne_sound_notify:';
const DEFAULT_THEME: ThemeName = 'yellow';

function emptyFriendsState(): FriendsStatePayload {
  return { friends: [], incomingRequests: [], outgoingRequests: [] };
}

function loadUserSendKeyMode(userId: string): SendKeyMode {
  const saved = localStorage.getItem(`${SEND_KEY_STORAGE_PREFIX}${userId}`);
  if (saved === 'enter' || saved === 'mod-enter') {
    return saved;
  }
  return 'enter';
}

function loadUserDesktopNotify(userId: string): boolean {
  return localStorage.getItem(`${DESKTOP_NOTIFY_STORAGE_PREFIX}${userId}`) === '1';
}

function loadUserSoundNotify(userId: string): boolean {
  return localStorage.getItem(`${SOUND_NOTIFY_STORAGE_PREFIX}${userId}`) !== '0';
}

export function useChatSession() {
  const theme = ref<ThemeName>(DEFAULT_THEME);
  const sendKeyMode = ref<SendKeyMode>('enter');
  const desktopNotifyEnabled = ref<boolean>(false);
  const soundNotifyEnabled = ref<boolean>(true);
  const isSettingsOpen = ref(false);
  const isActivityOpen = ref(false);
  const isAdminModalOpen = ref(false);

  const authChecking = ref(true);
  const authToken = ref<string | null>(null);
  const currentUser = ref<AuthUser | null>(null);

  const isConnected = ref(false);
  const rooms = ref<RoomSummary[]>([]);
  const dms = ref<DmSummary[]>([]);
  const friendsState = ref<FriendsStatePayload>(emptyFriendsState());
  const blockedUsers = ref<BlockedUserItem[]>([]);
  const activities = ref<ActivityItem[]>([]);
  const announcements = ref<AnnouncementItem[]>([]);
  const allowedReactions = ref<string[]>([]);
  const dismissedAnnouncementIds = ref<string[]>([]);
  const currentRoomId = ref<string | null>(null);
  const pollState = ref<PollState>({ roomId: '', created: [], answered: [] });
  async function pollRequest(
    send: (
      connection: Socket<ServerToClientEvents, ClientToServerEvents>,
      roomId: string
    ) => Promise<ActionResult>
  ): Promise<ActionResult> {
    if (socket?.connected && currentRoomId.value) {
      try {
        return await send(socket, currentRoomId.value);
      } catch {
        return { ok: false, error: '応答がありません。再接続して状態を確認してください。' };
      }
    }
    return { ok: false, error: '接続を確認してください。' };
  }
  const pollActions = {
    create: (draft: PollDraft) =>
      pollRequest((s, roomId) => s.timeout(6000).emitWithAck('poll:create', { ...draft, roomId })),
    vote: (messageId: string, option: number) =>
      pollRequest((s, roomId) =>
        s.timeout(6000).emitWithAck('poll:vote', { roomId, messageId, option })
      ),
    close: (messageId: string) =>
      pollRequest((s, roomId) => s.timeout(6000).emitWithAck('poll:close', { roomId, messageId })),
  };
  const messages = ref<ChatMessage[]>([]);
  const pinnedMessages = ref<ChatMessage[]>([]);
  const isPinsExpanded = ref(false);
  const typingUsers = ref<TypingUser[]>([]);
  const threadTypingByParent = ref<Record<string, TypingUser[]>>({});
  const activeThreadParentId = ref<string | null>(null);
  const activeThreadParent = ref<ChatMessage | null>(null);
  const threadReplies = ref<ChatMessage[]>([]);
  const threadLoading = ref(false);
  const members = ref<RoomMember[]>([]);
  const roomParticipants = ref<RoomParticipantProfile[]>([]);
  const roomMentionGroups = ref<MentionGroup[]>([]);

  const sidebarError = ref('');
  const sidebarSuccess = ref('');
  const noticeMessage = ref('');

  let socket: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;
  async function fetchHistory(payload: HistoryRequest) {
    if (!socket?.connected) throw Error('再接続後にお試しください。');
    const result = await socket.timeout(8000).emitWithAck('message:history', payload);
    if (!result.ok || !result.page) throw Error(result.error ?? '履歴を取得できません。');
    return result.page;
  }
  const roomHistory = useHistory(messages, () => ({ roomId: currentRoomId.value }), fetchHistory);
  const threadHistory = useHistory(
    threadReplies,
    () => ({
      roomId: currentRoomId.value,
      parentMessageId: activeThreadParentId.value ?? undefined,
    }),
    fetchHistory
  );

  const sharing = useMessageSharing(
    () => socket,
    currentRoomId,
    rooms,
    dms,
    messages,
    threadReplies,
    handleSelectRoom,
    noticeMessage
  );
  const unreadActivityCount = computed(() => activities.value.filter((a) => !a.isRead).length);

  const visibleBannerAnnouncements = computed(() =>
    announcements.value.filter(
      (ann) => ann.isActive && !dismissedAnnouncementIds.value.includes(ann.id)
    )
  );

  const activeDm = computed(
    () => dms.value.find((dm) => dm.roomId === currentRoomId.value) ?? null
  );

  const activeGroupRoom = computed(
    () => rooms.value.find((room) => room.id === currentRoomId.value) ?? null
  );

  const activeTitle = computed(() => {
    if (activeDm.value) {
      return activeDm.value.peerUser.displayName;
    }
    return activeGroupRoom.value?.name ?? '';
  });

  const typingIndicatorText = computed(() => {
    const others = typingUsers.value.filter((u) => u.userId !== currentUser.value?.id);
    if (others.length === 0) {
      return '';
    }
    if (others.length === 1) {
      return `${others[0].displayName} さんが入力中…`;
    }
    return `${others[0].displayName} さん他 ${others.length - 1} 人が入力中…`;
  });

  const threadTypingUsers = computed<TypingUser[]>(() => {
    if (!activeThreadParentId.value) {
      return [];
    }
    return threadTypingByParent.value[activeThreadParentId.value] ?? [];
  });

  function announcementSeverityLabel(severity: AnnouncementSeverity): string {
    switch (severity) {
      case 'maintenance':
        return 'メンテナンス';
      case 'warning':
        return '重要';
      case 'info':
        return 'お知らせ';
    }
  }

  function dismissAnnouncement(announcementId: string): void {
    if (!dismissedAnnouncementIds.value.includes(announcementId)) {
      dismissedAnnouncementIds.value.push(announcementId);
    }
  }

  function closeThread(): void {
    activeThreadParentId.value = null;
    activeThreadParent.value = null;
    threadHistory.reset();
    threadLoading.value = false;
  }

  function clearRoomTransientState(): void {
    isPinsExpanded.value = false;
    typingUsers.value = [];
    threadTypingByParent.value = {};
    closeThread();
  }

  function triggerUserAlert(params: { title: string; body: string; roomId?: string }): void {
    if (soundNotifyEnabled.value) {
      playNotificationSound();
    }
    if (desktopNotifyEnabled.value && document.hidden) {
      showDesktopNotification({
        title: params.title,
        body: params.body,
        onClick: () => {
          if (params.roomId) {
            handleSelectRoom(params.roomId);
          }
        },
      });
    }
  }

  function disconnectSocket(): void {
    if (socket) {
      socket.removeAllListeners();
      socket.disconnect();
      socket = null;
    }
    isConnected.value = false;
  }

  function applyCurrentUser(user: AuthUser): void {
    const isDifferentUser = currentUser.value?.id !== user.id;
    currentUser.value = user;
    theme.value = user.theme ?? DEFAULT_THEME;
    if (isDifferentUser) {
      sendKeyMode.value = loadUserSendKeyMode(user.id);
      desktopNotifyEnabled.value = loadUserDesktopNotify(user.id);
      soundNotifyEnabled.value = loadUserSoundNotify(user.id);
    }
  }

  function applyUserProfileUpdate(payload: UserProfileUpdatedEvent): void {
    const patchMessage = (msg: ChatMessage): ChatMessage =>
      msg.type === 'chat' && msg.senderId === payload.userId
        ? {
            ...msg,
            senderName: payload.displayName,
            senderAvatarColor: payload.avatarColor,
          }
        : msg;

    messages.value = messages.value.map(patchMessage);
    pinnedMessages.value = pinnedMessages.value.map(patchMessage);
    if (activeThreadParent.value) {
      activeThreadParent.value = patchMessage(activeThreadParent.value);
    }
    threadReplies.value = threadReplies.value.map(patchMessage);

    roomParticipants.value = roomParticipants.value.map((p) =>
      p.id === payload.userId
        ? { ...p, displayName: payload.displayName, avatarColor: payload.avatarColor }
        : p
    );
    members.value = members.value.map((m) =>
      m.userId === payload.userId
        ? { ...m, userName: payload.displayName, avatarColor: payload.avatarColor }
        : m
    );

    if (currentUser.value?.id === payload.userId) {
      currentUser.value = {
        ...currentUser.value,
        displayName: payload.displayName,
        avatarColor: payload.avatarColor,
      };
    }
  }

  function resetAppState(): void {
    isSettingsOpen.value = false;
    isActivityOpen.value = false;
    isAdminModalOpen.value = false;
    disconnectSocket();
    revokeProtectedImageCache();
    clearSavedToken();
    authToken.value = null;
    currentUser.value = null;
    theme.value = DEFAULT_THEME;
    sendKeyMode.value = 'enter';
    desktopNotifyEnabled.value = false;
    soundNotifyEnabled.value = true;
    currentRoomId.value = null;
    rooms.value = [];
    dms.value = [];
    friendsState.value = emptyFriendsState();
    blockedUsers.value = [];
    activities.value = [];
    announcements.value = [];
    dismissedAnnouncementIds.value = [];
    pollState.value = { roomId: '', created: [], answered: [] };
    roomHistory.reset();
    pinnedMessages.value = [];
    clearRoomTransientState();
    members.value = [];
    roomParticipants.value = [];
    roomMentionGroups.value = [];

    noticeMessage.value = '';
    sidebarError.value = '';
    sidebarSuccess.value = '';
  }

  function handleUpdateTheme(nextTheme: ThemeName): void {
    const previousTheme = theme.value;
    theme.value = nextTheme;
    if (currentUser.value) {
      currentUser.value = { ...currentUser.value, theme: nextTheme };
    }
    if (!socket) {
      return;
    }
    socket.emit('user:update-theme', { theme: nextTheme }, (res) => {
      if (!res.ok || !res.user) {
        theme.value = previousTheme;
        if (currentUser.value) {
          currentUser.value = { ...currentUser.value, theme: previousTheme };
        }
        noticeMessage.value = res.error ?? 'テーマの保存に失敗しました。';
        return;
      }
      applyCurrentUser(res.user);
    });
  }

  function handleUpdateSendKey(nextMode: SendKeyMode): void {
    sendKeyMode.value = nextMode;
    if (currentUser.value) {
      localStorage.setItem(`${SEND_KEY_STORAGE_PREFIX}${currentUser.value.id}`, nextMode);
    }
  }

  function handleUpdateDesktopNotify(enabled: boolean): void {
    desktopNotifyEnabled.value = enabled;
    if (currentUser.value) {
      localStorage.setItem(
        `${DESKTOP_NOTIFY_STORAGE_PREFIX}${currentUser.value.id}`,
        enabled ? '1' : '0'
      );
    }
  }

  function handleUpdateSoundNotify(enabled: boolean): void {
    soundNotifyEnabled.value = enabled;
    if (currentUser.value) {
      localStorage.setItem(
        `${SOUND_NOTIFY_STORAGE_PREFIX}${currentUser.value.id}`,
        enabled ? '1' : '0'
      );
    }
  }

  function connectSocket(token: string): void {
    disconnectSocket();
    if (
      !currentUser.value ||
      currentUser.value.mustChangePassword ||
      requiresAdminTotp(currentUser.value)
    )
      return;

    socket = io(SERVER_URL, {
      withCredentials: true,
      auth: { token },
    });

    socket.on('connect', () => {
      isConnected.value = true;
      socket?.emit('session:init', { preferredRoomId: currentRoomId.value ?? undefined }, (res) => {
        if (!res.ok) {
          noticeMessage.value = res.error ?? '接続の初期化に失敗しました。';
          return;
        }
        if (res.user) {
          applyCurrentUser(res.user);
        }
        currentRoomId.value = res.currentRoomId ?? null;
        rooms.value = res.rooms ?? [];
        dms.value = res.dms ?? [];
        friendsState.value = res.friendsState ?? emptyFriendsState();
        blockedUsers.value = res.blockedUsers ?? [];
        activities.value = res.activities ?? [];
        announcements.value = res.announcements ?? [];
        allowedReactions.value = res.allowedReactions ?? [];
        roomHistory.reset(res.messages);
        pinnedMessages.value = res.pinnedMessages ?? [];
        clearRoomTransientState();
        members.value = res.members ?? [];
        roomParticipants.value = res.participants ?? [];
        roomMentionGroups.value = res.mentionGroups ?? [];
        sharing.followLink();
      });
    });

    socket.on('connect_error', (err) => {
      isConnected.value = false;
      if (err.message === 'UNAUTHORIZED') {
        resetAppState();
      }
    });

    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') resetAppState();
      isConnected.value = false;
    });

    socket.on('auth:user-updated', (updatedUser) => {
      applyCurrentUser(updatedUser);
      if (requiresAdminTotp(updatedUser)) {
        isSettingsOpen.value = isActivityOpen.value = isAdminModalOpen.value = false;
        disconnectSocket();
        return;
      }
      if (updatedUser.role !== 'admin') {
        isAdminModalOpen.value = false;
      }
    });

    socket.on('user:profile-updated', (payload) => {
      applyUserProfileUpdate(payload);
    });

    socket.on('account:banned', (payload) => {
      resetAppState();
      window.alert(payload.message || 'このアカウントは管理者により利用停止されました。');
    });

    socket.on('rooms:updated', (updatedRooms) => {
      rooms.value = updatedRooms;
    });

    socket.on('dms:updated', (updatedDms) => {
      dms.value = updatedDms;
    });

    socket.on('friends:updated', (updatedFriendsState) => {
      friendsState.value = updatedFriendsState;
    });

    socket.on('blocked:updated', (updatedBlocked) => {
      blockedUsers.value = updatedBlocked;
    });

    socket.on('activities:updated', (updatedActivities) => {
      activities.value = updatedActivities;
    });

    socket.on('announcements:updated', (updatedAnnouncements) => {
      announcements.value = updatedAnnouncements;
    });

    socket.on('friend:notify', (payload) => {
      if (payload.type === 'request_received') {
        const text = `${payload.fromUserName} (@${payload.fromLoginId}) さんからフレンド申請が届きました`;
        noticeMessage.value = text;
        triggerUserAlert({ title: 'CalConne - フレンド申請', body: text });
      } else {
        const text = `${payload.fromUserName} (@${payload.fromLoginId}) さんとフレンドになりました！`;
        noticeMessage.value = text;
        triggerUserAlert({ title: 'CalConne - フレンド承認', body: text });
      }
    });

    socket.on('room:members', (updatedMembers) => {
      members.value = updatedMembers;
    });

    socket.on('room:participants', (updatedParticipants) => {
      roomParticipants.value = updatedParticipants;
    });

    socket.on('room:mention-groups', (updatedGroups) => {
      roomMentionGroups.value = updatedGroups;
    });

    socket.on('poll:state', (state) => {
      pollState.value = state;
    });
    socket.on('message:new', (message) => {
      if (message.roomId !== currentRoomId.value) {
        return;
      }
      if (message.parentMessageId) {
        if (activeThreadParentId.value === message.parentMessageId) {
          threadHistory.receive(message);
        }
      } else {
        roomHistory.receive(message);
      }

      if (
        message.type === 'chat' &&
        message.senderId !== currentUser.value?.id &&
        (!activeGroupRoom.value || activeGroupRoom.value.mode === 'standard') &&
        document.hidden
      ) {
        triggerUserAlert({
          title: `CalConne - ${activeTitle.value || message.senderName}`,
          body: `${message.senderName}: ${message.text || '[画像]'}`,
          roomId: message.roomId,
        });
      }
    });

    socket.on('thread:meta-updated', (payload) => {
      if (payload.roomId !== currentRoomId.value) {
        return;
      }
      const target = messages.value.find((m) => m.id === payload.parentMessageId);
      if (target) {
        target.replyCount = payload.replyCount;
        target.lastReplyTime = payload.lastReplyTime;
      }
      if (activeThreadParent.value?.id === payload.parentMessageId) {
        activeThreadParent.value.replyCount = payload.replyCount;
        activeThreadParent.value.lastReplyTime = payload.lastReplyTime;
      }
    });

    socket.on('room:pins-updated', (payload) => {
      if (payload.roomId !== currentRoomId.value) {
        return;
      }
      pinnedMessages.value = payload.pinnedMessages;
      if (payload.pinnedMessages.length === 0) {
        isPinsExpanded.value = false;
      }
    });

    socket.on('room:typing', (payload) => {
      if (payload.roomId !== currentRoomId.value) {
        return;
      }
      if (payload.parentMessageId) {
        threadTypingByParent.value = {
          ...threadTypingByParent.value,
          [payload.parentMessageId]: payload.users,
        };
      } else {
        typingUsers.value = payload.users;
      }
    });

    socket.on('message:updated', (updatedMessage) => {
      if (updatedMessage.roomId !== currentRoomId.value) {
        return;
      }
      const index = messages.value.findIndex((m) => m.id === updatedMessage.id);
      if (index !== -1) {
        messages.value[index] = updatedMessage;
      }
      if (activeThreadParent.value?.id === updatedMessage.id) {
        activeThreadParent.value = updatedMessage;
      }
      const replyIdx = threadReplies.value.findIndex((m) => m.id === updatedMessage.id);
      if (replyIdx !== -1) {
        threadReplies.value[replyIdx] = updatedMessage;
      }
    });

    socket.on('message:deleted', (payload) => {
      if (payload.roomId !== currentRoomId.value) {
        return;
      }
      messages.value = messages.value.filter((m) => m.id !== payload.messageId);
      if (activeThreadParentId.value === payload.messageId) {
        closeThread();
      } else {
        threadReplies.value = threadReplies.value.filter((m) => m.id !== payload.messageId);
      }
    });

    socket.on('message:reactions', (payload) => {
      if (payload.roomId !== currentRoomId.value) {
        return;
      }
      const target = messages.value.find((m) => m.id === payload.messageId);
      if (target) {
        target.reactions = payload.reactions;
      }
      const replyTarget = threadReplies.value.find((m) => m.id === payload.messageId);
      if (replyTarget) {
        replyTarget.reactions = payload.reactions;
      }
    });

    socket.on('dm:notify', (payload) => {
      if (payload.roomId !== currentRoomId.value) {
        noticeMessage.value = `${payload.senderName} さんから個人メッセージが届きました`;
        triggerUserAlert({
          title: `CalConne - ${payload.senderName} さんからのDM`,
          body: payload.text,
          roomId: payload.roomId,
        });
      }
    });

    socket.on('mention:notify', (payload) => {
      const place = payload.isDm ? '個人チャット' : `「${payload.roomName}」`;
      const body = `${payload.senderName} (@${payload.senderLoginId}) さんが ${place} で ${payload.mentionLabel} をメンションしました`;
      if (payload.roomId !== currentRoomId.value) {
        noticeMessage.value = body;
        triggerUserAlert({
          title: `CalConne - メンション (${payload.mentionLabel})`,
          body: `${payload.senderName}: ${payload.text}`,
          roomId: payload.roomId,
        });
      } else if (document.hidden) {
        triggerUserAlert({
          title: `CalConne - メンション (${payload.mentionLabel})`,
          body: `${payload.senderName}: ${payload.text}`,
          roomId: payload.roomId,
        });
      }
    });

    socket.on('room:deleted', (payload) => {
      if (currentRoomId.value === payload.deletedRoomId) {
        currentRoomId.value = null;
        roomHistory.reset();
        pinnedMessages.value = [];
        clearRoomTransientState();
        members.value = [];
        roomParticipants.value = [];
        roomMentionGroups.value = [];
      }
      noticeMessage.value = `「${payload.deletedRoomName}」が終了または削除されました。`;
    });
  }

  function handleAuthenticated(payload: { token: string; user: AuthUser }): void {
    authToken.value = payload.token;
    applyCurrentUser(payload.user);
    currentRoomId.value = null;
    sidebarError.value = '';
    sidebarSuccess.value = '';
    noticeMessage.value = '';
    connectSocket(payload.token);
  }

  function handleRequiredSetupCompleted(updatedUser: AuthUser): void {
    applyCurrentUser(updatedUser);
    if (authToken.value) {
      connectSocket(authToken.value);
    }
  }

  async function handleLogout(): Promise<void> {
    const token = authToken.value;
    resetAppState();
    if (token) {
      await logoutAccount(token);
    }
  }

  function handleAccountDeleted(): void {
    resetAppState();
  }

  function handleUserUpdated(updatedUser: AuthUser): void {
    applyCurrentUser(updatedUser);
  }

  const {
    handleRequestFriend,
    handleAcceptFriend,
    handleRejectFriend,
    handleRemoveFriend,
    handleBlockUser,
    handleUnblockUser,
    handleRegenerateFriendCode,
    handleUpdateFriendPrivacy,
  } = useFriendActions(() => socket, currentUser, blockedUsers, sidebarError, sidebarSuccess);
  const {
    handleFetchAdminUsers,
    handleSetUserRole,
    handleSetUserBanned,
    handleResetUserTotp,
    handleResetUserPassword,
    handleCreateAdminUser,
    handleFetchRegistrationPolicy,
    handleUpdateRegistrationPolicy,
  } = useAdminActions(() => socket);

  function handleSelectRoom(roomId: string, jumpMessageId?: string): void {
    if (!socket) {
      return;
    }
    if (roomId === currentRoomId.value) {
      if (jumpMessageId) {
        handleJumpToMessage(jumpMessageId);
      }
      return;
    }
    sidebarError.value = '';
    socket.emit('room:join', { roomId }, (res) => {
      if (!res.ok) {
        sidebarError.value = res.error ?? 'ルームの切り替えに失敗しました。';
        return;
      }
      if (res.roomId) {
        currentRoomId.value = res.roomId;
      }
      roomHistory.reset(res.messages);
      pinnedMessages.value = res.pinnedMessages ?? [];
      clearRoomTransientState();
      members.value = res.members ?? [];
      roomParticipants.value = res.participants ?? [];
      roomMentionGroups.value = res.mentionGroups ?? [];

      noticeMessage.value = '';
      if (jumpMessageId) {
        handleJumpToMessage(jumpMessageId);
      }
    });
  }

  function handleCreateRoom(payload: CreateRoomPayload): void {
    if (!socket) {
      return;
    }
    sidebarError.value = '';
    socket.emit('room:create', payload, (res) => {
      if (!res.ok || !res.room) {
        sidebarError.value = res.error ?? 'ルームの作成に失敗しました。';
        return;
      }
      handleSelectRoom(res.room.id);
    });
  }

  function handleDeleteRoom(roomId: string): void {
    if (!socket) {
      return;
    }
    sidebarError.value = '';
    socket.emit('room:delete', { roomId }, (res) => {
      if (!res.ok) {
        sidebarError.value = res.error ?? 'ルームの削除に失敗しました。';
      }
    });
  }

  function handleInviteUser(targetUserId: string): void {
    if (!socket || !currentRoomId.value) {
      return;
    }
    socket.emit('room:invite', { roomId: currentRoomId.value, targetUserId }, (res) => {
      if (!res.ok && res.error) {
        noticeMessage.value = res.error;
      }
    });
  }

  function handleLeavePrivateRoom(): void {
    if (!socket || !currentRoomId.value) {
      return;
    }
    socket.emit('room:leave', { roomId: currentRoomId.value }, (res) => {
      if (!res.ok) {
        noticeMessage.value = res.error ?? 'ルームからの退出に失敗しました。';
        return;
      }
      currentRoomId.value = null;
      roomHistory.reset();
      pinnedMessages.value = [];
      clearRoomTransientState();
      members.value = [];
      roomParticipants.value = [];
      roomMentionGroups.value = [];
      noticeMessage.value = '非公開ルームから退出しました。';
    });
  }

  function handleOpenDm(targetUserId: string): void {
    if (!socket) {
      return;
    }
    sidebarError.value = '';
    socket.emit('dm:open', { targetUserId }, (res) => {
      if (!res.ok || !res.roomId) {
        sidebarError.value = res.error ?? '個人チャットの開始に失敗しました。';
        return;
      }
      currentRoomId.value = res.roomId;
      roomHistory.reset(res.messages);
      pinnedMessages.value = res.pinnedMessages ?? [];
      clearRoomTransientState();
      members.value = res.members ?? [];
      roomParticipants.value = res.participants ?? [];
      roomMentionGroups.value = res.mentionGroups ?? [];

      noticeMessage.value = '';
    });
  }

  function handleSaveMentionGroup(payload: {
    groupId?: string;
    handle: string;
    memberIds: string[];
  }): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      if (!socket || !currentRoomId.value) {
        resolve({ ok: false, error: 'ルームが選択されていません。' });
        return;
      }
      socket.emit(
        'mention-group:save',
        {
          roomId: currentRoomId.value,
          groupId: payload.groupId,
          handle: payload.handle,
          memberIds: payload.memberIds,
        },
        (res) => {
          if (res.ok && res.groups) {
            roomMentionGroups.value = res.groups;
          }
          resolve(res);
        }
      );
    });
  }

  function handleRenameRoom(name: string): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      if (!socket || !currentRoomId.value) {
        resolve({ ok: false, error: 'ルームが選択されていません。' });
        return;
      }
      socket.emit('room:rename', { roomId: currentRoomId.value, name }, (res) => resolve(res));
    });
  }

  function handleRemoveRoomMember(targetUserId: string): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      if (!socket || !currentRoomId.value) {
        resolve({ ok: false, error: 'ルームが選択されていません。' });
        return;
      }
      socket.emit('room:remove-member', { roomId: currentRoomId.value, targetUserId }, (res) =>
        resolve(res)
      );
    });
  }

  function handleDeleteMentionGroup(groupId: string): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      if (!socket || !currentRoomId.value) {
        resolve({ ok: false, error: 'ルームが選択されていません。' });
        return;
      }
      socket.emit('mention-group:delete', { roomId: currentRoomId.value, groupId }, (res) => {
        if (res.ok && res.groups) {
          roomMentionGroups.value = res.groups;
        }
        resolve(res);
      });
    });
  }

  function handleMarkAllActivitiesRead(): void {
    socket?.emit('activity:mark-read', {});
  }

  function handleCreateAnnouncement(payload: {
    title: string;
    body: string;
    severity: AnnouncementSeverity;
  }): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      if (!socket) {
        resolve({ ok: false, error: 'サーバーに接続されていません。' });
        return;
      }
      socket.emit('announcement:create', payload, (res) => resolve(res));
    });
  }

  function handleToggleAnnouncement(payload: {
    announcementId: string;
    isActive: boolean;
  }): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      if (!socket) {
        resolve({ ok: false, error: 'サーバーに接続されていません。' });
        return;
      }
      socket.emit('announcement:toggle', payload, (res) => resolve(res));
    });
  }

  function handleDeleteAnnouncement(
    announcementId: string
  ): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      if (!socket) {
        resolve({ ok: false, error: 'サーバーに接続されていません。' });
        return;
      }
      socket.emit('announcement:delete', { announcementId }, (res) => resolve(res));
    });
  }

  function handleSelectActivity(item: ActivityItem): void {
    if (!item.isRead) {
      socket?.emit('activity:mark-read', { activityId: item.id });
    }
    isActivityOpen.value = false;
    if (item.roomId) {
      handleSelectRoom(item.roomId, item.messageId ?? undefined);
    }
  }

  function handleSearchMessages(query: string): Promise<{
    ok: boolean;
    error?: string;
    messages?: ChatMessage[];
  }> {
    return new Promise((resolve) => {
      if (!socket || !currentRoomId.value) {
        resolve({ ok: false, error: 'ルームが選択されていません。' });
        return;
      }
      socket.emit('message:search', { roomId: currentRoomId.value, query }, (res) => resolve(res));
    });
  }

  async function handleJumpToMessage(messageId: string) {
    closeThread();
    const page = await roomHistory.load('around', messageId);
    if (page?.threadId) handleOpenThread(page.threadId, messageId);
  }

  function handleSaveProfile(payload: {
    displayName: string;
    avatarColor: AvatarColor;
  }): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      if (!socket) {
        resolve({ ok: false, error: 'サーバーに接続されていません。' });
        return;
      }
      socket.emit('user:update-profile', payload, (res) => {
        if (!res.ok || !res.user) {
          resolve({ ok: false, error: res.error ?? 'プロフィールの更新に失敗しました。' });
          return;
        }
        applyCurrentUser(res.user);
        applyUserProfileUpdate({
          userId: res.user.id,
          displayName: res.user.displayName,
          avatarColor: res.user.avatarColor,
        });
        resolve({ ok: true });
      });
    });
  }

  function handleReactMessage(payload: { messageId: string; emoji: string }): void {
    if (!socket) {
      return;
    }
    socket.emit('message:react', payload, (res) => {
      if (res && !res.ok && res.error) {
        noticeMessage.value = res.error;
      }
    });
  }

  function handleSendMessage(payload: { text: string; imageUrl?: string }): void {
    if (!socket) {
      return;
    }
    socket.emit('message:send', { ...payload, roomId: currentRoomId.value ?? undefined }, (res) => {
      if (res && !res.ok && res.error) {
        noticeMessage.value = res.error;
      }
    });
  }

  function handleOpenThread(parentMessageId: string, replyId?: string): void {
    if (!socket) {
      return;
    }
    activeThreadParentId.value = parentMessageId;
    activeThreadParent.value = messages.value.find((m) => m.id === parentMessageId) ?? null;
    threadHistory.reset();
    threadLoading.value = true;
    socket.emit('thread:load', { parentMessageId }, (res) => {
      if (activeThreadParentId.value !== parentMessageId) return;
      threadLoading.value = false;
      if (!res.ok) {
        noticeMessage.value = res.error ?? 'スレッドの読み込みに失敗しました。';
        closeThread();
        return;
      }
      if (res.parentMessage) {
        activeThreadParent.value = res.parentMessage;
      }
      threadHistory.reset(res.replies);
      if (replyId) void threadHistory.load('around', replyId);
    });
  }

  function handleSendThreadReply(payload: {
    parentMessageId: string;
    text: string;
    imageUrl?: string;
  }): void {
    if (!socket) {
      return;
    }
    socket.emit(
      'message:send',
      {
        text: payload.text,
        imageUrl: payload.imageUrl,
        parentMessageId: payload.parentMessageId,
      },
      (res) => {
        if (res && !res.ok && res.error) {
          noticeMessage.value = res.error;
        }
      }
    );
  }

  function handleTogglePin(payload: { messageId: string; pinned: boolean }): void {
    if (!socket) {
      return;
    }
    socket.emit('message:pin', payload, (res) => {
      if (!res.ok && res.error) {
        noticeMessage.value = res.error;
      }
    });
  }

  function jumpToPinnedMessage(messageId: string): void {
    isPinsExpanded.value = false;
    handleJumpToMessage(messageId);
  }

  function handleTypingUpdate(isTyping: boolean): void {
    if (!socket || !currentRoomId.value) {
      return;
    }
    socket.emit('typing:update', {
      roomId: currentRoomId.value,
      isTyping,
      parentMessageId: null,
    });
  }

  function handleThreadTypingUpdate(payload: { parentMessageId: string; isTyping: boolean }): void {
    if (!socket || !currentRoomId.value) {
      return;
    }
    socket.emit('typing:update', {
      roomId: currentRoomId.value,
      isTyping: payload.isTyping,
      parentMessageId: payload.parentMessageId,
    });
  }

  function handleEditMessage(payload: {
    messageId: string;
    text: string;
  }): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      if (!socket) {
        resolve({ ok: false, error: 'サーバーに接続されていません。' });
        return;
      }
      socket.emit('message:edit', payload, (res) => resolve(res));
    });
  }

  function handleReport(messageId: string, reason: string) {
    socket?.emit('message:report', { messageId, reason }, (res) => {
      noticeMessage.value = res.ok
        ? '通報を受け付けました。'
        : (res.error ?? '通報に失敗しました。');
    });
  }
  function handleDeleteMessage(messageId: string): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      if (!socket) {
        resolve({ ok: false, error: 'サーバーに接続されていません。' });
        return;
      }
      socket.emit('message:delete', { messageId }, (res) => resolve(res));
    });
  }

  onMounted(async () => {
    window.addEventListener('hashchange', sharing.followLink);
    const token = getSavedToken();
    if (token) {
      try {
        const user = await fetchCurrentUser(token);
        if (user) {
          authToken.value = token;
          applyCurrentUser(user);
          connectSocket(token);
        } else {
          clearSavedToken();
        }
      } catch {
        clearSavedToken();
      }
    }
    authChecking.value = false;
  });

  onBeforeUnmount(() => {
    window.removeEventListener('hashchange', sharing.followLink);
    disconnectSocket();
  });

  return {
    theme,
    sendKeyMode,
    desktopNotifyEnabled,
    soundNotifyEnabled,
    isSettingsOpen,
    isActivityOpen,
    isAdminModalOpen,
    authChecking,
    authToken,
    currentUser,
    isConnected,
    rooms,
    dms,
    friendsState,
    blockedUsers,
    activities,
    announcements,
    allowedReactions,
    currentRoomId,
    pollActions,
    pollState,
    messages,
    pinnedMessages,
    isPinsExpanded,
    activeThreadParentId,
    activeThreadParent,
    threadReplies,
    threadLoading,
    members,
    roomParticipants,
    roomMentionGroups,
    sharing,
    roomHistory,
    threadHistory,
    sidebarError,
    sidebarSuccess,
    noticeMessage,
    unreadActivityCount,
    visibleBannerAnnouncements,
    activeDm,
    activeGroupRoom,
    activeTitle,
    typingIndicatorText,
    threadTypingUsers,
    announcementSeverityLabel,
    dismissAnnouncement,
    closeThread,
    handleUpdateTheme,
    handleUpdateSendKey,
    handleUpdateDesktopNotify,
    handleUpdateSoundNotify,
    handleAuthenticated,
    handleRequiredSetupCompleted,
    handleLogout,
    handleAccountDeleted,
    handleUserUpdated,
    handleRequestFriend,
    handleAcceptFriend,
    handleRejectFriend,
    handleRemoveFriend,
    handleBlockUser,
    handleUnblockUser,
    handleRegenerateFriendCode,
    handleUpdateFriendPrivacy,
    handleFetchAdminUsers,
    handleSetUserRole,
    handleSetUserBanned,
    handleResetUserTotp,
    handleResetUserPassword,
    handleCreateAdminUser,
    handleFetchRegistrationPolicy,
    handleUpdateRegistrationPolicy,
    handleSelectRoom,
    handleCreateRoom,
    handleDeleteRoom,
    handleInviteUser,
    handleLeavePrivateRoom,
    handleOpenDm,
    handleSaveMentionGroup,
    handleRenameRoom,
    handleRemoveRoomMember,
    handleDeleteMentionGroup,
    handleMarkAllActivitiesRead,
    handleCreateAnnouncement,
    handleToggleAnnouncement,
    handleDeleteAnnouncement,
    handleSelectActivity,
    handleSearchMessages,
    handleJumpToMessage,
    handleSaveProfile,
    handleReactMessage,
    handleSendMessage,
    handleOpenThread,
    handleSendThreadReply,
    handleTogglePin,
    jumpToPinnedMessage,
    handleTypingUpdate,
    handleThreadTypingUpdate,
    handleEditMessage,
    handleReport,
    handleDeleteMessage,
  };
}
