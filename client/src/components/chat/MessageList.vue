<template>
  <div ref="listRef" class="chat-list p-4">
    <div v-if="messages.length === 0" class="empty-state">
      <div class="empty-card">
        <p class="empty-title">まだメッセージがありません</p>
        <p class="empty-desc">下の入力欄からメッセージを送って会話を始めましょう</p>
      </div>
    </div>

    <template v-for="msg in messages" :key="msg.id">
      <div v-if="msg.type === 'system'" class="system-row mb-3">
        <span class="system-pill">
          {{ msg.text }}
          <span class="system-time">{{ msg.time }}</span>
        </span>
      </div>

      <div
        v-else
        :id="`msg-${msg.id}`"
        class="d-flex flex-column mb-3 message-wrapper"
        :class="[
          isSelf(msg) ? 'align-items-end' : 'align-items-start',
          { 'message-highlighted': highlightedMessageId === msg.id },
        ]"
      >
        <div
          class="d-flex align-items-end message-row"
          :class="{ 'flex-row-reverse': isSelf(msg) }"
        >
          <span
            class="flex-shrink-0 chat-avatar"
            :style="getAvatarStyle(msg.senderAvatarColor)"
            aria-hidden="true"
          >
            {{ getInitial(msg.senderName) }}
          </span>
          <div class="message-column mx-2" :class="{ 'align-items-end': isSelf(msg) }">
            <div class="sender-name" :class="{ 'text-end': isSelf(msg) }">
              {{ msg.senderName }}
            </div>

            <!-- 編集モード -->
            <form
              v-if="editingMessageId === msg.id"
              class="edit-form"
              @submit.prevent="submitEdit(msg.id)"
            >
              <textarea
                ref="editTextareaRef"
                v-model="editDraft"
                rows="2"
                class="form-control form-control-sm edit-textarea"
                @keydown.esc="cancelEdit"
                @keydown.ctrl.enter.prevent="submitEdit(msg.id)"
                @keydown.meta.enter.prevent="submitEdit(msg.id)"
              />
              <div v-if="editError" class="edit-error">{{ editError }}</div>
              <div class="edit-actions">
                <button type="submit" class="edit-save-btn" :disabled="savingEdit">
                  {{ savingEdit ? '保存中...' : '保存' }}
                </button>
                <button type="button" class="edit-cancel-btn" @click="cancelEdit">
                  キャンセル
                </button>
              </div>
            </form>

            <!-- 通常表示 -->
            <div v-else class="bubble-with-trigger" :class="{ 'flex-row-reverse': isSelf(msg) }">
              <div
                class="message-body px-3 py-2"
                :class="{
                  'message-body-self': isSelf(msg),
                  'message-mentions-me': !isSelf(msg) && mentionsCurrentUser(msg),
                }"
              >
                <div v-if="msg.imageUrl" class="message-image-wrap">
                  <ChatImage
                    :image-url="msg.imageUrl"
                    :auth-token="authToken"
                    img-class="message-image"
                    @open-lightbox="lightboxUrl = $event"
                  />
                </div>
                <div v-else-if="msg.imageExpired" class="message-image-expired">
                  🖼️ 画像の保存期間が終了しました
                </div>
                <PollDisplay
                  v-if="msg.poll"
                  :card="msg.poll"
                  :message-id="msg.id"
                  :state="pollState"
                  :actions="pollActions"
                />
                <div v-else-if="msg.text" class="message-content">
                  <RichTextRenderer :nodes="getRichNodes(msg)" />
                </div>
                <div class="message-time mt-1">
                  <span v-if="msg.pinnedAt" class="pinned-inline-tag" title="ピン留め済み"
                    >📌 ピン留め</span
                  >
                  <span v-if="msg.editedAt" class="edited-label">(編集済み)</span>
                  <span>{{ msg.time }}</span>
                </div>
              </div>

              <div class="message-actions-bar" @click.stop>
                <div v-if="allowedReactions.length > 0" class="reaction-picker-anchor">
                  <button
                    type="button"
                    class="msg-action-btn"
                    title="リアクションを追加"
                    aria-label="リアクションを追加"
                    @click="togglePicker(msg.id)"
                  >
                    ☺+
                  </button>
                  <div
                    v-if="openPickerMessageId === msg.id"
                    class="reaction-picker-bar"
                    :class="isSelf(msg) ? 'picker-right' : 'picker-left'"
                  >
                    <button
                      v-for="emoji in allowedReactions"
                      :key="emoji"
                      type="button"
                      class="picker-emoji-btn"
                      @click="selectReaction(msg.id, emoji)"
                    >
                      {{ emoji }}
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  class="msg-action-btn"
                  title="スレッドで返信する"
                  @click="emit('open-thread', msg.id)"
                >
                  スレッド
                </button>

                <button
                  type="button"
                  class="msg-action-btn"
                  :title="msg.pinnedAt ? 'ピン留めを解除' : 'このメッセージをピン留め'"
                  @click="emit('toggle-pin', { messageId: msg.id, pinned: !msg.pinnedAt })"
                >
                  {{ msg.pinnedAt ? 'ピン解除' : 'ピン留め' }}
                </button>

                <ReportButton
                  v-if="msg.senderId === 'anonymous'"
                  :message-id="msg.id"
                  :on-report="onReport"
                />
                <template
                  v-if="(isSelf(msg) && !msg.poll) || (isAdmin && msg.senderId === 'anonymous')"
                  ><button
                    v-if="isSelf(msg)"
                    type="button"
                    class="msg-action-btn"
                    title="メッセージを編集"
                    @click="startEdit(msg)"
                  >
                    編集
                  </button>
                  <button
                    type="button"
                    class="msg-action-btn msg-action-delete"
                    title="メッセージを削除"
                    @click="confirmDeleteMessageId = msg.id"
                  >
                    削除
                  </button>
                </template>
              </div>
            </div>

            <!-- 削除確認インライン -->
            <div v-if="confirmDeleteMessageId === msg.id" class="msg-delete-confirm" @click.stop>
              <span>このメッセージを削除しますか？</span>
              <button type="button" class="msg-delete-yes" @click="confirmDelete(msg.id)">
                削除
              </button>
              <button type="button" class="msg-delete-no" @click="confirmDeleteMessageId = null">
                中止
              </button>
            </div>

            <div
              v-if="msg.replyCount > 0"
              class="thread-summary-row"
              :class="{ 'justify-content-end': isSelf(msg) }"
            >
              <button
                type="button"
                class="thread-summary-pill"
                @click="emit('open-thread', msg.id)"
              >
                <span>💬 {{ msg.replyCount }}件の返信</span>
                <span v-if="msg.lastReplyTime" class="thread-summary-time">
                  最終 {{ msg.lastReplyTime }}
                </span>
              </button>
            </div>

            <div
              v-if="msg.reactions && msg.reactions.length > 0"
              class="reactions-row"
              :class="{ 'justify-content-end': isSelf(msg) }"
            >
              <button
                v-for="reaction in msg.reactions"
                :key="reaction.emoji"
                type="button"
                class="reaction-chip"
                :class="{ reacted: reaction.userIds.includes(currentUserId) }"
                @click="emit('react', { messageId: msg.id, emoji: reaction.emoji })"
              >
                <span>{{ reaction.emoji }}</span>
                <span class="reaction-count">{{ reaction.count ?? reaction.userIds.length }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- 画像ライトボックス -->
    <div
      v-if="lightboxUrl"
      class="lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="画像拡大表示"
      @click.self="lightboxUrl = null"
    >
      <button type="button" class="lightbox-close" aria-label="閉じる" @click="lightboxUrl = null">
        ×
      </button>
      <img :src="lightboxUrl" alt="拡大画像" class="lightbox-image" />
    </div>
  </div>
</template>

<script setup lang="ts">
import PollDisplay from './PollDisplay.vue';
import type { PollState, ActionResult } from '@/types/chat';
import ReportButton from './ReportButton.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ChatMessage, MentionGroup, RoomParticipantProfile } from '@/types/chat';
import { getAvatarStyle } from '@/utils/avatarColors';
import { hasSelfMentionInNodes, parseRichText, type RichNode } from '@/utils/richText';
import ChatImage from './ChatImage.vue';
import RichTextRenderer from './RichTextRenderer.vue';

const props = withDefaults(
  defineProps<{
    pollActions: {
      vote: (id: string, option: number) => Promise<ActionResult>;
      close: (id: string) => Promise<ActionResult>;
    };
    pollState: PollState;
    messages: ChatMessage[];
    currentUserId: string;
    currentLoginId: string;
    participants?: RoomParticipantProfile[];
    mentionGroups?: MentionGroup[];
    isDm?: boolean;
    highlightedMessageId?: string | null;
    allowedReactions?: string[];
    authToken?: string | null;
    onEditMessage: (payload: {
      messageId: string;
      text: string;
    }) => Promise<{ ok: boolean; error?: string }>;
    isAdmin: boolean;
    onReport: (id: string, reason: string) => void;
    onDeleteMessage: (messageId: string) => Promise<{ ok: boolean; error?: string }>;
  }>(),
  {
    participants: () => [],
    mentionGroups: () => [],
    isDm: false,
    highlightedMessageId: null,
    allowedReactions: () => [],
    authToken: null,
  }
);

const emit = defineEmits<{
  react: [payload: { messageId: string; emoji: string }];
  'open-thread': [messageId: string];
  'toggle-pin': [payload: { messageId: string; pinned: boolean }];
}>();

const listRef = ref<HTMLDivElement | null>(null);
const openPickerMessageId = ref<string | null>(null);
const confirmDeleteMessageId = ref<string | null>(null);
const lightboxUrl = ref<string | null>(null);

const editingMessageId = ref<string | null>(null);
const editDraft = ref('');
const editError = ref('');
const savingEdit = ref(false);
const editTextareaRef = ref<HTMLTextAreaElement[] | HTMLTextAreaElement | null>(null);

function isSelf(msg: ChatMessage): boolean {
  return msg.senderId === props.currentUserId;
}

function getInitial(name: string): string {
  return name.trim().slice(0, 1) || '?';
}

const validMentionTags = computed(() => {
  const tags = new Set<string>();
  if (!props.isDm) {
    tags.add('@all');
    for (const group of props.mentionGroups) {
      tags.add(`@${group.handle.toLowerCase()}`);
    }
  }
  for (const participant of props.participants) {
    tags.add(`@${participant.loginId.toLowerCase()}`);
  }
  return tags;
});

const myMentionTags = computed(() => {
  const tags = new Set<string>([`@${props.currentLoginId.toLowerCase()}`]);
  if (!props.isDm) {
    tags.add('@all');
    for (const group of props.mentionGroups) {
      if (group.memberIds.includes(props.currentUserId)) {
        tags.add(`@${group.handle.toLowerCase()}`);
      }
    }
  }
  return tags;
});

function getRichNodes(msg: ChatMessage): RichNode[] {
  return parseRichText(msg.text, {
    validMentionTags: validMentionTags.value,
    myMentionTags: myMentionTags.value,
  });
}

function mentionsCurrentUser(msg: ChatMessage): boolean {
  return hasSelfMentionInNodes(getRichNodes(msg));
}

function togglePicker(messageId: string): void {
  openPickerMessageId.value = openPickerMessageId.value === messageId ? null : messageId;
}

function selectReaction(messageId: string, emoji: string): void {
  emit('react', { messageId, emoji });
  openPickerMessageId.value = null;
}

async function startEdit(msg: ChatMessage): Promise<void> {
  openPickerMessageId.value = null;
  confirmDeleteMessageId.value = null;
  editingMessageId.value = msg.id;
  editDraft.value = msg.text;
  editError.value = '';
  await nextTick();
  const el = Array.isArray(editTextareaRef.value)
    ? editTextareaRef.value[0]
    : editTextareaRef.value;
  el?.focus();
}

function cancelEdit(): void {
  editingMessageId.value = null;
  editDraft.value = '';
  editError.value = '';
}

async function submitEdit(messageId: string): Promise<void> {
  editError.value = '';
  savingEdit.value = true;
  try {
    const res = await props.onEditMessage({ messageId, text: editDraft.value });
    if (!res.ok) {
      editError.value = res.error ?? '編集の保存に失敗しました。';
      return;
    }
    cancelEdit();
  } finally {
    savingEdit.value = false;
  }
}

async function confirmDelete(messageId: string): Promise<void> {
  confirmDeleteMessageId.value = null;
  await props.onDeleteMessage(messageId);
}

function handleDocumentPointerDown(event: PointerEvent): void {
  const target = event.target;
  if (
    openPickerMessageId.value &&
    !(target instanceof Element && target.closest('.reaction-picker-anchor'))
  ) {
    openPickerMessageId.value = null;
  }
  if (
    confirmDeleteMessageId.value &&
    !(target instanceof Element && target.closest('.msg-delete-confirm, .msg-action-delete'))
  ) {
    confirmDeleteMessageId.value = null;
  }
}

function handleDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') {
    return;
  }
  if (lightboxUrl.value) {
    lightboxUrl.value = null;
    return;
  }
  if (openPickerMessageId.value) {
    openPickerMessageId.value = null;
  }
  if (confirmDeleteMessageId.value) {
    confirmDeleteMessageId.value = null;
  }
  if (editingMessageId.value) {
    cancelEdit();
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

watch(
  () => [props.messages.length, props.messages[props.messages.length - 1]?.id],
  async () => {
    await nextTick();
    if (listRef.value) {
      listRef.value.scrollTop = listRef.value.scrollHeight;
    }
  }
);

watch(
  () => props.highlightedMessageId,
  async (messageId) => {
    if (!messageId) {
      return;
    }
    await nextTick();
    const target = listRef.value?.querySelector(`#msg-${CSS.escape(messageId)}`);
    if (target instanceof HTMLElement) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
);
</script>

<style scoped>
.chat-list {
  min-height: 0;
  overflow-y: auto;
}

.empty-state {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
}

.empty-card {
  text-align: center;
  padding: 1.5rem 2rem;
  border-radius: 18px;
  background: var(--cc-surface-soft);
  border: 1px dashed var(--cc-border-strong);
}

.empty-title {
  margin: 0 0 0.25rem;
  font-weight: 700;
  color: var(--cc-text);
}

.empty-desc {
  margin: 0;
  font-size: 0.88rem;
  color: var(--cc-text-muted);
}

.system-row {
  display: flex;
  justify-content: center;
}

.system-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.28rem 0.9rem;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--cc-text-sub);
  background: var(--cc-system-bg);
  border: 1px solid var(--cc-system-border);
}

.system-time {
  font-size: 0.7rem;
  opacity: 0.75;
}

.message-wrapper {
  border-radius: 14px;
  transition: background-color 0.35s ease;
}

.message-highlighted {
  background-color: rgba(255, 200, 61, 0.25);
  padding: 0.35rem;
}

.message-row {
  max-width: 85%;
}

.message-column {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.sender-name {
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--cc-text-muted);
  margin-bottom: 0.2rem;
  padding: 0 0.25rem;
}

.chat-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  font-size: 0.9rem;
  font-weight: 800;
}

.bubble-with-trigger {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}

.message-body {
  background-color: var(--cc-bubble-other-bg);
  border: 1px solid var(--cc-border);
  border-radius: 18px 18px 18px 4px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
  min-width: 0;
}

.message-mentions-me {
  border-color: #f59e0b;
  box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.22);
}

.message-body-self {
  background: var(--cc-bubble-self-bg);
  border-color: transparent;
  border-radius: 18px 18px 4px 18px;
  box-shadow: 0 4px 14px var(--cc-accent-shadow);
}

.message-image-wrap {
  margin-bottom: 0.35rem;
}

.message-image-wrap :deep(.message-image) {
  display: block;
  max-width: 280px;
  max-height: 280px;
  width: auto;
  height: auto;
  border-radius: 12px;
  object-fit: cover;
  cursor: zoom-in;
  border: 1px solid rgba(0, 0, 0, 0.08);
}

.message-content {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--cc-text);
  line-height: 1.55;
}

.message-body-self .message-content {
  color: var(--cc-bubble-self-text);
}

.message-body-self :deep(.mention-token) {
  background: rgba(255, 255, 255, 0.38);
  color: var(--cc-bubble-self-text);
}

.message-body-self :deep(.mention-token-self) {
  background: rgba(255, 255, 255, 0.52);
  color: var(--cc-bubble-self-text);
}

.message-body-self :deep(.rt-link) {
  color: inherit;
}

.message-time {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.72rem;
  color: var(--cc-text-muted);
}

.edited-label {
  font-size: 0.68rem;
  opacity: 0.85;
}

.message-body-self .message-time {
  color: var(--cc-bubble-self-time);
}

.message-actions-bar {
  display: flex;
  align-items: center;
  gap: 0.22rem;
  flex-shrink: 0;
  opacity: 0.38;
  transition: opacity 0.15s ease;
}

.message-wrapper:hover .message-actions-bar,
.message-actions-bar:focus-within {
  opacity: 1;
}

.reaction-picker-anchor {
  position: relative;
}

.msg-action-btn {
  border: 1px solid var(--cc-border);
  background: var(--cc-surface);
  color: var(--cc-text-muted);
  font-size: 0.7rem;
  font-weight: 700;
  padding: 0.16rem 0.42rem;
  border-radius: 999px;
  cursor: pointer;
}

.msg-action-btn:hover {
  background: var(--cc-surface-soft);
  color: var(--cc-text);
}

.msg-action-delete:hover {
  color: #dc2626;
  border-color: rgba(220, 38, 38, 0.35);
}

.reaction-picker-bar {
  position: absolute;
  bottom: calc(100% + 6px);
  z-index: 25;
  display: flex;
  align-items: center;
  gap: 0.15rem;
  padding: 0.25rem 0.35rem;
  border-radius: 999px;
  background: var(--cc-surface);
  border: 1px solid var(--cc-border-strong);
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.16);
}

.picker-left {
  left: 0;
}

.picker-right {
  right: 0;
}

.picker-emoji-btn {
  border: none;
  background: transparent;
  font-size: 1.08rem;
  padding: 0.15rem 0.32rem;
  border-radius: 999px;
  cursor: pointer;
  transition:
    transform 0.12s ease,
    background 0.12s ease;
}

.picker-emoji-btn:hover {
  background: var(--cc-sidebar-hover-bg);
  transform: scale(1.18);
}

.edit-form {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  min-width: 260px;
  max-width: 420px;
  padding: 0.6rem;
  border-radius: 14px;
  background: var(--cc-surface);
  border: 1px solid var(--cc-focus-border);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);
}

.edit-textarea {
  border-radius: 10px;
  background: var(--cc-surface-soft);
  border: 1px solid var(--cc-border);
  color: var(--cc-text);
  font-size: 0.88rem;
}

.edit-error {
  font-size: 0.75rem;
  font-weight: 600;
  color: #dc2626;
}

.edit-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.4rem;
}

.edit-save-btn {
  border: none;
  border-radius: 8px;
  padding: 0.25rem 0.7rem;
  font-size: 0.76rem;
  font-weight: 800;
  background: var(--cc-accent-bg);
  color: var(--cc-accent-text);
  cursor: pointer;
}

.edit-cancel-btn {
  border: 1px solid var(--cc-border-strong);
  border-radius: 8px;
  padding: 0.24rem 0.65rem;
  font-size: 0.76rem;
  font-weight: 600;
  background: transparent;
  color: var(--cc-text-sub);
  cursor: pointer;
}

.msg-delete-confirm {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  margin-top: 0.35rem;
  padding: 0.35rem 0.65rem;
  border-radius: 10px;
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--cc-text);
  background: rgba(220, 38, 38, 0.1);
  border: 1px solid rgba(220, 38, 38, 0.3);
}

.msg-delete-yes {
  border: none;
  border-radius: 7px;
  padding: 0.18rem 0.55rem;
  font-size: 0.72rem;
  font-weight: 800;
  background: #dc2626;
  color: #ffffff;
  cursor: pointer;
}

.msg-delete-no {
  border: 1px solid var(--cc-border-strong);
  border-radius: 7px;
  padding: 0.16rem 0.5rem;
  font-size: 0.72rem;
  background: transparent;
  color: var(--cc-text-sub);
  cursor: pointer;
}

.reactions-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
  margin-top: 0.32rem;
}

.reaction-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.28rem;
  padding: 0.14rem 0.5rem;
  border-radius: 999px;
  border: 1px solid var(--cc-border);
  background: var(--cc-surface);
  color: var(--cc-text-sub);
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
  transition:
    transform 0.12s ease,
    border-color 0.15s ease,
    background 0.15s ease;
}

.reaction-chip:hover {
  transform: translateY(-1px);
  border-color: var(--cc-focus-border);
}

.reaction-chip.reacted {
  background: var(--cc-sidebar-active-bg);
  border-color: var(--cc-focus-border);
  color: var(--cc-sidebar-active-text);
}

.reaction-count {
  font-size: 0.74rem;
}

.lightbox-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1100;
  background: rgba(0, 0, 0, 0.8);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2rem;
}

.lightbox-image {
  max-width: 92vw;
  max-height: 88vh;
  border-radius: 12px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
}

.lightbox-close {
  position: fixed;
  top: 1.25rem;
  right: 1.5rem;
  border: none;
  background: rgba(255, 255, 255, 0.2);
  color: #ffffff;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  font-size: 1.5rem;
  line-height: 1;
  cursor: pointer;
}

.pinned-inline-tag {
  font-size: 0.68rem;
  font-weight: 800;
  color: #b45309;
  margin-right: 0.35rem;
}

.thread-summary-row {
  display: flex;
  margin-top: 0.35rem;
}

.thread-summary-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  border: 1px solid var(--cc-border-strong);
  background: var(--cc-surface);
  color: var(--cc-sidebar-active-text);
  font-size: 0.74rem;
  font-weight: 700;
  padding: 0.22rem 0.6rem;
  border-radius: 999px;
  cursor: pointer;
  transition:
    background 0.14s ease,
    border-color 0.14s ease;
}

.thread-summary-pill:hover {
  background: var(--cc-sidebar-hover-bg);
  border-color: var(--cc-focus-border);
}

.thread-summary-time {
  font-size: 0.68rem;
  font-weight: 600;
  color: var(--cc-text-muted);
}

.message-image-expired {
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--cc-text-muted);
  padding: 0.42rem 0.65rem;
  border-radius: 9px;
  border: 1px dashed var(--cc-border-strong);
  background: rgba(15, 23, 42, 0.04);
  margin-bottom: 0.25rem;
}
@media (max-width: 1050px) {
  .message-row {
    max-width: 100%;
  }
  .bubble-with-trigger {
    flex-direction: column !important;
    max-width: 100%;
    align-items: flex-start;
  }
  .bubble-with-trigger.flex-row-reverse {
    align-items: flex-end;
  }
  .message-body {
    max-width: 100%;
  }
  .message-actions-bar {
    flex-wrap: wrap;
    opacity: 1;
  }
}
</style>
