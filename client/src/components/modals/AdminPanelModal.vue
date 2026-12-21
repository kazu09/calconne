<template>
  <div
    class="modal-backdrop-custom"
    role="dialog"
    aria-modal="true"
    aria-label="管理者パネル"
    @click.self="emit('close')"
  >
    <div class="admin-modal">
      <div class="modal-header-row">
        <div>
          <h2 class="modal-title">管理者パネル</h2>
          <p class="modal-subtitle">お知らせ配信・ユーザー管理・企業向け登録制限を管理します</p>
        </div>
        <button type="button" class="close-btn" aria-label="閉じる" @click="emit('close')">
          ×
        </button>
      </div>

      <div class="admin-tabs" role="tablist">
        <button
          type="button"
          class="admin-tab"
          :class="{ active: activeTab === 'announcements' }"
          @click="activeTab = 'announcements'"
        >
          お知らせ配信
        </button>
        <button
          type="button"
          class="admin-tab"
          :class="{ active: activeTab === 'users' }"
          @click="openUsersTab"
        >
          ユーザー管理
        </button>
        <button
          type="button"
          class="admin-tab"
          :class="{ active: activeTab === 'policy' }"
          @click="openPolicyTab"
        >
          登録・企業設定
        </button>
        <button
          type="button"
          class="admin-tab"
          :class="{ active: activeTab === 'moderation' }"
          @click="activeTab = 'moderation'"
        >
          通報・監査
        </button>
      </div>

      <ModerationPanel
        v-if="activeTab === 'moderation'"
        :token="token"
        :on-delete-message="onDeleteMessage"
      />
      <!-- タブ1: お知らせ配信 -->
      <template v-else-if="activeTab === 'announcements'">
        <form class="create-form" @submit.prevent="submitAnnouncement">
          <div class="field-group">
            <span class="field-label">種別</span>
            <div class="severity-tabs">
              <button
                v-for="opt in severityOptions"
                :key="opt.id"
                type="button"
                class="severity-tab"
                :class="[`sev-${opt.id}`, { active: severity === opt.id }]"
                @click="severity = opt.id"
              >
                {{ opt.label }}
              </button>
            </div>
          </div>

          <div class="field-group">
            <label for="annTitle" class="field-label">タイトル</label>
            <input
              id="annTitle"
              v-model="title"
              type="text"
              required
              maxlength="60"
              class="form-control admin-input"
              placeholder="例: 本日 23:00〜24:00 メンテナンスのお知らせ"
            />
          </div>

          <div class="field-group">
            <label for="annBody" class="field-label">内容</label>
            <textarea
              id="annBody"
              v-model="body"
              rows="3"
              required
              maxlength="500"
              class="form-control admin-input"
              placeholder="例: サーバーアップデートのため一時的に接続が切れる場合があります。"
            />
          </div>

          <div v-if="feedback" class="feedback-banner" :class="feedbackType">
            {{ feedback }}
          </div>

          <div class="form-footer">
            <button
              type="submit"
              class="primary-action-btn"
              :disabled="submitting || !title.trim() || !body.trim()"
            >
              {{ submitting ? '配信中...' : '全ユーザーへ配信する' }}
            </button>
          </div>
        </form>

        <div class="history-section">
          <h3 class="history-title">配信済みのお知らせ</h3>
          <p v-if="announcements.length === 0" class="history-empty">
            まだ配信されたお知らせはありません
          </p>
          <ul v-else class="list-unstyled mb-0 history-list">
            <li v-for="item in announcements" :key="item.id" class="history-card">
              <div class="history-top">
                <div class="history-badges">
                  <span class="sev-badge" :class="`sev-${item.severity}`">
                    {{ severityLabel(item.severity) }}
                  </span>
                  <span class="state-badge" :class="{ active: item.isActive }">
                    {{ item.isActive ? 'バナー表示中' : '非表示' }}
                  </span>
                </div>
                <span class="history-time">{{ item.time }}</span>
              </div>
              <div class="history-item-title">{{ item.title }}</div>
              <div class="history-item-body">{{ item.body }}</div>
              <div class="history-actions">
                <button
                  type="button"
                  class="mini-btn"
                  @click="handleToggle(item.id, !item.isActive)"
                >
                  {{ item.isActive ? 'バナーを非表示' : 'バナーを再表示' }}
                </button>
                <button type="button" class="mini-danger-btn" @click="handleDelete(item.id)">
                  削除
                </button>
              </div>
            </li>
          </ul>
        </div>
      </template>

      <!-- タブ2: ユーザー管理 -->
      <div v-else-if="activeTab === 'users'" class="users-panel">
        <p class="privacy-boundary-note">
          プライバシー保護のため、管理者は他ユーザーの非公開ルームやDMのメッセージ内容を閲覧できません。
        </p>

        <div class="stats-grid">
          <div class="stat-card">
            <span class="stat-label">総ユーザー</span>
            <strong class="stat-value">{{ users.length }}</strong>
          </div>
          <div class="stat-card">
            <span class="stat-label">オンライン</span>
            <strong class="stat-value stat-online">{{ onlineCount }}</strong>
          </div>
          <div class="stat-card">
            <span class="stat-label">2段階認証済み</span>
            <strong class="stat-value stat-totp">{{ totpEnabledCount }}</strong>
          </div>
          <div class="stat-card">
            <span class="stat-label">利用停止中</span>
            <strong class="stat-value stat-banned">{{ bannedCount }}</strong>
          </div>
        </div>

        <!-- 発行された仮パスワード表示カード（新規作成・リセット共通） -->
        <div v-if="issuedTempCredential" class="temp-pw-card" role="status">
          <div class="temp-pw-header">
            <strong>
              {{ issuedTempCredential.title }}（{{ issuedTempCredential.displayName }} / @{{
                issuedTempCredential.loginId
              }}）
            </strong>
            <button
              type="button"
              class="temp-pw-close"
              aria-label="閉じる"
              @click="issuedTempCredential = null"
            >
              ×
            </button>
          </div>
          <p class="temp-pw-desc">
            以下の仮パスワードを本人に安全な方法でお伝えください。次回ログイン時に新しいパスワードへの変更が必須になります。
          </p>
          <div class="code-copy-row">
            <code class="issued-code-value">{{ issuedTempCredential.temporaryPassword }}</code>
            <button type="button" class="mini-btn" @click="copyIssuedTempPassword">
              {{ copiedTempPw ? 'コピー済み' : 'コピー' }}
            </button>
          </div>
        </div>

        <div class="users-toolbar">
          <input
            v-model="userQuery"
            type="search"
            class="form-control admin-input flex-grow-1"
            placeholder="ユーザーID・表示名で検索..."
            aria-label="ユーザーを検索"
          />
          <button
            type="button"
            class="mini-primary-action-btn"
            @click="
              createReason = '';
              isCreatingUser = !isCreatingUser;
            "
          >
            {{ isCreatingUser ? '閉じる' : '+ ユーザー作成' }}
          </button>
          <button type="button" class="mini-btn" :disabled="loadingUsers" @click="loadUsers">
            {{ loadingUsers ? '読込中...' : '更新' }}
          </button>
        </div>

        <!-- 管理者による新規ユーザー作成フォーム -->
        <form v-if="isCreatingUser" class="create-user-card" @submit.prevent="submitCreateUser">
          <h3 class="history-title mb-2">社員・メンバーアカウント発行</h3>
          <div class="create-user-fields">
            <input
              v-model="newUserLoginId"
              type="text"
              required
              maxlength="20"
              class="form-control admin-input"
              placeholder="ユーザーID（半角英数字3〜20文字）"
            />
            <input
              v-model="newUserDisplayName"
              type="text"
              required
              maxlength="20"
              class="form-control admin-input"
              placeholder="表示名（例: 山田 太郎）"
            />
          </div>
          <label class="d-block mt-2 small"
            >仮パスワードの発行理由（必須）
            <textarea
              v-model.trim="createReason"
              required
              maxlength="500"
              rows="2"
              class="form-control admin-input"
              placeholder="監査ログに記録されます。パスワードは入力しないでください。"
            ></textarea>
          </label>
          <div class="form-footer mt-2">
            <button
              type="submit"
              class="primary-action-btn"
              :disabled="
                !createReason ||
                creatingUser ||
                !newUserLoginId.trim() ||
                !newUserDisplayName.trim()
              "
            >
              {{ creatingUser ? '発行中...' : '仮パスワード付きで作成' }}
            </button>
          </div>
        </form>

        <div v-if="userFeedback" class="feedback-banner" :class="userFeedbackType">
          {{ userFeedback }}
        </div>

        <p v-if="loadingUsers && users.length === 0" class="history-empty">
          ユーザー一覧を読み込んでいます...
        </p>
        <p v-else-if="filteredUsers.length === 0" class="history-empty">
          一致するユーザーが見つかりません
        </p>
        <ul v-else class="list-unstyled mb-0 users-list">
          <li
            v-for="u in filteredUsers"
            :key="u.id"
            class="user-card"
            :class="{ banned: u.isBanned }"
          >
            <div class="user-card-main">
              <span class="user-avatar-wrap">
                <span class="user-avatar" :style="getAvatarStyle(u.avatarColor)">
                  {{ u.displayName.slice(0, 1) || '?' }}
                </span>
                <span class="user-status-dot" :class="{ online: u.online }" />
              </span>
              <div class="user-card-meta">
                <div class="user-name-line">
                  <strong class="user-display-name">{{ u.displayName }}</strong>
                  <span v-if="u.id === currentUserId" class="self-tag">あなた</span>
                  <span class="role-badge" :class="`role-${u.role}`">
                    {{ u.role === 'admin' ? '管理者' : '一般' }}
                  </span>
                  <span class="totp-badge" :class="{ unset: !u.totpEnabled }">
                    {{ u.totpEnabled ? '2段階認証設定済み' : '2段階認証未設定' }}
                  </span>
                  <span v-if="u.mustChangePassword" class="temp-pw-badge">仮PW未変更</span>
                  <span v-if="u.isBanned" class="banned-badge">利用停止中</span>
                </div>
                <div class="user-sub-line">
                  <span>@{{ u.loginId }}</span>
                  <span>・登録: {{ formatDate(u.createdAt) }}</span>
                </div>
              </div>
            </div>

            <div v-if="u.id !== currentUserId" class="user-card-actions">
              <button
                type="button"
                class="mini-btn"
                :disabled="busyUserId === u.id || u.isBanned"
                title="パスワード忘れ時に仮パスワードを発行"
                @click="
                  resetReason = '';
                  confirmResetPwUserId = u.id;
                "
              >
                仮PW発行
              </button>

              <button
                v-if="u.totpEnabled && u.role !== 'admin'"
                type="button"
                class="mini-btn"
                :disabled="busyUserId === u.id"
                title="スマホ紛失時などに2段階認証（Authenticator）登録を解除"
                @click="confirmResetTotpUserId = u.id"
              >
                2段階認証解除
              </button>

              <button
                type="button"
                class="mini-btn"
                :disabled="busyUserId === u.id || u.isBanned"
                @click="handleSetRole(u.id, u.role === 'admin' ? 'user' : 'admin')"
              >
                {{ u.role === 'admin' ? '一般に戻す' : '管理者にする' }}
              </button>

              <button
                v-if="!u.isBanned"
                type="button"
                class="mini-danger-btn"
                :disabled="busyUserId === u.id || u.role === 'admin'"
                :title="
                  u.role === 'admin'
                    ? '先に一般ユーザーへ戻してください'
                    : 'アカウントを利用停止にする'
                "
                @click="confirmBanUserId = u.id"
              >
                利用停止
              </button>
              <button
                v-else
                type="button"
                class="mini-restore-btn"
                :disabled="busyUserId === u.id"
                @click="handleSetBanned(u.id, false)"
              >
                停止解除
              </button>
            </div>

            <div v-if="confirmResetPwUserId === u.id" class="ban-confirm">
              <span class="ban-confirm-text">
                {{ u.displayName }} (@{{ u.loginId }})
                の仮パスワードを発行しますか？（既存ログインは切断され、次回ログイン時にパスワード変更が必要になります）
              </span>
              <label class="d-block mt-2 small"
                >仮パスワードの発行理由（必須）
                <textarea
                  v-model.trim="resetReason"
                  required
                  maxlength="500"
                  rows="2"
                  class="form-control admin-input"
                  placeholder="監査ログに記録されます。パスワードは入力しないでください。"
                ></textarea>
              </label>
              <div class="ban-confirm-actions">
                <button
                  type="button"
                  class="mini-danger-btn"
                  :disabled="!resetReason || busyUserId === u.id"
                  @click="handleResetPassword(u.id)"
                >
                  仮パスワードを発行
                </button>
                <button type="button" class="mini-btn" @click="confirmResetPwUserId = null">
                  中止
                </button>
              </div>
            </div>

            <div v-if="confirmResetTotpUserId === u.id && u.role !== 'admin'" class="ban-confirm">
              <span class="ban-confirm-text">
                {{ u.displayName }} (@{{ u.loginId }})
                の二要素認証（Authenticator）を解除しますか？（パスワードのみでログインできるようになります）
              </span>
              <div class="ban-confirm-actions">
                <button
                  type="button"
                  class="mini-danger-btn"
                  :disabled="busyUserId === u.id"
                  @click="handleResetTotp(u.id)"
                >
                  2FA解除を実行
                </button>
                <button type="button" class="mini-btn" @click="confirmResetTotpUserId = null">
                  中止
                </button>
              </div>
            </div>

            <div v-if="confirmBanUserId === u.id" class="ban-confirm">
              <span class="ban-confirm-text">
                {{ u.displayName }} (@{{ u.loginId }})
                を利用停止にしますか？（即時ログアウトされます）
              </span>
              <div class="ban-confirm-actions">
                <button
                  type="button"
                  class="mini-danger-btn"
                  :disabled="busyUserId === u.id"
                  @click="handleSetBanned(u.id, true)"
                >
                  利用停止を実行
                </button>
                <button type="button" class="mini-btn" @click="confirmBanUserId = null">
                  中止
                </button>
              </div>
            </div>
          </li>
        </ul>
      </div>

      <!-- タブ3: 登録・企業設定 -->
      <div v-else class="policy-panel">
        <p v-if="loadingPolicy && !policy" class="history-empty">設定を読み込んでいます...</p>
        <template v-else-if="policy">
          <div class="policy-card">
            <h3 class="history-title">新規アカウント登録の制御（企業内限定設定）</h3>
            <p class="policy-desc">
              社外からの勝手なアカウント作成を防ぐため、新規登録の受付方法を選べます。変更は即座にログイン画面へ反映されます。
            </p>
            <div class="policy-mode-list">
              <label
                v-for="opt in registrationModeOptions"
                :key="opt.id"
                class="policy-choice-card"
                :class="{ selected: policy.registrationMode === opt.id }"
              >
                <input
                  type="radio"
                  name="registrationMode"
                  :value="opt.id"
                  :checked="policy.registrationMode === opt.id"
                  :disabled="savingPolicy"
                  @change="handleUpdateRegistrationMode(opt.id)"
                />
                <div>
                  <div class="policy-choice-title">{{ opt.label }}</div>
                  <div class="policy-choice-desc">{{ opt.description }}</div>
                </div>
              </label>
            </div>
          </div>

          <div class="policy-card">
            <div class="policy-card-header">
              <h3 class="history-title mb-0">企業・組織の登録招待コード</h3>
              <span class="state-badge" :class="{ active: policy.registrationMode === 'invite' }">
                {{ policy.registrationMode === 'invite' ? '有効中' : '待機中（招待制で有効）' }}
              </span>
            </div>
            <p class="policy-desc mt-1">
              「招待コード制」を選んでいる間、このコードを社員へ共有することで新規登録できるようになります。退職者対応などで無効化したい場合は再発行してください。
            </p>
            <div class="code-copy-row">
              <code class="issued-code-value">{{ policy.registrationInviteCode }}</code>
              <button type="button" class="mini-btn" @click="copyOrgInviteCode">
                {{ copiedOrgCode ? 'コピー済み' : 'コピー' }}
              </button>
              <button
                type="button"
                class="mini-btn"
                :disabled="savingPolicy"
                @click="handleRegenerateOrgInviteCode"
              >
                {{ savingPolicy ? '再発行中...' : '再発行' }}
              </button>
            </div>
          </div>

          <div v-if="policyFeedback" class="feedback-banner" :class="policyFeedbackType">
            {{ policyFeedback }}
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type {
  AdminRegistrationPolicy,
  AdminTempPasswordResponse,
  AdminUserItem,
  AnnouncementItem,
  AnnouncementSeverity,
  RegistrationMode,
  UserRole,
} from '@/types/chat';
import { getAvatarStyle } from '@/utils/avatarColors';

import ModerationPanel from '../audit/ModerationPanel.vue';
const props = defineProps<{
  token: string;
  onDeleteMessage: (id: string) => Promise<{ ok: boolean; error?: string }>;
  currentUserId: string;
  announcements: AnnouncementItem[];
  onCreateAnnouncement: (payload: {
    title: string;
    body: string;
    severity: AnnouncementSeverity;
  }) => Promise<{ ok: boolean; error?: string }>;
  onToggleAnnouncement: (payload: {
    announcementId: string;
    isActive: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  onDeleteAnnouncement: (announcementId: string) => Promise<{ ok: boolean; error?: string }>;
  onFetchUsers: () => Promise<{ ok: boolean; error?: string; users?: AdminUserItem[] }>;
  onSetUserRole: (payload: {
    targetUserId: string;
    role: UserRole;
  }) => Promise<{ ok: boolean; error?: string; users?: AdminUserItem[] }>;
  onSetUserBanned: (payload: {
    targetUserId: string;
    isBanned: boolean;
  }) => Promise<{ ok: boolean; error?: string; users?: AdminUserItem[] }>;
  onResetUserTotp: (
    targetUserId: string
  ) => Promise<{ ok: boolean; error?: string; users?: AdminUserItem[] }>;
  onResetUserPassword: (targetUserId: string, reason: string) => Promise<AdminTempPasswordResponse>;
  onCreateUser: (payload: {
    reason: string;
    loginId: string;
    displayName: string;
  }) => Promise<AdminTempPasswordResponse>;
  onFetchRegistrationPolicy: () => Promise<{
    ok: boolean;
    error?: string;
    policy?: AdminRegistrationPolicy;
  }>;
  onUpdateRegistrationPolicy: (payload: {
    registrationMode?: RegistrationMode;
    regenerateInviteCode?: boolean;
  }) => Promise<{ ok: boolean; error?: string; policy?: AdminRegistrationPolicy }>;
}>();

const emit = defineEmits<{
  close: [];
}>();

const activeTab = ref<'announcements' | 'users' | 'policy' | 'moderation'>('announcements');

const severity = ref<AnnouncementSeverity>('maintenance');
const title = ref('');
const body = ref('');
const submitting = ref(false);
const feedback = ref('');
const feedbackType = ref<'success' | 'error'>('success');

const users = ref<AdminUserItem[]>([]);
const loadingUsers = ref(false);
const userQuery = ref('');
const busyUserId = ref<string | null>(null);
const confirmBanUserId = ref<string | null>(null);
const confirmResetTotpUserId = ref<string | null>(null);
const confirmResetPwUserId = ref<string | null>(null);
const userFeedback = ref('');
const userFeedbackType = ref<'success' | 'error'>('success');

const isCreatingUser = ref(false);
const createReason = ref('');
const resetReason = ref('');
const newUserLoginId = ref('');
const newUserDisplayName = ref('');
const creatingUser = ref(false);
const issuedTempCredential = ref<{
  title: string;
  loginId: string;
  displayName: string;
  temporaryPassword: string;
} | null>(null);
const copiedTempPw = ref(false);

const policy = ref<AdminRegistrationPolicy | null>(null);
const loadingPolicy = ref(false);
const savingPolicy = ref(false);
const policyFeedback = ref('');
const policyFeedbackType = ref<'success' | 'error'>('success');
const copiedOrgCode = ref(false);

let copyTimer: ReturnType<typeof setTimeout> | null = null;

const severityOptions: Array<{ id: AnnouncementSeverity; label: string }> = [
  { id: 'maintenance', label: 'メンテナンス' },
  { id: 'warning', label: '重要' },
  { id: 'info', label: 'お知らせ' },
];

const registrationModeOptions: Array<{
  id: RegistrationMode;
  label: string;
  description: string;
}> = [
  {
    id: 'open',
    label: 'オープン（誰でも新規登録可）',
    description: '制限なしで誰でもアカウントを作成できます（開発・テスト向け）。',
  },
  {
    id: 'invite',
    label: '招待コード制（企業・組織向け・おすすめ）',
    description: '下の企業招待コードを入力したメンバーだけが新規登録できます。',
  },
  {
    id: 'closed',
    label: '管理者発行のみ（新規登録を完全停止）',
    description:
      '新規登録画面を閉じ、「ユーザー管理 → + ユーザー作成」からのみアカウントを発行します。',
  },
];

const onlineCount = computed(() => users.value.filter((u) => u.online).length);
const totpEnabledCount = computed(() => users.value.filter((u) => u.totpEnabled).length);
const bannedCount = computed(() => users.value.filter((u) => u.isBanned).length);

const filteredUsers = computed(() => {
  const q = userQuery.value.trim().toLowerCase();
  if (!q) {
    return users.value;
  }
  return users.value.filter(
    (u) => u.displayName.toLowerCase().includes(q) || u.loginId.toLowerCase().includes(q)
  );
});

function severityLabel(value: AnnouncementSeverity): string {
  switch (value) {
    case 'maintenance':
      return 'メンテナンス';
    case 'warning':
      return '重要';
    case 'info':
      return 'お知らせ';
  }
}

function formatDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleDateString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

async function openUsersTab(): Promise<void> {
  activeTab.value = 'users';
  await loadUsers();
}

async function openPolicyTab(): Promise<void> {
  activeTab.value = 'policy';
  await loadPolicy();
}

async function loadUsers(): Promise<void> {
  userFeedback.value = '';
  loadingUsers.value = true;
  try {
    const res = await props.onFetchUsers();
    if (!res.ok) {
      userFeedbackType.value = 'error';
      userFeedback.value = res.error ?? 'ユーザー一覧の取得に失敗しました。';
      return;
    }
    users.value = res.users ?? [];
  } finally {
    loadingUsers.value = false;
  }
}

async function loadPolicy(): Promise<void> {
  policyFeedback.value = '';
  loadingPolicy.value = true;
  try {
    const res = await props.onFetchRegistrationPolicy();
    if (!res.ok || !res.policy) {
      policyFeedbackType.value = 'error';
      policyFeedback.value = res.error ?? '登録設定の取得に失敗しました。';
      return;
    }
    policy.value = res.policy;
  } finally {
    loadingPolicy.value = false;
  }
}

async function handleUpdateRegistrationMode(nextMode: RegistrationMode): Promise<void> {
  policyFeedback.value = '';
  savingPolicy.value = true;
  try {
    const res = await props.onUpdateRegistrationPolicy({ registrationMode: nextMode });
    if (!res.ok || !res.policy) {
      policyFeedbackType.value = 'error';
      policyFeedback.value = res.error ?? '設定の更新に失敗しました。';
      return;
    }
    policy.value = res.policy;
    policyFeedbackType.value = 'success';
    policyFeedback.value = '新規登録モードを更新しました。';
  } finally {
    savingPolicy.value = false;
  }
}

async function handleRegenerateOrgInviteCode(): Promise<void> {
  policyFeedback.value = '';
  savingPolicy.value = true;
  try {
    const res = await props.onUpdateRegistrationPolicy({ regenerateInviteCode: true });
    if (!res.ok || !res.policy) {
      policyFeedbackType.value = 'error';
      policyFeedback.value = res.error ?? '招待コードの再発行に失敗しました。';
      return;
    }
    policy.value = res.policy;
    policyFeedbackType.value = 'success';
    policyFeedback.value = '新しい企業招待コードを発行しました（以前のコードは無効です）。';
  } finally {
    savingPolicy.value = false;
  }
}

async function copyOrgInviteCode(): Promise<void> {
  if (!policy.value) {
    return;
  }
  try {
    await navigator.clipboard.writeText(policy.value.registrationInviteCode);
    copiedOrgCode.value = true;
    if (copyTimer) {
      clearTimeout(copyTimer);
    }
    copyTimer = setTimeout(() => {
      copiedOrgCode.value = false;
    }, 1800);
  } catch {
    policyFeedbackType.value = 'error';
    policyFeedback.value = 'コピーに失敗しました。';
  }
}

async function copyIssuedTempPassword(): Promise<void> {
  if (!issuedTempCredential.value) {
    return;
  }
  try {
    await navigator.clipboard.writeText(issuedTempCredential.value.temporaryPassword);
    copiedTempPw.value = true;
    if (copyTimer) {
      clearTimeout(copyTimer);
    }
    copyTimer = setTimeout(() => {
      copiedTempPw.value = false;
    }, 1800);
  } catch {
    userFeedbackType.value = 'error';
    userFeedback.value = 'コピーに失敗しました。';
  }
}

async function submitCreateUser(): Promise<void> {
  userFeedback.value = '';
  creatingUser.value = true;
  try {
    const res = await props.onCreateUser({
      reason: createReason.value,
      loginId: newUserLoginId.value,
      displayName: newUserDisplayName.value,
    });
    if (!res.ok || !res.temporaryPassword || !res.loginId || !res.displayName) {
      userFeedbackType.value = 'error';
      userFeedback.value = res.error ?? 'ユーザーの作成に失敗しました。';
      return;
    }
    if (res.users) {
      users.value = res.users;
    }
    issuedTempCredential.value = {
      title: '新規アカウントを発行しました',
      loginId: res.loginId,
      displayName: res.displayName,
      temporaryPassword: res.temporaryPassword,
    };
    copiedTempPw.value = false;
    createReason.value = '';
    newUserLoginId.value = '';
    newUserDisplayName.value = '';
    isCreatingUser.value = false;
  } finally {
    creatingUser.value = false;
  }
}

async function handleResetPassword(targetUserId: string): Promise<void> {
  userFeedback.value = '';
  confirmResetPwUserId.value = null;
  busyUserId.value = targetUserId;
  try {
    const res = await props.onResetUserPassword(targetUserId, resetReason.value);
    if (!res.ok || !res.temporaryPassword || !res.loginId || !res.displayName) {
      userFeedbackType.value = 'error';
      userFeedback.value = res.error ?? '仮パスワードの発行に失敗しました。';
      return;
    }
    if (res.users) {
      users.value = res.users;
    }
    issuedTempCredential.value = {
      title: '仮パスワードを発行しました',
      loginId: res.loginId,
      displayName: res.displayName,
      temporaryPassword: res.temporaryPassword,
    };
    copiedTempPw.value = false;
  } finally {
    busyUserId.value = null;
  }
}

async function handleSetRole(targetUserId: string, role: UserRole): Promise<void> {
  userFeedback.value = '';
  confirmBanUserId.value = null;
  busyUserId.value = targetUserId;
  try {
    const res = await props.onSetUserRole({ targetUserId, role });
    if (!res.ok) {
      userFeedbackType.value = 'error';
      userFeedback.value = res.error ?? '権限の変更に失敗しました。';
      return;
    }
    if (res.users) {
      users.value = res.users;
    }
    userFeedbackType.value = 'success';
    userFeedback.value =
      role === 'admin' ? '管理者権限を付与しました。' : '一般ユーザーへ変更しました。';
  } finally {
    busyUserId.value = null;
  }
}

async function handleSetBanned(targetUserId: string, isBanned: boolean): Promise<void> {
  userFeedback.value = '';
  confirmBanUserId.value = null;
  busyUserId.value = targetUserId;
  try {
    const res = await props.onSetUserBanned({ targetUserId, isBanned });
    if (!res.ok) {
      userFeedbackType.value = 'error';
      userFeedback.value = res.error ?? 'アカウント状態の更新に失敗しました。';
      return;
    }
    if (res.users) {
      users.value = res.users;
    }
    userFeedbackType.value = 'success';
    userFeedback.value = isBanned
      ? 'アカウントを利用停止にし、アクティブなセッションを切断しました。'
      : 'アカウントの利用停止を解除しました。';
  } finally {
    busyUserId.value = null;
  }
}

async function handleResetTotp(targetUserId: string): Promise<void> {
  userFeedback.value = '';
  confirmResetTotpUserId.value = null;
  busyUserId.value = targetUserId;
  try {
    const res = await props.onResetUserTotp(targetUserId);
    if (!res.ok) {
      userFeedbackType.value = 'error';
      userFeedback.value = res.error ?? '二要素認証の解除に失敗しました。';
      return;
    }
    if (res.users) {
      users.value = res.users;
    }
    userFeedbackType.value = 'success';
    userFeedback.value = '対象ユーザーの二要素認証（Authenticator）を解除しました。';
  } finally {
    busyUserId.value = null;
  }
}

async function submitAnnouncement(): Promise<void> {
  feedback.value = '';
  submitting.value = true;
  try {
    const res = await props.onCreateAnnouncement({
      title: title.value,
      body: body.value,
      severity: severity.value,
    });
    if (!res.ok) {
      feedbackType.value = 'error';
      feedback.value = res.error ?? '配信に失敗しました。';
      return;
    }
    feedbackType.value = 'success';
    feedback.value = '全ユーザーへお知らせを配信しました。';
    title.value = '';
    body.value = '';
  } finally {
    submitting.value = false;
  }
}

async function handleToggle(announcementId: string, isActive: boolean): Promise<void> {
  const res = await props.onToggleAnnouncement({ announcementId, isActive });
  if (!res.ok && res.error) {
    feedbackType.value = 'error';
    feedback.value = res.error;
  }
}

async function handleDelete(announcementId: string): Promise<void> {
  const res = await props.onDeleteAnnouncement(announcementId);
  if (!res.ok && res.error) {
    feedbackType.value = 'error';
    feedback.value = res.error;
  }
}

function handleDocumentPointerDown(event: PointerEvent): void {
  const target = event.target as Element | null;
  if (confirmBanUserId.value && !target?.closest('.ban-confirm, .mini-danger-btn')) {
    confirmBanUserId.value = null;
  }
  if (
    (confirmResetTotpUserId.value || confirmResetPwUserId.value) &&
    !target?.closest('.ban-confirm, .mini-btn')
  ) {
    confirmResetTotpUserId.value = null;
    confirmResetPwUserId.value = null;
  }
}

function handleKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    if (confirmBanUserId.value || confirmResetTotpUserId.value || confirmResetPwUserId.value) {
      confirmBanUserId.value = null;
      confirmResetTotpUserId.value = null;
      confirmResetPwUserId.value = null;
      return;
    }
    emit('close');
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', handleDocumentPointerDown);
  document.addEventListener('keydown', handleKeyDown);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleDocumentPointerDown);
  document.removeEventListener('keydown', handleKeyDown);
  if (copyTimer) {
    clearTimeout(copyTimer);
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

.admin-modal {
  width: 100%;
  max-width: 640px;
  max-height: 90dvh;
  overflow-y: auto;
  background: var(--cc-surface);
  color: var(--cc-text);
  border: 1px solid var(--cc-border);
  border-radius: 22px;
  padding: 1.4rem 1.5rem 1.6rem;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.28);
}

.modal-header-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: 0.9rem;
}

.modal-title {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 800;
}

.modal-subtitle {
  margin: 0.2rem 0 0;
  font-size: 0.78rem;
  color: var(--cc-text-muted);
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
  flex-shrink: 0;
}

.admin-tabs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  @media (max-width: 600px) {
    grid-template-columns: repeat(2, 1fr);
  }
  gap: 0.32rem;
  padding: 0.28rem;
  border-radius: 14px;
  background: var(--cc-surface-muted);
  margin-bottom: 1.1rem;
}

.admin-tab {
  border: none;
  background: transparent;
  color: var(--cc-text-sub);
  font-size: 0.82rem;
  font-weight: 700;
  padding: 0.5rem 0.45rem;
  border-radius: 10px;
  cursor: pointer;
}

.admin-tab.active {
  background: var(--cc-surface);
  color: var(--cc-text);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
}

.create-form {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
  padding-bottom: 1.15rem;
  border-bottom: 1px solid var(--cc-border);
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.field-label {
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--cc-text-sub);
}

.severity-tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.4rem;
}

.severity-tab {
  border: 1.5px solid var(--cc-border);
  background: var(--cc-surface-soft);
  color: var(--cc-text-sub);
  border-radius: 10px;
  padding: 0.42rem;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
}

.severity-tab.active.sev-maintenance {
  border-color: #d97706;
  background: rgba(217, 119, 6, 0.14);
  color: #b45309;
}

.severity-tab.active.sev-warning {
  border-color: #dc2626;
  background: rgba(220, 38, 38, 0.12);
  color: #b91c1c;
}

.severity-tab.active.sev-info {
  border-color: #2563eb;
  background: rgba(37, 99, 235, 0.12);
  color: #1d4ed8;
}

.admin-input {
  border-radius: 12px;
  padding: 0.55rem 0.85rem;
  background: var(--cc-surface-soft);
  border: 1px solid var(--cc-border);
  color: var(--cc-text);
  font-size: 0.88rem;
}

.admin-input:focus {
  background: var(--cc-surface);
  border-color: var(--cc-focus-border);
  box-shadow: 0 0 0 3px var(--cc-focus-ring);
  color: var(--cc-text);
}

.feedback-banner {
  padding: 0.5rem 0.75rem;
  border-radius: 10px;
  font-size: 0.8rem;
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

.form-footer {
  display: flex;
  justify-content: flex-end;
}

.primary-action-btn {
  border: none;
  border-radius: 12px;
  padding: 0.58rem 1.2rem;
  font-size: 0.86rem;
  font-weight: 800;
  background: var(--cc-accent-bg);
  color: var(--cc-accent-text);
  box-shadow: 0 4px 12px var(--cc-accent-shadow);
  cursor: pointer;
}

.primary-action-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.mini-primary-action-btn {
  border: none;
  border-radius: 10px;
  padding: 0.46rem 0.8rem;
  font-size: 0.76rem;
  font-weight: 800;
  background: var(--cc-accent-bg);
  color: var(--cc-accent-text);
  cursor: pointer;
  white-space: nowrap;
}

.history-section {
  padding-top: 1rem;
}

.history-title {
  margin: 0 0 0.65rem;
  font-size: 0.9rem;
  font-weight: 800;
}

.history-empty {
  margin: 0;
  font-size: 0.82rem;
  color: var(--cc-text-muted);
}

.history-list {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.history-card {
  padding: 0.75rem 0.9rem;
  border-radius: 14px;
  background: var(--cc-surface-soft);
  border: 1px solid var(--cc-border);
}

.history-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.35rem;
}

.history-badges {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.sev-badge {
  font-size: 0.7rem;
  font-weight: 800;
  padding: 0.12rem 0.48rem;
  border-radius: 6px;
}

.sev-badge.sev-maintenance {
  background: rgba(217, 119, 6, 0.18);
  color: #b45309;
}

.sev-badge.sev-warning {
  background: rgba(220, 38, 38, 0.14);
  color: #b91c1c;
}

.sev-badge.sev-info {
  background: rgba(37, 99, 235, 0.14);
  color: #1d4ed8;
}

.state-badge {
  font-size: 0.7rem;
  font-weight: 700;
  padding: 0.12rem 0.48rem;
  border-radius: 6px;
  background: var(--cc-surface-muted);
  color: var(--cc-text-muted);
}

.state-badge.active {
  background: rgba(22, 163, 74, 0.15);
  color: #15803d;
}

.history-time {
  font-size: 0.72rem;
  color: var(--cc-text-muted);
}

.history-item-title {
  font-size: 0.88rem;
  font-weight: 800;
  margin-bottom: 0.2rem;
}

.history-item-body {
  font-size: 0.82rem;
  color: var(--cc-text-sub);
  white-space: pre-wrap;
  margin-bottom: 0.55rem;
}

.history-actions {
  display: flex;
  gap: 0.45rem;
  justify-content: flex-end;
}

.mini-btn {
  border: 1px solid var(--cc-border-strong);
  background: var(--cc-surface);
  color: var(--cc-text);
  font-size: 0.74rem;
  font-weight: 700;
  padding: 0.28rem 0.65rem;
  border-radius: 8px;
  cursor: pointer;
}

.mini-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.mini-danger-btn {
  border: none;
  background: #dc2626;
  color: #ffffff;
  font-size: 0.74rem;
  font-weight: 700;
  padding: 0.28rem 0.65rem;
  border-radius: 8px;
  cursor: pointer;
}

.mini-danger-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.mini-restore-btn {
  border: none;
  background: #16a34a;
  color: #ffffff;
  font-size: 0.74rem;
  font-weight: 700;
  padding: 0.28rem 0.65rem;
  border-radius: 8px;
  cursor: pointer;
}

.mini-restore-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.users-panel,
.policy-panel {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.privacy-boundary-note {
  margin: 0;
  padding: 0.55rem 0.75rem;
  border-radius: 10px;
  background: var(--cc-surface-soft);
  border: 1px solid var(--cc-border);
  font-size: 0.76rem;
  color: var(--cc-text-sub);
  line-height: 1.45;
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0.5rem;
}

.stat-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 0.6rem 0.5rem;
  border-radius: 12px;
  background: var(--cc-surface-soft);
  border: 1px solid var(--cc-border);
}

.stat-label {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--cc-text-muted);
}

.stat-value {
  font-size: 1.25rem;
  font-weight: 800;
  color: var(--cc-text);
}

.stat-online {
  color: #16a34a;
}

.stat-totp {
  color: #0284c7;
}

.stat-banned {
  color: #dc2626;
}

.temp-pw-card {
  padding: 0.85rem 1rem;
  border-radius: 14px;
  background: rgba(217, 119, 6, 0.1);
  border: 1.5px solid rgba(217, 119, 6, 0.4);
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}

.temp-pw-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  font-size: 0.84rem;
}

.temp-pw-close {
  border: none;
  background: transparent;
  color: var(--cc-text);
  font-size: 1.1rem;
  cursor: pointer;
  line-height: 1;
}

.temp-pw-desc {
  margin: 0;
  font-size: 0.76rem;
  color: var(--cc-text-sub);
  line-height: 1.45;
}

.code-copy-row {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  flex-wrap: wrap;
}

.issued-code-value {
  flex: 1;
  min-width: 160px;
  padding: 0.46rem 0.75rem;
  border-radius: 10px;
  background: var(--cc-surface);
  border: 1.5px solid var(--cc-border-strong);
  font-size: 0.96rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  color: var(--cc-text);
  text-align: center;
  user-select: all;
}

.users-toolbar {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.create-user-card {
  padding: 0.85rem 0.95rem;
  border-radius: 14px;
  background: var(--cc-surface-soft);
  border: 1px solid var(--cc-border-strong);
}

.create-user-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem;
}

.users-list {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.user-card {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  padding: 0.75rem 0.85rem;
  border-radius: 14px;
  background: var(--cc-surface-soft);
  border: 1px solid var(--cc-border);
}

.user-card.banned {
  border-color: rgba(220, 38, 38, 0.35);
  background: rgba(220, 38, 38, 0.04);
}

.user-card-main {
  display: flex;
  align-items: center;
  gap: 0.65rem;
}

.user-avatar-wrap {
  position: relative;
  flex-shrink: 0;
}

.user-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  font-size: 0.84rem;
  font-weight: 800;
}

.user-status-dot {
  position: absolute;
  right: -1px;
  bottom: -1px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #9ca3af;
  border: 2px solid var(--cc-surface);
}

.user-status-dot.online {
  background: #16a34a;
}

.user-card-meta {
  min-width: 0;
  flex: 1;
}

.user-name-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.user-display-name {
  font-size: 0.9rem;
  font-weight: 800;
}

.self-tag {
  font-size: 0.68rem;
  font-weight: 700;
  padding: 0.08rem 0.4rem;
  border-radius: 6px;
  background: var(--cc-surface-muted);
  color: var(--cc-text-sub);
}

.role-badge {
  font-size: 0.68rem;
  font-weight: 800;
  padding: 0.1rem 0.45rem;
  border-radius: 6px;
}

.role-badge.role-admin {
  background: rgba(217, 119, 6, 0.18);
  color: #b45309;
}

.role-badge.role-user {
  background: var(--cc-surface-muted);
  color: var(--cc-text-sub);
}

.banned-badge {
  font-size: 0.68rem;
  font-weight: 800;
  padding: 0.1rem 0.45rem;
  border-radius: 6px;
  background: rgba(220, 38, 38, 0.16);
  color: #b91c1c;
}

.totp-badge {
  font-size: 0.68rem;
  font-weight: 800;
  padding: 0.1rem 0.45rem;
  border-radius: 6px;
  background: rgba(22, 163, 74, 0.14);
  color: #15803d;
}

.totp-badge.unset {
  background: var(--cc-surface-muted);
  color: var(--cc-text-muted);
  font-weight: 700;
}

.temp-pw-badge {
  font-size: 0.68rem;
  font-weight: 800;
  padding: 0.1rem 0.45rem;
  border-radius: 6px;
  background: rgba(234, 88, 12, 0.15);
  color: #c2410c;
}

.user-sub-line {
  font-size: 0.74rem;
  color: var(--cc-text-muted);
  margin-top: 0.1rem;
}

.user-card-actions {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.ban-confirm {
  padding: 0.55rem 0.7rem;
  border-radius: 10px;
  background: rgba(220, 38, 38, 0.1);
  border: 1px solid rgba(220, 38, 38, 0.28);
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}

.ban-confirm-text {
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--cc-text);
}

.ban-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.4rem;
}

.policy-card {
  padding: 0.95rem 1rem;
  border-radius: 14px;
  background: var(--cc-surface-soft);
  border: 1px solid var(--cc-border);
}

.policy-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.policy-desc {
  margin: 0 0 0.75rem;
  font-size: 0.78rem;
  color: var(--cc-text-sub);
  line-height: 1.5;
}

.policy-mode-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.policy-choice-card {
  display: flex;
  align-items: flex-start;
  gap: 0.65rem;
  padding: 0.7rem 0.85rem;
  border-radius: 12px;
  border: 1.5px solid var(--cc-border);
  background: var(--cc-surface);
  cursor: pointer;
}

.policy-choice-card.selected {
  border-color: var(--cc-focus-border);
  box-shadow: 0 0 0 2px var(--cc-focus-ring);
}

.policy-choice-title {
  font-size: 0.85rem;
  font-weight: 700;
}

.policy-choice-desc {
  font-size: 0.74rem;
  color: var(--cc-text-muted);
  margin-top: 0.1rem;
}
</style>
