<template>
  <div class="auth-page">
    <div class="auth-card">
      <a class="small d-block text-end" href="?audit">監査専用画面</a>
      <div class="auth-brand">
        <div class="brand-badge" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
            <path
              d="M4 12C4 7.58172 7.58172 4 12 4C16.4183 4 20 7.58172 20 12C20 16.4183 16.4183 20 12 20H5.5L4 21.5V12Z"
              stroke="currentColor"
              stroke-width="2.1"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <circle cx="9.2" cy="12" r="1.2" fill="currentColor" />
            <circle cx="12.2" cy="12" r="1.2" fill="currentColor" />
            <circle cx="15.2" cy="12" r="1.2" fill="currentColor" />
          </svg>
        </div>
        <h1 class="app-title">
          <span class="title-cal">Cal</span><span class="title-conne">Conne</span>
        </h1>
      </div>

      <div
        v-if="mode !== 'reset' && registrationMode !== 'closed'"
        class="mode-tabs"
        role="tablist"
      >
        <button
          type="button"
          role="tab"
          :aria-selected="mode === 'login'"
          class="mode-tab"
          :class="{ active: mode === 'login' }"
          @click="switchMode('login')"
        >
          ログイン
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="mode === 'register'"
          class="mode-tab"
          :class="{ active: mode === 'register' }"
          @click="switchMode('register')"
        >
          新規登録
        </button>
      </div>

      <p
        v-if="mode === 'login' && registrationMode === 'closed' && !awaitingTotp"
        class="closed-policy-note"
      >
        現在、新規登録は管理者発行のみとなっています。アカウントをお持ちでない方は管理者へご依頼ください。
      </p>

      <!-- パスワード再設定（Authenticatorアプリ）モード -->
      <form v-if="mode === 'reset'" class="auth-form" @submit.prevent="handleResetSubmit">
        <div class="reset-header">
          <h2 class="reset-title">パスワード再設定</h2>
          <p class="reset-desc">
            事前に Authenticator
            アプリを登録している場合、6桁コードでパスワードを再設定できます。認証アプリを登録していない場合は、管理者に仮パスワードの発行を依頼してください。
          </p>
        </div>

        <div class="form-group">
          <label for="resetLoginId" class="form-label">ユーザーID</label>
          <input
            id="resetLoginId"
            v-model="loginId"
            type="text"
            autocomplete="username"
            required
            maxlength="20"
            class="form-control auth-input"
            placeholder="例: admin"
          />
        </div>

        <div class="form-group">
          <label for="resetTotpCode" class="form-label">認証アプリの6桁コード</label>
          <input
            id="resetTotpCode"
            v-model="totpCode"
            type="text"
            inputmode="numeric"
            autocomplete="one-time-code"
            required
            maxlength="8"
            class="form-control auth-input totp-input"
            placeholder="000000"
          />
        </div>

        <div class="form-group">
          <label for="resetNewPassword" class="form-label">新しいパスワード（12文字以上）</label>
          <input
            id="resetNewPassword"
            v-model="resetNewPassword"
            type="password"
            autocomplete="new-password"
            required
            minlength="12"
            class="form-control auth-input"
            placeholder="12文字以上"
          />
        </div>

        <div class="form-group">
          <label for="resetConfirmPassword" class="form-label">新しいパスワード（確認）</label>
          <input
            id="resetConfirmPassword"
            v-model="resetConfirmPassword"
            type="password"
            autocomplete="new-password"
            required
            minlength="12"
            class="form-control auth-input"
            placeholder="もう一度入力"
          />
        </div>

        <div v-if="errorMessage" class="auth-error" role="alert">
          {{ errorMessage }}
        </div>

        <button type="submit" class="auth-submit" :disabled="submitting">
          {{ submitting ? '処理中...' : 'パスワードを再設定する' }}
        </button>

        <button type="button" class="link-btn" @click="switchMode('login')">
          ← ログイン画面に戻る
        </button>
      </form>

      <!-- ログイン（2FA確認ステップ） -->
      <form
        v-else-if="mode === 'login' && awaitingTotp"
        class="auth-form"
        @submit.prevent="handleSubmit"
      >
        <div class="reset-header">
          <h2 class="reset-title">二要素認証（Authenticator）</h2>
          <p class="reset-desc">
            <strong>@{{ loginId }}</strong>
            の認証アプリに表示されている6桁のコードを入力してください。
          </p>
        </div>

        <div class="form-group">
          <label for="loginTotpCode" class="form-label">6桁の認証コード</label>
          <input
            id="loginTotpCode"
            ref="totpInputRef"
            v-model="totpCode"
            type="text"
            inputmode="numeric"
            autocomplete="one-time-code"
            required
            maxlength="8"
            class="form-control auth-input totp-input"
            placeholder="000000"
          />
        </div>

        <div v-if="errorMessage" class="auth-error" role="alert">
          {{ errorMessage }}
        </div>

        <button type="submit" class="auth-submit" :disabled="submitting">
          {{ submitting ? '確認中...' : '認証してログイン' }}
        </button>

        <button type="button" class="link-btn" @click="cancelTotpStep">
          ← ID・パスワード入力に戻る
        </button>
      </form>

      <!-- 通常のログイン / 新規登録フォーム -->
      <form v-else class="auth-form" @submit.prevent="handleSubmit">
        <div v-if="successMessage" class="auth-success" role="status">
          {{ successMessage }}
        </div>

        <div class="form-group">
          <label for="loginId" class="form-label">ユーザーID</label>
          <input
            id="loginId"
            v-model="loginId"
            type="text"
            autocomplete="username"
            required
            maxlength="20"
            class="form-control auth-input"
            placeholder="例: taro（半角英数字3〜20文字）"
          />
        </div>

        <div v-if="mode === 'register' && registrationMode === 'invite'" class="form-group">
          <label for="orgInviteCode" class="form-label">企業・組織の招待コード</label>
          <input
            id="orgInviteCode"
            v-model="inviteCode"
            type="text"
            required
            maxlength="24"
            class="form-control auth-input"
            placeholder="例: ORG-XXXX-XXXX（管理者から共有されたコード）"
          />
        </div>

        <div v-if="mode === 'register'" class="form-group">
          <label for="displayName" class="form-label">表示名</label>
          <input
            id="displayName"
            v-model="displayName"
            type="text"
            required
            maxlength="20"
            class="form-control auth-input"
            placeholder="チャットで表示される名前"
          />
        </div>

        <div class="form-group">
          <label for="password" class="form-label">パスワード</label>
          <input
            id="password"
            v-model="password"
            type="password"
            :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
            required
            :minlength="mode === 'login' ? 1 : 12"
            class="form-control auth-input"
            :placeholder="mode === 'login' ? 'パスワード' : '12文字以上'"
          />
        </div>

        <div v-if="mode === 'register'" class="form-group">
          <label for="registerConfirmPassword" class="form-label">パスワード（確認）</label>
          <input
            id="registerConfirmPassword"
            v-model="registerConfirmPassword"
            type="password"
            autocomplete="new-password"
            required
            class="form-control auth-input"
            placeholder="もう一度入力してください"
          />
        </div>

        <label class="remember-row">
          <input v-model="rememberMe" type="checkbox" class="form-check-input mt-0" />
          <span>ログイン状態を保持する（別タブでも共有）</span>
        </label>

        <div v-if="errorMessage" class="auth-error" role="alert">
          {{ errorMessage }}
        </div>

        <button type="submit" class="auth-submit" :disabled="submitting">
          {{ submitting ? '処理中...' : mode === 'login' ? 'ログイン' : 'アカウントを作成' }}
        </button>

        <button v-if="mode === 'login'" type="button" class="link-btn" @click="switchMode('reset')">
          パスワードを忘れた方（認証アプリで再設定）
        </button>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue';
import {
  fetchAuthPolicy,
  loginAccount,
  registerAccount,
  resetPasswordWithTotp,
  saveToken,
} from '@/api/auth';
import type { AuthUser, RegistrationMode } from '@/types/chat';

const emit = defineEmits<{
  authenticated: [payload: { token: string; user: AuthUser }];
}>();

const registrationMode = ref<RegistrationMode>('closed');
const mode = ref<'login' | 'register' | 'reset'>('login');
const loginId = ref('');
const displayName = ref('');
const password = ref('');
const registerConfirmPassword = ref('');
const inviteCode = ref('');
const totpCode = ref('');
const awaitingTotp = ref(false);
const totpInputRef = ref<HTMLInputElement | null>(null);
const resetNewPassword = ref('');
const resetConfirmPassword = ref('');
const rememberMe = ref(false);
const submitting = ref(false);
const errorMessage = ref('');
const successMessage = ref('');

function switchMode(nextMode: 'login' | 'register' | 'reset'): void {
  mode.value = nextMode;
  registerConfirmPassword.value = '';
  awaitingTotp.value = false;
  totpCode.value = '';
  resetNewPassword.value = '';
  resetConfirmPassword.value = '';
  errorMessage.value = '';
  if (nextMode !== 'login') {
    successMessage.value = '';
  }
}

function cancelTotpStep(): void {
  awaitingTotp.value = false;
  totpCode.value = '';
  errorMessage.value = '';
}

async function handleSubmit(): Promise<void> {
  errorMessage.value = '';
  successMessage.value = '';
  submitting.value = true;
  try {
    if (mode.value === 'login') {
      const result = await loginAccount({
        rememberMe: rememberMe.value,
        loginId: loginId.value,
        password: password.value,
        totpCode: awaitingTotp.value ? totpCode.value : undefined,
      });

      if (result.requiresTotp) {
        awaitingTotp.value = true;
        totpCode.value = '';
        await nextTick();
        totpInputRef.value?.focus();
        return;
      }

      saveToken(result.token, rememberMe.value);
      emit('authenticated', { token: result.token, user: result.user });
      return;
    }

    if (password.value !== registerConfirmPassword.value) {
      errorMessage.value = 'パスワードが一致しません。';
      return;
    }
    const result = await registerAccount({
      rememberMe: rememberMe.value,
      loginId: loginId.value,
      displayName: displayName.value,
      password: password.value,
      inviteCode: registrationMode.value === 'invite' ? inviteCode.value : undefined,
    });
    saveToken(result.token, rememberMe.value);
    emit('authenticated', result);
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '通信エラーが発生しました。';
  } finally {
    submitting.value = false;
  }
}

onMounted(async () => {
  const policy = await fetchAuthPolicy();
  registrationMode.value = policy.registrationMode;
  if (policy.registrationMode === 'closed' && mode.value === 'register') {
    mode.value = 'login';
  }
});

async function handleResetSubmit(): Promise<void> {
  errorMessage.value = '';
  if (resetNewPassword.value !== resetConfirmPassword.value) {
    errorMessage.value = '新しいパスワードが一致しません。';
    return;
  }

  submitting.value = true;
  try {
    await resetPasswordWithTotp({
      loginId: loginId.value,
      totpCode: totpCode.value,
      newPassword: resetNewPassword.value,
    });
    password.value = '';
    totpCode.value = '';
    resetNewPassword.value = '';
    resetConfirmPassword.value = '';
    mode.value = 'login';
    successMessage.value = 'パスワードを再設定しました。新しいパスワードでログインしてください。';
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : 'パスワードの再設定に失敗しました。';
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.auth-page {
  min-height: 100dvh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.5rem;
  background: linear-gradient(135deg, #fffbe6 0%, #fff0b8 55%, #ffe0a3 100%);
}

.auth-card {
  width: 100%;
  max-width: 410px;
  background: #ffffff;
  border-radius: 24px;
  padding: 2rem 2rem 2.2rem;
  box-shadow: 0 18px 45px rgba(180, 118, 12, 0.16);
  border: 1px solid #f4e6be;
}

.auth-brand {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.65rem;
  margin-bottom: 1.5rem;
}

.brand-badge {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 13px;
  background: #2b1c0e;
  color: #ffe566;
  box-shadow: 0 4px 10px rgba(43, 28, 14, 0.22);
}

.app-title {
  margin: 0;
  font-family: 'Fredoka', 'Hiragino Maru Gothic ProN', 'Rounded Mplus 1c', sans-serif;
  font-size: 1.9rem;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.title-cal {
  color: #2b1c0e;
}

.title-conne {
  color: #c2410c;
}

.mode-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.35rem;
  padding: 0.3rem;
  border-radius: 14px;
  background: #fdf6df;
  margin-bottom: 1.35rem;
}

.mode-tab {
  border: none;
  background: transparent;
  padding: 0.5rem;
  border-radius: 10px;
  font-size: 0.9rem;
  font-weight: 700;
  color: #826938;
  cursor: pointer;
  transition:
    background 0.16s ease,
    color 0.16s ease,
    box-shadow 0.16s ease;
}

.mode-tab.active {
  background: #ffffff;
  color: #2b1c0e;
  box-shadow: 0 2px 8px rgba(180, 118, 12, 0.12);
}

.auth-form {
  display: flex;
  flex-direction: column;
  gap: 0.95rem;
}

.reset-header {
  text-align: center;
  margin-bottom: 0.15rem;
}

.reset-title {
  margin: 0 0 0.35rem;
  font-size: 1.05rem;
  font-weight: 800;
  color: #2b1c0e;
}

.reset-desc {
  margin: 0;
  font-size: 0.8rem;
  line-height: 1.5;
  color: #6b5835;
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

.auth-input {
  border-radius: 12px;
  padding: 0.62rem 0.9rem;
  background: #fffdf5;
  border: 1px solid #efe2be;
  color: #2b1c0e;
  font-size: 0.94rem;
}

.auth-input:focus {
  background: #ffffff;
  border-color: #f5b82e;
  box-shadow: 0 0 0 3px rgba(255, 196, 61, 0.28);
}

.totp-input {
  text-align: center;
  font-size: 1.3rem;
  font-weight: 800;
  letter-spacing: 0.3em;
}

.remember-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.82rem;
  color: #6b5835;
  cursor: pointer;
  user-select: none;
}

.auth-error {
  padding: 0.6rem 0.8rem;
  border-radius: 12px;
  font-size: 0.82rem;
  font-weight: 600;
  color: #991b1b;
  background: #fee2e2;
  border: 1px solid #fecaca;
}

.auth-success {
  padding: 0.6rem 0.8rem;
  border-radius: 12px;
  font-size: 0.82rem;
  font-weight: 600;
  color: #166534;
  background: #dcfce7;
  border: 1px solid #bbf7d0;
}

.auth-submit {
  width: 100%;
  border: none;
  border-radius: 14px;
  padding: 0.72rem 1rem;
  font-size: 0.96rem;
  font-weight: 800;
  color: #2b1c0e;
  background: linear-gradient(125deg, #ffe566 0%, #ffc83d 55%, #ff9f43 100%);
  box-shadow: 0 6px 16px rgba(255, 169, 51, 0.32);
  cursor: pointer;
  transition:
    transform 0.15s ease,
    box-shadow 0.18s ease,
    opacity 0.15s ease;
}

.auth-submit:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 8px 20px rgba(255, 169, 51, 0.42);
}

.auth-submit:disabled {
  opacity: 0.65;
  cursor: not-allowed;
}

.link-btn {
  border: none;
  background: transparent;
  color: #9a5b13;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
  padding: 0.2rem;
  text-align: center;
}

.link-btn:hover {
  text-decoration: underline;
}

.closed-policy-note {
  margin: 0 0 1rem;
  padding: 0.55rem 0.75rem;
  border-radius: 12px;
  background: #fdf6df;
  border: 1px solid #f4e6be;
  font-size: 0.78rem;
  line-height: 1.5;
  color: #6b5835;
  text-align: center;
}
</style>
