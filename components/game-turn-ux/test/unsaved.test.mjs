// The last turn counts and the store has not taken it: the bar says so beside the game, the player
// can save again, and nothing of the game stops. Run against the real game-core.
import assert from 'node:assert/strict';
import test from 'node:test';
import { platform, sleep, step, until } from '../../game-core/test/support/tabs.mjs';
import { TURN_TEXT } from '../src/copy.mjs';
import { createTurnUxCore } from '../src/core.mjs';
import { createTurnUx } from '../src/index.mjs';
import { fakeDom } from './support/dom.mjs';

const LANGS = ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko'];
const refusal = (code, message) => () => Object.assign(new Error(message), { code });
const full = refusal('INVALID_ARGS', 'saves are full: 10 keys or 1 MB in total');
const large = refusal('INVALID_ARGS', 'save value is too large');
const offline = refusal('NETWORK', 'no answer');

// A page whose call went out before the page before it closed; its answer is in, the slot refuses.
async function reopened(make) {
  const p = platform();
  const [A, a] = await p.begin();
  const { call } = await p.running(A, a);
  A.close();
  call.settle(7);
  const tab = p.open();
  const gate = { on: true };
  tab.fail = (key) => (gate.on && key.startsWith('hg-s') ? make() : null);
  return { p, tab, gate, game: await p.play(tab) };
}

const HELD = (key, reason) => ['failed_uncharged', key, false, 'none', true, reason];
const heldAs = ({ status, error, charge, continues, unsaved }) => [status, error?.key, error?.sent, charge, continues, unsaved?.reason];

for (const press of ['reconcile', 'retry']) test(`checking a step whose save is refused (${press}): the bar no longer asks to check; the next step waits for the save, then goes on by itself`, async () => {
  const { p, gate, game } = await reopened(full);
  const ux = createTurnUxCore({ game, autoRetry: 0 });
  assert.equal(ux.getState().status, 'needs_reconcile');
  await ux[press]();
  assert.deepEqual(ux.getState(), { status: 'ready', unsaved: { reason: 'full' } });
  assert.equal(game.state.value, 10);
  // Nothing is sent on top of a turn that is not saved.
  await assert.rejects(ux.execute(step), (error) => error.sent === false);
  assert.deepEqual(heldAs(ux.getState()), HELD('slots_full', 'full'));
  assert.deepEqual([p.ops.size, game.state.value], [2, 10]);
  gate.on = false;
  const saving = ux.saveAgain();
  assert.equal(ux.getState().unsaved.saving, true);
  assert.equal(await ux.saveAgain(), false, 'one at a time');
  assert.equal(await saving, true);
  await until(() => ux.getState().status === 'ready', 'the step');
  assert.deepEqual([ux.getState(), game.state.value, p.ops.size], [{ status: 'ready' }, 13, 3]);
  ux.dispose();
});

// A step held back because the turn before is not saved.
async function held(make = full, options = {}) {
  const page = await reopened(make);
  const states = [];
  const ux = createTurnUxCore({ game: page.game, autoRetry: 0, onStatusChange: (s) => states.push(s), ...options });
  await ux.reconcile();
  await assert.rejects(ux.execute(step), (error) => error.sent === false);
  assert.equal(ux.getState().continues, true);
  return { ...page, ux, states };
}

test('the connection drops once: the step is held at the first refusal and goes on without a press', async () => {
  const { p, gate, game, ux } = await held(offline);
  assert.equal(p.ops.size, 2);
  gate.on = false;
  await until(() => game.state.value === 13 && ux.getState().status === 'ready', 'the step');
  assert.deepEqual([ux.getState(), p.ops.size], [{ status: 'ready' }, 3]);
  ux.dispose();
});

test('the save got through before the bar heard of the held step: it goes on all the same', async () => {
  const { p, gate, game } = await reopened(full);
  const { failure } = game.save;
  let saved = false;
  const late = { ...game, get state() { return game.state; }, get locked() { return game.locked; },
    save: { ...game.save, failure: () => (saved ? null : failure()) },
    turn: { ...game.turn, run: async (plan) => {
      try { return await game.turn.run(plan); } catch (error) { gate.on = false; await game.save.retry(); saved = true; throw error; }
    } } };
  const ux = createTurnUxCore({ game: late, autoRetry: 0 });
  await ux.reconcile();
  await assert.rejects(ux.execute(step));
  await until(() => game.state.value === 13 && ux.getState().status === 'ready', 'the step');
  assert.equal(p.ops.size, 3);
  ux.dispose();
});

test('a save is deleted from the save panel: the turn is saved and the step goes on', async () => {
  const p = platform();
  const [tab, game] = await p.begin();
  const key = await game.slots.saveAs();
  let room = false;
  const { remove } = tab.sdk.save;
  tab.sdk.save.remove = async (k) => { await remove(k); if (k === key) room = true; };
  tab.fail = (k) => (!room && (k === 'hg-s0' || k === 'hg-live') ? full() : null);
  const ux = createTurnUxCore({ game, autoRetry: 0 });
  await ux.execute(step);
  await until(() => game.save.failure(), 'the refusal');
  await assert.rejects(ux.execute(step));
  assert.deepEqual([heldAs(ux.getState()), p.ops.size], [HELD('slots_full', 'full'), 2]);
  await game.slots.remove(key);
  await until(() => game.state.value === 9 && ux.getState().status === 'ready', 'the step');
  assert.equal(p.ops.size, 3);
  ux.dispose();
});

test('a retry held back goes on with the failed step only, not with the whole turn', async () => {
  const p = platform();
  const [tab, game] = await p.begin();
  const { run } = tab.sdk.context;
  let room = false, busy = true;
  tab.fail = (k) => (!room && k === 'hg-s0' ? full() : null);
  tab.sdk.context.run = async (...args) => { if (busy && p.ops.size === 2) throw refusal('RATE_LIMITED', 'wait')(); return run(...args); };
  const ux = createTurnUxCore({ game, autoRetry: 0, setTimer: (fn) => setTimeout(fn, 5) });
  await ux.execute([...step, ...step]);
  await until(() => game.save.failure() && ux.getState().canRetry, 'the refusal');
  busy = false;
  await assert.rejects(ux.retry());
  assert.deepEqual([heldAs(ux.getState()).slice(1, 3), ux.getState().continues, game.state.value, p.ops.size], [['slots_full', false], true, 6, 2]);
  room = true;
  await game.save.retry();
  await until(() => ux.getState().status === 'ready', 'the step');
  assert.deepEqual([game.state.value, p.ops.size], [9, 3]);
  ux.dispose();
});

for (const [name, act] of Object.entries({
  'stops it': ({ ux }) => assert.equal(ux.stop(), true),
  'closes the line': ({ ux }) => ux.dismiss(),
  'makes another move': ({ game }) => game.dispatch('move', { by: 100 }),
  'skips the step': ({ ux }) => ux.skip(),
  'leaves for another conversation': async ({ p, tab }) => {
    Object.assign(p.transcript, { id: 'B', messages: [], contexts: [], revision: '1' });
    tab.f.emit('conversation:switch', { conversationId: 'B' });
    await sleep(100);
  },
  'closes the page': ({ ux }) => ux.dispose(),
})) test(`the player ${name} while the step waits: it is not sent when the save gets through`, async () => {
  const page = await held(full, { onSkip: () => true });
  await act(page);
  assert.equal(page.ux.getState().continues && name !== 'closes the page', name === 'closes the page' ? false : undefined);
  page.gate.on = false;
  await page.game.save.retry();
  await sleep(50);
  assert.equal(page.p.ops.size, 2);
  page.ux.dispose();
});

for (const [name, act] of Object.entries({
  'stops it': ({ ux }) => ux.stop(),
  'makes another move': ({ game }) => game.dispatch('move', { by: 100 }),
})) test(`the player ${name}, then deletes a save: the bar does not send the held step`, async () => {
  const p = platform();
  const [tab, game] = await p.begin();
  const key = await game.slots.saveAs();
  let room = false;
  const { remove } = tab.sdk.save;
  tab.sdk.save.remove = async (k) => { await remove(k); if (k === key) room = true; };
  tab.fail = (k) => (!room && k === 'hg-s0' ? full() : null);
  const ux = createTurnUx({ game, autoRetry: 0 });
  ux.renderBanner(fakeDom().container);
  await ux.execute(step);
  await until(() => game.save.failure(), 'the refusal');
  await assert.rejects(ux.execute(step));
  act({ ux, game });
  await game.slots.remove(key);
  await sleep(50);
  assert.deepEqual([p.ops.size, game.save.failure(), ux.getState().canRetry], [2, null, true]);
  await ux.retry();
  assert.equal(p.ops.size, 3);
  ux.dispose();
});

test('the card asks the bar to look again while a step waits: it still goes on by itself', async () => {
  const { p, gate, game, ux } = await held();
  ux.refresh();
  assert.deepEqual(heldAs(ux.getState()), HELD('slots_full', 'full'));
  gate.on = false;
  await game.save.retry();
  await until(() => ux.getState().status === 'ready', 'the step');
  assert.equal(p.ops.size, 3);
  ux.dispose();
});

for (const [name, skips, saved] of [['skips', true, true], ['skips with a move of the card', 'move', true], ['skips before the save gets through', true, false], ['does not skip after all', false, true]]) test(`the save gets through while the card is asked about a skip, which ${name}`, async () => {
  const answer = Promise.withResolvers();
  const { p, gate, game, ux } = await held(full, { onSkip: () => answer.promise });
  const skipping = ux.skip();
  gate.on = false;
  if (saved) await game.save.retry();
  if (skips === 'move') game.dispatch('move', { by: 100 });
  answer.resolve(skips !== false);
  assert.equal(await skipping, skips !== false);
  if (!saved) await game.save.retry();
  await sleep(50);
  assert.deepEqual([ux.getState(), p.ops.size], [{ status: 'ready' }, skips === false ? 3 : 2]);
  ux.dispose();
});

test('the bar is closed at the very moment the held step goes on: it is not sent', async () => {
  let closing = null;
  const { p, gate, game, ux } = await held(full, { onStatusChange: (s) => { if (closing && s.status === 'running') closing(); } });
  closing = () => ux.dispose();
  gate.on = false;
  await game.save.retry();
  await sleep(50);
  assert.equal(p.ops.size, 2);
});

for (const [name, act, value] of [
  ['loads another game', (game, key) => game.slots.load(key), 3],
  ['starts a new game', (game) => game.slots.startNew(), 0],
]) test(`the player ${name} while the step waits: the save gets through on the way, and the old step is not sent`, async () => {
  const p = platform();
  const [tab, game] = await p.begin();
  const key = await game.slots.saveAs();
  let room = false;
  tab.fail = (k) => (!room && (k === 'hg-s0' || k === 'hg-live') ? full() : null);
  const ux = createTurnUxCore({ game, autoRetry: 0 });
  await ux.execute(step);
  await until(() => game.save.failure(), 'the refusal');
  await assert.rejects(ux.execute(step));
  assert.equal(ux.getState().continues, true);
  room = true;
  await act(game, key);
  await sleep(50);
  assert.deepEqual([game.state.value, p.ops.size, ux.getState()], [value, 2, { status: 'ready' }]);
  await ux.execute(step);
  assert.deepEqual([game.state.value, p.ops.size], [value + 3, 3]);
  ux.dispose();
});

test('the player presses Retry on a held step that still cannot be saved: it stays held, and is sent once', async () => {
  const { p, gate, game, ux } = await held();
  await assert.rejects(ux.retry());
  assert.deepEqual(heldAs(ux.getState()), HELD('slots_full', 'full'));
  gate.on = false;
  await ux.retry();
  await sleep(50);
  assert.deepEqual([ux.getState(), game.state.value, p.ops.size], [{ status: 'ready' }, 13, 3]);
  ux.dispose();
});

test('a step not sent for another reason is not sent again by itself', async () => {
  const p = platform({ own: 10 });
  const game = await p.play(p.open());
  game.save.startNew();
  let runs = 0;
  const counted = { ...game, get state() { return game.state; }, get locked() { return game.locked; },
    turn: { ...game.turn, run: (plan) => { runs += 1; return game.turn.run(plan); } } };
  const ux = createTurnUxCore({ game: counted, autoRetry: 0 });
  await assert.rejects(ux.execute(step));
  await sleep(50);
  assert.deepEqual([ux.getState().error.key, ux.getState().continues, runs], ['slots_full', undefined, 1]);
  ux.dispose();
});

test('writes wait for the platform\'s limit: the state says so while it lasts', () => {
  const heard = {};
  let waiting = false;
  const game = { turn: { run: async () => null, pending: () => null }, save: { waiting: () => waiting }, on: (type, fn) => { (heard[type] ??= []).push(fn); return () => {}; } };
  const ux = createTurnUxCore({ game });
  assert.deepEqual(ux.getState(), { status: 'ready' });
  waiting = true;
  for (const fn of heard['save:waiting']) fn({});
  assert.deepEqual(ux.getState(), { status: 'ready', savesWaiting: true });
  waiting = false;
  for (const fn of heard['save:caught-up']) fn({});
  assert.deepEqual(ux.getState(), { status: 'ready' });
});

test('the bar is put up after the store said it is full: it says so at once', async () => {
  const { game } = await reopened(full);
  await game.turn.resume({ manual: true });
  const seen = [];
  const ux = createTurnUxCore({ game, autoRetry: 0, onStatusChange: (s) => seen.push(s) });
  assert.deepEqual([ux.getState(), seen.length], [{ status: 'ready', unsaved: { reason: 'full' } }, 1]);
  ux.dispose();
});

test('a dropped write is said only when it happens twice in a row, and goes away by itself', async () => {
  const { gate, game } = await reopened(offline);
  const ux = createTurnUxCore({ game, autoRetry: 0 });
  await ux.reconcile();
  assert.deepEqual(ux.getState(), { status: 'ready' });
  await until(() => ux.getState().unsaved, 'the second try');
  assert.deepEqual(ux.getState().unsaved, { reason: 'write' });
  gate.on = false;
  await until(() => !ux.getState().unsaved, 'the save');
  ux.dispose();
});

test('a value too large for one save does not send the player to delete another', async () => {
  const { game } = await reopened(large);
  const ux = createTurnUxCore({ game, autoRetry: 0 });
  await ux.reconcile();
  assert.equal(await ux.saveAgain(), false);
  assert.deepEqual(ux.getState().unsaved, { reason: 'write' });
  ux.dispose();
});

test('an older game-core without failure(): nothing changes', () => {
  const game = { turn: { run: async () => null, pending: () => null }, save: {}, on: () => () => {} };
  const ux = createTurnUxCore({ game });
  assert.deepEqual(ux.getState(), { status: 'ready' });
  return ux.saveAgain().then((ok) => assert.equal(ok, false));
});

for (const lang of LANGS) test(`the bar in ${lang}: what is wrong, View saves only when there is a panel, and Save again`, async () => {
  const { container } = fakeDom();
  const { gate, game } = await reopened(full);
  let opened = 0;
  const ux = createTurnUx({ game, locale: lang, autoRetry: 0, onOpenSlots: () => { opened++; } });
  ux.renderBanner(container);
  await ux.reconcile();
  const bar = container.children[0];
  const button = (name) => bar.findAll((n) => n.dataset?.action === name)[0];
  assert.deepEqual([bar.hidden, bar.dataset.status], [false, 'unsaved']);
  assert.equal(bar.findAll((n) => n.className === 'hr-turn-text')[0].textContent, TURN_TEXT[lang].unsaved_full);
  assert.equal(button('save-again').textContent, TURN_TEXT[lang].saveAgain);
  button('open-slots').click();
  assert.equal(opened, 1);
  gate.on = false;
  button('save-again').click();
  assert.deepEqual([button('save-again').disabled, button('save-again').textContent], [true, TURN_TEXT[lang].saving]);
  await until(() => bar.hidden, 'the bar to go');
  ux.dispose();
});

for (const lang of LANGS) for (const [reason, make] of [['full', full], ['write', offline]]) test(`the bar in ${lang}, a step held back (${reason}): it says it goes on by itself, and how to leave`, async () => {
  const { container } = fakeDom();
  const { gate, game } = await reopened(make);
  let opened = 0;
  const ux = createTurnUx({ game, locale: lang, autoRetry: 0, onOpenSlots: () => { opened++; }, onSkip: () => true });
  ux.renderBanner(container);
  await ux.reconcile();
  await assert.rejects(ux.execute(step));
  const bar = container.children[0];
  const button = (name) => bar.findAll((n) => n.dataset?.action === name)[0];
  const line = () => bar.findAll((n) => n.className === 'hr-turn-text')[0].textContent;
  assert.equal(line(), TURN_TEXT[lang][`held_${reason}`]);
  assert.deepEqual([Boolean(button('open-slots')), Boolean(button('retry')), Boolean(button('dismiss'))], [reason === 'full', true, true]);
  button('open-slots')?.click();
  assert.equal(opened, reason === 'full' ? 1 : 0);
  // A move of the player's own: the step no longer goes by itself, and the line does not promise it.
  game.dispatch('move', { by: 1 });
  assert.notEqual(line(), TURN_TEXT[lang][`held_${reason}`]);
  gate.on = false;
  ux.dispose();
});

for (const lang of LANGS) test(`the bar in ${lang}: writes that wait in line`, () => {
  const { container } = fakeDom();
  const heard = {};
  let waiting = true;
  const game = { turn: { run: async () => null, pending: () => null }, save: { waiting: () => waiting }, on: (type, fn) => { (heard[type] ??= []).push(fn); return () => {}; } };
  const ux = createTurnUx({ game, locale: lang });
  ux.renderBanner(container);
  const bar = container.children[0];
  assert.deepEqual([bar.hidden, bar.dataset.status], [false, 'saves_waiting']);
  assert.equal(bar.findAll((n) => n.className === 'hr-turn-text')[0].textContent, TURN_TEXT[lang].saves_waiting);
  waiting = false;
  for (const fn of heard['save:caught-up']) fn({});
  assert.equal(bar.hidden, true);
  ux.dispose();
});
