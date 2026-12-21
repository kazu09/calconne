import test from 'node:test';
import assert from 'node:assert/strict';
import { chatFixture } from './fixture';

test('仮パスワードの発行理由と監査記録、記録できない場合のロールバック', async (t) => {
  const { owner, member, outsider, sql, login } = await chatFixture(t);
  const targetUserId = member.user.id;
  const create = { loginId: 'issue_test', displayName: 'テスト' };
  const logs = () => sql.prepare('SELECT * FROM password_issue_audit_log ORDER BY id').all();
  for (const reason of [undefined, '  ', 'x'.repeat(501)]) {
    assert.equal((await owner.call('admin:create-user', { ...create, reason })).ok, false);
    assert.equal((await owner.call('admin:reset-password', { targetUserId, reason })).ok, false);
  }
  const request = { targetUserId, reason: ' 本人の依頼 ' };
  assert.equal((await outsider.call('admin:reset-password', request)).ok, false);
  assert.equal(
    (await owner.call('admin:reset-password', { ...request, targetUserId: owner.user.id })).ok,
    false
  );
  assert.equal(logs().length, 0);
  const created = await owner.call('admin:create-user', { ...create, reason: '入社' });
  assert.ok(created.ok);
  const first = logs()[0];
  assert.equal(first.action, 'create');
  assert.equal(first.target_login_id, create.loginId);
  assert.equal(first.reason, '入社');
  assert.equal(
    first.target_id,
    sql.prepare('SELECT id FROM users WHERE login_id=?').get(create.loginId)?.id
  );
  const before = () =>
    sql
      .prepare('SELECT password_hash,must_change_password FROM users WHERE id=?')
      .get(targetUserId);
  const original = before();
  sql.exec(
    "CREATE TRIGGER reject_audit BEFORE INSERT ON password_issue_audit_log BEGIN SELECT RAISE(ABORT,'test'); END;"
  );
  assert.equal((await owner.call('admin:reset-password', request)).ok, false);
  assert.deepEqual(before(), original);
  assert.ok((await member.call('session:init', {})).ok);
  assert.equal(logs().length, 1);
  sql.exec('DROP TRIGGER reject_audit');
  const reset = await owner.call('admin:reset-password', request);
  assert.ok(reset.ok);
  assert.equal(logs().length, 2);
  const second = logs()[1];
  assert.equal(second.action, 'reset');
  assert.equal(second.target_id, targetUserId);
  assert.equal(second.target_login_id, member.user.loginId);
  assert.equal(second.reason, '本人の依頼');
  for (const log of logs()) {
    assert.equal(log.operator_id, owner.user.id);
    assert.equal(log.operator_login_id, owner.user.loginId);
    assert.ok(Number.isFinite(Date.parse(String(log.created_at))));
    assert.ok(!JSON.stringify(log).includes(created.temporaryPassword));
    assert.ok(!JSON.stringify(log).includes(reset.temporaryPassword));
  }
  assert.ok((await login(reset.temporaryPassword, member.user.loginId)).user.mustChangePassword);
});

for (const mode of ['personal', 'anonymous']) {
  test(
    (mode === 'personal' ? '個人スペース所有者' : '匿名チャンネル閲覧者') +
      'も理由付きの仮パスワードで復旧できる',
    async (t) => {
      const { owner, member, login, post, sql } = await chatFixture(t);
      const targetUserId = member.user.id;
      const created =
        mode === 'personal'
          ? await member.call('room:create', { mode, name: '自分用' })
          : await owner.call('room:create', { mode, name: '匿名', memberIds: [targetUserId] });
      assert.ok(created.ok);
      const roomId = created.room.id;
      assert.ok((await member.call('room:join', { roomId })).ok);
      assert.equal(
        (await owner.call('admin:reset-password', { targetUserId, reason: '  ' })).ok,
        false
      );
      const reset = await owner.call('admin:reset-password', {
        targetUserId,
        reason: '本人確認済み',
      });
      assert.ok(reset.ok);
      assert.equal(
        sql
          .prepare(
            "SELECT reason FROM password_issue_audit_log WHERE target_id=? AND action='reset'"
          )
          .get(targetUserId)?.reason,
        '本人確認済み'
      );
      const temp = await login(reset.temporaryPassword, member.user.loginId);
      assert.ok(temp.user.mustChangePassword);
      const newPassword = 'recovered-user-password';
      assert.equal(
        (
          await post(
            'change-password',
            { currentPassword: reset.temporaryPassword, newPassword },
            temp.headers
          )
        ).status,
        200
      );
      const restored = await login(newPassword, member.user.loginId);
      assert.equal(restored.user.mustChangePassword, false);
      assert.equal(restored.user.id, targetUserId);
      if (mode === 'personal') assert.equal((await owner.call('room:join', { roomId })).ok, false);
    }
  );
}
