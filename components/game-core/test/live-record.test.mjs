// The record of a turn on its way (hg-live): a page that goes away takes its answer back, never
// pays twice, never locks for good, and never writes over what another tab has saved.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { definition } from '../conformance/fixture.mjs';
import { decodeSlot, expandValue } from '../src/slot-codec.mjs';
import { createSlotSaves } from '../src/slot-save.mjs';
import { channelDefinition, seat } from './support/channel-game.mjs';
import { createChannelHost, withChannel } from './support/channel-sdk.mjs';
import { browser, codeOf, die, offline, platform, rows, sleep, step, storeError, until } from './support/tabs.mjs';

const applied = [['applied', null, 2]];
const caps = [undefined, { maxCharge: 50 }];
const capName = (options) => (options ? 'with a cap' : 'without a cap');
const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;

test('release condition: a turn sent from one tab leaves the paid turn another tab has just saved', async () => {
  const p = platform();
  await p.begin();
  const [A, B] = [p.open(), p.open()];
  const [a, b] = [await p.play(A), await p.play(B)];
  // B has read the call list; before it writes anything, A plays a paid turn and saves it.
  B.afterList = async () => {
    B.afterList = null;
    await a.turn.run(step);
    await a.save.checkpoint();
    assert.equal(p.saved(), 6);
  };
  await b.turn.run(step).catch(() => {});
  B.close();
  await sleep(50);
  assert.equal(p.saved(), 6, 'the paid turn is still in the slot');
  const again = await p.play(p.open());
  assert.ok(again.state.value >= 6, `reopened at ${again.state.value}`);
});

for (const own of [0, 8]) test(`a first call leaves the game another tab started and saved after this page opened, the card holding ${own} keys`, async () => {
  const p = platform({ own });
  const A = p.open();
  const a = await p.play(A);
  a.save.startNew();
  await sleep(20);
  const z = await p.play(p.open());
  z.save.startNew();
  A.afterList = async () => {
    A.afterList = null;
    await z.turn.run(step);
    await z.save.checkpoint();
    A.hang = true;
  };
  const result = await a.turn.run(step);
  assert.equal(result.rows.at(-1).error, 'newer_progress');
  assert.equal(p.sends, 1, 'the other tab already played');
  await sleep(20);
  assert.equal(p.saved(), 3);
});

for (const gone of ['closed', 'killed']) for (const answered of ['before', 'after']) for (const wait of [0, 61_000]) {
  test(`the page is ${gone} with a call on its way and answered ${answered} the reload, ${wait / 1000} s later: taken back, paid once`, async () => {
    const p = platform();
    const [A, a] = await p.begin();
    const { call } = await p.running(A, a);
    if (gone === 'closed') A.close(); else die(A);
    if (answered === 'before') call.settle(7);
    skew += wait;
    const b = await p.play(p.open());
    assert.equal(b.turn.pending()?.state, 'in-flight');
    const resumed = b.turn.resume({ manual: true });
    if (answered === 'after') { await sleep(20); call.settle(7); }
    assert.deepEqual(rows(await resumed), applied);
    assert.equal(b.state.value, 10);
    assert.equal(p.ops.size, 2, 'no other call was made');
    assert.equal(b.locked, null);
    assert.deepEqual(rows(await b.turn.run(step)), applied);
  });
}

test('a first turn is taken back before the game has a slot', async () => {
  const p = platform();
  const A = p.open();
  const a = await p.play(A);
  a.save.startNew();
  const { call } = await p.running(A, a);
  assert.deepEqual(p.keys(), ['hg-live']);
  die(A);
  call.settle(7);
  const b = await p.play(p.open());
  assert.deepEqual(rows(await b.turn.resume({ manual: true })), applied);
  assert.equal(b.state.value, 7);
  await b.save.checkpoint();
  assert.equal((await p.play(p.open())).state.value, 7);
});

for (const steps of [1, 3]) for (const options of caps) test(`a request that never arrived is sent only once the player confirms (${steps} steps, ${capName(options)})`, async () => {
  const p = platform();
  const [A, a] = await p.begin();
  let lost = false;
  A.sdk.context.run = () => { lost = true; return new Promise(() => {}); };
  void a.turn.run(Array(steps).fill(step[0]), options).catch(() => {});
  await until(() => lost, 'the request');
  A.close();
  const b = await p.play(p.open());
  const checked = await b.turn.resume({ manual: true });
  assert.equal(checked.rows.at(-1).error, 'confirmation_required');
  assert.equal(p.ops.size, 1, 'nothing is sent before the player confirms');
  const sent = await b.turn.retry();
  assert.ok(sent.rows.every((row) => row.status === 'applied'), JSON.stringify(sent.rows));
  assert.deepEqual([b.state.value, p.ops.size, b.locked], [3 + 3 * steps, 1 + steps, null]);
});

// Cancel at every point of a turn, then close the page and check the turn from the next one.
for (const options of caps) test(`cancelled after any save or right after the call goes out, then reopened: nothing is sent, and the game goes on (${capName(options)})`, async () => {
  let points = 0;
  for (let nth = 1; nth < 12; nth++) {
    const p = platform();
    const [A, a] = await p.begin();
    let count = 0;
    let at = null;
    const cancel = (what) => { if (++count === nth) { at = what; void a.turn.cancel().catch(() => {}); } };
    const { set } = A.sdk.save;
    A.sdk.save.set = async (key, value) => { await set(key, value); cancel(key); };
    const { run } = A.sdk.context;
    A.hang = true;
    A.sdk.context.run = (...args) => { const call = run(...args); cancel('call'); return call; };
    const turn = a.turn.run(step, options).catch(() => null);
    await Promise.race([turn, sleep(60)]);
    if (!at) break;
    points++;
    const called = p.ops.size === 2;
    const b = await p.play(p.open());
    assert.equal(Boolean(b.turn.pending()), called, `cancelled at ${at}: nothing unsent looks as if it were on its way`);
    if (called) { p.last.settle(3); await b.turn.resume({ manual: true }); }
    assert.equal(p.ops.size, called ? 2 : 1, `cancelled at ${at}: nothing is sent`);
    assert.deepEqual(rows(await b.turn.run(step)), applied);
    assert.equal(b.locked, null);
  }
  assert.ok(points >= 2, `${points} points`);
});

for (const when of ['before', 'after']) for (const saved of [false, true]) test(`the page dies ${when} a slot commit right after the turn: the turn is there, once (the next page ${saved ? 'saves' : 'does not save'})`, async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const { set } = A.sdk.save;
  await a.turn.run(step);
  A.sdk.save.set = async (key, value) => {
    if (key === 'hg-s0' && when === 'before') die(A);
    await set(key, value);
    if (key === 'hg-s0') die(A);
  };
  await a.save.checkpoint().catch(() => {});
  assert.equal(p.saved(), when === 'before' ? 3 : 6);
  for (let i = 0; i < 2; i++) {
    const b = await p.play(p.open());
    if (i === 0 || b.turn.pending()) await b.turn.resume({ manual: true });
    assert.deepEqual([b.locked, b.state.value, p.ops.size], [null, 6, 2]);
    if (saved) await b.save.checkpoint();
  }
  const c = await p.play(p.open());
  await c.turn.resume({ manual: true }).catch(() => {});
  assert.deepEqual(rows(await c.turn.run(step)), applied);
  assert.deepEqual([c.state.value, p.ops.size], [9, 3]);
});

test('with a synchronous browser copy the record is on its way before the call, and the call does not wait for it', async (t) => {
  const p = platform();
  const [A, a] = await p.begin(undefined, { storage: browser() });
  t.after(() => A.close());
  const order = [];
  const { set } = A.sdk.save;
  const { run } = A.sdk.context;
  let answer;
  const answered = new Promise((resolve) => { answer = resolve; });
  A.sdk.save.set = async (key, value) => { if (key === 'hg-live') order.push('record'); await set(key, value); if (key === 'hg-live') await answered; };
  A.sdk.context.run = (...args) => { order.push('call'); return run(...args); };
  assert.deepEqual(rows(await a.turn.run(step)), applied);
  assert.deepEqual(order, ['record', 'call']);
  answer();
  await a.save.checkpoint();
  await sleep(20);
  assert.deepEqual(p.keys(), ['hg-s0']);
});

test('the platform is slow to store the record and another tab plays meanwhile: one turn is paid, as in 1.6.3', async (t) => {
  const p = platform();
  const [A, a] = await p.begin(undefined, { storage: browser() });
  const B = p.open();
  const b = await p.play(B, undefined, { storage: browser() });
  t.after(() => { A.close(); B.close(); });
  const { set } = B.sdk.save;
  let answer;
  const answered = new Promise((resolve) => { answer = resolve; });
  B.sdk.save.set = async (key, value) => { await set(key, value); if (key === 'hg-live') await answered; };
  const { call, result } = await p.running(B, b);
  await a.turn.run(step, { maxCharge: 50 }).catch(() => {});
  answer();
  call.settle(3);
  assert.deepEqual(rows(await result), applied);
  await b.save.checkpoint();
  assert.equal(p.ops.size, 2);
  for (let i = 0; i < 2; i++) {
    const c = await p.play(p.open());
    assert.deepEqual([c.locked, c.turn.pending(), c.state.value], [null, null, 6]);
    if (i) assert.deepEqual(rows(await c.turn.run(step)), applied);
  }
});

// Known limitation: two tabs in two conversations. Removing the record of a turn that was never
// sent can be undone by the other tab, which still has it. One check gets the player out.
for (const how of ['another conversation writes it back', 'its removal fails']) test(`a cancelled turn whose record stays (${how}): one check ends it, nothing is sent or charged`, async (t) => {
  const p = platform();
  const [A, a] = await p.begin();
  const q = platform({ disk: p.disk, id: 'other' });
  const { set } = A.sdk.save;
  let B;
  A.sdk.save.set = async (key, value) => {
    await set(key, value);
    if (key !== 'hg-live') return;
    if (how === 'its removal fails') A.fail = (k) => (k === 'hg-live' ? offline() : null);
    else B = q.open();
    void a.turn.cancel();
  };
  await a.turn.run(step).catch(() => {});
  await sleep(20);
  let calls = p.ops.size;
  assert.equal(calls, 1);
  if (B) {
    assert.equal(p.disk.has('hg-live'), false);
    const b = await q.play(B);
    b.save.startNew();
    const { call, result } = await q.running(B, b);
    t.after(async () => { call.settle(3); await result; });
  }
  A.close();
  for (let i = 0; i < 3; i++) {
    const c = await p.play(p.open());
    if (i === 0) {
      assert.ok(c.turn.pending());
      await c.turn.resume({ manual: true });
    }
    assert.deepEqual([c.turn.pending(), c.locked, c.state.value, p.ops.size], [null, null, 3, calls], `page ${i + 1}`);
    if (i === 2) assert.deepEqual(rows(await c.turn.run(step)), applied);
  }
});

test('stopped with the record written and the call not yet sent: nothing is sent, and nothing is left to confirm', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const { set } = A.sdk.save;
  A.sdk.save.set = async (key, value) => { await set(key, value); if (key === 'hg-live') a.turn.stop(); };
  assert.deepEqual(rows(await a.turn.run(step)), [['stopped', 'stopped', 0]]);
  await a.save.checkpoint();
  await sleep(20);
  assert.deepEqual([p.keys(), p.ops.size], [['hg-s0'], 1]);
  const b = await p.play(p.open());
  assert.deepEqual([b.turn.pending(), b.turn.retryable().error], [null, 'stopped']);
  assert.deepEqual(rows(await b.turn.retry()), applied);
});

test('the page dies after a stop, before the call has settled: it is taken back, not locked', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const { call } = await p.running(A, a);
  a.turn.stop();
  die(A);
  call.settle(0, { status: 'stopped', charged: 1, toolCall: undefined });
  const b = await p.play(p.open());
  await b.turn.resume({ manual: true });
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  assert.deepEqual([b.locked, p.ops.size], [null, 3]);
});

test('a retry cancelled before it is sent is not sent by a check after a reload', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  let lost = 0;
  A.sdk.context.run = () => { lost++; return new Promise(() => {}); };
  void a.turn.run(step).catch(() => {});
  await until(() => lost, 'the request');
  A.close();
  const B = p.open();
  const b = await p.play(B);
  await b.turn.resume({ manual: true });
  B.sdk.context.run = () => { lost++; return new Promise(() => {}); };
  void b.turn.retry().catch(() => {});
  await until(() => lost === 2, 'the retry');
  await b.turn.cancel();
  await sleep(20);
  const c = await p.play(p.open());
  for (let i = 0; i < 2; i++) await c.turn.resume({ manual: true });
  assert.equal(p.ops.size, 1, 'a check sends nothing');
  assert.equal(c.state.value, 3);
});

test('after a turn taken back fails and is retried, the next paid call is still taken back', async () => {
  for (const options of caps) {
    const p = platform();
    const { fallback: _fallback, ...resolve } = definition().steps.resolve;
    const def = definition({ steps: { resolve } });
    const [A, a] = await p.begin(def);
    const { call } = await p.running(A, a, options);
    die(A);
    call.settle(0, { status: 'failed', toolCall: null });
    const B = p.open();
    const b = await p.play(B, def);
    assert.equal(rows(await b.turn.resume({ manual: true }))[0][0], 'failed');
    assert.deepEqual(rows(await b.turn.retry()), applied);
    await b.save.checkpoint();
    B.fail = (key) => (key === 'hg-live' ? offline() : null);
    const next = await p.running(B, b);
    die(B);
    next.call.settle(4);
    skew += 65_000;
    const c = await p.play(p.open(), def);
    if (c.turn.pending()) await c.turn.resume({ manual: true });
    else await c.turn.run(step).catch(() => {});
    assert.deepEqual([c.locked, c.state.value >= 10], [null, true], capName(options));
  }
});

test('a copied conversation does not pick up the turn of the one it was copied from', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  await p.running(A, a);
  die(A);
  p.transcript.id = 'copy';
  const b = await p.play(p.open());
  assert.equal(b.turn.pending(), null);
  assert.equal(p.sends, 2);
});

for (const [name, code, message] of [
  ['too many keys', 'INVALID_ARGS', 'too many save keys'],
  ['no space left', 'INVALID_ARGS', 'save quota exceeded'],
  ['an older platform', 'NETWORK', 'NETWORK'],
  ['too many writes', 'RATE_LIMITED', ''],
  ['no code', undefined, 'boom'],
]) test(`the first paid call is sent although the store refuses its record: ${name}`, async () => {
  const p = platform({ own: 5 });
  const A = p.open();
  const a = await p.play(A);
  a.save.startNew();
  let refusals = 0;
  A.fail = (key) => (key === 'hg-live' && refusals++ === 0 ? storeError(code, message) : null);
  assert.deepEqual(rows(await a.turn.run(step)), applied);
  assert.equal(refusals, 1);
  assert.deepEqual([a.state.value, a.locked], [3, null]);
});

test('every way to write failing does not stop a game that has a slot', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  A.fail = offline;
  assert.deepEqual(rows(await a.turn.run(step)), applied);
  assert.equal(a.state.value, 6);
});

test('the key is there only while a turn is on its way: a finished turn leaves nothing for an older version to trip over', async () => {
  const p = platform({ own: 8 });
  const A = p.open();
  const a = await p.play(A);
  a.save.startNew();
  assert.deepEqual(p.keys(), []);
  const { call, result } = await p.running(A, a);
  assert.deepEqual(p.keys(), ['hg-live']);
  assert.equal(a.slots.usage().freeSlots, 2, 'it gives way to a save, so it counts as free');
  A.hang = false;
  call.settle(3);
  await result;
  await a.save.checkpoint();
  await sleep(20);
  assert.deepEqual(p.keys(), ['hg-s0']);
  await a.turn.run(step, { maxCharge: 50 });
  assert.deepEqual(p.keys(), ['hg-s0']);
});

test('a turn on its way in one conversation gives its key to the tenth save of another', async () => {
  const p = platform({ own: 7 });
  const [A, a] = await p.begin();
  const { call, result } = await p.running(A, a);
  assert.deepEqual(p.keys(), ['hg-live', 'hg-s0']);
  p.disk.set('more', 'x');
  const q = platform({ disk: p.disk, id: 'other' });
  const b = await q.play(q.open());
  b.save.startNew();
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  await b.save.checkpoint();
  assert.deepEqual(p.keys(), ['hg-s0', 'hg-s1']);
  call.settle(3);
  assert.deepEqual(rows(await result), applied);
});

test('a slow save of one turn does not take the record of the next with it', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const { set } = A.sdk.save;
  let release;
  A.sdk.save.set = async (key, value) => { await set(key, value); if (key === 'hg-s0' && !release) await new Promise((go) => { release = go; }); };
  a.dispatch('move', { by: 1 });
  const saved = a.save.checkpoint();
  await until(() => release, 'the slow save');
  const turn = p.running(A, a);
  await sleep(30);
  release();
  await saved;
  const { call } = await turn;
  await sleep(20);
  die(A);
  call.settle(7);
  const b = await p.play(p.open());
  assert.deepEqual(rows(await b.turn.resume({ manual: true })), applied);
  assert.equal(b.state.value, 11);
});

test('ten old saves are all still read, played on and written over', async () => {
  const p = platform();
  const [, a] = await p.begin();
  for (let i = 1; i < 10; i++) await a.slots.saveAs(`hg-s${i}`);
  assert.equal(p.disk.has('hg-live'), false);
  const b = await p.play(p.open());
  assert.equal(b.slots.list().length, 10);
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  await b.slots.saveAs('hg-s9', { overwrite: true });
  assert.equal(p.saved('hg-s9'), 6);
  assert.equal(p.saved('hg-s5'), 3);
  assert.equal(p.keys().length, 10);
});

test('data of the card\'s own under hg-live is never touched, and counts as a key in use', async () => {
  const p = platform({ own: 3 });
  p.disk.set('hg-live', { mine: 1 });
  const [, a] = await p.begin();
  assert.equal(a.slots.usage().freeSlots, 5);
  await a.turn.run(step);
  assert.deepEqual(p.disk.get('hg-live'), { mine: 1 });
});

// Conversation A's first capped turn is on its way: its slot holds the journal.
async function onlyCopy() {
  const p = platform({ own: 7 });
  const A = p.open();
  const a = await p.play(A);
  a.save.startNew();
  const { call } = await p.running(A, a, { maxCharge: 50 });
  assert.deepEqual(p.keys(), ['hg-s0']);
  for (let i = 0; p.disk.size < 9; i++) p.disk.set(`more-${i}`, 'x');
  const q = platform({ disk: p.disk, id: 'other' });
  const save = async () => {
    const b = await q.play(q.open());
    b.save.startNew();
    return codeOf(b.turn.run(step).then(() => b.save.checkpoint()));
  };
  return { p, A, call, save };
}

test('a capped first turn is not pushed out by another conversation\'s save, which takes the last key', async () => {
  const { p, A, call, save } = await onlyCopy();
  assert.equal(await save(), null);
  assert.deepEqual(p.keys(), ['hg-s0', 'hg-s1']);
  die(A);
  call.settle(7);
  const c = await p.play(p.open());
  assert.deepEqual(rows(await c.turn.resume({ manual: true })), applied);
  assert.equal(c.state.value, 7);
});

test('a turn that has settled leaves no record behind, whichever write stores it', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  await a.turn.run(step);
  await a.save.checkpoint();
  await sleep(20);
  assert.deepEqual(p.keys(), ['hg-s0']);
  await a.turn.run(step);
  A.close();
  await sleep(50);
  assert.deepEqual(p.keys(), ['hg-s0']);
  const b = await p.play(p.open());
  assert.deepEqual([b.turn.pending(), b.state.value], [null, 9]);
});

test('a move of the player\'s own while a call is on its way is kept, and so is the call', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const { call } = await p.running(A, a);
  await a.save.checkpoint().catch(() => {});
  die(A);
  call.settle(7);
  const b = await p.play(p.open());
  assert.deepEqual(rows(await b.turn.resume({ manual: true })), applied);
  assert.deepEqual([b.state.value, p.ops.size], [10, 2]);
});

test('a record of another conversation is dropped once its slot has moved on, and kept while it has none', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const saved = structuredClone(p.disk.get('hg-s0'));
  await p.running(A, a);
  die(A);
  const recorded = () => Object.keys(expandValue(p.disk.get('hg-live')).rows).sort();
  assert.deepEqual(recorded(), ['opaque']);
  const third = platform({ disk: p.disk, id: 'third' });
  const T = third.open();
  const t = await third.play(T);
  t.save.startNew();
  await third.running(T, t);
  die(T);
  assert.deepEqual(recorded(), ['opaque', 'third']);
  p.disk.set('hg-s0', { ...saved, moved: 'on' });
  const other = platform({ disk: p.disk, id: 'other' });
  const O = other.open();
  const o = await other.play(O);
  o.save.startNew();
  await other.running(O, o);
  assert.deepEqual(recorded(), ['other', 'third']);
});

test('twenty-five quick turns: none waits for the minute to pass, and the store takes no more writes than the platform allows', async (t) => {
  const p = platform();
  const [A, a] = await p.begin();
  t.after(() => A.close());
  let writes = 4;
  const { set } = A.sdk.save;
  A.sdk.save.set = (...args) => { writes++; return set(...args); };
  const from = realNow();
  for (let i = 0; i < 25; i++) assert.deepEqual(rows(await a.turn.run(step)), applied);
  assert.ok(realNow() - from < 20_000);
  assert.ok(writes >= 25 && writes <= 55, `${writes} writes`);
});

// The store at its byte limit. Another tab or the card fills it after this page has opened.
const MB = 1024 * 1024;
const fill = (p, left) => p.disk.set('own', 'x'.repeat(p.free() - left - 2));

for (const options of caps) for (const left of [300, 1200, 3500]) test(`${left} bytes left when the first turn is sent, ${capName(options)}: a call that went out is never reported as unsent`, async () => {
  const p = platform({ total: MB });
  const A = p.open();
  const a = await p.play(A);
  a.save.startNew();
  fill(p, left);
  const error = await a.turn.run(step, options).then(() => null, (thrown) => thrown);
  if (p.sends) assert.notEqual(error?.sent, false);
  else assert.deepEqual([error.sent, error.charged], [false, 0]);
});

test('a journal that fits only without another conversation\'s record takes its place', async () => {
  const p = platform({ total: MB });
  const [O, o] = await p.begin();
  const { result, call } = await p.running(O, o);
  const q = platform({ disk: p.disk, id: 'other', total: MB });
  const A = q.open();
  const slots = createSlotSaves(A.sdk.save, { game: definition().id, limits: { maxValueBytes: MB, maxTotalBytes: MB } });
  slots.bind('other');
  await slots.save.set('hg-pending', { note: 'first' });
  const noise = (n) => Array.from({ length: n }, (_, i) => (Math.imul(i + 7, 2654435761) >>> 0).toString(36)).join('');
  await A.sdk.save.set('own', 'x'.repeat(p.free() - 302));
  assert.equal(p.disk.has('hg-live'), true);
  await slots.save.set('hg-pending', { note: noise(90) });
  assert.equal(p.disk.has('hg-live'), false);
  assert.equal(decodeSlot(p.disk.get('hg-s1')).body.keys['hg-pending'].note, noise(90));
  await assert.rejects(slots.save.set('hg-pending', { note: noise(4000) }));
  call.settle(3);
  assert.deepEqual(rows(await result), applied);
});

test('a record leaves 64 KB to the saves: with less, the turn is sent without one', async () => {
  const p = platform({ total: MB });
  await p.begin();
  fill(p, 60 * 1024);
  const A = p.open();
  const a = await p.play(A);
  const { result, call } = await p.running(A, a);
  assert.equal(p.disk.has('hg-live'), false);
  call.settle(3);
  assert.deepEqual(rows(await result), applied);
});

test('the bytes of the only stored copy of a capped first turn are not given to another conversation\'s save', async () => {
  const p = platform({ total: MB });
  const A = p.open();
  const a = await p.play(A);
  a.save.startNew();
  const { call } = await p.running(A, a, { maxCharge: 50 });
  fill(p, 700);
  const q = platform({ disk: p.disk, id: 'other', total: MB });
  const b = await q.play(q.open());
  b.save.startNew();
  assert.ok(['save_over_budget', 'slots_full'].includes(await codeOf(b.turn.run(step))));
  assert.equal(q.sends, 0);
  die(A);
  call.settle(7);
  const c = await p.play(p.open());
  assert.deepEqual(rows(await c.turn.resume({ manual: true })), applied);
  assert.equal(c.state.value, 7);
});

for (const steps of [1, 2]) test(`a capped first turn on the last free key takes its slot before it is sent (${steps} steps)`, async () => {
  const p = platform({ own: 9 });
  const A = p.open();
  const a = await p.play(A);
  a.save.startNew();
  const { run } = A.sdk.context;
  let sent = 0;
  A.sdk.context.run = (...args) => { A.hang = ++sent === steps; return run(...args); };
  void a.turn.run(Array(steps).fill(step[0]), { maxCharge: 50 }).catch(() => {});
  await until(() => p.ops.size === steps, 'the calls');
  await sleep(20);
  assert.deepEqual(p.keys(), ['hg-s0']);
  die(A);
  p.last.settle(3);
  const b = await p.play(p.open());
  const resumed = await b.turn.resume({ manual: true });
  assert.ok(resumed.rows.every((row) => row.status === 'applied'), JSON.stringify(resumed.rows));
  assert.deepEqual([b.state.value, p.ops.size, b.locked], [3 * steps, steps, null]);
});

for (const [name, error] of [['the network is down', offline], ['too many writes', () => storeError('RATE_LIMITED', '')], ['the value is too large', () => storeError('INVALID_ARGS', 'save value is too large')]]) {
  test(`a capped turn whose record cannot be written is kept in the slot instead, and sent: ${name}`, async () => {
    const p = platform();
    const [A, a] = await p.begin();
    A.fail = (key) => (key === 'hg-live' ? error() : null);
    const { call } = await p.running(A, a, { maxCharge: 50 });
    die(A);
    call.settle(7);
    const b = await p.play(p.open());
    assert.deepEqual(rows(await b.turn.resume({ manual: true })), applied);
    assert.deepEqual([b.state.value, p.ops.size], [10, 2]);
  });
}

test('a turn on its way when the page still ran 1.6.3 is taken back, and its saves go on', async () => {
  const old = JSON.parse(readFileSync(new URL('./fixtures/slots-1.6.3.json', import.meta.url), 'utf8'));
  const p = platform({ disk: new Map(Object.entries(old.disk)) });
  p.transcript.contexts = old.contexts;
  const answer = { status: 'complete', charged: 2, settled: true, callId: old.callId, toolCall: { valid: true, name: 'move', args: { by: 7 } } };
  p.transcript.contexts.push({ role: 'assistant', seq: old.contexts.at(-1).seq + 1, ...answer });
  p.ops.set(old.key, { vars: old.vars, settled: true, done: Promise.resolve({ text: 'ok', ...answer }) });
  const a = await p.play(p.open());
  assert.equal(a.turn.pending()?.state, 'in-flight');
  assert.deepEqual(rows(await a.turn.resume({ manual: true })), applied);
  assert.deepEqual([a.state.value, p.ops.size], [10, 1]);
  assert.deepEqual(rows(await a.turn.run(step)), applied);
  await a.slots.load('hg-s1');
  assert.equal(a.state.value, 3);
  assert.deepEqual(rows(await a.turn.run(step)), applied);
});

// Seats that remember through the card stream.
function streamPlatform(options) {
  const p = platform(options);
  const host = createChannelHost();
  const { open, play } = p;
  p.host = host;
  p.open = () => open({ wrap: (sdk) => withChannel(sdk, { contexts: [{ ...seat, contextBudget: 1e6 }], host }) });
  p.play = (tab, def = channelDefinition()) => play(tab, def);
  return p;
}

test('a loaded save whose stream move is still owed: closing during the next first call restores the stream once and pays once', async () => {
  const p = streamPlatform();
  const [A, a] = await p.begin();
  await a.slots.saveAs('hg-s3');
  await a.turn.run(step);
  p.host.busyOnRestore = 1;
  await a.slots.load('hg-s3');
  const before = p.host.stats.restores;
  const paid = p.ops.size;
  const { call } = await p.running(A, a);
  die(A);
  call.settle(7);
  await p.play(p.open());
  const c = await p.play(p.open());
  assert.deepEqual(rows(await c.turn.resume({ manual: true })), applied);
  assert.equal(c.state.value, 10);
  assert.deepEqual(rows(await c.turn.run(step)), applied);
  assert.equal(p.host.stats.restores - before, 1);
  assert.equal(p.ops.size - paid, 2);
});

// Known limitations, the same as in 1.6.3. These tests hold them where they are: a change that
// removes one is welcome and changes the test. They need a save version check in the platform.
test('known limitation: a free move saved in one tab is replaced by a paid turn saved in another', async () => {
  const p = platform();
  await p.begin();
  const [A, B] = [p.open(), p.open()];
  const [a, b] = [await p.play(A), await p.play(B)];
  b.dispatch('move', { by: 20 });
  await b.save.checkpoint();
  assert.equal(p.saved(), 23);
  await a.turn.run(step);
  await a.save.checkpoint().catch(() => {});
  assert.equal(p.saved(), 6);
});

test('known limitation: a capped turn is stored in its slot before it is sent, over what another tab has just saved', async () => {
  const p = platform();
  await p.begin();
  const [A, B] = [p.open(), p.open()];
  const [a, b] = [await p.play(A), await p.play(B)];
  b.dispatch('move', { by: 20 });
  await b.save.checkpoint();
  await p.running(A, a, { maxCharge: 50 });
  assert.equal(p.saved(), 3);
});

test('known limitation: loading a save moves the stream even when another tab has just sent a call', async () => {
  const p = streamPlatform();
  const [, o] = await p.begin();
  await o.slots.saveAs('hg-s3');
  await o.turn.run(step);
  await o.save.checkpoint();
  const [A, B] = [p.open(), p.open()];
  const [a, b] = [await p.play(A), await p.play(B)];
  const before = p.host.stats.restores;
  // Sent between the last reading of the calls and the move; one sent earlier stops the load.
  let reads = 0;
  A.sdk.context.list = ((list) => async (...args) => {
    const out = await list(...args);
    if (++reads === 2) await p.running(B, b);
    return out;
  })(A.sdk.context.list);
  await a.slots.load('hg-s3');
  assert.ok(reads >= 2);
  assert.equal(p.host.stats.restores, before + 1);
});

test('known limitation: a card that takes all ten keys leaves a game with nowhere to be saved', async () => {
  const p = platform({ own: 10 });
  const a = await p.play(p.open());
  a.save.startNew();
  assert.equal(await codeOf(a.turn.run(step)), 'slots_full');
  assert.equal(p.sends, 0);
});
