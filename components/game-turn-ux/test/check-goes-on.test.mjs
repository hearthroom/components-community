// One turn may ask several seats. After a reload the player checks the seat whose call was out:
// the seats after it that were certainly never sent follow by themselves. A seat that may have
// been sent waits for the player.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { platform, until, sleep, offline } from '../../game-core/test/support/tabs.mjs';
import { definition } from '../../game-core/conformance/fixture.mjs';
import { createTurnUxCore } from '../src/core.mjs';

const alive = setInterval(() => {}, 1000);
test.after(() => clearInterval(alive));
const opened = [];
afterEach(() => { for (const tab of opened.splice(0)) tab.close(); });
const seats = [{ step: 'resolve' }, { step: 'resolve' }, { step: 'resolve' }];
const FAILED = ['failed_charged', 'failed_uncharged'];
/** A card whose failed step has no default move. */
const strict = () => { const d = definition(); const { fallback: _f, ...resolve } = d.steps.resolve; return { ...d, steps: { ...d.steps, resolve } }; };

/** A page that is reloaded while the call of seat `out` (0, 1, 2) is on its way; its answer has come since. */
async function reloaded(out, { answered = true, options, def = definition() } = {}) {
  const p = platform();
  const [old, before] = await p.begin(def);
  opened.push(old);
  const { run } = old.sdk.context;
  let sent = 0;
  old.sdk.context.run = (...args) => { old.hang = sent++ === out; return run(...args); };
  void before.turn.run(seats, options).catch(() => {});
  await until(() => sent === out + 1, 'the seat to be asked');
  await sleep(30);
  const call = p.last;
  old.close();
  const tab = p.open();
  opened.push(tab);
  const game = await p.play(tab, def);
  if (answered) call.settle(3);
  const ux = createTurnUxCore({ game });
  ux.refresh();
  assert.equal(ux.getState().status, 'needs_reconcile');
  return { p, tab, game, ux, call, calls: p.ops.size };
}

for (const options of [undefined, { maxCharge: 60 }])
  for (const [out, name] of [[0, 'first'], [1, 'middle'], [2, 'last']])
    test(`reloaded with the ${name} of three seats on its way${options ? ' under a limit' : ''}: one check brings it back and asks the rest once each`, async () => {
      const t = await reloaded(out, { options });
      await t.ux.reconcile();
      assert.deepEqual([t.ux.getState().status, t.game.state.value, t.p.ops.size, t.game.turn.pending()], ['ready', 12, 4, null]);
    });

test('the bar leaves running once when the check has ended, before the next seat is asked', async () => {
  // A card says "checking" until then, and "thinking" after it.
  const t = await reloaded(0);
  const seen = [];
  const ux = createTurnUxCore({ game: t.game, onStatusChange: ({ status }) => seen.push([status, t.p.ops.size]) });
  ux.refresh();
  seen.length = 0;
  await ux.reconcile();
  assert.deepEqual(seen, [['running', t.calls], ['failed_charged', t.calls], ['running', t.calls], ['ready', t.calls + 2]]);
});

test('every seat was applied and the turn still cannot be saved: a check sends none of them again', async () => {
  const t = await reloaded(2);
  t.tab.fail = (key) => (key.startsWith('hg') ? offline() : null);
  await t.ux.reconcile().catch(() => {});
  assert.equal(t.p.ops.size, t.calls);
  await t.ux.reconcile().catch(() => {});
  assert.equal(t.p.ops.size, t.calls);
  t.tab.fail = null;
  t.ux.refresh();
  await t.ux.reconcile().catch(() => {});
  assert.deepEqual([t.p.ops.size, t.game.state.value], [t.calls, 12], JSON.stringify(t.ux.getState()));
});

test('a seat that may have been sent is not sent by a check, nor are the seats after it', async () => {
  // The call left the page and the platform has no record of it.
  const p = platform();
  const [old, before] = await p.begin();
  opened.push(old);
  let tried = 0;
  old.sdk.context.run = () => { tried++; return new Promise(() => {}); };
  void before.turn.run(seats).catch(() => {});
  await until(() => tried === 1, 'the first seat');
  await sleep(30);
  old.close();
  const tab = p.open();
  opened.push(tab);
  const game = await p.play(tab);
  const ux = createTurnUxCore({ game });
  ux.refresh();
  const calls = p.ops.size;
  await ux.reconcile();
  const { status, charge, canRetry } = ux.getState();
  assert.deepEqual([p.ops.size, status, charge, canRetry], [calls, 'failed_charged', 'unknown', true]);
  await ux.retry();
  assert.deepEqual([ux.getState().status, game.state.value, p.ops.size], ['ready', 12, calls + 3]);
});

test('a seat still being answered is not passed by', async () => {
  const t = await reloaded(1, { answered: false });
  const checking = t.ux.reconcile();
  await sleep(60);
  assert.equal(t.p.ops.size, t.calls);
  t.call.settle(3);
  await checking;
  assert.deepEqual([t.ux.getState().status, t.game.state.value, t.p.ops.size], ['ready', 12, 4]);
});

test('a seat that failed while the page was away waits for the player', async () => {
  const t = await reloaded(0, { answered: false, def: strict() });
  t.call.settle(3, { status: 'failed', toolCall: null, error: 'UPSTREAM' });
  await t.ux.reconcile();
  assert.deepEqual([t.p.ops.size, t.game.state.value, t.ux.getState().canRetry], [t.calls, 3, true]);
});

test('stopped during the check: nothing more is sent until the player goes on', async () => {
  const t = await reloaded(0, { answered: false });
  const checking = t.ux.reconcile();
  await sleep(30);
  assert.equal(t.ux.stop(), true);
  t.call.settle(3);
  await checking;
  assert.equal(t.p.ops.size, t.calls);
  await t.ux.retry();
  assert.deepEqual([t.ux.getState().status, t.game.state.value], ['ready', 12]);
});

test('stopped as the check ends, before the next seat goes: it is not sent', async () => {
  const t = await reloaded(0);
  let pressed = false;
  const ux = createTurnUxCore({ game: t.game, onStatusChange: (state) => {
    if (!pressed && state.canRetry) { pressed = true; assert.equal(ux.stop(), true); }
  } });
  ux.refresh();
  await ux.reconcile();
  assert.deepEqual([pressed, t.p.ops.size, ux.getState().canRetry], [true, t.calls, true]);
});

test('stopped after the check, while the next seat is thinking: the last one is not asked', async () => {
  const t = await reloaded(0);
  t.tab.hang = true;
  const checking = t.ux.reconcile();
  await until(() => t.p.ops.size === t.calls + 1, 'the second seat');
  assert.equal(t.ux.stop(), true);
  t.p.last.settle(3, { status: 'stopped' });
  await checking;
  assert.equal(t.p.ops.size, t.calls + 1);
});

for (const when of ['during the check', 'as the check ends'])
  test(`gone to another chat ${when}: nothing is sent there`, async () => {
    const t = await reloaded(0, { answered: when !== 'during the check' });
    const leave = () => { Object.assign(t.p.transcript, { id: 'B', messages: [], contexts: [{ role: 'user', seq: 1, content: 'other', vars: {} }], revision: '1' }); t.tab.f.emit('conversation:switch', { conversationId: 'B' }); };
    let ux = t.ux;
    if (when === 'as the check ends') {
      let left = false;
      ux = createTurnUxCore({ game: t.game, onStatusChange: (state) => { if (!left && state.canRetry) { left = true; leave(); } } });
      ux.refresh();
    }
    const checking = ux.reconcile().catch((error) => error.code ?? error);
    if (when === 'during the check') { await sleep(30); leave(); t.call.settle(3); }
    await checking;
    await sleep(60);
    assert.equal(t.p.ops.size, t.calls);
  });

test('the bar closed as the check ends: nothing is sent', async () => {
  const t = await reloaded(0);
  const ux = createTurnUxCore({ game: t.game, onStatusChange: (state) => { if (state.canRetry) ux.dispose(); } });
  ux.refresh();
  await ux.reconcile();
  assert.equal(t.p.ops.size, t.calls);
});

// The page's records still name the first seat as out, while the second one was sent as well: its
// record was on its way to the store when the page went. (Under a limit a seat is sent only once
// its record is stored.)
async function recordLost() {
  const p = platform();
  const [old, before] = await p.begin();
  opened.push(old);
  const { call: first } = await p.running(old, before, undefined, seats);
  await sleep(40);
  old.travel = 30;
  old.fail = offline;
  first.settle(3);
  await until(() => p.last !== first, 'the second seat');
  await sleep(60);
  old.close();
  return { p, second: p.last };
}

for (const answered of [true, false])
  test(`the next seat was sent too and its record was lost with the page (${answered ? 'answered since' : 'still running'}): it is not sent again`, async () => {
    const { p, second } = await recordLost();
    if (answered) second.settle(3);
    const tab = p.open();
    opened.push(tab);
    const game = await p.play(tab);
    const ux = createTurnUxCore({ game });
    ux.refresh();
    assert.deepEqual([ux.getState().status, game.locked], ['needs_reconcile', null]);
    const calls = p.ops.size;
    await ux.reconcile();
    if (!answered) { second.settle(3); await sleep(60); }
    // The platform's list names a call the page's record does not: played on elsewhere, as far as it knows.
    assert.deepEqual([p.ops.size, game.locked], [calls, 'newer_progress']);
  });

// What a check answers is taken at its word only for steps waiting for a confirmation.
for (const [what, rows, unsent = true, sent = 0] of [
  ['never sent', [['applied', null, 2], ['stopped', 'confirmation_required', 0]], true, 1],
  ['never sent, by an older game-core that gives it another key', [['applied', null, 2], ['stopped', 'confirmation_required', 0]], false],
  ['refused for another reason', [['applied', null, 2], ['stopped', 'budget_exceeded', 0]]],
  ['stopped before it was sent', [['applied', null, 2], ['stopped', 'stopped', 0], ['stopped', 'confirmation_required', 0]]],
  ['with no charge known', [['applied', null, 2], ['stopped', 'confirmation_required', null], ['stopped', 'confirmation_required', 0]]],
  ['with nothing left', [['applied', null, 2]]],
]) test(`a check whose next step was ${what}: ${sent ? 'it follows' : 'nothing is sent'}`, async () => {
  let pending = { offset: 0, channel: 'context' }, retries = 0;
  const game = { locked: null, on: () => () => {}, turn: { run: async () => null,
    pending: () => pending, retryable: () => (pending ? null : { steps: [{ step: 'resolve' }], error: 'x', charge: 'some', ...(unsent ? { unsent } : {}) }), stop: () => false,
    resume: async () => { pending = null; return { rows: rows.map(([status, error, charged]) => ({ step: 'resolve', status, ...(error ? { error } : {}), charged, settled: charged === null ? null : true })), charged: 2 }; },
    retry: async () => { retries++; return { rows: [], charged: 0 }; },
  } };
  const ux = createTurnUxCore({ game });
  ux.refresh();
  await ux.reconcile();
  assert.equal(retries, sent);
});

test('the answer of the seat that follows is told as any other: a failure offers Retry', async () => {
  const t = await reloaded(1, { def: strict() });
  t.tab.hang = true;
  const checking = t.ux.reconcile();
  await until(() => t.p.ops.size === t.calls + 1, 'the third seat');
  t.p.last.settle(3, { status: 'failed', toolCall: null, error: 'UPSTREAM' });
  await checking;
  const { status, canRetry } = t.ux.getState();
  assert.deepEqual([FAILED.includes(status), canRetry, t.game.state.value], [true, true, 9]);
  assert.equal(t.p.ops.size, t.calls + 1);
});

// The seats that follow keep the key of their first request: whoever else sends one of them (the
// page that is still open elsewhere, a request that was on its way when the page went) sends the
// same request, and the platform charges it once.
/** The platform as it is: one key names one request, and another request under it is refused. */
function strictKeys(tab, sent) {
  const { run } = tab.sdk.context;
  tab.sdk.context.run = (context, vars, options) => {
    const text = JSON.stringify([context, vars, options.instance ?? null, options.tool ?? null]);
    if (sent.has(options.idempotencyKey) && sent.get(options.idempotencyKey) !== text) {
      sent.set('refused', options.idempotencyKey);
      return Promise.reject(Object.assign(new Error('another request'), { code: 'CONFLICT' }));
    }
    sent.set(options.idempotencyKey, text);
    return run(context, vars, options);
  };
}
const charged = (p) => p.transcript.contexts.filter(({ role }) => role === 'assistant').reduce((sum, entry) => sum + entry.charged, 0);

for (const first of ['the page that checked', 'the page that was playing'])
  test(`the game is open on two pages when the answer comes, ${first} asks the next seat first: each seat is charged once`, async () => {
    const p = platform();
    const sent = new Map();
    const [a, playing] = await p.begin();
    opened.push(a);
    const before = p.ops.size;
    strictKeys(a, sent);
    const { run } = a.sdk.context;
    let asked = 0;
    a.sdk.context.run = async (...args) => {
      if (++asked === 2 && first === 'the page that checked') await until(() => p.ops.size > before + 1, 'the other page');
      return run(...args);
    };
    a.hang = true;
    const turn = playing.turn.run(seats).catch((error) => error.code);
    await until(() => p.ops.size === before + 1, 'the first seat');
    await sleep(40);
    const b = p.open();
    opened.push(b);
    strictKeys(b, sent);
    if (first === 'the page that was playing') { const go = b.sdk.context.run; let n = 0; b.sdk.context.run = async (...args) => { if (++n === 2) await until(() => p.ops.size > before + 1, 'the other page'); return go(...args); }; }
    const game = await p.play(b);
    const ux = createTurnUxCore({ game });
    ux.refresh();
    const checking = ux.reconcile().catch((error) => error.code);
    await sleep(60);
    a.hang = false;
    p.last.settle(3);
    await checking;
    await turn;
    assert.deepEqual([p.ops.size - before, charged(p), sent.get('refused')], [3, 8, undefined], [...p.ops.keys()].join(' '));
    // One page has played the turn to its end, and the other says there is newer progress.
    assert.deepEqual([playing, game].map(({ locked, state }) => [locked, state.value]).sort(([x]) => (x ? 1 : -1)), [[null, 12], ['newer_progress', 6]]);
    // Once that page has saved, a page opened after it plays on, and nothing is paid twice.
    await sleep(2500);
    const tab = p.open();
    opened.push(tab);
    const again = await p.play(tab);
    assert.deepEqual([again.locked, again.state.value, p.ops.size - before], [null, 12, 3]);
  });

test('the next seat left with the page and arrives after the check: it is charged once', async () => {
  const p = platform();
  const [old, before] = await p.begin();
  opened.push(old);
  const { call } = await p.running(old, before, undefined, seats);
  await sleep(40);
  old.travel = 30;
  old.fail = offline;
  const { run } = old.sdk.context;
  let arrive;
  old.sdk.context.run = (...args) => new Promise((resolve) => { arrive = () => { old.hang = false; resolve(run(...args)); }; });
  call.settle(3);
  await until(() => arrive, 'the second seat to leave');
  await sleep(60);
  old.close();
  const calls = p.ops.size;
  const tab = p.open();
  opened.push(tab);
  const game = await p.play(tab);
  const ux = createTurnUxCore({ game });
  ux.refresh();
  await ux.reconcile();
  arrive();
  await sleep(40);
  assert.deepEqual([ux.getState().status, game.state.value, p.ops.size - calls, charged(p)], ['ready', 12, 2, 8]);
});

test('checked, then closed before the next seat went: it keeps its key for the page after', async () => {
  const t = await reloaded(0);
  await t.game.turn.resume({ manual: true });
  await t.game.save.checkpoint();
  t.tab.close();
  const tab = t.p.open();
  opened.push(tab);
  const game = await t.p.play(tab);
  assert.equal(game.turn.pending(), null);
  await game.turn.retry();
  assert.deepEqual([...t.p.ops.keys()].map((key) => key.split(':').slice(-3).join(':')).slice(-2), ['2:1:0', '2:2:0']);
  assert.equal(game.state.value, 12);
});

test('a seat never sent that fails when it is sent: Retry is another request', async () => {
  const t = await reloaded(1, { def: strict() });
  t.tab.hang = true;
  const checking = t.ux.reconcile();
  await until(() => t.p.ops.size === t.calls + 1, 'the third seat');
  t.p.last.settle(3, { status: 'failed', toolCall: null, error: 'UPSTREAM' });
  await checking;
  t.tab.hang = false;
  await t.ux.retry();
  assert.deepEqual([t.p.ops.size, t.game.state.value, t.ux.getState().status], [t.calls + 2, 12, 'ready']);
});

test('a limit given to the retry of a seat never sent makes it another request', async () => {
  const t = await reloaded(0);
  await t.game.turn.resume({ manual: true });
  await t.game.turn.retry({ maxCharge: 40 });
  assert.match([...t.p.ops.keys()].at(-1), /:r1$/);
  assert.equal(t.game.state.value, 12);
});

test('the next step talks to the main chat: that waits for the player', async () => {
  const p = platform();
  const [old, before] = await p.begin();
  opened.push(old);
  const { call } = await p.running(old, before, undefined, [{ step: 'resolve' }, { step: 'main' }]);
  await sleep(40);
  old.close();
  call.settle(3);
  const tab = p.open();
  opened.push(tab);
  let said = 0;
  tab.sdk.message.send = async () => { said++; };
  const game = await p.play(tab);
  const ux = createTurnUxCore({ game });
  ux.refresh();
  await ux.reconcile();
  assert.deepEqual([said, ux.getState().canRetry, game.state.value], [0, true, 6]);
});

for (const press of ['reconcile', 'retry']) for (const hops of [0, 1, 2, 3])
  test(`${press}(): a stop ${hops} microtasks after the check ended holds`, async () => {
    const t = await reloaded(0);
    let stopped = null;
    const ux = createTurnUxCore({ game: t.game, onStatusChange: (state) => {
      if (stopped !== null || !state.canRetry) return;
      stopped = (async () => { for (let i = 0; i < hops; i++) await null; return ux.stop(); })();
    } });
    ux.refresh();
    await ux[press]();
    assert.deepEqual([await stopped, t.p.ops.size], [true, t.calls]);
  });

test('the seat was taken back from the platform\'s list and the card played its default move: the rest waits', async () => {
  const t = await reloaded(0, { answered: false });
  t.call.settle(3, { status: 'stopped', toolCall: null });
  await t.ux.reconcile();
  assert.equal(t.p.ops.size, t.calls);
});

const names = (p) => [...p.ops.keys()].map((key) => key.split(':').slice(3).join(':'));
/** A turn whose first try failed is being tried again, under :r1, on a platform that knows its keys. */
async function triedAgain() {
  const p = platform();
  const [tab, game] = await p.begin(strict());
  const sent = new Map();
  opened.push(tab);
  strictKeys(tab, sent);
  const first = await p.running(tab, game, undefined, seats);
  first.call.settle(3, { status: 'failed', toolCall: null, error: 'UPSTREAM' });
  await first.result;
  return { p, tab, game, sent };
}
/** Press what the bar offers until the turn is over, at most n times. */
async function press(ux, n) {
  let i = 0;
  for (; i < n && ux.getState().status !== 'ready'; i++) await (ux.getState().status === 'needs_reconcile' ? ux.reconcile() : ux.retry()).catch(() => {});
  return i;
}

test('the page went before a wrong answer was sent back to be put right: that seat was sent, so Retry is a new request', async () => {
  const { p, tab: old, game: before, sent } = await triedAgain();
  before.on('turn:step', (row) => { if (row.status === 'failed') old.close(); });
  let n = p.sends;
  const going = before.turn.retry().catch(() => {});
  await until(() => p.sends > n, 'the first seat');
  await sleep(20);
  n = p.sends;
  p.last.settle(3);
  await until(() => p.sends > n, 'the second seat');
  await sleep(20);
  p.last.settle(0, { toolCall: { valid: true, name: 'move', args: { by: 0 } } });
  await Promise.race([going, sleep(300)]);
  const tab = p.open();
  opened.push(tab);
  strictKeys(tab, sent);
  const game = await p.play(tab, strict());
  const ux = createTurnUxCore({ game });
  ux.refresh();
  await press(ux, 3);
  assert.deepEqual([ux.getState().status, game.state.value, sent.get('refused')], ['ready', 12, undefined], names(p).join(' '));
});

test('another page sent the seat and its answer left the list since: Retry does not ask for that answer for ever', async () => {
  const { p, tab: a, game: playing } = await triedAgain();
  let n = p.sends;
  const going = playing.turn.retry().catch(() => {});
  await until(() => p.sends > n, 'the first seat');
  await sleep(30);
  const b = p.open();
  opened.push(b);
  const game = await p.play(b, strict());
  const checking = game.turn.resume({ manual: true });
  await sleep(20);
  p.last.settle(3);
  await checking;
  // By name: on a busy machine the other page's check of the first seat may be the last one sent.
  const seat = (name) => [...p.ops].find(([key]) => key.endsWith(`:${name}`))[1];
  await until(() => names(p).includes('2:1:0:r1'), 'the second seat');
  seat('2:1:0:r1').settle(3);
  await until(() => names(p).includes('2:2:0:r1'), 'the third seat');
  a.close();
  seat('2:2:0:r1').settle(3);
  await going;
  p.transcript.contexts.splice(p.transcript.contexts.findIndex(({ role, vars }) => role === 'user' && vars.hg?.operation.endsWith(':2:1:0:r1')));
  const ux = createTurnUxCore({ game });
  ux.refresh();
  await press(ux, 5);
  assert.deepEqual([ux.getState().status, game.state.value], ['ready', 12], names(p).join(' '));
});

for (const slots of [true, false])
  test(`the seats that followed are saved when the bar is ready again, ${slots ? 'with no room for the record of the call' : 'without save slots'}`, async () => {
    const p = platform();
    const [old, before] = await p.begin(definition(), { slots });
    opened.push(old);
    const { call } = await p.running(old, before, undefined, seats);
    old.f.emit('save:flush');
    await before.save.checkpoint().catch(() => {});
    old.close();
    await sleep(40);
    call.settle(3);
    const tab = p.open();
    opened.push(tab);
    const { set } = tab.sdk.save;
    tab.sdk.save.set = async (key, value) => { if (key === 'hg-live') throw offline(); return set(key, value); };
    const game = await p.play(tab, definition(), { slots });
    const ux = createTurnUxCore({ game });
    ux.refresh();
    await ux.reconcile();
    assert.deepEqual([ux.getState().status, game.state.value], ['ready', 12]);
    tab.fail = offline;
    tab.close();
    const again = await p.play(p.open(), definition(), { slots });
    assert.deepEqual([again.state.value, (await again.turn.run([{ step: 'resolve' }])).rows.at(-1).status, again.locked], [12, 'applied', null]);
  });
