import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const entry = resolve('server/dist/server/src/index.js');
process.env.NODE_ENV = 'production';
process.env.CLIENT_DIST ||= resolve('client/dist');
if (!existsSync(entry) || !existsSync(resolve(process.env.CLIENT_DIST, 'index.html'))) {
  console.error(
    'ビルド結果が見つかりません。初回は npm run setup と npm run build を順に実行してください。'
  );
  process.exitCode = 1;
} else {
  await import(pathToFileURL(entry).href);
}
