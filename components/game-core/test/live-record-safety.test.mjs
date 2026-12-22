// Never less than before the record existed: a capped turn keeps its journal in its own slot, a
// request sent again is never lost or paid twice, and giving up always leads out.
import assert from 'node:assert/strict';
import test from 'node:test';
import { definition } from '../conformance/fixture.mjs';
import { decodeSlot, expandValue } from '../src/slot-codec.mjs';
import { codeOf, die, offline, platform, rows, sleep, step, storeError, until } from './support/tabs.mjs';

const applied = [['applied', null, 2]];
const capped = { maxCharge: 50 };
const live = (p) => expandValue(p.disk.get('hg-live'))?.rows ?? {};
const last = (result) => { const row = result.rows.at(-1); return [row.status, row.error ?? null, row.charged]; };

/** A turn whose request left the page and is still somewhere on the way; land() delivers it. */
async function lostRequest(p, { plan = step, options, play = {}, game: given } = {}) {
  let [tab, game] = given ?? [];
  if (!tab) {
    tab = p.open();
    game = await p.play(tab, undefined, play);
    game.save.startNew();
    await game.turn.run(step);
    await game.save.checkpoint();
  }
  const { run } = tab.sdk.context;
  let lost = null;
  tab.sdk.context.run = (...args) => { lost = args; return new Promise(() => {}); };
  void game.turn.run(plan, options).catch(() => {});
  await until(() => lost, 'the request');
  await sleep(20);
  tab.close();
  return { key: lost[2].idempotencyKey, land: () => run(...lost) };
}

test('retry pressed while the calls cannot be read: the next press still sends the same request', async () => {
  const p = platform();
  const { key, land } = await lostRequest(p);
  const B = p.open();
  const b = await p.play(B);
  assert.equal(last(await b.turn.resume({ manual: true }))[1], 'confirmation_required');
  const { list } = B.sdk.context;
  B.sdk.context.list = async () => { throw offline(); };
  for (let i = 0; i < 2; i++) assert.equal((await b.turn.retry()).rows[0].status, 'stopped');
  B.sdk.context.list = list;
  void land();
  assert.deepEqual(rows(await b.turn.retry()), applied);
  assert.deepEqual([p.ops.size, b.state.value, p.last.opts.idempotencyKey], [2, 6, key]);
});

for (const slots of [true, false]) test(`a confirmed retry that gets no answer stays on record over a reload (${slots ? 'save slots' : 'no save slots'})`, async () => {
  const p = platform();
  const { land } = await lostRequest(p, { play: { slots } });
  const B = p.open();
  const b = await p.play(B, undefined, { slots });
  await b.turn.resume({ manual: true }).catch(() => null);
  if (!b.turn.retryable()) await b.turn.run(step).catch(() => null);
  const sent = [];
  B.sdk.context.run = (...args) => { sent.push(args[2].idempotencyKey); return Promise.reject(offline()); };
  await (b.turn.retryable() ? b.turn.retry() : b.turn.run(step)).catch(() => null);
  B.close();
  if (!sent.length) return; // refused: nothing can be lost
  const c = await p.play(p.open(), undefined, { slots });
  assert.ok(c.turn.pending(), 'the request is still known');
  assert.equal(await codeOf(c.turn.run(step)), 'not_ready');
  if (slots) {
    void land();
    assert.deepEqual(last(await c.turn.resume({ manual: true })), applied[0]);
    assert.deepEqual([p.ops.size, c.state.value], [2, 6]);
  }
});

for (const answer of [{ charged: null }, { charged: undefined }]) test(`an answer with no charge on it (${answer.charged}) and no call on the list leads to a new choice, not a loop`, async () => {
  const p = platform();
  await lostRequest(p);
  const B = p.open();
  const b = await p.play(B);
  await b.turn.resume({ manual: true });
  let asked = 0;
  const { run } = B.sdk.context;
  B.sdk.context.run = async () => { asked++; return { status: 'complete', settled: true, callId: 'gone', text: '', ...answer }; };
  await b.turn.retry();
  for (let i = 0; i < 3 && b.turn.pending(); i++) await b.turn.resume({ manual: true });
  assert.equal(b.turn.pending(), null);
  assert.ok(asked <= 2, `asked ${asked} times`);
  B.sdk.context.run = run;
  assert.deepEqual(rows(await b.turn.retry()), applied);
});

for (const slots of [true, false]) test(`a retry given a limit keeps to it (${slots ? 'save slots' : 'no save slots'})`, async () => {
  const p = platform();
  const { key } = await lostRequest(p, { play: { slots } });
  const B = p.open();
  const b = await p.play(B, undefined, { slots });
  await b.turn.resume({ manual: true }).catch(() => null);
  if (!b.turn.retryable()) return;
  const before = p.sends;
  assert.equal(last(await b.turn.retry({ maxCharge: 1 }))[1], 'budget_exceeded');
  assert.equal(p.sends, before);
  await b.turn.retry(capped);
  assert.notEqual(p.last.opts.idempotencyKey, key, 'a limited request is another request');
});

test('two conversations send capped turns at once: each takes its own answer back', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const q = platform({ disk: p.disk, id: 'other' });
  const O = q.open();
  const o = await q.play(O);
  o.save.startNew();
  await o.turn.run(step);
  await o.save.checkpoint();
  const { call } = await p.running(A, a, capped);
  await q.running(O, o, capped);
  die(A);
  call.settle(7);
  const c = await p.play(p.open());
  assert.deepEqual(rows(await c.turn.resume({ manual: true })), applied);
  assert.deepEqual([c.state.value, c.locked, p.ops.size], [10, null, 2]);
});

for (const pressed of ['keys', 'bytes']) test(`another conversation's save, short of ${pressed}, leaves a capped turn on its way alone`, async () => {
  const total = pressed === 'bytes' ? 1024 * 1024 : null;
  const p = platform({ total });
  const [A, a] = await p.begin();
  const { call } = await p.running(A, a, capped);
  if (pressed === 'keys') for (let i = 0; p.disk.size < 10; i++) p.disk.set(`more-${i}`, 'x');
  else p.disk.set('own', 'x'.repeat(p.free() - 702));
  const q = platform({ disk: p.disk, id: 'other', total });
  const b = await q.play(q.open());
  b.save.startNew();
  await b.turn.run(step).catch(() => {});
  await b.save.checkpoint().catch(() => {});
  die(A);
  call.settle(7);
  const c = await p.play(p.open());
  assert.deepEqual(rows(await c.turn.resume({ manual: true })), applied);
  assert.deepEqual([c.state.value, c.locked], [10, null]);
});

test('a capped turn of two steps whose record key stops taking writes: both paid steps come back', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const { run } = A.sdk.context;
  let sent = 0;
  A.sdk.context.run = (...args) => {
    if (++sent === 2) A.hang = true;
    else A.fail = (key) => (key === 'hg-live' ? offline() : null);
    return run(...args);
  };
  void a.turn.run([...step, ...step], capped).catch(() => {});
  await until(() => p.ops.size === 3, 'both steps');
  await sleep(20);
  die(A);
  p.last.settle(5);
  const b = await p.play(p.open());
  await b.turn.resume({ manual: true });
  assert.deepEqual([b.state.value, b.locked, p.ops.size], [11, null, 3]);
});

test('a finished turn stored only as its journal survives a checkpoint cut off halfway over the next turn', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  await a.turn.run(step);
  await lostRequest(p, { game: [A, a] });
  assert.equal(p.saved(), 3, 'the checkpoint is older than the finished turn');
  const B = p.open();
  const b = await p.play(B);
  assert.equal(b.state.value, 6);
  await b.turn.resume({ manual: true });
  for (let writes = 1; writes <= 3; writes++) {
    let left = writes;
    B.fail = (key) => (key.startsWith('hg-s') && left-- <= 0 ? offline() : null);
    b.dispatch('move', { by: 0 });
    await b.save.checkpoint().catch(() => {});
    const c = await p.play(p.open());
    assert.equal(c.state.value, 6, `cut off after ${writes} writes`);
  }
});

for (const listed of [true, false]) for (const steps of [1, 2]) test(`giving up a capped turn kept in the slot leads out for good (${steps} steps, its call ${listed ? 'listed' : 'not listed'})`, async () => {
  const p = platform();
  const [A, a] = await p.begin();
  await a.turn.run(step);
  const { run } = A.sdk.context;
  let sent = 0;
  A.sdk.context.run = (...args) => { A.hang = ++sent === steps; return run(...args); };
  void a.turn.run(Array(steps).fill(step[0]), capped).catch(() => {});
  await until(() => p.ops.size === 2 + steps, 'the calls');
  await sleep(20);
  die(A);
  const { opts } = p.last;
  if (!listed) p.transcript.contexts.splice(-1);
  const reopen = async () => {
    const tab = p.open();
    const { run: send } = tab.sdk.context;
    tab.sdk.context.run = (context, vars, o) => (o.idempotencyKey === opts.idempotencyKey
      ? Promise.reject(storeError('BUSY', 'busy')) : send(context, vars, o));
    return p.play(tab);
  };
  let game = await reopen();
  assert.ok(game.turn.pending());
  assert.equal(await game.slots.leave(), true);
  game = await reopen();
  assert.equal(game.turn.pending(), null);
  const kept = 6 + 3 * (steps - 1);
  assert.equal(game.state.value, kept, 'the moves paid for before it are kept');
  game = await reopen();
  assert.deepEqual([game.turn.pending(), game.state.value, game.locked], [null, kept, null]);
  assert.deepEqual(rows(await game.turn.run(step)), applied);
  const open = p.ops.get(opts.idempotencyKey);
  if (listed) open.settle(50);
  assert.deepEqual(rows(await game.turn.run(step)), applied);
  assert.deepEqual([game.state.value, game.locked], [kept + 6, null]);
});

test('a give-up whose clean-up fails is finished by the next page that opens', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  await p.running(A, a, capped);
  die(A);
  const b = await p.play(p.open());
  await b.slots.leave();
  const C = p.open();
  C.fail = offline;
  const c = await p.play(C);
  assert.ok(c.turn.pending(), 'not finished: the turn is still there');
  const d = await p.play(p.open());
  assert.deepEqual([d.turn.pending(), d.state.value], [null, 3]);
  assert.deepEqual(rows(await d.turn.run(step)), applied);
});

test('a give-up does not take a turn another tab sent after it', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  await p.running(A, a, capped);
  die(A);
  const [B, C] = [p.open(), p.open()];
  const [b, c] = [await p.play(B), await p.play(C)];
  await b.slots.leave();
  p.transcript.contexts.splice(-1);
  await c.turn.resume({ manual: true }).catch(() => null);
  if (c.turn.retryable()) {
    C.hang = true;
    void c.turn.retry(capped).catch(() => {});
    await until(() => p.ops.size === 3, 'the other call');
    await sleep(20);
    die(C);
    p.last.settle(7);
    const d = await p.play(p.open());
    assert.ok(d.turn.pending(), 'the later turn is still on record');
    assert.deepEqual(rows(await d.turn.resume({ manual: true })), applied);
    assert.equal(d.state.value, 10);
  }
});

for (const error of ['INSUFFICIENT', 'LIMIT_REACHED', 'PAUSED', 'BUSY']) test(`a confirmed retry refused with ${error} can be tried again, and is paid once`, async () => {
  const p = platform();
  const { key, land } = await lostRequest(p);
  let B = p.open();
  let b = await p.play(B);
  await b.turn.resume({ manual: true });
  const { run } = B.sdk.context;
  B.sdk.context.run = () => Promise.reject(storeError(error, 'refused'));
  const refused = last(await b.turn.retry());
  if (error !== 'BUSY') assert.deepEqual(refused, ['stopped', error, 0]);
  B.sdk.context.run = run;
  void land();
  await sleep(20);
  if (b.turn.pending()) await b.turn.resume({ manual: true });
  else await b.turn.retry();
  assert.deepEqual([b.state.value, p.ops.size, p.last.opts.idempotencyKey, b.locked], [6, 2, key, null]);
});

test('a slot holds exactly what it held before records existed: no journal of a turn without a cap, the journal of a capped one', async () => {
  for (const options of [undefined, capped]) {
    const p = platform();
    const [A, a] = await p.begin();
    await p.running(A, a, options);
    const stored = decodeSlot(p.disk.get('hg-s0')).body.keys['hg-pending'];
    assert.equal(Boolean(stored), Boolean(options));
    assert.equal(Object.keys(live(p)).length, options ? 0 : 1);
  }
});

// The key is shared: another conversation's page writes it from what it read. The turn is then where
// it was in 1.6.3, which stored nothing of it: locked, with nothing sent or applied twice.
for (const left of ['an older turn', 'nothing']) test(`a record replaced by another conversation's page, which leaves ${left} of this one: as in 1.6.3`, async () => {
  const p = platform();
  const [A, a] = await p.begin();
  await p.running(A, a);
  const stale = structuredClone(expandValue(p.disk.get('hg-live')));
  assert.equal(Object.keys(stale.rows).length, 1);
  p.last.settle(3);
  await until(() => a.state.value === 6, 'the answer');
  await a.save.checkpoint();
  const { call } = await p.running(A, a);
  if (left === 'nothing') stale.rows = {};
  p.disk.set('hg-live', stale);
  die(A);
  call.settle(7);
  const b = await p.play(p.open());
  assert.equal(b.turn.pending(), null);
  assert.equal(b.state.value, 6, 'nothing of the older turn is applied again');
  await b.turn.run(step).catch(() => {});
  assert.equal(b.locked, 'newer_progress');
  assert.equal(p.ops.size, 3, 'nothing is sent over a call that is not accounted for');
  await b.slots.leave();
  const c = await p.play(p.open());
  assert.deepEqual(rows(await c.turn.run(step)), applied);
  assert.equal(c.state.value, 9);
});
