import type { ChatDatabase } from '../db';
import { verifyPassword } from '../lib/auth';

// 非同期の検証中に変更されたハッシュは、書き込み直前のDB照合で拒否する。
export async function verifiedHash(
  db: ChatDatabase,
  key: 'id' | 'login_id',
  value: string,
  password: string
) {
  const hash = db.auth.passwordHash(key, value);
  const valid = await verifyPassword(
    password,
    hash ?? '00000000000000000000000000000000:' + '0'.repeat(128)
  );
  return valid && hash ? hash : '';
}
