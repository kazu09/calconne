import type { DatabaseSync } from 'node:sqlite';
import type { AuthUser, ChatMessage, PollCard, PollDraft, PollState } from '../../../shared/types';
import type { MessagesRepository } from './messages';
import type { RoomsRepository } from './rooms';

interface PollRow {
  message_id: string;
  creator: string;
  question: string;
  options: string;
  counts: string;
  closed: number;
}
type Outcome =
  { ok: false; error: string } | { ok: true; message?: ChatMessage; updated?: ChatMessage };
const denied = { ok: false, error: 'この集計は操作できません。' } as const;

export class PollsRepository {
  constructor(
    private readonly db: DatabaseSync,
    private readonly rooms: RoomsRepository
  ) {}
  state(roomId: string, userId: string): PollState {
    const rows = this.db
      .prepare(
        `SELECT p.message_id,p.creator=? AS mine,v.user_id IS NOT NULL AS voted FROM polls p
    JOIN messages m ON m.id=p.message_id LEFT JOIN poll_voters v ON v.message_id=p.message_id AND v.user_id=?
    WHERE m.room_id=? AND p.closed=0 AND (p.creator=? OR v.user_id IS NOT NULL)`
      )
      .all(userId, userId, roomId, userId);
    return {
      roomId,
      created: rows.filter((r) => r.mine).map((r) => String(r.message_id)),
      answered: rows.filter((r) => r.voted).map((r) => String(r.message_id)),
    };
  }
  cards(ids: string[]): Map<string, PollCard> {
    const placeholders = ids.map(() => '?').join(',');
    const cards = new Map<string, PollCard>();
    for (const row of this.db
      .prepare(
        `SELECT message_id,question,options,closed FROM polls WHERE message_id IN (${placeholders})`
      )
      .all(...ids)) {
      cards.set(String(row.message_id), {
        kind: 'question',
        question: String(row.question),
        options: JSON.parse(String(row.options)),
        closed: Boolean(row.closed),
      });
    }
    for (const row of this.db
      .prepare(`SELECT message_id,snapshot FROM poll_results WHERE message_id IN (${placeholders})`)
      .all(...ids)) {
      cards.set(String(row.message_id), JSON.parse(String(row.snapshot)));
    }
    return cards;
  }
  private post(messages: MessagesRepository, roomId: string, user: AuthUser, card: PollCard) {
    const text =
      (card.kind === 'question' ? '【集計】' : '【集計結果】') +
      card.question +
      '\n' +
      card.options.join(' / ');
    const message = messages.appendMessage({
      roomId,
      type: 'chat',
      senderId: user.id,
      senderName: user.displayName,
      senderAvatarColor: user.avatarColor,
      text,
    });
    return { ...message, poll: card };
  }
  create(messages: MessagesRepository, roomId: string, user: AuthUser, draft: PollDraft): Outcome {
    if (!this.rooms.canPost(roomId, user.id) || this.rooms.getRoomById(roomId)?.mode === 'personal')
      return denied;
    const { question, options } = draft;
    if (
      !question.trim() ||
      options.length < 2 ||
      options.length > 4 ||
      options.some((s) => !s.trim()) ||
      new Set(options).size !== options.length
    )
      return { ok: false, error: '質問と、重複しない選択肢を2〜4件入力してください。' };
    const message = this.post(messages, roomId, user, {
      kind: 'question',
      closed: false,
      question,
      options,
    });
    this.db
      .prepare('INSERT INTO polls(message_id,creator,question,options,counts) VALUES(?,?,?,?,?)')
      .run(
        message.id,
        user.id,
        question,
        JSON.stringify(options),
        JSON.stringify(options.map(() => 0))
      );
    return { ok: true, message };
  }
  private open(roomId: string, userId: string, id: string) {
    if (!this.rooms.canPost(roomId, userId)) return;
    return this.db
      .prepare(
        `SELECT p.* FROM polls p JOIN messages m ON p.message_id=m.id
    WHERE p.message_id=? AND m.room_id=? AND p.closed=0`
      )
      .get(id, roomId) as unknown as PollRow | undefined;
  }
  vote(roomId: string, userId: string, id: string, option: number): Outcome {
    const poll = this.open(roomId, userId, id);
    if (!poll) return denied;
    const counts: number[] = JSON.parse(poll.counts);
    if (!Number.isInteger(option) || option < 0 || option >= counts.length) return denied;
    const inserted = this.db
      .prepare('INSERT OR IGNORE INTO poll_voters(message_id,user_id) VALUES(?,?)')
      .run(id, userId);
    if (!inserted.changes) return { ok: false, error: 'すでに回答済みです。' };
    counts[option]++;
    this.db.prepare('UPDATE polls SET counts=? WHERE message_id=?').run(JSON.stringify(counts), id);
    return { ok: true };
  }
  close(messages: MessagesRepository, roomId: string, user: AuthUser, id: string): Outcome {
    const poll = this.open(roomId, user.id, id);
    if (!poll || poll.creator !== user.id) return denied;
    const counts: number[] = JSON.parse(poll.counts);
    const total = counts.reduce((a, b) => a + b, 0);
    const percentages = counts.map((n) => (total ? Math.round((n * 1000) / total) / 10 : 0));
    const card: PollCard = {
      kind: 'result',
      counts,
      total,
      percentages,
      question: poll.question,
      options: JSON.parse(poll.options),
    };
    const changed = this.db
      .prepare('UPDATE polls SET closed=1 WHERE message_id=? AND closed=0 AND creator=?')
      .run(id, user.id);
    if (!changed.changes) return denied;
    const message = this.post(messages, roomId, user, card);
    this.db
      .prepare('INSERT INTO poll_results(message_id,poll_id,snapshot) VALUES(?,?,?)')
      .run(message.id, id, JSON.stringify(card));
    this.db.prepare('DELETE FROM poll_voters WHERE message_id=?').run(id);
    return { ok: true, message, updated: messages.getHydratedMessageById(id) ?? undefined };
  }
}
