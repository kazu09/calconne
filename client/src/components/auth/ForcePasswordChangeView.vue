<template>
  <div class="force-pw-page">
    <div class="force-pw-card">
      <div class="force-pw-badge">初回・再設定ログイン</div>
      <h1 class="force-pw-title">仮パスワードを変更してください</h1>
      <p class="force-pw-desc">
        <strong>{{ user.displayName }} (@{{ user.loginId }})</strong>
        さんのアカウントには仮パスワードが設定されています。安全のため、ご自身の新しいパスワードを設定してからチャットをご利用ください。
      </p>

      <form class="force-pw-form" @submit.prevent="handleSubmit">
        <div class="form-group">
          <label for="forceCurrentPw" class="form-label"
            >仮パスワード（先ほどログインしたパスワード）</label
          >
          <input
            id="forceCurrentPw"
            v-model="currentPassword"
            type="password"
            autocomplete="current-password"
            required
            class="form-control force-input"
          />
        </div>

        <div class="form-group">
          <label for="forceNewPw" class="form-label">新しいパスワード（12文字以上）</label>
          <input
            id="forceNewPw"
            v-model="newPassword"
            type="password"
            autocomplete="new-password"
            required
            minlength="12"
            class="form-control force-input"
            placeholder="12文字以上"
          />
        </div>

        <div class="form-group">
          <label for="forceConfirmPw" class="form-label">新しいパスワード（確認）</label>
          <input
            id="forceConfirmPw"
            v-model="confirmPassword"
            type="password"
            autocomplete="new-password"
            required
            minlength="12"
            class="form-control force-input"
            placeholder="もう一度入力"
          />
        </div>

        <div v-if="errorMessage" class="force-error" role="alert">
          {{ errorMessage }}
        </div>

        <button type="submit" class="force-submit" :disabled="submitting">
          {{ submitting ? '変更中...' : 'パスワードを変更してチャットを開始' }}
        </button>

        <button type="button" class="force-logout-btn" @click="emit('logout')">ログアウト</button>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { changeAccountPassword } from '@/api/auth';
import type { AuthUser } from '@/types/chat';

const props = defineProps<{
  user: AuthUser;
  authToken: string;
}>();

const emit = defineEmits<{
  completed: [user: AuthUser];
  logout: [];
}>();

const currentPassword = ref('');
const newPassword = ref('');
const confirmPassword = ref('');
const submitting = ref(false);
const errorMessage = ref('');

async function handleSubmit(): Promise<void> {
  errorMessage.value = '';
  if (newPassword.value !== confirmPassword.value) {
    errorMessage.value = '新しいパスワードが一致しません。';
    return;
  }
  submitting.value = true;
  try {
    const updatedUser = await changeAccountPassword({
      token: props.authToken,
      currentPassword: currentPassword.value,
      newPassword: newPassword.value,
    });
    emit('completed', updatedUser ?? { ...props.user, mustChangePassword: false });
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : 'パスワードの変更に失敗しました。';
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.force-pw-page {
  min-height: 100dvh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.5rem;
  background: linear-gradient(135deg, #fffbe6 0%, #fff0b8 55%, #ffe0a3 100%);
}

.force-pw-card {
  width: 100%;
  max-width: 440px;
  background: #ffffff;
  border-radius: 24px;
  padding: 2rem;
  box-shadow: 0 18px 45px rgba(180, 118, 12, 0.16);
  border: 1px solid #f4e6be;
}

.force-pw-badge {
  display: inline-block;
  padding: 0.2rem 0.65rem;
  border-radius: 999px;
  background: #fef3c7;
  color: #b45309;
  font-size: 0.72rem;
  font-weight: 800;
  margin-bottom: 0.65rem;
}

.force-pw-title {
  margin: 0 0 0.5rem;
  font-size: 1.25rem;
  font-weight: 800;
  color: #2b1c0e;
}

.force-pw-desc {
  margin: 0 0 1.25rem;
  font-size: 0.84rem;
  line-height: 1.6;
  color: #6b5835;
}

.force-pw-form {
  display: flex;
  flex-direction: column;
  gap: 0.95rem;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.form-label {
  margin: 0;
  font-size: 0.82rem;
  font-weight: 700;
  color: #544324;
}

.force-input {
  border-radius: 12px;
  padding: 0.62rem 0.9rem;
  background: #fffdf5;
  border: 1px solid #efe2be;
  color: #2b1c0e;
  font-size: 0.94rem;
}

.force-input:focus {
  background: #ffffff;
  border-color: #f5b82e;
  box-shadow: 0 0 0 3px rgba(255, 196, 61, 0.28);
}

.force-error {
  padding: 0.6rem 0.8rem;
  border-radius: 12px;
  font-size: 0.82rem;
  font-weight: 600;
  color: #991b1b;
  background: #fee2e2;
  border: 1px solid #fecaca;
}

.force-submit {
  width: 100%;
  border: none;
  border-radius: 14px;
  padding: 0.74rem 1rem;
  font-size: 0.94rem;
  font-weight: 800;
  color: #2b1c0e;
  background: linear-gradient(125deg, #ffe566 0%, #ffc83d 55%, #ff9f43 100%);
  box-shadow: 0 6px 16px rgba(255, 169, 51, 0.32);
  cursor: pointer;
}

.force-submit:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.force-logout-btn {
  border: none;
  background: transparent;
  color: #826938;
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
  padding: 0.25rem;
}
</style>
