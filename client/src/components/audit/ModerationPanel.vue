<template>
  <section class="moderation">
    <h3 class="fs-6">参加中の匿名チャンネルの通報</h3>
    <button type="button" class="btn btn-sm btn-outline-secondary" @click="load">更新</button>
    <p v-if="!reports.length" class="mt-2">通報はありません。</p>
    <article v-for="item in reports" :key="item.id" class="py-2 border-bottom">
      <strong>{{ item.roomName }} · {{ new Date(item.createdAt).toLocaleString() }}</strong>
      <p>{{ item.text || '画像投稿' }}</p>
      <p>通報理由　{{ item.reason }}</p>
      <span v-if="item.deleted">削除済み</span>
      <button
        v-else
        type="button"
        class="btn btn-sm btn-outline-danger"
        @click="remove(item.messageId)"
      >
        投稿を削除
      </button>
    </article>
    <h3 class="mt-4 fs-6">監査パスワードの復旧</h3>
    <p>監査担当者にのみ渡してください。再発行すると以前のコードは無効になります。</p>
    <button type="button" class="btn btn-sm btn-outline-secondary" @click="issue">
      リカバリーコードを発行
    </button>
    <p v-if="code">
      <code>{{ code }}</code
      >（10分間・1回限り）
    </p>
    <p role="status">{{ error }}</p>
  </section>
</template>
<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { auditRequest } from '@/api/audit';
import type { ActionResult, ReportSummary } from '@/types/chat';
const props = defineProps<{
  token: string;
  onDeleteMessage: (id: string) => Promise<ActionResult>;
}>();
const reports = ref<ReportSummary[]>([]),
  code = ref(''),
  error = ref('');
async function run(fn: () => Promise<void>) {
  error.value = '';
  try {
    await fn();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '操作に失敗しました。';
  }
}
function load() {
  return run(async () => {
    reports.value = await auditRequest('admin/reports', props.token);
  });
}
function issue() {
  if (confirm('監査用の復旧コードを発行しますか？'))
    return run(async () => {
      code.value = '';
      code.value = (await auditRequest<{ code: string }>('admin/recovery', props.token, {})).code;
    });
}
function remove(id: string) {
  if (confirm('この投稿とスレッドの返信を削除しますか？'))
    return run(async () => {
      const result = await props.onDeleteMessage(id);
      if (result.ok) await load();
      else error.value = result.error ?? '削除できません。';
    });
}
onMounted(load);
</script>
<style scoped>
.moderation {
  min-height: 0;
  overflow: auto;
  padding: 1rem;
  color: var(--cc-text);
  overflow-wrap: anywhere;
}
.moderation p {
  margin: 0.4rem 0;
}
</style>
