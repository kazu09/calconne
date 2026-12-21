<template>
  <div
    class="modal-backdrop-custom"
    role="dialog"
    aria-modal="true"
    aria-label="設定"
    @click.self="emit('close')"
  >
    <div class="settings-modal">
      <div class="modal-header-row">
        <h2 class="modal-title">設定</h2>
        <button type="button" class="close-btn" aria-label="閉じる" @click="emit('close')">
          ×
        </button>
      </div>

      <div class="settings-tabs" role="tablist">
        <button
          type="button"
          class="settings-tab"
          :class="{ active: activeTab === 'profile' }"
          @click="activeTab = 'profile'"
        >
          プロフィール
        </button>
        <button
          type="button"
          class="settings-tab"
          :class="{ active: activeTab === 'appearance' }"
          @click="activeTab = 'appearance'"
        >
          操作・テーマ
        </button>
        <button
          type="button"
          class="settings-tab"
          :class="{ active: activeTab === 'privacy' }"
          @click="activeTab = 'privacy'"
        >
          プライバシー
        </button>
        <button
          type="button"
          class="settings-tab"
          :class="{ active: activeTab === 'security' }"
          @click="activeTab = 'security'"
        >
          アカウント
        </button>
      </div>

      <!-- プロフィールタブ -->
      <form v-if="activeTab === 'profile'" class="settings-body" @submit.prevent="submitProfile">
        <div class="avatar-preview-row">
          <div class="preview-avatar" :style="previewAvatarStyle">
            {{ previewInitial }}
          </div>
          <div class="preview-meta">
            <div class="preview-name">{{ draftDisplayName || user.displayName }}</div>
            <div class="preview-id">@{{ user.loginId }}</div>
          </div>
        </div>

        <div class="field-group">
          <label for="settingsDisplayName" class="field-label">表示名</label>
          <input
            id="settingsDisplayName"
            v-model="draftDisplayName"
            type="text"
            required
            maxlength="20"
            class="form-control settings-input"
            placeholder="表示名（1〜20文字）"
          />
        </div>

        <div class="field-group">
          <span class="field-label">アバターカラー</span>
          <div class="color-grid">
            <button
              v-for="preset in AVATAR_COLOR_PRESETS"
              :key="preset.id"
              type="button"
              class="color-option"
              :class="{ selected: draftAvatarColor === preset.id }"
              @click="draftAvatarColor = preset.id"
            >
              <span class="color-swatch" :style="{ background: preset.background }" />
              <span>{{ preset.label }}</span>
            </button>
          </div>
        </div>

        <div v-if="profileMessage" class="feedback-banner" :class="profileMessageType">
          {{ profileMessage }}
        </div>

        <div class="modal-footer-row">
          <button type="submit" class="primary-action-btn" :disabled="savingProfile">
            {{ savingProfile ? '保存中...' : 'プロフィールを保存' }}
          </button>
        </div>
      </form>

      <!-- 操作・テーマタブ -->
      <div v-else-if="activeTab === 'appearance'" class="settings-body">
        <div class="field-group">
          <span class="field-label">メッセージ送信キー</span>
          <div class="choice-list">
            <label class="choice-card" :class="{ selected: sendKeyMode === 'enter' }">
              <input
                type="radio"
                name="sendKeyMode"
                value="enter"
                :checked="sendKeyMode === 'enter'"
                @change="emit('update-send-key', 'enter')"
              />
              <div>
                <div class="choice-title">Enter で送信</div>
                <div class="choice-desc">Shift + Enter で改行します（標準）</div>
              </div>
            </label>
            <label class="choice-card" :class="{ selected: sendKeyMode === 'mod-enter' }">
              <input
                type="radio"
                name="sendKeyMode"
                value="mod-enter"
                :checked="sendKeyMode === 'mod-enter'"
                @change="emit('update-send-key', 'mod-enter')"
              />
              <div>
                <div class="choice-title">Ctrl / Cmd + Enter で送信</div>
                <div class="choice-desc">Enter でそのまま改行します（長文向け）</div>
              </div>
            </label>
          </div>
        </div>

        <div class="field-group">
          <span class="field-label">カラーテーマ</span>
          <div class="theme-grid">
            <button
              v-for="option in themeOptions"
              :key="option.id"
              type="button"
              class="theme-card"
              :class="{ selected: theme === option.id }"
              @click="emit('update-theme', option.id)"
            >
              <span class="theme-preview" :style="{ background: option.preview }" />
              <span class="theme-label">{{ option.label }}</span>
            </button>
          </div>
        </div>

        <div class="privacy-card">
          <h3 class="section-subtitle mb-2">デスクトップ通知・通知音</h3>
          <label class="privacy-toggle-row mb-2">
            <div>
              <div class="choice-title">通知音を鳴らす</div>
              <div class="choice-desc">
                メンション・DM・別ルームの新着メッセージ時にチャイム音を鳴らします
              </div>
            </div>
            <input
              type="checkbox"
              class="privacy-checkbox"
              :checked="soundNotifyEnabled"
              @change="emit('update-sound-notify', ($event.target as HTMLInputElement).checked)"
            />
          </label>
          <div class="totp-btn-row mb-3">
            <button type="button" class="mini-outline-btn" @click="playNotificationSound()">
              テスト音を鳴らす
            </button>
          </div>

          <label class="privacy-toggle-row">
            <div>
              <div class="choice-title">ブラウザのデスクトップ通知を表示する</div>
              <div class="choice-desc">
                別タブや他アプリで作業中のときにOS通知を出します（クリックで該当ルームへ移動）
              </div>
            </div>
            <input
              type="checkbox"
              class="privacy-checkbox"
              :checked="desktopNotifyEnabled"
              :disabled="desktopPermission === 'unsupported'"
              @change="handleToggleDesktopNotify"
            />
          </label>
          <p v-if="desktopPermission === 'denied'" class="privacy-note text-danger-note">
            ブラウザ側で通知がブロックされています。アドレスバー左のサイト設定から通知を許可してください。
          </p>
          <p v-else-if="desktopPermission === 'unsupported'" class="privacy-note">
            このブラウザはデスクトップ通知に対応していません。
          </p>
        </div>
      </div>

      <!-- プライバシー（フレンド招待コード・ID検索設定・ブロック管理）タブ -->
      <div v-else-if="activeTab === 'privacy'" class="settings-body">
        <div class="privacy-card">
          <div class="privacy-card-header">
            <h3 class="section-subtitle">フレンド招待コード</h3>
            <span class="privacy-pill">安全・おすすめ</span>
          </div>
          <p class="privacy-desc">
            知り合いにこのコードを共有すると、@ユーザーID検索がOFFのままでも安全にフレンド申請を受け取れます。
          </p>
          <div class="friend-code-row">
            <code class="friend-code-value">{{ user.friendCode }}</code>
            <button type="button" class="mini-outline-btn" @click="copyFriendCode">
              {{ copiedCode ? 'コピー済み' : 'コピー' }}
            </button>
            <button
              type="button"
              class="mini-outline-btn"
              :disabled="regeneratingCode"
              @click="handleRegenerateCode"
            >
              {{ regeneratingCode ? '発行中...' : '再発行' }}
            </button>
          </div>
          <p class="privacy-note">
            再発行すると以前のコードは即座に無効になります（すでにフレンドの相手には影響しません）。
          </p>
        </div>

        <div class="privacy-card">
          <label class="privacy-toggle-row">
            <div>
              <div class="choice-title">@ユーザーID でのフレンド申請を許可する</div>
              <div class="choice-desc">
                OFFの場合、ランダムな @ID 入力による申請をすべて拒否し、招待コードのみ受け付けます。
              </div>
            </div>
            <input
              type="checkbox"
              class="privacy-checkbox"
              :checked="user.allowIdFriendRequest"
              :disabled="savingPrivacy"
              @change="handleToggleIdPrivacy"
            />
          </label>
        </div>

        <div v-if="privacyMessage" class="feedback-banner" :class="privacyMessageType">
          {{ privacyMessage }}
        </div>

        <div class="privacy-card">
          <h3 class="section-subtitle mb-2">ブロック済みユーザー（{{ blockedUsers.length }}人）</h3>
          <p v-if="blockedUsers.length === 0" class="privacy-desc mb-0">
            ブロックしているユーザーはいません。
          </p>
          <ul v-else class="list-unstyled mb-0 blocked-list">
            <li v-for="blocked in blockedUsers" :key="blocked.id" class="blocked-row">
              <span class="blocked-avatar" :style="getAvatarStyle(blocked.avatarColor)">
                {{ blocked.displayName.slice(0, 1) || '?' }}
              </span>
              <div class="blocked-meta">
                <span class="blocked-name">{{ blocked.displayName }}</span>
                <span class="blocked-id">@{{ blocked.loginId }}</span>
              </div>
              <button
                type="button"
                class="mini-outline-btn"
                :disabled="unblockingId === blocked.id"
                @click="handleUnblock(blocked.id)"
              >
                {{ unblockingId === blocked.id ? '解除中...' : 'ブロック解除' }}
              </button>
            </li>
          </ul>
        </div>
      </div>

      <!-- アカウント管理（二要素認証＋パスワード変更＋アカウント削除）タブ -->
      <div v-else class="settings-body">
        <div class="privacy-card">
          <div class="privacy-card-header">
            <h3 class="section-subtitle">二要素認証（Authenticatorアプリ）</h3>
            <span class="totp-status-pill" :class="{ enabled: user.totpEnabled }">
              {{ user.totpEnabled ? '有効' : '未設定' }}
            </span>
          </div>
          <p class="privacy-desc">
            Google Authenticator や
            iPhone「パスワード」等を登録すると、ログイン時の二要素認証に加えて、パスワード忘れ時の自己再設定ができるようになります。
          </p>

          <!-- 未設定時 -->
          <template v-if="!user.totpEnabled">
            <button
              v-if="!totpSetup"
              type="button"
              class="primary-action-btn"
              :disabled="totpLoading"
              @click="startTotpSetup"
            >
              {{ totpLoading ? 'QRコード生成中...' : '認証アプリを登録する（QRコード表示）' }}
            </button>

            <form v-else class="totp-setup-box" @submit.prevent="submitEnableTotp">
              <div class="totp-qr-wrap">
                <img
                  :src="totpSetup.qrDataUrl"
                  alt="Authenticator 登録用QRコード"
                  class="totp-qr-img"
                />
              </div>
              <p class="privacy-note mt-0">
                1.
                スマホの認証アプリでQRコードを読み取ってください（読み取れない場合は下のキーを手入力）
              </p>
              <div class="friend-code-row">
                <code class="totp-secret-code">{{ totpSetup.secret }}</code>
                <button type="button" class="mini-outline-btn" @click="copyTotpSecret">
                  {{ copiedTotpSecret ? 'コピー済み' : 'コピー' }}
                </button>
              </div>
              <div class="field-group mt-2">
                <label for="enableTotpCode" class="field-label">
                  2. アプリに表示された6桁のコードを入力
                </label>
                <input
                  id="enableTotpCode"
                  v-model="totpVerifyCode"
                  type="text"
                  inputmode="numeric"
                  autocomplete="one-time-code"
                  required
                  maxlength="8"
                  class="form-control settings-input totp-code-input"
                  placeholder="000000"
                />
              </div>
              <div class="totp-btn-row">
                <button type="button" class="mini-outline-btn" @click="cancelTotpSetup">
                  キャンセル
                </button>
                <button
                  type="submit"
                  class="primary-action-btn"
                  :disabled="totpLoading || !totpVerifyCode.trim()"
                >
                  {{ totpLoading ? '確認中...' : '確認して有効化する' }}
                </button>
              </div>
            </form>
          </template>

          <p v-else-if="user.role === 'admin'" class="privacy-desc">
            管理者の二段階認証は必須のため解除できません。
          </p>
          <!-- 有効時 -->
          <template v-else>
            <div v-if="!showDisableTotp" class="totp-btn-row">
              <button type="button" class="mini-outline-btn" @click="showDisableTotp = true">
                二要素認証を解除する
              </button>
            </div>
            <form v-else class="totp-setup-box" @submit.prevent="submitDisableTotp">
              <div class="field-group">
                <label for="disableTotpPassword" class="field-label">現在のパスワード</label>
                <input
                  id="disableTotpPassword"
                  v-model="disableTotpPassword"
                  type="password"
                  autocomplete="current-password"
                  required
                  class="form-control settings-input"
                />
              </div>
              <div class="field-group">
                <label for="disableTotpCode" class="field-label">認証アプリの6桁コード</label>
                <input
                  id="disableTotpCode"
                  v-model="disableTotpCode"
                  type="text"
                  inputmode="numeric"
                  autocomplete="one-time-code"
                  required
                  maxlength="8"
                  class="form-control settings-input totp-code-input"
                  placeholder="000000"
                />
              </div>
              <div class="totp-btn-row">
                <button type="button" class="mini-outline-btn" @click="cancelDisableTotp">
                  中止
                </button>
                <button
                  type="submit"
                  class="danger-action-btn"
                  :disabled="totpLoading || !disableTotpPassword || !disableTotpCode.trim()"
                >
                  {{ totpLoading ? '解除中...' : '二要素認証を解除' }}
                </button>
              </div>
            </form>
          </template>

          <div v-if="totpMessage" class="feedback-banner mt-2" :class="totpMessageType">
            {{ totpMessage }}
          </div>
        </div>

        <form class="account-section" @submit.prevent="submitPassword">
          <h3 class="section-subtitle">パスワード変更</h3>
          <div class="field-group">
            <label for="currentPassword" class="field-label">現在のパスワード</label>
            <input
              id="currentPassword"
              v-model="currentPassword"
              type="password"
              autocomplete="current-password"
              required
              class="form-control settings-input"
            />
          </div>

          <div class="field-group">
            <label for="newPassword" class="field-label">新しいパスワード（12文字以上）</label>
            <input
              id="newPassword"
              v-model="newPassword"
              type="password"
              autocomplete="new-password"
              required
              minlength="12"
              class="form-control settings-input"
            />
          </div>

          <div class="field-group">
            <label for="confirmPassword" class="field-label">新しいパスワード（確認）</label>
            <input
              id="confirmPassword"
              v-model="confirmPassword"
              type="password"
              autocomplete="new-password"
              required
              minlength="12"
              class="form-control settings-input"
            />
          </div>

          <div v-if="passwordMessage" class="feedback-banner" :class="passwordMessageType">
            {{ passwordMessage }}
          </div>

          <div class="modal-footer-row">
            <button type="submit" class="primary-action-btn" :disabled="savingPassword">
              {{ savingPassword ? '変更中...' : 'パスワードを変更' }}
            </button>
          </div>
        </form>

        <form class="danger-zone" @submit.prevent="submitDeleteAccount">
          <h3 class="danger-title">アカウント削除</h3>
          <p class="danger-desc">
            アカウントを削除するとログイン情報・DM履歴・リアクションが削除され、元に戻せません。
          </p>
          <div class="field-group">
            <label for="deletePassword" class="field-label">確認用パスワード</label>
            <input
              id="deletePassword"
              v-model="deletePassword"
              type="password"
              autocomplete="current-password"
              required
              class="form-control settings-input"
              placeholder="現在のパスワードを入力"
            />
          </div>

          <div v-if="deleteError" class="feedback-banner error">
            {{ deleteError }}
          </div>

          <div class="modal-footer-row">
            <button
              type="submit"
              class="danger-action-btn"
              :disabled="deletingAccount || !deletePassword"
            >
              {{ deletingAccount ? '削除中...' : 'アカウントを完全に削除する' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  changeAccountPassword,
  deleteAccount,
  disableTotp,
  enableTotp,
  setupTotp,
  type TotpSetupResponse,
} from '@/api/auth';
import type { AuthUser, AvatarColor, BlockedUserItem, SendKeyMode, ThemeName } from '@/types/chat';
import { AVATAR_COLOR_PRESETS, getAvatarStyle } from '@/utils/avatarColors';
import {
  getDesktopNotificationPermission,
  playNotificationSound,
  requestDesktopNotificationPermission,
} from '@/utils/notifications';

const props = defineProps<{
  user: AuthUser;
  authToken: string;
  theme: ThemeName;
  sendKeyMode: SendKeyMode;
  desktopNotifyEnabled: boolean;
  soundNotifyEnabled: boolean;
  blockedUsers: BlockedUserItem[];
  onSaveProfile: (payload: {
    displayName: string;
    avatarColor: AvatarColor;
  }) => Promise<{ ok: boolean; error?: string }>;
  onRegenerateFriendCode: () => Promise<{ ok: boolean; error?: string }>;
  onUpdateFriendPrivacy: (
    allowIdFriendRequest: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
  onUnblockUser: (targetUserId: string) => Promise<{ ok: boolean; error?: string }>;
}>();

const emit = defineEmits<{
  close: [];
  'update-theme': [theme: ThemeName];
  'update-send-key': [mode: SendKeyMode];
  'update-desktop-notify': [enabled: boolean];
  'update-sound-notify': [enabled: boolean];
  'account-deleted': [];
  'user-updated': [user: AuthUser];
}>();

const desktopPermission = ref<NotificationPermission | 'unsupported'>(
  getDesktopNotificationPermission()
);

const activeTab = ref<'profile' | 'appearance' | 'privacy' | 'security'>('profile');

const copiedCode = ref(false);
const regeneratingCode = ref(false);
const savingPrivacy = ref(false);
const unblockingId = ref<string | null>(null);
const privacyMessage = ref('');
const privacyMessageType = ref<'success' | 'error'>('success');
let copyTimer: ReturnType<typeof setTimeout> | null = null;

const totpSetup = ref<TotpSetupResponse | null>(null);
const totpVerifyCode = ref('');
const copiedTotpSecret = ref(false);
const showDisableTotp = ref(false);
const disableTotpPassword = ref('');
const disableTotpCode = ref('');
const totpLoading = ref(false);
const totpMessage = ref('');
const totpMessageType = ref<'success' | 'error'>('success');
let totpCopyTimer: ReturnType<typeof setTimeout> | null = null;

const draftDisplayName = ref(props.user.displayName);
const draftAvatarColor = ref<AvatarColor>(props.user.avatarColor);
const savingProfile = ref(false);
const profileMessage = ref('');
const profileMessageType = ref<'success' | 'error'>('success');

const currentPassword = ref('');
const newPassword = ref('');
const confirmPassword = ref('');
const savingPassword = ref(false);
const passwordMessage = ref('');
const passwordMessageType = ref<'success' | 'error'>('success');

const deletePassword = ref('');
const deletingAccount = ref(false);
const deleteError = ref('');

const themeOptions: Array<{ id: ThemeName; label: string; preview: string }> = [
  {
    id: 'yellow',
    label: 'イエロー',
    preview: 'linear-gradient(125deg, #ffe566 0%, #ffc83d 55%, #ff9f43 100%)',
  },
  {
    id: 'ocean',
    label: 'オーシャン',
    preview: 'linear-gradient(125deg, #38bdf8 0%, #2563eb 55%, #4f46e5 100%)',
  },
  {
    id: 'dark',
    label: 'ダーク',
    preview: 'linear-gradient(125deg, #1b1f2d 0%, #2d354d 65%, #ffc83d 100%)',
  },
];

const previewInitial = computed(() => {
  return (draftDisplayName.value.trim() || props.user.displayName).slice(0, 1) || '?';
});

const previewAvatarStyle = computed(() => getAvatarStyle(draftAvatarColor.value));

async function submitProfile(): Promise<void> {
  profileMessage.value = '';
  savingProfile.value = true;
  try {
    const res = await props.onSaveProfile({
      displayName: draftDisplayName.value,
      avatarColor: draftAvatarColor.value,
    });
    if (!res.ok) {
      profileMessageType.value = 'error';
      profileMessage.value = res.error ?? '保存に失敗しました。';
      return;
    }
    profileMessageType.value = 'success';
    profileMessage.value = 'プロフィールを保存しました。';
  } finally {
    savingProfile.value = false;
  }
}

async function submitPassword(): Promise<void> {
  passwordMessage.value = '';
  if (newPassword.value !== confirmPassword.value) {
    passwordMessageType.value = 'error';
    passwordMessage.value = '新しいパスワードが一致しません。';
    return;
  }
  savingPassword.value = true;
  try {
    await changeAccountPassword({
      token: props.authToken,
      currentPassword: currentPassword.value,
      newPassword: newPassword.value,
    });
    passwordMessageType.value = 'success';
    passwordMessage.value = 'パスワードを変更しました。';
    currentPassword.value = '';
    newPassword.value = '';
    confirmPassword.value = '';
  } catch (error) {
    passwordMessageType.value = 'error';
    passwordMessage.value =
      error instanceof Error ? error.message : 'パスワードの変更に失敗しました。';
  } finally {
    savingPassword.value = false;
  }
}

async function submitDeleteAccount(): Promise<void> {
  deleteError.value = '';
  deletingAccount.value = true;
  try {
    await deleteAccount({
      token: props.authToken,
      password: deletePassword.value,
    });
    emit('account-deleted');
  } catch (error) {
    deleteError.value = error instanceof Error ? error.message : 'アカウントの削除に失敗しました。';
  } finally {
    deletingAccount.value = false;
  }
}

async function handleToggleDesktopNotify(event: Event): Promise<void> {
  const checked = (event.target as HTMLInputElement).checked;
  if (!checked) {
    emit('update-desktop-notify', false);
    return;
  }
  const perm = await requestDesktopNotificationPermission();
  desktopPermission.value = perm;
  emit('update-desktop-notify', perm === 'granted');
}

async function copyFriendCode(): Promise<void> {
  try {
    await navigator.clipboard.writeText(props.user.friendCode);
    copiedCode.value = true;
    if (copyTimer) {
      clearTimeout(copyTimer);
    }
    copyTimer = setTimeout(() => {
      copiedCode.value = false;
    }, 1800);
  } catch {
    privacyMessageType.value = 'error';
    privacyMessage.value = 'クリップボードへのコピーに失敗しました。';
  }
}

async function handleRegenerateCode(): Promise<void> {
  privacyMessage.value = '';
  regeneratingCode.value = true;
  try {
    const res = await props.onRegenerateFriendCode();
    if (!res.ok) {
      privacyMessageType.value = 'error';
      privacyMessage.value = res.error ?? '招待コードの再発行に失敗しました。';
      return;
    }
    privacyMessageType.value = 'success';
    privacyMessage.value = '新しいフレンド招待コードを発行しました（古いコードは無効です）。';
  } finally {
    regeneratingCode.value = false;
  }
}

async function handleToggleIdPrivacy(event: Event): Promise<void> {
  const checked = (event.target as HTMLInputElement).checked;
  privacyMessage.value = '';
  savingPrivacy.value = true;
  try {
    const res = await props.onUpdateFriendPrivacy(checked);
    if (!res.ok) {
      privacyMessageType.value = 'error';
      privacyMessage.value = res.error ?? '設定の更新に失敗しました。';
      return;
    }
    privacyMessageType.value = 'success';
    privacyMessage.value = checked
      ? '@ユーザーID でのフレンド申請を許可しました。'
      : '@ユーザーID でのフレンド申請をOFFにしました（招待コードのみ受付）。';
  } finally {
    savingPrivacy.value = false;
  }
}

async function handleUnblock(targetUserId: string): Promise<void> {
  privacyMessage.value = '';
  unblockingId.value = targetUserId;
  try {
    const res = await props.onUnblockUser(targetUserId);
    if (!res.ok) {
      privacyMessageType.value = 'error';
      privacyMessage.value = res.error ?? 'ブロック解除に失敗しました。';
      return;
    }
    privacyMessageType.value = 'success';
    privacyMessage.value = 'ブロックを解除しました。';
  } finally {
    unblockingId.value = null;
  }
}

async function startTotpSetup(): Promise<void> {
  totpMessage.value = '';
  totpLoading.value = true;
  try {
    totpSetup.value = await setupTotp(props.authToken);
    totpVerifyCode.value = '';
  } catch (error) {
    totpMessageType.value = 'error';
    totpMessage.value = error instanceof Error ? error.message : 'QRコードの生成に失敗しました。';
  } finally {
    totpLoading.value = false;
  }
}

function cancelTotpSetup(): void {
  totpSetup.value = null;
  totpVerifyCode.value = '';
  totpMessage.value = '';
}

async function copyTotpSecret(): Promise<void> {
  if (!totpSetup.value) {
    return;
  }
  try {
    await navigator.clipboard.writeText(totpSetup.value.secret);
    copiedTotpSecret.value = true;
    if (totpCopyTimer) {
      clearTimeout(totpCopyTimer);
    }
    totpCopyTimer = setTimeout(() => {
      copiedTotpSecret.value = false;
    }, 1800);
  } catch {
    totpMessageType.value = 'error';
    totpMessage.value = 'シークレットキーのコピーに失敗しました。';
  }
}

async function submitEnableTotp(): Promise<void> {
  totpMessage.value = '';
  totpLoading.value = true;
  try {
    const updatedUser = await enableTotp({
      token: props.authToken,
      code: totpVerifyCode.value,
    });
    totpSetup.value = null;
    totpVerifyCode.value = '';
    totpMessageType.value = 'success';
    totpMessage.value =
      '二要素認証（Authenticatorアプリ）を有効化しました。次回ログインとパスワード再設定から利用できます。';
    emit('user-updated', updatedUser);
  } catch (error) {
    totpMessageType.value = 'error';
    totpMessage.value =
      error instanceof Error ? error.message : '二要素認証の有効化に失敗しました。';
  } finally {
    totpLoading.value = false;
  }
}

function cancelDisableTotp(): void {
  showDisableTotp.value = false;
  disableTotpPassword.value = '';
  disableTotpCode.value = '';
  totpMessage.value = '';
}

async function submitDisableTotp(): Promise<void> {
  totpMessage.value = '';
  totpLoading.value = true;
  try {
    const updatedUser = await disableTotp({
      token: props.authToken,
      password: disableTotpPassword.value,
      code: disableTotpCode.value,
    });
    showDisableTotp.value = false;
    disableTotpPassword.value = '';
    disableTotpCode.value = '';
    totpMessageType.value = 'success';
    totpMessage.value = '二要素認証を解除しました。';
    emit('user-updated', updatedUser);
  } catch (error) {
    totpMessageType.value = 'error';
    totpMessage.value = error instanceof Error ? error.message : '二要素認証の解除に失敗しました。';
  } finally {
    totpLoading.value = false;
  }
}

function handleKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    emit('close');
  }
}

onMounted(() => {
  document.addEventListener('keydown', handleKeyDown);
});

onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleKeyDown);
  if (copyTimer) {
    clearTimeout(copyTimer);
  }
  if (totpCopyTimer) {
    clearTimeout(totpCopyTimer);
  }
});
</script>

<style scoped>
.modal-backdrop-custom {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgba(15, 18, 28, 0.48);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
}

.settings-modal {
  width: 100%;
  max-width: 520px;
  background: var(--cc-surface);
  color: var(--cc-text);
  border: 1px solid var(--cc-border);
  border-radius: 22px;
  padding: 1.4rem 1.5rem 1.6rem;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.28);
  max-height: 90dvh;
  overflow-y: auto;
}

.modal-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 1rem;
}

.modal-title {
  margin: 0;
  font-size: 1.2rem;
  font-weight: 800;
}

.close-btn {
  border: none;
  background: var(--cc-surface-muted);
  color: var(--cc-text);
  width: 32px;
  height: 32px;
  border-radius: 50%;
  font-size: 1.2rem;
  line-height: 1;
  cursor: pointer;
}

.settings-tabs {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0.3rem;
  padding: 0.28rem;
  border-radius: 14px;
  background: var(--cc-surface-muted);
  margin-bottom: 1.25rem;
}

.settings-tab {
  border: none;
  background: transparent;
  color: var(--cc-text-sub);
  font-size: 0.8rem;
  font-weight: 700;
  padding: 0.48rem 0.35rem;
  border-radius: 10px;
  cursor: pointer;
}

.settings-tab.active {
  background: var(--cc-surface);
  color: var(--cc-text);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
}

.settings-body {
  display: flex;
  flex-direction: column;
  gap: 1.05rem;
}

.account-section {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.section-subtitle {
  margin: 0;
  font-size: 0.92rem;
  font-weight: 800;
  color: var(--cc-text);
}

.avatar-preview-row {
  display: flex;
  align-items: center;
  gap: 0.9rem;
  padding: 0.85rem;
  border-radius: 14px;
  background: var(--cc-surface-soft);
  border: 1px solid var(--cc-border);
}

.preview-avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  font-size: 1.2rem;
  font-weight: 800;
  flex-shrink: 0;
}

.preview-name {
  font-weight: 800;
  font-size: 1rem;
}

.preview-id {
  font-size: 0.8rem;
  color: var(--cc-text-muted);
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.field-label {
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--cc-text-sub);
}

.settings-input {
  border-radius: 12px;
  padding: 0.58rem 0.85rem;
  background: var(--cc-surface-soft);
  border: 1px solid var(--cc-border);
  color: var(--cc-text);
}

.settings-input:focus {
  background: var(--cc-surface);
  border-color: var(--cc-focus-border);
  box-shadow: 0 0 0 3px var(--cc-focus-ring);
  color: var(--cc-text);
}

.color-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.5rem;
}

.color-option {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.65rem;
  border-radius: 12px;
  border: 1.5px solid var(--cc-border);
  background: var(--cc-surface-soft);
  color: var(--cc-text);
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
}

.color-option.selected {
  border-color: var(--cc-focus-border);
  box-shadow: 0 0 0 2px var(--cc-focus-ring);
}

.color-swatch {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  flex-shrink: 0;
}

.choice-list {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.choice-card {
  display: flex;
  align-items: flex-start;
  gap: 0.65rem;
  padding: 0.7rem 0.85rem;
  border-radius: 14px;
  border: 1.5px solid var(--cc-border);
  background: var(--cc-surface-soft);
  cursor: pointer;
}

.choice-card.selected {
  border-color: var(--cc-focus-border);
  box-shadow: 0 0 0 2px var(--cc-focus-ring);
}

.choice-title {
  font-size: 0.88rem;
  font-weight: 700;
}

.choice-desc {
  font-size: 0.76rem;
  color: var(--cc-text-muted);
}

.theme-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.6rem;
}

.theme-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.45rem;
  padding: 0.55rem;
  border-radius: 14px;
  border: 1.5px solid var(--cc-border);
  background: var(--cc-surface-soft);
  color: var(--cc-text);
  cursor: pointer;
}

.theme-card.selected {
  border-color: var(--cc-focus-border);
  box-shadow: 0 0 0 2px var(--cc-focus-ring);
}

.theme-preview {
  width: 100%;
  height: 36px;
  border-radius: 9px;
}

.theme-label {
  font-size: 0.8rem;
  font-weight: 700;
}

.feedback-banner {
  padding: 0.55rem 0.8rem;
  border-radius: 10px;
  font-size: 0.82rem;
  font-weight: 600;
}

.feedback-banner.success {
  background: rgba(22, 163, 74, 0.14);
  color: #15803d;
}

.feedback-banner.error {
  background: rgba(220, 38, 38, 0.14);
  color: #b91c1c;
}

.modal-footer-row {
  display: flex;
  justify-content: flex-end;
  padding-top: 0.2rem;
}

.primary-action-btn {
  border: none;
  border-radius: 12px;
  padding: 0.6rem 1.25rem;
  font-size: 0.88rem;
  font-weight: 800;
  background: var(--cc-accent-bg);
  color: var(--cc-accent-text);
  box-shadow: 0 4px 12px var(--cc-accent-shadow);
  cursor: pointer;
}

.primary-action-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.danger-zone {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  margin-top: 0.35rem;
  padding: 1rem;
  border-radius: 14px;
  border: 1px solid rgba(220, 38, 38, 0.35);
  background: rgba(220, 38, 38, 0.05);
}

.danger-title {
  margin: 0;
  font-size: 0.92rem;
  font-weight: 800;
  color: #dc2626;
}

.danger-desc {
  margin: 0;
  font-size: 0.78rem;
  color: var(--cc-text-sub);
  line-height: 1.5;
}

.danger-action-btn {
  border: none;
  border-radius: 12px;
  padding: 0.58rem 1.15rem;
  font-size: 0.84rem;
  font-weight: 800;
  background: #dc2626;
  color: #ffffff;
  cursor: pointer;
}

.danger-action-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.privacy-card {
  padding: 0.9rem 1rem;
  border-radius: 14px;
  background: var(--cc-surface-soft);
  border: 1px solid var(--cc-border);
}

.privacy-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-bottom: 0.35rem;
}

.privacy-pill {
  font-size: 0.68rem;
  font-weight: 800;
  padding: 0.14rem 0.5rem;
  border-radius: 999px;
  background: rgba(22, 163, 74, 0.14);
  color: #15803d;
}

.privacy-desc {
  margin: 0 0 0.65rem;
  font-size: 0.78rem;
  color: var(--cc-text-sub);
  line-height: 1.5;
}

.privacy-note {
  margin: 0.45rem 0 0;
  font-size: 0.72rem;
  color: var(--cc-text-muted);
}

.friend-code-row {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  flex-wrap: wrap;
}

.friend-code-value {
  flex: 1;
  min-width: 150px;
  padding: 0.48rem 0.75rem;
  border-radius: 10px;
  background: var(--cc-surface);
  border: 1.5px solid var(--cc-border-strong);
  font-size: 0.98rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  color: var(--cc-text);
  text-align: center;
  user-select: all;
}

.mini-outline-btn {
  border: 1px solid var(--cc-border-strong);
  background: var(--cc-surface);
  color: var(--cc-text);
  font-size: 0.76rem;
  font-weight: 700;
  padding: 0.44rem 0.72rem;
  border-radius: 10px;
  cursor: pointer;
}

.mini-outline-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.privacy-toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.85rem;
  cursor: pointer;
}

.privacy-checkbox {
  width: 20px;
  height: 20px;
  flex-shrink: 0;
  accent-color: #d97706;
  cursor: pointer;
}

.blocked-list {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}

.blocked-row {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  padding: 0.45rem 0.55rem;
  border-radius: 10px;
  background: var(--cc-surface);
  border: 1px solid var(--cc-border);
}

.blocked-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  font-size: 0.76rem;
  font-weight: 800;
  flex-shrink: 0;
}

.blocked-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.blocked-name {
  font-size: 0.84rem;
  font-weight: 700;
  color: var(--cc-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.blocked-id {
  font-size: 0.72rem;
  color: var(--cc-text-muted);
}

.totp-status-pill {
  font-size: 0.68rem;
  font-weight: 800;
  padding: 0.14rem 0.55rem;
  border-radius: 999px;
  background: var(--cc-surface-muted);
  color: var(--cc-text-muted);
}

.totp-status-pill.enabled {
  background: rgba(22, 163, 74, 0.15);
  color: #15803d;
}

.totp-setup-box {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}

.totp-qr-wrap {
  display: flex;
  justify-content: center;
  padding: 0.8rem;
  border-radius: 14px;
  background: #ffffff;
  border: 1px solid var(--cc-border);
}

.totp-qr-img {
  width: 196px;
  height: 196px;
  display: block;
}

.totp-secret-code {
  flex: 1;
  min-width: 140px;
  padding: 0.42rem 0.65rem;
  border-radius: 10px;
  background: var(--cc-surface);
  border: 1px solid var(--cc-border-strong);
  font-size: 0.76rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: var(--cc-text);
  word-break: break-all;
  user-select: all;
}

.totp-code-input {
  text-align: center;
  font-size: 1.15rem;
  font-weight: 800;
  letter-spacing: 0.25em;
}

.totp-btn-row {
  display: flex;
  justify-content: flex-end;
  gap: 0.45rem;
  flex-wrap: wrap;
}

.text-danger-note {
  color: #dc2626;
}
</style>
