import { hashPasswordAsync } from '../lib/auth';
import { createTemporaryPassword } from '../db/models';
import { onEvent } from './validation';
import { requiresAdminTotp, type AuthUser } from '../../../shared/types';
import { truncatePreview, userChannel, type ChatSocket, type SocketContext } from './context';

export function registerAdminHandlers(socket: ChatSocket, ctx: SocketContext): void {
  const { db, io, presence } = ctx;

  function requireAdmin(): AuthUser | null {
    const entry = presence.getSocket(socket.id);
    if (!entry) {
      return null;
    }
    const freshUser = db.auth.getUserBySessionId(socket.data.sessionId);
    if (
      !freshUser ||
      freshUser.role !== 'admin' ||
      !freshUser.totpEnabled ||
      freshUser.mustChangePassword
    ) {
      return null;
    }
    return freshUser;
  }

  onEvent(socket, 'admin:list-users', (callback) => {
    if (!requireAdmin()) {
      callback({ ok: false, error: '管理者権限が必要です。' });
      return;
    }
    callback({
      ok: true,
      users: db.users.listUsersForAdmin(presence.getOnlineUserIds()),
    });
  });

  onEvent(socket, 'admin:set-role', (payload, callback) => {
    const adminUser = requireAdmin();
    if (!adminUser) {
      callback({ ok: false, error: '管理者権限が必要です。' });
      return;
    }

    const targetUserId = payload?.targetUserId ?? '';
    const nextRole = payload?.role === 'admin' ? 'admin' : 'user';
    const result = db.users.setUserRoleById(adminUser, targetUserId, nextRole);
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    ctx.syncUpdatedUserToSockets(result.user);
    // 昇格を通知してから全端末のルーム購読を解除する。HTTPでの設定は継続できる。
    if (requiresAdminTotp(result.user)) {
      io.in(userChannel(targetUserId)).disconnectSockets(true);
    } else
      io.to(userChannel(targetUserId)).emit(
        'announcements:updated',
        db.notifications.listAnnouncements(result.user.role === 'admin')
      );

    callback({
      ok: true,
      users: db.users.listUsersForAdmin(presence.getOnlineUserIds()),
    });
  });

  onEvent(socket, 'admin:set-banned', (payload, callback) => {
    const adminUser = requireAdmin();
    if (!adminUser) {
      callback({ ok: false, error: '管理者権限が必要です。' });
      return;
    }

    const targetUserId = payload?.targetUserId ?? '';
    const isBanned = Boolean(payload?.isBanned);
    const result = db.users.setUserBanned(adminUser, targetUserId, isBanned);
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    if (isBanned) {
      const targetSocketIds = presence.getSocketsForUser(targetUserId);
      io.to(userChannel(targetUserId)).emit('account:banned', {
        message: 'このアカウントは管理者により利用停止されました。',
      });
      setTimeout(() => {
        for (const sockId of targetSocketIds) {
          io.sockets.sockets.get(sockId)?.disconnect(true);
        }
      }, 60);
    }

    callback({
      ok: true,
      users: db.users.listUsersForAdmin(presence.getOnlineUserIds()),
    });
  });

  onEvent(socket, 'admin:reset-totp', (payload, callback) => {
    const adminUser = requireAdmin();
    if (!adminUser) {
      callback({ ok: false, error: '管理者権限が必要です。' });
      return;
    }

    const result = db.users.adminResetUserTotp(adminUser, payload?.targetUserId ?? '');
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    ctx.syncUpdatedUserToSockets(result.user);
    callback({
      ok: true,
      users: db.users.listUsersForAdmin(presence.getOnlineUserIds()),
    });
  });

  onEvent(socket, 'admin:reset-password', async (payload, callback) => {
    if (!requireAdmin()) {
      callback({ ok: false, error: '管理者権限が必要です。' });
      return;
    }
    const temporary = createTemporaryPassword();
    const hash = await hashPasswordAsync(temporary);
    const adminUser = requireAdmin();
    if (!adminUser) {
      callback({ ok: false, error: '管理者権限が必要です。' });
      return;
    }

    const targetUserId = payload?.targetUserId ?? '';
    const result = db.transaction(() => {
      const reset = db.users.adminResetUserPassword(adminUser, targetUserId, temporary, hash);
      if (reset.ok)
        db.audit.recordPasswordIssue(
          'reset',
          adminUser,
          { id: targetUserId, loginId: reset.loginId },
          payload.reason
        );
      return reset;
    });
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    for (const sockId of presence.getSocketsForUser(targetUserId)) {
      io.sockets.sockets.get(sockId)?.disconnect(true);
    }

    callback({
      ok: true,
      loginId: result.loginId,
      displayName: result.displayName,
      temporaryPassword: result.temporaryPassword,
      users: db.users.listUsersForAdmin(presence.getOnlineUserIds()),
    });
  });

  onEvent(socket, 'admin:create-user', async (payload, callback) => {
    if (!requireAdmin()) {
      callback({ ok: false, error: '管理者権限が必要です。' });
      return;
    }
    const temporary = createTemporaryPassword();
    const hash = await hashPasswordAsync(temporary);
    const adminUser = requireAdmin();
    if (!adminUser) {
      callback({ ok: false, error: '管理者権限が必要です。' });
      return;
    }

    const result = db.transaction(() => {
      const created = db.users.adminCreateUser(
        adminUser,
        payload.loginId,
        payload.displayName,
        temporary,
        hash
      );
      if (created.ok)
        db.audit.recordPasswordIssue('create', adminUser, created.user, payload.reason);
      return created;
    });
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    callback({
      ok: true,
      loginId: result.user.loginId,
      displayName: result.user.displayName,
      temporaryPassword: result.temporaryPassword,
      users: db.users.listUsersForAdmin(presence.getOnlineUserIds()),
    });
  });

  onEvent(socket, 'admin:get-registration-policy', (callback) => {
    if (!requireAdmin()) {
      callback({ ok: false, error: '管理者権限が必要です。' });
      return;
    }
    callback({ ok: true, policy: db.auth.getAdminRegistrationPolicy() });
  });

  onEvent(socket, 'admin:update-registration-policy', (payload, callback) => {
    const adminUser = requireAdmin();
    if (!adminUser) {
      callback({ ok: false, error: '管理者権限が必要です。' });
      return;
    }

    const result = db.auth.updateRegistrationPolicy(adminUser, {
      registrationMode: payload?.registrationMode,
      regenerateInviteCode: Boolean(payload?.regenerateInviteCode),
    });
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    callback({ ok: true, policy: result.policy });
  });

  onEvent(socket, 'announcement:create', (payload, callback) => {
    const adminUser = requireAdmin();
    if (!adminUser) {
      callback({ ok: false, error: '管理者権限が必要です。' });
      return;
    }

    const result = db.notifications.createAnnouncement({
      adminUser,
      rawTitle: payload?.title ?? '',
      rawBody: payload?.body ?? '',
      severity: payload?.severity ?? 'info',
    });
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    const severityPrefix =
      result.announcement.severity === 'maintenance'
        ? '【メンテナンス】'
        : result.announcement.severity === 'warning'
          ? '【重要】'
          : '【お知らせ】';

    const summary = `${severityPrefix}${result.announcement.title} — ${truncatePreview(result.announcement.body, 80)}`;
    for (const userId of db.users.listAllUserIds()) {
      db.notifications.addActivity({
        userId,
        kind: 'announcement',
        actorName: adminUser.displayName,
        actorLoginId: adminUser.loginId,
        summary,
      });
    }

    for (const onlineUserId of presence.getOnlineUserIds()) {
      ctx.emitActivitiesUpdatedForUser(onlineUserId);
    }
    ctx.broadcastAnnouncements();

    callback({ ok: true, announcement: result.announcement });
  });

  onEvent(socket, 'announcement:toggle', (payload, callback) => {
    const adminUser = requireAdmin();
    if (!adminUser) {
      callback({ ok: false, error: '管理者権限が必要です。' });
      return;
    }

    const result = db.notifications.setAnnouncementActive(
      payload?.announcementId ?? '',
      Boolean(payload?.isActive),
      adminUser
    );
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    ctx.broadcastAnnouncements();
    callback({ ok: true });
  });

  onEvent(socket, 'announcement:delete', (payload, callback) => {
    const adminUser = requireAdmin();
    if (!adminUser) {
      callback({ ok: false, error: '管理者権限が必要です。' });
      return;
    }

    const result = db.notifications.deleteAnnouncement(payload?.announcementId ?? '', adminUser);
    if (!result.ok) {
      callback({ ok: false, error: result.error });
      return;
    }

    ctx.broadcastAnnouncements();
    callback({ ok: true });
  });
}
