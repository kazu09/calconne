import type { AuthUser, RegistrationMode } from '../types/chat';

import { SERVER_URL, apiFetch } from './http';
// Cookie 単独での操作を防ぐための照合値。認証用 Cookie は HttpOnly。
const TOKEN_STORAGE_KEY = 'calconne_auth_token';

export interface AuthSuccessResponse {
  token: string;
  user: AuthUser;
}

export type LoginResponse =
  { requiresTotp: true } | { requiresTotp: false; token: string; user: AuthUser };

export interface TotpSetupResponse {
  secret: string;
  otpauthUri: string;
  qrDataUrl: string;
}

export function getSavedToken(): string | null {
  return sessionStorage.getItem(TOKEN_STORAGE_KEY) || localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function saveToken(token: string, rememberMe: boolean): void {
  clearSavedToken();
  if (rememberMe) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  }
}

export function clearSavedToken(): void {
  sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem(TOKEN_STORAGE_KEY);
}

async function parseJsonSafe(response: Response): Promise<Record<string, unknown>> {
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function fetchAuthPolicy(): Promise<{ registrationMode: RegistrationMode }> {
  try {
    const response = await apiFetch(`${SERVER_URL}/api/auth/policy`);
    if (!response.ok) {
      return { registrationMode: 'closed' };
    }
    const data = await parseJsonSafe(response);
    const mode = data.registrationMode;
    if (mode === 'invite' || mode === 'open') {
      return { registrationMode: mode };
    }
    return { registrationMode: 'closed' };
  } catch {
    return { registrationMode: 'closed' };
  }
}

export async function registerAccount(params: {
  loginId: string;
  rememberMe?: boolean;
  displayName: string;
  password: string;
  inviteCode?: string;
}): Promise<AuthSuccessResponse> {
  const response = await apiFetch(`${SERVER_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : 'アカウント登録に失敗しました。');
  }
  return data as unknown as AuthSuccessResponse;
}

export async function loginAccount(params: {
  loginId: string;
  rememberMe?: boolean;
  password: string;
  totpCode?: string;
}): Promise<LoginResponse> {
  const response = await apiFetch(`${SERVER_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : 'ログインに失敗しました。');
  }
  if (data.requiresTotp === true) {
    return { requiresTotp: true };
  }
  return {
    requiresTotp: false,
    token: String(data.token),
    user: data.user as AuthUser,
  };
}

export async function setupTotp(token: string): Promise<TotpSetupResponse> {
  const response = await apiFetch(`${SERVER_URL}/api/auth/totp/setup`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseJsonSafe(response);
  if (!response.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : 'QRコードの生成に失敗しました。');
  }
  return data as unknown as TotpSetupResponse;
}

export async function enableTotp(params: { token: string; code: string }): Promise<AuthUser> {
  const response = await apiFetch(`${SERVER_URL}/api/auth/totp/enable`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({ code: params.code }),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : '二要素認証の有効化に失敗しました。'
    );
  }
  return data.user as AuthUser;
}

export async function disableTotp(params: {
  token: string;
  password: string;
  code: string;
}): Promise<AuthUser> {
  const response = await apiFetch(`${SERVER_URL}/api/auth/totp/disable`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({ password: params.password, code: params.code }),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : '二要素認証の解除に失敗しました。'
    );
  }
  return data.user as AuthUser;
}

export async function resetPasswordWithTotp(params: {
  loginId: string;
  totpCode: string;
  newPassword: string;
}): Promise<void> {
  const response = await apiFetch(`${SERVER_URL}/api/auth/reset-password-totp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : 'パスワードの再設定に失敗しました。'
    );
  }
}

export async function fetchCurrentUser(token: string): Promise<AuthUser | null> {
  const response = await apiFetch(`${SERVER_URL}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    return null;
  }
  const data = await parseJsonSafe(response);
  return (data.user as AuthUser | undefined) ?? null;
}

export async function changeAccountPassword(params: {
  token: string;
  currentPassword: string;
  newPassword: string;
}): Promise<AuthUser | null> {
  const response = await apiFetch(`${SERVER_URL}/api/auth/change-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({
      currentPassword: params.currentPassword,
      newPassword: params.newPassword,
    }),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : 'パスワードの変更に失敗しました。'
    );
  }
  return (data.user as AuthUser | undefined) ?? null;
}

export async function deleteAccount(params: { token: string; password: string }): Promise<void> {
  const response = await apiFetch(`${SERVER_URL}/api/auth/delete-account`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({ password: params.password }),
  });
  const data = await parseJsonSafe(response);
  if (!response.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : 'アカウントの削除に失敗しました。'
    );
  }
}

export async function logoutAccount(token: string): Promise<void> {
  try {
    await apiFetch(`${SERVER_URL}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // サーバー到達不可時でもローカルのトークンは破棄する
  }
}
