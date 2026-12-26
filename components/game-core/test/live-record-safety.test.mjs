// Never less than before the record existed: a capped turn keeps its journal in its own slot, and
// no other page's save takes it away.
import assert from 'node:assert/strict';
import test from 'node:test';
import { definition } from '../conformance/fixture.mjs';
import { decodeSlot, expandValue } from '../src/slot-codec.mjs';
import { browser, codeOf, die, offline, platform, rows, sleep, step, storeError, until } from './support/tabs.mjs';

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

for (const options of [capped, undefined]) test(`a refusal reaches the player while an earlier record is still being written: ${options ? 'capped' : 'uncapped'}`, async () => {
  const p = platform();
  const [A, a] = await p.begin(undefined, { storage: browser() });
  const { set } = A.sdk.save;
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  A.sdk.save.set = async (key, value) => { if (key === 'hg-live') await held; return set(key, value); };
  await a.turn.run(step);
  await a.save.checkpoint();
  const { run } = A.sdk.context;
  A.sdk.context.run = async () => { throw storeError('INSUFFICIENT', 'no credits'); };
  const refused = await Promise.race([a.turn.run(step, options), sleep(1500).then(() => null)]);
  assert.ok(refused, 'the refusal does not wait for the record');
  assert.deepEqual(last(refused).slice(1), ['INSUFFICIENT', 0]);
  assert.equal(a.turn.pending(), null);
  A.sdk.context.run = run;
  assert.deepEqual(rows(await a.turn.run(step, options)), applied);
  release();
  await a.save.checkpoint();
  await sleep(50);
  assert.deepEqual([a.state.value, p.saved(), Object.keys(live(p)).length, p.ops.size], [9, 9, 0, 3]);
  const b = await p.play(p.open());
  assert.deepEqual([b.state.value, b.locked, b.turn.pending()], [9, null, null]);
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
});
