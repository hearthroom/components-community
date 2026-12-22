// The way out of a locked game, or of a step that never gets an outcome, on the real game-core.
import assert from 'node:assert/strict';
import test from 'node:test';
import { definition } from '../../game-core/conformance/fixture.mjs';
import { createGame } from '../../game-core/src/index.mjs';
import { offline, platform, sleep, step, until } from '../../game-core/test/support/tabs.mjs';
import { createTurnUxCore, LEAVE_AFTER_MS, STOP_WAIT_MS } from '../src/core.mjs';

const steps = step;
const quiet = { autoRetry: 0 };
// The step without a fallback: a failure stays for the player to retry.
const base = definition();
const { fallback: _fallback, onFail: _onFail, ...bare } = base.steps.resolve;
const plain = { ...base, steps: { ...base.steps, resolve: bare } };
const pick = (state, ...keys) => Object.fromEntries(keys.map((key) => [key, state[key]]));

/** Timers the test moves by hand. */
function clock() {
  const timers = new Map(); let id = 0;
  return { setTimer: (fn, ms) => { timers.set(++id, { fn, ms }); return id; }, clearTimer: (t) => timers.delete(t),
    pass: (ms) => { for (const [t, x] of [...timers]) if (x.ms <= ms) { timers.delete(t); x.fn(); } }, timers };
}

/** A paid call no page can explain, and the next page locked by it. */
async function lockedPage(options = {}) {
  const p = platform();
  const [A, a] = await p.begin();
  A.fail = offline;
  const { call } = await p.running(A, a);
  call.settle(7);
  await sleep(20);
  const B = p.open();
  const b = await p.play(B);
  const ux = createTurnUxCore({ game: b, ...quiet, ...options });
  await ux.execute(steps).catch(() => {});
  assert.equal(b.locked, 'newer_progress');
  return { p, B, b, ux };
}

for (const barrier of [false, true]) test(`a locked game offers the way out, says to reload, and plays on after it (${barrier ? 'the card draws it' : 'the bar'})`, async () => {
  const { p, ux } = await lockedPage({ barrier });
  assert.deepEqual(pick(ux.getState(), 'status', 'canExitFromSave'), { status: barrier ? 'ready' : 'locked', canExitFromSave: true });
  const paid = p.sends;
  const pressed = ux.exitFromSave();
  assert.equal(ux.getState().exiting, true);
  assert.equal(await ux.exitFromSave(), false, 'a second press does nothing');
  assert.equal(await pressed, true);
  assert.deepEqual(ux.getState(), { status: barrier ? 'ready' : 'locked', exitReady: true });
  assert.equal(await ux.execute(steps), null, 'nothing is sent before the reload');
  assert.equal(await ux.retry(), null);
  assert.equal(await ux.reconcile(), null);
  ux.refresh();
  assert.equal(ux.getState().exitReady, true);
  assert.equal(p.sends, paid);

  const c = await p.play(p.open());
  const next = createTurnUxCore({ game: c, ...quiet, barrier });
  assert.deepEqual(next.getState(), { status: 'ready', resumedFromSaveNotice: true });
  const turn = next.execute(steps);
  assert.equal(next.getState().resumedFromSaveNotice, undefined, 'the next move closes the notice');
  assert.equal((await turn).rows.at(-1).status, 'applied');
  assert.deepEqual(next.getState(), { status: 'ready' });
  assert.equal(p.sends, paid + 1);
});

test('the notice also shows when the bar was made before the game was restored, and can be closed', async () => {
  const { p, ux } = await lockedPage();
  await ux.exitFromSave();
  let next; const seen = [];
  const c = createGame(definition(), p.open().sdk, { seed: 'seed', slots: true });
  next = createTurnUxCore({ game: c, ...quiet, onStatusChange: (s) => seen.push(s) });
  await c.save.restore();
  assert.equal(c.slots.left, true);
  assert.equal(next.getState().resumedFromSaveNotice, true, JSON.stringify(seen));
  next.dismiss();
  assert.deepEqual(next.getState(), { status: 'ready' });
  next.refresh();
  assert.deepEqual(next.getState(), { status: 'ready' });
});

test('a press that cannot be done says why, changes nothing, and can be tried again', async () => {
  const { B, b, ux } = await lockedPage();
  const { list } = B.sdk.context;
  B.sdk.context.list = async () => { throw offline(); };
  assert.equal(await ux.exitFromSave(), false);
  assert.deepEqual(pick(ux.getState(), 'status', 'canExitFromSave', 'exitFailure'), { status: 'locked', canExitFromSave: true, exitFailure: 'offline' });
  ux.clearExitFailure();
  assert.equal(ux.getState().exitFailure, undefined);
  B.sdk.context.list = list;
  assert.equal(await ux.exitFromSave(), true);
  assert.equal(b.locked, 'newer_progress');
});

for (const [name, error, want] of [
  ['every key taken', { code: 'slots_full' }, 'full'], ['the platform out of room', { message: 'too many save keys' }, 'full'],
  ['a turn still running', { code: 'BUSY' }, 'busy'], ['not ready', { code: 'not_ready' }, 'offline'],
]) test(`refused: ${name}`, async () => {
  const { b } = await lockedPage();
  const list = [{ key: 'hg-s0', current: true }];
  const game = { ...b, locked: 'newer_progress', turn: b.turn, on: b.on, slots: { list: () => list, leave: async () => { throw Object.assign(new Error(error.message ?? 'no'), error); } } };
  const ux = createTurnUxCore({ game, ...quiet });
  assert.equal(await ux.exitFromSave(), false);
  assert.equal(ux.getState().exitFailure, want);
  assert.equal(ux.getState().hasDeletableSlots, want === 'full' ? false : undefined);
  list.push({ key: 'hg-s1' });
  ux.refresh();
  assert.equal(ux.getState().hasDeletableSlots, want === 'full' ? true : undefined);
});

test('a game without save slots, or an older game-core, offers no way out', async () => {
  const { b } = await lockedPage();
  for (const slots of [null, { list: () => [] }]) {
    const ux = createTurnUxCore({ game: { ...b, locked: 'newer_progress', slots }, ...quiet });
    assert.equal(ux.getState().status, 'locked');
    assert.equal(ux.getState().canExitFromSave, undefined);
    assert.equal(await ux.exitFromSave(), false);
  }
});

/** A page opened while a call of an earlier page has no answer yet. `stops`: stopping that call
 * settles it at what it used, as the platform does. */
async function waitingPage({ stops = true } = {}) {
  const p = platform();
  const [A, a] = await p.begin();
  const { call } = await p.running(A, a);
  A.close();
  const B = p.open();
  const { run } = B.sdk.context;
  B.sdk.context.run = (id, vars, opts) => {
    if (stops) opts.signal?.addEventListener('abort', () => call.settle(0, { status: 'stopped', toolCall: undefined }), { once: true });
    return run(id, vars, opts);
  };
  const b = await p.play(B);
  const t = clock();
  const ux = createTurnUxCore({ game: b, ...quiet, ...t });
  assert.equal(ux.getState().status, 'needs_reconcile');
  return { p, call, b, t, ux };
}
const offered = { waitingLong: true, canExitFromSave: true };

test('a step without an outcome offers the way out after 15 seconds, not before', async () => {
  const { p, t, ux } = await waitingPage();
  t.pass(LEAVE_AFTER_MS - 1);
  assert.equal(ux.getState().canExitFromSave, undefined);
  t.pass(LEAVE_AFTER_MS);
  assert.deepEqual(pick(ux.getState(), 'status', ...Object.keys(offered)), { status: 'needs_reconcile', ...offered });
  const paid = p.sends;
  assert.equal(await ux.exitFromSave(), true);
  assert.deepEqual(ux.getState(), { status: 'locked', exitReady: true });
  assert.equal(p.sends, paid, 'nothing is sent');
  const c = await p.play(p.open());
  assert.deepEqual([c.state.value, createTurnUxCore({ game: c, ...quiet }).getState().resumedFromSaveNotice], [3, true]);
});

test('while a check waits for the call: the call is stopped, and nothing needs to be given up', async () => {
  const { p, b, t, ux } = await waitingPage();
  const checked = ux.reconcile();
  await sleep(20);
  assert.deepEqual(ux.getState(), { status: 'running' });
  t.pass(LEAVE_AFTER_MS);
  assert.deepEqual(ux.getState(), { status: 'running', ...offered });
  assert.equal(await ux.exitFromSave(), false);
  const { rows } = await checked;
  // Stopped, it settled at what it used, and the step's own fallback ended the turn.
  assert.deepEqual(rows.map((row) => [row.status, row.error, row.charged]), [['fallback', 'stopped', 2]]);
  assert.deepEqual(ux.getState(), { status: 'ready' });
  assert.deepEqual([b.state.value, b.locked, p.ops.size, t.timers.size], [4, null, 2, 0]);
  const c = await p.play(p.open());
  assert.equal(c.slots.left, false, 'no choice was written');
});

test('the pause before an automatic check is no wait, and giving up while Retry checks sends nothing after it', async () => {
  const p = platform();
  const [tab, game] = await p.begin(plain);
  const t = clock();
  const ux = createTurnUxCore({ game, sdk: tab.sdk, setTimer: t.setTimer, clearTimer: t.clearTimer });
  const { run } = tab.sdk.context;
  tab.hang = true;
  tab.sdk.context.run = async (...args) => { void run(...args); throw offline(); };
  const turn = ux.execute(step);
  await until(() => t.timers.size > 0, 'the pause before the check');
  assert.equal(t.timers.size, 1, 'only the pause is timed');
  t.pass(LEAVE_AFTER_MS);
  await turn;
  assert.equal(ux.getState().status, 'needs_reconcile');
  tab.sdk.context.run = (id, vars, opts) => {
    opts.signal?.addEventListener('abort', () => p.last.settle(0, { status: 'failed', charged: 1, toolCall: undefined }), { once: true });
    return run(id, vars, opts);
  };
  const before = p.sends;
  const retry = ux.retry();
  await until(() => p.sends > before, 'the check');
  t.pass(LEAVE_AFTER_MS);
  assert.equal(ux.getState().canExitFromSave, true);
  assert.equal(await ux.exitFromSave(), false);
  await retry;
  await sleep(30);
  assert.equal(p.ops.size, 2, 'no new call');
  assert.equal(ux.getState().status === 'running', false);
});

test('the call does not stop: the player is told to reload, and the way out is there on the next page', async () => {
  const { p, call, t, ux } = await waitingPage({ stops: false });
  const checked = ux.reconcile();
  await sleep(20);
  t.pass(LEAVE_AFTER_MS);
  const pressed = ux.exitFromSave();
  await sleep(20);
  t.pass(STOP_WAIT_MS);
  assert.equal(await pressed, false);
  assert.deepEqual(pick(ux.getState(), 'status', 'exitFailure'), { status: 'running', exitFailure: 'busy' });
  const t2 = clock();
  const next = createTurnUxCore({ game: await p.play(p.open()), ...quiet, ...t2 });
  t2.pass(LEAVE_AFTER_MS);
  assert.equal(next.getState().canExitFromSave, true);
  assert.equal(await next.exitFromSave(), true);
  call.settle(7);
  await checked;
});

test('an answer that comes while the way out is offered is taken, and the offer goes away', async () => {
  const { call, b, t, ux } = await waitingPage();
  const checked = ux.reconcile();
  await sleep(20);
  t.pass(LEAVE_AFTER_MS);
  assert.equal(ux.getState().canExitFromSave, true);
  call.settle(7);
  await checked;
  assert.deepEqual([ux.getState(), b.state.value, t.timers.size], [{ status: 'ready' }, 10, 0]);
});

test('a turn on its way is never offered the way out, however long it takes', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  A.hang = true;
  const t = clock();
  const ux = createTurnUxCore({ game: a, ...quiet, ...t });
  const turn = ux.execute(steps);
  await until(() => p.sends === 2, 'the call');
  t.pass(LEAVE_AFTER_MS * 10);
  assert.deepEqual(pick(ux.getState(), 'status', 'canExitFromSave'), { status: 'running', canExitFromSave: undefined });
  assert.equal(await ux.exitFromSave(), false);
  p.last.settle(3);
  assert.equal((await turn).rows.at(-1).status, 'applied');
});

test('another chat takes the reload line away', async () => {
  const { p, B, ux } = await lockedPage();
  await ux.exitFromSave();
  assert.equal(ux.getState().exitReady, true);
  Object.assign(p.transcript, { id: 'other', messages: [], contexts: [] });
  B.f.emit('conversation:switch', { conversationId: 'other' });
  await sleep(50);
  assert.deepEqual(ux.getState(), { status: 'ready' });
});
