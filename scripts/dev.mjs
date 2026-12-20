import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

if (!existsSync('server/node_modules/tsx') || !existsSync('client/node_modules/vite/bin/vite.js')) {
  console.error('先に npm run setup を実行してください。');
  process.exit(1);
}

const server = spawn(process.execPath, ['--watch', '--import', 'tsx', 'src/index.ts'], {
  cwd: 'server',
  stdio: 'inherit',
});
const client = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--strictPort'], {
  cwd: 'client',
  stdio: 'inherit',
  env: {
    ...process.env,
    VITE_SERVER_URL: process.env.VITE_SERVER_URL || `http://localhost:${process.env.PORT || 3000}`,
  },
});
const children = [server, client];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) {
    if (child.exitCode === null && !child.signalCode) child.kill('SIGTERM');
  }
}
for (const child of children) {
  child.on('error', (error) => {
    console.error(error.message);
    stop(1);
  });
  child.on('exit', (code) => stop(code ?? 0));
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
