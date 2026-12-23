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

const shown = ({ status, error, charge, canRetry }) => [status, error?.key, error?.sent, charge, canRetry];
const NOT_SENT = (key) => ['failed_uncharged', key, false, 'none', true];

for (const press of ['reconcile', 'retry']) test(`checking a step whose save is refused (${press}): the bar no longer asks to check; the next step is not sent until the save gets through`, async () => {
  const { p, gate, game } = await reopened(full);
  const ux = createTurnUxCore({ game, autoRetry: 0 });
  assert.equal(ux.getState().status, 'needs_reconcile');
  await ux[press]();
  assert.deepEqual(ux.getState(), { status: 'ready', unsaved: { reason: 'full' } });
  assert.equal(game.state.value, 10);
  // The store still has that turn as on its way: nothing is sent on top of it.
  await assert.rejects(ux.execute(step), (error) => error.sent === false);
  assert.deepEqual(shown(ux.getState()), NOT_SENT('slots_full'));
  assert.deepEqual([p.ops.size, game.state.value], [2, 10]);
  gate.on = false;
  const saving = ux.saveAgain();
  assert.equal(ux.getState().unsaved.saving, true);
  assert.equal(await ux.saveAgain(), false, 'one at a time');
  assert.equal(await saving, true);
  await sleep(50);
  assert.deepEqual([shown(ux.getState()), p.ops.size], [NOT_SENT('slots_full'), 2], 'not sent by itself');
  await ux.retry();
  assert.deepEqual([ux.getState(), game.state.value, p.ops.size], [{ status: 'ready' }, 13, 3]);
  ux.dispose();
});

// A step refused because the store still has the turn before as on its way.
async function refused(make = full, options = {}, create = createTurnUxCore) {
  const page = await reopened(make);
  const ux = create({ game: page.game, autoRetry: 0, ...options });
  await ux.reconcile();
  await assert.rejects(ux.execute(step), (error) => error.sent === false);
  return { ...page, ux };
}

test('Retry while it still cannot be saved: not sent; once it can, the step is sent once', async () => {
  const { p, gate, game, ux } = await refused();
  await assert.rejects(ux.retry());
  assert.deepEqual([shown(ux.getState()), p.ops.size], [NOT_SENT('slots_full'), 2]);
  gate.on = false;
  await ux.retry();
  await sleep(50);
  assert.deepEqual([ux.getState(), game.state.value, p.ops.size], [{ status: 'ready' }, 13, 3]);
  ux.dispose();
});

for (const [name, act] of Object.entries({
  'does nothing else': () => {},
  'closes the line': ({ ux }) => ux.dismiss(),
  'makes another move': ({ game }) => game.dispatch('move', { by: 100 }),
})) test(`a step was not sent, and the player ${name}, then deletes a save: the turn is saved and the bar sends nothing`, async () => {
  const { container } = fakeDom();
  const page = await refused(full, {}, (options) => { const ux = createTurnUx(options); ux.renderBanner(container); return ux; });
  const { p, tab, gate, game, ux } = page;
  await tab.sdk.save.set('hg-0', 'old save');
  act(page);
  const { remove } = tab.sdk.save;
  tab.sdk.save.remove = async (k) => { await remove(k); gate.on = false; };
  await game.slots.remove('legacy');
  await sleep(50);
  assert.deepEqual([p.ops.size, game.save.failure()], [2, null]);
  ux.dispose();
});

for (const [name, skips, saved] of [['skips', true, true], ['skips with a move of the card', 'move', true], ['skips before the save gets through', true, false], ['does not skip after all', false, true]]) test(`the save gets through while the card is asked about a skip, which ${name}`, async () => {
  const answer = Promise.withResolvers();
  const { p, gate, game, ux } = await refused(full, { onSkip: () => answer.promise });
  const skipping = ux.skip();
  gate.on = false;
  if (saved) await game.save.retry();
  if (skips === 'move') game.dispatch('move', { by: 100 });
  answer.resolve(skips !== false);
  assert.equal(await skipping, skips !== false);
  if (!saved) await game.save.retry();
  await sleep(50);
  assert.deepEqual([ux.getState().status, p.ops.size], [skips === false ? 'failed_uncharged' : 'ready', 2]);
  ux.dispose();
});

for (const press of ['execute', 'retry']) test(`the bar is closed at the very moment a step starts (${press}): it is not sent`, async () => {
  let closing = null;
  const { p, gate, game, ux } = await refused(full, { onStatusChange: (s) => { if (closing && s.status === 'running') closing(); } });
  gate.on = false;
  await game.save.retry();
  closing = () => ux.dispose();
  await ux[press](step);
  await sleep(50);
  assert.equal(p.ops.size, 2);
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

for (const lang of LANGS) for (const [key, make] of [['slots_full', full], ['save_write', offline]]) test(`the bar in ${lang}, a step not sent (${key}): it says so, with Retry`, async () => {
  const { container } = fakeDom();
  const { ux, gate } = await refused(make, { locale: lang }, (options) => { const it = createTurnUx(options); it.renderBanner(container); return it; });
  const bar = container.children[0];
  const line = bar.findAll((n) => n.className === 'hr-turn-text')[0].textContent;
  assert.ok(line.startsWith(TURN_TEXT[lang][`e_${key}`]) && line.endsWith(TURN_TEXT[lang].charge_none), line);
  assert.equal(bar.findAll((n) => n.dataset?.action === 'retry').length, 1);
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

for (const how of ['saved again by hand', 'by itself', 'a free move', 'hidden']) test(`a page left with an unsaved turn does not write over what was played on elsewhere since (${how})`, async (t) => {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' }), before = globalThis.document;
  globalThis.document = doc;
  t.after(() => { if (before === undefined) delete globalThis.document; else globalThis.document = before; });
  const p = platform();
  const [A, a] = await p.begin();
  const { call } = await p.running(A, a);
  A.close();
  call.settle(7);
  const tab = p.open(), gate = { on: true };
  tab.fail = (key) => (gate.on && key.startsWith('hg-s') ? full() : null);
  const game = await p.play(tab);
  const ux = createTurnUxCore({ game, autoRetry: 0 });
  await ux.reconcile();
  assert.equal(ux.getState().unsaved.reason, 'full');
  gate.on = false;
  // Another device takes the same answer from the platform and plays a turn more.
  const phone = await p.play(p.open());
  await phone.turn.resume({ manual: true });
  await phone.turn.run(step);
  await phone.save.checkpoint();
  const there = phone.state.value;
  assert.equal(p.saved(), there);
  if (how === 'saved again by hand') await ux.saveAgain();
  if (how === 'by itself') await sleep(2600);
  if (how === 'a free move') game.dispatch('move', { by: 1 });
  if (how === 'hidden') { doc.visibilityState = 'hidden'; doc.dispatchEvent(new Event('visibilitychange')); }
  await sleep(300);
  assert.equal(p.saved(), there, 'the newer game stays');
  await until(() => game.locked === 'newer_progress', 'this page to say so');
  assert.equal((await p.play(p.open())).state.value, there);
  ux.dispose();
});

for (const away of ['another chat', 'back']) test(`a turn the store refused once is there again after ${away}, with the move made since`, async () => {
  const p = platform();
  const tab = p.open(), gate = { on: false };
  tab.fail = (key) => (gate.on && key.startsWith('hg-s') ? full() : null);
  const game = await p.play(tab);
  await game.save.startNew?.();
  const first = { ...p.transcript };
  gate.on = true;
  await game.turn.run(step);
  gate.on = false;
  game.dispatch('move', { by: 100 });
  const had = game.state.value;
  if (away === 'back') tab.f.emit('back');
  else {
    Object.assign(p.transcript, { id: 'another', messages: [], contexts: [] });
    tab.f.emit('conversation:switch', { conversationId: 'another' });
    await sleep(200);
    Object.assign(p.transcript, first, { contexts: p.transcript.contexts.length ? p.transcript.contexts : first.contexts });
    tab.f.emit('conversation:switch', { conversationId: first.id });
  }
  await until(() => game.state.value === had, 'the game to be back');
  assert.equal(game.locked, null);
});
