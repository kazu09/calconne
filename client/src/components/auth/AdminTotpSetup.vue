<template>
  <main class="setup-page">
    <form class="setup-card" role="dialog" aria-labelledby="setup-title" @submit.prevent="submit">
      <h1 id="setup-title" class="h5 fw-bold">管理者の二段階認証を設定</h1>
      <p>チャットと管理者機能を使うには、認証アプリの登録が必要です。</p>
      <template v-if="setup">
        <p>認証アプリで次のQRコードを読み取ってください。</p>
        <img
          class="d-block mx-auto img-fluid"
          :src="setup.qrDataUrl"
          alt="二段階認証の登録用QRコード"
        />
        <details>
          <summary>同じ端末で設定する場合</summary>
          <p>認証アプリで時間ベースの手動登録を選び、このキーを入力してください。</p>
          <code>{{ setup.secret }}</code>
        </details>
        <small>QRコードと登録キーは他の人に見せないでください。</small>
        <label class="w-100"
          >認証アプリの6桁コード
          <input
            v-model.trim="code"
            class="form-control mt-1"
            inputmode="numeric"
            autocomplete="one-time-code"
            pattern="[0-9]{6}"
            maxlength="6"
            required
          />
        </label>
        <button class="btn btn-warning" :disabled="busy || code.length !== 6">設定を完了</button>
      </template>
      <button v-else type="button" class="btn btn-warning" :disabled="busy" @click="load">
        {{ busy ? 'QRコードを準備中…' : 'QRコードを再取得' }}
      </button>
      <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
      <button type="button" class="btn btn-outline-secondary" @click="emit('logout')">
        ログアウト
      </button>
    </form>
  </main>
</template>
<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { setupTotp, enableTotp, type TotpSetupResponse } from '@/api/auth';
import type { AuthUser } from '@/types/chat';
const props = defineProps<{ token: string }>();
const emit = defineEmits<{ completed: [user: AuthUser]; logout: [] }>();
const setup = ref<TotpSetupResponse>();
const code = ref('');
const busy = ref(false);
const error = ref('');
async function run(action: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await action();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '通信に失敗しました。';
  } finally {
    busy.value = false;
  }
}
function load() {
  return run(async () => {
    setup.value = await setupTotp(props.token);
  });
}
function submit() {
  if (setup.value)
    return run(async () => {
      emit('completed', await enableTotp({ token: props.token, code: code.value }));
    });
}
onMounted(load);
</script>
<style scoped>
.setup-page {
  display: grid;
  place-items: center;
  height: 100dvh;
  overflow: auto;
  padding: 1rem;
  background: var(--cc-bg);
}
.setup-card {
  width: min(100%, 26rem);
  min-width: 0;
  display: grid;
  gap: 0.9rem;
  background: var(--cc-surface);
  color: var(--cc-text);
  padding: 1.4rem;
  border: 1px solid var(--cc-border);
  border-radius: 1rem;
  overflow-wrap: anywhere;
}
.setup-card p {
  margin: 0;
}
.setup-card details,
.setup-card small {
  font-size: 0.85rem;
  color: var(--cc-text-sub);
}
</style>
