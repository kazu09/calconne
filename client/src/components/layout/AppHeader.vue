<template>
  <header class="app-header">
    <div class="header-brand">
      <div class="brand-badge" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none">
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
      <h1 class="app-title" aria-label="CalConne">
        <span class="title-cal">Cal</span><span class="title-conne">Conne</span>
      </h1>
    </div>

    <div class="header-right">
      <button
        type="button"
        class="user-pill"
        :title="`${userName} (@${loginId}) - プロフィール設定を開く`"
        @click="emit('open-settings')"
      >
        <span class="user-initial" :style="avatarStyle">{{ userInitial }}</span>
        <span class="user-name">{{ userName }}</span>
        <span class="user-login-id">@{{ loginId }}</span>
      </button>
      <div class="status-pill" :class="{ online: connected }">
        <span class="status-dot" />
        <span>{{ connected ? 'オンライン' : '接続中...' }}</span>
      </div>
      <button
        v-if="isAdmin"
        type="button"
        class="header-action-btn admin-btn"
        title="管理者パネル（お知らせ配信・ユーザー管理）"
        @click="emit('open-admin')"
      >
        管理者パネル
      </button>
      <button
        type="button"
        class="header-action-btn activity-btn"
        title="アクティビティ"
        @click="emit('open-activity')"
      >
        <span>アクティビティ</span>
        <span v-if="unreadActivityCount > 0" class="activity-count-badge">
          {{ unreadActivityCount > 99 ? '99+' : unreadActivityCount }}
        </span>
      </button>
      <button type="button" class="header-action-btn" title="設定" @click="emit('open-settings')">
        設定
      </button>
      <button type="button" class="header-action-btn" @click="emit('logout')">ログアウト</button>
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { AvatarColor } from '@/types/chat';
import { getAvatarStyle } from '@/utils/avatarColors';

const props = defineProps<{
  connected: boolean;
  userName: string;
  loginId: string;
  avatarColor: AvatarColor;
  isAdmin: boolean;
  unreadActivityCount: number;
}>();

const emit = defineEmits<{
  logout: [];
  'open-settings': [];
  'open-activity': [];
  'open-admin': [];
}>();

const userInitial = computed(() => {
  return props.userName.trim().slice(0, 1) || '?';
});

const avatarStyle = computed(() => getAvatarStyle(props.avatarColor));
</script>

<style scoped>
.app-header {
  position: relative;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 0.7rem 1.5rem;
  background: var(--cc-header-bg);
  color: var(--cc-header-text);
  box-shadow: var(--cc-header-shadow);
  flex-shrink: 0;
}

.header-brand {
  display: flex;
  align-items: center;
  gap: 0.65rem;
}

.brand-badge {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 12px;
  background: var(--cc-logo-badge-bg);
  color: var(--cc-logo-badge-color);
  box-shadow: 0 3px 8px rgba(0, 0, 0, 0.16);
}

.app-title {
  margin: 0;
  font-family: 'Fredoka', 'Hiragino Maru Gothic ProN', 'Rounded Mplus 1c', sans-serif;
  font-size: 1.65rem;
  font-weight: 700;
  letter-spacing: -0.01em;
  line-height: 1.1;
}

.title-cal {
  color: var(--cc-logo-cal);
}

.title-conne {
  color: var(--cc-logo-conne);
}

.header-right {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.user-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.24rem 0.75rem 0.24rem 0.34rem;
  border-radius: 999px;
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--cc-header-text);
  background: var(--cc-header-pill-bg);
  border: 1px solid var(--cc-header-pill-border);
  backdrop-filter: blur(8px);
  cursor: pointer;
}

.user-initial {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  font-size: 0.72rem;
  font-weight: 800;
}

.user-name {
  max-width: 110px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-login-id {
  font-size: 0.72rem;
  font-weight: 600;
  opacity: 0.72;
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.3rem 0.8rem;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--cc-header-text);
  background: var(--cc-header-pill-bg);
  border: 1px solid var(--cc-header-pill-border);
  backdrop-filter: blur(8px);
}

.status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background-color: #d97706;
  box-shadow: 0 0 0 2px rgba(217, 119, 6, 0.25);
}

.status-pill.online .status-dot {
  background-color: #16a34a;
  box-shadow: 0 0 0 2px rgba(22, 163, 74, 0.28);
}

.header-action-btn {
  border: 1px solid var(--cc-header-pill-border);
  background: var(--cc-header-pill-bg);
  color: var(--cc-header-text);
  font-size: 0.76rem;
  font-weight: 700;
  padding: 0.32rem 0.75rem;
  border-radius: 999px;
  cursor: pointer;
  transition:
    opacity 0.15s ease,
    transform 0.12s ease;
}

.header-action-btn:hover {
  opacity: 0.85;
}

.activity-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.38rem;
}

.activity-count-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 0.32rem;
  border-radius: 999px;
  background: #ea580c;
  color: #ffffff;
  font-size: 0.68rem;
  font-weight: 800;
}
@media (max-width: 850px) {
  .app-header {
    padding: 0.35rem 0.5rem;
    gap: 0.25rem;
  }
  .header-brand,
  .user-pill,
  .status-pill {
    display: none;
  }
  .header-right {
    flex: 1;
    justify-content: space-between;
    gap: 0.2rem;
    flex-wrap: wrap;
  }
  .header-action-btn {
    font-size: 0.75rem;
    padding: 0.35rem;
  }
}
</style>
