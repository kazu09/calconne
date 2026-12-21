<template>
  <main class="audit-page">
    <header>
      <strong>CalConne</strong>
      <h1>監査専用画面</h1>
    </header>
    <form v-if="!token" class="audit-box" @submit.prevent="submit">
      <label
        >操作<select v-model="mode" :disabled="busy" class="form-select" @change="clear">
          <option value="login">監査ログイン</option>
          <option value="setup">初回設定</option>
          <option value="recover">パスワードの復旧</option>
        </select></label
      >
      <template v-if="mode === 'setup'">
        <strong v-if="!qr">1 / 2　初期設定ファイルの確認</strong>
        <p v-if="!qr">initial-auditor.json の password と secret を入力してください。</p>
        <template v-else>
          <strong>2 / 2　認証アプリの登録</strong>
          <p>
            認証アプリでこのQRコードを読み取ってください。同じ端末で設定する場合は、アプリの手動登録でファイルの
            secret を入力してください。
          </p>
          <img class="mx-auto img-fluid" :src="qr" alt="監査用の認証アプリ登録用QRコード" />
          <small
            >登録キーの控えは安全な場所に保管してください。QRコードは他の人に見せないでください。</small
          >
        </template>
      </template>
      <label v-if="mode === 'recover'"
        >リカバリーコード<input
          v-model.trim="code"
          required
          class="form-control"
          autocomplete="off"
      /></label>
      <label v-else-if="!qr"
        >{{ mode === 'setup' ? '仮パスワード' : '監査パスワード'
        }}<input
          type="password"
          v-model="password"
          required
          autocomplete="current-password"
          class="form-control"
      /></label>
      <label v-if="mode === 'setup' && !qr"
        >シークレットキー（secret）
        <input
          v-model.trim="secret"
          class="form-control"
          type="password"
          autocomplete="off"
          required
        />
      </label>
      <label v-if="mode === 'recover' || qr"
        >新しいパスワード（12文字以上）<input
          type="password"
          minlength="12"
          required
          autocomplete="new-password"
          v-model="next"
          class="form-control"
      /></label>
      <label v-if="mode === 'recover' || qr">
        新しいパスワード（確認）
        <input
          v-model="confirmPassword"
          type="password"
          required
          autocomplete="new-password"
          placeholder="もう一度入力してください"
          class="form-control"
        />
      </label>
      <label v-if="mode !== 'setup' || qr"
        >認証アプリの6桁コード<input
          v-model.trim="totp"
          pattern="[0-9]{6}"
          inputmode="numeric"
          required
          autocomplete="one-time-code"
          class="form-control"
      /></label>
      <button class="btn btn-warning" :disabled="busy">
        {{
          mode === 'setup'
            ? qr
              ? '設定を完了してログイン'
              : 'QRコードを表示'
            : mode === 'recover'
              ? '再設定'
              : 'ログイン'
        }}
      </button>
      <button
        v-if="qr"
        type="button"
        class="btn btn-outline-secondary"
        :disabled="busy"
        @click="clear"
      >
        最初に戻る
      </button>
      <a href="/">通常のログインへ</a>
    </form>
    <template v-else>
      <div class="d-flex gap-2">
        <button class="btn btn-outline-secondary" @click="load">通報を更新</button
        ><button class="btn btn-outline-secondary" @click="logout">ログアウト</button>
      </div>
      <p v-if="!reports.length">通報はありません。</p>
      <article v-for="r in reports" :key="r.id" class="audit-box">
        <strong
          >{{ r.roomName }} · {{ new Date(r.createdAt).toLocaleString() }}
          {{ r.deleted ? '（削除済み）' : '' }}</strong
        >
        <blockquote>{{ r.text || '画像投稿' }}</blockquote>
        <p>通報理由　{{ r.reason }}</p>
        <button v-if="selected !== r.id" class="btn btn-outline-secondary" @click="select(r.id)">
          投稿者の照会
        </button>
        <form v-else @submit.prevent="identify">
          <p>この操作は監査ログに記録されます。</p>
          <label
            >照会理由<textarea
              class="form-control"
              v-model.trim="reason"
              required
              maxlength="500"
            />
          </label>
          <button class="btn btn-warning" :disabled="busy || !reason">この投稿のみ特定する</button>
          <button type="button" class="btn btn-secondary ms-2" @click="select('')">閉じる</button>
          <p v-if="author" class="mt-2">
            {{ author.displayName }}（@{{ author.loginId }}）<br />ID　{{ author.userId }}
          </p>
        </form>
      </article>
    </template>
    <p role="status">{{ status }}</p>
  </main>
</template>
<script setup lang="ts">
import { ref, onUnmounted } from 'vue';
import type { AuditAuthor, ReportSummary } from '@/types/chat';
import { auditRequest } from '@/api/audit';
const mode = ref('login'),
  secret = ref(''),
  qr = ref(''),
  token = ref(''),
  password = ref(''),
  next = ref(''),
  confirmPassword = ref(''),
  code = ref(''),
  totp = ref(''),
  status = ref(''),
  busy = ref(false);
const reports = ref<ReportSummary[]>([]),
  selected = ref(''),
  reason = ref(''),
  author = ref<AuditAuthor | null>(null);
let timer: number | undefined;
function clear() {
  confirmPassword.value = '';
  qr.value = secret.value = '';
  password.value = next.value = code.value = totp.value = status.value = '';
}
function select(id: string) {
  selected.value = id;
  reason.value = '';
  author.value = null;
}
function forget() {
  clearTimeout(timer);
  select('');
  reports.value = [];
  token.value = '';
}
onUnmounted(forget);
async function run(fn: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  status.value = '';
  try {
    await fn();
  } catch (e) {
    status.value = e instanceof Error ? e.message : '通信に失敗しました。';
  } finally {
    busy.value = false;
  }
}
async function refresh() {
  const proof = token.value;
  const result = await auditRequest<ReportSummary[]>('reports', proof);
  if (token.value === proof) reports.value = result;
}
function load() {
  return run(refresh);
}
function submit() {
  return run(async () => {
    if (mode.value === 'setup' && !qr.value) {
      const info = await auditRequest<{ qrDataUrl: string }>('setup', '', {
        password: password.value,
        secret: secret.value,
      });
      qr.value = info.qrDataUrl;
      secret.value = '';
      return;
    }
    if (mode.value !== 'login' && next.value !== confirmPassword.value) {
      status.value = '新しいパスワードが一致しません。';
      return;
    }
    const body = { totp: totp.value, newPassword: next.value || undefined };
    if (mode.value === 'recover') {
      await auditRequest('recover', '', { ...body, code: code.value });
      clear();
      mode.value = 'login';
      status.value = '再設定しました。次の認証コードでログインしてください。';
      return;
    }
    const result = await auditRequest<{ token: string }>('login', '', {
      ...body,
      password: password.value,
    });
    clear();
    mode.value = 'login';
    token.value = result.token;
    timer = window.setTimeout(forget, 30 * 60_000);
    await refresh();
  });
}
function identify() {
  return run(async () => {
    const reportId = selected.value;
    author.value = null;
    const result = await auditRequest<AuditAuthor>('identify', token.value, {
      reportId,
      reason: reason.value,
    });
    if (selected.value === reportId) author.value = result;
  });
}
async function logout() {
  const proof = token.value;
  forget();
  await run(async () => {
    await auditRequest('logout', proof, {});
  });
}
</script>
<style scoped>
.audit-page {
  max-width: 680px;
  margin: 5vh auto;
  padding: 1rem;
  color: var(--cc-text);
  overflow-wrap: anywhere;
}
.audit-page h1 {
  font-size: 1.5rem;
  margin: 1rem 0;
}
.audit-box {
  display: grid;
  gap: 0.85rem;
  margin: 1rem 0;
  padding: 1.3rem;
  border: 1px solid var(--cc-border);
  border-radius: 1rem;
  background: var(--cc-surface-soft);
}
.audit-box label {
  display: block;
  font-weight: 600;
  margin-bottom: 0.6rem;
}
.audit-box blockquote {
  white-space: pre-wrap;
  background: var(--cc-surface);
  padding: 0.7rem;
}
</style>
