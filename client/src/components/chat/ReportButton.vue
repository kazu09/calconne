<template>
  <button type="button" class="report-button" @click="open">通報</button>
  <Teleport to="body"
    ><dialog ref="dialog" aria-label="匿名投稿を通報">
      <form @submit.prevent="send">
        <h3 class="fs-6">匿名投稿を通報</h3>
        <p>管理者と監査担当者に内容を送ります。個人情報は書かないでください。</p>
        <label class="w-100"
          >通報理由<textarea v-model.trim="reason" class="form-control" required maxlength="500" />
        </label>
        <div class="mt-3 d-flex gap-2 justify-content-end">
          <button type="button" class="btn btn-sm btn-secondary" @click="dialog?.close()">
            キャンセル
          </button>
          <button class="btn btn-sm btn-warning" :disabled="!reason">通報する</button>
        </div>
      </form>
    </dialog></Teleport
  >
</template>
<script setup lang="ts">
import { ref } from 'vue';
const props = defineProps<{ messageId: string; onReport: (id: string, reason: string) => void }>();
const reason = ref(''),
  dialog = ref<HTMLDialogElement>();
function open() {
  reason.value = '';
  dialog.value?.showModal();
}
function send() {
  if (reason.value) {
    props.onReport(props.messageId, reason.value);
    dialog.value?.close();
  }
}
</script>
<style scoped>
.report-button {
  border: none;
  background: transparent;
  color: inherit;
  font-size: 0.78rem;
}
dialog {
  width: min(92vw, 400px);
  border: 1px solid var(--cc-border);
  border-radius: 1rem;
  background: var(--cc-surface);
  color: var(--cc-text);
  padding: 1.25rem;
}
dialog::backdrop {
  background: #10101866;
}
</style>
