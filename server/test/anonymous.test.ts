import { test } from 'node:test';
import { once } from 'node:events';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { getCurrentTotpStep, generateTotpCodeForStep } from '../src/lib/totp';
import { chatFixture } from './fixture';

test('匿名投稿・返信・検索・通知・通報と監査専用認証', { timeout: 25000 }, async (t) => {
  const { owner, member, outsider, sql, url, home } = await chatFixture(t);
  const create = { mode: 'anonymous', name: '提案', memberIds: [member.user.id] };
  assert.equal((await member.call('room:create', create)).ok, false);
  const room = (await owner.call('room:create', create)).room;
  assert.equal(room.mode, 'anonymous');
  const roomId = room.id;
  assert.equal((await outsider.call('room:join', { roomId })).ok, false);
  assert.ok((await owner.call('room:join', { roomId })).ok);
  assert.deepEqual((await member.call('room:join', { roomId })).participants, []);
  const events: string[] = [];
  owner.socket.onAny((event) => events.push(event));
  member.socket.emit('typing:update', { roomId, isTyping: true });
  function hidden(data: unknown) {
    assert.ok(!JSON.stringify(data).includes(member.user.id));
    assert.ok(!JSON.stringify(data).includes(member.user.loginId));
  }
  const posted = once(owner.socket, 'message:new');
  assert.ok((await member.call('message:send', { text: '意見 @admin' })).ok);
  const [message] = await posted;
  hidden(message);
  assert.equal(message.senderName, '匿名');
  const messageId = message.id;
  const reply = once(owner.socket, 'message:new');
  assert.ok((await member.call('message:send', { text: '返信', parentMessageId: messageId })).ok);
  hidden(await reply);
  const thread = await owner.call('thread:load', { parentMessageId: messageId });
  assert.equal(thread.replies.length, 1);
  hidden(thread);
  const reactions = once(owner.socket, 'message:reactions');
  assert.ok((await member.call('message:react', { messageId, emoji: '👍' })).ok);
  const result = await reactions;
  assert.equal(result[0].reactions[0].count, 1);
  hidden(result);
  const pin = await member.call('message:pin', { messageId, pinned: true });
  assert.ok(pin.ok);
  hidden(pin);
  const search = await owner.call('message:search', { roomId, query: '意見' });
  assert.ok(search.ok);
  hidden(search);
  assert.ok(
    !events.some((name) => ['mention:notify', 'room:typing', 'activities:updated'].includes(name))
  );
  assert.equal(sql.prepare('SELECT count(*) n FROM activities WHERE room_id=?').get(roomId)?.n, 0);
  const report = { messageId, reason: '要確認' };
  assert.equal((await outsider.call('message:report', report)).ok, false);
  assert.ok((await owner.call('message:report', report)).ok);
  assert.equal((await member.call('message:delete', { messageId })).ok, false);
  assert.ok((await owner.call('message:delete', { messageId })).ok);
  const api = (path: string, body?: object, headers = {}) =>
    fetch(url + '/api/audit/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
  const reports = await (await api('admin/reports', undefined, owner.headers)).json();
  hidden(reports);
  assert.ok(reports[0].deleted);
  const reportId = reports[0].id;
  assert.equal((await api('identify', { reportId, reason: '確認' }, owner.headers)).status, 401);
  assert.equal((await api('reports', undefined, owner.headers)).status, 401);
  assert.equal((await api('admin/recovery', {}, member.headers)).status, 403);
  assert.equal(sql.prepare('SELECT count(*) n FROM audit_account').get()?.n, 1);
  assert.throws(() => sql.exec('INSERT INTO audit_account SELECT * FROM audit_account'));
  assert.ok((await owner.call('room:remove-member', { roomId, targetUserId: member.user.id })).ok);
  assert.equal((await member.call('room:join', { roomId })).ok, false);
  const file = join(home, 'data/initial-auditor.json');
  const initial = JSON.parse(readFileSync(file, 'utf8'));
  const otp = (delta: number) =>
    generateTotpCodeForStep(initial.secret, getCurrentTotpStep() + delta);
  const setup = { password: initial.password, secret: initial.secret };
  assert.equal((await api('setup', { ...setup, secret: 'A'.repeat(32) })).status, 401);
  assert.equal((await api('setup', { ...setup, password: 'incorrect-password' })).status, 401);
  const preview = await api('setup', setup);
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get('set-cookie'), null);
  assert.match((await preview.json()).qrDataUrl, /^data:image\/png;base64,/);
  assert.ok(existsSync(file));
  const credentials = { password: initial.password, newPassword: 'test-audit-password' };
  assert.equal((await api('login', credentials)).status, 401);
  assert.equal((await api('login', { password: initial.password, totp: otp(-1) })).status, 401);
  assert.equal((await api('admin/recovery', {}, owner.headers)).status, 409);
  const login = await api('login', { ...credentials, totp: otp(-1) });
  assert.equal(login.status, 200);
  assert.equal((await api('setup', setup)).status, 401);
  assert.ok(!existsSync(file));
  const { token } = await login.json();
  const audit = {
    Cookie: login.headers.get('set-cookie')!.split(';')[0],
    Authorization: 'Bearer ' + token,
  };
  assert.equal((await fetch(url + '/api/auth/me', { headers: audit })).status, 401);
  const socket = io(url, {
    auth: { token },
    extraHeaders: audit,
    transports: ['websocket'],
    reconnection: false,
    autoConnect: false,
  });
  const refused = once(socket, 'connect_error');
  socket.connect();
  await refused;
  socket.disconnect();
  const list = await (await api('reports', undefined, audit)).json();
  hidden(list);
  assert.equal((await api('identify', { reportId, reason: ' ' }, audit)).status, 400);
  assert.equal((await api('identify', { reportId, reason: '確認', all: true }, audit)).status, 400);
  const identity = await (await api('identify', { reportId, reason: '確認' }, audit)).json();
  assert.equal(identity.userId, member.user.id);
  const log = sql.prepare('SELECT * FROM audit_log').all();
  assert.equal(log.length, 1);
  assert.equal(log[0].message_id, messageId);
  assert.equal(log[0].room_id, roomId);
  assert.equal(log[0].operator, 'auditor');
  assert.equal(log[0].reason, '確認');
  assert.ok(log[0].created_at);
  const issue = async () => (await (await api('admin/recovery', {}, owner.headers)).json()).code;
  const recover = (code: string, totp = otp(0)) =>
    api('recover', { code, totp, newPassword: 'test-recovered-password' });
  const expired = await issue();
  sql.exec('UPDATE audit_account SET recovery_until=0');
  assert.equal((await recover(expired)).status, 400);
  const locked = await issue();
  for (let i = 0; i < 5; i++) assert.equal((await recover('wrong')).status, 400);
  assert.equal((await recover(locked)).status, 400);
  const code = await issue();
  assert.equal((await recover(code, otp(-5))).status, 400);
  assert.equal((await recover(code)).status, 200);
  assert.equal((await recover(code, otp(1))).status, 400);
  assert.equal((await api('reports', undefined, audit)).status, 401);
  assert.equal(
    (await api('login', { password: 'test-recovered-password', totp: otp(1) })).status,
    200
  );
});
