<template>
  <div class="history">
    <div ref="list" class="history-scroll" @scroll="onScroll">
      <div ref="content" :class="thread ? 'reply-content' : 'chat-content'">
        <slot name="header" />
        <div class="edge" v-if="history.state.hasOlder || count">
          <button
            v-if="history.state.hasOlder"
            type="button"
            :disabled="!!history.state.busy"
            @click="older"
          >
            <span v-if="history.state.busy === 'older'" class="spinner-border spinner-border-sm" />
            過去のメッセージを読み込む
          </button>
          <span v-else>これが最初のメッセージです</span>
        </div>
        <slot />
        <div v-if="history.state.hasNewer" class="edge">
          <button type="button" :disabled="!!history.state.busy" @click="history.load('newer')">
            {{ history.state.busy === 'newer' ? '読み込み中…' : '新しいメッセージを読み込む' }}
          </button>
        </div>
      </div>
    </div>
    <p class="history-error" v-if="history.state.error" role="alert">
      {{ history.state.error }}
      <button
        type="button"
        class="btn-close"
        aria-label="閉じる"
        @click="history.clearError()"
      ></button>
    </p>
    <button v-if="away || history.state.hasNewer" type="button" class="latest" @click="latest">
      ↓ 最新へ<span v-if="pending" aria-live="polite"> · 新着 {{ pending }}件</span>
    </button>
  </div>
</template>
<script setup lang="ts">
import { ref, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import type { Timeline } from '@/composables/useHistory';
const props = defineProps<{ history: Timeline; count: number; thread?: boolean }>();
const list = ref<HTMLElement>(),
  content = ref<HTMLElement>();
const away = ref(false),
  pending = ref(0);
let observer: ResizeObserver | undefined;
let lastTop = 0;
function bottom() {
  const el = list.value;
  if (!el) return;
  el.scrollTop = el.scrollHeight;
  lastTop = el.scrollTop;
  away.value = false;
  pending.value = 0;
}
function position() {
  const el = list.value;
  if (!el) return;
  const id = props.history.state.focus;
  const target = id
    ? el.querySelector<HTMLElement>('[data-history-id="' + CSS.escape(id) + '"]')
    : null;
  pending.value = 0;
  if (!target) {
    bottom();
    return;
  }
  el.scrollTop +=
    target.getBoundingClientRect().top -
    el.getBoundingClientRect().top -
    (el.clientHeight - target.offsetHeight) / 2;
  lastTop = el.scrollTop;
  away.value = el.scrollHeight - el.clientHeight - lastTop > 40;
  target.animate([{ backgroundColor: '#ffc83d77' }, { backgroundColor: 'transparent' }], {
    duration: 2200,
  });
}
async function latest() {
  if (props.history.state.hasNewer) await props.history.load('latest');
  else bottom();
}
async function older() {
  const el = list.value;
  if (!el || props.history.state.busy) return;
  const anchor = el.querySelector<HTMLElement>('[data-history-id]');
  let y: number | undefined;
  // 通信中もスクロールできるため、描画が変わる直前に位置を記録する。
  const page = await props.history.load('older', undefined, () => {
    y = anchor?.getBoundingClientRect().top;
  });
  await nextTick();
  if (page && anchor?.isConnected && y !== undefined) {
    el.scrollTop += anchor.getBoundingClientRect().top - y;
    lastTop = el.scrollTop;
  }
}
function onScroll() {
  const el = list.value;
  if (!el) return;
  const top = el.scrollTop;
  const gap = el.scrollHeight - el.clientHeight - top;
  const goingUp = top < lastTop;
  const goingDown = top > lastTop;
  lastTop = top;
  away.value = gap > 40;
  const state = props.history.state;
  if (!away.value && !state.hasNewer) pending.value = 0;
  if (state.busy || state.error) return;
  if (goingUp && top < 72 && state.hasOlder) void older();
  else if (goingDown && gap < 72 && state.hasNewer) void props.history.load('newer');
}
watch(() => props.history.state.revision, position, { flush: 'post' });
watch(
  () => props.history.state.incoming,
  (n, old) => {
    if (n <= old) return;
    if (away.value || props.history.state.hasNewer) pending.value += n - old;
    else void nextTick(bottom);
  }
);
onMounted(() => {
  position();
  // 遅れて表示される画像に合わせ、最下部を読んでいる時だけ追従する。
  observer = new ResizeObserver(() => {
    if (!away.value && !props.history.state.hasNewer && !props.history.state.busy) bottom();
  });
  if (content.value) observer.observe(content.value);
});
onBeforeUnmount(() => observer?.disconnect());
</script>
<style scoped>
.history {
  position: relative;
  flex: 1;
  min-height: 0;
  min-width: 0;
}
.history-scroll {
  height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.chat-content {
  padding: 1rem 1.5rem;
  min-height: 100%;
}
.reply-content {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 0.9rem;
}
.edge {
  text-align: center;
  font-size: 0.78rem;
  color: var(--cc-text-muted);
  margin: 0.4rem auto 1rem;
}
.edge button,
.latest {
  border: 1px solid var(--cc-border);
  background: var(--cc-surface);
  color: var(--cc-text);
  border-radius: 2rem;
  padding: 0.35rem 0.85rem;
}
.latest {
  position: absolute;
  bottom: 0.8rem;
  right: 1rem;
  font-size: 0.85rem;
  z-index: 4;
  box-shadow: 0 3px 14px #0002;
  font-weight: 600;
}
.history-error {
  position: absolute;
  left: 0.6rem;
  top: 0.3rem;
  color: var(--cc-text);
  background: var(--cc-surface);
  font-size: 0.8rem;
}
@media (max-width: 600px) {
  .chat-content {
    padding: 0.6rem;
  }
}
</style>
