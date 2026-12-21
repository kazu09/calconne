import { computed, reactive, watch, type Ref } from 'vue';
import type { Socket } from 'socket.io-client';
import type {
  ChatMessage,
  ClientToServerEvents,
  ServerToClientEvents,
  RoomSummary,
  DmSummary,
  MessageSource,
} from '@/types/chat';

export type Sharing = ReturnType<typeof useMessageSharing>;

export function useMessageSharing(
  connection: () => Socket<ServerToClientEvents, ClientToServerEvents> | null,
  roomId: Ref<string | null>,
  rooms: Ref<RoomSummary[]>,
  dms: Ref<DmSummary[]>,
  messages: Ref<ChatMessage[]>,
  replies: Ref<ChatMessage[]>,
  navigate: (roomId: string, messageId: string) => void,
  notice: Ref<string>
) {
  const state = reactive({
    selected: null as ChatMessage | null,
    sources: {} as Record<string, MessageSource>,
  });
  const destinations = computed(() => [
    ...rooms.value
      .filter((room) => room.mode !== 'anonymous' && room.id !== roomId.value)
      .map((room) => ({
        id: room.id,
        name: room.name,
        type: room.mode === 'personal' ? '個人スペース' : 'ルーム',
      })),
    ...dms.value
      .filter((dm) => dm.roomId !== roomId.value)
      .map((dm) => ({
        id: dm.roomId,
        name: dm.peerUser.displayName + ' (@' + dm.peerUser.loginId + ')',
        type: 'DM',
      })),
  ]);
  const canCopyLink = computed(() =>
    rooms.value.some((r) => r.id === roomId.value && r.mode === 'standard')
  );
  const ids = computed(() =>
    [...messages.value, ...replies.value]
      .filter((m) => m.forwarded)
      .map((m) => m.id)
      .join(',')
  );
  // 参加権限の変化・再接続時にも再照合する。新着だけで全件を問い合わせない。
  watch(
    [
      roomId,
      ids,
      () => rooms.value.map((r) => r.id).join(','),
      () =>
        dms.value
          .map((d) => d.roomId)
          .sort()
          .join(','),
    ],
    async ([current, keys], _, invalidate) => {
      let active = true;
      invalidate(() => {
        active = false;
      });
      const socket = connection();
      state.sources = {};
      if (!current || !keys || !socket?.connected) return;
      const all = keys.split(',');
      for (let i = 0; i < all.length && active; i += 100) {
        try {
          const result = await socket
            .timeout(6000)
            .emitWithAck('message:sources', { roomId: current, messageIds: all.slice(i, i + 100) });
          if (active && result.ok && result.sources) Object.assign(state.sources, result.sources);
        } catch {
          return;
        }
      }
    }
  );
  watch(roomId, () => {
    state.selected = null;
  });
  function original(id: string) {
    const source = state.sources[id];
    if (source) navigate(source.roomId, source.messageId);
  }
  async function send(destinationId: string, save: boolean) {
    const socket = connection();
    const item = state.selected;
    if (!socket?.connected || !item || item.roomId !== roomId.value)
      throw Error('接続を確認してください。');
    const result = await socket
      .timeout(10000)
      .emitWithAck('message:forward', { messageId: item.id, destinationId, save });
    if (!result.ok) throw Error(result.error);
    if (state.selected === item) {
      state.selected = null;
      notice.value = save ? '個人スペースに保存しました。' : '転送しました。';
    }
  }
  function followLink() {
    const match = location.hash.match(/^#message\/([\w-]+)\/([\w-]+)$/);
    if (!match || !connection()?.connected) return;
    history.replaceState(null, '', location.pathname + location.search);
    if (rooms.value.some((r) => r.id === match[1] && r.mode === 'standard'))
      navigate(match[1], match[2]);
    else notice.value = 'この投稿は閲覧できません。';
  }
  function select(message: ChatMessage | null) {
    state.selected = message;
  }
  return reactive({ state, select, canCopyLink, destinations, send, original, followLink });
}
