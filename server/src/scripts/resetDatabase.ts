import { existsSync, mkdirSync, mkdtempSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { dataRoot } from '../paths';

async function resetDatabase() {
  const data = join(dataRoot, 'data');
  const uploads = join(dataRoot, 'uploads');
  const file = join(data, 'calconne.db');
  if (!existsSync(file)) {
    console.log('DB が見つかりません。次回起動時に作成されます。', file);
    return;
  }
  console.log('対象のDB', file);
  console.log(
    'サーバーを停止してから実行してください。data と uploads を退避し、次回起動時に新しい環境を作ります。'
  );
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await prompt.question(
      '初期化する場合は RESET と入力してください（Enter で中止） ＞ '
    );
    if (answer.trim() !== 'RESET') {
      console.log('中止しました。');
      return;
    }
  } finally {
    prompt.close();
  }
  const backups = join(dataRoot, 'backups');
  mkdirSync(backups, { recursive: true, mode: 0o700 });
  const backup = mkdtempSync(join(backups, 'before-reset-'));
  console.log('退避先', backup);
  renameSync(data, join(backup, 'data'));
  try {
    if (existsSync(uploads)) renameSync(uploads, join(backup, 'uploads'));
  } catch (error) {
    renameSync(join(backup, 'data'), data);
    throw error;
  }
  console.log('退避が完了しました。npm start または npm run dev で再作成してください。');
}

resetDatabase().catch((error: unknown) => {
  console.error('初期化を完了できませんでした。', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
