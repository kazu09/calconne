<template>
  <div ref="headerContainerRef" class="room-header-container">
    <div class="room-header-bar">
      <div class="room-title-group">
        <template v-if="dmPeer">
          <span class="dm-tag">DM</span>
          <h2 class="room-title">{{ dmPeer.displayName }}</h2>
          <span class="dm-login-id">@{{ dmPeer.loginId }}</span>
        </template>
        <template v-else>
          <span
            v-if="activeRoom?.mode === 'anonymous'"
            class="private-tag"
            title="通報された投稿は監査担当者が理由を記録して照会できます"
            >匿名</span
          >
          <span v-else-if="activeRoom?.mode === 'personal'" class="private-tag">個人</span>
          <span v-else-if="activeRoom?.isPrivate" class="private-tag">非公開</span>
          <span v-else class="room-hash" aria-hidden="true">#</span>
          <h2 class="room-title">{{ roomName }}</h2>
        </template>
      </div>

      <div class="room-members-group">
        <button
          type="button"
          class="room-action-btn"
          :class="{ active: isSearchOpen }"
          title="このルーム内のメッセージを検索"
          @click="toggleSearch"
        >
          検索
        </button>

        <template v-if="dmPeer">
          <span class="online-count-badge" :class="{ offline: !dmPeer.online }">
            <span class="online-dot" :class="{ offline: !dmPeer.online }" />
            {{ dmPeer.online ? 'オンライン' : 'オフライン（履歴に保存されます）' }}
          </span>
        </template>

        <template v-else>
          <!-- カスタムメンショングループ管理 -->
          <div v-if="activeRoom?.mode === 'standard'" ref="groupMenuRef" class="invite-wrap">
            <button
              type="button"
              class="room-action-btn"
              :class="{ active: isGroupMenuOpen }"
              title="特定グループメンション（@グループ名）を管理"
              @click="toggleGroupMenu"
            >
              @グループ{{ mentionGroups.length > 0 ? ` (${mentionGroups.length})` : '' }}
            </button>
            <div v-if="isGroupMenuOpen" class="group-popover">
              <div class="group-popover-header">
                <span class="group-popover-title">メンショングループ</span>
                <span class="group-popover-hint">@all は全員に標準対応</span>
              </div>

              <ul v-if="mentionGroups.length > 0" class="list-unstyled mb-2 group-list">
                <li
                  v-for="g in mentionGroups"
                  :key="g.id"
                  class="group-row"
                  :class="{ editing: editingGroupId === g.id }"
                >
                  <div class="group-row-meta">
                    <span class="group-handle">@{{ g.handle }}</span>
                    <span class="group-count">{{ g.memberIds.length }}人</span>
                  </div>
                  <div class="group-row-actions">
                    <button
                      type="button"
                      class="group-edit-btn"
                      title="グループを編集"
                      @click="startEditMentionGroup(g)"
                    >
                      編集
                    </button>
                    <button
                      type="button"
                      class="group-delete-btn"
                      title="グループを削除"
                      @click="handleDeleteMentionGroup(g.id)"
                    >
                      削除
                    </button>
                  </div>
                </li>
              </ul>
              <p v-else class="invite-empty mb-2">
                まだカスタムグループがありません（例: @dev, @design）
              </p>

              <form class="group-create-form" @submit.prevent="handleSaveMentionGroup">
                <input
                  v-model="draftGroupHandle"
                  type="text"
                  maxlength="20"
                  class="form-control form-control-sm group-input"
                  placeholder="グループ名（英数字例: dev）"
                />
                <div class="group-member-list">
                  <label v-for="p in participants" :key="p.id" class="group-member-check">
                    <input
                      v-model="draftGroupMemberIds"
                      type="checkbox"
                      :value="p.id"
                      class="form-check-input mt-0"
                    />
                    <span class="invite-name">{{ p.displayName }}</span>
                    <span class="invite-id">@{{ p.loginId }}</span>
                  </label>
                </div>
                <div v-if="groupError" class="group-error">{{ groupError }}</div>
                <div v-else-if="groupSuccess" class="group-success">{{ groupSuccess }}</div>
                <div class="group-form-actions mt-1">
                  <button
                    type="submit"
                    class="search-submit-btn flex-grow-1"
                    :disabled="
                      savingGroup || !draftGroupHandle.trim() || draftGroupMemberIds.length === 0
                    "
                  >
                    {{
                      savingGroup
                        ? '保存中...'
                        : editingGroupId
                          ? 'グループを更新'
                          : 'グループを作成'
                    }}
                  </button>
                  <button
                    v-if="editingGroupId"
                    type="button"
                    class="search-close-btn"
                    @click="cancelEditMentionGroup"
                  >
                    中止
                  </button>
                </div>
              </form>
            </div>
          </div>

          <!-- 非公開ルームのオーナー向け ルーム編集（名前変更・メンバー管理・招待） -->
          <div v-if="isPrivateOwner" ref="inviteMenuRef" class="invite-wrap">
            <button
              type="button"
              class="room-action-btn"
              :class="{ active: isInviteMenuOpen }"
              :title="
                activeRoom?.mode === 'personal'
                  ? 'スペース名を変更'
                  : 'ルーム名の変更やメンバーの追加・除外'
              "
              @click="toggleInviteMenu"
            >
              ルーム編集
            </button>
            <div v-if="isInviteMenuOpen" class="group-popover room-edit-popover">
              <div class="group-popover-header">
                <span class="group-popover-title">ルーム編集</span>
              </div>

              <!-- ルーム名変更 -->
              <form class="room-rename-form" @submit.prevent="handleRenameRoom">
                <input
                  v-model="draftRoomName"
                  type="text"
                  maxlength="24"
                  class="form-control form-control-sm group-input"
                  placeholder="ルーム名（1〜24文字）"
                />
                <button
                  type="submit"
                  class="search-submit-btn"
                  :disabled="
                    renamingRoom || !draftRoomName.trim() || draftRoomName.trim() === roomName
                  "
                >
                  {{ renamingRoom ? '保存中' : '変更' }}
                </button>
              </form>

              <div v-if="roomEditError" class="group-error mt-1">{{ roomEditError }}</div>
              <div v-else-if="roomEditSuccess" class="group-success mt-1">
                {{ roomEditSuccess }}
              </div>

              <template v-if="activeRoom?.mode !== 'personal'">
                <!-- 現在のメンバー -->
                <p class="room-sub-label mt-2">参加メンバー（{{ participants.length }}人）</p>
                <ul class="list-unstyled mb-2 group-list">
                  <li v-for="p in participants" :key="p.id" class="group-row">
                    <div class="group-row-meta">
                      <span class="invite-name">{{ p.displayName }}</span>
                      <span class="invite-id">@{{ p.loginId }}</span>
                    </div>
                    <span v-if="p.id === currentUserId" class="owner-badge">作成者</span>
                    <button
                      v-else
                      type="button"
                      class="group-delete-btn"
                      title="ルームから外す"
                      @click="handleRemoveMember(p.id)"
                    >
                      外す
                    </button>
                  </li>
                </ul>

                <!-- フレンドを追加招待 -->
                <p class="room-sub-label">フレンドを招待</p>
                <p v-if="invitableUsers.length === 0" class="invite-empty">
                  招待できる未参加のフレンドはいません
                </p>
                <ul v-else class="list-unstyled mb-0 invite-add-list">
                  <li v-for="u in invitableUsers" :key="u.id">
                    <button type="button" class="invite-option-btn" @click="inviteUser(u.id)">
                      <span class="invite-name">{{ u.displayName }}</span>
                      <span class="invite-id">+ 招待</span>
                    </button>
                  </li>
                </ul></template
              >
            </div>
          </div>

          <!-- 非公開ルームの一般メンバー向け退出ボタン -->
          <button
            v-else-if="canLeavePrivateRoom"
            type="button"
            class="room-action-btn room-leave-btn"
            @click="emit('leave-room')"
          >
            退出
          </button>

          <span v-if="activeRoom?.mode === 'standard'" class="online-count-badge">
            <span class="online-dot" />
            {{ members.length }}人が参加中
          </span>
          <div v-if="members.length > 0" class="member-chips" :title="memberNamesTitle">
            <span v-for="member in visibleMembers" :key="member.socketId" class="member-chip">
              {{ member.userName }}
            </span>
            <span v-if="overflowCount > 0" class="member-chip member-chip-more">
              +{{ overflowCount }}
            </span>
          </div>
        </template>
      </div>
    </div>

    <!-- ルーム内メッセージ検索バー＆結果パネル -->
    <div v-if="isSearchOpen" class="room-search-panel">
      <form class="room-search-form" @submit.prevent="submitSearch">
        <input
          ref="searchInputRef"
          v-model="searchQuery"
          type="search"
          class="form-control form-control-sm room-search-input"
          placeholder="このチャット内のメッセージや送信者名を検索..."
          @keydown.esc="toggleSearch"
        />
        <button
          type="submit"
          class="search-submit-btn"
          :disabled="searching || !searchQuery.trim()"
        >
          {{ searching ? '検索中...' : '検索' }}
        </button>
        <button type="button" class="search-close-btn" @click="toggleSearch">閉じる</button>
      </form>

      <div v-if="searchError" class="search-feedback error">{{ searchError }}</div>
      <div v-else-if="hasSearched" class="search-results-box">
        <p v-if="searchResults.length === 0" class="search-empty">
          「{{ lastSearchedQuery }}」に一致するメッセージは見つかりませんでした
        </p>
        <ul v-else class="list-unstyled mb-0 search-results-list">
          <li v-for="item in searchResults" :key="item.id">
            <button
              type="button"
              class="search-result-item"
              @click="
                emit('jump-to-message', item.id);
                toggleSearch();
              "
            >
              <div class="search-result-meta">
                <span class="search-result-sender">{{ item.senderName }}</span>
                <span class="search-result-time">{{ item.time }}</span>
              </div>
              <div class="search-result-text">{{ item.text }}</div>
            </button>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type {
  ChatMessage,
  FriendUser,
  MentionGroup,
  RoomMember,
  RoomParticipantProfile,
  RoomSummary,
} from '@/types/chat';

const MAX_VISIBLE_CHIPS = 4;

const props = defineProps<{
  roomId: string;
  roomName: string;
  members: RoomMember[];
  participants: RoomParticipantProfile[];
  mentionGroups: MentionGroup[];
  activeRoom?: RoomSummary | null;
  dmPeer?: FriendUser | null;
  currentUserId: string;
  friends: FriendUser[];
  onSearchMessages: (query: string) => Promise<{
    ok: boolean;
    error?: string;
    messages?: ChatMessage[];
  }>;
  onSaveMentionGroup: (payload: {
    groupId?: string;
    handle: string;
    memberIds: string[];
  }) => Promise<{ ok: boolean; error?: string }>;
  onDeleteMentionGroup: (groupId: string) => Promise<{ ok: boolean; error?: string }>;
  onRenameRoom: (name: string) => Promise<{ ok: boolean; error?: string }>;
  onRemoveRoomMember: (targetUserId: string) => Promise<{ ok: boolean; error?: string }>;
}>();

const emit = defineEmits<{
  'invite-user': [targetUserId: string];
  'leave-room': [];
  'jump-to-message': [messageId: string];
}>();

const headerContainerRef = ref<HTMLElement | null>(null);
const groupMenuRef = ref<HTMLElement | null>(null);
const inviteMenuRef = ref<HTMLElement | null>(null);

const isInviteMenuOpen = ref(false);
const draftRoomName = ref('');
const renamingRoom = ref(false);
const roomEditError = ref('');
const roomEditSuccess = ref('');

const isGroupMenuOpen = ref(false);
const editingGroupId = ref<string | null>(null);
const draftGroupHandle = ref('');
const draftGroupMemberIds = ref<string[]>([]);
const savingGroup = ref(false);
const groupError = ref('');
const groupSuccess = ref('');

const isSearchOpen = ref(false);
const searchQuery = ref('');
const lastSearchedQuery = ref('');
const searching = ref(false);
const hasSearched = ref(false);
const searchError = ref('');
const searchResults = ref<ChatMessage[]>([]);
const searchInputRef = ref<HTMLInputElement | null>(null);

watch(
  () => props.roomId,
  () => {
    isInviteMenuOpen.value = false;
    draftRoomName.value = props.roomName;
    roomEditError.value = '';
    roomEditSuccess.value = '';
    isGroupMenuOpen.value = false;
    editingGroupId.value = null;
    draftGroupHandle.value = '';
    draftGroupMemberIds.value = [];
    groupError.value = '';
    groupSuccess.value = '';
    isSearchOpen.value = false;
    searchQuery.value = '';
    lastSearchedQuery.value = '';
    hasSearched.value = false;
    searchError.value = '';
    searchResults.value = [];
  }
);

const isPrivateOwner = computed(() => {
  return Boolean(props.activeRoom?.isPrivate && props.activeRoom.createdBy === props.currentUserId);
});

const canLeavePrivateRoom = computed(() => {
  return Boolean(props.activeRoom?.isPrivate && props.activeRoom.createdBy !== props.currentUserId);
});

const invitableUsers = computed(() => {
  if (!props.activeRoom?.isPrivate) {
    return [];
  }
  const alreadyInvited = new Set(props.activeRoom.invitedUserIds);
  return props.friends.filter((u) => !alreadyInvited.has(u.id));
});

const visibleMembers = computed(() => props.members.slice(0, MAX_VISIBLE_CHIPS));
const overflowCount = computed(() => Math.max(0, props.members.length - MAX_VISIBLE_CHIPS));
const memberNamesTitle = computed(() => props.members.map((m) => m.userName).join('、'));

function inviteUser(targetUserId: string): void {
  emit('invite-user', targetUserId);
  roomEditError.value = '';
  roomEditSuccess.value = 'フレンドを招待しました';
}

function toggleGroupMenu(): void {
  isGroupMenuOpen.value = !isGroupMenuOpen.value;
  if (isGroupMenuOpen.value) {
    isInviteMenuOpen.value = false;
    groupError.value = '';
    groupSuccess.value = '';
  } else {
    cancelEditMentionGroup();
  }
}

function startEditMentionGroup(group: MentionGroup): void {
  editingGroupId.value = group.id;
  draftGroupHandle.value = group.handle;
  draftGroupMemberIds.value = [...group.memberIds];
  groupError.value = '';
  groupSuccess.value = '';
}

function cancelEditMentionGroup(): void {
  editingGroupId.value = null;
  draftGroupHandle.value = '';
  draftGroupMemberIds.value = [];
}

async function handleSaveMentionGroup(): Promise<void> {
  groupError.value = '';
  groupSuccess.value = '';
  savingGroup.value = true;
  const savedHandle = draftGroupHandle.value.trim().replace(/^@/, '');
  const isEditing = Boolean(editingGroupId.value);
  try {
    const res = await props.onSaveMentionGroup({
      groupId: editingGroupId.value ?? undefined,
      handle: draftGroupHandle.value,
      memberIds: [...draftGroupMemberIds.value],
    });
    if (!res.ok) {
      groupError.value = res.error ?? 'グループの保存に失敗しました。';
      return;
    }
    groupSuccess.value = isEditing
      ? `@${savedHandle} を更新しました`
      : `@${savedHandle} を作成しました`;
    cancelEditMentionGroup();
  } finally {
    savingGroup.value = false;
  }
}

async function handleDeleteMentionGroup(groupId: string): Promise<void> {
  groupError.value = '';
  groupSuccess.value = '';
  const res = await props.onDeleteMentionGroup(groupId);
  if (!res.ok && res.error) {
    groupError.value = res.error;
    return;
  }
  if (editingGroupId.value === groupId) {
    cancelEditMentionGroup();
  }
}

function toggleInviteMenu(): void {
  isInviteMenuOpen.value = !isInviteMenuOpen.value;
  if (isInviteMenuOpen.value) {
    isGroupMenuOpen.value = false;
    draftRoomName.value = props.roomName;
    roomEditError.value = '';
    roomEditSuccess.value = '';
  }
}

async function handleRenameRoom(): Promise<void> {
  roomEditError.value = '';
  roomEditSuccess.value = '';
  renamingRoom.value = true;
  try {
    const res = await props.onRenameRoom(draftRoomName.value);
    if (!res.ok) {
      roomEditError.value = res.error ?? 'ルーム名の変更に失敗しました。';
      return;
    }
    roomEditSuccess.value = 'ルーム名を変更しました';
  } finally {
    renamingRoom.value = false;
  }
}

async function handleRemoveMember(targetUserId: string): Promise<void> {
  roomEditError.value = '';
  roomEditSuccess.value = '';
  const res = await props.onRemoveRoomMember(targetUserId);
  if (!res.ok && res.error) {
    roomEditError.value = res.error;
    return;
  }
  roomEditSuccess.value = 'メンバーをルームから外しました';
}

function closeSearch(): void {
  isSearchOpen.value = false;
  searchQuery.value = '';
  hasSearched.value = false;
  searchError.value = '';
  searchResults.value = [];
}

function handleDocumentPointerDown(event: PointerEvent): void {
  const target = event.target as Node | null;
  if (!target) {
    return;
  }
  if (isGroupMenuOpen.value && !groupMenuRef.value?.contains(target)) {
    isGroupMenuOpen.value = false;
  }
  if (isInviteMenuOpen.value && !inviteMenuRef.value?.contains(target)) {
    isInviteMenuOpen.value = false;
  }
  if (isSearchOpen.value && !headerContainerRef.value?.contains(target)) {
    closeSearch();
  }
}

function handleDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') {
    return;
  }
  isGroupMenuOpen.value = false;
  isInviteMenuOpen.value = false;
  if (isSearchOpen.value) {
    closeSearch();
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', handleDocumentPointerDown);
  document.addEventListener('keydown', handleDocumentKeyDown);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleDocumentPointerDown);
  document.removeEventListener('keydown', handleDocumentKeyDown);
});

async function toggleSearch(): Promise<void> {
  if (isSearchOpen.value) {
    closeSearch();
    return;
  }
  isGroupMenuOpen.value = false;
  isInviteMenuOpen.value = false;
  isSearchOpen.value = true;
  await nextTick();
  searchInputRef.value?.focus();
}

async function submitSearch(): Promise<void> {
  const q = searchQuery.value.trim();
  if (!q) {
    return;
  }
  searching.value = true;
  searchError.value = '';
  try {
    const roomId = props.roomId;
    const res = await props.onSearchMessages(q);
    if (roomId !== props.roomId) return;
    if (!res.ok) {
      searchError.value = res.error ?? '検索に失敗しました。';
      return;
    }
    lastSearchedQuery.value = q;
    searchResults.value = res.messages ?? [];
    hasSearched.value = true;
  } finally {
    searching.value = false;
  }
}
</script>

<style scoped>
.room-header-container {
  flex-shrink: 0;
  background-color: var(--cc-surface);
  border-bottom: 1px solid var(--cc-border);
}

.room-header-bar {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.65rem 1.5rem;
}

.room-title-group {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  min-width: 0;
}

.room-hash {
  font-size: 1.15rem;
  font-weight: 800;
  color: var(--cc-sidebar-active-text);
}

.dm-tag,
.private-tag {
  font-size: 0.7rem;
  font-weight: 800;
  padding: 0.14rem 0.5rem;
  border-radius: 8px;
  flex-shrink: 0;
}

.dm-tag {
  color: #ffffff;
  background: linear-gradient(135deg, #ea580c 0%, #f59e0b 100%);
}

.private-tag {
  color: var(--cc-sidebar-active-text);
  background: var(--cc-sidebar-active-bg);
}

.dm-login-id {
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--cc-text-muted);
}

.room-title {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 800;
  color: var(--cc-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.room-members-group {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  flex-shrink: 0;
}

.invite-wrap {
  position: relative;
}

.room-action-btn {
  border: 1px solid var(--cc-border-strong);
  background: var(--cc-surface-soft);
  color: var(--cc-text);
  font-size: 0.76rem;
  font-weight: 700;
  padding: 0.22rem 0.65rem;
  border-radius: 999px;
  cursor: pointer;
}

.room-action-btn:hover,
.room-action-btn.active {
  background: var(--cc-sidebar-active-bg);
  color: var(--cc-sidebar-active-text);
}

.room-leave-btn {
  color: #dc2626;
  border-color: rgba(220, 38, 38, 0.35);
}

.invite-popover {
  position: absolute;
  right: 0;
  top: calc(100% + 6px);
  z-index: 30;
  width: 230px;
  background: var(--cc-surface);
  border: 1px solid var(--cc-border-strong);
  border-radius: 12px;
  padding: 0.45rem;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.16);
}

.invite-empty {
  margin: 0;
  padding: 0.45rem;
  font-size: 0.78rem;
  color: var(--cc-text-muted);
}

.invite-option-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
  width: 100%;
  border: none;
  background: transparent;
  color: var(--cc-text);
  font-size: 0.82rem;
  padding: 0.4rem 0.55rem;
  border-radius: 8px;
  cursor: pointer;
}

.invite-option-btn:hover {
  background: var(--cc-sidebar-hover-bg);
}

.invite-name {
  font-weight: 700;
}

.invite-id {
  font-size: 0.72rem;
  color: var(--cc-text-muted);
}

.online-count-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.22rem 0.65rem;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--cc-text-sub);
  background: var(--cc-surface-soft);
  border: 1px solid var(--cc-border);
}

.online-count-badge.offline {
  color: var(--cc-text-muted);
  background: var(--cc-surface-muted);
}

.online-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background-color: #16a34a;
}

.online-dot.offline {
  background-color: #9ca3af;
}

.member-chips {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}

.member-chip {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--cc-text-sub);
  background: var(--cc-surface-muted);
  padding: 0.16rem 0.55rem;
  border-radius: 999px;
  max-width: 96px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.member-chip-more {
  background: var(--cc-sidebar-active-bg);
  color: var(--cc-sidebar-active-text);
}

.room-search-panel {
  padding: 0.6rem 1.5rem 0.75rem;
  border-top: 1px solid var(--cc-border);
  background: var(--cc-surface-soft);
}

.room-search-form {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.room-search-input {
  border-radius: 10px;
  border: 1px solid var(--cc-border-strong);
  background: var(--cc-surface);
  color: var(--cc-text);
  font-size: 0.85rem;
}

.room-search-input:focus {
  border-color: var(--cc-focus-border);
  box-shadow: 0 0 0 2px var(--cc-focus-ring);
  background: var(--cc-surface);
  color: var(--cc-text);
}

.search-submit-btn {
  border: none;
  border-radius: 10px;
  padding: 0.34rem 0.85rem;
  font-size: 0.8rem;
  font-weight: 700;
  background: var(--cc-accent-bg);
  color: var(--cc-accent-text);
  cursor: pointer;
  flex-shrink: 0;
}

.search-submit-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.search-close-btn {
  border: 1px solid var(--cc-border-strong);
  border-radius: 10px;
  padding: 0.32rem 0.7rem;
  font-size: 0.78rem;
  font-weight: 600;
  background: transparent;
  color: var(--cc-text-sub);
  cursor: pointer;
  flex-shrink: 0;
}

.search-feedback.error {
  margin-top: 0.45rem;
  font-size: 0.8rem;
  font-weight: 600;
  color: #dc2626;
}

.search-results-box {
  margin-top: 0.55rem;
  max-height: 200px;
  overflow-y: auto;
  border-radius: 12px;
  border: 1px solid var(--cc-border);
  background: var(--cc-surface);
}

.search-empty {
  margin: 0;
  padding: 0.75rem 0.9rem;
  font-size: 0.82rem;
  color: var(--cc-text-muted);
}

.search-results-list {
  display: flex;
  flex-direction: column;
}

.search-result-item {
  width: 100%;
  border: none;
  border-bottom: 1px solid var(--cc-border);
  background: transparent;
  text-align: left;
  padding: 0.55rem 0.85rem;
  cursor: pointer;
  color: var(--cc-text);
}

.search-result-item:hover {
  background: var(--cc-sidebar-hover-bg);
}

.search-result-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.74rem;
  margin-bottom: 0.15rem;
}

.search-result-sender {
  font-weight: 700;
  color: var(--cc-text-sub);
}

.search-result-time {
  color: var(--cc-text-muted);
}

.search-result-text {
  font-size: 0.84rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.group-popover {
  position: absolute;
  right: 0;
  top: calc(100% + 6px);
  z-index: 35;
  width: 280px;
  background: var(--cc-surface);
  border: 1px solid var(--cc-border-strong);
  border-radius: 14px;
  padding: 0.7rem;
  box-shadow: 0 14px 34px rgba(0, 0, 0, 0.18);
}

.group-popover-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 0.5rem;
}

.group-popover-title {
  font-size: 0.82rem;
  font-weight: 800;
  color: var(--cc-text);
}

.group-popover-hint {
  font-size: 0.68rem;
  color: var(--cc-text-muted);
}

.group-list {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  max-height: 110px;
  overflow-y: auto;
}

.group-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
  padding: 0.32rem 0.5rem;
  border-radius: 8px;
  background: var(--cc-surface-soft);
  border: 1px solid var(--cc-border);
}

.group-row.editing {
  border-color: var(--cc-focus-border);
  background: var(--cc-sidebar-active-bg);
}

.group-row-meta {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  min-width: 0;
}

.group-row-actions {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  flex-shrink: 0;
}

.group-edit-btn {
  border: none;
  background: transparent;
  color: var(--cc-sidebar-active-text);
  font-size: 0.72rem;
  font-weight: 700;
  cursor: pointer;
}

.group-form-actions {
  display: flex;
  gap: 0.35rem;
}

.room-edit-popover {
  width: 300px;
}

.room-rename-form {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.room-sub-label {
  margin: 0.35rem 0 0.3rem;
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--cc-text-muted);
}

.owner-badge {
  font-size: 0.68rem;
  font-weight: 700;
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  background: var(--cc-sidebar-active-bg);
  color: var(--cc-sidebar-active-text);
  flex-shrink: 0;
}

.invite-add-list {
  max-height: 110px;
  overflow-y: auto;
}

.group-handle {
  font-size: 0.82rem;
  font-weight: 800;
  color: var(--cc-sidebar-active-text);
}

.group-count {
  font-size: 0.72rem;
  color: var(--cc-text-muted);
}

.group-delete-btn {
  border: none;
  background: transparent;
  color: #dc2626;
  font-size: 0.72rem;
  font-weight: 700;
  cursor: pointer;
}

.group-create-form {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  padding-top: 0.45rem;
  border-top: 1px solid var(--cc-border);
}

.group-input {
  border-radius: 9px;
  border: 1px solid var(--cc-border-strong);
  background: var(--cc-surface-soft);
  color: var(--cc-text);
  font-size: 0.82rem;
}

.group-member-list {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  max-height: 110px;
  overflow-y: auto;
}

.group-member-check {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.8rem;
  color: var(--cc-text);
  padding: 0.2rem 0.3rem;
  border-radius: 6px;
  cursor: pointer;
}

.group-member-check:hover {
  background: var(--cc-sidebar-hover-bg);
}

.group-error {
  font-size: 0.75rem;
  font-weight: 600;
  color: #dc2626;
}

.group-success {
  font-size: 0.75rem;
  font-weight: 600;
  color: #15803d;
}
@media (max-width: 850px) {
  .room-header-bar {
    flex-wrap: wrap;
    gap: 0.3rem;
    padding: 0.35rem 0.6rem;
  }
  .room-members-group {
    flex-wrap: wrap;
    max-width: 100%;
    margin-left: auto;
    gap: 0.35rem;
  }
}
</style>
