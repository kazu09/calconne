import { reactive, type Ref } from 'vue';
import {
  HISTORY_PAGE_SIZE,
  type ChatMessage,
  type HistoryPage,
  type HistoryRequest,
} from '@/types/chat';

export type HistoryDirection = 'older' | 'newer' | 'latest' | 'around';
export type Timeline = ReturnType<typeof useHistory>;

export function useHistory(
  messages: Ref<ChatMessage[]>,
  scope: () => { roomId: string | null; parentMessageId?: string },
  fetchPage: (request: HistoryRequest) => Promise<HistoryPage>
) {
  let generation = 0;
  const state = reactive({
    hasOlder: false,
    hasNewer: false,
    busy: '' as HistoryDirection | '',
    error: '',
    revision: 0,
    focus: '',
    incoming: 0,
  });
  function reset(items: ChatMessage[] = []) {
    generation++;
    messages.value = items;
    state.hasOlder = items.length === HISTORY_PAGE_SIZE;
    state.hasNewer = false;
    state.busy = '';
    state.error = '';
    state.focus = '';
    state.incoming = 0;
    state.revision++;
  }
  function receive(message: ChatMessage) {
    if (!state.hasNewer) messages.value.push(message);
    if (message.type === 'chat') state.incoming++;
  }
  async function load(direction: HistoryDirection, around?: string, beforePrepend?: () => void) {
    const { roomId, parentMessageId } = scope();
    if (!roomId) return;
    const paging = direction === 'older' || direction === 'newer';
    if (paging && state.busy) return;
    const ticket = ++generation;
    const edge = direction === 'older' ? messages.value[0] : messages.value.at(-1);
    const payload: HistoryRequest = { roomId, parentMessageId, around };
    if (paging && edge)
      payload[direction === 'older' ? 'before' : 'after'] = {
        id: edge.id,
        createdAt: edge.createdAt,
      };
    state.busy = direction;
    state.error = '';
    try {
      const page = await fetchPage(payload);
      if (
        ticket !== generation ||
        roomId !== scope().roomId ||
        parentMessageId !== scope().parentMessageId
      )
        return;
      if (paging && edge) {
        const existing = new Set(messages.value.map((m) => m.id));
        const extra = page.messages.filter((m) => !existing.has(m.id));
        if (direction === 'older') {
          beforePrepend?.();
          state.hasOlder = page.hasOlder;
          messages.value.unshift(...extra);
        } else {
          state.hasNewer = page.hasNewer;
          messages.value.push(...extra);
        }
      } else {
        messages.value = page.messages;
        state.hasNewer = page.hasNewer;
        state.hasOlder = page.hasOlder;
        state.focus = page.threadId ?? around ?? '';
        state.revision++;
      }
      return page;
    } catch (e) {
      if (ticket === generation)
        state.error = e instanceof Error ? e.message : '履歴を取得できませんでした。';
    } finally {
      if (ticket === generation) state.busy = '';
    }
  }
  function clearError() {
    state.error = '';
  }
  return { state, reset, receive, load, clearError };
}
