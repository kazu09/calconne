export type MessageType = 'chat' | 'system';
export type RoomType = 'group' | 'dm';
export type UserRole = 'user' | 'admin';
export type RegistrationMode = 'open' | 'invite' | 'closed';
export type AnnouncementSeverity = 'info' | 'warning' | 'maintenance';
export type AvatarColor = 'amber' | 'coral' | 'emerald' | 'sky' | 'violet' | 'slate';
export type ThemeName = 'yellow' | 'ocean' | 'dark';
export type ActivityKind =
  'mention' | 'reaction' | 'friend_request' | 'friend_accepted' | 'room_invite' | 'announcement';

export const AVATAR_COLORS: readonly AvatarColor[] = [
  'amber',
  'coral',
  'emerald',
  'sky',
  'violet',
  'slate',
] as const;

export const THEME_NAMES: readonly ThemeName[] = ['yellow', 'ocean', 'dark'] as const;

export function requiresAdminTotp(user: Pick<AuthUser, 'role' | 'totpEnabled'>): boolean {
  return user.role === 'admin' && !user.totpEnabled;
}

export interface AuthUser {
  id: string;
  loginId: string;
  displayName: string;
  avatarColor: AvatarColor;
  theme: ThemeName;
  role: UserRole;
  friendCode: string;
  allowIdFriendRequest: boolean;
  totpEnabled: boolean;
  mustChangePassword: boolean;
}

export interface BlockedUserItem {
  id: string;
  loginId: string;
  displayName: string;
  avatarColor: AvatarColor;
  blockedAt: string;
}

export interface AdminUserItem {
  id: string;
  loginId: string;
  displayName: string;
  avatarColor: AvatarColor;
  role: UserRole;
  isBanned: boolean;
  totpEnabled: boolean;
  mustChangePassword: boolean;
  online: boolean;
  createdAt: string;
}

export interface AdminRegistrationPolicy {
  registrationMode: RegistrationMode;
  registrationInviteCode: string;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  severity: AnnouncementSeverity;
  isActive: boolean;
  createdByName: string;
  time: string;
  createdAt: string;
}

export interface FriendUser {
  id: string;
  loginId: string;
  displayName: string;
  avatarColor: AvatarColor;
  online: boolean;
}

export interface FriendRequestItem {
  requestId: string;
  user: {
    id: string;
    loginId: string;
    displayName: string;
    avatarColor: AvatarColor;
  };
  createdAt: string;
}

export interface FriendsStatePayload {
  friends: FriendUser[];
  incomingRequests: FriendRequestItem[];
  outgoingRequests: FriendRequestItem[];
}

export interface MessageReaction {
  count?: number;
  emoji: string;
  userIds: string[];
}

export const HISTORY_PAGE_SIZE = 50;
export interface HistoryRequest {
  roomId: string;
  parentMessageId?: string;
  before?: Pick<ChatMessage, 'createdAt' | 'id'>;
  after?: Pick<ChatMessage, 'createdAt' | 'id'>;
  around?: string;
}
export interface HistoryPage {
  messages: ChatMessage[];
  hasOlder: boolean;
  hasNewer: boolean;
  // 返信へのジャンプ時は、先にルームの親投稿を読み込む。
  threadId?: string;
}
export interface MessageSource {
  roomId: string;
  messageId: string;
}
export interface ChatMessage {
  forwarded?: boolean;
  poll?: PollCard;
  id: string;
  roomId: string;
  type: MessageType;
  text: string;
  imageUrl: string | null;
  imageExpired?: boolean;
  editedAt: string | null;
  parentMessageId: string | null;
  replyCount: number;
  lastReplyTime: string | null;
  pinnedAt: string | null;
  pinnedByName: string | null;
  senderId: string;
  senderName: string;
  senderAvatarColor: AvatarColor;
  time: string;
  createdAt: string;
  reactions: MessageReaction[];
}

export interface TypingUser {
  userId: string;
  displayName: string;
}

export interface RoomTypingEvent {
  roomId: string;
  parentMessageId?: string | null;
  users: TypingUser[];
}

export interface ThreadMetaEvent {
  roomId: string;
  parentMessageId: string;
  replyCount: number;
  lastReplyTime: string | null;
}

export interface RoomPinsEvent {
  roomId: string;
  pinnedMessages: ChatMessage[];
}

export interface ThreadRepliesResponse {
  ok: boolean;
  error?: string;
  parentMessage?: ChatMessage;
  replies?: ChatMessage[];
}

export interface PinMessageResponse {
  ok: boolean;
  error?: string;
  message?: ChatMessage;
  pinnedMessages?: ChatMessage[];
}

export interface RoomMember {
  socketId: string;
  userId: string;
  loginId: string;
  userName: string;
  avatarColor: AvatarColor;
}

export interface RoomParticipantProfile {
  id: string;
  loginId: string;
  displayName: string;
  avatarColor: AvatarColor;
}

export interface MentionGroup {
  id: string;
  roomId: string;
  handle: string;
  memberIds: string[];
  createdBy: string | null;
}

export interface ActivityItem {
  id: string;
  kind: ActivityKind;
  actorName: string;
  actorLoginId: string;
  roomId: string | null;
  roomName: string | null;
  messageId: string | null;
  summary: string;
  isRead: boolean;
  time: string;
  createdAt: string;
}

export interface RoomSummary {
  mode: RoomMode;
  id: string;
  name: string;
  type: 'group';
  memberCount: number;
  unreadCount: number;
  isDefault: boolean;
  isPrivate: boolean;
  createdBy: string | null;
  invitedUserIds: string[];
}

export interface DmSummary {
  roomId: string;
  peerUser: FriendUser;
  lastMessageText: string | null;
  lastMessageTime: string | null;
  lastActivityAt: string;
  unreadCount: number;
}

export interface SessionInitPayload {
  preferredRoomId?: string;
}

export interface SessionInitResponse {
  ok: boolean;
  error?: string;
  user?: AuthUser;
  currentRoomId?: string | null;
  rooms?: RoomSummary[];
  dms?: DmSummary[];
  friendsState?: FriendsStatePayload;
  blockedUsers?: BlockedUserItem[];
  activities?: ActivityItem[];
  announcements?: AnnouncementItem[];
  allowedReactions?: string[];
  messages?: ChatMessage[];
  pinnedMessages?: ChatMessage[];
  members?: RoomMember[];
  participants?: RoomParticipantProfile[];
  mentionGroups?: MentionGroup[];
}

export interface JoinRoomResponse {
  ok: boolean;
  error?: string;
  roomId?: string;
  messages?: ChatMessage[];
  pinnedMessages?: ChatMessage[];
  members?: RoomMember[];
  participants?: RoomParticipantProfile[];
  mentionGroups?: MentionGroup[];
}

export interface CreateRoomPayload {
  mode?: RoomMode;
  name: string;
  memberIds?: string[];
}

export interface CreateRoomResponse {
  ok: boolean;
  error?: string;
  room?: RoomSummary;
}

export interface DeleteRoomResponse {
  ok: boolean;
  error?: string;
}

export interface InviteRoomResponse {
  ok: boolean;
  error?: string;
}

export interface RenameRoomResponse {
  ok: boolean;
  error?: string;
  name?: string;
}

export interface RemoveRoomMemberResponse {
  ok: boolean;
  error?: string;
}

export interface LeaveRoomResponse {
  ok: boolean;
  error?: string;
}

export interface OpenDmResponse {
  ok: boolean;
  error?: string;
  roomId?: string;
  dm?: DmSummary;
  messages?: ChatMessage[];
  pinnedMessages?: ChatMessage[];
  members?: RoomMember[];
  participants?: RoomParticipantProfile[];
  mentionGroups?: MentionGroup[];
}

export interface UpdateProfilePayload {
  displayName: string;
  avatarColor?: AvatarColor;
}

export interface UpdateProfileResponse {
  ok: boolean;
  error?: string;
  user?: AuthUser;
}

export interface BlockActionResponse {
  ok: boolean;
  error?: string;
  blockedUsers?: BlockedUserItem[];
}

export interface AdminUsersResponse {
  ok: boolean;
  error?: string;
  users?: AdminUserItem[];
}

export interface AdminTempPasswordResponse {
  ok: boolean;
  error?: string;
  loginId?: string;
  displayName?: string;
  temporaryPassword?: string;
  users?: AdminUserItem[];
}

export interface AdminRegistrationPolicyResponse {
  ok: boolean;
  error?: string;
  policy?: AdminRegistrationPolicy;
}

export interface SendMessageResponse {
  ok: boolean;
  error?: string;
}

export interface EditMessageResponse {
  ok: boolean;
  error?: string;
  message?: ChatMessage;
}

export interface DeleteMessageResponse {
  ok: boolean;
  error?: string;
}

export interface MessageDeletedEvent {
  roomId: string;
  messageId: string;
  parentMessageId?: string | null;
}

export interface ToggleReactionResponse {
  ok: boolean;
  error?: string;
}

export interface SearchMessagesResponse {
  ok: boolean;
  error?: string;
  messages?: ChatMessage[];
}

export interface MentionGroupActionResponse {
  ok: boolean;
  error?: string;
  group?: MentionGroup;
  groups?: MentionGroup[];
}

export interface ActivityActionResponse {
  ok: boolean;
  error?: string;
}

export interface AnnouncementActionResponse {
  ok: boolean;
  error?: string;
  announcement?: AnnouncementItem;
}

export interface FriendActionResponse {
  ok: boolean;
  error?: string;
  message?: string;
}

export interface MessageReactionsEvent {
  roomId: string;
  messageId: string;
  reactions: MessageReaction[];
}

export interface RoomDeletedEvent {
  deletedRoomId: string;
  deletedRoomName: string;
}

export interface DmNotifyEvent {
  roomId: string;
  senderId: string;
  senderName: string;
  text: string;
}

export interface FriendNotifyEvent {
  type: 'request_received' | 'request_accepted';
  fromUserName: string;
  fromLoginId: string;
}

export interface MentionNotifyEvent {
  roomId: string;
  roomName: string;
  isDm: boolean;
  senderName: string;
  senderLoginId: string;
  mentionLabel: string;
  text: string;
}

export interface UserProfileUpdatedEvent {
  userId: string;
  displayName: string;
  avatarColor: AvatarColor;
}

export interface ClientToServerEvents {
  'poll:create': (
    payload: PollDraft & { roomId: string },
    callback: (res: ActionResult) => void
  ) => void;
  'poll:vote': (
    payload: { roomId: string; messageId: string; option: number },
    callback: (res: ActionResult) => void
  ) => void;
  'poll:close': (
    payload: { roomId: string; messageId: string },
    callback: (res: ActionResult) => void
  ) => void;
  'message:history': (
    payload: HistoryRequest,
    callback: (res: ActionResult & { page?: HistoryPage }) => void
  ) => void;
  'message:forward': (
    payload: { messageId: string; destinationId: string; save: boolean },
    callback: (res: ActionResult) => void
  ) => void;
  'message:sources': (
    payload: { roomId: string; messageIds: string[] },
    callback: (res: ActionResult & { sources?: Record<string, MessageSource> }) => void
  ) => void;
  'message:report': (
    payload: { messageId: string; reason: string },
    callback: (res: ActionResult) => void
  ) => void;

  'session:init': (
    payload: SessionInitPayload,
    callback: (res: SessionInitResponse) => void
  ) => void;
  'user:update-profile': (
    payload: UpdateProfilePayload,
    callback: (res: UpdateProfileResponse) => void
  ) => void;
  'user:update-theme': (
    payload: { theme: ThemeName },
    callback: (res: UpdateProfileResponse) => void
  ) => void;
  'user:regenerate-friend-code': (callback: (res: UpdateProfileResponse) => void) => void;
  'user:update-friend-privacy': (
    payload: { allowIdFriendRequest: boolean },
    callback: (res: UpdateProfileResponse) => void
  ) => void;
  'user:block': (
    payload: { targetUserId: string },
    callback: (res: BlockActionResponse) => void
  ) => void;
  'user:unblock': (
    payload: { targetUserId: string },
    callback: (res: BlockActionResponse) => void
  ) => void;
  'admin:list-users': (callback: (res: AdminUsersResponse) => void) => void;
  'admin:set-role': (
    payload: { targetUserId: string; role: UserRole },
    callback: (res: AdminUsersResponse) => void
  ) => void;
  'admin:set-banned': (
    payload: { targetUserId: string; isBanned: boolean },
    callback: (res: AdminUsersResponse) => void
  ) => void;
  'admin:reset-totp': (
    payload: { targetUserId: string },
    callback: (res: AdminUsersResponse) => void
  ) => void;
  'admin:reset-password': (
    payload: { targetUserId: string; reason: string },
    callback: (res: AdminTempPasswordResponse) => void
  ) => void;
  'admin:create-user': (
    payload: { loginId: string; displayName: string; reason: string },
    callback: (res: AdminTempPasswordResponse) => void
  ) => void;
  'admin:get-registration-policy': (
    callback: (res: AdminRegistrationPolicyResponse) => void
  ) => void;
  'admin:update-registration-policy': (
    payload: { registrationMode?: RegistrationMode; regenerateInviteCode?: boolean },
    callback: (res: AdminRegistrationPolicyResponse) => void
  ) => void;
  'friend:request': (
    payload: { targetLoginId: string },
    callback: (res: FriendActionResponse) => void
  ) => void;
  'friend:accept': (
    payload: { requestId: string },
    callback: (res: FriendActionResponse) => void
  ) => void;
  'friend:reject': (
    payload: { requestId: string },
    callback: (res: FriendActionResponse) => void
  ) => void;
  'friend:remove': (
    payload: { friendUserId: string },
    callback: (res: FriendActionResponse) => void
  ) => void;
  'room:join': (payload: { roomId: string }, callback: (res: JoinRoomResponse) => void) => void;
  'room:create': (payload: CreateRoomPayload, callback: (res: CreateRoomResponse) => void) => void;
  'room:delete': (payload: { roomId: string }, callback: (res: DeleteRoomResponse) => void) => void;
  'room:invite': (
    payload: { roomId: string; targetUserId: string },
    callback: (res: InviteRoomResponse) => void
  ) => void;
  'room:rename': (
    payload: { roomId: string; name: string },
    callback: (res: RenameRoomResponse) => void
  ) => void;
  'room:remove-member': (
    payload: { roomId: string; targetUserId: string },
    callback: (res: RemoveRoomMemberResponse) => void
  ) => void;
  'room:leave': (payload: { roomId: string }, callback: (res: LeaveRoomResponse) => void) => void;
  'mention-group:save': (
    payload: { roomId: string; groupId?: string; handle: string; memberIds: string[] },
    callback: (res: MentionGroupActionResponse) => void
  ) => void;
  'mention-group:delete': (
    payload: { roomId: string; groupId: string },
    callback: (res: MentionGroupActionResponse) => void
  ) => void;
  'activity:mark-read': (
    payload: { activityId?: string },
    callback?: (res: ActivityActionResponse) => void
  ) => void;
  'announcement:create': (
    payload: { title: string; body: string; severity: AnnouncementSeverity },
    callback: (res: AnnouncementActionResponse) => void
  ) => void;
  'announcement:toggle': (
    payload: { announcementId: string; isActive: boolean },
    callback: (res: AnnouncementActionResponse) => void
  ) => void;
  'announcement:delete': (
    payload: { announcementId: string },
    callback: (res: AnnouncementActionResponse) => void
  ) => void;
  'dm:open': (payload: { targetUserId: string }, callback: (res: OpenDmResponse) => void) => void;
  'message:send': (
    payload: { roomId?: string; text?: string; imageUrl?: string; parentMessageId?: string },
    callback?: (res: SendMessageResponse) => void
  ) => void;
  'thread:load': (
    payload: { parentMessageId: string },
    callback: (res: ThreadRepliesResponse) => void
  ) => void;
  'message:pin': (
    payload: { messageId: string; pinned: boolean },
    callback: (res: PinMessageResponse) => void
  ) => void;
  'typing:update': (payload: {
    roomId: string;
    isTyping: boolean;
    parentMessageId?: string | null;
  }) => void;
  'message:edit': (
    payload: { messageId: string; text: string },
    callback: (res: EditMessageResponse) => void
  ) => void;
  'message:delete': (
    payload: { messageId: string },
    callback: (res: DeleteMessageResponse) => void
  ) => void;
  'message:react': (
    payload: { messageId: string; emoji: string },
    callback?: (res: ToggleReactionResponse) => void
  ) => void;
  'message:search': (
    payload: { roomId: string; query: string },
    callback: (res: SearchMessagesResponse) => void
  ) => void;
}

export interface ServerToClientEvents {
  'poll:state': (state: PollState) => void;
  'auth:user-updated': (user: AuthUser) => void;
  'user:profile-updated': (payload: UserProfileUpdatedEvent) => void;
  'account:banned': (payload: { message: string }) => void;
  'rooms:updated': (rooms: RoomSummary[]) => void;
  'dms:updated': (dms: DmSummary[]) => void;
  'friends:updated': (state: FriendsStatePayload) => void;
  'blocked:updated': (blockedUsers: BlockedUserItem[]) => void;
  'activities:updated': (activities: ActivityItem[]) => void;
  'announcements:updated': (announcements: AnnouncementItem[]) => void;
  'friend:notify': (payload: FriendNotifyEvent) => void;
  'room:members': (members: RoomMember[]) => void;
  'room:participants': (participants: RoomParticipantProfile[]) => void;
  'room:mention-groups': (groups: MentionGroup[]) => void;
  'message:new': (message: ChatMessage) => void;
  'message:updated': (message: ChatMessage) => void;
  'message:deleted': (payload: MessageDeletedEvent) => void;
  'message:reactions': (payload: MessageReactionsEvent) => void;
  'thread:meta-updated': (payload: ThreadMetaEvent) => void;
  'room:pins-updated': (payload: RoomPinsEvent) => void;
  'room:typing': (payload: RoomTypingEvent) => void;
  'room:deleted': (payload: RoomDeletedEvent) => void;
  'dm:notify': (payload: DmNotifyEvent) => void;
  'mention:notify': (payload: MentionNotifyEvent) => void;
}

export type RoomMode = 'standard' | 'anonymous' | 'personal';
export interface ReportSummary {
  id: string;
  roomId: string;
  roomName: string;
  messageId: string;
  text: string;
  reason: string;
  createdAt: string;
  deleted: boolean;
}
export interface AuditAuthor {
  userId: string;
  loginId: string;
  displayName: string;
}
export interface ActionResult {
  ok: boolean;
  error?: string;
}

export interface PollDraft {
  question: string;
  options: string[];
}
export type PollCard = PollDraft &
  (
    | { kind: 'question'; closed: boolean }
    | { kind: 'result'; counts: number[]; total: number; percentages: number[] }
  );
export interface PollState {
  roomId: string;
  created: string[];
  answered: string[];
}
