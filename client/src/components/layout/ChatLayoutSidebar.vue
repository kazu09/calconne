<template>
  <aside class="sidebar">
    <!-- アカウントカード -->
    <section class="sidebar-section">
      <p class="sidebar-section-label">アカウント</p>
      <div class="profile-card">
        <div class="profile-row">
          <span class="profile-avatar" :style="myAvatarStyle">{{ getInitial(userName) }}</span>
          <div class="profile-meta">
            <span class="profile-name" :title="userName">{{ userName }}</span>
            <span class="profile-id">@{{ loginId }}</span>
          </div>
          <button type="button" class="mini-action-btn" @click="emit('open-settings')">設定</button>
        </div>
      </div>
    </section>

    <!-- サイドバー絞り込み検索 -->
    <div class="sidebar-search-wrap">
      <input
        v-model="searchQuery"
        type="search"
        class="form-control form-control-sm sidebar-search-input"
        placeholder="フレンド・ルーム・DMを検索..."
        aria-label="フレンド・ルーム・DMを検索"
      />
      <button
        v-if="searchQuery"
        type="button"
        class="search-clear-btn"
        aria-label="検索をクリア"
        @click="searchQuery = ''"
      >
        ×
      </button>
    </div>

    <div v-if="feedbackError" class="sidebar-error" role="alert">
      <span>{{ feedbackError }}</span>
      <button
        type="button"
        class="error-close"
        aria-label="エラーを閉じる"
        @click="emit('clear-error')"
      >
        ×
      </button>
    </div>

    <div v-if="feedbackSuccess" class="sidebar-success" role="status">
      <span>{{ feedbackSuccess }}</span>
      <button
        type="button"
        class="success-close"
        aria-label="メッセージを閉じる"
        @click="emit('clear-success')"
      >
        ×
      </button>
    </div>

    <div class="sidebar-scroll">
      <!-- フレンド（ID検索申請・承認） -->
      <section class="sidebar-section">
        <div class="section-header">
          <div class="section-title-with-badge">
            <p class="sidebar-section-label mb-0">フレンド</p>
            <span
              v-if="friendsState.incomingRequests.length > 0"
              class="pending-badge"
              title="届いたフレンド申請"
            >
              {{ friendsState.incomingRequests.length }}
            </span>
          </div>
          <button
            ref="friendToggleBtnRef"
            type="button"
            class="add-room-btn"
            :aria-expanded="isAddingFriend"
            @click="toggleAddFriend"
          >
            {{ isAddingFriend ? '閉じる' : '+ 追加' }}
          </button>
        </div>

        <form
          v-if="isAddingFriend"
          ref="friendFormRef"
          class="create-room-form"
          @submit.prevent="submitFriendRequest"
        >
          <input
            ref="friendInputRef"
            v-model="targetLoginId"
            type="text"
            maxlength="24"
            class="form-control form-control-sm sidebar-input"
            placeholder="招待コード (CC-XXXX-XXXX) または @ID"
            @keydown.esc="toggleAddFriend"
          />
          <p class="friend-form-hint">
            自分の招待コードは「設定 → プライバシー」で確認・再発行できます
          </p>
          <button
            type="submit"
            class="mini-primary-btn w-100 mt-1"
            :disabled="targetLoginId.trim() === ''"
          >
            フレンド申請を送る
          </button>
        </form>

        <!-- 届いたフレンド申請 -->
        <div v-if="friendsState.incomingRequests.length > 0" class="request-group">
          <p class="sub-label">届いた申請</p>
          <div
            v-for="req in friendsState.incomingRequests"
            :key="req.requestId"
            class="request-card"
          >
            <div class="request-user-row">
              <span class="mini-avatar" :style="getAvatarStyle(req.user.avatarColor)">
                {{ getInitial(req.user.displayName) }}
              </span>
              <div class="request-meta">
                <span class="request-name">{{ req.user.displayName }}</span>
                <span class="request-id">@{{ req.user.loginId }}</span>
              </div>
            </div>
            <div class="request-actions">
              <button
                type="button"
                class="mini-primary-btn flex-grow-1"
                @click="emit('accept-friend', req.requestId)"
              >
                承認
              </button>
              <button
                type="button"
                class="mini-ghost-btn"
                @click="emit('reject-friend', req.requestId)"
              >
                拒否
              </button>
              <button
                type="button"
                class="mini-ghost-danger-btn"
                title="このユーザーをブロック"
                @click="confirmBlockRequestId = req.requestId"
              >
                ブロック
              </button>
            </div>
            <div v-if="confirmBlockRequestId === req.requestId" class="delete-confirm">
              <span class="delete-confirm-text">
                {{ req.user.displayName }} さんをブロックして今後の申請を拒否しますか？
              </span>
              <div class="delete-confirm-actions">
                <button
                  type="button"
                  class="mini-danger-btn"
                  @click="confirmBlockUser(req.user.id)"
                >
                  ブロックする
                </button>
                <button type="button" class="mini-ghost-btn" @click="confirmBlockRequestId = null">
                  中止
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- 送信中の申請 -->
        <div v-if="friendsState.outgoingRequests.length > 0" class="request-group">
          <p class="sub-label">承認待ち</p>
          <div
            v-for="req in friendsState.outgoingRequests"
            :key="req.requestId"
            class="outgoing-row"
          >
            <span class="outgoing-text">@{{ req.user.loginId }}</span>
            <button
              type="button"
              class="mini-ghost-btn"
              @click="emit('reject-friend', req.requestId)"
            >
              取消
            </button>
          </div>
        </div>

        <!-- フレンド一覧 -->
        <p
          v-if="
            filteredFriends.length === 0 &&
            friendsState.incomingRequests.length === 0 &&
            friendsState.outgoingRequests.length === 0 &&
            !isAddingFriend
          "
          class="dm-empty"
        >
          {{
            normalizedQuery
              ? '一致するフレンドが見つかりません'
              : '「+ 追加」から相手の招待コード（または @ID）を入力してフレンド申請できます'
          }}
        </p>

        <ul v-else-if="filteredFriends.length > 0" class="list-unstyled mb-0">
          <li v-for="friend in filteredFriends" :key="friend.id" class="friend-item-wrapper">
            <div class="friend-row">
              <span class="dm-avatar-wrap">
                <span class="dm-avatar" :style="getAvatarStyle(friend.avatarColor)">
                  {{ getInitial(friend.displayName) }}
                </span>
                <span class="dm-status-dot" :class="{ online: friend.online }" />
              </span>
              <div class="friend-meta">
                <span class="friend-name" :title="friend.displayName">{{
                  friend.displayName
                }}</span>
                <span class="friend-id">@{{ friend.loginId }}</span>
              </div>
              <button
                type="button"
                class="mini-action-btn"
                title="個人チャットを開く"
                @click="emit('open-dm', friend.id)"
              >
                DM
              </button>
              <button
                type="button"
                class="delete-room-btn"
                title="フレンド解除・ブロック"
                aria-label="フレンド解除・ブロック"
                @click="confirmRemoveFriendId = friend.id"
              >
                ×
              </button>
            </div>

            <div v-if="confirmRemoveFriendId === friend.id" class="delete-confirm">
              <span class="delete-confirm-text"> {{ friend.displayName }} さんの操作を選択 </span>
              <div class="delete-confirm-actions">
                <button
                  type="button"
                  class="mini-ghost-btn"
                  @click="confirmRemoveFriend(friend.id)"
                >
                  フレンド解除
                </button>
                <button type="button" class="mini-danger-btn" @click="confirmBlockUser(friend.id)">
                  ブロック
                </button>
                <button type="button" class="mini-ghost-btn" @click="confirmRemoveFriendId = null">
                  中止
                </button>
              </div>
            </div>
          </li>
        </ul>
      </section>

      <section v-for="group in roomSections" :key="group.label" class="sidebar-section mt-3">
        <template v-if="group.personal">
          <div class="section-header">
            <p class="sidebar-section-label mb-0">{{ group.label }}</p>
            <button
              type="button"
              class="add-room-btn"
              :aria-expanded="creatingSpace"
              @click="creatingSpace = !creatingSpace"
            >
              {{ creatingSpace ? '閉じる' : '+ 作成' }}
            </button>
          </div>
          <form v-if="creatingSpace" class="create-room-form" @submit.prevent="createSpace">
            <input
              v-model.trim="spaceName"
              class="form-control form-control-sm sidebar-input"
              placeholder="スペース名"
              maxlength="24"
              required
            />
            <button class="btn btn-sm btn-primary" :disabled="!spaceName">
              個人スペースを作成
            </button>
          </form>
        </template>
        <template v-else>
          <div class="section-header">
            <p class="sidebar-section-label mb-0">チャットルーム</p>
            <button
              ref="roomToggleBtnRef"
              type="button"
              class="add-room-btn"
              :aria-expanded="isCreatingRoom"
              @click="toggleCreateRoom"
            >
              {{ isCreatingRoom ? '閉じる' : '+ 作成' }}
            </button>
          </div>

          <form
            v-if="isCreatingRoom"
            ref="roomFormRef"
            class="create-room-form"
            @submit.prevent="submitCreateRoom"
          >
            <input
              ref="roomInputRef"
              v-model="newRoomName"
              type="text"
              maxlength="24"
              class="form-control form-control-sm sidebar-input"
              placeholder="新しい招待制ルーム名..."
              @keydown.esc="toggleCreateRoom"
            />

            <label v-if="isAdmin" class="invite-checkbox-item">
              <input
                v-model="anonymous"
                type="checkbox"
                class="form-check-input"
              />匿名チャンネルとして作成</label
            >
            <div class="invite-picker">
              <p class="invite-picker-label">招待するフレンド（任意）</p>
              <p v-if="friendsState.friends.length === 0" class="picker-empty">
                先にフレンドを追加すると招待できます
              </p>
              <div v-else class="invite-checkbox-list">
                <label v-for="f in friendsState.friends" :key="f.id" class="invite-checkbox-item">
                  <input
                    v-model="selectedMemberIds"
                    type="checkbox"
                    :value="f.id"
                    class="form-check-input mt-0"
                  />
                  <span class="invite-user-name">{{ f.displayName }}</span>
                  <span class="invite-user-id">@{{ f.loginId }}</span>
                </label>
              </div>
            </div>

            <button
              type="submit"
              class="mini-primary-btn w-100 mt-2"
              :disabled="newRoomName.trim() === ''"
            >
              招待制ルームを作成
            </button>
          </form>
        </template>
        <p
          v-if="group.rooms.length === 0 && !(group.personal ? creatingSpace : isCreatingRoom)"
          class="dm-empty"
        >
          {{
            normalizedQuery
              ? '一致するルームが見つかりません'
              : group.personal
                ? '自分だけが使えるスペースです'
                : '参加中のルームがありません。「+ 作成」から新しく作れます'
          }}
        </p>

        <nav v-else-if="group.rooms.length > 0" :aria-label="group.label">
          <ul class="sidebar-nav list-unstyled mb-0">
            <li v-for="room in group.rooms" :key="room.id" class="sidebar-item-wrapper">
              <div
                class="sidebar-item"
                :class="{ active: room.id === currentRoomId }"
                role="button"
                tabindex="0"
                @click="emit('select-room', room.id)"
                @keydown.enter="emit('select-room', room.id)"
              >
                <span
                  class="room-lock"
                  :title="group.personal ? '自分のみ' : '非公開ルーム（招待制）'"
                  aria-hidden="true"
                >
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none">
                    <rect
                      x="5"
                      y="11"
                      width="14"
                      height="9"
                      rx="2"
                      stroke="currentColor"
                      stroke-width="2"
                    />
                    <path
                      d="M8 11V7.5C8 5.29086 9.79086 3.5 12 3.5C14.2091 3.5 16 5.29086 16 7.5V11"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                    />
                  </svg>
                </span>
                <span class="room-name" :title="room.name"
                  >{{ room.mode === 'anonymous' ? '匿名 · ' : '' }}{{ room.name }}</span
                >
                <span
                  v-if="room.unreadCount > 0"
                  class="unread-count-badge"
                  :title="`${room.unreadCount}件の未読メッセージ`"
                >
                  {{ formatUnreadCount(room.unreadCount) }}
                </span>
                <span
                  v-if="room.mode === 'standard'"
                  class="member-count"
                  :title="`${room.memberCount}人が参加中`"
                >
                  {{ room.memberCount }}
                </span>
                <button
                  v-if="room.createdBy === currentUserId"
                  type="button"
                  class="delete-room-btn"
                  title="ルームを削除（作成者のみ）"
                  aria-label="ルームを削除"
                  @click.stop="confirmDeleteRoomId = room.id"
                >
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true">
                    <path
                      d="M4 7H20M9 7V5C9 4.44772 9.44772 4 10 4H14C14.5523 4 15 4.44772 15 5V7M6 7L7 19C7 19.5523 7.44772 20 8 20H16C16.5523 20 17 19.5523 17 19L18 7"
                      stroke="currentColor"
                      stroke-width="1.8"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </button>
              </div>

              <div v-if="confirmDeleteRoomId === room.id" class="delete-confirm">
                <span class="delete-confirm-text">「{{ room.name }}」を削除？</span>
                <div class="delete-confirm-actions">
                  <button type="button" class="mini-danger-btn" @click="confirmDelete(room.id)">
                    削除
                  </button>
                  <button type="button" class="mini-ghost-btn" @click="confirmDeleteRoomId = null">
                    中止
                  </button>
                </div>
              </div>
            </li>
          </ul>
        </nav>
      </section>

      <!-- 個人チャット（DM）履歴 -->
      <section class="sidebar-section mt-3">
        <div class="section-header">
          <p class="sidebar-section-label mb-0">個人チャット（DM）</p>
        </div>

        <p v-if="filteredDms.length === 0" class="dm-empty">
          {{
            normalizedQuery
              ? '一致する個人チャットが見つかりません'
              : 'フレンド横の「DM」ボタンから1対1チャットを始められます'
          }}
        </p>

        <nav v-else aria-label="個人チャット一覧">
          <ul class="sidebar-nav list-unstyled mb-0">
            <li v-for="dm in filteredDms" :key="dm.roomId" class="sidebar-item-wrapper">
              <div
                class="sidebar-item dm-item"
                :class="{ active: dm.roomId === currentRoomId }"
                role="button"
                tabindex="0"
                @click="emit('select-room', dm.roomId)"
                @keydown.enter="emit('select-room', dm.roomId)"
              >
                <span class="dm-avatar-wrap">
                  <span class="dm-avatar" :style="getAvatarStyle(dm.peerUser.avatarColor)">
                    {{ getInitial(dm.peerUser.displayName) }}
                  </span>
                  <span class="dm-status-dot" :class="{ online: dm.peerUser.online }" />
                </span>
                <div class="dm-meta">
                  <div class="dm-top-row">
                    <span class="room-name" :title="dm.peerUser.displayName">
                      {{ dm.peerUser.displayName }}
                    </span>
                    <span v-if="dm.lastMessageTime" class="dm-time">
                      {{ dm.lastMessageTime }}
                    </span>
                  </div>
                  <div v-if="dm.lastMessageText" class="dm-preview">
                    {{ dm.lastMessageText }}
                  </div>
                </div>
                <span
                  v-if="dm.unreadCount > 0"
                  class="unread-count-badge"
                  :title="`${dm.unreadCount}件の未読メッセージ`"
                >
                  {{ formatUnreadCount(dm.unreadCount) }}
                </span>
              </div>
            </li>
          </ul>
        </nav>
      </section>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import type {
  AvatarColor,
  CreateRoomPayload,
  DmSummary,
  FriendsStatePayload,
  RoomSummary,
} from '@/types/chat';
import { getAvatarStyle } from '@/utils/avatarColors';

const props = defineProps<{
  isAdmin: boolean;
  rooms: RoomSummary[];
  dms: DmSummary[];
  friendsState: FriendsStatePayload;
  currentUserId: string;
  currentRoomId: string | null;
  userName: string;
  loginId: string;
  avatarColor: AvatarColor;
  feedbackError: string;
  feedbackSuccess: string;
}>();

const emit = defineEmits<{
  'select-room': [roomId: string];
  'create-room': [payload: CreateRoomPayload];
  'delete-room': [roomId: string];
  'open-dm': [targetUserId: string];
  'request-friend': [targetLoginId: string];
  'accept-friend': [requestId: string];
  'reject-friend': [requestId: string];
  'remove-friend': [friendUserId: string];
  'block-user': [targetUserId: string];
  'open-settings': [];
  'clear-error': [];
  'clear-success': [];
}>();

const searchQuery = ref('');
const normalizedQuery = computed(() => searchQuery.value.trim().toLowerCase());

const filteredFriends = computed(() => {
  const q = normalizedQuery.value;
  if (!q) {
    return props.friendsState.friends;
  }
  return props.friendsState.friends.filter(
    (f) => f.displayName.toLowerCase().includes(q) || f.loginId.toLowerCase().includes(q)
  );
});

const creatingSpace = ref(false);
const spaceName = ref('');
function createSpace() {
  if (!spaceName.value) return;
  emit('create-room', { name: spaceName.value, mode: 'personal', memberIds: [] });
  spaceName.value = '';
  creatingSpace.value = false;
}
const roomSections = computed(() => {
  const matches = props.rooms.filter((room) =>
    room.name.toLowerCase().includes(normalizedQuery.value)
  );
  return [
    {
      personal: false,
      label: 'チャットルーム',
      rooms: matches.filter((room) => room.mode !== 'personal'),
    },
    {
      personal: true,
      label: '個人スペース',
      rooms: matches.filter((room) => room.mode === 'personal'),
    },
  ];
});

const filteredDms = computed(() => {
  const q = normalizedQuery.value;
  if (!q) {
    return props.dms;
  }
  return props.dms.filter(
    (dm) =>
      dm.peerUser.displayName.toLowerCase().includes(q) ||
      dm.peerUser.loginId.toLowerCase().includes(q) ||
      (dm.lastMessageText ?? '').toLowerCase().includes(q)
  );
});

const friendToggleBtnRef = ref<HTMLElement | null>(null);
const friendFormRef = ref<HTMLElement | null>(null);
const roomToggleBtnRef = ref<HTMLElement[]>([]);
const roomFormRef = ref<HTMLElement[]>([]);

const isAddingFriend = ref(false);
const targetLoginId = ref('');
const friendInputRef = ref<HTMLInputElement | null>(null);
const confirmRemoveFriendId = ref<string | null>(null);
const confirmBlockRequestId = ref<string | null>(null);

const anonymous = ref(false);
const isCreatingRoom = ref(false);
const newRoomName = ref('');
const selectedMemberIds = ref<string[]>([]);
const roomInputRef = ref<HTMLInputElement[]>([]);
const confirmDeleteRoomId = ref<string | null>(null);

const myAvatarStyle = computed(() => getAvatarStyle(props.avatarColor));

function getInitial(name: string): string {
  return name.trim().slice(0, 1) || '?';
}

function formatUnreadCount(count: number): string {
  return count > 99 ? '99+' : String(count);
}

async function toggleAddFriend(): Promise<void> {
  isAddingFriend.value = !isAddingFriend.value;
  targetLoginId.value = '';
  emit('clear-error');
  emit('clear-success');
  if (isAddingFriend.value) {
    await nextTick();
    friendInputRef.value?.focus();
  }
}

function submitFriendRequest(): void {
  const trimmed = targetLoginId.value.trim();
  if (!trimmed) {
    return;
  }
  emit('request-friend', trimmed);
  targetLoginId.value = '';
  isAddingFriend.value = false;
}

function confirmRemoveFriend(friendUserId: string): void {
  emit('remove-friend', friendUserId);
  confirmRemoveFriendId.value = null;
}

function confirmBlockUser(targetUserId: string): void {
  emit('block-user', targetUserId);
  confirmRemoveFriendId.value = null;
  confirmBlockRequestId.value = null;
}

async function toggleCreateRoom(): Promise<void> {
  anonymous.value = false;
  isCreatingRoom.value = !isCreatingRoom.value;
  newRoomName.value = '';
  selectedMemberIds.value = [];
  emit('clear-error');
  if (isCreatingRoom.value) {
    await nextTick();
    roomInputRef.value[0]?.focus();
  }
}

function submitCreateRoom(): void {
  const trimmed = newRoomName.value.trim();
  if (!trimmed) {
    return;
  }
  emit('create-room', {
    name: trimmed,
    mode: props.isAdmin && anonymous.value ? 'anonymous' : 'standard',
    memberIds: [...selectedMemberIds.value],
  });
  newRoomName.value = '';
  selectedMemberIds.value = [];
  isCreatingRoom.value = false;
}

function confirmDelete(roomId: string): void {
  emit('delete-room', roomId);
  confirmDeleteRoomId.value = null;
}

function handleDocumentPointerDown(event: PointerEvent): void {
  const target = event.target as Node | null;
  if (!target) {
    return;
  }
  if (
    isAddingFriend.value &&
    !friendFormRef.value?.contains(target) &&
    !friendToggleBtnRef.value?.contains(target)
  ) {
    isAddingFriend.value = false;
    targetLoginId.value = '';
  }
  if (
    isCreatingRoom.value &&
    !roomFormRef.value[0]?.contains(target) &&
    !roomToggleBtnRef.value[0]?.contains(target)
  ) {
    isCreatingRoom.value = false;
    newRoomName.value = '';
    selectedMemberIds.value = [];
  }
  if (
    (confirmDeleteRoomId.value || confirmRemoveFriendId.value || confirmBlockRequestId.value) &&
    !(
      target instanceof Element &&
      target.closest('.delete-confirm, .delete-room-btn, .mini-ghost-danger-btn')
    )
  ) {
    confirmDeleteRoomId.value = null;
    confirmRemoveFriendId.value = null;
    confirmBlockRequestId.value = null;
  }
}

function handleDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') {
    return;
  }
  isAddingFriend.value = false;
  isCreatingRoom.value = false;
  confirmDeleteRoomId.value = null;
  confirmRemoveFriendId.value = null;
  confirmBlockRequestId.value = null;
}

onMounted(() => {
  document.addEventListener('pointerdown', handleDocumentPointerDown);
  document.addEventListener('keydown', handleDocumentKeyDown);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleDocumentPointerDown);
  document.removeEventListener('keydown', handleDocumentKeyDown);
});
</script>

<style scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  width: 288px;
  flex-shrink: 0;
  background: var(--cc-sidebar-bg);
  border-right: 1px solid var(--cc-border);
  padding: 1rem 0.85rem;
  overflow: hidden;
  gap: 0.85rem;
}

.sidebar-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-right: 0.15rem;
}

.sidebar-section {
  display: flex;
  flex-direction: column;
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.45rem;
}

.section-title-with-badge {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.pending-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 0.35rem;
  border-radius: 999px;
  background: #ea580c;
  color: #ffffff;
  font-size: 0.7rem;
  font-weight: 800;
}

.sidebar-section-label {
  margin: 0 0 0.4rem 0.25rem;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--cc-text-muted);
}

.sub-label {
  margin: 0.2rem 0.25rem 0.3rem;
  font-size: 0.7rem;
  font-weight: 700;
  color: var(--cc-sidebar-active-text);
}

.profile-card {
  background: var(--cc-surface);
  border: 1px solid var(--cc-border);
  border-radius: 12px;
  padding: 0.55rem 0.7rem;
}

.profile-row {
  display: flex;
  align-items: center;
  gap: 0.55rem;
}

.profile-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  font-size: 0.82rem;
  font-weight: 800;
  flex-shrink: 0;
}

.profile-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.profile-name {
  font-size: 0.88rem;
  font-weight: 700;
  color: var(--cc-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.profile-id {
  font-size: 0.72rem;
  color: var(--cc-text-muted);
}

.sidebar-search-wrap {
  position: relative;
}

.sidebar-search-input {
  border-radius: 10px;
  padding-right: 1.75rem;
  border: 1px solid var(--cc-border-strong);
  background-color: var(--cc-surface);
  color: var(--cc-text);
  font-size: 0.82rem;
}

.sidebar-search-input::placeholder {
  color: var(--cc-text-muted);
}

.sidebar-search-input:focus {
  background-color: var(--cc-surface);
  border-color: var(--cc-focus-border);
  box-shadow: 0 0 0 2px var(--cc-focus-ring);
  color: var(--cc-text);
}

.search-clear-btn {
  position: absolute;
  right: 0.45rem;
  top: 50%;
  transform: translateY(-50%);
  border: none;
  background: transparent;
  color: var(--cc-text-muted);
  font-size: 0.95rem;
  line-height: 1;
  cursor: pointer;
  padding: 0 0.2rem;
}

.sidebar-input {
  border-radius: 9px;
  border: 1px solid var(--cc-border-strong);
  background-color: var(--cc-surface-soft);
  color: var(--cc-text);
  font-size: 0.84rem;
}

.sidebar-input:focus {
  background-color: var(--cc-surface);
  border-color: var(--cc-focus-border);
  box-shadow: 0 0 0 2px var(--cc-focus-ring);
  color: var(--cc-text);
}

.add-room-btn,
.mini-action-btn {
  border: 1px solid var(--cc-border-strong);
  background: var(--cc-surface);
  color: var(--cc-sidebar-active-text);
  font-size: 0.72rem;
  font-weight: 700;
  padding: 0.18rem 0.5rem;
  border-radius: 8px;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.15s ease;
}

.add-room-btn:hover,
.mini-action-btn:hover {
  background: var(--cc-sidebar-hover-bg);
}

.mini-primary-btn {
  border: none;
  background: var(--cc-accent-bg);
  color: var(--cc-accent-text);
  font-size: 0.76rem;
  font-weight: 700;
  padding: 0.32rem 0.6rem;
  border-radius: 8px;
  cursor: pointer;
}

.mini-primary-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.mini-ghost-btn {
  border: 1px solid var(--cc-border-strong);
  background: transparent;
  color: var(--cc-text-sub);
  font-size: 0.74rem;
  font-weight: 600;
  padding: 0.25rem 0.5rem;
  border-radius: 8px;
  cursor: pointer;
}

.mini-danger-btn {
  border: none;
  background: #dc2626;
  color: #ffffff;
  font-size: 0.74rem;
  font-weight: 700;
  padding: 0.25rem 0.55rem;
  border-radius: 8px;
  cursor: pointer;
}

.mini-ghost-danger-btn {
  border: 1px solid rgba(220, 38, 38, 0.38);
  background: transparent;
  color: #dc2626;
  font-size: 0.72rem;
  font-weight: 700;
  padding: 0.24rem 0.45rem;
  border-radius: 8px;
  cursor: pointer;
}

.friend-form-hint {
  margin: 0.35rem 0 0.25rem;
  font-size: 0.69rem;
  line-height: 1.4;
  color: var(--cc-text-muted);
}

.create-room-form {
  background: var(--cc-surface);
  border: 1px solid var(--cc-border);
  border-radius: 12px;
  padding: 0.6rem;
  margin-bottom: 0.6rem;
}

.request-group {
  margin-bottom: 0.55rem;
}

.request-card {
  background: var(--cc-surface);
  border: 1px solid var(--cc-border-strong);
  border-radius: 11px;
  padding: 0.5rem 0.6rem;
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  margin-bottom: 0.35rem;
}

.request-user-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.mini-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  font-size: 0.74rem;
  font-weight: 800;
  flex-shrink: 0;
}

.request-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.request-name {
  font-size: 0.84rem;
  font-weight: 700;
  color: var(--cc-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.request-id {
  font-size: 0.7rem;
  color: var(--cc-text-muted);
}

.request-actions {
  display: flex;
  gap: 0.35rem;
}

.outgoing-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
  padding: 0.35rem 0.5rem;
  border-radius: 9px;
  background: var(--cc-surface-soft);
  border: 1px dashed var(--cc-border-strong);
  margin-bottom: 0.3rem;
}

.outgoing-text {
  font-size: 0.76rem;
  color: var(--cc-text-sub);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.friend-item-wrapper + .friend-item-wrapper {
  margin-top: 0.3rem;
}

.friend-row {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.4rem 0.5rem;
  border-radius: 11px;
  background: var(--cc-surface);
  border: 1px solid var(--cc-border);
}

.friend-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.friend-name {
  font-size: 0.84rem;
  font-weight: 700;
  color: var(--cc-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.friend-id {
  font-size: 0.7rem;
  color: var(--cc-text-muted);
}

.invite-picker {
  margin-top: 0.55rem;
}

.invite-picker-label {
  margin: 0 0 0.3rem;
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--cc-text-muted);
}

.invite-checkbox-list {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  max-height: 110px;
  overflow-y: auto;
}

.invite-checkbox-item {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.8rem;
  color: var(--cc-text);
  padding: 0.2rem 0.3rem;
  border-radius: 6px;
  cursor: pointer;
}

.invite-checkbox-item:hover {
  background: var(--cc-sidebar-hover-bg);
}

.invite-user-name {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.invite-user-id {
  font-size: 0.72rem;
  color: var(--cc-text-muted);
  margin-left: auto;
}

.picker-empty,
.dm-empty {
  margin: 0.15rem 0.25rem;
  font-size: 0.78rem;
  color: var(--cc-text-muted);
  line-height: 1.45;
}

.sidebar-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
  padding: 0.45rem 0.6rem;
  border-radius: 10px;
  font-size: 0.78rem;
  font-weight: 600;
  color: #991b1b;
  background: #fee2e2;
  border: 1px solid #fecaca;
}

.sidebar-success {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
  padding: 0.45rem 0.6rem;
  border-radius: 10px;
  font-size: 0.78rem;
  font-weight: 600;
  color: #166534;
  background: #dcfce7;
  border: 1px solid #bbf7d0;
}

.error-close,
.success-close {
  border: none;
  background: transparent;
  color: inherit;
  font-weight: 700;
  cursor: pointer;
  padding: 0;
  line-height: 1;
}

.sidebar-item-wrapper + .sidebar-item-wrapper {
  margin-top: 0.3rem;
}

.sidebar-item {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.52rem 0.68rem;
  border-radius: 12px;
  cursor: pointer;
  color: var(--cc-text-sub);
  font-size: 0.9rem;
  font-weight: 500;
  transition:
    background 0.16s ease,
    color 0.16s ease;
}

.sidebar-item:hover {
  background: var(--cc-sidebar-hover-bg);
  color: var(--cc-text);
}

.sidebar-item.active {
  background: var(--cc-sidebar-active-bg);
  color: var(--cc-sidebar-active-text);
  font-weight: 700;
}

.room-lock {
  display: inline-flex;
  align-items: center;
  opacity: 0.72;
  flex-shrink: 0;
}

.room-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.member-count {
  font-size: 0.72rem;
  font-weight: 700;
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  background: var(--cc-surface);
  color: var(--cc-text-sub);
  flex-shrink: 0;
}

.delete-room-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  color: var(--cc-text-muted);
  padding: 0.2rem;
  border-radius: 6px;
  cursor: pointer;
  opacity: 0.65;
  flex-shrink: 0;
  transition:
    opacity 0.15s ease,
    color 0.15s ease,
    background 0.15s ease;
}

.sidebar-item:hover .delete-room-btn,
.friend-row:hover .delete-room-btn,
.delete-room-btn:focus {
  opacity: 1;
}

.delete-room-btn:hover {
  color: #dc2626;
  background: rgba(220, 38, 38, 0.12);
}

.delete-confirm {
  margin-top: 0.3rem;
  padding: 0.5rem 0.65rem;
  border-radius: 10px;
  background: rgba(220, 38, 38, 0.1);
  border: 1px solid rgba(220, 38, 38, 0.28);
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.delete-confirm-text {
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--cc-text);
}

.delete-confirm-actions {
  display: flex;
  gap: 0.4rem;
}

.dm-item {
  align-items: center;
  gap: 0.55rem;
}

.dm-avatar-wrap {
  position: relative;
  flex-shrink: 0;
}

.dm-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  font-size: 0.78rem;
  font-weight: 700;
}

.dm-status-dot {
  position: absolute;
  right: -1px;
  bottom: -1px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #9ca3af;
  border: 2px solid var(--cc-surface);
}

.dm-status-dot.online {
  background: #16a34a;
}

.dm-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.dm-top-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.35rem;
}

.dm-time {
  font-size: 0.68rem;
  color: var(--cc-text-muted);
  flex-shrink: 0;
}

.dm-preview {
  font-size: 0.74rem;
  color: var(--cc-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.unread-count-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 0.4rem;
  border-radius: 999px;
  background: #ea580c;
  color: #ffffff;
  font-size: 0.7rem;
  font-weight: 800;
  flex-shrink: 0;
}
</style>
