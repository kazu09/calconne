import { test } from 'node:test';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { chatFixture } from './fixture';

test(
  '集計の公開制御、匿名回答、確定スナップショット、回答と締切の競合',
  { timeout: 25000 },
  async (t) => {
    const { owner, member, outsider, sql } = await chatFixture(t);
    for (const mode of ['standard', 'anonymous', 'dm']) {
      const roomId =
        mode === 'dm'
          ? (await owner.call('dm:open', { targetUserId: member.user.id })).roomId
          : (await owner.call('room:create', { name: mode, mode, memberIds: [member.user.id] }))
              .room.id;
      for (const client of [owner, member])
        assert.ok((await client.call('room:join', { roomId })).ok);
      const draft = { roomId, question: '日程', options: ['月', '火', '水', '木'] };
      if (mode === 'standard') {
        for (const options of [['月'], ['月', '月'], ['月', '火', '水', '木', '金']])
          assert.equal((await member.call('poll:create', { ...draft, options })).ok, false);
      }
      const opening = once(owner.socket, 'message:new');
      assert.ok((await member.call('poll:create', draft)).ok);
      const [question] = await opening;
      if (mode === 'anonymous') assert.ok(!JSON.stringify(question).includes(member.user.id));
      const target = { roomId, messageId: question.id };
      const vote = { ...target, option: 2 };
      assert.equal((await outsider.call('poll:vote', vote)).ok, false);
      assert.ok((await owner.call('poll:vote', vote)).ok);
      assert.equal((await owner.call('poll:vote', { ...vote, option: 0 })).ok, false);
      assert.equal((await owner.call('poll:close', target)).ok, false);
      const history = async () =>
        (await member.call('room:join', { roomId })).messages.filter(
          (m: { poll?: unknown }) => m.poll
        );
      assert.deepEqual((await history())[0].poll, {
        kind: 'question',
        question: draft.question,
        options: draft.options,
        closed: false,
      });
      const closing = once(owner.socket, 'message:new');
      assert.ok((await member.call('poll:close', target)).ok);
      const [result] = await closing;
      assert.deepEqual(result.poll, {
        kind: 'result',
        question: draft.question,
        options: draft.options,
        total: 1,
        counts: [0, 0, 1, 0],
        percentages: [0, 0, 100, 0],
      });
      assert.ok(!JSON.stringify(result).includes(owner.user.id));
      assert.equal((await member.call('poll:vote', vote)).ok, false);
      assert.equal((await member.call('poll:close', target)).ok, false);
      const saved = await history();
      assert.equal(saved.length, 2);
      assert.ok(saved[0].poll.closed);
      assert.deepEqual(saved[1].poll, result.poll);
      const search = await owner.call('message:search', { roomId, query: '集計結果' });
      assert.deepEqual(search.messages[0].poll, result.poll);
    }
    const roomId = (await owner.call('dm:open', { targetUserId: member.user.id })).roomId;
    const next = once(owner.socket, 'message:new');
    assert.ok(
      (await owner.call('poll:create', { roomId, question: '競合', options: ['a', 'b'] })).ok
    );
    const messageId = (await next)[0].id;
    const final = once(member.socket, 'message:new');
    const [vote, close] = await Promise.all([
      member.call('poll:vote', { roomId, messageId, option: 0 }),
      owner.call('poll:close', { roomId, messageId }),
    ]);
    assert.ok(close.ok);
    assert.equal((await final)[0].poll.total, Number(vote.ok));
    assert.equal(sql.prepare('SELECT count(*) AS n FROM poll_voters').get()?.n, 0);
  }
);
