import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { generateTotpCodeForStep, getCurrentTotpStep } from '../src/lib/totp';
import { chatFixture } from './fixture';

test(
  '管理者への昇格時に全接続を停止し、登録後に利用再開。管理者の二段階認証は解除不可',
  { timeout: 20000 },
  async (t) => {
    const { owner, member, outsider, post, url, login, enroll } = await chatFixture(t);
    const password = 'test-user-password';
    const targetUserId = member.user.id;
    const other = await login(password, member.user.loginId);
    const ready = once(other.socket, 'connect');
    other.socket.connect();
    await ready;
    const promoted = once(member.socket, 'auth:user-updated');
    const closed = once(member.socket, 'disconnect');
    const closedOther = once(other.socket, 'disconnect');
    assert.ok((await owner.call('admin:set-role', { targetUserId, role: 'admin' })).ok);
    const [updated] = await promoted;
    assert.equal(updated.role, 'admin');
    assert.equal(updated.totpEnabled, false);
    await Promise.all([closed, closedOther]);
    const denied = once(member.socket, 'connect_error');
    member.socket.connect();
    await denied;
    const reports = () => fetch(url + '/api/audit/admin/reports', { headers: member.headers });
    assert.equal((await reports()).status, 403);
    assert.equal((await post('delete-account', { password }, member.headers)).status, 403);
    assert.ok((await outsider.call('session:init', {})).ok);
    const key = await enroll(member.headers);
    assert.equal((await reports()).status, 200);
    const connected = once(member.socket, 'connect');
    member.socket.connect();
    await connected;
    assert.ok((await member.call('admin:list-users')).ok);
    assert.equal((await owner.call('admin:reset-totp', { targetUserId })).ok, false);
    const disable = () =>
      post(
        'totp/disable',
        { password, code: generateTotpCodeForStep(key, getCurrentTotpStep() + 1) },
        member.headers
      );
    assert.equal((await disable()).status, 400);
    assert.ok((await owner.call('admin:set-role', { targetUserId, role: 'user' })).ok);
    assert.equal((await disable()).status, 200);
    assert.ok((await member.call('session:init', {})).ok);
    assert.equal((await member.call('admin:list-users')).ok, false);
  }
);
