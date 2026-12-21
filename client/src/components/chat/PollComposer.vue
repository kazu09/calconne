<template>
  <button class="tool-btn" type="button" :disabled="disabled" @click="dialog?.showModal()">
    集計
  </button>
  <dialog ref="dialog" aria-label="集計を作成" @keydown.stop @keydown.enter.prevent @close="reset">
    <div class="d-grid gap-2">
      <strong>集計を作成</strong>
      <label>質問<input v-model.trim="question" class="form-control" maxlength="200" /></label>
      <label v-for="(_, i) in options" :key="i"
        >選択肢 {{ i + 1 }}<input v-model.trim="options[i]" class="form-control" maxlength="80"
      /></label>
      <div class="d-flex gap-2">
        <button
          type="button"
          class="btn btn-sm btn-outline-secondary"
          :disabled="options.length === 4"
          @click="options.push('')"
        >
          ＋ 選択肢
        </button>
        <button
          type="button"
          class="btn btn-sm btn-outline-secondary"
          :disabled="options.length === 2"
          @click="options.pop()"
        >
          末尾を削除
        </button>
      </div>
      <small
        >回答は匿名で1人1回です。作成者が「集計結果」を押すと締め切り、結果を投稿します。</small
      >
      <div v-if="error" class="text-danger" role="alert">{{ error }}</div>
      <div class="d-flex justify-content-end gap-2">
        <button type="button" class="btn btn-outline-secondary" @click="dialog?.close()">
          キャンセル
        </button>
        <button
          type="button"
          class="btn btn-primary"
          :disabled="
            busy ||
            disabled ||
            !question ||
            options.some((s) => !s) ||
            new Set(options).size !== options.length
          "
          @click="submit"
        >
          投稿
        </button>
      </div>
    </div>
  </dialog>
</template>
<script setup lang="ts">
import { ref } from 'vue';
import type { ActionResult, PollDraft } from '@/types/chat';
const props = defineProps<{
  disabled?: boolean;
  create: (draft: PollDraft) => Promise<ActionResult>;
}>();
const dialog = ref<HTMLDialogElement>();
const question = ref('');
const options = ref(['', '']);
const error = ref('');
const busy = ref(false);
function reset() {
  question.value = '';
  options.value = ['', ''];
  error.value = '';
}
async function submit() {
  busy.value = true;
  const res = await props.create({ question: question.value, options: [...options.value] });
  busy.value = false;
  if (res.ok) dialog.value?.close();
  else error.value = res.error ?? '投稿できませんでした。';
}
</script>
<style scoped>
dialog {
  width: min(92vw, 26rem);
  border: 1px solid var(--cc-border);
  border-radius: 1rem;
  background: var(--cc-surface);
  color: var(--cc-text);
}
dialog::backdrop {
  background: #0006;
}
</style>
