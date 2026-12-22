// The record of a turn on its way (hg-live): a page that goes away takes its answer back, never
// pays twice, never locks for good, and never writes over what another tab has saved.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { definition } from '../conformance/fixture.mjs';
import { expandValue } from '../src/slot-codec.mjs';
import { channelDefinition, seat } from './support/channel-game.mjs';
import { createChannelHost, withChannel } from './support/channel-sdk.mjs';
import { codeOf, die, offline, platform, rows, sleep, step, storeError, until } from './support/tabs.mjs';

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
  const z = await p.play(p.open());
  z.save.startNew();
  A.afterList = async () => {
    A.afterList = null;
    await z.turn.run(step);
    await z.save.checkpoint();
    A.hang = true;
  };
  void a.turn.run(step).catch(() => {});
  await until(() => p.sends === 2, 'both calls');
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

for (const steps of [1, 3]) for (const options of caps) for (const arrives of ['never', 'before the player confirms', 'after the player confirms']) {
  test(`a request that had not arrived is sent only once confirmed, and paid once (${steps} steps, ${capName(options)}; it arrives ${arrives})`, async () => {
    const p = platform();
    const [A, a] = await p.begin();
    const { run } = A.sdk.context;
    let lost = null;
    A.sdk.context.run = (...args) => { lost = args; return new Promise(() => {}); };
    void a.turn.run(Array(steps).fill(step[0]), options).catch(() => {});
    await until(() => lost, 'the request');
    A.close();
    // A closed batch turns the late request away.
    const land = () => { if (!lost[2].batch || !p.closed.has(lost[2].batch)) void run(...lost); };
    const b = await p.play(p.open());
    const checked = await b.turn.resume({ manual: true });
    assert.equal(checked.rows.at(-1).error, 'confirmation_required');
    assert.equal(p.ops.size, 1, 'nothing is sent before the player confirms');
    if (arrives.startsWith('before')) land();
    const sent = await b.turn.retry();
    if (arrives.startsWith('after')) land();
    await sleep(20);
    assert.ok(sent.rows.every((row) => row.status === 'applied'), JSON.stringify(sent.rows));
    assert.equal(b.state.value, 3 + 3 * steps);
    assert.equal(p.ops.size, 1 + steps, 'one call per step');
    assert.equal(b.locked, null);
  });
}

test('the confirmed request is the very same one; if it fails, the next try is a request of its own', async () => {
  const p = platform();
  const { fallback: _, ...resolve } = definition().steps.resolve;
  const def = definition({ steps: { resolve } });
  const [A, a] = await p.begin(def);
  let lost = null;
  A.sdk.context.run = (...args) => { lost = args; return new Promise(() => {}); };
  void a.turn.run(step).catch(() => {});
  await until(() => lost, 'the request');
  A.close();
  const B = p.open();
  const b = await p.play(B, def);
  await b.turn.resume({ manual: true });
  B.hang = true;
  const failing = b.turn.retry();
  await until(() => p.ops.size === 2, 'the request');
  assert.equal(p.last.opts.idempotencyKey, lost[2].idempotencyKey);
  assert.deepEqual(p.last.vars, lost[1]);
  p.last.settle(0, { status: 'failed', toolCall: null, reasonCode: 'upstream_error' });
  B.hang = false;
  const failed = await failing;
  assert.notEqual(failed.rows.at(-1).status, 'applied');
  const retried = await b.turn.retry();
  assert.equal(retried.rows.at(-1).status, 'applied', JSON.stringify(retried.rows));
  assert.equal(p.ops.size, 3, 'a new key, or the platform would answer with the failure again');
});

for (const charged of [0, 2]) test(`an answer whose call is not on the list is not asked for again and again (charged ${charged})`, async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const { call } = await p.running(A, a);
  A.close();
  call.settle(7, { charged });
  p.transcript.contexts.splice(-2); // another tab moved the stream to an earlier save
  const b = await p.play(p.open());
  assert.equal((await b.turn.resume({ manual: true })).rows.at(-1).error, 'confirmation_required');
  assert.equal((await b.turn.retry()).rows.at(-1).status, 'unknown');
  assert.equal(p.ops.size, 2, 'the same request, answered as before');
  // Also after a reload: that it was answered is on record.
  const c = await p.play(p.open());
  const checked = (await c.turn.resume({ manual: true })).rows.at(-1);
  assert.deepEqual([checked.status, checked.error, checked.charged],
    charged ? ['failed', 'discarded', 2] : ['stopped', 'confirmation_required', null]);
  assert.equal(p.ops.size, 2);
  assert.deepEqual(rows(await c.turn.retry()), applied);
  assert.deepEqual([p.ops.size, c.state.value, c.locked], [3, 6, null]);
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

test('two tabs that take the same turn back go on as two lines: neither takes the other\'s later call for its own', async () => {
  const p = platform();
  const [O, o] = await p.begin();
  const { call } = await p.running(O, o);
  O.close();
  const [A, B] = [p.open(), p.open()];
  const [a, b] = [await p.play(A), await p.play(B)];
  call.settle(7);
  await a.turn.resume({ manual: true });
  await b.turn.resume({ manual: true });
  assert.deepEqual([a.state.value, b.state.value], [10, 10]);
  await a.turn.run(step);
  const mine = p.last.vars.hg.execution;
  await b.turn.run(step).catch(() => {});
  const others = [...p.ops.values()].slice(3).map((op) => op.vars.hg.execution);
  assert.ok(!others.includes(mine));
  assert.notEqual(mine, call.vars.hg.execution);
});

for (const [name, code, message, sent] of [
  ['too many keys', 'INVALID_ARGS', 'too many save keys', false],
  ['no space left', 'INVALID_ARGS', 'save quota exceeded', false],
  ['full, as the website says it', 'INVALID_ARGS', 'saves are full: 10 keys or 1 MB in total', false],
  ['the value is too large', 'INVALID_ARGS', 'save value is too large', true],
  ['the key is not valid', 'INVALID_ARGS', 'save key is not valid', true],
  ['no message', 'INVALID_ARGS', '', true],
  ['an older platform', 'NETWORK', 'NETWORK', true],
  ['too many writes', 'RATE_LIMITED', '', true],
  ['a timeout', 'TIMEOUT', '', true],
  ['no code', undefined, 'boom', true],
]) test(`the first paid call is ${sent ? 'sent' : 'held back, uncharged,'} when the store refuses its record: ${name}`, async () => {
  const p = platform({ own: 5 });
  const A = p.open();
  const a = await p.play(A);
  a.save.startNew();
  let refusals = 0;
  A.fail = (key) => (key === 'hg-live' && refusals++ === 0 ? storeError(code, message) : null);
  if (sent) assert.deepEqual(rows(await a.turn.run(step)), applied);
  else {
    const error = await a.turn.run(step).then(() => null, (thrown) => thrown);
    assert.deepEqual([error?.code, error?.sent, error?.charged], ['slots_full', false, 0]);
    assert.equal(p.sends, 0);
    assert.deepEqual(rows(await a.turn.run(step)), applied, 'the same page goes on once there is room');
  }
  assert.ok(refusals > 0);
  assert.equal(a.state.value, 3);
  assert.equal(a.locked, null);
});

test('every way to write failing does not stop a game that has a slot', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  A.fail = offline;
  assert.deepEqual(rows(await a.turn.run(step)), applied);
  assert.equal(a.state.value, 6);
});

test('the reserved key gives way to the tenth save, and comes back when that save fails', async () => {
  const p = platform({ own: 8 });
  const [A, a] = await p.begin();
  assert.deepEqual(p.keys(), ['hg-live', 'hg-s0']);
  assert.equal(a.slots.usage().freeSlots, 1, 'the reserved key counts as free');
  A.fail = (key) => (key === 'hg-s1' ? offline() : null);
  assert.equal(await codeOf(a.slots.saveAs('hg-s1')), 'NETWORK');
  assert.deepEqual(p.keys(), ['hg-live', 'hg-s0']);
  A.fail = null;
  await a.slots.saveAs('hg-s1');
  assert.deepEqual(p.keys(), ['hg-s0', 'hg-s1']);
  assert.equal(a.slots.usage().freeSlots, 0);
  assert.deepEqual(rows(await a.turn.run(step)), applied);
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

// A turn whose record never reached the store, answered after the page died: the next page
// finds a paid call it cannot explain and locks.
async function locked(p, begun) {
  const [A, a] = begun ?? await p.begin();
  A.fail = offline;
  const { call } = await p.running(A, a);
  call.settle(7);
  await sleep(20);
  const B = p.open();
  const b = await p.play(B);
  await b.turn.run(step).catch(() => {});
  assert.equal(b.locked, 'newer_progress');
  return [B, b];
}

for (const [name, own] of [['', 0], [', noted in the slot when no key is free', 9]]) {
  test(`game.slots.leave: a locked game goes on from its save after a reload${name}`, async () => {
    const p = platform({ own });
    const [, b] = await locked(p);
    const paid = p.ops.size;
    assert.equal(await b.slots.leave(), true);
    const c = await p.play(p.open());
    assert.equal(c.state.value, 3);
    assert.equal(p.ops.size, paid, 'giving up sends nothing');
    assert.deepEqual(rows(await c.turn.run(step)), applied);
    await c.save.checkpoint();
    const d = await p.play(p.open());
    assert.deepEqual([d.state.value, d.locked], [6, null]);
    assert.deepEqual(rows(await d.turn.run(step)), applied);
  });

  test(`game.slots.leave does not undo what another tab plays after the press${name}`, async () => {
    const p = platform({ own });
    const [, b] = await locked(p);
    await b.slots.leave();
    const c = await p.play(p.open());
    await c.turn.run(step);
    await c.save.checkpoint();
    const d = await p.play(p.open());
    assert.deepEqual([d.state.value, d.locked], [6, null]);
    assert.deepEqual(rows(await d.turn.run(step)), applied);
    assert.equal(d.state.value, 9);
  });
}

test('a call that never settles can be given up; its late answer changes nothing', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  A.fail = offline;
  const { call } = await p.running(A, a);
  const b = await p.play(p.open());
  await b.turn.run(step).catch(() => {});
  await b.slots.leave();
  const c = await p.play(p.open());
  assert.deepEqual(rows(await c.turn.run(step)), applied);
  call.settle(50);
  assert.deepEqual(rows(await c.turn.run(step)), applied);
  assert.deepEqual([c.state.value, c.locked], [9, null]);
});

test('a page hidden since it opened is reloaded before it may note a give-up in the slot', async (t) => {
  const listeners = {};
  globalThis.document = { visibilityState: 'visible', addEventListener: (name, fn) => { listeners[name] = fn; }, removeEventListener() {} };
  t.after(() => { delete globalThis.document; });
  const p = platform({ own: 9 });
  const [, b] = await locked(p);
  for (const state of ['hidden', 'visible']) { globalThis.document.visibilityState = state; listeners.visibilitychange(); }
  assert.equal(await codeOf(b.slots.leave()), 'reload_first');
  const c = await p.play(p.open());
  await c.turn.run(step).catch(() => {});
  assert.equal(await c.slots.leave(), true);
  assert.deepEqual(rows(await (await p.play(p.open())).turn.run(step)), applied);
});

test('a give-up that could not be written can be pressed again', async () => {
  const p = platform({ own: 9 });
  const [B, b] = await locked(p);
  B.fail = offline;
  assert.equal(await codeOf(b.slots.leave()), 'NETWORK');
  B.fail = null;
  assert.equal(await b.slots.leave(), true);
  assert.deepEqual(rows(await (await p.play(p.open())).turn.run(step)), applied);
});

test('a game that runs a turn cannot be given up', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const { call, result } = await p.running(A, a);
  assert.equal(await codeOf(a.slots.leave()), 'BUSY');
  call.settle(3);
  assert.deepEqual(rows(await result), applied);
});

// Conversation A's first capped turn is on its way: its slot holds the journal.
async function onlyCopy() {
  const p = platform({ own: 7 });
  const A = p.open();
  const a = await p.play(A);
  a.save.startNew();
  const { call } = await p.running(A, a, { maxCharge: 50 });
  assert.deepEqual(p.keys(), ['hg-live', 'hg-s0']);
  for (let i = 0; p.disk.size < 10; i++) p.disk.set(`more-${i}`, 'x');
  const q = platform({ disk: p.disk, id: 'other' });
  const save = async () => {
    const b = await q.play(q.open());
    b.save.startNew();
    return codeOf(b.turn.run(step).then(() => b.save.checkpoint()));
  };
  return { p, A, call, save };
}

test('a capped first turn is not pushed out by another conversation\'s save, which takes the reserved key', async () => {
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
  const left = () => expandValue(p.disk.get('hg-live')).rows;
  await a.turn.run(step);
  await a.save.checkpoint();
  assert.deepEqual(left(), {});
  await a.turn.run(step);
  A.close();
  await sleep(50);
  assert.deepEqual(left(), {});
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

test('the record leaves writes for the saves: with 48 of a minute used, a turn goes out at once without one', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  let writes = 0;
  const { set } = A.sdk.save;
  A.sdk.save.set = (...args) => { writes++; return set(...args); };
  const { run } = A.sdk.context;
  const recorded = [];
  A.sdk.context.run = (...args) => {
    recorded.push(JSON.stringify(expandValue(p.disk.get('hg-live')) ?? null).includes(args[2].idempotencyKey));
    return run(...args);
  };
  await a.turn.run(step);
  while (writes < 48) { a.dispatch('move', { by: 1 }); await a.save.checkpoint(); }
  const before = a.state.value;
  const from = realNow();
  assert.deepEqual(rows(await a.turn.run(step)), applied);
  await a.save.checkpoint();
  assert.deepEqual(recorded, [true, false]);
  assert.ok(realNow() - from < 5_000, 'nothing waited for the minute to pass');
  assert.equal(p.saved(), before + 3);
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

test('every write counts: turns and saves in quick succession stay within what the platform takes in a minute', async (t) => {
  const p = platform();
  const [A, a] = await p.begin();
  t.after(() => A.close());
  let writes = 5; // begin(): a record, the turn, the freed record, a checkpoint
  const { set } = A.sdk.save;
  A.sdk.save.set = (...args) => { writes++; return set(...args); };
  for (let i = 0; i < 40; i++) {
    const work = a.turn.run(step).then(() => a.save.checkpoint()).then(() => 'done', () => 'done');
    if (await Promise.race([work, sleep(300)]) !== 'done') break;
  }
  assert.ok(writes > 48 && writes <= 64, `${writes} writes`);
});

// The store at its byte limit. Another tab or the card fills it after this page has opened.
const MB = 1024 * 1024;
const fill = (p, left) => p.disk.set('own', 'x'.repeat(p.free() - left - 2));

for (const options of caps) for (const left of [300, 1200, 3500]) {
  test(`${left} bytes left when the first turn is sent, ${capName(options)}: never locked, never paid twice, and the game goes on once there is room`, async () => {
    const p = platform({ total: MB });
    const A = p.open();
    const a = await p.play(A);
    a.save.startNew();
    fill(p, left);
    const first = await a.turn.run(step, options).then(() => null, (error) => error);
    // A call that went out before the store filled up is never reported as one that did not.
    if (p.sends) assert.notEqual(first?.sent, false);
    else assert.deepEqual([first.code, first.sent, first.charged], ['slots_full', false, 0]);
    die(A);
    p.disk.delete('own');
    let game = await p.play(p.open());
    if (game.turn.pending()) await game.turn.resume({ manual: true });
    else await game.turn.run(step);
    if (game.locked) {
      await game.slots.leave();
      game = await p.play(p.open());
    }
    const paid = p.ops.size;
    assert.deepEqual(rows(await game.turn.run(step)), applied);
    assert.equal(p.ops.size, paid + 1);
    assert.equal(game.locked, null);
  });
}

test('a record leaves 64 KB to the saves: with less, the turn is sent without one', async () => {
  const p = platform({ total: MB });
  await p.begin();
  fill(p, 60 * 1024);
  const A = p.open();
  const a = await p.play(A);
  const { result, call } = await p.running(A, a);
  assert.deepEqual(expandValue(p.disk.get('hg-live')).rows, {});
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

test('ten saves and a locked game: the way out deletes none of them', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  for (let i = 1; i < 10; i++) await a.slots.saveAs(`hg-s${i}`);
  const [, b] = await locked(p, [A, a]);
  assert.equal(await b.slots.leave(), true);
  const c = await p.play(p.open());
  assert.deepEqual(rows(await c.turn.run(step)), applied);
  await c.save.checkpoint();
  assert.equal(p.keys().length, 10);
  for (let i = 1; i < 10; i++) assert.equal(p.saved(`hg-s${i}`), 3);
});

test('a call that cannot be asked for again (the language changed) stays pending, and can be given up', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const { call } = await p.running(A, a);
  A.close();
  // The platform answers the same key with other words in it with BUSY, for as long as it runs.
  const reopen = async () => {
    const tab = p.open();
    const { run } = tab.sdk.context;
    tab.sdk.context.run = (context, vars, opts) => (opts.idempotencyKey === call.opts.idempotencyKey
      ? Promise.reject(storeError('BUSY', 'busy')) : run(context, vars, opts));
    return p.play(tab);
  };
  let game = await reopen();
  for (let i = 0; i < 2; i++) assert.equal((await game.turn.resume({ manual: true })).rows.at(-1).status, 'unknown');
  assert.equal(p.ops.size, 2, 'nothing is sent a second time');
  assert.equal(await game.slots.leave(), true);
  game = await reopen();
  assert.equal(game.turn.pending(), null);
  assert.deepEqual(rows(await game.turn.run(step)), applied);
  call.settle(50);
  assert.deepEqual(rows(await game.turn.run(step)), applied);
  assert.deepEqual([game.state.value, game.locked], [9, null]);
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

test('giving up moves the stream before the next call, not when the page opens', async () => {
  const p = streamPlatform();
  const [, b] = await locked(p);
  await b.slots.leave();
  const before = p.host.stats.restores;
  const c = await p.play(p.open());
  assert.equal(p.host.stats.restores, before, 'opening the page stops no call');
  assert.deepEqual(rows(await c.turn.run(step)), applied);
  assert.equal(p.host.stats.restores, before + 1);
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
  let sent = false;
  A.sdk.context.list = ((list) => async (...args) => {
    const out = await list(...args);
    if (!sent) { sent = true; await p.running(B, b); }
    return out;
  })(A.sdk.context.list);
  await a.slots.load('hg-s3');
  assert.equal(sent, true);
  assert.equal(p.host.stats.restores, before + 1);
});

test('known limitation: a request sent again after confirming reads what another tab wrote to the stream since', async () => {
  const p = streamPlatform();
  const [A, a] = await p.begin();
  let lost = false;
  A.sdk.context.run = () => { lost = true; return new Promise(() => {}); };
  void a.turn.run(step).catch(() => {});
  await until(() => lost, 'the request');
  A.close();
  const B = p.open();
  await B.sdk.channel.append([{ kind: 'speech', audience: ['public'], speaker: 'gm', text: 'from another tab' }]);
  const c = await p.play(p.open());
  await c.turn.resume({ manual: true });
  assert.deepEqual(rows(await c.turn.retry()), applied);
  assert.equal(p.ops.size, 2);
  assert.match(JSON.stringify(p.host.seen(seat)), /from another tab/);
});

test('known limitation: a card that takes all ten keys leaves a game with nowhere to be saved', async () => {
  const p = platform({ own: 10 });
  const a = await p.play(p.open());
  a.save.startNew();
  assert.equal(await codeOf(a.turn.run(step)), 'slots_full');
  assert.equal(p.sends, 0);
});
