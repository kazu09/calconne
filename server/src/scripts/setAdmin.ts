import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import type { UserRole } from '../../../shared/types';
import { UsersRepository } from '../db/users';
import { dataRoot } from '../paths';

const file = join(dataRoot, 'data', 'calconne.db');

function update(users: UsersRepository, loginId: string, role: UserRole, expectedId?: string) {
  const result = users.setUserRoleByLoginId(loginId, role, expectedId);
  if (!result.ok) {
    console.error(result.error);
    process.exitCode = 1;
    return;
  }
  console.log(
    `@${result.user.loginId} を${role === 'admin' ? '管理者にしました' : '一般ユーザーに戻しました'}。`
  );
}

async function menu(users: UsersRepository) {
  const input = createInterface({ input: process.stdin, output: process.stdout });
  const lines = input[Symbol.asyncIterator]();
  input.on('SIGINT', () => input.close());
  const ask = async (prompt: string) => {
    process.stdout.write(prompt);
    const line = await lines.next();
    return line.done ? '' : line.value.trim();
  };
  try {
    console.log('1. 管理者にする\n2. 一般ユーザーに戻す\n3. 終了する');
    let choice = await ask('番号を入力してください（1〜3） ＞ ');
    while (choice && !['1', '2', '3'].includes(choice)) {
      choice = await ask('1、2、3 のいずれかを入力してください ＞ ');
    }
    if (!choice || choice === '3') return;
    const role = choice === '1' ? 'admin' : 'user';
    while (true) {
      const loginId = await ask('対象のログインID（空欄で終了） ＞ ');
      if (!loginId) return;
      const target = users.checkRoleChange(loginId, role);
      if (!target.ok) {
        console.log(target.error);
        continue;
      }
      const label = target.user.displayName.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '');
      const action = role === 'admin' ? '管理者にしますか' : '一般ユーザーに戻しますか';
      const confirm = await ask(
        `${label}（@${target.user.loginId}）を${action}？（y で実行、Enter で中止） ＞ `
      );
      if (confirm.toLowerCase() !== 'y') {
        console.log('変更を中止しました。');
        return;
      }
      update(users, target.user.loginId, role, target.user.id);
      return;
    }
  } finally {
    input.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const [loginId, role] = args;
  if (args.length && (args.length !== 2 || !loginId || (role !== 'admin' && role !== 'user'))) {
    console.error('引数を指定せず npm run admin を実行してください。');
    process.exitCode = 1;
    return;
  }
  console.log('=== CalConne 管理者設定 ===');
  console.log('対象のDB', file);
  if (!existsSync(file)) {
    console.error(
      'DB が見つかりません。保存先を確認してください。初回はサーバーを起動すると管理者が作成されます。'
    );
    process.exitCode = 1;
    return;
  }
  // 通常起動時のマイグレーションやセッション整理を実行しない。
  const db = new DatabaseSync(file);
  try {
    const users = new UsersRepository(db);
    if (args.length) update(users, loginId, role as UserRole);
    else await menu(users);
  } finally {
    db.close();
  }
}

main().catch((err: unknown) => {
  console.error(
    '処理できませんでした。サーバーを停止し、DB の保存先とアクセス権を確認してください。',
    err instanceof Error ? err.message : ''
  );
  process.exitCode = 1;
});
