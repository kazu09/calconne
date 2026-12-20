import fs from 'node:fs';
import { configFile } from './paths';
import type { RegistrationMode } from '../../shared/types';

export interface InitialAdminConfig {
  loginId: string;
  displayName: string;
}

export interface ServerConfig {
  port: number;
  clientOrigin: string;
  registrationMode: RegistrationMode;
  registrationInviteCode: string | null;
  imageRetentionDays: number;
  reactions: string[];
  initialAdmin: InitialAdminConfig | null;
}

interface RawConfigFile {
  port?: unknown;
  clientOrigin?: unknown;
  registrationMode?: unknown;
  registrationInviteCode?: unknown;
  imageRetentionDays?: unknown;
  reactions?: unknown;
  initialAdmin?: {
    loginId?: unknown;
    displayName?: unknown;
  } | null;
}

const DEFAULT_PORT = 3000;
const DEFAULT_CLIENT_ORIGIN = 'http://localhost:5173';
const DEFAULT_IMAGE_RETENTION_DAYS = 7;

function normalizeRegistrationMode(value: unknown): RegistrationMode {
  if (value === 'invite' || value === 'open') {
    return value;
  }
  return 'closed';
}

export function loadServerConfig(configPath?: string): ServerConfig {
  const resolvedPath = configPath || configFile;
  const raw = JSON.parse(fs.readFileSync(resolvedPath, 'utf8')) as RawConfigFile;

  const filePort =
    typeof raw.port === 'number' && Number.isFinite(raw.port) ? raw.port : DEFAULT_PORT;
  const port = Number(process.env.PORT || filePort);

  const fileOrigin =
    typeof raw.clientOrigin === 'string' && raw.clientOrigin.trim()
      ? raw.clientOrigin.trim()
      : DEFAULT_CLIENT_ORIGIN;
  const clientOrigin =
    process.env.CLIENT_ORIGIN ||
    (process.env.CLIENT_DIST && fileOrigin === DEFAULT_CLIENT_ORIGIN
      ? `http://localhost:${port}`
      : fileOrigin);

  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('PORT が不正です。');
  const origin = new URL(clientOrigin);
  if (!['http:', 'https:'].includes(origin.protocol) || origin.origin !== clientOrigin) {
    throw Error('CLIENT_ORIGIN は末尾の / を除いたオリジンを指定してください。');
  }
  const registrationMode = normalizeRegistrationMode(
    process.env.REGISTRATION_MODE || raw.registrationMode
  );
  const rawInviteCode =
    typeof raw.registrationInviteCode === 'string' && raw.registrationInviteCode.trim()
      ? raw.registrationInviteCode.trim().toUpperCase()
      : null;

  const rawRetention = raw.imageRetentionDays;
  const imageRetentionDays =
    typeof rawRetention === 'number' && Number.isFinite(rawRetention) && rawRetention >= 0
      ? Math.floor(rawRetention)
      : DEFAULT_IMAGE_RETENTION_DAYS;

  const reactions: string[] = Array.isArray(raw.reactions)
    ? Array.from(
        new Set(
          raw.reactions
            .filter((item): item is string => typeof item === 'string')
            .map((item) => item.trim())
            .filter((item) => item.length > 0 && item.length <= 16)
        )
      ).slice(0, 30)
    : [];

  let initialAdmin: InitialAdminConfig | null = null;
  if (raw.initialAdmin && typeof raw.initialAdmin === 'object') {
    const loginId =
      typeof raw.initialAdmin.loginId === 'string' ? raw.initialAdmin.loginId.trim() : '';
    const displayName =
      typeof raw.initialAdmin.displayName === 'string' && raw.initialAdmin.displayName.trim()
        ? raw.initialAdmin.displayName.trim()
        : '管理者';

    if (loginId) {
      initialAdmin = { loginId, displayName };
    }
  }

  return {
    port,
    clientOrigin,
    registrationMode,
    registrationInviteCode: rawInviteCode,
    imageRetentionDays,
    reactions,
    initialAdmin,
  };
}
