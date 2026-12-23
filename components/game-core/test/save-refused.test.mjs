// The store refuses the save of a turn that has already played: the platform is out of room, the
// value is too large, or it does not answer. The answer is paid for and known, so the turn counts:
// the game keeps it, says it is not saved yet, and saves it once the store takes it again.
import assert from 'node:assert/strict';
import test from 'node:test';
import { definition } from '../conformance/fixture.mjs';
import { noise } from './stored-noise.mjs';
import { createChannelHost, withChannel } from './support/channel-sdk.mjs';
import { codeOf, die, platform, rows, sleep, step, until } from './support/tabs.mjs';

const refusal = (code, message) => () => Object.assign(new Error(message), { code });
const refusals = {
  'too large': refusal('INVALID_ARGS', 'save value is too large'),
  full: refusal('INVALID_ARGS', 'saves are full: 10 keys or 1 MB in total'),
  'refused without a reason': refusal('HOST_DENIED', 'refused'),
  offline: refusal('NETWORK', 'no answer'),
};
const applied = ['applied', null, 2];
const plan = (n) => Array(n).fill(step[0]);
const seatVotes = (n) => Array(n).fill(applied);

// Refuses the writes of the slot (and of the record of a turn on its way, when live is false).
function refuse(tab, make, { live = true } = {}) {
  const gate = { on: true, tries: 0 };
  tab.fail = (key) => {
    if (!gate.on || !(key.startsWith('hg-s') || (!live && key === 'hg-live'))) return null;
    gate.tries += 1;
    return make();
  };
  return gate;
}

// A turn of n steps whose page went away while the call after `done` answers was on its way.
async function takenBack(p, make, { steps = 1, done = 0, live = true } = {}) {
  const [A, a] = await p.begin();
  A.hang = true;
  void a.turn.run(plan(steps)).catch(() => {});
  for (let i = 0; i <= done; i++) {
    await until(() => p.sends === 2 + i, `call ${i + 1}`);
    await sleep(10);
    if (i < done) p.last.settle(3);
  }
  A.close();
  p.last.settle(7);
  const tab = p.open();
  const gate = refuse(tab, make, { live });
  const game = await p.play(tab);
  return { tab, gate, game, value: 3 + 3 * done + 7 };
}

async function reopened(p) {
  const game = await p.play(p.open());
  if (game.turn.pending()) await game.turn.resume({ manual: true });
  return game;
}

for (const [name, make] of Object.entries(refusals)) {
  for (const [steps, done] of [[1, 0], [2, 1], [5, 2], [8, 0], [8, 7]]) {
    test(`${steps} seats, ${done} answered, the next one taken back while the store is ${name}: it counts, once, and is saved later`, async () => {
      const p = platform();
      const { gate, game, value, tab } = await takenBack(p, make, { steps, done });
      const failed = [];
      game.on('save:failed', (e) => failed.push(e));
      const seen = [];
      game.on('state:change', () => seen.push(game.state.value));
      const out = await game.turn.resume({ manual: true });
      assert.deepEqual(rows(out).slice(0, done + 1), seatVotes(done + 1));
      assert.equal(game.state.value, value);
      assert.equal(game.turn.pending(), null, 'nothing is left to check');
      assert.equal(game.save.failure().code, make().code);
      assert.equal(game.save.failure().full, name === 'full', 'deleting a save helps');
      assert.ok(failed.length >= 1);
      seen.length = 0;
      for (let i = 0; i < 3; i++) assert.equal(await game.turn.resume({ manual: true }), null);
      assert.ok(seen.every((v) => v >= value), `never goes back: ${seen}`);
      assert.equal(game.state.value, value);
      const sends = p.ops.size;
      gate.on = false;
      assert.deepEqual(await game.save.retry(), { ok: true });
      assert.equal(game.save.failure(), null);
      tab.close();
      const c = await reopened(p);
      assert.deepEqual([c.state.value, c.locked, p.ops.size], [value, null, sends]);
    });
  }

  test(`the player's own move after it stays, and is in the save that gets through (${name})`, async () => {
    const p = platform();
    const { gate, game, tab } = await takenBack(p, make);
    await game.turn.resume({ manual: true });
    assert.equal(game.dispatch('move', { by: 100 }).ok, true);
    await sleep(20);
    await game.turn.resume({ manual: true });
    assert.equal(game.state.value, 110);
    gate.on = false;
    assert.equal((await game.save.retry()).ok, true);
    tab.close();
    assert.equal((await reopened(p)).state.value, 110);
  });

  for (const end of ['close', 'die']) test(`played on while the store is ${name}, then the page goes away (${end}): every paid answer is there`, async () => {
    const p = platform();
    const { game, tab } = await takenBack(p, make);
    await game.turn.resume({ manual: true });
    for (let i = 0; i < 3; i++) assert.deepEqual(rows(await game.turn.run(plan(2))), seatVotes(2));
    assert.equal(game.state.value, 28);
    if (end === 'close') tab.close(); else die(tab);
    const c = await reopened(p);
    assert.deepEqual([c.state.value, c.locked, p.ops.size], [28, null, 8]);
  });

  test(`nothing at all can be written (${name}): the next step is not sent, and nothing is lost`, async () => {
    const p = platform();
    const { gate, game, tab } = await takenBack(p, make, { live: false });
    await game.turn.resume({ manual: true });
    for (let i = 0; i < 2; i++) {
      const error = await game.turn.run(step).then(() => null, (e) => e);
      assert.deepEqual([error?.code, error?.sent, error?.charged], [make().code, false, 0]);
    }
    assert.equal(p.ops.size, 2, 'nothing was sent');
    const other = await reopened(p);
    assert.deepEqual([other.state.value, other.locked], [10, null]);
    gate.on = false;
    assert.deepEqual(rows(await game.turn.run(step)), [applied]);
    assert.equal(game.save.failure(), null);
    tab.close();
    assert.deepEqual([(await reopened(p)).locked, p.ops.size], [null, 3]);
  });

  test(`a turn sent in the usual way while the store is ${name}: it counts, says so, and is saved by itself`, async () => {
    const p = platform();
    const [A, a] = await p.begin();
    const gate = refuse(A, make);
    assert.deepEqual(rows(await a.turn.run(step)), [applied]);
    await until(() => a.save.failure(), 'the failed save');
    const recovered = new Promise((resolve) => a.on('save:recovered', resolve));
    gate.on = false;
    await recovered;
    assert.equal(a.save.failure(), null);
    die(A);
    assert.equal((await p.play(p.open())).state.value, 6);
  });
}

test('the platform says it is full and nothing can be written: no more paid turns on top of an unsaved one', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const gate = refuse(A, refusals.full, { live: false });
  assert.deepEqual(rows(await a.turn.run(step)), [applied]);
  await until(() => a.save.failure(), 'the failed save');
  assert.equal(await codeOf(a.turn.run(step)), 'INVALID_ARGS');
  assert.equal(p.ops.size, 2);
  gate.on = false;
  assert.deepEqual(rows(await a.turn.run(step)), [applied]);
  assert.equal(a.state.value, 9);
});

test('a dropped connection does not keep the player from playing on, as before', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  refuse(A, refusals.offline, { live: false });
  await a.turn.run(step);
  await until(() => a.save.failure(), 'the failed save');
  assert.deepEqual(rows(await a.turn.run(step)), [applied]);
});

test('no copy and no other game replaces one the store still has as on its way: the reason is the store\'s', async () => {
  const p = platform();
  const { gate, game } = await takenBack(p, refusals.full);
  await game.turn.resume({ manual: true });
  assert.equal(await codeOf(game.slots.saveAs()), 'INVALID_ARGS');
  assert.equal(await codeOf(game.slots.startNew()), 'INVALID_ARGS');
  assert.equal(game.save.startNew(), false);
  assert.equal((await game.save.checkpoint()).ok, false);
  assert.equal(game.state.value, 10);
  gate.on = false;
  await game.slots.saveAs();
  await game.slots.startNew();
  assert.deepEqual([game.state.value, game.save.failure(), game.turn.pending()], [0, null, null]);
  assert.deepEqual(rows(await game.turn.run(step)), [applied]);
});

test('deleting a save makes room: the unsaved turn is saved right away', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const key = await a.slots.saveAs();
  let full = true;
  const { remove } = A.sdk.save;
  A.sdk.save.remove = async (k) => { await remove(k); if (k === key) full = false; };
  A.fail = (k) => (full && k === 'hg-s0' ? refusals.full() : null);
  await a.turn.run(step);
  await until(() => a.save.failure(), 'the failed save');
  await a.slots.remove(key);
  assert.equal(a.save.failure(), null);
  die(A);
  assert.equal((await p.play(p.open())).state.value, 6);
});

test('a later answer that cannot be saved either and is still unknown is checked first, and nothing is lost', async () => {
  const p = platform();
  const { gate, game, tab } = await takenBack(p, refusals.full);
  await game.turn.resume({ manual: true });
  const { run } = tab.sdk.context;
  let lose = true;
  tab.sdk.context.run = async (...args) => {
    const out = run(...args);
    if (lose) { lose = false; throw refusals.offline(); }
    return out;
  };
  const { list } = tab.sdk.context;
  tab.sdk.context.list = async (...args) => { if (!lose && gate.on) throw refusals.offline(); return list(...args); };
  const out = await game.turn.run(step);
  assert.equal(out.rows.at(-1).status, 'unknown');
  assert.ok(game.turn.pending());
  gate.on = false;
  await game.turn.resume({ manual: true });
  assert.deepEqual([game.state.value, game.turn.pending(), game.save.failure()], [13, null, null]);
  tab.close();
  const c = await reopened(p);
  assert.deepEqual([c.state.value, c.locked, p.ops.size], [13, null, 3]);
});

function hideable(t) {
  const listeners = new Map();
  const before = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { visibilityState: 'visible',
    addEventListener: (type, f) => listeners.set(type, f), removeEventListener() {} } });
  t.after(() => { if (before) Object.defineProperty(globalThis, 'document', before); else delete globalThis.document; });
  return () => { globalThis.document.visibilityState = 'hidden'; listeners.get('visibilitychange')(); };
}

test('the page is hidden and shown again: the unsaved turn is still kept here', async (t) => {
  const hide = hideable(t);
  const p = platform();
  const { gate, game, tab } = await takenBack(p, refusals.full);
  await game.turn.resume({ manual: true });
  hide();
  await sleep(20);
  assert.ok(game.save.failure());
  gate.on = false;
  assert.equal((await game.save.retry()).ok, true);
  die(tab);
  assert.equal((await reopened(p)).state.value, 10);
});

test('the page is hidden while the store refuses: the turn, and a move made since, are saved by themselves later', async (t) => {
  const hide = hideable(t);
  const p = platform();
  const { gate, game, tab } = await takenBack(p, refusals.full);
  await game.turn.resume({ manual: true });
  game.dispatch('move', { by: 100 });
  hide();
  await sleep(20);
  gate.on = false;
  await until(() => !game.save.failure(), 'the save');
  die(tab);
  assert.equal((await reopened(p)).state.value, 110);
});

test('each refusal is told with how many there have been', async () => {
  const p = platform();
  const { game } = await takenBack(p, refusals.offline);
  const tries = [];
  game.on('save:failed', (e) => tries.push(e.tries));
  await game.turn.resume({ manual: true });
  await game.save.retry();
  await game.save.retry();
  assert.deepEqual(tries, [1, 2, 3]);
  assert.equal(game.save.failure().tries, 3);
});

test('the record can no longer be written between two seats: the second stops, and is tried again alone', async () => {
  const p = platform();
  const { game, tab } = await takenBack(p, refusals.full);
  await game.turn.resume({ manual: true });
  tab.fail = (key) => (key.startsWith('hg-s') || p.ops.size > 2 ? refusals.full() : null);
  assert.deepEqual(rows(await game.turn.run(plan(2))), [applied, ['stopped', 'save_over_budget', 0]]);
  assert.equal(game.turn.pending(), null);
  assert.deepEqual([game.turn.retryable()?.steps?.length, game.turn.retryable()?.error], [1, 'save_over_budget']);
  tab.fail = null;
  assert.deepEqual(rows(await game.turn.retry()), [applied]);
  assert.deepEqual([game.state.value, p.ops.size, game.save.failure()], [16, 4, null]);
});

test('a checkpoint the card asks for saves the unsaved turn, also when the first try is refused once more', async () => {
  for (const held of [true, false]) {
    const p = platform();
    let tab, game, gate;
    if (held) { ({ tab, game, gate } = await takenBack(p, refusals.offline)); await game.turn.resume({ manual: true }); } else {
      [tab, game] = await p.begin();
      gate = refuse(tab, refusals.offline);
      await game.turn.run(step);
      await until(() => game.save.failure(), 'the failed save');
    }
    const { value } = game.state;
    const { fail } = tab;
    let once = true;
    tab.fail = (key) => { if (once && key === 'hg-s0') { once = false; return refusals.offline(); } return null; };
    const first = await game.save.checkpoint();
    if (held) { assert.equal(first.ok, false); tab.fail = fail; gate.on = false; assert.equal((await game.save.checkpoint()).ok, true); } else assert.equal(first.ok, true);
    assert.equal(game.save.failure(), null, `held ${held}`);
    die(tab);
    const c = await p.play(p.open());
    assert.deepEqual([c.state.value, c.turn.pending(), c.locked], [value, null, null]);
  }
});

test('a turn that has to be stored before it is sent is refused: the one before it is still saved by itself', async () => {
  const p = platform();
  const { gate, game, tab } = await takenBack(p, refusals.offline, { live: false });
  await game.turn.resume({ manual: true });
  await game.turn.run(step, { maxCharge: 50 }).catch(() => {});
  assert.equal(p.ops.size, 2);
  gate.on = false;
  await until(() => !game.save.failure(), 'the save');
  die(tab);
  assert.equal((await reopened(p)).state.value, 10);
});

test('the answer no longer fits the room the card has: it counts, and is saved once it fits', async () => {
  const p = platform({ total: 60_000 });
  const [A, a] = await p.begin();
  A.hang = true;
  const result = a.turn.run(step);
  await until(() => p.sends === 2, 'the call');
  await sleep(20);
  // The card fills the store with a key of its own meanwhile.
  await A.sdk.save.set('own', 'x'.repeat(p.free() - 20));
  p.last.settle(3);
  assert.deepEqual(rows(await result), [applied]);
  await until(() => a.save.failure(), 'the refusal');
  assert.deepEqual([a.state.value, a.turn.pending(), a.save.failure().full], [6, null, true]);
  await A.sdk.save.remove('own');
  assert.equal((await a.save.retry()).ok, true);
  die(A);
  assert.equal((await reopened(p)).state.value, 6);
});

test('trying to save while the next turn is out writes nothing: that turn\'s record stands for both', async () => {
  const p = platform();
  const { gate, game, tab } = await takenBack(p, refusals.full);
  await game.turn.resume({ manual: true });
  await p.running(tab, game);
  gate.on = false;
  let writes = 0;
  tab.fail = () => { writes += 1; return null; };
  assert.deepEqual(await game.save.retry(), { ok: false });
  assert.equal(writes, 0);
  die(tab);
  p.last.settle(4);
  const c = await reopened(p);
  assert.deepEqual([c.state.value, c.locked, p.ops.size], [14, null, 3]);
});

test('a later answer is unknown: saving the turn before does not write over the record of it', async () => {
  const p = platform();
  const { gate, game, tab } = await takenBack(p, refusals.full);
  await game.turn.resume({ manual: true });
  const { run, list } = tab.sdk.context;
  tab.sdk.context.run = async (...args) => {
    run(...args);
    tab.sdk.context.list = async () => { throw refusals.offline(); };
    throw refusals.offline();
  };
  assert.equal((await game.turn.run(step)).rows.at(-1).status, 'unknown');
  tab.sdk.context.list = list;
  gate.on = false;
  assert.deepEqual(await game.save.retry(), { ok: false });
  await sleep(2600);
  die(tab);
  const c = await reopened(p);
  assert.deepEqual([c.state.value, c.locked, p.ops.size], [13, null, 3]);
});

test('the player gives up a later answer that is unknown: the turn before it is still saved', async () => {
  const p = platform();
  const { gate, game, tab } = await takenBack(p, refusals.full, { live: false });
  await game.turn.resume({ manual: true });
  gate.on = false;
  const { fail } = tab;
  tab.fail = (key) => (key === 'hg-live' ? null : refusals.full());
  const { run, list } = tab.sdk.context;
  tab.sdk.context.run = async (...args) => {
    run(...args);
    tab.sdk.context.list = async () => { throw refusals.offline(); };
    throw refusals.offline();
  };
  assert.equal((await game.turn.run(step)).rows.at(-1).status, 'unknown');
  tab.sdk.context.list = list;
  tab.sdk.context.run = run;
  tab.fail = fail;
  await game.turn.cancel();
  assert.equal((await game.save.retry()).ok, true);
  assert.equal(game.state.value, 10);
  assert.equal(game.save.failure(), null);
});

test('another conversation is opened while the record of the next call is written: nothing is sent', async () => {
  const p = platform();
  const { game, tab } = await takenBack(p, refusals.full);
  await game.turn.resume({ manual: true });
  const { set } = tab.sdk.save;
  let release;
  tab.sdk.save.set = async (key, value) => { if (key === 'hg-live') await new Promise((resolve) => { release = resolve; }); return set(key, value); };
  const run = codeOf(game.turn.run(step));
  await until(() => release, 'the record');
  tab.f.emit('conversation:switch', { conversationId: 'other' });
  release();
  assert.ok(await run);
  assert.equal(p.ops.size, 2);
});

for (const cap of [0, 50]) for (const steps of [1, 3]) for (const live of [true, false]) {
  test(`the store starts to refuse at any write of a turn (${steps} seats, ${cap ? 'capped' : 'free'}${live ? '' : ', nothing can be written'}): no answer is lost or paid twice`, async () => {
    let points = 0;
    for (let nth = 1; nth < 20; nth++) {
      const p = platform();
      const [A, a] = await p.begin();
      let writes = 0;
      let on = false;
      A.fail = (key) => {
        if (!key.startsWith('hg-s') && (live || key !== 'hg-live')) return null;
        if (++writes === nth) { on = true; points++; }
        return on ? refusals.full() : null;
      };
      const paid = () => p.ops.size - 1;
      await a.turn.run(plan(steps), cap ? { maxCharge: cap } : undefined).catch(() => {});
      const at = `refused from write ${nth}`;
      if (a.turn.pending()) await a.turn.resume({ manual: true }).catch(() => {});
      assert.equal(a.state.value, 3 + 3 * paid(), `${at}: every paid answer counts`);
      await a.save.checkpoint().catch(() => {});
      if (!on) break;
      assert.equal(a.state.value, 3 + 3 * paid(), at);
      A.fail = null;
      if (a.turn.pending()) await a.turn.resume({ manual: true });
      if (a.turn.retryable()) await a.turn.retry(cap ? { maxCharge: cap } : undefined);
      assert.deepEqual([a.turn.pending(), a.locked], [null, null], at);
      assert.equal((await a.save.retry()).ok, true, at);
      const { value } = a.state;
      assert.equal(value, 3 + 3 * paid(), at);
      const sent = p.ops.size;
      A.close();
      const c = await reopened(p);
      assert.deepEqual([c.state.value, c.locked, p.ops.size], [value, null, sent], at);
    }
    assert.ok(points >= 1, `${points} points`);
  });
}

test('the store takes writes again: the next turn saves the one before it before it is sent', async () => {
  const p = platform();
  const { gate, game, tab } = await takenBack(p, refusals.full);
  await game.turn.resume({ manual: true });
  gate.on = false;
  const { run } = tab.sdk.context;
  let unsaved;
  tab.sdk.context.run = (...args) => { unsaved = game.save.failure(); return run(...args); };
  await game.turn.run(step);
  assert.equal(unsaved, null);
});

test('the record of the next call is refused: the record of the turn before stays, and goes once that is saved', async () => {
  const p = platform();
  const { gate, game, tab } = await takenBack(p, refusals.full);
  await game.turn.resume({ manual: true });
  await game.turn.run(step);
  const { set } = tab.sdk.save;
  tab.sdk.save.set = async (key, value) => { if (gate.on) throw refusals.full(); return set(key, value); };
  const record = structuredClone(p.disk.get('hg-live'));
  assert.ok(record);
  assert.equal(await codeOf(game.turn.run(step)), 'INVALID_ARGS');
  assert.deepEqual(p.disk.get('hg-live'), record);
  const other = await reopened(p);
  assert.deepEqual([other.state.value, other.locked], [13, null]);
});

test('a later answer is still unknown when it is checked again, and cannot be saved: it stays to be checked', async () => {
  const p = platform();
  const { gate, game, tab } = await takenBack(p, refusals.full);
  await game.turn.resume({ manual: true });
  const { run } = tab.sdk.context;
  tab.hang = true;
  tab.sdk.context.run = async (...args) => { run(...args); throw refusals.offline(); };
  assert.equal((await game.turn.run(step)).rows.at(-1).status, 'unknown');
  for (let i = 0; i < 2; i++) {
    assert.equal((await game.turn.resume({ manual: true })).rows.at(-1).status, 'unknown');
    assert.ok(game.turn.pending(), `check ${i + 1}`);
  }
  tab.sdk.context.run = run;
  p.last.settle(3);
  gate.on = false;
  await game.turn.resume({ manual: true });
  assert.deepEqual([game.state.value, game.turn.pending(), game.save.failure(), p.ops.size], [13, null, null, 3]);
});

for (const [name, refuseCall] of Object.entries({
  'is refused for credits': (tab) => { tab.sdk.context.run = async () => { throw refusal('INSUFFICIENT', 'no credits')(); }; },
  'is stopped while its record is written': (tab, game) => { recordThen(tab, () => game.turn.stop()); },
  'is cancelled while its record is written': (tab, game) => { recordThen(tab, () => void game.turn.cancel()); },
})) for (const played of [0, 2]) test(`the next call ${name}, ${played} turns after the refused one: what the store had of them is not given up`, async () => {
  const p = platform();
  const { game, tab } = await takenBack(p, refusals.full);
  await game.turn.resume({ manual: true });
  for (let i = 0; i < played; i++) await game.turn.run(step);
  const sent = p.ops.size;
  refuseCall(tab, game);
  await game.turn.run(step).catch(() => {});
  await sleep(50);
  assert.equal(p.ops.size, sent);
  die(tab);
  const c = await p.play(p.open());
  // What is on record is the paid turn, not the call that was never sent.
  assert.deepEqual(rows(await c.turn.resume({ manual: true })), [applied]);
  assert.deepEqual([c.state.value, c.locked, c.turn.pending()], [10 + 3 * played, null, null]);
  assert.deepEqual(rows(await c.turn.run(step)), [applied]);
  assert.equal(p.ops.size, sent + 1);
});
function recordThen(tab, act) {
  const { set } = tab.sdk.save;
  tab.sdk.save.set = async (key, value) => { if (key === 'hg-live') act(); await sleep(5); return set(key, value); };
}

test('the next call is refused for credits after the seats were told of the unsaved turn: they are not told twice', async () => {
  const p = platform();
  const host = createChannelHost();
  const seat = { id: 'turn', history: { from: 'channel', select: { audience: ['public'] }, render: '{{speaker}}: {{text}}' } };
  const open = () => p.open({ wrap(sdk) {
    const wrapped = withChannel(sdk, { host, contexts: [seat] });
    const { run } = wrapped.context;
    wrapped.context.run = (id, vars, o) => (p.ops.has(o.idempotencyKey) ? sdk.context.run(id, vars, o) : run(id, vars, o));
    return wrapped;
  } });
  const def = definition();
  def.initial = (seed) => ({ seed, value: 0, lines: [] });
  const { apply } = def.commands.move;
  def.commands.move.apply = (state, args) => { state.lines.push(`move ${args.by}`); return apply(state, args); };
  def.channel = { outbox(state, after) {
    const fresh = state.lines.slice(after);
    return { through: state.lines.length, seqs: fresh.map((_, i) => after + i + 1),
      events: fresh.map((text) => ({ kind: 'speech', audience: ['public'], speaker: 'gm', text })) };
  } };
  const A = open();
  const a = await p.play(A, def);
  a.save.startNew();
  await a.turn.run(step);
  await a.save.checkpoint();
  const { call } = await p.running(A, a);
  die(A);
  call.settle(7);
  const B = open();
  refuse(B, refusals.full);
  const b = await p.play(B, def);
  await b.turn.resume({ manual: true });
  B.sdk.context.run = async () => { throw refusal('INSUFFICIENT', 'no credits')(); };
  await b.turn.run(step);
  await sleep(50);
  die(B);
  const c = await p.play(open(), def);
  assert.deepEqual(rows(await c.turn.resume({ manual: true })), [applied]);
  assert.deepEqual(rows(await c.turn.run(step)), [applied]);
  assert.deepEqual([c.state.value, host.stats.events, host.lastRun.input.match(/move 7/g)?.length], [13, 2, 1]);
});

test('a call refused after the unsaved turn was saved leaves no record behind', async () => {
  const p = platform();
  const { gate, game, tab } = await takenBack(p, refusals.full);
  await game.turn.resume({ manual: true });
  await game.turn.run(step);
  const { run } = tab.sdk.context;
  tab.sdk.context.run = async () => { gate.on = false; throw refusal('INSUFFICIENT', 'no credits')(); };
  await game.turn.run(step);
  assert.equal((await game.save.retry()).ok, true);
  await sleep(50);
  assert.deepEqual(p.keys(), ['hg-s0']);
  tab.sdk.context.run = run;
  assert.deepEqual(rows(await game.turn.run(step)), [applied]);
});

for (const taken of [true, false]) test(`the page is hidden with an unsaved turn and the save then ${taken ? 'gets through: it is over' : 'fails too: it is counted, and tried again by itself'}`, async (t) => {
  const hide = hideable(t);
  const p = platform();
  const [A, a] = await p.begin();
  const gate = refuse(A, refusals.full);
  await a.turn.run(step);
  await until(() => a.save.failure(), 'the failed save');
  let recovered = 0;
  a.on('save:recovered', () => recovered++);
  gate.on = !taken;
  hide();
  await sleep(50);
  if (taken) assert.deepEqual([a.save.failure(), recovered], [null, 1]);
  else assert.equal(a.save.failure().tries, 2);
  gate.on = false;
  await until(() => !a.save.failure(), 'the save');
  assert.equal(recovered, 1);
  die(A);
  assert.equal((await p.play(p.open())).state.value, 6);
});

test('the very first save is refused while the page is hidden: it is said, and saved later with the moves made since', async (t) => {
  const hide = hideable(t);
  const p = platform();
  const [A, a] = await p.begin();
  const gate = refuse(A, refusals.full);
  const failed = [];
  a.on('save:failed', (f) => failed.push(f.tries));
  await a.turn.run(step);
  assert.deepEqual(failed, [], 'not tried yet');
  hide();
  await sleep(50);
  assert.deepEqual([failed, a.save.failure()?.full], [[1], true]);
  gate.on = false;
  a.dispatch('move', { by: 100 });
  await until(() => !a.save.failure(), 'the save');
  die(A);
  assert.equal((await p.play(p.open())).state.value, 106);
});

for (const hidden of [true, false]) test(`the game itself moves while an unsaved turn is being written${hidden ? ' by a hidden page' : ''}: not saved until that move is`, async (t) => {
  const hide = hideable(t);
  const p = platform();
  const [A, a] = await p.begin();
  const gate = refuse(A, refusals.full);
  await a.turn.run(step);
  await until(() => a.save.failure(), 'the failed save');
  gate.on = false;
  const { set } = A.sdk.save;
  let writing = 0;
  A.sdk.save.set = async (key, value) => { writing++; await sleep(60); return set(key, value); };
  a.on('save:recovered', () => { A.fail = () => refusals.offline(); });
  if (hidden) hide(); else void a.save.retry();
  await until(() => writing, 'the write');
  a.dispatch('move', { by: 100 }, { source: 'system' });
  await until(() => !a.save.failure(), 'the save');
  die(A);
  assert.equal((await p.play(p.open())).state.value, 106);
});

// A move with a long text; the state keeps the text itself or only its length.
async function longMove({ keeps, slots = true }) {
  const def = definition();
  def.commands.vote = { description: 'Vote', schema: { type: 'object', properties: { text: { type: 'string' } } },
    apply(s, { text }) { s.vote = keeps ? text : text.length; return []; } };
  const p = platform();
  const A = p.open();
  const a = await p.play(A, def, { slots });
  a.save.startNew();
  await a.turn.run(step);
  await a.save.checkpoint();
  const refuses = refusals.full();
  A.fail = (key) => (key.startsWith('hg-') && key !== 'hg-live' && gate.on ? refuses : null);
  const gate = { on: true };
  await a.turn.run(step);
  await until(() => a.save.failure(), 'the failed save');
  const seen = { recovered: 0 };
  a.on('save:recovered', () => seen.recovered++);
  gate.on = false;
  a.dispatch('vote', { text: noise(85_000, 17) });
  await until(() => a.save.failure()?.code === 'save_over_budget', 'the write without the move');
  assert.deepEqual([seen.recovered, a.save.failure()?.code, a.save.failure()?.full], [0, 'save_over_budget', false]);
  return { p, a, seen, reopen: async () => { die(A); return p.play(p.open(), def); } };
}
for (const by of ['itself', 'the player']) test(`a move too large to go with its turn: it is not called saved until a checkpoint by ${by} holds it`, async () => {
  const { a, seen, reopen } = await longMove({ keeps: false });
  if (by === 'itself') await until(() => !a.save.failure(), 'the save');
  else assert.equal((await a.save.retry()).ok, true);
  assert.equal(seen.recovered, 1);
  const c = await reopen();
  assert.deepEqual([c.state.value, c.state.vote], [6, 85_000]);
});

for (const slots of [true, false]) test(`a move too large to go with its turn does not hold up the next step, ${slots ? 'with' : 'without'} slots`, async () => {
  const { p, a } = await longMove({ keeps: false, slots });
  assert.deepEqual(rows(await a.turn.run(step)), [applied]);
  assert.deepEqual([a.state.value, p.ops.size], [9, 3]);
  await until(() => !a.save.failure(), 'the save');
});

test('the page is hidden with a move too large to go with its turn: it is not called saved', async (t) => {
  const hide = hideable(t);
  const { a, seen } = await longMove({ keeps: true });
  hide();
  await sleep(50);
  assert.deepEqual([seen.recovered, a.save.failure()?.code], [0, 'save_over_budget']);
});

test('a move too large for any save: it is never called saved, and the turn before it is', async () => {
  const { a, seen, reopen } = await longMove({ keeps: true });
  assert.equal((await a.save.retry()).ok, false);
  assert.deepEqual([seen.recovered, a.save.failure()?.full], [0, false]);
  const c = await reopen();
  assert.deepEqual([c.state.value, c.state.vote, c.locked], [6, undefined, null]);
});

test('the platform said it is full, then the connection drops: still no paid turn on top of an unsaved one', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  refuse(A, refusals.full);
  await a.turn.run(step);
  await until(() => a.save.failure(), 'the failed save');
  A.fail = (key) => (key.startsWith('hg') ? refusals.offline() : null);
  const error = await a.turn.run(step).then(() => null, (e) => e);
  assert.deepEqual([error?.code, error?.sent, error?.charged, p.ops.size], ['NETWORK', false, 0, 2]);
});

test('the step says why its own record was refused', async () => {
  const p = platform();
  const { game, tab } = await takenBack(p, refusals.full);
  await game.turn.resume({ manual: true });
  tab.fail = (key) => (key === 'hg-live' ? refusals.offline() : key.startsWith('hg-s') ? refusals.full() : null);
  assert.equal(await codeOf(game.turn.run(step)), 'NETWORK');
});

test('deleting the saves of an older version makes room too', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  await A.sdk.save.set('hg-0', 'old save');
  A.fail = (key) => (key.startsWith('hg-s') && p.disk.has('hg-0') ? refusals.full() : null);
  await a.turn.run(step);
  await until(() => a.save.failure(), 'the failed save');
  await a.slots.remove('legacy');
  assert.equal(a.save.failure(), null);
});

// Known limitation, the same in 1.9.4: the move is only in this page's memory of that conversation.
test('known: the store keeps refusing and the player goes to another conversation and back: the paid turn is there, a move made after it is not', async () => {
  const p = platform({ id: 'A' });
  const { gate, game, tab } = await takenBack(p, refusals.full);
  await game.turn.resume({ manual: true });
  game.dispatch('move', { by: 100 });
  const chats = { A: { ...p.transcript }, B: { id: 'B', messages: [], contexts: [], revision: '1' } };
  const go = async (id) => { Object.assign(p.transcript, chats[id]); tab.f.emit('conversation:switch', { conversationId: id }); await sleep(100); };
  await go('B');
  await go('A');
  gate.on = false;
  await game.turn.resume({ manual: true });
  assert.deepEqual([game.state.value, game.locked, p.ops.size], [10, null, 2]);
});
