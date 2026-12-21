import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { writeFileSync, unlinkSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import type { AuditAuthor, ReportSummary } from '../../../shared/types';
import {
  createSessionToken,
  digestToken,
  hashPassword,
  verifyPassword,
  hashPasswordAsync,
} from '../lib/auth';
import { generateTotpSecret, verifyTotpCode } from '../lib/totp';

interface Credentials {
  password_hash: string;
  secret: string;
  last_step: number | null;
  activated: number;
  recovery_hash: string | null;
  recovery_until: number | null;
  attempts: number;
}

// 通常の users・sessions から独立。通常のパスワード再発行や権限変更を適用しない。
export class AuditRepository {
  constructor(private readonly db: DatabaseSync) {}
  // アカウント削除・ID再利用後も発行時点の両者を区別できるように記録する。
  recordPasswordIssue(
    action: 'create' | 'reset',
    operator: { id: string; loginId: string },
    target: { id: string; loginId: string },
    reason: string
  ) {
    this.db
      .prepare(
        `INSERT INTO password_issue_audit_log
      (action,operator_id,operator_login_id,target_id,target_login_id,reason,created_at)
      VALUES (?,?,?,?,?,?,?)`
      )
      .run(
        action,
        operator.id,
        operator.loginId,
        target.id,
        target.loginId,
        reason.trim(),
        new Date().toISOString()
      );
  }
  bootstrap(file: string) {
    if (this.db.prepare('SELECT 1 FROM audit_account').get()) return false;
    const password = randomBytes(24).toString('base64url');
    const secret = generateTotpSecret();
    writeFileSync(file, JSON.stringify({ password, secret }, null, 2) + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
    try {
      this.db
        .prepare('INSERT INTO audit_account(singleton,password_hash,secret) VALUES(1,?,?)')
        .run(hashPassword(password), secret);
    } catch (error) {
      unlinkSync(file);
      throw error;
    }
    return true;
  }
  private credentials() {
    return this.db
      .prepare('SELECT * FROM audit_account WHERE singleton=1')
      .get() as unknown as Credentials;
  }
  async verifySetup(password: string, secret: string) {
    const account = this.credentials();
    if (account.activated || !(await verifyPassword(password, account.password_hash))) return false;
    return timingSafeEqual(
      Buffer.from(digestToken(secret)),
      Buffer.from(digestToken(account.secret))
    );
  }
  async login(password: string, code: string, newPassword?: string) {
    const account = this.credentials();
    if (!(await verifyPassword(password, account.password_hash))) return null;
    const otp = verifyTotpCode(account.secret, code, { lastUsedStep: account.last_step });
    if (!otp.valid) return null;
    if (!account.activated && (!newPassword || newPassword === password)) return null;
    const nextHash = account.activated
      ? account.password_hash
      : await hashPasswordAsync(newPassword!);
    const token = createSessionToken();
    const updated = this.db
      .prepare(
        `UPDATE audit_account SET last_step=?, activated=1,password_hash=?,session_hash=?,session_until=?
    WHERE singleton=1 AND password_hash=? AND (last_step IS NULL OR last_step<?)`
      )
      .run(
        otp.step,
        nextHash,
        digestToken(token),
        Date.now() + 30 * 60_000,
        account.password_hash,
        otp.step
      );
    return updated.changes ? { token, first: !account.activated } : null;
  }
  authenticated(token: string) {
    return Boolean(
      this.db
        .prepare(
          'SELECT 1 FROM audit_account WHERE activated=1 AND session_hash=? AND session_until>?'
        )
        .get(digestToken(token), Date.now())
    );
  }
  logout() {
    this.db.exec('UPDATE audit_account SET session_hash=NULL,session_until=NULL');
  }
  issueRecovery() {
    const code = randomBytes(18).toString('base64url');
    const expires = Date.now() + 10 * 60_000;
    const issued = this.db
      .prepare(
        'UPDATE audit_account SET recovery_hash=?, recovery_until=?,attempts=5 WHERE activated=1'
      )
      .run(digestToken(code), expires);
    return issued.changes ? { code, expires } : null;
  }
  async recover(code: string, totp: string, password: string) {
    const account = this.credentials();
    if (
      !account.activated ||
      !account.recovery_hash ||
      !account.recovery_until ||
      account.recovery_until <= Date.now() ||
      account.attempts <= 0
    )
      return false;
    const otp = verifyTotpCode(account.secret, totp, { lastUsedStep: account.last_step });
    if (
      !otp.valid ||
      !timingSafeEqual(Buffer.from(account.recovery_hash), Buffer.from(digestToken(code)))
    ) {
      this.db
        .prepare(
          'UPDATE audit_account SET attempts=attempts-1 WHERE attempts>0 AND recovery_hash=?'
        )
        .run(account.recovery_hash);
      return false;
    }
    const hash = await hashPasswordAsync(password);
    const updated = this.db
      .prepare(
        `UPDATE audit_account SET recovery_hash=NULL, recovery_until=NULL,attempts=0,
      password_hash=?,last_step=?,session_hash=NULL,session_until=NULL
      WHERE recovery_hash=? AND attempts>0 AND recovery_until>? AND last_step<?`
      )
      .run(hash, otp.step, account.recovery_hash, Date.now(), otp.step);
    return Boolean(updated.changes);
  }
  report(messageId: string, reporter: string, reason: string) {
    const inserted = this.db
      .prepare(
        `INSERT OR IGNORE INTO anonymous_reports(id,room_id,room_name,message_id,body,reason,reporter,created_at)
      SELECT ?,r.id,r.name,m.id,m.text,?,?,? FROM messages m JOIN rooms r ON r.id=m.room_id
      JOIN anonymous_authors a ON a.message_id=m.id JOIN room_participants p ON p.room_id=r.id
      WHERE r.mode='anonymous' AND m.id=? AND p.user_id=?`
      )
      .run(randomUUID(), reason, reporter, new Date().toISOString(), messageId, reporter);
    if (!inserted.changes) return false;
    // 投稿の削除後も、通報時の記録は監査に必要。
    this.db
      .prepare(
        `INSERT OR IGNORE INTO reported_authors SELECT message_id,user_id,login_id,display_name FROM anonymous_authors WHERE message_id=?`
      )
      .run(messageId);
    return true;
  }
  reports(adminId?: string): ReportSummary[] {
    const rows = this.db
      .prepare(
        `SELECT a.id,a.room_id AS roomId,a.room_name AS roomName,a.message_id AS messageId,
      a.body AS text,a.reason,a.created_at AS createdAt,m.id IS NULL AS deleted
      FROM anonymous_reports a LEFT JOIN messages m ON m.id=a.message_id
      WHERE ? IS NULL OR EXISTS(SELECT 1 FROM room_participants p WHERE p.user_id=? AND p.room_id=a.room_id)
      ORDER BY a.created_at DESC`
      )
      .all(adminId ?? null, adminId ?? null);
    return (rows as unknown as ReportSummary[]).map((r) => ({ ...r, deleted: Boolean(r.deleted) }));
  }
  identify(reportId: string, reason: string): AuditAuthor | null {
    if (!reason.trim()) return null;
    const report = this.db
      .prepare(
        `SELECT a.room_id,a.message_id,b.user_id,b.login_id,b.display_name FROM anonymous_reports a
      JOIN reported_authors b ON a.message_id=b.message_id WHERE a.id=?`
      )
      .get(reportId) as Record<string, string> | undefined;
    if (!report) return null;
    this.db
      .prepare(
        "INSERT INTO audit_log(operator,message_id,room_id,reason,created_at) VALUES('auditor',?,?,?,?)"
      )
      .run(report.message_id, report.room_id, reason.trim(), new Date().toISOString());
    return { userId: report.user_id, loginId: report.login_id, displayName: report.display_name };
  }
}
