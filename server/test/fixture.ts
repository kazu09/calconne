import { generateTotpCodeForStep, getCurrentTotpStep } from '../src/lib/totp';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { io } from 'socket.io-client';

export async function startApp(t: TestContext) {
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
  const enroll = async (headers: Record<string, string>) => {
    const setup = await post('totp/setup', {}, headers);
    assert.equal(setup.status, 200);
    const { secret, qrDataUrl } = await setup.json();
    assert.match(qrDataUrl, /^data:image\/png/);
    const code = generateTotpCodeForStep(secret, getCurrentTotpStep());
    const enabled = await post('totp/enable', { code }, headers);
    assert.equal(enabled.status, 200);
    assert.ok((await enabled.json()).user.totpEnabled);
    return secret;
  };
  const login = async (password: string, loginId = 'admin', totpCode?: string) => {
    const res = await post('login', { loginId, password, totpCode });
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
  return { url, post, login, sql, home, password, enroll };
}
export async function chatFixture(t: TestContext) {
  const app = await startApp(t);
  const { sql, post, login, password } = app;
  const temporary = await login(password);
  const secret = 'test-user-password';
  assert.equal(
    (
      await post(
        'change-password',
        { currentPassword: password, newPassword: secret },
        temporary.headers
      )
    ).status,
    200
  );
  await app.enroll(temporary.headers);
  const admin = {
    ...temporary,
    user: { ...temporary.user, totpEnabled: true, mustChangePassword: false },
  };
  async function connect(account: typeof admin) {
    const ready = once(account.socket, 'connect');
    account.socket.connect();
    await ready;
    return {
      ...account,
      call: (event: string, ...args: unknown[]) =>
        account.socket.timeout(2000).emitWithAck(event, ...args),
    };
  }
  const owner = await connect(admin);
  assert.ok(
    (await owner.call('admin:update-registration-policy', { registrationMode: 'open' })).ok
  );
  async function create(name: string) {
    assert.equal(
      (await post('register', { loginId: name, displayName: name, password: secret })).status,
      201
    );
    return connect(await login(secret, name));
  }
  const member = await create('sample_member');
  const outsider = await create('sample_other');
  sql
    .prepare("INSERT INTO friendships VALUES ('fixture',?,?,'accepted',?,?)")
    .run(owner.user.id, member.user.id, new Date().toISOString(), new Date().toISOString());
  return { ...app, owner, member, outsider };
}
