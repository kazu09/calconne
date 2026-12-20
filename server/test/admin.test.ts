import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChatDatabase } from '../src/db';
import { hashPasswordAsync } from '../src/lib/auth';

test('管理者メニューは指定したDBだけを使い、確認後に権限を変更する', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'calconne-admin-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const file = join(home, 'data', 'calconne.db');
  const run = (input: string, ...args: string[]) =>
    spawnSync(process.execPath, ['--import', 'tsx', 'src/scripts/setAdmin.ts', ...args], {
      env: { ...process.env, CALCONNE_HOME: home },
      encoding: 'utf8',
      input,
      timeout: 10000,
    });
  assert.equal(run('3\n').status, 1);
  assert.equal(existsSync(file), false);
  const db = new ChatDatabase(file);
  try {
    db.auth.initRegistrationPolicy({ registrationMode: 'open' });
    const hash = await hashPasswordAsync('test-password');
    for (const id of ['alice', 'bob', 'carol']) assert.ok(db.auth.registerUser(id, hash, id).ok);
    const role = (id: string) => db.users.getUserByLoginId(id)?.role;
    assert.equal(run('3\n').status, 0);
    assert.equal(run('1\nalice\nn\n').status, 0);
    assert.equal(run('1\nalice\n').status, 0);
    assert.equal(role('alice'), 'user');
    const first = run('0\n1\nmissing\n@alice\ny\n');
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /見つかりません/);
    assert.equal(role('alice'), 'admin');
    assert.match(run('2\nalice\n\n').stdout, /最後の管理者/);
    assert.equal(run('', 'alice', 'user').status, 1);
    assert.equal(role('alice'), 'admin');
    assert.equal(run('', 'bob', 'admin').status, 0);
    assert.equal(run('2\nalice\ny\n').status, 0);
    assert.equal(role('alice'), 'user');
    assert.equal(role('bob'), 'admin');
    const bob = db.users.getUserByLoginId('bob')!;
    const carol = db.users.getUserByLoginId('carol')!;
    assert.ok(db.users.setUserBanned(bob, carol.id, true).ok);
    assert.match(run('1\ncarol\n\n').stdout, /利用停止中/);
    assert.equal(role('carol'), 'user');
  } finally {
    db.close();
  }
});
