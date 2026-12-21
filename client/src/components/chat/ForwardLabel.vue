<template>
  <div class="forward-label">
    ↪ 転送されたメッセージ
    <button v-if="sharing.state.sources[id]" type="button" @click="sharing.original(id)">
      元の投稿を見る
    </button>
  </div>
</template>
<script setup lang="ts">
import type { Sharing } from '@/composables/useMessageSharing';
defineProps<{ id: string; sharing: Sharing }>();
</script>
<style scoped>
.forward-label {
  font-size: 0.74rem;
  padding-bottom: 0.3rem;
  white-space: normal;
}
button {
  font: inherit;
  color: inherit;
  border: 0;
  background: none;
  text-decoration: underline;
}
</style>
