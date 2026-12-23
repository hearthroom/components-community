// A page opened, or brought back to the front, while a step is waiting to be checked: the bar checks
// it and goes on with the turn that was under way, with nobody pressing anything. Whatever is not
// certain, failed or was stopped waits for the player.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { platform, until, sleep, offline, webLocks, browser } from '../../game-core/test/support/tabs.mjs';
import { definition } from '../../game-core/conformance/fixture.mjs';
import { createTurnUxCore } from '../src/core.mjs';

const alive = setInterval(() => {}, 1000);
test.after(() => clearInterval(alive));
const opened = [], bars = [];
afterEach(() => { for (const ux of bars.splice(0)) ux.dispose(); for (const tab of opened.splice(0)) tab.close(); });
const seats = [{ step: 'resolve' }, { step: 'resolve' }, { step: 'resolve' }];
const strict = () => { const d = definition(); const { fallback: _f, ...resolve } = d.steps.resolve; return { ...d, steps: { ...d.steps, resolve } }; };
const paid = (p) => p.transcript.contexts.filter(({ role }) => role === 'assistant').reduce((sum, entry) => sum + entry.charged, 0);
const rest = () => sleep(150);

/** The page as the browser tells it: shown or hidden, on line or not. */
function screen(shown = true) {
  const page = new EventTarget(), win = new EventTarget();
  Object.assign(page, { visibilityState: shown ? 'visible' : 'hidden', defaultView: win });
  return Object.assign(page, {
    show() { page.visibilityState = 'visible'; page.dispatchEvent(new Event('visibilitychange')); },
    hide() { page.visibilityState = 'hidden'; page.dispatchEvent(new Event('visibilitychange')); },
    online() { win.dispatchEvent(new Event('online')); },
  });
}
function bar(game, options = {}) {
  const seen = [];
  const ux = createTurnUxCore({ game, page: screen(), autoRetry: 0, onStatusChange: (s) => seen.push(s.status), ...options });
  bars.push(ux);
  return Object.assign({ seen }, ux);
}
/** A page goes away while the call of seat `out` is on its way. */
async function left(out = 0, { options, def = definition(), locks = webLocks(), before: prepare } = {}) {
  const p = platform();
  const storage = browser();
  const [old, before] = await p.begin(def, { locks, storage });
  opened.push(old);
  const { run } = old.sdk.context;
  let sent = 0;
  old.sdk.context.run = (...args) => { old.hang = sent++ === out; return run(...args); };
  const playing = bar(before);
  void before.turn.run(seats, options).catch(() => {});
  await until(() => sent === out + 1, 'the seat to be asked');
  await sleep(30);
  await prepare?.({ p, old, before, playing });
  return { p, old, before, call: p.last, calls: p.ops.size, locks, storage, def };
}
async function open(t, options) {
  const tab = t.p.open();
  opened.push(tab);
  const game = await t.p.play(tab, t.def, { locks: t.locks, storage: t.storage });
  return { tab, game, ux: bar(game, options) };
}

for (const options of [undefined, { maxCharge: 60 }])
  for (const out of [0, 1, 2]) for (const when of ['before', 'after'])
    test(`reloaded at seat ${out + 1} of three${options ? ' under a limit' : ''}, answered ${when} the page opens: the turn ends by itself, each seat charged once`, async () => {
      const t = await left(out, { options });
      t.old.close();
      if (when === 'before') t.call.settle(3);
      const { game, ux } = await open(t);
      if (when === 'after') { await rest(); assert.equal(ux.getState().status, 'running'); t.call.settle(3); }
      await until(() => ux.getState().status === 'ready' && game.state.value === 12, 'the turn to end');
      await rest();
      assert.deepEqual([t.p.ops.size, paid(t.p), game.turn.pending(), game.locked], [4, 8, null, null]);
    });

test('a bar made before the game is restored goes on once it is', async () => {
  const t = await left();
  t.old.close(); t.call.settle(3);
  const tab = t.p.open(); opened.push(tab);
  const { createGame } = await import('../../game-core/src/index.mjs');
  const game = createGame(t.def, tab.sdk, { seed: 'seed', storage: null, locks: t.locks, slots: true });
  const ux = bar(game);
  await game.save.restore();
  await until(() => ux.getState().status === 'ready' && game.state.value === 12, 'the turn to end');
  assert.equal(t.p.ops.size, 4);
});

test('it goes on with the turn that was under way only: the next one is the card\'s to start', async () => {
  const t = await left(2);
  t.old.close(); t.call.settle(3);
  const { game } = await open(t);
  await until(() => game.state.value === 12, 'the turn to end');
  await rest();
  assert.deepEqual([t.p.ops.size, game.turnNo], [4, 2]);
});

for (const [what, stop] of [
  ['with the bar', ({ playing, before }) => { void playing; before.turn.stop(); }],
  ['by cancelling the turn', ({ before }) => { void before.turn.cancel(); }],
]) for (const options of [undefined, { maxCharge: 60 }])
  test(`the player stopped it ${what}${options ? ' under a limit' : ''} and the page went before the stop arrived: nothing goes on by itself`, async () => {
    const t = await left(0, { options, before: async (page) => {
      // The stop never reaches the platform.
      page.old.sdk.context.stop = () => new Promise(() => {});
      stop(page);
      page.old.close();
      await sleep(40);
    } });
    t.call.settle(3);
    const { game, ux } = await open(t);
    await rest();
    assert.deepEqual([t.p.ops.size, ux.getState().status === 'ready' ? 'ready' : 'waits'], [t.calls, game.turn.pending() ? 'waits' : 'ready'], JSON.stringify(ux.getState()));
    if (game.turn.pending()) { await ux.reconcile(); assert.equal(game.state.value > 3, true); }
  });

test('stopped during its own check: the rest is not sent, not now and not on the next page', async () => {
  const t = await left();
  t.old.close();
  const first = await open(t);
  await until(() => first.ux.getState().status === 'running', 'the check');
  await sleep(30);
  first.ux.stop();
  t.call.settle(3);
  await rest();
  assert.equal(t.p.ops.size, t.calls);
  first.tab.close();
  const second = await open(t);
  await rest();
  assert.deepEqual([t.p.ops.size, second.ux.getState().canRetry], [t.calls, true]);
});

test('no record of the call: it is left as it is, with a button, and nothing is sent', async () => {
  const p = platform();
  const locks = webLocks();
  const [old, before] = await p.begin(undefined, { locks });
  opened.push(old);
  let tried = 0;
  old.sdk.context.run = () => { tried++; return new Promise(() => {}); };
  void before.turn.run(seats).catch(() => {});
  await until(() => tried === 1, 'the first seat');
  await sleep(30);
  old.close();
  const t = { p, locks, def: definition() };
  const { game, ux } = await open(t);
  await rest();
  assert.deepEqual([p.ops.size, ux.getState().status, game.turn.pending()?.state, game.locked], [1, 'needs_reconcile', 'in-flight', null]);
  // The press does what it did before.
  await ux.reconcile();
  assert.deepEqual([p.ops.size, ux.getState().canRetry], [1, true]);
});

test('a seat that failed meanwhile waits for the player', async () => {
  const t = await left(0, { def: strict() });
  t.old.close(); t.call.settle(3, { status: 'failed', toolCall: null, error: 'UPSTREAM' });
  const { ux } = await open(t);
  await until(() => ux.getState().canRetry, 'the failure');
  await rest();
  assert.equal(t.p.ops.size, t.calls);
});

test('another page of this browser is playing the turn: the new one waits and the first is not disturbed', async () => {
  const t = await left();
  const { game, ux } = await open(t);
  await rest();
  assert.deepEqual([ux.getState().status, ux.seen.includes('running')], ['needs_reconcile', false]);
  t.old.hang = false;
  t.call.settle(3);
  await until(() => t.before.state.value === 12, 'the first page');
  await rest();
  assert.deepEqual([t.before.locked, game.locked, t.p.ops.size, paid(t.p)], [null, null, 4, 8]);
});

test('two pages opened at once: one goes on, each seat is charged once', async () => {
  const t = await left();
  t.old.close();
  const [a, b] = await Promise.all([open(t), open(t)]);
  await rest();
  t.call.settle(3);
  await until(() => [a, b].some(({ game }) => game.state.value === 12), 'one of them');
  await rest();
  assert.deepEqual([t.p.ops.size, paid(t.p), [a, b].filter(({ game }) => game.locked).length], [4, 8, 0]);
});

test('a browser that cannot tell its pages apart leaves it to the player', async () => {
  const t = await left(0, { locks: null });
  t.old.close(); t.call.settle(3);
  const { ux } = await open(t);
  await rest();
  assert.deepEqual([ux.getState().status, t.p.ops.size], ['needs_reconcile', t.calls]);
});

test('autoCheck: false leaves it to the player', async () => {
  const t = await left();
  t.old.close(); t.call.settle(3);
  const { ux } = await open(t, { autoCheck: false });
  await rest();
  assert.deepEqual([ux.getState().status, t.p.ops.size], ['needs_reconcile', t.calls]);
});

test('opened in the background: nothing is sent until the page is shown', async () => {
  const t = await left();
  t.old.close(); t.call.settle(3);
  const page = screen(false);
  const { game, ux } = await open(t, { page });
  await rest();
  assert.deepEqual([ux.getState().status, t.p.ops.size], ['needs_reconcile', t.calls]);
  page.show();
  await until(() => game.state.value === 12, 'the turn to end');
  assert.equal(t.p.ops.size, 4);
});

for (const how of ['shown', 'online'])
  test(`the line dropped while the page was in the background: it goes on when the page is ${how}`, async () => {
    const page = screen();
    const p = platform();
    const [tab, game] = await p.begin(undefined, { locks: webLocks() });
    opened.push(tab);
    const ux = bar(game, { page });
    const { run } = tab.sdk.context;
    let down = false;
    tab.sdk.context.run = (...args) => {
      const answer = run(...args);
      return down ? Promise.reject(offline()) : Promise.race([answer, new Promise((_, reject) => { tab.drop = () => reject(offline()); })]);
    };
    tab.hang = true;
    const turn = ux.execute(seats).catch(() => {});
    await until(() => p.ops.size === 2, 'the first seat');
    await sleep(30);
    page.hide();
    down = true;
    tab.drop();
    await turn;
    await until(() => ux.getState().status === 'needs_reconcile', 'the bar to say so');
    tab.hang = false;
    p.last.settle(3);
    if (how === 'online') page.show();
    await rest();
    assert.equal(ux.getState().status, 'needs_reconcile');
    down = false;
    if (how === 'online') page.online(); else page.show();
    await until(() => ux.getState().status === 'ready' && game.state.value === 12, 'the turn to end');
    assert.deepEqual([p.ops.size, paid(p), game.locked], [4, 8, null]);
  });

test('shown again while the answer is still on its way: the turn is not touched', async () => {
  const page = screen();
  const p = platform();
  const [tab, game] = await p.begin(undefined, { locks: webLocks() });
  opened.push(tab);
  const ux = bar(game, { page });
  tab.hang = true;
  const turn = ux.execute(seats);
  await until(() => p.ops.size === 2, 'the first seat');
  const sends = p.sends;
  page.hide(); page.show(); page.online();
  await rest();
  assert.equal(p.sends, sends);
  tab.hang = false;
  p.last.settle(3);
  await turn;
  assert.deepEqual([ux.getState().status, game.state.value, p.ops.size], ['ready', 12, 4]);
});

test('still no answer: one check for each return, never in a loop', async () => {
  const t = await left();
  t.old.close();
  const page = screen();
  const { tab, ux } = await open({ ...t, p: { ...t.p, open: () => { const tab = t.p.open(); const { run } = tab.sdk.context; tab.tries = 0; tab.sdk.context.run = (...args) => { tab.tries++; void run; void args; return Promise.reject(offline()); }; return tab; } } }, { page });
  await until(() => ux.seen.includes('running') && ux.getState().status === 'needs_reconcile', 'the first check to end');
  const { tries } = tab;
  await sleep(400);
  assert.equal(tab.tries, tries);
  page.hide(); page.show();
  await until(() => tab.tries > tries && ux.getState().status === 'needs_reconcile', 'the second');
  assert.equal(t.p.ops.size, t.calls);
});

test('the bar is gone: a page shown again checks nothing', async () => {
  const t = await left();
  t.old.close(); t.call.settle(3);
  const page = screen(false);
  const { ux } = await open(t, { page });
  ux.dispose();
  page.show();
  await rest();
  assert.equal(t.p.ops.size, t.calls);
});
