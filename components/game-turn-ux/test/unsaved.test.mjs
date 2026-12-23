// The last turn counts and the store has not taken it: the bar says so beside the game, the player
// can save again, and nothing of the game stops. Run against the real game-core.
import assert from 'node:assert/strict';
import test from 'node:test';
import { platform, step, until } from '../../game-core/test/support/tabs.mjs';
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

for (const press of ['reconcile', 'retry']) test(`checking a step whose save is refused (${press}): the game goes on, and the bar no longer asks to check`, async () => {
  const { p, gate, game } = await reopened(full);
  const seen = [];
  const ux = createTurnUxCore({ game, autoRetry: 0, onStatusChange: (s) => seen.push(s) });
  assert.equal(ux.getState().status, 'needs_reconcile');
  await ux[press]();
  assert.deepEqual(ux.getState(), { status: 'ready', unsaved: { reason: 'full' } });
  assert.equal(game.state.value, 10);
  // The next turn is played as usual.
  await ux.execute(step);
  assert.deepEqual([ux.getState().status, ux.getState().unsaved?.reason, game.state.value], ['ready', 'full', 13]);
  gate.on = false;
  const saving = ux.saveAgain();
  assert.equal(ux.getState().unsaved.saving, true);
  assert.equal(await ux.saveAgain(), false, 'one at a time');
  assert.equal(await saving, true);
  assert.deepEqual(ux.getState(), { status: 'ready' });
  assert.equal(p.ops.size, 3);
  ux.dispose();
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

test('nothing can be written at all: the next step says it was not sent, and why', async () => {
  const { p, tab, game } = await reopened(full);
  tab.fail = (key) => (key.startsWith('hg') ? full() : null);
  const ux = createTurnUxCore({ game, autoRetry: 0 });
  await ux.reconcile();
  await assert.rejects(ux.execute(step));
  const state = ux.getState();
  assert.deepEqual([state.status, state.error.key, state.error.sent, state.unsaved.reason], ['failed_uncharged', 'slots_full', false, 'full']);
  assert.equal(p.ops.size, 2);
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
