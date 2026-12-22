// The record of a turn on its way (hg-live): a page that goes away takes its answer back, never
// pays twice, never locks for good, and never writes over what another tab has saved.
import assert from 'node:assert/strict';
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

for (const options of caps) {
  test(`release condition: a turn sent from one tab leaves the paid turn another tab has just saved, ${capName(options)}`, async () => {
    const p = platform();
    await p.begin();
    const [A, B] = [p.open(), p.open()];
    const [a, b] = [await p.play(A), await p.play(B)];
    // B has read the call list; before it writes anything, A plays a paid turn and saves it.
    B.afterList = async () => {
      B.afterList = null;
      await a.turn.run(step, options);
      await a.save.checkpoint();
      assert.equal(p.saved(), 6);
    };
    await b.turn.run(step, options).catch(() => {});
    B.close();
    await sleep(50);
    assert.equal(p.saved(), 6, 'the paid turn is still in the slot');
    const again = await p.play(p.open());
    assert.ok(again.state.value >= 6, `reopened at ${again.state.value}`);
  });

  for (const own of [0, 8]) test(`a first call leaves the game another tab started and saved after this page opened, ${capName(options)}, the card holding ${own} keys`, async () => {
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
    void a.turn.run(step, options).catch(() => {});
    await until(() => p.sends === 2, 'both calls');
    await sleep(20);
    assert.equal(p.saved(), 3);
  });
}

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

// Conversation A's first capped turn is on its way: the record is all that is stored of it.
async function onlyCopy() {
  const p = platform({ own: 7 });
  const A = p.open();
  const a = await p.play(A);
  a.save.startNew();
  const { call } = await p.running(A, a, { maxCharge: 50 });
  assert.deepEqual(p.keys(), ['hg-live']);
  for (let i = 0; p.disk.size < 10; i++) p.disk.set(`more-${i}`, 'x');
  const q = platform({ disk: p.disk, id: 'other' });
  const save = async () => {
    const b = await q.play(q.open());
    b.save.startNew();
    return codeOf(b.turn.run(step));
  };
  return { p, A, call, save };
}

test('the only stored copy of a capped first turn is not pushed out by another conversation\'s save', async () => {
  const { p, A, call, save } = await onlyCopy();
  assert.equal(await save(), 'slots_full');
  die(A);
  call.settle(7);
  const c = await p.play(p.open());
  assert.deepEqual(rows(await c.turn.resume({ manual: true })), applied);
  assert.equal(c.state.value, 7);
});

test('after a day it gives way, so an abandoned turn never holds the last key for good', async () => {
  const { p, save } = await onlyCopy();
  skew += 25 * 60 * 60_000;
  assert.equal(await save(), null);
  assert.deepEqual(p.keys(), ['hg-s0']);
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
