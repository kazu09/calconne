import { randomBytes } from 'node:crypto';

import {
  AVATAR_COLORS,
  THEME_NAMES,
  type AvatarColor,
  type MessageType,
  type RoomType,
  type ThemeName,
  type UserRole,
} from '../../../shared/types';

export const SESSION_TTL_DAYS = 30;
export const MAX_ROOM_MESSAGES_FETCH = 200;
export const MAX_ACTIVITIES_FETCH = 50;
export const MENTION_GROUP_HANDLE_PATTERN = /^[a-zA-Z0-9_-]{2,20}$/;
export const FRIEND_CODE_PATTERN = /^CC-[A-Z0-9]{4}-[A-Z0-9]{4}$/i;
export const FRIEND_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const TEMP_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
export const GENERIC_FRIEND_REQUEST_ERROR =
  '申請を送信できませんでした。招待コードまたは相手の受付設定をご確認ください。';

export function createRandomCodeWithPrefix(prefix: string): string {
  const bytes = randomBytes(8);
  let chars = '';
  for (let i = 0; i < 8; i += 1) {
    chars += FRIEND_CODE_ALPHABET[bytes[i] % FRIEND_CODE_ALPHABET.length];
  }
  return `${prefix}-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

export function createRandomFriendCode(): string {
  return createRandomCodeWithPrefix('CC');
}

export function createRandomOrgInviteCode(): string {
  return createRandomCodeWithPrefix('ORG');
}

export function createTemporaryPassword(): string {
  const bytes = randomBytes(12);
  let chars = '';
  for (let i = 0; i < 12; i += 1) {
    chars += TEMP_PASSWORD_ALPHABET[bytes[i] % TEMP_PASSWORD_ALPHABET.length];
  }
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

export interface UserRow {
  id: string;
  login_id: string;
  display_name: string;
  avatar_color: string;
  theme: string;
  role: string;
  friend_code: string;
  allow_id_friend_request: number;
  is_banned: number;
  totp_enabled: number;
  must_change_password: number;
  totp_secret: string | null;
  totp_last_used_step: number | null;
  password_hash: string;
}

export interface PublicUserRow {
  id: string;
  login_id: string;
  display_name: string;
  avatar_color: string;
  theme: string;
  role: string;
  friend_code: string;
  allow_id_friend_request: number;
  is_banned: number;
  totp_enabled: number;
  must_change_password: number;
}

export interface RoomRow {
  mode: import('../../../shared/types').RoomMode;
  id: string;
  name: string;
  type: RoomType;
  is_default: number;
  is_private: number;
  created_by: string | null;
  dm_key: string | null;
  created_at: string;
}

export interface MessageRow {
  id: string;
  room_id: string;
  type: MessageType;
  text: string;
  image_url: string | null;
  image_expired: number;
  edited_at: string | null;
  parent_message_id: string | null;
  pinned_at: string | null;
  pinned_by_name: string | null;
  sender_id: string;
  sender_name: string;
  sender_avatar_color: string;
  created_at: string;
}

export interface DmRoomRow {
  room_id: string;
  room_created_at: string;
  peer_id: string;
  peer_login_id: string;
  peer_display_name: string;
  peer_avatar_color: string;
  last_text: string | null;
  last_created_at: string | null;
}

export interface ReactionRow {
  message_id: string;
  user_id: string;
  emoji: string;
}

export interface FriendshipRow {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: 'pending' | 'accepted';
  created_at: string;
}

export function normalizeAvatarColor(value: string | undefined): AvatarColor {
  if (value && (AVATAR_COLORS as readonly string[]).includes(value)) {
    return value as AvatarColor;
  }
  return 'amber';
}

export function normalizeTheme(value: unknown): ThemeName {
  if (typeof value === 'string' && (THEME_NAMES as readonly string[]).includes(value)) {
    return value as ThemeName;
  }
  return 'yellow';
}

export function normalizeUserRole(value: string | undefined): UserRole {
  return value === 'admin' ? 'admin' : 'user';
}

export function formatTimeFromIso(isoString: string): string {
  return new Date(isoString).toLocaleTimeString('ja-JP', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function buildDmKey(userIdA: string, userIdB: string): string {
  return [userIdA, userIdB].sort().join(':');
}
