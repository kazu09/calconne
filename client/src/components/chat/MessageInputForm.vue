<template>
  <form
    ref="formWrapRef"
    class="message-box-wrap"
    :class="{ 'is-compact': compact }"
    @submit.prevent="sendMessage"
  >
    <!-- @all / カスタムグループ / @loginId メンション候補ポップアップ -->
    <div
      v-if="mentionCandidates.length > 0"
      class="mention-popup"
      role="listbox"
      aria-label="メンション候補"
    >
      <button
        v-for="(candidate, index) in mentionCandidates"
        :key="candidate.key"
        type="button"
        role="option"
        :aria-selected="index === selectedMentionIndex"
        class="mention-option"
        :class="{ active: index === selectedMentionIndex }"
        @mousedown.prevent="applyMention(candidate.handle)"
      >
        <span
          class="mention-avatar"
          :class="{ 'mention-avatar-group': candidate.kind !== 'user' }"
          :style="candidate.avatarStyle"
        >
          {{ candidate.badge }}
        </span>
        <span class="mention-display">{{ candidate.label }}</span>
        <span class="mention-id">{{ candidate.meta }}</span>
      </button>
    </div>

    <!-- 画像プレビュー -->
    <div v-if="pendingImagePreview" class="image-preview-bar">
      <img :src="pendingImagePreview" alt="添付画像プレビュー" class="preview-thumb" />
      <div class="preview-info">
        <span class="preview-name">{{ pendingImageFile?.name || '貼り付け画像' }}</span>
        <span class="preview-hint"
          >送信するとチャットに添付されます（保存期間経過後に自動削除）</span
        >
      </div>
      <button
        type="button"
        class="preview-remove-btn"
        aria-label="添付画像を取り消す"
        @click="clearPendingImage"
      >
        ×
      </button>
    </div>

    <div v-if="inputError" class="input-error-bar" role="alert">
      <span>{{ inputError }}</span>
      <button type="button" class="input-error-close" @click="inputError = ''">×</button>
    </div>

    <!-- 書式＆画像ツールバー -->
    <div ref="toolbarRef" class="format-toolbar">
      <PollComposer v-if="onCreatePoll" :create="onCreatePoll" :disabled="disabled" />
      <button
        type="button"
        class="tool-btn tool-bold"
        title="太字 (**テキスト**)"
        :disabled="disabled"
        @click="wrapSelection('**', '**', '太字')"
      >
        B
      </button>
      <button
        type="button"
        class="tool-btn tool-italic"
        title="斜体 (*テキスト*)"
        :disabled="disabled"
        @click="wrapSelection('*', '*', '斜体')"
      >
        I
      </button>
      <button
        type="button"
        class="tool-btn tool-strike"
        title="打ち消し線 (~~テキスト~~)"
        :disabled="disabled"
        @click="wrapSelection('~~', '~~', '打ち消し線')"
      >
        S
      </button>

      <!-- 文字色 -->
      <div class="tool-popover-anchor">
        <button
          type="button"
          class="tool-btn"
          :class="{ active: activeToolPopover === 'color' }"
          title="文字色を変更"
          :disabled="disabled"
          @click="toggleToolPopover('color')"
        >
          文字色
        </button>
        <div v-if="activeToolPopover === 'color'" class="tool-popover">
          <p class="tool-popover-title">文字色を選択</p>
          <div class="swatch-row">
            <button
              v-for="c in TEXT_COLOR_PRESETS"
              :key="c.id"
              type="button"
              class="swatch-btn"
              :title="c.label"
              @click="applyTextColor(c.id)"
            >
              <span class="swatch-dot" :style="{ backgroundColor: c.hex }" />
              <span>{{ c.label }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- 背景マーカー色 -->
      <div class="tool-popover-anchor">
        <button
          type="button"
          class="tool-btn"
          :class="{ active: activeToolPopover === 'bg' }"
          title="背景マーカー色を変更"
          :disabled="disabled"
          @click="toggleToolPopover('bg')"
        >
          背景色
        </button>
        <div v-if="activeToolPopover === 'bg'" class="tool-popover">
          <p class="tool-popover-title">背景色を選択</p>
          <div class="swatch-row">
            <button
              v-for="b in BG_COLOR_PRESETS"
              :key="b.id"
              type="button"
              class="swatch-btn"
              :title="b.label"
              @click="applyBgColor(b.id)"
            >
              <span class="swatch-dot" :style="{ backgroundColor: b.hex }" />
              <span>{{ b.label }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- リンク挿入 -->
      <div class="tool-popover-anchor">
        <button
          type="button"
          class="tool-btn"
          :class="{ active: activeToolPopover === 'link' }"
          title="リンクを挿入"
          :disabled="disabled"
          @click="toggleToolPopover('link')"
        >
          リンク
        </button>
        <div v-if="activeToolPopover === 'link'" class="tool-popover link-popover">
          <p class="tool-popover-title">リンクを挿入</p>
          <input
            v-model="linkLabel"
            type="text"
            class="form-control form-control-sm tool-input mb-2"
            placeholder="表示テキスト（省略可）"
          />
          <input
            v-model="linkUrl"
            type="url"
            class="form-control form-control-sm tool-input mb-2"
            placeholder="https://example.com"
            @keydown.enter.prevent="insertLink"
          />
          <button
            type="button"
            class="tool-confirm-btn w-100"
            :disabled="!linkUrl.trim()"
            @click="insertLink"
          >
            挿入
          </button>
        </div>
      </div>

      <span class="toolbar-divider" aria-hidden="true" />

      <button
        type="button"
        class="tool-btn"
        title="引用 (> テキスト)"
        :disabled="disabled"
        @click="applyBlockquote"
      >
        引用
      </button>
      <button
        type="button"
        class="tool-btn tool-mono"
        title="インラインコード (`code`)"
        :disabled="disabled"
        @click="wrapSelection('`', '`', 'code')"
      >
        `code`
      </button>
      <button
        type="button"
        class="tool-btn tool-mono"
        title="コードブロック (``` で囲む)"
        :disabled="disabled"
        @click="applyCodeBlock"
      >
        &lt;/&gt;
      </button>

      <span class="toolbar-divider" aria-hidden="true" />

      <!-- 画像添付 -->
      <button
        type="button"
        class="tool-btn"
        v-if="!anonymous"
        title="画像を添付（PNG/JPEG/GIF/WebP・5MB以内・貼り付けにも対応）"
        :disabled="disabled || uploading"
        @click="triggerImagePicker"
      >
        画像
      </button>
      <input
        ref="fileInputRef"
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        class="d-none"
        @change="handleFileSelect"
      />
    </div>

    <div
      class="message-box d-flex align-items-end"
      :class="compact ? 'px-2 pb-2 pt-1' : 'px-3 pb-3 pt-2'"
    >
      <textarea
        ref="textareaRef"
        v-model="newMessage"
        rows="1"
        :disabled="disabled || uploading"
        class="form-control me-2 message-input"
        :placeholder="placeholderText"
        @input="handleInput"
        @paste="handlePaste"
        @click="updateMentionContext"
        @keyup="updateMentionContext"
        @compositionstart="onCompositionStart"
        @compositionend="onCompositionEnd"
        @keydown="onKeyDown"
      />
      <BButton
        type="submit"
        class="send-button flex-shrink-0"
        :disabled="disabled || uploading || (newMessage.trim() === '' && !pendingImageFile)"
      >
        <span class="send-button-inner">
          <span>{{ uploading ? '送信中' : submitLabel }}</span>
          <svg
            v-if="!uploading"
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M21 3L10 14M21 3L14 21L10 14M21 3L3 10L10 14"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </span>
      </BButton>
    </div>
  </form>
</template>

<script setup lang="ts">
import PollComposer from './PollComposer.vue';
import type { ActionResult, PollDraft } from '@/types/chat';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { BButton } from 'bootstrap-vue-next';
import { ALLOWED_IMAGE_MIME_TYPES, MAX_IMAGE_BYTES, uploadChatImage } from '@/api/uploads';
import type { MentionGroup, RoomParticipantProfile, SendKeyMode } from '@/types/chat';
import { getAvatarStyle } from '@/utils/avatarColors';
import {
  BG_COLOR_PRESETS,
  TEXT_COLOR_PRESETS,
  type BgColorName,
  type TextColorName,
} from '@/utils/richText';

interface MentionCandidate {
  key: string;
  kind: 'all' | 'group' | 'user';
  handle: string;
  label: string;
  meta: string;
  badge: string;
  avatarStyle?: { background: string; color: string };
}

const props = withDefaults(
  defineProps<{
    onCreatePoll?: (draft: PollDraft) => Promise<ActionResult>;
    anonymous?: boolean;
    disableMentions?: boolean;
    disabled?: boolean;
    roomName?: string;
    isDm?: boolean;
    sendKeyMode?: SendKeyMode;
    participants?: RoomParticipantProfile[];
    mentionGroups?: MentionGroup[];
    currentUserId?: string;
    authToken?: string | null;
    compact?: boolean;
    placeholderOverride?: string;
    submitLabel?: string;
  }>(),
  {
    disabled: false,
    roomName: '',
    isDm: false,
    sendKeyMode: 'enter',
    participants: () => [],
    mentionGroups: () => [],
    currentUserId: '',
    authToken: null,
    compact: false,
    placeholderOverride: '',
    submitLabel: '送信',
  }
);

const emit = defineEmits<{
  send: [payload: { text: string; imageUrl?: string }];
  typing: [isTyping: boolean];
}>();

let typingActive = false;
let typingIdleTimer: ReturnType<typeof setTimeout> | null = null;

function notifyTypingState(active: boolean): void {
  if (active) {
    if (!typingActive) {
      typingActive = true;
      emit('typing', true);
    }
    if (typingIdleTimer) {
      clearTimeout(typingIdleTimer);
    }
    typingIdleTimer = setTimeout(() => {
      typingActive = false;
      emit('typing', false);
    }, 2500);
    return;
  }

  if (typingIdleTimer) {
    clearTimeout(typingIdleTimer);
    typingIdleTimer = null;
  }
  if (typingActive) {
    typingActive = false;
    emit('typing', false);
  }
}

const formWrapRef = ref<HTMLElement | null>(null);
const toolbarRef = ref<HTMLElement | null>(null);
const textareaRef = ref<HTMLTextAreaElement | null>(null);
const fileInputRef = ref<HTMLInputElement | null>(null);

const newMessage = ref('');
const composing = ref(false);
const inputError = ref('');

const activeToolPopover = ref<'color' | 'bg' | 'link' | null>(null);
const linkLabel = ref('');
const linkUrl = ref('');

const pendingImageFile = ref<File | null>(null);
const pendingImagePreview = ref<string | null>(null);
const uploading = ref(false);

const mentionQuery = ref<string | null>(null);
const mentionStartIndex = ref(-1);
const selectedMentionIndex = ref(0);

const placeholderText = computed(() => {
  if (props.disabled) {
    return 'サーバーに接続しています...';
  }
  if (props.placeholderOverride) {
    return props.placeholderOverride;
  }
  const keyHint = props.sendKeyMode === 'mod-enter' ? 'Ctrl/Cmd+Enterで送信' : 'Shift+Enterで改行';
  if (props.isDm) {
    return `${props.roomName} さんにメッセージを送信...（${keyHint} / @でメンション）`;
  }
  return `${props.roomName} にメッセージを送信...（${keyHint} / @でメンション）`;
});

const mentionCandidates = computed<MentionCandidate[]>(() => {
  if (props.disableMentions || mentionQuery.value === null) {
    return [];
  }
  const q = mentionQuery.value.toLowerCase();
  const list: MentionCandidate[] = [];

  if (!props.isDm) {
    if (q === '' || 'all'.includes(q) || '全員'.includes(q)) {
      list.push({
        key: 'all',
        kind: 'all',
        handle: 'all',
        label: '全員',
        meta: `@all · ${props.participants.length}人`,
        badge: '全',
      });
    }

    for (const group of props.mentionGroups) {
      if (q === '' || group.handle.toLowerCase().includes(q)) {
        list.push({
          key: `group:${group.id}`,
          kind: 'group',
          handle: group.handle,
          label: group.handle,
          meta: `@${group.handle} · ${group.memberIds.length}人`,
          badge: group.handle.slice(0, 1).toUpperCase() || '@',
        });
      }
    }
  }

  for (const p of props.participants) {
    if (p.id === props.currentUserId) {
      continue;
    }
    if (
      q === '' ||
      p.loginId.toLowerCase().includes(q) ||
      p.displayName.toLowerCase().includes(q)
    ) {
      list.push({
        key: `user:${p.id}`,
        kind: 'user',
        handle: p.loginId,
        label: p.displayName,
        meta: `@${p.loginId}`,
        badge: p.displayName.slice(0, 1) || '?',
        avatarStyle: getAvatarStyle(p.avatarColor),
      });
    }
  }

  return list.slice(0, 8);
});

watch(mentionCandidates, () => {
  selectedMentionIndex.value = 0;
});

function adjustHeight(): void {
  const el = textareaRef.value;
  if (!el) {
    return;
  }
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
}

async function wrapSelection(prefix: string, suffix: string, fallbackText: string): Promise<void> {
  const el = textareaRef.value;
  if (!el) {
    newMessage.value += `${prefix}${fallbackText}${suffix}`;
    return;
  }
  const start = el.selectionStart ?? newMessage.value.length;
  const end = el.selectionEnd ?? newMessage.value.length;
  const selected = newMessage.value.slice(start, end);
  const inner = selected || fallbackText;
  const before = newMessage.value.slice(0, start);
  const after = newMessage.value.slice(end);
  newMessage.value = `${before}${prefix}${inner}${suffix}${after}`;

  await nextTick();
  el.focus();
  const selStart = before.length + prefix.length;
  const selEnd = selStart + inner.length;
  el.setSelectionRange(selStart, selEnd);
  adjustHeight();
}

function toggleToolPopover(kind: 'color' | 'bg' | 'link'): void {
  if (activeToolPopover.value === kind) {
    activeToolPopover.value = null;
    return;
  }
  activeToolPopover.value = kind;
  if (kind === 'link') {
    const el = textareaRef.value;
    if (el && el.selectionStart !== el.selectionEnd) {
      linkLabel.value = newMessage.value.slice(el.selectionStart, el.selectionEnd);
    } else {
      linkLabel.value = '';
    }
    linkUrl.value = '';
  }
}

async function applyBlockquote(): Promise<void> {
  activeToolPopover.value = null;
  const el = textareaRef.value;
  if (!el) {
    newMessage.value += `${newMessage.value && !newMessage.value.endsWith('\n') ? '\n' : ''}> 引用テキスト`;
    return;
  }
  const start = el.selectionStart ?? newMessage.value.length;
  const end = el.selectionEnd ?? newMessage.value.length;
  const before = newMessage.value.slice(0, start);
  const selected = newMessage.value.slice(start, end);
  const after = newMessage.value.slice(end);
  const needsLeadingNewline = before.length > 0 && !before.endsWith('\n');
  const quoted = (selected || '引用テキスト')
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');
  const inserted = `${needsLeadingNewline ? '\n' : ''}${quoted}`;
  newMessage.value = `${before}${inserted}${after}`;

  await nextTick();
  el.focus();
  const selStart = before.length + (needsLeadingNewline ? 3 : 2);
  const selEnd = before.length + inserted.length;
  el.setSelectionRange(selStart, selEnd);
  adjustHeight();
}

async function applyCodeBlock(): Promise<void> {
  activeToolPopover.value = null;
  const el = textareaRef.value;
  const start = el?.selectionStart ?? newMessage.value.length;
  const end = el?.selectionEnd ?? newMessage.value.length;
  const before = newMessage.value.slice(0, start);
  const selected = newMessage.value.slice(start, end);
  const after = newMessage.value.slice(end);
  const inner = selected || 'console.log("hello");';
  const lead = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
  const trail = after.length > 0 && !after.startsWith('\n') ? '\n' : '';
  const openFence = '```\n';
  const closeFence = '\n```';
  const inserted = `${lead}${openFence}${inner}${closeFence}${trail}`;
  newMessage.value = `${before}${inserted}${after}`;

  await nextTick();
  if (el) {
    el.focus();
    const selStart = before.length + lead.length + openFence.length;
    const selEnd = selStart + inner.length;
    el.setSelectionRange(selStart, selEnd);
    adjustHeight();
  }
}

function applyTextColor(color: TextColorName): void {
  activeToolPopover.value = null;
  void wrapSelection(`{c:${color}}`, '{/c}', 'テキスト');
}

function applyBgColor(bg: BgColorName): void {
  activeToolPopover.value = null;
  void wrapSelection(`{bg:${bg}}`, '{/bg}', 'テキスト');
}

async function insertLink(): Promise<void> {
  const rawUrl = linkUrl.value.trim();
  if (!rawUrl) {
    return;
  }
  const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
  const label = linkLabel.value.trim();
  const snippet = label ? `[${label}](${url})` : url;

  const el = textareaRef.value;
  const start = el?.selectionStart ?? newMessage.value.length;
  const end = el?.selectionEnd ?? newMessage.value.length;
  newMessage.value = `${newMessage.value.slice(0, start)}${snippet}${newMessage.value.slice(end)}`;
  activeToolPopover.value = null;
  linkLabel.value = '';
  linkUrl.value = '';

  await nextTick();
  if (el) {
    const nextPos = start + snippet.length;
    el.focus();
    el.setSelectionRange(nextPos, nextPos);
  }
  adjustHeight();
}

function triggerImagePicker(): void {
  activeToolPopover.value = null;
  fileInputRef.value?.click();
}

function setPendingImage(file: File): void {
  if (props.anonymous) {
    inputError.value = '匿名チャンネルでは画像を添付できません。';
    return;
  }
  inputError.value = '';
  if (!(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
    inputError.value = '対応している画像形式は PNG / JPEG / GIF / WebP のみです。';
    return;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    inputError.value = '画像は 5MB 以内にしてください。';
    return;
  }
  clearPendingImage();
  pendingImageFile.value = file;
  pendingImagePreview.value = URL.createObjectURL(file);
}

function clearPendingImage(): void {
  if (pendingImagePreview.value) {
    URL.revokeObjectURL(pendingImagePreview.value);
  }
  pendingImageFile.value = null;
  pendingImagePreview.value = null;
  if (fileInputRef.value) {
    fileInputRef.value.value = '';
  }
}

function handleFileSelect(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) {
    setPendingImage(file);
  }
}

function handlePaste(event: ClipboardEvent): void {
  const items = event.clipboardData?.items;
  if (!items) {
    return;
  }
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        event.preventDefault();
        setPendingImage(file);
        return;
      }
    }
  }
}

function updateMentionContext(): void {
  const el = textareaRef.value;
  if (!el) {
    mentionQuery.value = null;
    mentionStartIndex.value = -1;
    return;
  }
  const cursor = el.selectionStart ?? newMessage.value.length;
  const beforeCursor = newMessage.value.slice(0, cursor);
  const match = beforeCursor.match(/(?:^|\s)@([a-zA-Z0-9_-]*)$/);
  if (!match) {
    mentionQuery.value = null;
    mentionStartIndex.value = -1;
    return;
  }
  const atOffset = beforeCursor.lastIndexOf('@');
  mentionStartIndex.value = atOffset;
  mentionQuery.value = match[1] ?? '';
}

function handleInput(): void {
  adjustHeight();
  updateMentionContext();
  notifyTypingState(newMessage.value.trim().length > 0);
}

async function applyMention(handle: string): Promise<void> {
  const el = textareaRef.value;
  if (!el || mentionStartIndex.value < 0) {
    return;
  }
  const cursor = el.selectionStart ?? newMessage.value.length;
  const before = newMessage.value.slice(0, mentionStartIndex.value);
  const after = newMessage.value.slice(cursor);
  const inserted = `@${handle} `;
  newMessage.value = `${before}${inserted}${after}`;
  mentionQuery.value = null;
  mentionStartIndex.value = -1;

  await nextTick();
  const nextCursor = before.length + inserted.length;
  el.focus();
  el.setSelectionRange(nextCursor, nextCursor);
  adjustHeight();
}

function onCompositionStart(): void {
  composing.value = true;
}

function onCompositionEnd(): void {
  composing.value = false;
  updateMentionContext();
}

function onKeyDown(event: KeyboardEvent): void {
  if (composing.value || event.isComposing) {
    return;
  }

  if (mentionCandidates.value.length > 0) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      selectedMentionIndex.value =
        (selectedMentionIndex.value + 1) % mentionCandidates.value.length;
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      selectedMentionIndex.value =
        (selectedMentionIndex.value - 1 + mentionCandidates.value.length) %
        mentionCandidates.value.length;
      return;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      const chosen = mentionCandidates.value[selectedMentionIndex.value];
      if (chosen) {
        void applyMention(chosen.handle);
      }
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      mentionQuery.value = null;
      mentionStartIndex.value = -1;
      return;
    }
  }

  if (event.key !== 'Enter') {
    return;
  }
  if (props.sendKeyMode === 'mod-enter') {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      void sendMessage();
    }
    return;
  }
  if (event.shiftKey) {
    return;
  }
  event.preventDefault();
  void sendMessage();
}

async function sendMessage(): Promise<void> {
  if (props.disabled || uploading.value) {
    return;
  }
  const trimmed = newMessage.value.trim();
  const imageFile = pendingImageFile.value;
  if (!trimmed && !imageFile) {
    return;
  }

  inputError.value = '';
  let uploadedImageUrl: string | undefined;

  if (imageFile) {
    if (!props.authToken) {
      inputError.value = '認証情報が見つかりません。再ログインしてください。';
      return;
    }
    uploading.value = true;
    try {
      uploadedImageUrl = await uploadChatImage(imageFile, props.authToken);
    } catch (error) {
      inputError.value =
        error instanceof Error ? error.message : '画像のアップロードに失敗しました。';
      return;
    } finally {
      uploading.value = false;
    }
  }

  notifyTypingState(false);
  emit('send', { text: trimmed, imageUrl: uploadedImageUrl });
  newMessage.value = '';
  clearPendingImage();
  activeToolPopover.value = null;
  mentionQuery.value = null;
  mentionStartIndex.value = -1;
  await nextTick();
  adjustHeight();
}

function handleDocumentPointerDown(event: PointerEvent): void {
  const target = event.target as Node | null;
  if (!target) {
    return;
  }
  if (mentionQuery.value !== null && !formWrapRef.value?.contains(target)) {
    mentionQuery.value = null;
    mentionStartIndex.value = -1;
  }
  if (activeToolPopover.value !== null && !toolbarRef.value?.contains(target)) {
    activeToolPopover.value = null;
  }
}

function handleDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && activeToolPopover.value !== null) {
    event.preventDefault();
    activeToolPopover.value = null;
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', handleDocumentPointerDown);
  document.addEventListener('keydown', handleDocumentKeyDown);
});

onBeforeUnmount(() => {
  notifyTypingState(false);
  document.removeEventListener('pointerdown', handleDocumentPointerDown);
  document.removeEventListener('keydown', handleDocumentKeyDown);
  clearPendingImage();
});
</script>

<style scoped>
.message-box-wrap {
  position: relative;
  flex-shrink: 0;
  border-top: 1px solid var(--cc-border);
  background-color: var(--cc-surface);
}

.mention-popup {
  position: absolute;
  left: 1rem;
  right: 7.5rem;
  bottom: calc(100% + 4px);
  z-index: 30;
  background: var(--cc-surface);
  border: 1px solid var(--cc-border-strong);
  border-radius: 14px;
  padding: 0.35rem;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.16);
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}

.mention-option {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  width: 100%;
  border: none;
  background: transparent;
  color: var(--cc-text);
  padding: 0.42rem 0.6rem;
  border-radius: 10px;
  text-align: left;
  font-size: 0.85rem;
  cursor: pointer;
}

.mention-option:hover,
.mention-option.active {
  background: var(--cc-sidebar-active-bg);
}

.mention-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  font-size: 0.72rem;
  font-weight: 800;
  flex-shrink: 0;
}

.mention-avatar-group {
  background: var(--cc-accent-bg);
  color: var(--cc-accent-text);
}

.mention-display {
  font-weight: 700;
}

.mention-id {
  font-size: 0.76rem;
  color: var(--cc-text-muted);
  margin-left: auto;
}

.image-preview-bar {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.55rem 1rem 0.25rem;
}

.preview-thumb {
  width: 52px;
  height: 52px;
  border-radius: 10px;
  object-fit: cover;
  border: 1px solid var(--cc-border-strong);
}

.preview-info {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.preview-name {
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--cc-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preview-hint {
  font-size: 0.72rem;
  color: var(--cc-text-muted);
}

.preview-remove-btn {
  border: none;
  background: var(--cc-surface-muted);
  color: var(--cc-text);
  width: 26px;
  height: 26px;
  border-radius: 50%;
  font-size: 1rem;
  line-height: 1;
  cursor: pointer;
}

.input-error-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.4rem 1rem;
  font-size: 0.78rem;
  font-weight: 600;
  color: #991b1b;
  background: #fee2e2;
}

.input-error-close {
  border: none;
  background: transparent;
  color: inherit;
  font-weight: 700;
  cursor: pointer;
}

.format-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.3rem;
  padding: 0.45rem 1rem 0.1rem;
}

.tool-popover-anchor {
  position: relative;
}

.tool-btn {
  border: 1px solid transparent;
  background: transparent;
  color: var(--cc-text-sub);
  font-size: 0.78rem;
  font-weight: 700;
  padding: 0.2rem 0.5rem;
  border-radius: 8px;
  cursor: pointer;
  transition:
    background 0.15s ease,
    color 0.15s ease,
    border-color 0.15s ease;
}

.tool-btn:hover:not(:disabled),
.tool-btn.active {
  background: var(--cc-sidebar-hover-bg);
  border-color: var(--cc-border-strong);
  color: var(--cc-text);
}

.tool-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.tool-bold {
  font-weight: 900;
}

.tool-italic {
  font-style: italic;
}

.tool-strike {
  text-decoration: line-through;
}

.tool-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.is-compact .format-toolbar {
  padding: 0.35rem 0.6rem 0.1rem;
  gap: 0.18rem;
}

.is-compact .tool-btn {
  font-size: 0.72rem;
  padding: 0.16rem 0.36rem;
}

.is-compact .toolbar-divider {
  margin: 0 0.12rem;
}

.is-compact .tool-popover-anchor {
  position: static;
}

.is-compact .tool-popover,
.is-compact .link-popover {
  left: 0.6rem;
  right: 0.6rem;
  width: auto;
  min-width: 0;
}

.is-compact .mention-popup {
  left: 0.6rem;
  right: 0.6rem;
}

.is-compact .image-preview-bar {
  padding: 0.4rem 0.65rem 0.15rem;
}

.toolbar-divider {
  width: 1px;
  height: 16px;
  background: var(--cc-border-strong);
  margin: 0 0.2rem;
}

.tool-popover {
  position: absolute;
  left: 0;
  bottom: calc(100% + 6px);
  z-index: 35;
  min-width: 210px;
  background: var(--cc-surface);
  border: 1px solid var(--cc-border-strong);
  border-radius: 12px;
  padding: 0.6rem;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.18);
}

.link-popover {
  width: 260px;
}

.tool-popover-title {
  margin: 0 0 0.4rem;
  font-size: 0.74rem;
  font-weight: 800;
  color: var(--cc-text-muted);
}

.swatch-row {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0.3rem;
}

.swatch-btn {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  border: 1px solid var(--cc-border);
  background: var(--cc-surface-soft);
  color: var(--cc-text);
  font-size: 0.76rem;
  font-weight: 600;
  padding: 0.3rem 0.45rem;
  border-radius: 8px;
  cursor: pointer;
}

.swatch-btn:hover {
  border-color: var(--cc-focus-border);
  background: var(--cc-sidebar-hover-bg);
}

.swatch-dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 1px solid rgba(0, 0, 0, 0.14);
  flex-shrink: 0;
}

.tool-input {
  border-radius: 9px;
  border: 1px solid var(--cc-border-strong);
  background: var(--cc-surface-soft);
  color: var(--cc-text);
  font-size: 0.82rem;
}

.tool-confirm-btn {
  border: none;
  border-radius: 9px;
  padding: 0.34rem 0.65rem;
  font-size: 0.78rem;
  font-weight: 800;
  background: var(--cc-accent-bg);
  color: var(--cc-accent-text);
  cursor: pointer;
}

.tool-confirm-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.message-box {
  background-color: var(--cc-surface);
}

.message-input {
  border-radius: 16px;
  padding: 0.6rem 1rem;
  line-height: 1.5;
  max-height: 150px;
  resize: none;
  overflow-y: auto;
  background-color: var(--cc-surface-soft);
  border: 1px solid var(--cc-border);
  color: var(--cc-text);
  transition:
    border-color 0.18s ease,
    box-shadow 0.18s ease,
    background-color 0.18s ease;
}

.message-input::placeholder {
  color: var(--cc-text-muted);
}

.message-input:focus {
  background-color: var(--cc-surface);
  border-color: var(--cc-focus-border);
  box-shadow: 0 0 0 3px var(--cc-focus-ring);
  color: var(--cc-text);
}

.send-button {
  min-width: 96px;
  padding: 0.6rem 1.25rem;
  border-radius: 16px;
  border: none;
  background: var(--cc-accent-bg);
  color: var(--cc-accent-text);
  font-weight: 700;
  box-shadow: 0 4px 12px var(--cc-accent-shadow);
  transition:
    transform 0.15s ease,
    box-shadow 0.18s ease,
    opacity 0.18s ease;
}

.send-button-inner {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
}

.send-button:hover:not(:disabled),
.send-button:focus:not(:disabled) {
  background: var(--cc-accent-bg-hover);
  color: var(--cc-accent-text);
  transform: translateY(-1px);
  box-shadow: 0 6px 16px var(--cc-accent-shadow);
}

.send-button:disabled {
  background: var(--cc-surface-muted);
  color: var(--cc-text-muted);
  box-shadow: none;
  opacity: 0.85;
}
</style>
