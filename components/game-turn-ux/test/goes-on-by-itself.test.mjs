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
  const game = createGame(t.def, tab.sdk, { seed: 'seed', storage: t.storage, locks: t.locks, slots: true });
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
    const [tab, game] = await p.begin(undefined, { locks: webLocks(), storage: browser() });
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
    // Seen while the line is still bad: it is asking again. In the background it is not.
    assert.deepEqual([ux.getState().status, ux.getState().rejoining], how === 'online' ? ['running', true] : ['needs_reconcile', undefined]);
    down = false;
    if (how === 'online') page.online(); else page.show();
    await until(() => ux.getState().status === 'ready' && game.state.value === 12, 'the turn to end');
    assert.deepEqual([p.ops.size, paid(p), game.locked], [4, 8, null]);
  });

test('shown again while the answer is still on its way: the turn is not touched', async () => {
  const page = screen();
  const p = platform();
  const [tab, game] = await p.begin(undefined, { locks: webLocks(), storage: browser() });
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

test('still no answer: a set number of tries for each return, never in a loop', async () => {
  const t = await left();
  t.old.close();
  const page = screen();
  const { tab, ux } = await open({ ...t, p: { ...t.p, open: () => { const tab = t.p.open(); const { run } = tab.sdk.context; tab.tries = 0; tab.sdk.context.run = (...args) => { tab.tries++; void run; void args; return Promise.reject(offline()); }; return tab; } } }, { page, ...fast([]) });
  await until(() => ux.seen.includes('running') && ux.getState().status === 'needs_reconcile' && tab.tries >= 6, 'the first tries to end');
  const { tries } = tab;
  await sleep(400);
  assert.equal(tab.tries, tries);
  page.hide(); page.show();
  await until(() => tab.tries > tries && ux.getState().status === 'needs_reconcile', 'the second');
  assert.equal(t.p.ops.size, t.calls);
});

// Another device, and another tab of this browser that has seen the turn end.
/** A second page of the same chat, in this browser or on another device. */
async function beside(t, device, page = screen()) {
  const tab = t.p.open(); opened.push(tab);
  const game = await t.p.play(tab, t.def, device ? { locks: webLocks(), storage: browser() } : { locks: t.locks, storage: t.storage });
  return { tab, game, page, ux: bar(game, { page }) };
}
for (const options of [undefined, { maxCharge: 60 }])
  test(`opened on another device while this one plays${options ? ' under a limit' : ''}: that one waits for the player, this one is not disturbed`, async () => {
    const t = await left(0, { options });
    const other = await beside(t, true);
    await rest();
    assert.deepEqual([other.ux.getState().status, other.ux.seen.includes('running')], ['needs_reconcile', false]);
    t.old.hang = false; t.call.settle(3);
    await until(() => t.before.state.value === 12, 'the first device');
    other.page.hide(); other.page.show();
    await rest();
    assert.deepEqual([t.before.locked, other.game.locked, t.p.ops.size, paid(t.p)], [null, null, 4, 8]);
  });

test('a tab left waiting, after another ended the turn and went on without a call: looking at it changes nothing', async () => {
  const t = await left(2);
  const idle = await beside(t, false);
  t.old.hang = false; t.call.settle(3);
  await until(() => t.before.state.value === 12 && !t.before.turn.pending(), 'the turn to end');
  await rest();
  assert.equal(t.before.dispatch('move', { by: 4 }).ok, true);
  await t.before.save.checkpoint();
  idle.page.hide(); idle.page.show();
  await rest();
  assert.equal(idle.ux.seen.includes('running'), false);
  idle.tab.close(); t.old.close();
  assert.equal((await open(t)).game.state.value, 16);
});

test('stopped with the line down: the bar\'s own check does not make up for it, and the next page waits', async () => {
  const p = platform(), storage = browser(), locks = webLocks();
  const [tab, game] = await p.begin(undefined, { locks, storage }); opened.push(tab);
  const ux = bar(game, { autoRetry: { attempts: 2, delaysMs: [20, 20] } });
  const { run } = tab.sdk.context; let down = false;
  tab.hang = true;
  tab.sdk.context.run = (...args) => (down ? Promise.reject(offline()) : Promise.race([run(...args), new Promise((_, reject) => { tab.drop = () => reject(offline()); })]));
  const turn = ux.execute(seats).catch(() => {});
  await until(() => p.ops.size === 2, 'the first seat');
  await sleep(30);
  down = true; ux.stop(); tab.drop();
  await turn; await rest();
  tab.close(); p.last.settle(3);
  const next = p.open(); opened.push(next);
  const after = bar(await p.play(next, undefined, { locks, storage }));
  await rest();
  assert.deepEqual([after.getState().status, p.ops.size], ['needs_reconcile', 2]);
});

test('stopped while its own check still reads the records, and gone at once: the next page waits', async () => {
  const t = await left();
  t.old.close();
  const tab = t.p.open(); opened.push(tab);
  const game = await t.p.play(tab, t.def, { locks: t.locks, storage: t.storage });
  const { list } = tab.sdk.context;
  tab.sdk.context.list = async (...args) => { await sleep(60); return list(...args); };
  const ux = bar(game);
  await until(() => ux.getState().status === 'running', 'the check');
  ux.stop(); tab.close();
  t.call.settle(3);
  const { ux: next } = await open(t);
  await rest();
  assert.deepEqual([next.getState().status, t.p.ops.size], ['needs_reconcile', t.calls]);
});

for (const options of [undefined, { maxCharge: 60 }])
  test(`the player drops a turn that waits to be checked${options ? ' under a limit' : ''}: its rest is not sent`, async () => {
    const t = await left(0, { options });
    t.old.close();
    const { game, ux } = await open(t, { page: screen(false) });
    t.call.settle(3);
    await game.turn.cancel();
    await rest();
    assert.equal(t.p.ops.size, t.calls);
    ux.dispose();
    const again = await open(t);
    await rest();
    assert.deepEqual([t.p.ops.size, again.game.locked], [t.calls, null]);
  });

test('the bar waits between two tries: another tab does not take the turn from it', async () => {
  const p = platform(), storage = browser(), locks = webLocks();
  const [tab, game] = await p.begin(undefined, { locks, storage }); opened.push(tab);
  const ux = bar(game, { autoRetry: { attempts: 2, delaysMs: [400, 400] } });
  const { run } = tab.sdk.context;
  // Every send of the first call loses its answer, so the bar pauses before it checks.
  tab.sdk.context.run = async (...args) => { const answer = await run(...args); if (tab.lossy) throw offline(); return answer; };
  tab.lossy = true;
  const turn = ux.execute(seats);
  await until(() => p.sends >= 3, 'the sends of the first seat');
  await sleep(100);
  tab.lossy = false;
  const second = p.open(); opened.push(second);
  const other = await p.play(second, undefined, { locks, storage }), otherBar = bar(other);
  await rest();
  assert.equal(otherBar.seen.includes('running'), false);
  await turn;
  assert.deepEqual([ux.getState().status, game.state.value, game.locked, other.locked, p.ops.size], ['ready', 12, null, null, 4]);
});

test('turned to another chat during its own check: the call is not stopped, and its answer is there later', async () => {
  const t = await left();
  t.old.close();
  const tab = t.p.open(); opened.push(tab);
  const { run } = tab.sdk.context; const signals = [];
  tab.sdk.context.run = (context, vars, opts) => { signals.push(opts.signal); return run(context, vars, opts); };
  const game = await t.p.play(tab, t.def, { locks: t.locks, storage: t.storage });
  const ux = bar(game);
  await until(() => signals.length === 1 && ux.getState().status === 'running', 'the check');
  tab.close(); game.dispose?.();
  await rest();
  assert.equal(signals[0].aborted, false);
  t.call.settle(3);
  const next = await open(t);
  await until(() => next.game.state.value === 12, 'the turn to end');
  assert.deepEqual([t.p.ops.size, paid(t.p)], [4, 8]);
});

test('the player stops its own check: the call is stopped', async () => {
  const t = await left();
  t.old.close();
  const tab = t.p.open(); opened.push(tab);
  const { run } = tab.sdk.context; const signals = [];
  tab.sdk.context.run = (context, vars, opts) => { signals.push(opts.signal); return run(context, vars, opts); };
  const ux = bar(await t.p.play(tab, t.def, { locks: t.locks, storage: t.storage }));
  await until(() => signals.length === 1, 'the check');
  ux.stop();
  await sleep(30);
  assert.equal(signals[0].aborted, true);
});

test('stopped while its own check waits out a rate limit: the next page waits', async () => {
  const t = await left();
  t.old.close();
  const tab = t.p.open(); opened.push(tab);
  tab.sdk.context.run = () => Promise.reject(Object.assign(new Error('slow down'), { code: 'RATE_LIMITED', retryAfter: 9 }));
  const ux = bar(await t.p.play(tab, t.def, { locks: t.locks, storage: t.storage }));
  await until(() => ux.getState().status === 'rate_limited', 'the countdown');
  assert.equal(ux.stop(), true);
  tab.close(); t.call.settle(3);
  const { ux: next } = await open(t);
  await rest();
  assert.deepEqual([next.getState().status, t.p.ops.size], ['needs_reconcile', t.calls]);
});

test('a new game started while a step waits to be checked stays the game', async () => {
  const p = platform(), storage = browser(), locks = webLocks();
  const [old, before] = await p.begin(undefined, { locks, storage });
  let asked = 0;
  // The call never reaches the platform, so it has no record of it.
  old.sdk.context.run = () => { asked++; return new Promise(() => {}); };
  void before.turn.run(seats).catch(() => {});
  await until(() => asked === 1, 'the call');
  await sleep(30); old.close();
  const { game, ux } = await open({ p, def: undefined, locks, storage });
  await until(() => ux.seen.includes('running') && ux.getState().status === 'needs_reconcile', 'its own check to end');
  assert.equal(game.save.startNew(), true);
  await rest();
  assert.equal(game.state.value, 0);
});

test('turned to another chat while its own check waits for a free place in the minute: it is not sent there', async (t) => {
  const p = platform(), storage = browser(), locks = webLocks();
  const [tab, game] = await p.begin(undefined, { locks, storage }); opened.push(tab);
  const page = screen(), ux = bar(game, { page });
  for (let i = 0; i < 27; i++) await game.turn.run([{ step: 'resolve' }]);
  const { run } = tab.sdk.context; let sends = 0, down = false, drop;
  tab.sdk.context.run = (...args) => { sends++; return down ? Promise.reject(offline()) : Promise.race([run(...args), new Promise((_, reject) => { drop = () => reject(offline()); })]); };
  tab.hang = true;
  const calls = p.ops.size, turn = ux.execute(seats).catch(() => {});
  await until(() => p.ops.size > calls, 'the first seat');
  await sleep(20); page.hide(); down = true; drop(); await turn; down = false; tab.hang = false; p.last.settle(3);
  // The page has used up its calls of the minute: whatever is sent now waits for the next.
  const { setTimeout: real } = globalThis, { now } = Date, waits = []; let later = 0;
  t.after(() => { globalThis.setTimeout = real; Date.now = now; });
  Date.now = () => now() + later;
  globalThis.setTimeout = (job, ms, ...rest) => { if (ms > 20_000 && ms <= 60_000) { waits.push(job); return real(() => {}, 0); } return real(job, ms, ...rest); };
  page.show();
  await until(() => waits.length, 'the check to wait');
  const before = sends;
  Object.assign(p.transcript, { id: 'another', messages: [], contexts: [] });
  tab.f.emit('conversation:switch', { conversationId: 'another' });
  await rest();
  later = 61_000;
  for (const job of waits.splice(0)) job();
  await rest();
  assert.equal(sends, before);
});

// The page opens and its first requests get no answer; `up()` brings the platform back.
const fast = (waits) => ({ setTimer: (job, ms) => { waits.push(ms); return setTimeout(job, ms / 200); }, clearTimer: clearTimeout });
async function unanswered({ refuse = offline, locks, page = screen(), out = 0 } = {}) {
  const t = await left(out, { locks });
  t.old.close(); t.call.settle(3);
  const tab = t.p.open(); opened.push(tab);
  const { run } = tab.sdk.context;
  const net = { down: true, asked: 0, keys: new Set() };
  tab.sdk.context.run = (...args) => { if (!net.down) return run(...args); net.asked++; net.keys.add(args[2].idempotencyKey); return Promise.reject(refuse()); };
  const game = await t.p.play(tab, t.def, { locks: t.locks, storage: t.storage });
  const waits = [];
  return Object.assign(t, { tab, game, net, waits, page, ux: bar(game, { page, ...fast(waits) }) });
}

test('opened while the line is bad: the bar asks again by itself, longer apart each time, and the turn ends with nothing pressed', async () => {
  const t = await unanswered();
  await until(() => t.net.asked >= 3, 'the third try');
  assert.deepEqual([t.ux.getState().status, t.ux.getState().rejoining], ['running', true]);
  t.net.down = false;
  await until(() => t.ux.getState().status === 'ready' && t.game.state.value === 12, 'the turn to end');
  await rest();
  assert.equal(t.net.keys.size, 1, 'the same request every time');
  assert.deepEqual([t.p.ops.size, paid(t.p), t.game.turn.pending(), t.locks.held().length], [4, 8, null, 0]);
  // Two seconds, then four, then eight: in steps of one, each try resumes the count.
  assert.ok(t.waits.length >= 6);
});

test('the line stays bad: the bar gives up after a set number of tries and leaves the button', async () => {
  const t = await unanswered();
  await until(() => t.ux.getState().status === 'needs_reconcile' && t.net.asked > 1, 'the button');
  const { asked } = t.net;
  assert.ok(asked <= 8, String(asked));
  assert.ok(t.waits.reduce((a, b) => a + b, 0) <= 120_000);
  await rest();
  assert.deepEqual([t.net.asked, t.ux.getState().code, t.locks.held().length], [asked, 'NETWORK', 0]);
  t.net.down = false;
  t.page.show();
  await until(() => t.game.state.value === 12, 'shown again: from the start');
});

for (const code of ['CONFLICT', 'BUSY', 'CONTEXT_UNAVAILABLE', 'INVALID_ARGS'])
  test(`the platform answers with a refusal (${code}): it is not asked again`, async () => {
    const t = await unanswered({ refuse: () => Object.assign(new Error('no'), { code }) });
    await until(() => t.net.asked === 1 && t.ux.getState().status !== 'running', 'the refusal');
    await sleep(400);
    assert.equal(t.net.asked, 1);
  });

test('the platform has no record of the call: it is not asked again', async () => {
  const p = platform(), storage = browser(), locks = webLocks();
  const [old, before] = await p.begin(undefined, { locks, storage });
  let asked = 0;
  old.sdk.context.run = () => { asked++; return new Promise(() => {}); };
  void before.turn.run(seats).catch(() => {});
  await until(() => asked === 1, 'the call');
  await sleep(30); old.close();
  const tab = p.open(); opened.push(tab);
  const waits = [], ux = bar(await p.play(tab, undefined, { locks, storage }), fast(waits));
  await until(() => ux.seen.includes('running') && ux.getState().status === 'needs_reconcile', 'its own check to end');
  await sleep(300);
  assert.deepEqual([ux.seen.filter((s) => s === 'running').length, ux.getState().status], [1, 'needs_reconcile']);
});

for (const [what, act] of [
  ['stopped', (t) => assert.equal(t.ux.stop(), true)],
  ['given up', (t) => t.game.turn.cancel()],
  ['hidden', (t) => t.page.hide()],
  ['the bar is gone', (t) => t.ux.dispose()],
  ['another chat', (t) => { Object.assign(t.p.transcript, { id: 'another', messages: [], contexts: [] }); t.tab.f.emit('conversation:switch', { conversationId: 'another' }); }],
]) test(`${what} between two tries: nothing more is asked`, async () => {
  const t = await unanswered();
  await until(() => t.net.asked >= 2 && t.ux.getState().rejoining, 'a pause');
  const { asked } = t.net, calls = t.p.ops.size;
  await act(t);
  t.net.down = false;
  await sleep(500);
  assert.deepEqual([t.net.asked, t.p.ops.size], [asked, calls]);
  if (what !== 'the bar is gone') assert.notEqual(t.ux.getState().status, 'running');
  assert.equal(t.locks.held().length, 0);
});

test('stopped between two tries and closed in the same moment: the next page waits for the player', async () => {
  const t = await unanswered();
  await until(() => t.ux.getState().rejoining, 'a pause');
  t.ux.stop(); t.ux.dispose(); t.tab.close();
  const { ux } = await open(t);
  await rest();
  assert.deepEqual([ux.getState().status, t.p.ops.size], ['needs_reconcile', t.calls]);
});

for (const bad of [false, true]) test(`given up on another page while the answer of this check is on its way${bad ? ', after a bad line' : ''}: the seat counts, the rest is not sent`, async () => {
  const t = await left();
  t.old.close();
  const { game: other } = await open(t, { page: screen(false) });
  const tab = t.p.open(); opened.push(tab);
  let down = bad;
  const { run } = tab.sdk.context;
  tab.sdk.context.run = (...args) => (down ? Promise.reject(offline()) : run(...args));
  const game = await t.p.play(tab, t.def, { locks: t.locks, storage: t.storage });
  const ux = bar(game, fast([]));
  if (bad) { await until(() => ux.getState().rejoining, 'a pause'); down = false; }
  await until(() => ux.getState().status === 'running' && !ux.getState().rejoining, 'the check');
  await sleep(40);
  await other.turn.cancel();
  t.call.settle(3);
  await until(() => ux.getState().status !== 'running', 'the check to end');
  await rest();
  assert.equal(t.p.ops.size, t.calls);
});

test('the game is locked between two tries: the bar keeps saying so', async () => {
  const t = await unanswered();
  await until(() => t.ux.getState().rejoining, 'a pause');
  Object.defineProperty(t.game, 'locked', { configurable: true, get: () => 'newer_progress' });
  await until(() => !t.ux.getState().rejoining, 'the pause to end');
  await rest();
  assert.equal(t.ux.getState().status, 'locked');
});

test('two tabs, both with a bad line: only one of them asks', async () => {
  const t = await unanswered();
  await until(() => t.net.asked >= 1, 'the first tab');
  const tab = t.p.open(); opened.push(tab);
  let other = 0;
  tab.sdk.context.run = () => { other++; return Promise.reject(offline()); };
  const ux = bar(await t.p.play(tab, t.def, { locks: t.locks, storage: t.storage }), fast([]));
  await until(() => t.net.asked >= 4, 'more tries of the first');
  assert.deepEqual([other, ux.getState().status], [0, 'needs_reconcile']);
});

test('known to be off line: it waits for the line instead of asking, and goes on as it is back', async () => {
  const page = screen(); page.defaultView.navigator = { onLine: false };
  const t = await unanswered({ page });
  await until(() => t.ux.getState().rejoining, 'the wait');
  const { asked } = t.net;
  await sleep(100);
  assert.equal(t.net.asked, asked);
  t.net.down = false; page.defaultView.navigator.onLine = true; page.online();
  await until(() => t.game.state.value === 12, 'the turn to end');
});

// The page as a card opens it: the bar is there before the save is read, and the card asks the game
// for a turn left over (free, sends nothing) and refreshes the bar, as the guide of game-core says.
for (const lost of [false, true]) for (const refresh of [true, false])
  test(`the bar is made before the save is read${lost ? ', the last save never arrived' : ''}, the card calls turn.resume()${refresh ? ' and refresh()' : ''}: the turn ends by itself`, async () => {
    const p = platform(), storage = browser(), locks = webLocks();
    const [old, before] = await p.begin(undefined, { locks, storage });
    opened.push(old);
    if (lost) { const { set } = old.sdk.save; old.sdk.save.set = (key, value) => (key.startsWith('hg-s') ? new Promise(() => {}) : set(key, value)); }
    old.hang = true;
    const calls = p.ops.size;
    void before.turn.run(seats).catch(() => {});
    await until(() => p.ops.size > calls, 'the first seat');
    await sleep(30);
    old.close(); p.last.settle(3);
    const tab = p.open(); opened.push(tab);
    const { createGame } = await import('../../game-core/src/index.mjs');
    const game = createGame(definition(), tab.sdk, { seed: 'seed', locks, storage, slots: true });
    const ux = bar(game);
    await game.save.restore();
    await game.turn.resume().catch(() => null);
    if (refresh) ux.refresh();
    await until(() => ux.getState().status === 'ready' && game.state.value === 12, 'the turn to end');
    assert.deepEqual([p.ops.size, paid(p)], [4, 8]);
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
