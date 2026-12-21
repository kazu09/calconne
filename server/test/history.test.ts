import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chatFixture } from './fixture';
import type { ChatMessage, HistoryRequest, HistoryPage } from '../../shared/types';

test('履歴の境界・削除・同時刻・過去のスレッドとアクセス権', async (t) => {
  const { member, owner, sql } = await chatFixture(t);
  const roomId = (await member.call('room:create', { name: '履歴', mode: 'personal' })).room.id;
  const insert = sql.prepare(
    "INSERT INTO messages(id,room_id,type,text,parent_message_id,sender_id,sender_name,created_at) VALUES(?,?,'chat',?,?,?,?,?)"
  );
  const time = '2026-01-01T00:00:00.000Z';
  for (let i = 0; i < 255; i++) {
    const n = String(i).padStart(3, '0');
    for (const prefix of ['p', 'r'])
      insert.run(
        prefix + n,
        roomId,
        prefix + n,
        prefix === 'r' ? 'p040' : null,
        member.user.id,
        'test',
        time
      );
  }
  const initial = await member.call('room:join', { roomId });
  assert.equal(initial.messages.length, 50);
  assert.equal(initial.messages[0].id, 'p205');
  const read = async (params: Partial<HistoryRequest> = {}): Promise<HistoryPage> => {
    const response = await member.call('message:history', { roomId, ...params });
    assert.ok(response.ok);
    return response.page;
  };
  const cursor = ({ id, createdAt }: ChatMessage) => ({ id, createdAt });
  const all: ChatMessage[] = [...initial.messages];
  sql.prepare('DELETE FROM messages WHERE id=?').run(all[0].id);
  for (let i = 0; i < 5; i++) {
    const batch = await read({ before: cursor(all[0]) });
    assert.equal(batch.hasOlder, i !== 4);
    all.unshift(...batch.messages);
  }
  assert.equal(all.length, 255);
  assert.equal(new Set(all.map((m) => m.id)).size, 255);
  assert.equal(all[0].id, 'p000');
  const around = await read({ around: 'p040' });
  assert.ok(around.hasOlder && around.hasNewer);
  assert.equal(around.messages[25].id, 'p040');
  assert.equal((await read({ after: cursor(around.messages[49]) })).messages[0].id, 'p065');
  assert.equal((await read({ around: 'r051' })).threadId, 'p040');
  const thread = await member.call('thread:load', { parentMessageId: 'p040' });
  assert.equal(thread.replies[0].id, 'r205');
  assert.equal((await read({ parentMessageId: 'p040', around: 'r051' })).messages[25].id, 'r051');
  assert.equal(
    (await read({ parentMessageId: 'p040', before: cursor(thread.replies[0]) })).messages[0].id,
    'r155'
  );
  assert.equal((await owner.call('message:history', { roomId, around: 'r051' })).ok, false);
  assert.equal(
    (await member.call('message:history', { roomId, parentMessageId: 'p042', around: 'r051' })).ok,
    false
  );
  assert.equal((await member.call('message:history', { roomId, around: 'p205' })).ok, false);
});

test('転送と保存は独立したコピー。元画像・リンクの権限と匿名チャンネルの制限', async (t) => {
  const { member, owner, outsider, sql, url } = await chatFixture(t);
  const space = (await member.call('room:create', { name: '個人メモ', mode: 'personal' })).room.id;
  const group = (await owner.call('room:create', { name: '共有', memberIds: [member.user.id] }))
    .room.id;
  const anon = (
    await owner.call('room:create', {
      name: '匿名',
      mode: 'anonymous',
      memberIds: [member.user.id],
    })
  ).room.id;
  const other = (await owner.call('room:create', { name: '管理者用', mode: 'personal' })).room.id;
  const dm = (await owner.call('dm:open', { targetUserId: member.user.id })).roomId;
  const forward = (messageId: string, destinationId: string, save = false) =>
    member.call('message:forward', { messageId, destinationId, save });
  const lookup = (roomId: string, id: string) => ({ roomId, messageIds: [id] });
  const join = async (roomId: string) => {
    const res = await member.call('room:join', { roomId });
    assert.ok(res.ok);
    return res.messages as ChatMessage[];
  };
  await join(space);
  await owner.call('room:join', { roomId: group });
  const upload = await fetch(url + '/api/uploads/image', {
    method: 'POST',
    headers: { ...member.headers, 'Content-Type': 'image/png' },
    body: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64'
    ),
  });
  const { imageUrl } = await upload.json();
  const sent = once(member.socket, 'message:new');
  const text = '**共有** @admin';
  assert.ok((await member.call('message:send', { text, imageUrl })).ok);
  const [original] = await sent;
  assert.equal((await forward(original.id, anon)).ok, false);
  assert.equal((await forward(original.id, other, true)).ok, false);
  assert.equal((await forward(original.id, space, true)).ok, false);
  const incoming = once(owner.socket, 'message:new');
  assert.ok((await forward(original.id, group)).ok);
  const [copy] = await incoming;
  assert.equal(copy.forwarded, true);
  assert.equal(copy.text, text);
  assert.notEqual(copy.imageUrl, imageUrl);
  for (const hidden of [space, imageUrl, original.id, '個人メモ'])
    assert.ok(!JSON.stringify(copy).includes(hidden));
  assert.equal((await fetch(url + '/api' + imageUrl, { headers: owner.headers })).status, 403);
  assert.equal((await fetch(url + '/api' + copy.imageUrl, { headers: owner.headers })).status, 200);
  assert.equal(
    (await fetch(url + '/api' + copy.imageUrl, { headers: outsider.headers })).status,
    403
  );
  const payload = lookup(group, copy.id);
  assert.deepEqual((await owner.call('message:sources', payload)).sources, {});
  assert.equal((await outsider.call('message:sources', payload)).ok, false);
  assert.equal(
    (
      await owner.call('message:forward', {
        messageId: original.id,
        destinationId: other,
        save: true,
      })
    ).ok,
    false
  );
  assert.equal(
    sql
      .prepare("SELECT count(*) AS n FROM activities WHERE room_id=? AND kind='mention'")
      .get(group)?.n,
    0
  );
  await join(group);
  assert.deepEqual((await member.call('message:sources', payload)).sources[copy.id], {
    roomId: space,
    messageId: original.id,
  });
  assert.ok((await member.call('message:edit', { messageId: original.id, text: '更新' })).ok);
  assert.ok((await member.call('message:delete', { messageId: original.id })).ok);
  assert.deepEqual((await member.call('message:sources', payload)).sources, {});
  assert.equal((await join(group)).find((m) => m.id === copy.id)?.text, text);
  assert.equal((await fetch(url + '/api' + copy.imageUrl, { headers: owner.headers })).status, 200);
  assert.ok((await forward(copy.id, space, true)).ok);
  assert.ok((await forward(copy.id, dm)).ok);
  assert.ok((await join(space)).some((m) => m.forwarded && m.text === text));
  assert.ok((await join(dm)).some((m) => m.forwarded && m.text === text));
  await join(anon);
  const posted = once(member.socket, 'message:new');
  await member.call('message:send', { text: '匿名投稿' });
  const [anonymous] = await posted;
  assert.equal((await forward(anonymous.id, group)).ok, false);
  assert.equal((await forward(anonymous.id, space, true)).ok, false);
  const history = await member.call('message:history', { roomId: anon, around: anonymous.id });
  assert.ok(history.ok);
  assert.ok(!JSON.stringify(history.page).includes(member.user.id));
});

test('他の人のDMと返信を転送・保存でき、コピーは転送者の名義になる', async (t) => {
  const { member, owner } = await chatFixture(t);
  const group = (await member.call('room:create', { name: '転送先' })).room.id;
  const space = (await member.call('room:create', { name: '保存先', mode: 'personal' })).room.id;
  const dm = (await owner.call('dm:open', { targetUserId: member.user.id })).roomId;
  assert.ok((await owner.call('room:join', { roomId: dm })).ok);
  assert.ok((await member.call('room:join', { roomId: dm })).ok);
  const post = async (text: string, parentMessageId?: string) => {
    const received = once(member.socket, 'message:new');
    assert.ok((await owner.call('message:send', { text, parentMessageId })).ok);
    const [message] = await received;
    return message;
  };
  const root = await post('受信したDM');
  const reply = await post('受信した返信', root.id);
  for (const source of [root, reply]) {
    for (const destinationId of [group, space]) {
      assert.ok(
        (
          await member.call('message:forward', {
            messageId: source.id,
            destinationId,
            save: destinationId === space,
          })
        ).ok
      );
    }
  }
  for (const roomId of [group, space]) {
    const result = await member.call('room:join', { roomId });
    const copies = (result.messages as ChatMessage[]).filter((m) => m.forwarded);
    assert.deepEqual(copies.map((m) => m.text).sort(), [root.text, reply.text].sort());
    for (const copy of copies) {
      assert.equal(copy.senderId, member.user.id);
      assert.equal(copy.senderName, member.user.displayName);
      assert.ok(!JSON.stringify(copy).includes(owner.user.id));
      assert.ok(!copy.parentMessageId);
    }
  }
});

test('ルーム切替・切断は履歴を増やさず、明示的な退出のみ記録する', async (t) => {
  const { member, owner, sql } = await chatFixture(t);
  const create = async (name: string) =>
    (await owner.call('room:create', { name, memberIds: [member.user.id] })).room.id;
  const first = await create('切替元');
  const second = await create('切替先');
  const log = () =>
    sql
      .prepare("SELECT text FROM messages WHERE room_id IN (?, ?) AND type='system'")
      .all(first, second)
      .map((row) => row.text);
  const initial = log();
  await owner.call('room:join', { roomId: first });
  for (const roomId of [first, second, first]) {
    assert.ok((await member.call('room:join', { roomId })).ok);
  }
  assert.deepEqual(log(), initial);
  const changed = once(member.socket, 'room:members');
  owner.socket.disconnect();
  await changed;
  assert.deepEqual(log(), initial);
  assert.ok((await member.call('room:leave', { roomId: first })).ok);
  assert.deepEqual(log(), [...initial, member.user.displayName + ' さんがルームから退出しました']);
  assert.equal((await member.call('room:join', { roomId: first })).ok, false);
});
