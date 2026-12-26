import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRoomChat, readRoomChatArchive } from '../src/index.mjs';

function loadRoomLocal() {
  if (process.env.ROOM_LOCAL_PATH && existsSync(process.env.ROOM_LOCAL_PATH)) {
    return import(pathToFileURL(process.env.ROOM_LOCAL_PATH).href);
  }
  return import(new URL('../../../test/support/room-local.mjs', import.meta.url).href);
}

const { createLocalRooms } = await loadRoomLocal();

function makeMemorySave({ maxValueBytes = 65536 } = {}) {
  const store = new Map();
  const versions = new Map();
  let v = 0;
  return {
    get: (k) => (store.has(k) ? JSON.parse(JSON.stringify(store.get(k))) : undefined),
    version: (k) => versions.get(k) ?? null,
    keys: () => [...store.keys()],
    limits: () => ({ maxKeys: 64, maxValueBytes, maxTotalBytes: 1024 * 1024 }),
    async set(k, val, opts) {
      const bytes = Buffer.byteLength(JSON.stringify(val), 'utf8');
      if (bytes > maxValueBytes) {
        const err = new Error('INVALID_ARGS: over maxValueBytes');
        err.code = 'INVALID_ARGS';
        throw err;
      }
      if (opts && 'ifVersion' in opts && opts.ifVersion !== (versions.get(k) ?? null)) {
        const err = new Error('OUTDATED');
        err.code = 'OUTDATED';
        throw err;
      }
      store.set(k, JSON.parse(JSON.stringify(val)));
      versions.set(k, String(++v));
    },
    async remove(k) {
      store.delete(k);
      versions.delete(k);
    },
  };
}

test('2, 6, and 12 players: concurrent chat sends stay ordered, deduplicated, and consistent across all clients', async () => {
  for (const n of [2, 6, 12]) {
    const rooms = createLocalRooms();
    const people = Array.from({ length: n }, (_, i) => rooms.person(`P${i + 1}`));
    const info = await people[0].sdk.room.create({ capacity: n, spectators: 2 });
    for (let i = 1; i < n; i++) await people[i].sdk.room.join({ code: info.code });
    await rooms.settle();

    const chats = people.map((p) => createRoomChat({ sdk: p.sdk }));
    try {
      await Promise.all(chats.map((c, i) => c.send(`hello from ${i + 1}`, { seatId: `seat_${i + 1}` })));
      await rooms.settle();

      const expected = chats[0].snapshot().messages.map((m) => ({ seq: m.seq, from: m.from, text: m.text, seatId: m.seatId }));
      assert.equal(expected.length, n);
      // Strictly ascending seq with no duplicates
      for (let i = 1; i < expected.length; i++) {
        assert.ok(expected[i].seq > expected[i - 1].seq);
      }
      for (const c of chats) {
        assert.deepEqual(
          c.snapshot().messages.map((m) => ({ seq: m.seq, from: m.from, text: m.text, seatId: m.seatId })),
          expected,
        );
      }
    } finally {
      for (const c of chats) c.destroy();
      for (const p of people) p.disconnect();
    }
  }
});

test('disconnect catch-up, late mount backfill, and firstUnreadSeq reconnect divider semantics', async () => {
  const rooms = createLocalRooms();
  const a = rooms.person('Alice');
  const b = rooms.person('Bob');
  const info = await a.sdk.room.create({ capacity: 4 });
  await b.sdk.room.join({ code: info.code });
  await rooms.settle();

  const chatA = createRoomChat({ sdk: a.sdk });
  const chatB = createRoomChat({ sdk: b.sdk });

  try {
    // Live online chat: firstUnreadSeq stays null!
    await chatA.send('msg 1');
    await rooms.settle();
    assert.equal(chatB.snapshot().messages.length, 1);
    assert.equal(chatB.snapshot().firstUnreadSeq, null, 'live online message does not set reconnect unread divider');
    chatB.markRead();

    // Bob disconnects; Alice sends 3 messages while Bob is offline
    b.disconnect();
    await rooms.settle();
    const m2 = await chatA.send('msg 2 (missed)');
    await chatA.send('msg 3 (missed)');
    await chatA.send('msg 4 (missed)');
    await rooms.settle();

    // Bob reconnects -> catches up all 3 messages without duplicates, firstUnreadSeq === m2.seq!
    b.connect();
    await rooms.settle();
    const snapB = chatB.snapshot();
    assert.deepEqual(snapB.messages.map((m) => m.text), ['msg 1', 'msg 2 (missed)', 'msg 3 (missed)', 'msg 4 (missed)']);
    assert.equal(snapB.firstUnreadSeq, m2.seq, 'firstUnreadSeq marks the first message missed during disconnect');
    assert.equal(snapB.unreadCount, 3);

    chatB.markRead();
    assert.equal(chatB.snapshot().firstUnreadSeq, null);
    assert.equal(chatB.snapshot().unreadCount, 0);

    // Late-mounted chat component catches up everything sent before it mounted!
    const c = rooms.person('Carol');
    await c.sdk.room.join({ code: info.code });
    await rooms.settle();
    const lateChat = createRoomChat({ sdk: c.sdk });
    await lateChat.catchUp();
    await rooms.settle();
    assert.deepEqual(lateChat.snapshot().messages.map((m) => m.text), ['msg 1', 'msg 2 (missed)', 'msg 3 (missed)', 'msg 4 (missed)']);
    lateChat.destroy();
    c.disconnect();
  } finally {
    chatA.destroy();
    chatB.destroy();
    a.disconnect();
    b.disconnect();
  }
});

test('personal sdk.save archive survives room:end, respects byte cap, and NEVER stores to:lead or others private messages (even on lead)', async () => {
  const rooms = createLocalRooms();
  const a = rooms.person('Alice'); // lead & host!
  const b = rooms.person('Bob');
  const c = rooms.person('Carol');
  const info = await a.sdk.room.create({ capacity: 4 });
  await b.sdk.room.join({ code: info.code });
  await c.sdk.room.join({ code: info.code });
  await rooms.settle();

  const aId = a.sdk.room.info().self;
  const bId = b.sdk.room.info().self;
  const cId = c.sdk.room.info().self;

  const saveA = makeMemorySave();
  const saveB = makeMemorySave();
  const saveC = makeMemorySave();
  const chatA = createRoomChat({ sdk: a.sdk, save: saveA });
  const chatB = createRoomChat({ sdk: b.sdk, save: saveB });
  const chatC = createRoomChat({ sdk: c.sdk, save: saveC });

  try {
    await chatA.send('public 1');
    // Bob sends a private action to 'lead' (Alice IS lead so Alice's socket receives it!)
    await b.sdk.room.send({ text: 'SECRET TO LEAD ONLY', to: 'lead', data: { action: 'night_kill' } });
    // Internal component frame to 'lead'
    await b.sdk.room.send({ to: 'lead', data: { $part: 'seats', t: 'sit' } });
    // Private whisper between Bob and Carol ONLY
    await chatB.send('whisper B to C', { to: [cId] });
    // Direct whisper from Carol to Alice ONLY
    await chatC.send('whisper C to A', { to: [aId] });
    await chatB.send('public 2');
    await rooms.settle();

    // End the room — server room disappears, personal sdk.save archives remain!
    await a.sdk.room.end();
    await rooms.settle();
    await Promise.all([chatA.saveNow(), chatB.saveNow(), chatC.saveNow()]);

    const archA = readRoomChatArchive(saveA, info.code);
    const archB = readRoomChatArchive(saveB, info.code);
    const archC = readRoomChatArchive(saveC, info.code);

    assert.ok(archA && archB && archC);
    assert.deepEqual(
      archA.messages.map((m) => m.text),
      ['public 1', 'whisper C to A', 'public 2'],
      'lead archive MUST NOT include to:lead secrets or B-to-C whispers',
    );
    assert.deepEqual(
      archB.messages.map((m) => m.text),
      ['public 1', 'whisper B to C', 'public 2'],
      'Bob archive includes only what Bob saw/sent',
    );
    assert.deepEqual(
      archC.messages.map((m) => m.text),
      ['public 1', 'whisper B to C', 'whisper C to A', 'public 2'],
      'Carol archive includes only what Carol saw/sent',
    );

    // Verify archive byte-cap trimming works without throwing INVALID_ARGS
    const tinySave = makeMemorySave({ maxValueBytes: 2500 });
    const rooms2 = createLocalRooms();
    const x = rooms2.person('X');
    const info2 = await x.sdk.room.create({ capacity: 2 });
    await rooms2.settle();
    const chatX = createRoomChat({ sdk: x.sdk, save: tinySave });
    for (let i = 0; i < 30; i++) {
      if (i > 0 && i % 5 === 0) rooms2.advance(11_000);
      await chatX.send(`long line ${i} `.repeat(8));
    }
    await rooms2.settle();
    assert.equal(await chatX.saveNow(), true);
    const trimmed = readRoomChatArchive(tinySave, info2.code);
    assert.ok(trimmed.messages.length > 0 && trimmed.messages.length < 30, 'oldest messages trimmed to fit save limit');
    assert.equal(trimmed.messages.at(-1).text, `long line 29 `.repeat(8));
    chatX.destroy();
    x.disconnect();
  } finally {
    chatA.destroy(); chatB.destroy(); chatC.destroy();
    a.disconnect(); b.disconnect(); c.disconnect();
  }
});

test('anti-spoofing, seatId, aiTakeover (reportableHuman=false), and per-viewer blocked/muted flag', async () => {
  const rooms = createLocalRooms();
  const lead = rooms.person('Lead');
  const p2 = rooms.person('Player2');
  const p3 = rooms.person('Player3');
  const info = await lead.sdk.room.create({ capacity: 4 });
  await p2.sdk.room.join({ code: info.code });
  await p3.sdk.room.join({ code: info.code });
  await rooms.settle();

  const chatLead = createRoomChat({ sdk: lead.sdk });
  const chatP2 = createRoomChat({ sdk: p2.sdk });
  const chatP3 = createRoomChat({ sdk: p3.sdk });
  // P3 mutes P2 via real sdk.room engine mute (private to P3)
  p3.mute([p2]);
  await rooms.settle();

  try {
    // Non-lead tries to spoof AI takeover metadata via raw room.send!
    await p2.sdk.room.send({
      text: 'I am totally an AI',
      to: 'everyone',
      data: { $part: 'chat', $chat: { kind: 'ai', aiTakeover: true, speaker: 'FakeAI', seatId: 'seat_2' } },
    });
    // Real lead sends genuine AI takeover line for offline seat_3
    await chatLead.sendAsLead('AI acting for seat 3', {
      kind: 'ai',
      speaker: 'Seat 3 (AI)',
      seatId: 'seat_3',
      aiTakeover: true,
    });
    await rooms.settle();

    const msgsOnLead = chatLead.snapshot().messages;
    assert.equal(msgsOnLead.length, 2);

    // Spoofed message downgraded to regular player message!
    assert.equal(msgsOnLead[0].kind, 'player');
    assert.equal(msgsOnLead[0].aiTakeover, false);
    assert.equal(msgsOnLead[0].reportableHuman, true);
    assert.equal(msgsOnLead[0].speaker, 'Player2');
    assert.equal(msgsOnLead[0].blocked, false);

    // Genuine lead AI-takeover line preserves aiTakeover + reportableHuman: false
    assert.equal(msgsOnLead[1].kind, 'ai');
    assert.equal(msgsOnLead[1].authorKind, 'ai-takeover');
    assert.equal(msgsOnLead[1].aiTakeover, true);
    assert.equal(msgsOnLead[1].reportableHuman, false);
    assert.equal(msgsOnLead[1].seatId, 'seat_3');
    assert.equal(msgsOnLead[1].speaker, 'Seat 3 (AI)');

    // Blocked/muted flag is per-viewer (P3 blocked P2, Lead did not)
    const msgsOnP3 = chatP3.snapshot().messages;
    assert.equal(msgsOnP3[0].blocked, true);
    assert.equal(msgsOnP3[1].blocked, false);

    // Also verify non-lead calling sendAsLead gets NOT_ALLOWED
    await assert.rejects(() => chatP2.sendAsLead('nope'), { code: 'NOT_ALLOWED' });
  } finally {
    chatLead.destroy(); chatP2.destroy(); chatP3.destroy();
    lead.disconnect(); p2.disconnect(); p3.disconnect();
  }
});

test('mounting createRoomChat before room.join() hydrates existing sdk.save archive without wiping it, and hideOffline masks authorKind', async () => {
  const rooms = createLocalRooms();
  const a = rooms.person('Alice');
  const b = rooms.person('Bob');
  const info = await a.sdk.room.create({ capacity: 4 });
  await b.sdk.room.join({ code: info.code });
  await rooms.settle();

  // Pre-seed Bob's personal save with an earlier archived line (seq 0 / old history)
  const saveB = makeMemorySave();
  await saveB.set(`room_chat_${info.code}`, {
    v: 1,
    roomCode: info.code,
    selfId: b.sdk.room.info().self,
    lastSeq: 1,
    readSeq: 1,
    savedAt: Date.now(),
    messages: [{ seq: 1, from: 'old', name: 'Alice', speaker: 'Alice', seatId: null, kind: 'player', authorKind: 'player', aiTakeover: false, reportableHuman: true, lead: true, to: 'everyone', text: 'archived line 1', data: null, at: 1, by: null, self: false }],
  });

  // Bob reloads page and mounts createRoomChat BEFORE calling room.join()!
  const bReloaded = b.reload();
  const chatB2 = createRoomChat({ sdk: bReloaded.sdk, save: saveB, hideOffline: true });
  await a.sdk.room.send({ text: 'new line 2', asLead: true, data: { $part: 'chat', $chat: { kind: 'ai', aiTakeover: true, speaker: 'Seat 2' } } });
  await rooms.settle();

  await bReloaded.sdk.room.join();
  await rooms.settle();
  await chatB2.saveNow();

  const msgs = chatB2.snapshot().messages;
  assert.equal(msgs[0].text, 'archived line 1', 'prior archived message preserved when mounted before join()');
  assert.equal(msgs.at(-1).text, 'new line 2');
  // Under hideOffline: true, BOTH aiTakeover AND authorKind are masked!
  assert.equal(msgs.at(-1).aiTakeover, null);
  assert.equal(msgs.at(-1).authorKind, 'ai');

  chatB2.destroy();
  a.disconnect();
  bReloaded.disconnect();
});

test('what the room\'s own AI wrote is an AI line for everyone, and nobody can pass a line off as one', async (t) => {
  const rooms = createLocalRooms({ ai: async () => ({ text: 'The door opens.' }) });
  const [a, b] = ['Ann', 'Bo'].map((n) => rooms.person(n));
  if (!a.sdk.room.ai) return t.skip('this local room has no AI yet');
  const { code } = await a.sdk.room.create({ capacity: 4 }); await b.sdk.room.join({ code }); await rooms.settle();
  const chat = createRoomChat({ sdk: b.sdk, persist: false });
  await a.sdk.room.ai.run('narrator', {}, { step: 'g1:1', to: 'everyone' });
  await a.sdk.room.send({ text: 'The door shuts.', data: { $part: 'chat', ai: { context: 'narrator', step: 'g1:2' }, $chat: { kind: 'ai' } } });
  await rooms.settle();
  const [told, said] = chat.snapshot().messages;
  assert.deepEqual([told.kind, told.authorKind, told.text, told.reportableHuman, told.self, told.from], ['ai', 'ai', 'The door opens.', false, false, null]);
  assert.deepEqual([told.ai.context, told.ai.step, told.ai.status], ['narrator', 'g1:1', 'complete']);
  assert.deepEqual([said.kind, said.ai, said.reportableHuman], ['player', null, true]);
  chat.destroy();
});
