import test from 'node:test';
import assert from 'node:assert/strict';
import * as roomLocal from './support/room-local.mjs';

test('public local room simulator exposes only createLocalRooms with null site limits', () => {
  assert.deepEqual(Object.keys(roomLocal).sort(), ['createLocalRooms']);
  const rooms = roomLocal.createLocalRooms();
  const person = rooms.person('Alice');
  const limits = person.sdk.room.limits();
  assert.ok(Object.keys(limits).length > 0);
  for (const [key, value] of Object.entries(limits)) {
    assert.equal(value, null, `limits().${key} should stay null in the public simulator`);
  }
  assert.equal(person.sdk.capabilities().roomAi, false);
  assert.equal(person.sdk.capabilities().roomAsk, false);
  assert.equal(person.sdk.room.ai.status(), 'off');
  assert.deepEqual(person.sdk.room.ai.running(), []);
  person.disconnect();
});

test('public local room simulator validates args, pending invite/rejoin, link, data lifecycle, and OUTDATED', async () => {
  const rooms = roomLocal.createLocalRooms();
  const a = rooms.person('Alice');

  // Outside room: data reads throw NOT_IN_ROOM; link and pending are null
  assert.equal(a.sdk.room.pending(), null);
  assert.equal(a.sdk.room.link(), null);
  assert.throws(() => a.sdk.room.data.get('k'), { code: 'NOT_IN_ROOM' });
  assert.throws(() => a.sdk.room.data.keys(), { code: 'NOT_IN_ROOM' });
  await assert.rejects(() => a.sdk.room.create({ capacity: -3 }), { code: 'INVALID_ARGS' });

  const info = await a.sdk.room.create({ capacity: 3, dataWriters: 'everyone' });
  assert.equal(typeof a.sdk.room.link(), 'string');
  assert.ok(a.sdk.room.link().includes(info.code));
  // Already in room -> CONFLICT
  await assert.rejects(() => a.sdk.room.create({ capacity: 2 }), { code: 'CONFLICT' });

  // Bad send/data arguments rejected
  await assert.rejects(() => a.sdk.room.send({}), { code: 'INVALID_ARGS' });
  await assert.rejects(() => a.sdk.room.send({ text: '   ' }), { code: 'INVALID_ARGS' });
  await assert.rejects(() => a.sdk.room.send({ data: 1, to: ['nobody'] }), { code: 'INVALID_ARGS' });
  await assert.rejects(() => a.sdk.room.data.set('bad key', 1), { code: 'INVALID_ARGS' });
  await assert.rejects(() => a.sdk.room.data.set('a:b', 1), { code: 'INVALID_ARGS' });

  // Pending invite + opaque non-reusable version + OUTDATED + keys/remove
  const b = rooms.person('Bob', { invite: info.code });
  assert.equal(b.sdk.room.pending(), 'invite');
  await b.sdk.room.join();
  await rooms.settle();

  const { version: v1 } = await a.sdk.room.data.set('score', 10, { ifVersion: null });
  assert.equal(typeof v1, 'string');
  assert.ok(v1.length > 8);
  assert.deepEqual(b.sdk.room.data.keys(), ['score']);
  await b.sdk.room.data.set('score', 20, { ifVersion: v1 });
  await assert.rejects(() => a.sdk.room.data.set('score', 30, { ifVersion: v1 }), { code: 'OUTDATED' });
  const v2 = b.sdk.room.data.version('score');
  await a.sdk.room.data.remove('score');
  assert.deepEqual(a.sdk.room.data.keys(), []);
  const { version: v3 } = await a.sdk.room.data.set('score', 30);
  assert.notEqual(v3, v2);
  const batch = await a.sdk.room.data.write([
    { key: 'score', value: 31, ifVersion: v3 },
    { key: 'temp', value: 'x' },
  ]);
  assert.equal(typeof batch.versions.score, 'string');
  assert.equal(typeof batch.versions.temp, 'string');
  assert.equal(a.sdk.room.data.version('score'), batch.versions.score);
  const delBatch = await a.sdk.room.data.write([
    { key: 'score', value: 30, ifVersion: batch.versions.score },
    { key: 'temp', delete: true },
  ]);
  assert.equal(delBatch.versions.temp, null);

  // Reload returns pending() === 'rejoin'
  const b2 = b.reload();
  assert.equal(b2.sdk.room.pending(), 'rejoin');
  await b2.sdk.room.join();
  await rooms.settle();

  // After room:end, last snapshot remains readable until next room
  await a.sdk.room.end();
  await rooms.settle();
  assert.equal(b2.sdk.room.info(), null);
  assert.equal(b2.sdk.room.data.get('score'), 30);
  await b2.sdk.room.create({ capacity: 2 });
  assert.equal(b2.sdk.room.data.get('score'), undefined);

  a.disconnect();
  b2.disconnect();
});

test('public local room simulator enforces lead disconnect self=false and spectator send limits', async () => {
  const rooms = roomLocal.createLocalRooms();
  const a = rooms.person('Alice');
  const b = rooms.person('Bob');
  const s = rooms.person('Spec');
  const leadEvents = [];
  a.sdk.on('room:lead', (ev) => leadEvents.push(ev));

  try {
    const { code } = await a.sdk.room.create({ capacity: 2, spectators: 1 });
    await b.sdk.room.join({ code });
    await s.sdk.room.join({ code, spectator: true });
    await rooms.settle();

    // Spectator can only send to 'lead'
    await assert.rejects(() => s.sdk.room.send({ text: 'hello all' }), { code: 'NOT_ALLOWED' });
    await assert.rejects(() => s.sdk.room.data.set('k', 1), { code: 'NOT_ALLOWED' });
    await s.sdk.room.send({ data: 'want in', to: 'lead' });
    await rooms.settle();

    // Disconnecting lead immediately sets self=false and notifies; reconnecting restores self=true
    leadEvents.length = 0;
    a.disconnect();
    await rooms.settle();
    assert.equal(a.sdk.room.lead.get().self, false);
    a.connect();
    await rooms.settle();
    assert.equal(a.sdk.room.lead.get().self, true);
    assert.deepEqual(leadEvents.map((e) => e.self), [false, true]);
  } finally {
    a.disconnect();
    b.disconnect();
    s.disconnect();
  }
});

test('public local room simulator supports fixed AI reply, no-payer/short/off states, AI failure, pause, and room end', async () => {
  const rooms = roomLocal.createLocalRooms({ ai: async ({ context, step }) => ({ text: `${context}:${step}` }) });
  const a = rooms.person('Alice');
  const b = rooms.person('Bob');
  const aiEvents = [];
  const endEvents = [];
  b.sdk.on('room:ai', (ev) => aiEvents.push(ev));
  b.sdk.on('room:end', (ev) => endEvents.push(ev));

  try {
    const { code } = await a.sdk.room.create({ capacity: 4 });
    await b.sdk.room.join({ code });
    await rooms.settle();

    assert.equal(a.sdk.capabilities().roomAi, true);
    assert.equal(a.sdk.room.ai.status(), 'ready');

    // Fixed/mock AI reply
    const ok = await a.sdk.room.ai.run('narrator', { turn: 1 }, { step: 's1', to: 'everyone' });
    assert.equal(ok.status, 'complete');
    assert.equal(ok.text, 'narrator:s1');
    assert.equal(ok.reused, false);
    assert.equal(ok.sameInput, true);
    assert.equal(ok.needsRetry, true);

    // No-payer / payer-short / card_unavailable / off states
    for (const status of ['needs_payer', 'payer_short', 'card_unavailable', 'off']) {
      rooms.ai.setStatus(code, status);
      assert.equal(b.sdk.room.ai.status(), status);
      await assert.rejects(
        () => a.sdk.room.ai.run('narrator', {}, { step: `s-${status}`, to: 'everyone' }),
        (e) => e.code === 'AI_UNAVAILABLE' && e.data?.status === status
      );
    }

    // Back to ready, simulate AI failure: resolves status 'failed', posts no message, emits room:ai ended
    rooms.ai.setStatus(code, 'ready');
    const beforeLog = (await b.sdk.room.messages()).items.length;
    rooms.ai.setNext(code, { status: 'failed', reason: 'upstream_error' });
    const failed = await a.sdk.room.ai.run('narrator', {}, { step: 's-fail', to: 'everyone' });
    assert.equal(failed.status, 'failed');
    assert.equal(failed.needsRetry, false);
    assert.equal((await b.sdk.room.messages()).items.length, beforeLog);
    assert.equal(aiEvents.at(-1)?.ended?.status, 'failed');

    // Simulated pause rejects PAUSED until resumed
    rooms.ai.setPaused(code, true);
    await assert.rejects(
      () => a.sdk.room.ai.run('narrator', {}, { step: 's-paused', to: 'everyone' }),
      (e) => e.code === 'PAUSED'
    );
    rooms.ai.setPaused(code, false);

    // Room end notifies members
    await a.sdk.room.end();
    await rooms.settle();
    assert.equal(endEvents.length, 1);
    assert.equal(endEvents[0].reason, 'ended');
  } finally {
    a.disconnect();
    b.disconnect();
  }
});

test('public local room simulator supports host room.remove(memberId), room:end(removed), and rejoin block', async () => {
  const rooms = roomLocal.createLocalRooms();
  const host = rooms.person('Host');
  const guest = rooms.person('Guest');
  const other = rooms.person('Other');
  const ended = [];
  guest.sdk.on('room:end', (ev) => ended.push(ev));

  try {
    const { code } = await host.sdk.room.create({ capacity: 4 });
    await guest.sdk.room.join({ code });
    await other.sdk.room.join({ code });
    await rooms.settle();

    const guestId = guest.sdk.room.info().self;
    // Non-host cannot remove
    await assert.rejects(() => other.sdk.room.remove(guestId), { code: 'NOT_ALLOWED' });

    // Host removes guest
    await host.sdk.room.remove(guestId);
    await rooms.settle();
    assert.deepEqual(ended, [{ reason: 'removed' }]);
    assert.equal(guest.sdk.room.info(), null);
    assert.equal(host.sdk.room.members().some((m) => m.id === guestId), false);

    // Removed member cannot rejoin this room or the next room opened by host
    await assert.rejects(() => guest.sdk.room.join({ code }), { code: 'ROOM_UNAVAILABLE' });
    const nextRoom = await host.sdk.room.next();
    await assert.rejects(() => guest.sdk.room.join({ code: nextRoom.code }), { code: 'ROOM_UNAVAILABLE' });
  } finally {
    host.disconnect();
    guest.disconnect();
    other.disconnect();
  }
});

test('public local room simulator deduplicates ai.run by step/retry, tracks sameInput, and handles blank vs partial replies', async () => {
  let calls = 0;
  const replies = [
    { text: 'first reply' },
    { text: 'retried reply' },
    { text: '' },
    { text: 'recovered reply' },
    { text: '', partial: true },
    { text: '', toolCall: { name: 'vote', args: { seat: 1 } } },
  ];
  const rooms = roomLocal.createLocalRooms({
    ai: async () => {
      calls += 1;
      return replies.shift() ?? { text: 'fallback' };
    },
  });
  const a = rooms.person('Alice');
  const b = rooms.person('Bob');

  try {
    const { code } = await a.sdk.room.create({ capacity: 4 });
    await b.sdk.room.join({ code });
    await rooms.settle();

    // 1. Same step + same vars -> reused: true, sameInput: true, only 1 call & 1 message
    const r1 = await a.sdk.room.ai.run('dm', { round: 1, x: 2 }, { step: 'turn-1', to: 'everyone' });
    assert.deepEqual([r1.status, r1.text, r1.reused, r1.sameInput, r1.needsRetry, calls], ['complete', 'first reply', false, true, true, 1]);
    const r1Again = await a.sdk.room.ai.run('dm', { x: 2, round: 1 }, { step: 'turn-1', to: 'everyone' });
    assert.deepEqual([r1Again.status, r1Again.text, r1Again.reused, r1Again.sameInput, r1Again.needsRetry, calls], ['complete', 'first reply', true, true, true, 1]);
    // Same step + different vars -> reused: true, sameInput: false
    const r1Diff = await a.sdk.room.ai.run('dm', { round: 1, x: 99 }, { step: 'turn-1', to: 'everyone' });
    assert.deepEqual([r1Diff.status, r1Diff.text, r1Diff.reused, r1Diff.sameInput, r1Diff.needsRetry, calls], ['complete', 'first reply', true, false, true, 1]);
    assert.equal((await b.sdk.room.messages()).items.length, 1);

    // 2. Different retry on same step -> runs a new call & posts a new message
    const r1Retry = await a.sdk.room.ai.run('dm', { round: 1, x: 2 }, { step: 'turn-1', retry: 'again-1', to: 'everyone' });
    assert.deepEqual([r1Retry.status, r1Retry.text, r1Retry.reused, r1Retry.sameInput, r1Retry.needsRetry, calls], ['complete', 'retried reply', false, true, true, 2]);
    assert.equal((await b.sdk.room.messages()).items.length, 2);

    // 3. Uncharged blank reply (no text, no toolCall, not partial) -> failed, needsRetry: false, no message, same step re-runs
    const rBlank = await a.sdk.room.ai.run('dm', { round: 2 }, { step: 'turn-2', to: 'everyone' });
    assert.deepEqual([rBlank.status, rBlank.text, rBlank.needsRetry, calls], ['failed', '', false, 3]);
    assert.equal((await b.sdk.room.messages()).items.length, 2);
    const rRecover = await a.sdk.room.ai.run('dm', { round: 2 }, { step: 'turn-2', to: 'everyone' });
    assert.deepEqual([rRecover.status, rRecover.text, rRecover.reused, rRecover.needsRetry, calls], ['complete', 'recovered reply', false, true, 4]);
    assert.equal((await b.sdk.room.messages()).items.length, 3);

    // 4. Charged blank reply ({ text: '', partial: true }) -> interrupted, stored as message, reused on repeat
    const rChargedBlank = await a.sdk.room.ai.run('dm', { round: 3 }, { step: 'turn-3', to: 'everyone' });
    assert.deepEqual([rChargedBlank.status, rChargedBlank.text, rChargedBlank.needsRetry, calls], ['interrupted', '', true, 5]);
    assert.equal((await b.sdk.room.messages()).items.length, 4);
    const rChargedBlankAgain = await a.sdk.room.ai.run('dm', { round: 3 }, { step: 'turn-3', to: 'everyone' });
    assert.deepEqual([rChargedBlankAgain.status, rChargedBlankAgain.reused, rChargedBlankAgain.needsRetry, calls], ['interrupted', true, true, 5]);

    // 5. Tool-only reply (empty text + toolCall) -> complete, needsRetry: true, reused on repeat
    const rTool = await a.sdk.room.ai.run('dm', { round: 4 }, { step: 'turn-4', tool: 'vote', to: 'everyone' });
    assert.deepEqual([rTool.status, rTool.text, rTool.toolCall, rTool.needsRetry, calls], ['complete', '', { name: 'vote', args: { seat: 1 }, valid: true }, true, 6]);
    const rToolAgain = await a.sdk.room.ai.run('dm', { round: 4 }, { step: 'turn-4', tool: 'vote', to: 'everyone' });
    assert.deepEqual([rToolAgain.reused, rToolAgain.sameInput, calls], [true, true, 6]);

    // 6. Per-step retry cap (max 2 retries on the same step) rejects LIMIT_REACHED on 3rd distinct retry
    await a.sdk.room.ai.run('dm', { round: 1 }, { step: 'turn-1', retry: 'again-2', to: 'everyone' });
    await assert.rejects(
      () => a.sdk.room.ai.run('dm', { round: 1 }, { step: 'turn-1', retry: 'again-3', to: 'everyone' }),
      { code: 'LIMIT_REACHED' }
    );
  } finally {
    a.disconnect();
    b.disconnect();
  }
});

test('public local room simulator supports person.tap() and personal room.ai.ask() contract', async () => {
  // Disabled when options.ask is omitted
  const offRooms = roomLocal.createLocalRooms({ roomAi: true });
  const offA = offRooms.person('Alice');
  await offA.sdk.room.create({ capacity: 2 });
  assert.equal(offA.sdk.capabilities().roomAi, true);
  assert.equal(offA.sdk.capabilities().roomAsk, false);
  await assert.rejects(() => offA.tap(() => offA.sdk.room.ai.ask('advisor', {}, { step: 's1' })), { code: 'NOT_SUPPORTED' });
  offA.disconnect();

  // Enabled when options.ask is provided
  let askCalls = 0;
  let holdRelease = null;
  let holdAborted = false;
  const rooms = roomLocal.createLocalRooms({
    ai: async () => ({ text: 'shared' }),
    ask: async ({ step, vars, signal }) => {
      askCalls += 1;
      if (step === 'hold') {
        await new Promise((r) => {
          holdRelease = r;
          signal.addEventListener('abort', () => { holdAborted = true; r(); }, { once: true });
        });
        return signal.aborted ? { status: 'stopped', text: '' } : { text: `held:${vars.q}` };
      }
      if (step === 'blank') return { text: '' };
      if (step === 'partial') return { text: '', partial: true };
      return { text: `advice:${vars.q}` };
    },
  });
  const a = rooms.person('Alice');
  const b = rooms.person('Bob');
  const peerAiEvents = [];
  const peerMessages = [];
  a.sdk.on('room:ai', (ev) => peerAiEvents.push(ev));
  a.sdk.on('room:message', (ev) => peerMessages.push(ev));

  try {
    const { code } = await a.tap(() => a.sdk.room.create({ capacity: 4 }));
    await b.tap(() => b.sdk.room.join({ code }));
    await rooms.settle();

    assert.equal(b.sdk.capabilities().roomAsk, true);

    // Rejects `to` option and requires tap() for brand-new step
    await assert.rejects(() => b.tap(() => b.sdk.room.ai.ask('advisor', {}, { step: 's1', to: 'everyone' })), { code: 'INVALID_ARGS' });
    await assert.rejects(() => b.sdk.room.ai.ask('advisor', { q: 'hi' }, { step: 's1' }), { code: 'UNAUTHORIZED' });

    // Non-lead can ask inside tap() even while shared room AI is needs_payer; zero peer messages or running() entries
    rooms.ai.setStatus(code, 'needs_payer');
    peerAiEvents.length = 0;
    const r1 = await b.tap(() => b.sdk.room.ai.ask('advisor', { q: 'one' }, { step: 's1' }));
    assert.deepEqual([r1.status, r1.text, r1.reused, r1.sameInput, r1.needsRetry], ['complete', 'advice:one', false, true, true]);
    assert.equal(peerAiEvents.length, 0);
    assert.equal(peerMessages.length, 0);
    assert.deepEqual(a.sdk.room.ai.running(), []);

    // Same step recovers WITHOUT tap() (e.g. after reload) and reuses cached result
    const b2 = b.reload();
    await b2.sdk.room.join();
    await rooms.settle();
    const r1Again = await b2.sdk.room.ai.ask('advisor', { q: 'one' }, { step: 's1' });
    assert.deepEqual([r1Again.text, r1Again.reused, r1Again.sameInput, askCalls], ['advice:one', true, true, 1]);

    // Blank uncharged -> failed (needsRetry: false); partial blank -> interrupted (needsRetry: true, cached)
    const rBlank = await b2.tap(() => b2.sdk.room.ai.ask('advisor', {}, { step: 'blank' }));
    assert.deepEqual([rBlank.status, rBlank.needsRetry], ['failed', false]);
    const rPartial = await b2.tap(() => b2.sdk.room.ai.ask('advisor', {}, { step: 'partial' }));
    assert.deepEqual([rPartial.status, rPartial.needsRetry], ['interrupted', true]);
    const rPartialAgain = await b2.sdk.room.ai.ask('advisor', {}, { step: 'partial' });
    assert.equal(rPartialAgain.reused, true);

    // Concurrent second step by same account rejects BUSY; aborting signal stops the in-flight ask
    const ac = new AbortController();
    const holdP = b2.tap(() => b2.sdk.room.ai.ask('advisor', { q: 'wait' }, { step: 'hold', signal: ac.signal }));
    for (let i = 0; i < 20 && !holdRelease; i += 1) await new Promise((r) => setTimeout(r, 2));
    await assert.rejects(() => b2.tap(() => b2.sdk.room.ai.ask('advisor', { q: 'two' }, { step: 'other' })), { code: 'BUSY' });
    ac.abort();
    const holdRes = await holdP;
    assert.equal(holdAborted, true);
    assert.equal(holdRes.status, 'stopped');
    assert.equal(holdRes.needsRetry, true);
    b2.disconnect();
  } finally {
    a.disconnect();
    b.disconnect();
  }
});
