import { apiFetch, SERVER_URL } from './http';
export async function auditRequest<T>(path: string, proof: string, body?: object): Promise<T> {
  const res = await apiFetch(SERVER_URL + '/api/audit/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(proof ? { Authorization: 'Bearer ' + proof } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok)
    throw new Error(
      json?.error ??
        (res.status === 429
          ? '試行回数の上限です。しばらくお待ちください。'
          : '操作できません。再ログインしてください。')
    );
  return json;
}
