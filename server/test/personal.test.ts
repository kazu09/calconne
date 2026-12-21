import { test } from 'node:test';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { chatFixture } from './fixture';

test('個人スペースの所有者制限、画像、検索、変更と削除', { timeout: 25000 }, async (t) => {
  const { owner: admin, member, outsider, sql, url } = await chatFixture(t);
  const received: string[] = [];
  for (const client of [admin, outsider])
    client.socket.onAny((name, ...args) => received.push(JSON.stringify([name, ...args])));
  const draft = { name: '秘密メモ', mode: 'personal' };
  assert.equal(
    (await member.call('room:create', { ...draft, memberIds: [admin.user.id] })).ok,
    false
  );
  const { room } = await member.call('room:create', draft);
  const roomId = room.id;
  assert.equal(room.mode, 'personal');
  const other = (await member.call('room:create', { ...draft, name: '日記' })).room;
  assert.notEqual(other.id, roomId);
  assert.ok((await member.call('room:rename', { roomId, name: '秘密メモ2' })).ok);
  assert.equal(
    (await member.call('room:invite', { roomId, targetUserId: admin.user.id })).ok,
    false
  );
  assert.ok((await member.call('room:join', { roomId })).ok);
  assert.equal((await member.call('message:send', { roomId: other.id, text: '誤送信' })).ok, false);
  const upload = await fetch(url + '/api/uploads/image', {
    method: 'POST',
    headers: { ...member.headers, 'Content-Type': 'image/png' },
    body: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64'
    ),
  });
  const { imageUrl } = await upload.json();
  const posting = once(member.socket, 'message:new');
  assert.ok((await member.call('message:send', { text: '秘密メモ @admin', imageUrl })).ok);
  const messageId = (await posting)[0].id;
  const edit = { messageId, text: '秘密メモ更新 @admin' };
  assert.ok((await member.call('message:edit', edit)).ok);
  assert.ok((await member.call('message:pin', { messageId, pinned: true })).ok);
  const search = { roomId, query: '秘密メモ' };
  assert.match(JSON.stringify(await member.call('message:search', search)), /秘密メモ更新/);
  const state = await member.call('session:init', { preferredRoomId: roomId });
  assert.equal(state.pinnedMessages[0].id, messageId);
  assert.equal(state.rooms.find((r: { id: string }) => r.id === roomId).unreadCount, 0);
  assert.equal((await fetch(url + '/api' + imageUrl, { headers: member.headers })).status, 200);
  assert.equal(sql.prepare('SELECT count(*) n FROM activities WHERE room_id=?').get(roomId)?.n, 0);
  for (const client of [admin, outsider]) {
    const init = await client.call('session:init', { preferredRoomId: roomId });
    assert.ok(!JSON.stringify(init).includes(roomId));
    for (const [event, data] of Object.entries({
      'room:join': { roomId },
      'room:rename': { roomId, name: '不可' },
      'room:delete': { roomId },
      'message:edit': edit,
      'message:delete': { messageId },
      'message:pin': { messageId, pinned: false },
      'thread:load': { parentMessageId: messageId },
      'message:search': search,
      'message:react': { messageId, emoji: '👍' },
    })) {
      assert.equal((await client.call(event, data)).ok, false, event);
    }
    assert.equal((await fetch(url + '/api' + imageUrl, { headers: client.headers })).status, 403);
  }
  assert.ok((await member.call('message:delete', { messageId })).ok);
  assert.ok((await member.call('room:delete', { roomId })).ok);
  assert.equal((await member.call('room:join', { roomId })).ok, false);
  assert.ok((await member.call('room:join', { roomId: other.id })).ok);
  assert.ok(
    received.every((payload) => !payload.includes(roomId) && !payload.includes('秘密メモ'))
  );
  const regular = (await member.call('room:create', { name: '通常', memberIds: [admin.user.id] }))
    .room;
  assert.equal(regular.mode, 'standard');
  assert.ok((await admin.call('room:join', { roomId: regular.id })).ok);
});
