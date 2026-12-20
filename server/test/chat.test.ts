import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { io } from 'socket.io-client';
import { ChatDatabase } from '../src/db';
import { SlidingWindowRateLimiter } from '../src/lib/rateLimit';
import { hashPasswordAsync, verifyPassword } from '../src/lib/auth';

test('パスワードの検証とユーザー別の制限', async () => {
  const hash = await hashPasswordAsync('example-password');
  assert.ok(await verifyPassword('example-password', hash));
  assert.equal(await verifyPassword('different', hash), false);
  const limit = new SlidingWindowRateLimiter(1000, 1);
  assert.ok(limit.consume('A'));
  assert.ok(!limit.consume('A'));
  assert.ok(limit.consume('B'));
});

test('既存ユーザーを自動昇格しない。書き込み失敗時はロールバックする', async () => {
  const db = new ChatDatabase(':memory:');
  db.auth.initRegistrationPolicy({ registrationMode: 'open' });
  const hash = await hashPasswordAsync('test-password');
  const result = db.auth.registerUser('admin', hash, '一般');
  assert.ok(result.ok);
  assert.equal(db.users.bootstrapInitialAdmin({ loginId: 'admin' }).status, 'error');
  assert.equal(db.users.getUserById(result.user.id)?.role, 'user');
  assert.throws(() =>
    db.transaction(() => {
      db.auth.deleteSession(result.token);
      throw Error('rollback');
    })
  );
  assert.ok(db.auth.getUserByToken(result.token));
  db.close();
});

test('本番ビルドで初回設定・ルーム権限・セッション失効を検証', { timeout: 20000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'calconne-test-'));
  const proc = spawn(process.execPath, ['dist/server/src/index.js'], {
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: '0',
      CALCONNE_HOME: home,
      CALCONNE_CONFIG: join(process.cwd(), 'config.json'),
      CLIENT_ORIGIN: 'http://localhost:5173',
      INITIAL_ADMIN_PASSWORD: '',
      REGISTRATION_MODE: 'closed',
    },
  });
  t.after(async () => {
    if (proc.exitCode === null) {
      const exit = once(proc, 'exit');
      proc.kill();
      await exit;
    }
    rmSync(home, { recursive: true, force: true });
  });
  proc.stderr.pipe(process.stderr);
  let output = '';
  for await (const chunk of proc.stdout.iterator({ destroyOnReturn: false })) {
    output += chunk;
    if (/ポート \d+/.test(output)) break;
  }
  proc.stdout.resume();
  const port = output.match(/ポート (\d+)/)?.[1];
  assert.ok(port, output);
  const url = 'http://127.0.0.1:' + port;
  const sql = new DatabaseSync(join(home, 'data/calconne.db'));
  t.after(() => sql.close());
  const password = readFileSync(join(home, 'data/initial-admin.txt'), 'utf8').trim();
  const post = async (path: string, body: object, headers = {}) =>
    fetch(url + '/api/auth/' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  const login = async (password: string, loginId = 'admin') => {
    const res = await post('login', { loginId, password });
    assert.equal(res.status, 200);
    const cookie = res.headers.get('set-cookie')!;
    assert.match(cookie, /HttpOnly/i);
    const data = await res.json();
    const headers = { Cookie: cookie.split(';')[0], Authorization: 'Bearer ' + data.token };
    const socket = io(url, {
      auth: { token: data.token },
      extraHeaders: headers,
      transports: ['websocket'],
      reconnection: false,
      autoConnect: false,
    });
    t.after(() => {
      socket.disconnect();
    });
    return { headers, user: data.user, socket };
  };
  assert.equal(
    (await post('register', { loginId: 'guest', displayName: 'ゲスト', password })).status,
    400
  );
  const admin = await login(password);
  assert.ok(admin.user.mustChangePassword);
  const stored = sql.prepare('SELECT token FROM sessions').get()?.token;
  assert.match(String(stored), /^v1:/);
  assert.notEqual(stored, admin.headers.Cookie.split('=')[1]);
  const upload = (headers: Record<string, string>) =>
    fetch(url + '/api/uploads/image', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'image/png' },
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64'
      ),
    });
  assert.equal((await upload(admin.headers)).status, 403);
  assert.equal((await post('totp/setup', {}, admin.headers)).status, 403);
  assert.equal(
    (await fetch(url + '/api/auth/me', { headers: { Authorization: admin.headers.Authorization } }))
      .status,
    401
  );
  const refused = once(admin.socket, 'connect_error');
  admin.socket.connect();
  await refused;
  const newPassword = 'new-test-password';
  assert.equal(
    (await post('change-password', { currentPassword: password, newPassword }, admin.headers))
      .status,
    200
  );
  const active = await login(newPassword);
  const socket = active.socket;
  const connected = once(socket, 'connect');
  socket.connect();
  await connected;
  const call = (name: string, ...args: unknown[]) =>
    socket.timeout(2000).emitWithAck(name, ...args);
  assert.ok((await call('session:init', {})).ok);
  assert.equal((await call('message:send', { text: 42 })).ok, false);
  const created = await call('admin:create-user', { loginId: 'pending', displayName: '招待' });
  assert.ok(created.ok);
  assert.ok(created.temporaryPassword);
  const room = await call('room:create', { name: '非公開' });
  assert.ok(room.ok);
  assert.ok((await call('room:join', { roomId: room.room.id })).ok);
  assert.ok((await call('message:send', { text: 'テスト' })).ok);
  assert.ok((await call('admin:update-registration-policy', { registrationMode: 'open' })).ok);
  assert.equal(
    (await post('register', { loginId: 'guest', displayName: 'ゲスト', password: newPassword }))
      .status,
    201
  );
  const guest = await login(newPassword, 'guest');
  const joined = once(guest.socket, 'connect');
  guest.socket.connect();
  await joined;
  assert.equal(
    (await guest.socket.timeout(2000).emitWithAck('room:join', { roomId: room.room.id })).ok,
    false
  );
  assert.equal((await guest.socket.timeout(2000).emitWithAck('admin:list-users')).ok, false);
  const file = await upload(active.headers);
  assert.equal(file.status, 201);
  const { imageUrl } = await file.json();
  const otherRoom = await guest.socket
    .timeout(2000)
    .emitWithAck('room:create', { name: '他のルーム' });
  await guest.socket.timeout(2000).emitWithAck('room:join', { roomId: otherRoom.room.id });
  assert.equal(
    (await guest.socket.timeout(2000).emitWithAck('message:send', { imageUrl })).ok,
    false
  );
  assert.ok((await call('message:send', { imageUrl })).ok);
  assert.equal((await fetch(url + '/api' + imageUrl, { headers: guest.headers })).status, 403);
  assert.equal((await fetch(url + '/api' + imageUrl, { headers: active.headers })).status, 200);
  const disconnected = once(socket, 'disconnect');
  assert.equal(
    (
      await post(
        'change-password',
        { currentPassword: newPassword, newPassword: 'another-test-password' },
        admin.headers
      )
    ).status,
    200
  );
  await disconnected;
  assert.equal((await fetch(url + '/api/auth/me', { headers: active.headers })).status, 401);
  const logout = once(guest.socket, 'disconnect');
  assert.equal((await post('logout', {}, guest.headers)).status, 200);
  await logout;
  const expired = await login(newPassword, 'guest');
  const ready = once(expired.socket, 'connect');
  expired.socket.connect();
  await ready;
  sql
    .prepare('UPDATE sessions SET expires_at = ? WHERE user_id = ?')
    .run(new Date(0).toISOString(), expired.user.id);
  const lost = once(expired.socket, 'disconnect');
  expired.socket.emit('session:init', {});
  await lost;
});

test('停止中のバックアップを空の保存先に復元し、旧セッションだけを失効させる', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'calconne-restore-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, 'data', 'calconne.db');
  const db = new ChatDatabase(path);
  db.auth.initRegistrationPolicy({ registrationMode: 'open' });
  const result = db.auth.registerUser('alice', await hashPasswordAsync('test-password'), 'Alice');
  assert.ok(result.ok);
  const room = db.rooms.createPrivateGroupRoom({
    rawName: '保存テスト',
    createdByUserId: result.user.id,
  });
  assert.ok(room.ok);
  db.messages.appendMessage({
    roomId: room.room.id,
    type: 'chat',
    text: '保存されるメッセージ',
    senderId: result.user.id,
    senderName: 'Alice',
  });
  db.close();
  const sql = new DatabaseSync(path);
  sql
    .prepare('INSERT INTO sessions (token,user_id,created_at,expires_at) VALUES (?,?,?,?)')
    .run(
      'legacy-session',
      result.user.id,
      new Date().toISOString(),
      new Date(Date.now() + 86400000).toISOString()
    );
  sql.close();
  mkdirSync(join(root, 'uploads'));
  writeFileSync(join(root, 'uploads', 'fixture'), 'data');
  const archive = join(root, 'backup.tar.gz');
  const restore = join(root, 'restore');
  mkdirSync(restore);
  execFileSync('tar', ['-C', root, '-czf', archive, 'data', 'uploads']);
  execFileSync('tar', ['-C', restore, '-xzf', archive]);
  const restoredPath = join(restore, 'data', 'calconne.db');
  const restored = new ChatDatabase(restoredPath);
  restored.auth.initRegistrationPolicy({ registrationMode: 'closed' });
  assert.equal(restored.auth.getRegistrationMode(), 'open');
  assert.equal(restored.auth.getUserByToken(result.token)?.loginId, 'alice');
  assert.equal(
    restored.messages.getRoomMessages(room.room.id).at(-1)?.text,
    '保存されるメッセージ'
  );
  restored.close();
  const check = new DatabaseSync(restoredPath);
  assert.equal(check.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
  assert.equal(check.prepare('SELECT COUNT(*) AS count FROM sessions').get()?.count, 1);
  check.exec('DELETE FROM sessions');
  check.close();
  assert.equal(readFileSync(join(restore, 'uploads', 'fixture'), 'utf8'), 'data');
});
