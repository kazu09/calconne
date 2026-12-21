<template>
  <section class="poll d-grid gap-2">
    <small>{{
      card.kind === 'result' ? '集計結果 · 終了' : card.closed ? '集計終了' : '匿名集計 · 1人1回'
    }}</small>
    <strong>{{ card.question }}</strong>
    <template v-if="card.kind === 'result'">
      <div v-for="(option, i) in card.options" :key="i">
        <div class="d-flex justify-content-between gap-2">
          <span>{{ option }}</span
          ><span class="text-nowrap">{{ card.counts[i] }}票 {{ card.percentages[i] }}%</span>
        </div>
        <div class="progress">
          <div class="progress-bar" :style="{ width: card.percentages[i] + '%' }" />
        </div>
      </div>
      <strong>合計 {{ card.total }} 票</strong>
    </template>
    <template v-else>
      <label v-for="(option, i) in card.options" :key="i">
        <input
          v-if="!card.closed && !answered"
          v-model="choice"
          type="radio"
          :value="i"
          :name="messageId"
        />
        {{ option }}
      </label>
      <template v-if="!card.closed">
        <small v-if="answered">回答済み</small>
        <button
          v-else
          class="btn btn-sm btn-primary"
          :disabled="busy || choice === null"
          @click="send(false)"
        >
          回答
        </button>
        <button
          v-if="state.created.includes(messageId)"
          class="btn btn-sm btn-outline-secondary"
          :disabled="busy"
          @click="send(true)"
        >
          集計結果
        </button>
      </template>
    </template>
    <small v-if="error" role="alert">{{ error }}</small>
  </section>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue';
import type { PollCard, PollState, ActionResult } from '@/types/chat';
const props = defineProps<{
  card: PollCard;
  state: PollState;
  messageId: string;
  actions: {
    vote: (id: string, option: number) => Promise<ActionResult>;
    close: (id: string) => Promise<ActionResult>;
  };
}>();
const choice = ref<number | null>(null);
const answered = computed(() => props.state.answered.includes(props.messageId));
const busy = ref(false);
const error = ref('');
async function send(close: boolean) {
  if (close && !window.confirm('回答を締め切って結果を投稿しますか？')) return;
  busy.value = true;
  const result = await (close
    ? props.actions.close(props.messageId)
    : props.actions.vote(props.messageId, choice.value!));
  busy.value = false;
  error.value = result.error ?? '';
}
</script>
<style scoped>
.poll {
  width: min(60vw, 19rem);
  max-width: 100%;
  grid-template-columns: minmax(0, 1fr);
  overflow-wrap: anywhere;
  white-space: normal;
  color: var(--cc-text);
  background: var(--cc-surface);
  padding: 0.65rem;
  border-radius: 0.75rem;
}
.progress {
  height: 0.42rem;
  margin-top: 0.25rem;
}
</style>
