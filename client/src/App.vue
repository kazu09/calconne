<template>
  <div class="app-root" :data-theme="theme">
    <div v-if="authChecking" class="loading-screen">
      <div class="loading-text">読み込み中...</div>
    </div>

    <AuthView v-else-if="!currentUser" @authenticated="handleAuthenticated" />

    <ForcePasswordChangeView
      v-else-if="currentUser.mustChangePassword && authToken"
      :user="currentUser"
      :auth-token="authToken"
      @completed="handleRequiredSetupCompleted"
      @logout="handleLogout"
    />

    <AdminTotpSetup
      v-else-if="requiresAdminTotp(currentUser) && authToken"
      :token="authToken"
      @completed="handleRequiredSetupCompleted"
      @logout="handleLogout"
    />
    <div v-else id="chat-app">
      <AppHeader
        :connected="isConnected"
        :user-name="currentUser.displayName"
        :login-id="currentUser.loginId"
        :avatar-color="currentUser.avatarColor"
        :is-admin="currentUser.role === 'admin'"
        :unread-activity-count="unreadActivityCount"
        @logout="handleLogout"
        @open-settings="isSettingsOpen = true"
        @open-activity="isActivityOpen = true"
        @open-admin="isAdminModalOpen = true"
      />

      <!-- 管理者からの全体お知らせバナー -->
      <div
        v-for="ann in visibleBannerAnnouncements"
        :key="ann.id"
        class="announcement-banner"
        :class="`ann-${ann.severity}`"
        role="status"
      >
        <div class="announcement-banner-body">
          <span class="announcement-tag">{{ announcementSeverityLabel(ann.severity) }}</span>
          <strong class="announcement-title">{{ ann.title }}</strong>
          <span class="announcement-text">{{ ann.body }}</span>
        </div>
        <button
          type="button"
          class="announcement-close"
          aria-label="お知らせを閉じる"
          @click="dismissAnnouncement(ann.id)"
        >
          ×
        </button>
      </div>

      <button
        v-if="currentRoomId"
        type="button"
        class="mobile-navigation"
        :aria-expanded="showRooms"
        @click="showRooms = !showRooms"
      >
        {{ showRooms ? '← チャットに戻る' : '☰ ルーム・個人スペース・DM' }}
      </button>
      <div class="chat-body" :class="{ 'show-rooms': showRooms || !currentRoomId }">
        <ChatLayoutSidebar
          :is-admin="currentUser.role === 'admin'"
          :rooms="rooms"
          :dms="dms"
          :friends-state="friendsState"
          :current-user-id="currentUser.id"
          :current-room-id="currentRoomId"
          :user-name="currentUser.displayName"
          :login-id="currentUser.loginId"
          :avatar-color="currentUser.avatarColor"
          :feedback-error="sidebarError"
          :feedback-success="sidebarSuccess"
          @select-room="
            showRooms = false;
            handleSelectRoom($event);
          "
          @create-room="handleCreateRoom"
          @delete-room="handleDeleteRoom"
          @open-dm="handleOpenDm"
          @request-friend="handleRequestFriend"
          @accept-friend="handleAcceptFriend"
          @reject-friend="handleRejectFriend"
          @remove-friend="handleRemoveFriend"
          @block-user="handleBlockUser"
          @open-settings="isSettingsOpen = true"
          @clear-error="sidebarError = ''"
          @clear-success="sidebarSuccess = ''"
        />
        <main class="main-chat-area">
          <div v-if="noticeMessage" class="room-notice" role="status">
            <span>{{ noticeMessage }}</span>
            <button
              type="button"
              class="notice-close"
              aria-label="閉じる"
              @click="noticeMessage = ''"
            >
              ×
            </button>
          </div>

          <template v-if="currentRoomId">
            <div class="room-workspace">
              <div class="room-primary-col">
                <RoomHeaderBar
                  :room-id="currentRoomId"
                  :room-name="activeTitle"
                  :members="members"
                  :participants="roomParticipants"
                  :mention-groups="roomMentionGroups"
                  :active-room="activeGroupRoom"
                  :dm-peer="activeDm?.peerUser ?? null"
                  :current-user-id="currentUser.id"
                  :friends="friendsState.friends"
                  :on-search-messages="handleSearchMessages"
                  :on-save-mention-group="handleSaveMentionGroup"
                  :on-delete-mention-group="handleDeleteMentionGroup"
                  :on-rename-room="handleRenameRoom"
                  :on-remove-room-member="handleRemoveRoomMember"
                  @invite-user="handleInviteUser"
                  @leave-room="handleLeavePrivateRoom"
                  @jump-to-message="handleJumpToMessage"
                />

                <!-- ピン留めメッセージバー -->
                <div v-if="pinnedMessages.length > 0" ref="pinsBarRef" class="pins-bar-wrap">
                  <button
                    type="button"
                    class="pins-bar-toggle"
                    :aria-expanded="isPinsExpanded"
                    @click="isPinsExpanded = !isPinsExpanded"
                  >
                    <span class="pins-bar-icon">📌</span>
                    <span class="pins-bar-label">ピン留め ({{ pinnedMessages.length }}件)</span>
                    <span class="pins-bar-preview">
                      {{ pinnedMessages[0].senderName }}: {{ pinnedMessages[0].text || '[画像]' }}
                    </span>
                    <span class="pins-bar-caret">{{ isPinsExpanded ? '▲' : '▼' }}</span>
                  </button>

                  <div v-if="isPinsExpanded" class="pins-dropdown">
                    <ul class="list-unstyled mb-0 pins-list">
                      <li v-for="pin in pinnedMessages" :key="pin.id" class="pin-item">
                        <div class="pin-item-head">
                          <strong class="pin-sender">{{ pin.senderName }}</strong>
                          <span class="pin-time">{{ pin.time }}</span>
                          <span v-if="pin.pinnedByName" class="pin-by">
                            ({{ pin.pinnedByName }} が固定)
                          </span>
                        </div>
                        <div class="pin-item-text">{{ pin.text || '[画像]' }}</div>
                        <div class="pin-item-actions">
                          <button
                            type="button"
                            class="pin-mini-btn"
                            @click="jumpToPinnedMessage(pin.id)"
                          >
                            移動
                          </button>
                          <button
                            type="button"
                            class="pin-mini-btn"
                            @click="handleTogglePin({ messageId: pin.id, pinned: false })"
                          >
                            ピン解除
                          </button>
                        </div>
                      </li>
                    </ul>
                  </div>
                </div>

                <MessageList
                  :sharing="sharing"
                  :poll-actions="pollActions"
                  :poll-state="pollState"
                  :messages="messages"
                  :current-user-id="currentUser.id"
                  :current-login-id="currentUser.loginId"
                  :participants="roomParticipants"
                  :mention-groups="roomMentionGroups"
                  :is-dm="Boolean(activeDm)"
                  :history="roomHistory"
                  :key="currentRoomId"
                  :allowed-reactions="allowedReactions"
                  :auth-token="authToken"
                  :on-edit-message="handleEditMessage"
                  :on-delete-message="handleDeleteMessage"
                  :on-report="handleReport"
                  :is-admin="currentUser.role === 'admin'"
                  class="flex-grow-1"
                  @react="handleReactMessage"
                  @open-thread="handleOpenThread"
                  @toggle-pin="handleTogglePin"
                />

                <div v-if="typingIndicatorText" class="typing-indicator-bar" aria-live="polite">
                  <span class="typing-dots" aria-hidden="true"> <span /><span /><span /> </span>
                  <span>{{ typingIndicatorText }}</span>
                </div>

                <small v-if="activeGroupRoom?.mode === 'anonymous'" class="px-3"
                  >匿名投稿です。通報時は監査担当者が理由を記録して投稿者を照会できます。画像は添付できません。</small
                >
                <MessageInputForm
                  :anonymous="activeGroupRoom?.mode === 'anonymous'"
                  :disable-mentions="!!activeGroupRoom && activeGroupRoom.mode !== 'standard'"
                  :key="currentRoomId"
                  :on-create-poll="
                    activeGroupRoom?.mode === 'personal' ? undefined : pollActions.create
                  "
                  :disabled="!isConnected"
                  :room-name="activeTitle"
                  :is-dm="Boolean(activeDm)"
                  :send-key-mode="sendKeyMode"
                  :participants="roomParticipants"
                  :mention-groups="roomMentionGroups"
                  :current-user-id="currentUser.id"
                  :auth-token="authToken"
                  @send="handleSendMessage"
                  @typing="handleTypingUpdate"
                />
              </div>

              <ThreadPanel
                :sharing="sharing"
                :history="threadHistory"
                :key="activeThreadParentId"
                :anonymous="activeGroupRoom?.mode === 'anonymous'"
                :disable-mentions="!!activeGroupRoom && activeGroupRoom.mode !== 'standard'"
                v-if="activeThreadParentId"
                :parent-message="activeThreadParent"
                :replies="threadReplies"
                :loading="threadLoading"
                :disabled="!isConnected"
                :current-user-id="currentUser.id"
                :current-login-id="currentUser.loginId"
                :participants="roomParticipants"
                :mention-groups="roomMentionGroups"
                :is-dm="Boolean(activeDm)"
                :send-key-mode="sendKeyMode"
                :allowed-reactions="allowedReactions"
                :typing-users="threadTypingUsers"
                :auth-token="authToken"
                :on-edit-message="handleEditMessage"
                :on-delete-message="handleDeleteMessage"
                :on-report="handleReport"
                :is-admin="currentUser.role === 'admin'"
                @close="closeThread"
                @send-reply="handleSendThreadReply"
                @react="handleReactMessage"
                @typing="handleThreadTypingUpdate"
              />
            </div>
          </template>

          <div v-else class="welcome-panel">
            <div class="welcome-card">
              <div class="welcome-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="28" height="28" fill="none">
                  <path
                    d="M4 12C4 7.58172 7.58172 4 12 4C16.4183 4 20 7.58172 20 12C20 16.4183 16.4183 20 12 20H5.5L4 21.5V12Z"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                  <circle cx="9.2" cy="12" r="1.2" fill="currentColor" />
                  <circle cx="12.2" cy="12" r="1.2" fill="currentColor" />
                  <circle cx="15.2" cy="12" r="1.2" fill="currentColor" />
                </svg>
              </div>
              <h2 class="welcome-title">ようこそ、{{ currentUser.displayName }} さん</h2>
              <p class="welcome-desc">
                あなたのフレンド招待コードは
                <code class="welcome-code">{{ currentUser.friendCode }}</code> です。<br />
                知り合いにコードを共有するか、左の「<strong>フレンド + 追加</strong
                >」から相手の招待コードを入力すると安全にやり取りを始められます。
              </p>
            </div>
          </div>
        </main>
      </div>

      <ShareDialog v-if="sharing.state.selected" :sharing="sharing" :user-id="currentUser.id" />
      <AdminPanelModal
        :token="authToken ?? ''"
        :on-delete-message="handleDeleteMessage"
        v-if="isAdminModalOpen && currentUser.role === 'admin'"
        :current-user-id="currentUser.id"
        :announcements="announcements"
        :on-create-announcement="handleCreateAnnouncement"
        :on-toggle-announcement="handleToggleAnnouncement"
        :on-delete-announcement="handleDeleteAnnouncement"
        :on-fetch-users="handleFetchAdminUsers"
        :on-set-user-role="handleSetUserRole"
        :on-set-user-banned="handleSetUserBanned"
        :on-reset-user-totp="handleResetUserTotp"
        :on-reset-user-password="handleResetUserPassword"
        :on-create-user="handleCreateAdminUser"
        :on-fetch-registration-policy="handleFetchRegistrationPolicy"
        :on-update-registration-policy="handleUpdateRegistrationPolicy"
        @close="isAdminModalOpen = false"
      />

      <ActivityDrawer
        v-if="isActivityOpen"
        :activities="activities"
        @close="isActivityOpen = false"
        @mark-all-read="handleMarkAllActivitiesRead"
        @select-activity="handleSelectActivity"
      />

      <SettingsModal
        v-if="isSettingsOpen && authToken"
        :user="currentUser"
        :auth-token="authToken"
        :theme="theme"
        :send-key-mode="sendKeyMode"
        :desktop-notify-enabled="desktopNotifyEnabled"
        :sound-notify-enabled="soundNotifyEnabled"
        :blocked-users="blockedUsers"
        :on-save-profile="handleSaveProfile"
        :on-regenerate-friend-code="handleRegenerateFriendCode"
        :on-update-friend-privacy="handleUpdateFriendPrivacy"
        :on-unblock-user="handleUnblockUser"
        @close="isSettingsOpen = false"
        @update-theme="handleUpdateTheme"
        @update-send-key="handleUpdateSendKey"
        @update-desktop-notify="handleUpdateDesktopNotify"
        @update-sound-notify="handleUpdateSoundNotify"
        @account-deleted="handleAccountDeleted"
        @user-updated="handleUserUpdated"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { requiresAdminTotp } from '@/types/chat';
import AdminTotpSetup from '@/components/auth/AdminTotpSetup.vue';
import AuthView from '@/components/auth/AuthView.vue';
import ForcePasswordChangeView from '@/components/auth/ForcePasswordChangeView.vue';
import MessageInputForm from '@/components/chat/MessageInputForm.vue';
import ShareDialog from '@/components/chat/ShareDialog.vue';
import MessageList from '@/components/chat/MessageList.vue';
import RoomHeaderBar from '@/components/chat/RoomHeaderBar.vue';
import ThreadPanel from '@/components/chat/ThreadPanel.vue';
import AppHeader from '@/components/layout/AppHeader.vue';
import ChatLayoutSidebar from '@/components/layout/ChatLayoutSidebar.vue';
import ActivityDrawer from '@/components/modals/ActivityDrawer.vue';
import AdminPanelModal from '@/components/modals/AdminPanelModal.vue';
import SettingsModal from '@/components/modals/SettingsModal.vue';
import { useChatSession } from '@/composables/useChatSession';

const showRooms = ref(false);
const pinsBarRef = ref<HTMLElement | null>(null);

const {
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
} = useChatSession();

function handleGlobalPointerDown(event: PointerEvent): void {
  const target = event.target as Node | null;
  if (isPinsExpanded.value && target && !pinsBarRef.value?.contains(target)) {
    isPinsExpanded.value = false;
  }
}

function handleGlobalKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && isPinsExpanded.value) {
    isPinsExpanded.value = false;
  }
}

watch(currentRoomId, () => {
  showRooms.value = false;
});
onMounted(() => {
  document.addEventListener('pointerdown', handleGlobalPointerDown);
  document.addEventListener('keydown', handleGlobalKeyDown);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleGlobalPointerDown);
  document.removeEventListener('keydown', handleGlobalKeyDown);
});
</script>

<style>
html,
body,
#app {
  height: 100%;
  margin: 0;
  padding: 0;
  font-family:
    -apple-system, BlinkMacSystemFont, 'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic UI',
    sans-serif;
  -webkit-font-smoothing: antialiased;
}

.app-root {
  height: 100%;
  color: var(--cc-text);
  background-color: var(--cc-bg);
}

.loading-screen {
  min-height: 100dvh;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--cc-bg);
}

.loading-text {
  font-weight: 700;
  color: var(--cc-text-sub);
}

#chat-app {
  display: flex;
  flex-direction: column;
  height: 100dvh;
  overflow: hidden;
  background-color: var(--cc-bg);
}

.chat-body {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.main-chat-area {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
  background-color: var(--cc-bg);
}

.room-workspace {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.room-primary-col {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
}

.pins-bar-wrap {
  position: relative;
  border-bottom: 1px solid var(--cc-border);
  background: var(--cc-surface-soft);
  flex-shrink: 0;
}

.pins-bar-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.45rem;
  border: none;
  background: transparent;
  color: var(--cc-text);
  padding: 0.42rem 1.25rem;
  font-size: 0.78rem;
  text-align: left;
  cursor: pointer;
}

.pins-bar-toggle:hover {
  background: var(--cc-sidebar-hover-bg);
}

.pins-bar-icon {
  flex-shrink: 0;
}

.pins-bar-label {
  font-weight: 800;
  color: #b45309;
  flex-shrink: 0;
}

.pins-bar-preview {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--cc-text-sub);
}

.pins-bar-caret {
  font-size: 0.65rem;
  color: var(--cc-text-muted);
  flex-shrink: 0;
}

.pins-dropdown {
  position: absolute;
  top: 100%;
  left: 1rem;
  right: 1rem;
  max-width: 560px;
  max-height: 300px;
  overflow-y: auto;
  z-index: 40;
  background: var(--cc-surface);
  border: 1px solid var(--cc-border-strong);
  border-radius: 14px;
  padding: 0.65rem;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.16);
}

.pins-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.pin-item {
  padding: 0.55rem 0.7rem;
  border-radius: 10px;
  background: var(--cc-surface-soft);
  border: 1px solid var(--cc-border);
}

.pin-item-head {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.74rem;
  margin-bottom: 0.2rem;
}

.pin-sender {
  font-weight: 800;
}

.pin-time,
.pin-by {
  color: var(--cc-text-muted);
}

.pin-item-text {
  font-size: 0.82rem;
  color: var(--cc-text);
  white-space: pre-wrap;
  word-break: break-word;
  margin-bottom: 0.35rem;
}

.pin-item-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.35rem;
}

.pin-mini-btn {
  border: 1px solid var(--cc-border-strong);
  background: var(--cc-surface);
  color: var(--cc-text);
  font-size: 0.7rem;
  font-weight: 700;
  padding: 0.16rem 0.5rem;
  border-radius: 7px;
  cursor: pointer;
}

.typing-indicator-bar {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.25rem 1.25rem;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--cc-text-muted);
  background: var(--cc-bg);
  flex-shrink: 0;
}

.typing-dots {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.typing-dots span {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--cc-text-muted);
  animation: cc-typing-bounce 1.2s infinite ease-in-out;
}

.typing-dots span:nth-child(2) {
  animation-delay: 0.2s;
}

.typing-dots span:nth-child(3) {
  animation-delay: 0.4s;
}

@keyframes cc-typing-bounce {
  0%,
  80%,
  100% {
    opacity: 0.35;
    transform: translateY(0);
  }
  40% {
    opacity: 1;
    transform: translateY(-2px);
  }
}

.room-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.5rem 1.25rem;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--cc-notice-text);
  background-color: var(--cc-notice-bg);
  border-bottom: 1px solid var(--cc-border);
  flex-shrink: 0;
}

.announcement-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.55rem 1.5rem;
  font-size: 0.84rem;
  flex-shrink: 0;
  border-bottom: 1px solid var(--cc-border);
}

.announcement-banner.ann-maintenance {
  background: #fef3c7;
  color: #78350f;
}

.announcement-banner.ann-warning {
  background: #fee2e2;
  color: #7f1d1d;
}

.announcement-banner.ann-info {
  background: #dbeafe;
  color: #1e3a8a;
}

.announcement-banner-body {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.45rem 0.65rem;
  min-width: 0;
}

.announcement-tag {
  font-size: 0.7rem;
  font-weight: 800;
  padding: 0.12rem 0.5rem;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.1);
  flex-shrink: 0;
}

.announcement-title {
  font-weight: 800;
}

.announcement-text {
  opacity: 0.92;
}

.announcement-close {
  border: none;
  background: transparent;
  color: inherit;
  font-size: 1.15rem;
  line-height: 1;
  cursor: pointer;
  padding: 0 0.25rem;
  flex-shrink: 0;
}

.notice-close {
  border: none;
  background: transparent;
  color: var(--cc-notice-text);
  font-size: 1.1rem;
  line-height: 1;
  cursor: pointer;
  padding: 0 0.25rem;
}

.welcome-panel {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2rem;
}

.welcome-card {
  max-width: 460px;
  text-align: center;
  padding: 2.2rem 2rem;
  border-radius: 22px;
  background: var(--cc-surface);
  border: 1px solid var(--cc-border);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.05);
}

.welcome-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  border-radius: 18px;
  background: var(--cc-accent-bg);
  color: var(--cc-accent-text);
  margin-bottom: 1rem;
  box-shadow: 0 6px 16px var(--cc-accent-shadow);
}

.welcome-title {
  margin: 0 0 0.65rem;
  font-size: 1.25rem;
  font-weight: 800;
  color: var(--cc-text);
}

.welcome-desc {
  margin: 0;
  font-size: 0.9rem;
  line-height: 1.65;
  color: var(--cc-text-sub);
}

.welcome-code {
  display: inline-block;
  padding: 0.12rem 0.5rem;
  border-radius: 7px;
  background: var(--cc-surface-muted);
  border: 1px solid var(--cc-border-strong);
  font-weight: 800;
  letter-spacing: 0.04em;
  color: var(--cc-text);
  user-select: all;
}
.mobile-navigation {
  display: none;
}
@media (max-width: 850px) {
  .mobile-navigation {
    display: block;
    text-align: left;
    background: var(--cc-surface-soft);
    border: none;
    border-bottom: 1px solid var(--cc-border);
    color: var(--cc-text);
    padding: 0.45rem 0.75rem;
    font-size: 0.85rem;
  }
  .chat-body.show-rooms .sidebar {
    width: 100%;
  }
  .chat-body.show-rooms .main-chat-area,
  .chat-body:not(.show-rooms) .sidebar {
    display: none;
  }
  .room-workspace:has(.thread-panel) .room-primary-col {
    display: none;
  }
  .room-workspace .thread-panel {
    width: 100%;
    max-width: 100%;
  }
}
</style>
