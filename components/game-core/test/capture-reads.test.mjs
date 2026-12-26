// 12-20 (P0): a twelve-seat game read every seat's whole record at every capture, so each step
// read more as the game went on (production: hundreds of KB per request, many requests a second).
// What a step reads must not grow with the record, and what it returns must equal a full read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/index.mjs';
import { readContexts } from '../src/saves.mjs';
import { definition, fixture } from '../conformance/fixture.mjs';
import { withEntries } from './support/entries-host.mjs';

const SEATS = 12;

// Save writes are paced at 20 a minute; the clock runs ahead so a long game does not wait.
function fastClock(t) {
  const real = Date.now;
  let clock = real();
  Date.now = () => (clock += 3100);
  t.after(() => { Date.now = real; });
}

async function open({ seeded = 0, seats = SEATS } = {}) {
  const f = fixture();
  const host = withEntries(f.sdk);
  for (let s = 0; s < seats; s++) host.seed('turn', `seat${s}`, seeded);
  const game = createGame(definition(), host.sdk, { seed: 'reads', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  return { game, host, f };
}

async function step(game, instance) {
  const result = await game.turn.run(await game.turn.plan([{ step: 'resolve', instance }]));
  assert.equal(result.rows[0].status, 'applied', JSON.stringify(result.rows[0]));
  return result;
}

async function round(game, host, seats = SEATS) {
  const before = { ...host.stats };
  for (let s = 0; s < seats; s++) await step(game, `seat${s}`);
  return { lists: (host.stats.lists - before.lists) / seats, bytes: (host.stats.bytes - before.bytes) / seats };
}

// What a full read of every seat would return, for comparing with what a capture returned.
async function fullRead(host) {
  const out = [];
  for (const scope of host.scopes.values()) out.push({ context: scope.context, instance: scope.instance, source: scope.source, entries: structuredClone(scope.entries) });
  return out;
}
const bySeat = (contexts) => Object.fromEntries(contexts.map((c) => [`${c.context}/${c.instance}`, c.entries]));

test('a step reads the same small amount however long each seat\'s record is', async (t) => {
  fastClock(t);
  const { game, host } = await open({ seeded: 300 });
  await round(game, host); // the first round reads every seat once in full
  const later = await round(game, host);
  const after = await round(game, host);
  // One seat's last settled entry is about 3 KB here; a full read of a 300-entry seat is ~0.5 MB.
  assert.ok(later.bytes < 64 * 1024, `bytes per step ${later.bytes}`);
  assert.ok(after.bytes <= later.bytes * 1.2, `reads grew: ${later.bytes} → ${after.bytes}`);
  // An opaque frame without browser storage checks the sending seat's
  // tail once after the journal lands. No other seat is read a third time.
  assert.ok(later.lists <= 2 * (SEATS + 1) + 1, `lists per step ${later.lists}`);
});

test('an entry read while its call was running is read again once it settles', async (t) => {
  fastClock(t);
  const { game, host } = await open({ seats: 1 });
  await step(game, 'seat0');
  const kept = new Map();
  await readContexts(host.sdk, [], kept);
  const seat = [...host.scopes.values()][0];
  // A call from elsewhere is still running when the next capture reads the seat.
  const seq = seat.entries.at(-1).seq + 1;
  seat.entries.push({ role: 'user', seq, callId: 'late', vars: {}, content: 'x', settled: false });
  seat.entries.push({ role: 'assistant', seq: seq + 1, callId: 'late', status: 'running', settled: false, charged: 0, content: '' });
  const first = await readContexts(host.sdk, [], kept);
  assert.equal(bySeat(first)['turn/seat0'].at(-1).settled, false);
  seat.entries[seat.entries.length - 2].settled = true;
  Object.assign(seat.entries.at(-1), { status: 'complete', settled: true, charged: 3, content: 'done' });
  const second = await readContexts(host.sdk, [], kept);
  assert.deepEqual(bySeat(second), bySeat(await fullRead(host)));
  assert.equal(bySeat(second)['turn/seat0'].at(-1).charged, 3);
  // The settled part was not read again.
  assert.ok(host.stats.from.at(-1) > 0);
});

test('entries taken away after they were read are not kept', async (t) => {
  fastClock(t);
  const { game, host } = await open({ seeded: 20, seats: 2 });
  await step(game, 'seat0');
  const kept = new Map();
  await readContexts(host.sdk, [], kept);
  const [a, b] = [...host.scopes.values()];
  // Seat a is moved back (its last entries leave the record) and goes on with new ones;
  // seat b is emptied and gone.
  a.entries.splice(-4);
  a.entries.push({ role: 'user', seq: a.entries.at(-1).seq + 10, callId: 'after-move', vars: {}, content: 'y', settled: true });
  host.scopes.delete([...host.scopes.keys()][1]);
  const now = await readContexts(host.sdk, [], kept);
  assert.deepEqual(bySeat(now), bySeat(await fullRead(host)));
  assert.equal(bySeat(now)[`turn/${b.instance}`], undefined);
  assert.equal(kept.has(JSON.stringify(['turn', b.instance, 'card'])), false);
  // Seat b, listed again as a seat this game knows, is read as a seat never seen.
  host.seed('turn', b.instance, 4);
  const again = await readContexts(host.sdk, [], kept);
  assert.deepEqual(bySeat(again), bySeat(await fullRead(host)));
});

test('loading an earlier save reads every seat afresh', async (t) => {
  fastClock(t);
  const { game, host } = await open({ seeded: 10, seats: 2 });
  await step(game, 'seat0');
  assert.equal((await game.save.checkpoint('early')).ok, true);
  await step(game, 'seat1');
  await step(game, 'seat0');
  const mark = host.stats.from.length;
  assert.notEqual((await game.save.restore())?.ok, false);
  await step(game, 'seat0');
  // The first reads after the load start at the beginning of each seat's record.
  const after = host.stats.from.slice(mark);
  assert.equal(after.filter((from) => from === 0).length >= 2, true, JSON.stringify(after));
});

test('a refused read waits the time the platform names, then goes on', async (t) => {
  const { game, host } = await open({ seats: 2 });
  await step(game, 'seat0');
  const list = host.sdk.context.list;
  let refused = 0;
  const waits = [];
  let last = 0;
  host.sdk.context.list = async (...args) => {
    const now = Date.now();
    if (refused < 2) {
      refused += 1;
      last = now;
      throw Object.assign(new Error('rate limited'), { code: 'RATE_LIMITED', data: { retryAfter: 0.2 } });
    }
    waits.push(now - last);
    return list.apply(host.sdk.context, args);
  };
  const now = await readContexts(host.sdk, [], new Map());
  assert.deepEqual(bySeat(now), bySeat(await fullRead(host)));
  assert.ok(waits[0] >= 190, `retried after ${waits[0]} ms`);
});

test('reads refused for long give the turn back to retry instead of locking it', async (t) => {
  const { game, host } = await open({ seats: 1 });
  await step(game, 'seat0');
  const real = Date.now;
  let clock = real();
  Date.now = () => (clock += 20_000);
  t.after(() => { Date.now = real; });
  host.sdk.context.list = async () => {
    throw Object.assign(new Error('rate limited'), { code: 'RATE_LIMITED', data: { retryAfter: 0.01 } });
  };
  const planned = await game.turn.plan([{ step: 'resolve', instance: 'seat0' }]).catch((e) => e);
  const result = planned instanceof Error ? planned : await game.turn.run(planned);
  // Before, the turn locked as unverified progress and the game could not go on.
  assert.equal(game.locked, null);
  assert.equal(result.rows.at(-1).status, 'stopped');
  // The bar shows the wait for the platform's limit, not an unknown error.
  assert.equal(result.rows.at(-1).error, 'RATE_LIMITED');
  // The kept failure (what the bar shows after a reload) names the same error as the row.
  assert.equal(game.turn.retryable()?.error, 'RATE_LIMITED');
});

test('a stream move on this page reads every seat afresh, even within one game', async (t) => {
  fastClock(t);
  const { withChannel } = await import('./support/channel-sdk.mjs');
  const f = fixture();
  const channelSdk = withChannel(f.sdk, { contexts: [{ id: 'turn', history: { from: 'channel', select: { audience: ['public'] }, render: '{{text}}' } }] });
  const host = withEntries(channelSdk);
  host.seed('turn', 'seat0', 6);
  const def = definition({
    initial: (seed) => ({ seed, value: 0, log: [] }),
    channel: { outbox: () => ({ events: [], seqs: [], ids: [], through: 0, tail: '0', stale: false }) },
  });
  const game = createGame(def, host.sdk, { seed: 'reads', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  await step(game, 'seat0');
  await step(game, 'seat0');
  // The move a load owes fails at first (it is best effort) and is made before the next call,
  // in the same game: the reads before it must not be built on.
  await game.slots.saveAs('hg-s3');
  await step(game, 'seat0');
  const restore = host.sdk.channel.restore.bind(host.sdk.channel);
  let failOnce = true;
  host.sdk.channel.restore = async (...args) => {
    if (failOnce) { failOnce = false; throw Object.assign(new Error('offline'), { code: 'NETWORK' }); }
    host.stats.from.push('moved');
    return restore(...args);
  };
  await game.slots.load('hg-s3');
  await step(game, 'seat0');
  const from = host.stats.from;
  const moved = from.lastIndexOf('moved');
  assert.ok(moved > 0, `the stream was moved: ${JSON.stringify(from.slice(-12))}`);
  assert.equal(from.slice(moved + 1).find((x) => x !== 'moved'), 0, JSON.stringify(from.slice(moved)));
});

test('Cancel during a refused read stops at once instead of waiting it out', async () => {
  const { game, host } = await open({ seats: 1 });
  await step(game, 'seat0');
  const list = host.sdk.context.list;
  let n = 0;
  host.sdk.context.list = async (...args) => {
    if (n++ === 0) throw Object.assign(new Error('rate limited'), { code: 'RATE_LIMITED', data: { retryAfter: 3 } });
    return list.apply(host.sdk.context, args);
  };
  const plan = await game.turn.plan([{ step: 'resolve', instance: 'seat0' }]);
  const started = Date.now();
  const running = game.turn.run(plan);
  setTimeout(() => game.turn.cancel(), 50);
  const result = await running;
  assert.ok(Date.now() - started < 1000, `returned after ${Date.now() - started} ms`);
  assert.equal(result.rows[0].status, 'stopped');
  assert.equal(game.locked, null);
});

// The kept entry proves only itself: entries before it can come back (the server undoing a
// reply rewrite puts archived entries back with their old numbers) or go, and the listing does
// not say so. A seat is read in full again once what it keeps is a minute old.
function steppedClock(t) {
  const real = performance.now;
  let offset = 0;
  performance.now = () => real.call(performance) + offset;
  t.after(() => { performance.now = real; });
  return (ms) => { offset += ms; };
}

test('entries put back before the kept entry are read within a minute', async (t) => {
  const later = steppedClock(t);
  const host = withEntries(fixture().sdk, { text: 'x' });
  host.seed('turn', 'seat0', 4);
  const seat = [...host.scopes.values()][0];
  seat.entries.push({ role: 'user', seq: 7, callId: 'C', vars: {}, content: 'c', settled: true });
  seat.entries.push({ role: 'assistant', seq: 8, callId: 'C', status: 'complete', settled: true, charged: 1, content: 'c' });
  const kept = new Map();
  await readContexts(host.sdk, [], kept);
  seat.entries.splice(4, 0,
    { role: 'user', seq: 5, callId: 'EA', vars: { hg: { operation: 'hg:x:1' } }, content: 'a', settled: true },
    { role: 'assistant', seq: 6, callId: 'EA', status: 'complete', settled: true, charged: 2, content: 'a' });
  later(61_000);
  assert.deepEqual(bySeat(await readContexts(host.sdk, [], kept)), bySeat(await fullRead(host)));
});

test('entries removed before the kept entry are dropped within a minute', async (t) => {
  const later = steppedClock(t);
  const host = withEntries(fixture().sdk, { text: 'x' });
  host.seed('turn', 'seat0', 8);
  const seat = [...host.scopes.values()][0];
  const kept = new Map();
  await readContexts(host.sdk, [], kept);
  seat.entries.splice(4, 2);
  later(30_000);
  await readContexts(host.sdk, [], kept);
  later(31_000);
  assert.deepEqual(bySeat(await readContexts(host.sdk, [], kept)), bySeat(await fullRead(host)));
  // Read in full once, it is read from its end again.
  const mark = host.stats.from.length;
  await readContexts(host.sdk, [], kept);
  assert.ok(host.stats.from.slice(mark).every((from) => from > 0));
});

test('a seat that answers CONTEXT_UNAVAILABLE after it was read is read from the start', async () => {
  const host = withEntries(fixture().sdk, { text: 'x' });
  host.seed('turn', 'seat0', 6);
  const kept = new Map();
  await readContexts(host.sdk, [], kept);
  const list = host.sdk.context.list;
  let refused = false;
  host.sdk.context.list = async (id, opts) => {
    if (!refused && opts.afterSeq > 0) { refused = true; throw Object.assign(new Error('gone'), { code: 'CONTEXT_UNAVAILABLE' }); }
    return list.call(host.sdk.context, id, opts);
  };
  const now = await readContexts(host.sdk, [], kept);
  assert.equal(refused, true);
  assert.deepEqual(bySeat(now), bySeat(await fullRead(host)));
});

test('a page that comes back into view reads every seat afresh', async (t) => {
  fastClock(t);
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  globalThis.document = document;
  t.after(() => { delete globalThis.document; });
  const { game, host } = await open({ seeded: 6, seats: 1 });
  await step(game, 'seat0');
  await step(game, 'seat0');
  // Hidden (the device may sleep, and the minute's clock with it), then shown again.
  document.visibilityState = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  document.visibilityState = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
  const mark = host.stats.from.length;
  await step(game, 'seat0');
  assert.equal(host.stats.from[mark], 0, JSON.stringify(host.stats.from.slice(mark)));
});

test('reads taken while the stream was moving are not built on afterwards', async (t) => {
  fastClock(t);
  const { withChannel } = await import('./support/channel-sdk.mjs');
  const { channelSystem } = await import('../src/channel.mjs');
  const f = fixture();
  const host = withEntries(withChannel(f.sdk, { contexts: [{ id: 'turn' }] }));
  host.seed('turn', 'seat0', 6);
  let release;
  host.sdk.channel.restore = () => new Promise((resolve) => { release = () => resolve({}); });
  const keys = new Map([['hg-channel', { seq: 0, restore: null }]]);
  const ch = channelSystem(definition({ channel: { outbox: () => null } }), host.sdk, { active: () => ({ key: 'hg-s0', keys }) });
  // The count a reader keys on moves when the move starts and again when it ends, so a read
  // taken in between belongs to neither side.
  const before = ch.moves();
  const moving = ch.settle?.() ?? ch.flush({ log: [] });
  await new Promise((r) => setTimeout(r, 5));
  const during = ch.moves();
  release?.();
  await moving;
  assert.notEqual(during, before);
  assert.notEqual(ch.moves(), during);
});
