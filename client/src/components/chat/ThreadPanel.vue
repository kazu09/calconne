<template>
  <aside class="thread-panel" aria-label="スレッド">
    <div class="thread-header">
      <div class="thread-title-wrap">
        <h3 class="thread-title">スレッド</h3>
        <span class="thread-count-pill"
          >{{ parentMessage?.replyCount ?? replies.length }}件の返信</span
        >
      </div>
      <button
        type="button"
        class="thread-close-btn"
        aria-label="スレッドを閉じる"
        @click="emit('close')"
      >
        ×
      </button>
    </div>

    <HistoryView :history="history" :count="replies.length" thread
      ><template #header>
        <div v-if="loading" class="thread-empty">スレッドを読み込んでいます...</div>
        <template v-else-if="parentMessage">
          <!-- 親メッセージ -->
          <div class="thread-parent-card">
            <div class="thread-msg-head">
              <span class="thread-avatar" :style="getAvatarStyle(parentMessage.senderAvatarColor)">
                {{ parentMessage.senderName.slice(0, 1) || '?' }}
              </span>
              <strong class="thread-sender">{{ parentMessage.senderName }}</strong>
              <span class="thread-time">{{ parentMessage.time }}</span>
              <span v-if="parentMessage.editedAt" class="thread-edited">(編集済み)</span>
            </div>
            <div v-if="parentMessage.imageUrl" class="thread-image-wrap">
              <ChatImage
                :image-url="parentMessage.imageUrl"
                :auth-token="authToken"
                img-class="thread-image"
                @open-lightbox="lightboxUrl = $event"
              />
            </div>
            <div v-else-if="parentMessage.imageExpired" class="thread-image-expired">
              🖼️ 画像の保存期間が終了しました
            </div>
            <div v-if="parentMessage.text" class="thread-text">
              <RichTextRenderer :nodes="getRichNodes(parentMessage)" />
            </div>
          </div>

          <div class="thread-divider">
            <span>{{
              replies.length > 0 ? `${parentMessage.replyCount}件の返信` : 'まだ返信はありません'
            }}</span>
          </div>
        </template></template
      >
      <template v-if="!loading && parentMessage">
        <!-- スレッド返信一覧 -->
        <div
          v-for="reply in replies"
          :key="reply.id"
          :data-history-id="reply.id"
          class="thread-reply-item"
          :class="{ 'thread-reply-self': reply.senderId === currentUserId }"
        >
          <div class="thread-msg-head">
            <span class="thread-avatar" :style="getAvatarStyle(reply.senderAvatarColor)">
              {{ reply.senderName.slice(0, 1) || '?' }}
            </span>
            <strong class="thread-sender">{{ reply.senderName }}</strong>
            <span class="thread-time">{{ reply.time }}</span>
            <span v-if="reply.editedAt" class="thread-edited">(編集済み)</span>
          </div>

          <div v-if="editingId === reply.id" class="thread-edit-box">
            <textarea
              v-model="editingText"
              rows="2"
              maxlength="2000"
              class="form-control form-control-sm thread-edit-input"
              @keydown.esc.stop="cancelEdit"
            />
            <div v-if="editError" class="thread-inline-err">{{ editError }}</div>
            <div class="thread-edit-actions">
              <button type="button" class="thread-mini-ghost" @click="cancelEdit">
                キャンセル
              </button>
              <button
                type="button"
                class="thread-mini-primary"
                :disabled="savingEdit"
                @click="submitEdit(reply.id)"
              >
                {{ savingEdit ? '保存中...' : '保存' }}
              </button>
            </div>
          </div>

          <template v-else>
            <ForwardLabel v-if="reply.forwarded" :id="reply.id" :sharing="sharing" />
            <div v-if="reply.imageUrl" class="thread-image-wrap">
              <ChatImage
                :image-url="reply.imageUrl"
                :auth-token="authToken"
                img-class="thread-image"
                @open-lightbox="lightboxUrl = $event"
              />
            </div>
            <div v-else-if="reply.imageExpired" class="thread-image-expired">
              🖼️ 画像の保存期間が終了しました
            </div>
            <div v-if="reply.text" class="thread-text">
              <RichTextRenderer :nodes="getRichNodes(reply)" />
            </div>

            <div class="thread-actions-row" @click.stop>
              <div v-if="allowedReactions.length > 0" class="thread-picker-anchor">
                <button
                  type="button"
                  class="thread-action-btn"
                  title="リアクション"
                  @click="openPickerId = openPickerId === reply.id ? null : reply.id"
                >
                  ☺+
                </button>
                <div v-if="openPickerId === reply.id" class="thread-picker-popover">
                  <button
                    v-for="emoji in allowedReactions"
                    :key="emoji"
                    type="button"
                    class="thread-emoji-btn"
                    @click="selectReaction(reply.id, emoji)"
                  >
                    {{ emoji }}
                  </button>
                </div>
              </div>

              <button
                type="button"
                class="thread-action-btn"
                v-if="reply.senderId !== 'anonymous' && (sharing.canCopyLink || !reply.poll)"
                @click="sharing.select(reply)"
              >
                共有
              </button>
              <ReportButton
                v-if="reply.senderId === 'anonymous'"
                :message-id="reply.id"
                :on-report="onReport"
              />
              <template
                v-if="
                  reply.senderId === currentUserId || (isAdmin && reply.senderId === 'anonymous')
                "
                ><button
                  v-if="reply.senderId === currentUserId"
                  type="button"
                  class="thread-action-btn"
                  @click="startEdit(reply)"
                >
                  編集
                </button>
                <button
                  type="button"
                  class="thread-action-btn thread-action-danger"
                  @click="confirmDeleteId = reply.id"
                >
                  削除
                </button>
              </template>
            </div>

            <div v-if="confirmDeleteId === reply.id" class="thread-delete-confirm" @click.stop>
              <span>削除しますか？</span>
              <button type="button" class="thread-del-yes" @click="confirmDelete(reply.id)">
                削除
              </button>
              <button type="button" class="thread-del-no" @click="confirmDeleteId = null">
                中止
              </button>
            </div>

            <div v-if="reply.reactions.length > 0" class="thread-reactions-row">
              <button
                v-for="r in reply.reactions"
                :key="r.emoji"
                type="button"
                class="thread-reaction-chip"
                :class="{ reacted: r.userIds.includes(currentUserId) }"
                @click="emit('react', { messageId: reply.id, emoji: r.emoji })"
              >
                <span>{{ r.emoji }}</span>
                <span>{{ r.count ?? r.userIds.length }}</span>
              </button>
            </div>
          </template>
        </div>
      </template>
    </HistoryView>

    <!-- スレッド内入力中インジケーター -->
    <div v-if="threadTypingText" class="thread-typing-bar" aria-live="polite">
      <span class="thread-typing-dots" aria-hidden="true"> <span /><span /><span /> </span>
      <span>{{ threadTypingText }}</span>
    </div>

    <!-- スレッド返信入力欄（メインと同じ書式・色・引用・コード・メンション・画像対応） -->
    <MessageInputForm
      :anonymous="anonymous"
      :disable-mentions="disableMentions"
      v-if="parentMessage"
      compact
      submit-label="返信"
      :placeholder-override="replyPlaceholder"
      :disabled="disabled"
      :is-dm="isDm"
      :send-key-mode="sendKeyMode"
      :participants="participants"
      :mention-groups="mentionGroups"
      :current-user-id="currentUserId"
      :auth-token="authToken"
      @send="handleComposerSend"
      @typing="handleComposerTyping"
    />

    <div
      v-if="lightboxUrl"
      class="thread-lightbox"
      role="dialog"
      aria-modal="true"
      @click.self="lightboxUrl = null"
    >
      <button type="button" class="thread-lightbox-close" @click="lightboxUrl = null">×</button>
      <img :src="lightboxUrl" alt="拡大画像" class="thread-lightbox-img" />
    </div>
  </aside>
</template>

<script setup lang="ts">
import type { Sharing } from '@/composables/useMessageSharing';
import ForwardLabel from './ForwardLabel.vue';
import HistoryView from './HistoryView.vue';
import type { Timeline } from '@/composables/useHistory';
import ReportButton from './ReportButton.vue';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type {
  ChatMessage,
  MentionGroup,
  RoomParticipantProfile,
  SendKeyMode,
  TypingUser,
} from '@/types/chat';
import { getAvatarStyle } from '@/utils/avatarColors';
import { parseRichText, type RichNode } from '@/utils/richText';
import ChatImage from './ChatImage.vue';
import MessageInputForm from './MessageInputForm.vue';
import RichTextRenderer from './RichTextRenderer.vue';

const props = defineProps<{
  parentMessage: ChatMessage | null;
  replies: ChatMessage[];
  history: Timeline;
  sharing: Sharing;
  loading: boolean;
  disabled: boolean;
  currentUserId: string;
  currentLoginId: string;
  anonymous?: boolean;
  disableMentions?: boolean;
  participants: RoomParticipantProfile[];
  mentionGroups: MentionGroup[];
  isDm: boolean;
  sendKeyMode: SendKeyMode;
  allowedReactions: string[];
  typingUsers: TypingUser[];
  authToken: string | null;
  onEditMessage: (payload: {
    messageId: string;
    text: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  isAdmin: boolean;
  onReport: (id: string, reason: string) => void;
  onDeleteMessage: (messageId: string) => Promise<{ ok: boolean; error?: string }>;
}>();

const emit = defineEmits<{
  close: [];
  'send-reply': [payload: { parentMessageId: string; text: string; imageUrl?: string }];
  react: [payload: { messageId: string; emoji: string }];
  typing: [payload: { parentMessageId: string; isTyping: boolean }];
}>();

const openPickerId = ref<string | null>(null);
const confirmDeleteId = ref<string | null>(null);
const editingId = ref<string | null>(null);
const editingText = ref('');
const savingEdit = ref(false);
const editError = ref('');
const lightboxUrl = ref<string | null>(null);

const validMentionTags = computed(() => {
  const tags = new Set<string>();
  if (!props.isDm) {
    tags.add('all');
    for (const g of props.mentionGroups) {
      tags.add(g.handle.toLowerCase());
    }
  }
  for (const p of props.participants) {
    tags.add(p.loginId.toLowerCase());
  }
  return tags;
});

const myMentionTags = computed(() => {
  const tags = new Set<string>([props.currentLoginId.toLowerCase()]);
  if (!props.isDm) {
    tags.add('all');
    for (const g of props.mentionGroups) {
      if (g.memberIds.includes(props.currentUserId)) {
        tags.add(g.handle.toLowerCase());
      }
    }
  }
  return tags;
});

const replyPlaceholder = computed(() =>
  props.sendKeyMode === 'mod-enter'
    ? 'スレッドに返信...（Ctrl/Cmd+Enter送信）'
    : 'スレッドに返信...（Shift+Enterで改行）'
);

function getRichNodes(msg: ChatMessage): RichNode[] {
  return parseRichText(msg.text, {
    validMentionTags: validMentionTags.value,
    myMentionTags: myMentionTags.value,
  });
}

const threadTypingText = computed(() => {
  const others = props.typingUsers.filter((u) => u.userId !== props.currentUserId);
  if (others.length === 0) {
    return '';
  }
  if (others.length === 1) {
    return `${others[0].displayName} さんが入力中…`;
  }
  return `${others[0].displayName} さん他 ${others.length - 1} 人が入力中…`;
});

function handleComposerTyping(isTyping: boolean): void {
  if (!props.parentMessage) {
    return;
  }
  emit('typing', { parentMessageId: props.parentMessage.id, isTyping });
}

function handleComposerSend(payload: { text: string; imageUrl?: string }): void {
  if (!props.parentMessage) {
    return;
  }
  emit('send-reply', {
    parentMessageId: props.parentMessage.id,
    text: payload.text,
    imageUrl: payload.imageUrl,
  });
}

function selectReaction(messageId: string, emoji: string): void {
  openPickerId.value = null;
  emit('react', { messageId, emoji });
}

function startEdit(msg: ChatMessage): void {
  openPickerId.value = null;
  confirmDeleteId.value = null;
  editingId.value = msg.id;
  editingText.value = msg.text;
  editError.value = '';
}

function cancelEdit(): void {
  editingId.value = null;
  editingText.value = '';
  editError.value = '';
}

async function submitEdit(messageId: string): Promise<void> {
  editError.value = '';
  savingEdit.value = true;
  try {
    const res = await props.onEditMessage({ messageId, text: editingText.value });
    if (!res.ok) {
      editError.value = res.error ?? '編集に失敗しました。';
      return;
    }
    cancelEdit();
  } finally {
    savingEdit.value = false;
  }
}

async function confirmDelete(messageId: string): Promise<void> {
  confirmDeleteId.value = null;
  await props.onDeleteMessage(messageId);
}

function handleDocumentPointerDown(event: PointerEvent): void {
  const target = event.target as Element | null;
  if (openPickerId.value && !target?.closest('.thread-picker-anchor')) {
    openPickerId.value = null;
  }
  if (confirmDeleteId.value && !target?.closest('.thread-delete-confirm, .thread-action-danger')) {
    confirmDeleteId.value = null;
  }
}

function handleDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || event.defaultPrevented) {
    return;
  }
  if (lightboxUrl.value) {
    lightboxUrl.value = null;
    return;
  }
  if (openPickerId.value || confirmDeleteId.value) {
    openPickerId.value = null;
    confirmDeleteId.value = null;
    return;
  }
  if (editingId.value) {
    cancelEdit();
    return;
  }
  emit('close');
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
.thread-panel {
  width: 390px;
  max-width: 46vw;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  border-left: 1px solid var(--cc-border);
  background: var(--cc-surface);
  min-height: 0;
}

.thread-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.7rem 1rem;
  border-bottom: 1px solid var(--cc-border);
  background: var(--cc-surface-soft);
  flex-shrink: 0;
}

.thread-title-wrap {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.thread-title {
  margin: 0;
  font-size: 0.95rem;
  font-weight: 800;
  color: var(--cc-text);
}

.thread-count-pill {
  font-size: 0.7rem;
  font-weight: 700;
  padding: 0.12rem 0.5rem;
  border-radius: 999px;
  background: var(--cc-surface-muted);
  color: var(--cc-text-sub);
}

.thread-close-btn {
  border: none;
  background: var(--cc-surface-muted);
  color: var(--cc-text);
  width: 28px;
  height: 28px;
  border-radius: 50%;
  font-size: 1.1rem;
  line-height: 1;
  cursor: pointer;
}

.thread-empty {
  font-size: 0.84rem;
  color: var(--cc-text-muted);
  text-align: center;
  padding: 1.5rem 0;
}

.thread-parent-card {
  padding: 0.8rem 0.9rem;
  border-radius: 14px;
  background: var(--cc-surface-soft);
  border: 1.5px solid var(--cc-border-strong);
}

.thread-divider {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--cc-text-muted);
}

.thread-divider::before,
.thread-divider::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--cc-border);
}

.thread-reply-item {
  padding: 0.65rem 0.8rem;
  border-radius: 13px;
  background: var(--cc-bg);
  border: 1px solid var(--cc-border);
}

.thread-reply-self {
  border-color: var(--cc-border-strong);
}

.thread-msg-head {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  margin-bottom: 0.3rem;
}

.thread-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  font-size: 0.7rem;
  font-weight: 800;
  flex-shrink: 0;
}

.thread-sender {
  font-size: 0.82rem;
  font-weight: 800;
  color: var(--cc-text);
}

.thread-time {
  font-size: 0.7rem;
  color: var(--cc-text-muted);
  margin-left: auto;
}

.thread-edited {
  font-size: 0.68rem;
  color: var(--cc-text-muted);
}

.thread-text {
  font-size: 0.86rem;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--cc-text);
}

.thread-image-wrap {
  margin-bottom: 0.4rem;
}

.thread-image-wrap :deep(.thread-image) {
  max-width: 100%;
  max-height: 220px;
  border-radius: 10px;
  cursor: zoom-in;
  display: block;
}

.thread-actions-row {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  margin-top: 0.35rem;
}

.thread-picker-anchor {
  position: relative;
}

.thread-action-btn {
  border: 1px solid var(--cc-border);
  background: var(--cc-surface);
  color: var(--cc-text-sub);
  font-size: 0.68rem;
  font-weight: 700;
  padding: 0.14rem 0.42rem;
  border-radius: 7px;
  cursor: pointer;
}

.thread-action-danger:hover {
  color: #dc2626;
  border-color: rgba(220, 38, 38, 0.4);
}

.thread-picker-popover {
  position: absolute;
  bottom: calc(100% + 4px);
  left: 0;
  z-index: 30;
  display: flex;
  flex-wrap: wrap;
  gap: 0.15rem;
  padding: 0.25rem;
  border-radius: 10px;
  background: var(--cc-surface);
  border: 1px solid var(--cc-border-strong);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.16);
  max-width: 240px;
}

.thread-emoji-btn {
  border: none;
  background: transparent;
  font-size: 0.95rem;
  padding: 0.18rem 0.3rem;
  border-radius: 6px;
  cursor: pointer;
}

.thread-emoji-btn:hover {
  background: var(--cc-surface-muted);
}

.thread-reactions-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
  margin-top: 0.35rem;
}

.thread-reaction-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.22rem;
  border: 1px solid var(--cc-border-strong);
  background: var(--cc-surface);
  color: var(--cc-text);
  border-radius: 999px;
  padding: 0.12rem 0.48rem;
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
}

.thread-reaction-chip.reacted {
  background: var(--cc-sidebar-active-bg);
  color: var(--cc-sidebar-active-text);
  border-color: var(--cc-focus-border);
}

.thread-delete-confirm {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  margin-top: 0.35rem;
  font-size: 0.74rem;
  color: var(--cc-text);
}

.thread-del-yes {
  border: none;
  background: #dc2626;
  color: #ffffff;
  font-size: 0.7rem;
  font-weight: 700;
  padding: 0.16rem 0.45rem;
  border-radius: 6px;
  cursor: pointer;
}

.thread-del-no {
  border: 1px solid var(--cc-border-strong);
  background: transparent;
  color: var(--cc-text-sub);
  font-size: 0.7rem;
  padding: 0.16rem 0.45rem;
  border-radius: 6px;
  cursor: pointer;
}

.thread-edit-box {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.thread-edit-input {
  background: var(--cc-surface);
  color: var(--cc-text);
  border: 1px solid var(--cc-border-strong);
  border-radius: 9px;
  font-size: 0.84rem;
}

.thread-edit-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.35rem;
}

.thread-mini-ghost {
  border: 1px solid var(--cc-border-strong);
  background: transparent;
  color: var(--cc-text-sub);
  font-size: 0.72rem;
  font-weight: 700;
  padding: 0.22rem 0.5rem;
  border-radius: 7px;
  cursor: pointer;
}

.thread-mini-primary {
  border: none;
  background: var(--cc-accent-bg);
  color: var(--cc-accent-text);
  font-size: 0.72rem;
  font-weight: 800;
  padding: 0.22rem 0.6rem;
  border-radius: 7px;
  cursor: pointer;
}

.thread-inline-err {
  font-size: 0.74rem;
  font-weight: 600;
  color: #dc2626;
}

.thread-composer {
  padding: 0.65rem 0.8rem;
  border-top: 1px solid var(--cc-border);
  background: var(--cc-surface-soft);
  flex-shrink: 0;
}

.thread-img-preview {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  margin-bottom: 0.45rem;
  padding: 0.35rem 0.5rem;
  border-radius: 9px;
  background: var(--cc-surface);
  border: 1px solid var(--cc-border);
}

.thread-preview-thumb {
  width: 32px;
  height: 32px;
  object-fit: cover;
  border-radius: 6px;
}

.thread-preview-name {
  flex: 1;
  font-size: 0.74rem;
  color: var(--cc-text-sub);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.thread-preview-rm {
  border: none;
  background: transparent;
  color: var(--cc-text-muted);
  font-size: 1rem;
  cursor: pointer;
}

.thread-composer-row {
  display: flex;
  align-items: flex-end;
  gap: 0.4rem;
}

.thread-attach-btn {
  border: 1px solid var(--cc-border-strong);
  background: var(--cc-surface);
  color: var(--cc-text-sub);
  font-size: 0.72rem;
  font-weight: 700;
  padding: 0.42rem 0.55rem;
  border-radius: 10px;
  cursor: pointer;
  flex-shrink: 0;
}

.thread-input {
  flex: 1;
  resize: none;
  border-radius: 10px;
  background: var(--cc-surface);
  border: 1px solid var(--cc-border-strong);
  color: var(--cc-text);
  font-size: 0.84rem;
  line-height: 1.45;
  padding: 0.42rem 0.65rem;
}

.thread-input:focus {
  background: var(--cc-surface);
  border-color: var(--cc-focus-border);
  box-shadow: 0 0 0 2px var(--cc-focus-ring);
  color: var(--cc-text);
}

.thread-send-btn {
  border: none;
  border-radius: 10px;
  padding: 0.45rem 0.75rem;
  font-size: 0.78rem;
  font-weight: 800;
  background: var(--cc-accent-bg);
  color: var(--cc-accent-text);
  cursor: pointer;
  flex-shrink: 0;
}

.thread-send-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.thread-lightbox {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: rgba(15, 18, 28, 0.82);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.5rem;
}

.thread-lightbox-close {
  position: absolute;
  top: 1.2rem;
  right: 1.4rem;
  border: none;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.16);
  color: #ffffff;
  font-size: 1.5rem;
  cursor: pointer;
}

.thread-lightbox-img {
  max-width: 92vw;
  max-height: 88vh;
  border-radius: 12px;
}

.thread-image-expired {
  font-size: 0.74rem;
  font-weight: 600;
  color: var(--cc-text-muted);
  padding: 0.35rem 0.55rem;
  border-radius: 8px;
  border: 1px dashed var(--cc-border-strong);
  margin-bottom: 0.3rem;
}

.thread-typing-bar {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.22rem 0.75rem;
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--cc-text-muted);
  background: var(--cc-surface);
  border-top: 1px solid var(--cc-border);
  flex-shrink: 0;
}

.thread-typing-dots {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.thread-typing-dots span {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--cc-text-muted);
  animation: cc-typing-bounce 1.2s infinite ease-in-out;
}

.thread-typing-dots span:nth-child(2) {
  animation-delay: 0.2s;
}

.thread-typing-dots span:nth-child(3) {
  animation-delay: 0.4s;
}
</style>
