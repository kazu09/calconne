<template>
  <div
    class="activity-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label="アクティビティ"
    @click.self="emit('close')"
  >
    <div class="activity-drawer">
      <div class="drawer-header">
        <div class="drawer-title-group">
          <h2 class="drawer-title">アクティビティ</h2>
          <span v-if="unreadCount > 0" class="drawer-badge">{{ unreadCount }}</span>
        </div>
        <div class="drawer-header-actions">
          <button
            v-if="unreadCount > 0"
            type="button"
            class="mark-all-btn"
            @click="emit('mark-all-read')"
          >
            すべて既読
          </button>
          <button type="button" class="close-btn" aria-label="閉じる" @click="emit('close')">
            ×
          </button>
        </div>
      </div>

      <div class="drawer-body">
        <div v-if="activities.length === 0" class="activity-empty">
          まだアクティビティはありません。<br />
          メンション・リアクション・フレンド申請・ルーム招待がここに届きます。
        </div>

        <ul v-else class="list-unstyled mb-0 activity-list">
          <li v-for="item in activities" :key="item.id">
            <button
              type="button"
              class="activity-card"
              :class="{ unread: !item.isRead }"
              @click="emit('select-activity', item)"
            >
              <span class="activity-kind-badge" :class="`kind-${item.kind}`">
                {{ kindLabel(item.kind) }}
              </span>
              <div class="activity-content">
                <p class="activity-summary">{{ item.summary }}</p>
                <span class="activity-time">{{ item.time }}</span>
              </div>
              <span v-if="!item.isRead" class="activity-unread-dot" aria-label="未読" />
            </button>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue';
import type { ActivityItem, ActivityKind } from '@/types/chat';

const props = defineProps<{
  activities: ActivityItem[];
}>();

const emit = defineEmits<{
  close: [];
  'mark-all-read': [];
  'select-activity': [item: ActivityItem];
}>();

const unreadCount = computed(() => props.activities.filter((a) => !a.isRead).length);

function kindLabel(kind: ActivityKind): string {
  switch (kind) {
    case 'mention':
      return '@';
    case 'reaction':
      return '☺';
    case 'friend_request':
      return '申請';
    case 'friend_accepted':
      return '承認';
    case 'room_invite':
      return '招待';
    case 'announcement':
      return '運営';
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
});
</script>

<style scoped>
.activity-backdrop {
  position: fixed;
  inset: 0;
  z-index: 950;
  background: rgba(15, 18, 28, 0.35);
  backdrop-filter: blur(2px);
  display: flex;
  justify-content: flex-end;
}

.activity-drawer {
  width: 100%;
  max-width: 390px;
  height: 100%;
  background: var(--cc-surface);
  color: var(--cc-text);
  border-left: 1px solid var(--cc-border);
  box-shadow: -12px 0 36px rgba(0, 0, 0, 0.18);
  display: flex;
  flex-direction: column;
}

.drawer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1rem 1.25rem;
  border-bottom: 1px solid var(--cc-border);
  flex-shrink: 0;
}

.drawer-title-group {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.drawer-title {
  margin: 0;
  font-size: 1.08rem;
  font-weight: 800;
}

.drawer-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 0.4rem;
  border-radius: 999px;
  background: #ea580c;
  color: #ffffff;
  font-size: 0.72rem;
  font-weight: 800;
}

.drawer-header-actions {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.mark-all-btn {
  border: 1px solid var(--cc-border-strong);
  background: var(--cc-surface-soft);
  color: var(--cc-text);
  font-size: 0.74rem;
  font-weight: 700;
  padding: 0.25rem 0.6rem;
  border-radius: 999px;
  cursor: pointer;
}

.mark-all-btn:hover {
  background: var(--cc-sidebar-hover-bg);
}

.close-btn {
  border: none;
  background: var(--cc-surface-muted);
  color: var(--cc-text);
  width: 30px;
  height: 30px;
  border-radius: 50%;
  font-size: 1.15rem;
  line-height: 1;
  cursor: pointer;
}

.drawer-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0.85rem;
}

.activity-empty {
  text-align: center;
  padding: 2.5rem 1.25rem;
  font-size: 0.86rem;
  color: var(--cc-text-muted);
  line-height: 1.65;
}

.activity-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.activity-card {
  display: flex;
  align-items: flex-start;
  gap: 0.65rem;
  width: 100%;
  border: 1px solid var(--cc-border);
  background: var(--cc-surface-soft);
  color: var(--cc-text);
  border-radius: 14px;
  padding: 0.7rem 0.8rem;
  text-align: left;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.activity-card:hover {
  background: var(--cc-sidebar-hover-bg);
}

.activity-card.unread {
  background: var(--cc-surface);
  border-color: var(--cc-focus-border);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.06);
}

.activity-kind-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 32px;
  height: 26px;
  padding: 0 0.35rem;
  border-radius: 8px;
  font-size: 0.72rem;
  font-weight: 800;
  flex-shrink: 0;
}

.kind-mention {
  background: rgba(234, 88, 12, 0.16);
  color: #c2410c;
}

.kind-reaction {
  background: rgba(245, 158, 11, 0.2);
  color: #b45309;
}

.kind-friend_request,
.kind-friend_accepted {
  background: rgba(22, 163, 74, 0.15);
  color: #15803d;
}

.kind-room_invite {
  background: rgba(37, 99, 235, 0.14);
  color: #1d4ed8;
}

.kind-announcement {
  background: rgba(217, 119, 6, 0.2);
  color: #b45309;
}

.activity-content {
  flex: 1;
  min-width: 0;
}

.activity-summary {
  margin: 0 0 0.2rem;
  font-size: 0.84rem;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.activity-time {
  font-size: 0.72rem;
  color: var(--cc-text-muted);
}

.activity-unread-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #ea580c;
  flex-shrink: 0;
  margin-top: 0.35rem;
}
</style>
