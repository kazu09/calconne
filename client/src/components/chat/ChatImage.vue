<template>
  <img
    v-if="blobUrl"
    :src="blobUrl"
    :alt="alt"
    :class="imgClass"
    loading="lazy"
    @click="emit('open-lightbox', blobUrl)"
  />
  <div v-else-if="failed" class="chat-img-fallback">
    画像を読み込めませんでした
  </div>
  <div v-else class="chat-img-loading">
    画像を読み込み中...
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { fetchProtectedImageBlobUrl } from '@/api/uploads';

const props = withDefaults(
  defineProps<{
    imageUrl: string;
    authToken: string | null;
    alt?: string;
    imgClass?: string;
  }>(),
  {
    alt: '添付画像',
    imgClass: '',
  }
);

const emit = defineEmits<{
  'open-lightbox': [blobUrl: string];
}>();

const blobUrl = ref<string | null>(null);
const failed = ref(false);

watch(
  () => [props.imageUrl, props.authToken] as const,
  async ([url, token], _prev, onCleanup) => {
    let cancelled = false;
    onCleanup(() => {
      cancelled = true;
    });

    blobUrl.value = null;
    failed.value = false;

    if (!url || !token) {
      failed.value = true;
      return;
    }

    try {
      const resolved = await fetchProtectedImageBlobUrl(url, token);
      if (!cancelled) {
        blobUrl.value = resolved;
      }
    } catch {
      if (!cancelled) {
        failed.value = true;
      }
    }
  },
  { immediate: true }
);
</script>

<style scoped>
.chat-img-loading,
.chat-img-fallback {
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--cc-text-muted);
  padding: 0.45rem 0.7rem;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.05);
  border: 1px dashed var(--cc-border-strong);
}
</style>
