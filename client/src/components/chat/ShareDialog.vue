<template>
  <dialog
    ref="dialog"
    aria-labelledby="share-title"
    @close="sharing.select(null)"
    @cancel="busy && $event.preventDefault()"
  >
    <form v-if="message" class="d-grid gap-3" @submit.prevent="submit">
      <h2 id="share-title" class="h5 mb-0">メッセージを共有</h2>
      <blockquote>
        {{ message.text }}<small v-if="message.imageUrl" class="d-block">画像 1件</small>
      </blockquote>
      <template v-if="!message.poll && message.senderId !== 'anonymous'">
        <div class="btn-group">
          <button
            type="button"
            class="btn btn-sm btn-outline-secondary"
            :class="{ active: !save }"
            :disabled="busy"
            @click="change(false)"
          >
            転送
          </button>
          <button
            type="button"
            class="btn btn-sm btn-outline-secondary"
            :class="{ active: save }"
            :disabled="busy"
            @click="change(true)"
          >
            個人スペースに保存
          </button>
        </div>
        <label v-if="targets.length"
          >{{ save ? '保存先' : '転送先' }}
          <select v-model="destination" class="form-select" :disabled="busy" required>
            <option value="" disabled>選択してください</option>
            <option v-for="item in targets" :key="item.id" :value="item.id">
              {{ item.type }} · {{ item.name }}
            </option>
          </select>
        </label>
        <small v-else>{{
          save ? '保存先の個人スペースを作成してください。' : '転送できるルーム・DMがありません。'
        }}</small>
        <small v-if="targets.length && !save && message.senderId !== userId" class="fw-semibold">
          他の人の投稿をあなたの名前で転送します。転送先の全員に共有してよい内容か確認してください。
        </small>
        <small v-if="targets.length">
          {{
            save
              ? '自分だけが読めるコピーを作成します。'
              : '転送先の参加者は、元の投稿を開けなくても内容を読めます。'
          }}
          元の投稿を編集・削除してもコピーは残ります。画像には保存期限があります。
        </small>
        <button
          v-if="targets.length"
          type="submit"
          class="btn btn-warning"
          :disabled="busy || !destination"
        >
          {{ save ? '保存する' : '転送する' }}
        </button>
      </template>
      <template v-if="sharing.canCopyLink">
        <button type="button" class="btn btn-outline-secondary" :disabled="busy" @click="copyLink">
          投稿リンクをコピー
        </button>
        <small>リンクはこのルームの参加者だけが開けます。</small>
        <input
          v-if="manual"
          readonly
          :value="manual"
          class="form-control"
          @focus="($event.target as HTMLInputElement).select()"
        />
      </template>
      <p v-if="status" role="status" class="mb-0">{{ status }}</p>
      <button
        type="button"
        class="btn btn-sm btn-outline-secondary"
        :disabled="busy"
        @click="dialog?.close()"
      >
        閉じる
      </button>
    </form>
  </dialog>
</template>
<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import type { Sharing } from '@/composables/useMessageSharing';
const props = defineProps<{ sharing: Sharing; userId: string }>();
const message = computed(() => props.sharing.state.selected);
const dialog = ref<HTMLDialogElement>();
const save = ref(false),
  busy = ref(false),
  destination = ref(''),
  status = ref(''),
  manual = ref('');
const targets = computed(() =>
  props.sharing.destinations.filter((d) => (d.type === '個人スペース') === save.value)
);
function change(personal: boolean) {
  save.value = personal;
  destination.value = '';
  status.value = '';
}
async function copyLink() {
  const m = message.value;
  if (!m) return;
  const link = location.origin + location.pathname + '#message/' + m.roomId + '/' + m.id;
  try {
    await navigator.clipboard.writeText(link);
    status.value = 'リンクをコピーしました。';
  } catch {
    manual.value = link;
    status.value = 'リンクを選択してコピーしてください。';
  }
}
async function submit() {
  if (!destination.value || busy.value) return;
  busy.value = true;
  try {
    await props.sharing.send(destination.value, save.value);
  } catch (e) {
    status.value = e instanceof Error ? e.message : '処理できませんでした。';
  } finally {
    busy.value = false;
  }
}
onMounted(() => dialog.value?.showModal());
</script>
<style scoped>
dialog {
  width: min(94vw, 26rem);
  color: var(--cc-text);
  background: var(--cc-surface);
  border: 1px solid var(--cc-border);
  border-radius: 1rem;
  padding: 1.25rem;
}
dialog::backdrop {
  background: #10101866;
}
form {
  grid-template-columns: minmax(0, 1fr);
}
blockquote {
  padding: 0.65rem;
  margin: 0;
  max-height: 22vh;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  border-left: 3px solid var(--cc-border-strong);
  background: var(--cc-surface-soft);
}
small {
  color: var(--cc-text-sub);
}
</style>
