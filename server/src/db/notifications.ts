import { MAX_ACTIVITIES_FETCH, formatTimeFromIso } from './models';

import { randomUUID } from 'node:crypto';

import { DatabaseSync } from 'node:sqlite';

import {
  type ActivityItem,
  type ActivityKind,
  type AnnouncementItem,
  type AnnouncementSeverity,
  type AuthUser,
} from '../../../shared/types';

export class NotificationsRepository {
  constructor(private readonly db: DatabaseSync) {}
  listAnnouncements(includeInactive = false): AnnouncementItem[] {
    const sql = includeInactive
      ? `SELECT id, title, body, severity, is_active, created_by_name, created_at
         FROM announcements
         ORDER BY created_at DESC
         LIMIT 50`
      : `SELECT id, title, body, severity, is_active, created_by_name, created_at
         FROM announcements
         WHERE is_active = 1
         ORDER BY created_at DESC
         LIMIT 10`;

    const rows = this.db.prepare(sql).all() as Array<{
      id: string;
      title: string;
      body: string;
      severity: AnnouncementSeverity;
      is_active: number;
      created_by_name: string;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      body: row.body,
      severity: row.severity,
      isActive: row.is_active === 1,
      createdByName: row.created_by_name,
      time: formatTimeFromIso(row.created_at),
      createdAt: row.created_at,
    }));
  }

  createAnnouncement(params: {
    adminUser: AuthUser;
    rawTitle: string;
    rawBody: string;
    severity: AnnouncementSeverity;
  }): { ok: true; announcement: AnnouncementItem } | { ok: false; error: string } {
    if (params.adminUser.role !== 'admin') {
      return { ok: false, error: '管理者権限が必要です。' };
    }

    const title = params.rawTitle.trim();
    const body = params.rawBody.trim();
    const severity: AnnouncementSeverity =
      params.severity === 'maintenance' || params.severity === 'warning' ? params.severity : 'info';

    if (!title || title.length > 60) {
      return { ok: false, error: 'タイトルは1〜60文字で入力してください。' };
    }
    if (!body || body.length > 500) {
      return { ok: false, error: '本文は1〜500文字で入力してください。' };
    }

    const id = randomUUID().slice(0, 10);
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO announcements (id, title, body, severity, is_active, created_by, created_by_name, created_at)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?)`
      )
      .run(id, title, body, severity, params.adminUser.id, params.adminUser.displayName, createdAt);

    return {
      ok: true,
      announcement: {
        id,
        title,
        body,
        severity,
        isActive: true,
        createdByName: params.adminUser.displayName,
        time: formatTimeFromIso(createdAt),
        createdAt,
      },
    };
  }

  setAnnouncementActive(
    announcementId: string,
    isActive: boolean,
    requester: AuthUser
  ): { ok: true } | { ok: false; error: string } {
    if (requester.role !== 'admin') {
      return { ok: false, error: '管理者権限が必要です。' };
    }
    const res = this.db
      .prepare('UPDATE announcements SET is_active = ? WHERE id = ?')
      .run(isActive ? 1 : 0, announcementId);
    if (res.changes === 0) {
      return { ok: false, error: '対象のお知らせが見つかりません。' };
    }
    return { ok: true };
  }

  deleteAnnouncement(
    announcementId: string,
    requester: AuthUser
  ): { ok: true } | { ok: false; error: string } {
    if (requester.role !== 'admin') {
      return { ok: false, error: '管理者権限が必要です。' };
    }
    const res = this.db.prepare('DELETE FROM announcements WHERE id = ?').run(announcementId);
    if (res.changes === 0) {
      return { ok: false, error: '対象のお知らせが見つかりません。' };
    }
    return { ok: true };
  }

  // ===== アクティビティ通知 =====

  addActivity(params: {
    userId: string;
    kind: ActivityKind;
    actorName: string;
    actorLoginId: string;
    roomId?: string | null;
    roomName?: string | null;
    messageId?: string | null;
    summary: string;
  }): ActivityItem {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO activities
           (id, user_id, kind, actor_name, actor_login_id, room_id, room_name, message_id, summary, is_read, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .run(
        id,
        params.userId,
        params.kind,
        params.actorName,
        params.actorLoginId,
        params.roomId ?? null,
        params.roomName ?? null,
        params.messageId ?? null,
        params.summary,
        createdAt
      );

    return {
      id,
      kind: params.kind,
      actorName: params.actorName,
      actorLoginId: params.actorLoginId,
      roomId: params.roomId ?? null,
      roomName: params.roomName ?? null,
      messageId: params.messageId ?? null,
      summary: params.summary,
      isRead: false,
      time: formatTimeFromIso(createdAt),
      createdAt,
    };
  }

  listActivitiesForUser(userId: string): ActivityItem[] {
    const rows = this.db
      .prepare(
        `SELECT id, kind, actor_name, actor_login_id, room_id, room_name, message_id, summary, is_read, created_at
         FROM activities
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(userId, MAX_ACTIVITIES_FETCH) as Array<{
      id: string;
      kind: ActivityKind;
      actor_name: string;
      actor_login_id: string;
      room_id: string | null;
      room_name: string | null;
      message_id: string | null;
      summary: string;
      is_read: number;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      actorName: row.actor_name,
      actorLoginId: row.actor_login_id,
      roomId: row.room_id,
      roomName: row.room_name,
      messageId: row.message_id,
      summary: row.summary,
      isRead: row.is_read === 1,
      time: formatTimeFromIso(row.created_at),
      createdAt: row.created_at,
    }));
  }

  markActivitiesRead(userId: string, activityId?: string): void {
    if (activityId) {
      this.db
        .prepare('UPDATE activities SET is_read = 1 WHERE user_id = ? AND id = ?')
        .run(userId, activityId);
      return;
    }
    this.db.prepare('UPDATE activities SET is_read = 1 WHERE user_id = ?').run(userId);
  }
}
