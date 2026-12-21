import type { DatabaseSync } from 'node:sqlite';

function hasColumn(db: DatabaseSync, tableName: string, columnName: string): boolean {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
  return columns.some((col) => col.name === columnName);
}

export function initializeDatabaseSchema(
  db: DatabaseSync,
  generateUniqueFriendCode: () => string
): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      login_id TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      avatar_color TEXT NOT NULL DEFAULT 'amber',
      theme TEXT NOT NULL DEFAULT 'yellow',
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
      friend_code TEXT,
      allow_id_friend_request INTEGER NOT NULL DEFAULT 0,
      is_banned INTEGER NOT NULL DEFAULT 0,
      totp_secret TEXT,
      totp_pending_secret TEXT,
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      totp_last_used_step INTEGER,
      must_change_password INTEGER NOT NULL DEFAULT 0,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_blocks (
      blocker_id TEXT NOT NULL,
      blocked_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (blocker_id, blocked_id),
      FOREIGN KEY (blocker_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (blocked_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_user_blocks_blocker ON user_blocks (blocker_id);
    CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks (blocked_id);

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS friendships (
      id TEXT PRIMARY KEY,
      requester_id TEXT NOT NULL,
      addressee_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (requester_id, addressee_id),
      FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (addressee_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_friendships_requester ON friendships (requester_id, status);
    CREATE INDEX IF NOT EXISTS idx_friendships_addressee ON friendships (addressee_id, status);

    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('group', 'dm')),
      is_default INTEGER NOT NULL DEFAULT 0,
      is_private INTEGER NOT NULL DEFAULT 1,
      created_by TEXT,
      dm_key TEXT UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS room_participants (
      room_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      PRIMARY KEY (room_id, user_id),
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('chat', 'system')),
      text TEXT NOT NULL,
      image_url TEXT,
      image_expired INTEGER NOT NULL DEFAULT 0,
      edited_at TEXT,
      parent_message_id TEXT,
      pinned_at TEXT,
      pinned_by TEXT,
      sender_id TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_messages_room_created
      ON messages (room_id, created_at);

    CREATE TABLE IF NOT EXISTS message_reactions (
      message_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id, emoji),
      FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_reactions_message
      ON message_reactions (message_id);

    CREATE TABLE IF NOT EXISTS room_reads (
      user_id TEXT NOT NULL,
      room_id TEXT NOT NULL,
      last_read_at TEXT NOT NULL,
      PRIMARY KEY (user_id, room_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS room_mention_groups (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      handle TEXT NOT NULL COLLATE NOCASE,
      created_by TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (room_id, handle),
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS room_mention_group_members (
      group_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      PRIMARY KEY (group_id, user_id),
      FOREIGN KEY (group_id) REFERENCES room_mention_groups(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS activities (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('mention', 'reaction', 'friend_request', 'friend_accepted', 'room_invite', 'announcement')),
      actor_name TEXT NOT NULL,
      actor_login_id TEXT NOT NULL,
      room_id TEXT,
      room_name TEXT,
      message_id TEXT,
      summary TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_activities_user_created
      ON activities (user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'maintenance')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT,
      created_by_name TEXT NOT NULL DEFAULT '管理者',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_announcements_created
      ON announcements (created_at DESC);
  `);

  if (!hasColumn(db, 'rooms', 'mode')) {
    db.exec("ALTER TABLE rooms ADD COLUMN mode TEXT NOT NULL DEFAULT 'standard'");
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS polls (
      message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
      creator TEXT NOT NULL, question TEXT NOT NULL, options TEXT NOT NULL,
      counts TEXT NOT NULL, closed INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS poll_voters (
      message_id TEXT NOT NULL REFERENCES polls(message_id) ON DELETE CASCADE,
      user_id TEXT NOT NULL, PRIMARY KEY(message_id,user_id)
    );
    CREATE TABLE IF NOT EXISTS poll_results (
      message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
      poll_id TEXT NOT NULL UNIQUE, snapshot TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_account (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1),
      password_hash TEXT NOT NULL, secret TEXT NOT NULL, last_step INTEGER,
      activated INTEGER NOT NULL DEFAULT 0, session_hash TEXT, session_until INTEGER,
      recovery_hash TEXT, recovery_until INTEGER, attempts INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS anonymous_authors (
      message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL, login_id TEXT NOT NULL, display_name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS anonymous_reports (
      id TEXT PRIMARY KEY, room_id TEXT NOT NULL, room_name TEXT NOT NULL,
      message_id TEXT NOT NULL, body TEXT NOT NULL, reason TEXT NOT NULL,
      reporter TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(message_id,reporter)
    );
    CREATE TABLE IF NOT EXISTS reported_authors (
      message_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, login_id TEXT NOT NULL, display_name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS password_issue_audit_log (
      id INTEGER PRIMARY KEY,
      action TEXT NOT NULL CHECK(action IN ('create','reset')),
      operator_id TEXT NOT NULL, operator_login_id TEXT NOT NULL,
      target_id TEXT NOT NULL, target_login_id TEXT NOT NULL,
      reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY, operator TEXT NOT NULL, message_id TEXT NOT NULL,
      room_id TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL
    );
  `);

  const userColumns: Array<[string, string]> = [
    ['avatar_color', `TEXT NOT NULL DEFAULT 'amber'`],
    ['theme', `TEXT NOT NULL DEFAULT 'yellow'`],
    ['role', `TEXT NOT NULL DEFAULT 'user'`],
    ['friend_code', `TEXT`],
    ['allow_id_friend_request', `INTEGER NOT NULL DEFAULT 0`],
    ['is_banned', `INTEGER NOT NULL DEFAULT 0`],
    ['totp_secret', `TEXT`],
    ['totp_pending_secret', `TEXT`],
    ['totp_enabled', `INTEGER NOT NULL DEFAULT 0`],
    ['totp_last_used_step', `INTEGER`],
    ['must_change_password', `INTEGER NOT NULL DEFAULT 0`],
  ];
  for (const [col, def] of userColumns) {
    if (!hasColumn(db, 'users', col)) {
      db.exec(`ALTER TABLE users ADD COLUMN ${col} ${def};`);
    }
  }

  if (!hasColumn(db, 'rooms', 'is_private')) {
    db.exec(`ALTER TABLE rooms ADD COLUMN is_private INTEGER NOT NULL DEFAULT 1;`);
  }

  const messageColumns: Array<[string, string]> = [
    ['image_url', `TEXT`],
    ['image_expired', `INTEGER NOT NULL DEFAULT 0`],
    ['edited_at', `TEXT`],
    ['parent_message_id', `TEXT`],
    ['pinned_at', `TEXT`],
    ['pinned_by', `TEXT`],
  ];
  for (const [col, def] of messageColumns) {
    if (!hasColumn(db, 'messages', col)) {
      db.exec(`ALTER TABLE messages ADD COLUMN ${col} ${def};`);
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS message_forwards (
      message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
      source_id TEXT REFERENCES messages(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_forward_source ON message_forwards(source_id);
    CREATE INDEX IF NOT EXISTS idx_messages_history ON messages(room_id,parent_message_id,created_at,id);
    CREATE INDEX IF NOT EXISTS idx_messages_parent_created
      ON messages (parent_message_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_messages_room_pinned
      ON messages (room_id, pinned_at);
  `);

  const usersWithoutCode = db
    .prepare(`SELECT id FROM users WHERE friend_code IS NULL OR TRIM(friend_code) = ''`)
    .all() as Array<{ id: string }>;
  for (const row of usersWithoutCode) {
    const code = generateUniqueFriendCode();
    db.prepare('UPDATE users SET friend_code = ? WHERE id = ?').run(code, row.id);
  }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_friend_code ON users (friend_code);`);

  const activitiesSchema = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'activities'`)
    .get() as { sql: string } | undefined;
  if (activitiesSchema?.sql && !activitiesSchema.sql.includes("'announcement'")) {
    db.exec(`
      BEGIN;
      ALTER TABLE activities RENAME TO activities_old;
      CREATE TABLE activities (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('mention', 'reaction', 'friend_request', 'friend_accepted', 'room_invite', 'announcement')),
        actor_name TEXT NOT NULL,
        actor_login_id TEXT NOT NULL,
        room_id TEXT,
        room_name TEXT,
        message_id TEXT,
        summary TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      INSERT INTO activities
        (id, user_id, kind, actor_name, actor_login_id, room_id, room_name, message_id, summary, is_read, created_at)
      SELECT id, user_id, kind, actor_name, actor_login_id, room_id, room_name, message_id, summary, is_read, created_at
      FROM activities_old;
      DROP TABLE activities_old;
      CREATE INDEX IF NOT EXISTS idx_activities_user_created
        ON activities (user_id, created_at DESC);
      COMMIT;
    `);
  }
}
