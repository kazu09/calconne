import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('初期化は RESET でのみ実行し、指定先のDBと画像を一緒に退避する', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'calconne-reset-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const reset = (input: string) => {
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'src/scripts/resetDatabase.ts'],
      {
        env: { ...process.env, CALCONNE_HOME: home },
        encoding: 'utf8',
        input,
        timeout: 10000,
      }
    );
    assert.equal(result.status, 0, result.stderr);
  };
  for (const name of ['data', 'uploads']) mkdirSync(join(home, name));
  const files = [
    'data/calconne.db',
    'data/calconne.db-wal',
    'data/initial-admin.txt',
    'uploads/test.png',
  ];
  for (const file of files) writeFileSync(join(home, file), file);
  reset('\n');
  reset('y\n');
  assert.ok(!existsSync(join(home, 'backups')));
  reset('RESET\n');
  const backups = join(home, 'backups');
  const [folder] = readdirSync(backups);
  for (const file of files) {
    assert.ok(!existsSync(join(home, file)));
    assert.equal(readFileSync(join(backups, folder, file), 'utf8'), file);
  }
});
