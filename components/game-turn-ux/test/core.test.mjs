import test from 'node:test';
import assert from 'node:assert/strict';
import { createTurnUxCore, STATUSES, chargeOf } from '../src/core.mjs';
import { TURN_TEXT, FORBIDDEN, sentence, turnLocale } from '../src/copy.mjs';

// A fake game with game-core's direct turn path: run(steps) with no quote.
function fakeGame({ result, pending = null, locked = null, throws = null } = {}) {
  const calls = [], handlers = new Map();
  const game = {
    locked,
    calls,
    emit(type, payload) { for (const cb of handlers.get(type) || []) cb(payload); },
    on(type, cb) { if (!handlers.has(type)) handlers.set(type, new Set()); handlers.get(type).add(cb); return () => handlers.get(type).delete(cb); },
    turn: {
      pending: () => (typeof pending === 'function' ? pending() : pending),
      async run(steps, opts) { calls.push(['run', steps, opts]); if (throws) throw throws; return typeof result === 'function' ? result(steps) : result; },
      async resume(opts) { calls.push(['resume', opts]); return game.resumeResult ?? null; },
      async plan() { calls.push(['plan']); throw Error('no quotes'); },
    },
  };
  return game;
}
const ok = { rows: [{ step: 'think', status: 'applied', charged: 3, settled: true }], charged: 3 };
const stopped = (error, extra = {}) => ({ rows: [{ step: 'think', channel: 'context', status: 'stopped', charged: 0, settled: true, error, ...extra }], charged: 0 });
function timers() {
  const q = [];
  return { q, setTimer: (fn, ms) => { q.push({ fn, ms }); return q.length; }, clearTimer: () => { q.length = 0; },
    tick() { const t = q.shift(); t?.fn(); } };
}
function make(gameOpts, extra = {}) {
  const game = fakeGame(gameOpts), seen = [], t = timers();
  const core = createTurnUxCore({ game, onStatusChange: (s) => seen.push(s), setTimer: t.setTimer, clearTimer: t.clearTimer, ...extra });
  return { game, core, seen, t };
}

test('execute runs the steps straight away with no quote and returns to ready', async () => {
  const { game, core, seen } = make({ result: ok });
  const r = await core.execute([{ step: 'think', input: { x: 1 }, actorLabel: 'Seer' }]);
  assert.equal(r, ok);
  assert.deepEqual(game.calls, [['run', [{ step: 'think', input: { x: 1 } }], undefined]]);
  assert.deepEqual(seen.map((s) => s.status), ['running', 'ready']);
  assert.equal(seen[0].actorLabel, 'Seer');
});

test('the running label follows each finished step', async () => {
  let release;
  const game = fakeGame({ result: () => new Promise((r) => { release = r; }) });
  const seen = [];
  const core = createTurnUxCore({ game, onStatusChange: (s) => seen.push(s) });
  const p = core.execute([{ step: 'a', actorLabel: 'P1' }, { step: 'b', actorLabel: 'P2' }]);
  await new Promise((r) => setImmediate(r));
  game.emit('turn:step', { step: 'a', status: 'applied' });
  release(ok);
  await p;
  assert.deepEqual(seen.filter((s) => s.status === 'running').map((s) => s.actorLabel), ['P1', 'P2']);
});

test('each refusal maps to its own status', async () => {
  const cases = [
    [stopped('INSUFFICIENT'), 'insufficient'],
    [stopped('MODEL_UNSUPPORTED'), 'tool_unsupported'],
    [stopped('tool_mode_unsupported'), 'tool_unsupported'],
    [stopped('PAUSED'), 'rate_limited'],
    [stopped('RATE_LIMITED'), 'rate_limited'],
  ];
  for (const [result, status] of cases) {
    const { core } = make({ result });
    await core.execute([{ step: 'think' }]);
    assert.equal(core.getState().status, status, result.rows[0].error);
  }
});

test('retryAfter counts down each second and returns to ready at zero', async () => {
  const { core, t, seen } = make({ result: stopped('RATE_LIMITED', { retryAfter: 3 }) });
  await core.execute([{ step: 'think' }]);
  assert.deepEqual([core.getState().status, core.getState().retryAfterSec], ['rate_limited', 3]);
  assert.equal(await core.execute([{ step: 'think' }]), null, 'the main button waits for the countdown');
  t.tick(); assert.equal(core.getState().retryAfterSec, 2);
  t.tick(); assert.equal(core.getState().retryAfterSec, 1);
  t.tick(); assert.equal(core.getState().status, 'ready');
  assert.equal(t.q.length, 0);
  assert.deepEqual(seen.filter((s) => s.status === 'rate_limited').map((s) => s.retryAfterSec), [3, 2, 1]);
  const plain = make({ result: stopped('PAUSED') });
  await plain.core.execute([{ step: 'think' }]);
  assert.equal(plain.core.getState().retryAfterSec, undefined, 'no number when the platform gave none');
  // Without a wait time the bar must not stay rate_limited (the card disables its
  // button there): one quiet 15 s timer, then ready.
  assert.deepEqual(plain.t.q.map((x) => x.ms), [15000]);
  plain.t.tick();
  assert.equal(plain.core.getState().status, 'ready');
  assert.equal(plain.t.q.length, 0);
  assert.equal(plain.seen.filter((s) => s.status === 'rate_limited').length, 1, 'no countdown updates');
});

test('a failure tells charged, not charged and unknown apart', async () => {
  const none = make({ result: { rows: [{ step: 'think', status: 'failed', charged: 0, settled: true, error: 'failed' }], charged: 0 } });
  await none.core.execute([{ step: 'think' }]);
  assert.deepEqual([none.core.getState().status, none.core.getState().charge], ['failed_uncharged', 'none']);
  const some = make({ result: { rows: [{ step: 'a', status: 'applied', charged: 2, settled: true }, { step: 'b', status: 'failed', charged: 0, settled: true }], charged: 2 } });
  await some.core.execute([{ step: 'a' }, { step: 'b' }]);
  // Step a was applied and charged; the failed step b itself was charged nothing (12-20: a
  // vote round's fifth seat failed free, and the bar said it was charged).
  assert.deepEqual([some.core.getState().status, some.core.getState().charge, some.core.getState().turnCharge], ['failed_uncharged', 'none', 'some']);
  const own = make({ result: { rows: [{ step: 'a', status: 'applied', charged: 2, settled: true }, { step: 'b', status: 'failed', charged: 1, settled: true }], charged: 3 } });
  await own.core.execute([{ step: 'a' }, { step: 'b' }]);
  assert.deepEqual([own.core.getState().status, own.core.getState().charge, own.core.getState().turnCharge], ['failed_charged', 'some', undefined]);
  const unknown = make({ result: { rows: [{ step: 'think', status: 'failed', charged: null, settled: null }], charged: null } });
  await unknown.core.execute([{ step: 'think' }]);
  assert.deepEqual([unknown.core.getState().status, unknown.core.getState().charge], ['failed_charged', 'unknown']);
  assert.equal(chargeOf({ rows: [{ status: 'failed', charged: 0, settled: false }], charged: 0 }), 'unknown');
});

test('an unfinished turn at mount shows needs_reconcile with no network call', async () => {
  const { game, core } = make({ pending: { step: 'think', channel: 'context', state: 'in-flight' } });
  assert.equal(core.getState().status, 'needs_reconcile');
  assert.deepEqual(game.calls, [], 'mount reads only the local journal');
  assert.equal(await core.execute([{ step: 'think' }]), null);
  assert.deepEqual(game.calls, []);
});

test('reconcile asks the platform only when called, with manual: true', async () => {
  let pending = { step: 'think', channel: 'context', state: 'in-flight' };
  const { game, core } = make({ pending: () => pending });
  game.resumeResult = ok;
  pending = null;
  await core.reconcile();
  assert.deepEqual(game.calls, [['resume', { manual: true }]]);
  assert.equal(core.getState().status, 'ready');
});

test('an unresolved step after a run asks for a reconcile', async () => {
  let pending = null;
  const { core } = make({ pending: () => pending, result: () => { pending = { step: 'think', channel: 'context', state: 'in-flight' }; return { rows: [{ step: 'think', status: 'unknown', charged: null, settled: null, error: 'confirmation_unavailable' }], charged: null }; }  }, { autoRetry: 0 });
  await core.execute([{ step: 'think' }]);
  assert.equal(core.getState().status, 'needs_reconcile');
});

test('progress locks show locked; with the barrier on the card they are left to it', async () => {
  const atMount = make({ locked: 'newer_progress' });
  assert.deepEqual([atMount.core.getState().status, atMount.core.getState().code], ['locked', 'newer_progress']);
  const later = make({ result: { rows: [{ step: 'think', status: 'unknown', charged: null, settled: null, error: 'progress_unverified' }], charged: null } });
  await later.core.execute([{ step: 'think' }]);
  assert.deepEqual([later.core.getState().status, later.core.getState().code], ['locked', 'progress_unverified']);
  const event = make();
  event.game.emit('turn:needs-attention', { error: 'newer_progress' });
  assert.equal(event.core.getState().status, 'locked');
  const withBarrier = make({ locked: 'newer_progress' }, { barrier: true });
  assert.equal(withBarrier.core.getState().status, 'ready');
  const main = make({ result: { rows: [{ step: 'say', channel: 'main', status: 'failed', charged: 0, settled: true, delivery: 'not_sent' }], charged: 0 } }, { barrier: true });
  await main.core.execute([{ step: 'say' }]);
  assert.equal(main.core.getState().status, 'ready', 'main-chat failures are the barrier dialogs');
});

test('invalid input is the card\'s own check and clears back to ready', () => {
  const { core } = make();
  assert.equal(core.setInvalid('Pick a target first'), true);
  assert.deepEqual([core.getState().status, core.getState().message], ['invalid_input', 'Pick a target first']);
  core.clearInvalid();
  assert.equal(core.getState().status, 'ready');
});

// game-core marks an error thrown before the call reached the model with sent: false and
// charged: 0, so nothing went out, nothing was charged, and Retry sends the same steps again.
test('a player cancel returns to ready; a run refused before sending was not sent', async () => {
  const cancelled = make({ result: stopped('cancelled') });
  await cancelled.core.execute([{ step: 'think' }]);
  assert.equal(cancelled.core.getState().status, 'ready');
  const thrown = make({ throws: Object.assign(Error('Conversation changed'), { code: 'conversation_changed', sent: false, charged: 0 }) });
  await assert.rejects(thrown.core.execute([{ step: 'think' }]), /Conversation changed/);
  assert.deepEqual([thrown.core.getState().status, thrown.core.getState().charge, thrown.core.getState().code], ['failed_uncharged', 'none', 'not_sent']);
  assert.equal(thrown.core.getState().error.code, 'HR-SWITCHED');
  assert.equal(thrown.core.getState().canRetry, undefined, 'a switched chat is not retried in the new one');
  thrown.core.dismiss();
  assert.equal(thrown.core.getState().status, 'ready');
});

// Intentional change in 1.4.0: an error with no sent: false may have gone out, so the charge is
// unknown and there is no Retry unless game-core keeps the turn as retryable.
test('a thrown run that may have gone out shows an unknown charge and no blind Retry', async () => {
  const thrown = make({ throws: Error('socket closed') });
  await assert.rejects(thrown.core.execute([{ step: 'think' }]), /socket closed/);
  const st = thrown.core.getState();
  assert.deepEqual([st.status, st.charge, st.error.key, st.canRetry], ['failed_charged', 'unknown', 'result_unknown', undefined]);
  assert.equal(st.error.message, 'socket closed');
});

test('all ten statuses are reachable', async () => {
  const reached = new Set();
  const note = (core) => reached.add(core.getState().status);
  for (const [opts, steps] of [
    [{ result: ok }, true], [{ result: stopped('INSUFFICIENT') }, true], [{ result: stopped('MODEL_UNSUPPORTED') }, true],
    [{ result: stopped('PAUSED') }, true], [{ result: stopped('failed') }, true],
    [{ result: { rows: [{ step: 't', status: 'failed', charged: 1, settled: true }], charged: 1 } }, true],
    [{ pending: { step: 't', channel: 'context', state: 'in-flight' } }, false], [{ locked: 'newer_progress' }, false],
  ]) {
    const { core, seen } = make(opts);
    if (steps) await core.execute([{ step: 't' }]);
    for (const s of seen) reached.add(s.status);
    note(core);
  }
  const { core } = make();
  core.setInvalid('x'); note(core);
  assert.deepEqual([...reached].sort(), [...STATUSES].sort());
});

test('the run log carries step, actor and status, never amounts', async () => {
  const { core } = make({ result: { rows: [{ step: 'a', status: 'applied', charged: 4, settled: true }, { step: 'b', status: 'failed', charged: 2, settled: true }], charged: 6 } });
  await core.execute([{ step: 'a', actorLabel: 'P1' }, { step: 'b', actorLabel: 'P2' }]);
  const logged = core.getRunLog();
  assert.deepEqual(logged, [{ turn: 1, step: 'a', actorLabel: 'P1', status: 'applied' }, { turn: 1, step: 'b', actorLabel: 'P2', status: 'failed' }]);
  assert.ok(!JSON.stringify(logged).includes('charge'));
});

test('every status has its own sentence in every locale, and only the two locks share one', () => {
  const states = [
    { status: 'invalid_input' }, { status: 'running' }, { status: 'insufficient' }, { status: 'tool_unsupported' },
    { status: 'rate_limited' }, { status: 'rate_limited', retryAfterSec: 5 }, { status: 'needs_reconcile' },
    { status: 'locked', code: 'newer_progress' },
    { status: 'failed_uncharged' }, { status: 'failed_charged', charge: 'some' }, { status: 'failed_charged', charge: 'unknown' },
  ];
  for (const [lang, text] of Object.entries(TURN_TEXT)) {
    const lines = states.map((s) => sentence(s, text));
    assert.ok(lines.every((l) => l.length > 0), lang);
    assert.equal(new Set(lines).size, lines.length, `${lang}: no two causes share a sentence`);
    // Both locks ask for the same thing, a reload, in the same words.
    assert.equal(sentence({ status: 'locked', code: 'progress_unverified' }, text), sentence({ status: 'locked', code: 'newer_progress' }, text));
    assert.equal(sentence({ status: 'ready' }, text), '');
    assert.equal(sentence({ status: 'running', actorLabel: 'Seat 3' }, text).includes('Seat 3'), true);
  }
});

test('no wording mentions estimates, limits, maximum charges or free', () => {
  for (const [lang, text] of Object.entries(TURN_TEXT)) {
    for (const [key, value] of Object.entries(text)) {
      for (const word of FORBIDDEN) assert.ok(!value.toLowerCase().includes(word.toLowerCase()), `${lang}.${key} contains ${word}`);
    }
  }
});

test('locales resolve like the barrier', () => {
  assert.equal(turnLocale('zh-TW'), 'zh-Hant');
  assert.equal(turnLocale('zh-CN'), 'zh-Hans');
  assert.equal(turnLocale('ja-JP'), 'ja');
  assert.equal(turnLocale('fr'), 'en');
});

test('the module loads in Node without a document', async () => {
  assert.equal(typeof globalThis.document, 'undefined');
  const mod = await import('../src/index.mjs');
  assert.equal(typeof mod.createTurnUx, 'function');
  const ux = mod.createTurnUx({ game: fakeGame(), locale: 'ko' });
  assert.equal(ux.locale, 'ko');
  assert.equal(typeof ux.renderBanner, 'function');
});

test('every locale provides a skip label and none mentions forbidden words', () => {
  for (const [lang, text] of Object.entries(TURN_TEXT)) {
    assert.equal(typeof text.skip, 'string', `${lang} must define skip`);
    assert.ok(text.skip.length > 0, `${lang}.skip must be non-empty`);
    for (const word of FORBIDDEN) assert.ok(!text.skip.toLowerCase().includes(word.toLowerCase()), `${lang}.skip contains ${word}`);
  }
});

test('onSkip exposes canSkip on failure statuses only and skip() respects return value and guards', async () => {
  const withoutSkip = make({ result: stopped('failed') });
  await withoutSkip.core.execute([{ step: 'think' }]);
  assert.equal(withoutSkip.core.getState().canSkip, undefined);
  assert.equal(await withoutSkip.core.skip(), false);
  assert.equal(withoutSkip.core.getState().status, 'failed_uncharged');

  let calls = 0;
  let received = null;
  const withSkip = make({ result: stopped('failed') }, {
    onSkip: (st) => { calls += 1; received = st; },
  });
  assert.equal(await withSkip.core.skip(), false, 'cannot skip while ready');
  await withSkip.core.execute([{ step: 'think' }]);
  assert.equal(withSkip.core.getState().status, 'failed_uncharged');
  assert.equal(withSkip.core.getState().canSkip, true);
  assert.equal(await withSkip.core.skip(), true);
  assert.equal(calls, 1);
  assert.equal(received.status, 'failed_uncharged');
  assert.equal(withSkip.core.getState().status, 'ready');

  const aborted = make({ result: stopped('INSUFFICIENT') }, { onSkip: () => false });
  await aborted.core.execute([{ step: 'think' }]);
  assert.equal(aborted.core.getState().canSkip, true);
  assert.equal(await aborted.core.skip(), false);
  assert.equal(aborted.core.getState().status, 'insufficient', 'returning false keeps the failure notice open');

  let release;
  let asyncCalls = 0;
  let switchCalls = 0;
  const concurrent = make({ result: stopped('MODEL_UNSUPPORTED') }, {
    onSwitchModel: () => { switchCalls += 1; },
    onSkip: () => new Promise((r) => { asyncCalls += 1; release = r; }),
  });
  await concurrent.core.execute([{ step: 'think' }]);
  const first = concurrent.core.skip();
  const second = concurrent.core.skip();
  assert.equal(await second, false, 'second click while skipping is ignored');
  assert.equal(await concurrent.core.retry(), null, 'retry is blocked while async onSkip is in flight');
  assert.equal(await concurrent.core.reconcile(), null, 'reconcile is blocked while async onSkip is in flight');
  assert.equal(await concurrent.core.switchModel(), false, 'switchModel is blocked while async onSkip is in flight');
  assert.equal(switchCalls, 0);
  release();
  assert.equal(await first, true);
  assert.equal(asyncCalls, 1);
  assert.equal(concurrent.core.getState().status, 'ready');

  const pending = make({ pending: { step: 'think', channel: 'context', state: 'in-flight' } }, {
    onSkip: () => { throw new Error('must not skip while needs_reconcile'); },
  });
  assert.equal(pending.core.getState().status, 'needs_reconcile');
  assert.equal(pending.core.getState().canSkip, undefined);
  assert.equal(await pending.core.skip(), false);
});

test('a game without the direct turn path is refused', () => {
  assert.throws(() => createTurnUxCore({ game: {} }), /turn\.run/);
});

test('a kept failure that names context_full comes back after a reload as CONTEXT-FULL with no Retry', async () => {
  // game-core keeps the failed tail across a reload; retryable() carries the refusal's reason.
  const game = fakeGame({ result: ok });
  game.turn.retryable = () => ({ channel: 'context', charge: 'none', error: 'LIMIT_REACHED', reason: 'context_full', steps: [{ step: 'speak_ai_1' }] });
  game.turn.retry = async () => ok;
  const core = createTurnUxCore({ game, onSwitchModel: () => {}, onSkip: () => {} });
  const st = core.getState();
  assert.deepEqual([st.status, st.error?.key, st.error?.code, st.canRetry, st.canSwitchModel, st.canSkip],
    ['failed_uncharged', 'context_full', 'HR-CONTEXT-FULL', undefined, true, true]);
  core.dispose();
});

test("an earlier automatic attempt's charge on the failed step still counts; other steps' do not", async () => {
  const charged = { rows: [{ step: 'b', status: 'failed', charged: 1, settled: true, error: 'failed' }], charged: 1 };
  const free = { rows: [{ step: 'b', status: 'failed', charged: 0, settled: true, error: 'failed' }], charged: 0 };
  const first = { rows: [{ step: 'a', status: 'applied', charged: 2, settled: true }, { step: 'b', status: 'failed', charged: 0, settled: true, error: 'failed' }], charged: 2 };
  for (const [retries, expected] of [[[charged], ['failed_charged', 'some']], [[free], ['failed_uncharged', 'none']]]) {
    const { game, core, t } = make({ result: first }, { autoRetry: 1 });
    const queue = [...retries];
    game.turn.retryable = () => ({ steps: [{ step: 'b' }], error: 'failed', charge: 'some' });
    game.turn.retry = async () => queue.shift();
    const running = core.execute([{ step: 'a' }, { step: 'b' }]);
    await new Promise((r) => setTimeout(r, 0));
    while (t.q.length) { t.tick(); await new Promise((r) => setTimeout(r, 0)); }
    await running;
    await new Promise((r) => setTimeout(r, 0));
    const st = core.getState();
    assert.deepEqual([st.status, st.charge], expected, JSON.stringify(st));
    assert.equal(st.turnCharge ?? st.charge, 'some');
  }
});

test("a kept failure uses the failed step's own charge when game-core gives it", () => {
  for (const [info, expected] of [
    [{ steps: [{ step: 'b' }], error: 'failed', charge: 'some', stepCharge: 'none' }, ['failed_uncharged', 'none', 'some']],
    [{ steps: [{ step: 'b' }], error: 'failed', charge: 'some' }, ['failed_charged', 'some', undefined]],
  ]) {
    const { game, core } = make({ result: ok });
    game.turn.retryable = () => info;
    const st = core.refresh();
    assert.deepEqual([st.status, st.charge, st.turnCharge], expected);
  }
});

// Review of 1.9.0: every way a failure ends up on the bar uses the failed step's own charge.
const voteRound = { rows: [{ step: 'a', status: 'applied', charged: 2, settled: true }, { step: 'b', status: 'failed', charged: 0, settled: true, error: 'failed' }], charged: 2 };
async function settleAll(running, t) {
  for (let i = 0; i < 50; i++) { await new Promise((r) => setTimeout(r, 0)); while (t.q.length) t.tick(); }
  return running;
}

test('a check that finds nothing after an automatic retry keeps the step free', async () => {
  let pend = null;
  const { game, core, t } = make({ result: voteRound, pending: () => pend }, { autoRetry: 1 });
  game.turn.retryable = () => (pend ? null : { steps: [{ step: 'b' }], error: 'failed', charge: 'none', stepCharge: 'none' });
  game.turn.retry = async () => { pend = { channel: 'context', step: 'b' }; return { rows: [{ step: 'b', status: 'unknown', charged: null, settled: null, error: 'NETWORK' }], charged: null }; };
  game.turn.resume = async () => { pend = null; return null; };
  await settleAll(core.execute([{ step: 'a' }, { step: 'b' }]), t);
  const st = core.getState();
  // The check found b's retry was never admitted: b was charged nothing; a was.
  assert.deepEqual([st.status, st.charge, st.turnCharge], ['failed_uncharged', 'none', 'some']);
});

test('a not-sent retry after a free failure says the step was charged nothing', async () => {
  const { game, core, t } = make({ result: voteRound }, { autoRetry: 1 });
  game.turn.retryable = () => ({ steps: [{ step: 'b' }], error: 'failed', charge: 'some', stepCharge: 'none' });
  game.turn.retry = async () => { throw Object.assign(new Error('Pending turn exceeds the storage budget'), { code: 'save_over_budget', sent: false, charged: 0 }); };
  await settleAll(core.execute([{ step: 'a' }, { step: 'b' }]).catch((e) => e), t);
  const st = core.getState();
  assert.deepEqual([st.status, st.charge, st.turnCharge, st.code], ['failed_uncharged', 'none', 'some', 'not_sent']);
});

test('a wait that ends with the attempts used up keeps what the step was charged before it', async () => {
  const charged = { rows: [{ step: 'b', status: 'failed', charged: 3, settled: true, error: 'failed' }], charged: 3 };
  const { game, core, t } = make({ result: charged }, { autoRetry: 1 });
  // game-core's kept failure covers its last run only: the refused retry, charged nothing.
  game.turn.retryable = () => ({ steps: [{ step: 'b' }], error: 'RATE_LIMITED', charge: 'none', stepCharge: 'none' });
  game.turn.retry = async () => ({ rows: [{ step: 'b', status: 'stopped', charged: 0, settled: true, error: 'RATE_LIMITED', retryAfter: 1 }], charged: 0 });
  await settleAll(core.execute([{ step: 'b' }]), t);
  const st = core.getState();
  assert.deepEqual([st.status, st.charge], ['failed_charged', 'some']);
});

test('the bar and the log stay on a seat while its call is repaired', async () => {
  const { game, core, seen } = make({ result: null });
  game.turn.run = async () => {
    for (const row of [{ step: 'a', status: 'failed' }, { step: 'a', status: 'applied' }, { step: 'b', status: 'applied' }]) game.emit('turn:step', row);
    return { rows: [{ step: 'a', status: 'failed', charged: 1, settled: true }, { step: 'a', status: 'applied', charged: 1, settled: true },
      { step: 'b', status: 'applied', charged: 1, settled: true }], charged: 3 };
  };
  await core.execute([{ step: 'a', actorLabel: 'Seat 1' }, { step: 'b', actorLabel: 'Seat 2' }]);
  const labels = seen.filter((s) => s.status === 'running').map((s) => s.actorLabel);
  assert.deepEqual([...new Set(labels)], ['Seat 1', 'Seat 2']);
  assert.equal(labels.indexOf('Seat 2'), labels.lastIndexOf('Seat 1') + 1, JSON.stringify(labels));
  assert.deepEqual(core.getRunLog().map((r) => [r.step, r.actorLabel]), [['a', 'Seat 1'], ['a', 'Seat 1'], ['b', 'Seat 2']]);
});

test('after a final failure, the stopped steps of the same name keep their own seats in the log', async () => {
  const result = { rows: [{ step: 'resolve', status: 'failed', charged: 0, settled: true, error: 'failed' },
    { step: 'resolve', status: 'stopped', charged: 0, settled: true, error: 'previous_step_stopped' },
    { step: 'resolve', status: 'stopped', charged: 0, settled: true, error: 'previous_step_stopped' }], charged: 0 };
  const { core } = make({ result }, { autoRetry: 0 });
  await core.execute([{ step: 'resolve', actorLabel: 'Seat 1' }, { step: 'resolve', actorLabel: 'Seat 2' }, { step: 'resolve', actorLabel: 'Seat 3' }]);
  assert.deepEqual(core.getRunLog().map((r) => r.actorLabel), ['Seat 1', 'Seat 2', 'Seat 3']);
});

test('cancelled rows after a final failure keep their own seats; a not-sent seat is named by its place', async () => {
  const result = { rows: [{ step: 'resolve', status: 'failed', charged: 0, settled: true, error: 'failed' },
    { step: 'resolve', status: 'stopped', charged: 0, settled: true, error: 'cancelled' },
    { step: 'resolve', status: 'stopped', charged: 0, settled: true, error: 'cancelled' }], charged: 0 };
  const seats = [{ step: 'resolve', actorLabel: 'Seat 1' }, { step: 'resolve', actorLabel: 'Seat 2' }, { step: 'resolve', actorLabel: 'Seat 3' }];
  const { core } = make({ result }, { autoRetry: 0 });
  await core.execute(seats);
  assert.deepEqual(core.getRunLog().map((r) => r.actorLabel), ['Seat 1', 'Seat 2', 'Seat 3']);
  const err = Object.assign(new Error('x'), { code: 'save_over_budget', sent: false, charged: 2, step: 'resolve', stepIndex: 2, stepCharge: 'none' });
  const thrown = make({ throws: err }, { autoRetry: 0 });
  await assert.rejects(thrown.core.execute(seats));
  assert.equal(thrown.core.getState().error.actorLabel, 'Seat 3');
});

test('a repair stopped before sending stays on its seat in the log', async () => {
  const result = { rows: [{ step: 'resolve', status: 'failed', charged: 1, settled: true, error: 'failed' },
    { step: 'resolve', status: 'stopped', charged: 0, settled: true, error: 'NETWORK' },
    { step: 'resolve', status: 'stopped', charged: 0, settled: true, error: 'previous_step_stopped' },
    { step: 'resolve', status: 'stopped', charged: 0, settled: true, error: 'previous_step_stopped' }], charged: 1 };
  const { core } = make({ result }, { autoRetry: 0 });
  await core.execute([{ step: 'resolve', actorLabel: 'Seat 1' }, { step: 'resolve', actorLabel: 'Seat 2' }, { step: 'resolve', actorLabel: 'Seat 3' }]);
  assert.deepEqual(core.getRunLog().map((r) => r.actorLabel), ['Seat 1', 'Seat 1', 'Seat 2', 'Seat 3']);
});

// 1.11.0: a step whose result is unknown may have gone through, so Skip would put the card's
// move over the AI's. With nothing left to confirm or retry, the bar offers to check again.
test('an unknown result with nothing to confirm or retry offers a check, never Skip', async () => {
  const unknown = { rows: [{ step: 'think', channel: 'context', status: 'unknown', charged: null, settled: null, error: 'confirmation_unavailable' }], charged: null };
  const { core, game } = make({ result: unknown }, { autoRetry: 0, onSkip: () => true, onSwitchModel: () => {} });
  await core.execute([{ step: 'think' }]);
  let st = core.getState();
  assert.deepEqual([st.status, st.charge, st.error.key, st.canRetry, st.canSkip, st.canRecheck, st.canSwitchModel],
    ['failed_charged', 'unknown', 'result_unknown', undefined, undefined, true, true]);
  assert.equal(await core.skip(), false, 'skip() does nothing either');
  for (const [locale, text] of Object.entries(TURN_TEXT)) {
    assert.equal(sentence(st, text), text.failed_recheck, `${locale}: the step may have gone through, and how to check`);
  }
  // Nothing was found to confirm: the step was not applied and the card goes on from the game as it stands.
  assert.equal(await core.recheck(), null);
  st = core.getState();
  assert.equal(st.status, 'ready');
  assert.equal(game.calls.filter(([name]) => name === 'run').length, 1, 'the check sends nothing');
});

test('a check on an unknown result confirms a step the game now holds', async () => {
  let pending = null;
  const unknown = { rows: [{ step: 'think', channel: 'context', status: 'unknown', charged: null, settled: null, error: 'NETWORK' }], charged: null };
  const { core, game } = make({ pending: () => pending, result: unknown }, { autoRetry: 0 });
  await core.execute([{ step: 'think' }]);
  assert.equal(core.getState().canRecheck, true);
  pending = { step: 'think', channel: 'context', state: 'in-flight' };
  game.resumeResult = ok;
  const checked = core.recheck();
  pending = null;
  await checked;
  assert.ok(game.calls.some(([name]) => name === 'resume'), 'the step is confirmed, not sent again');
});

test('a failure whose result is known keeps Skip even when its charge is unknown', async () => {
  // A main reply that arrived with a move the game refused, and a seat failure after an earlier
  // attempt whose answer was lost: the step's own outcome is known, only the charge is not.
  for (const row of [
    { step: 'think', channel: 'main', status: 'failed', charged: null, settled: null, error: 'invalid_move' },
    { step: 'think', channel: 'context', status: 'failed', charged: null, settled: null, error: 'model_failed' },
  ]) {
    const { core } = make({ result: { rows: [row], charged: null } }, { autoRetry: 0, onSkip: () => true });
    await core.execute([{ step: 'think' }]);
    const st = core.getState();
    assert.equal(st.charge, 'unknown', row.channel);
    assert.equal(st.canSkip, true, row.channel);
    assert.equal(st.canRecheck, undefined, row.channel);
  }
});

test('a turn that threw after its call may have gone out offers a check and keeps its own reason', async () => {
  const full = Object.assign(new Error('Save value is too large'), { code: 'INVALID_ARGS' });
  const { core } = make({ throws: full }, { autoRetry: 0, onSkip: () => true });
  await core.execute([{ step: 'think' }]).catch(() => {});
  const st = core.getState();
  assert.deepEqual([st.status, st.charge, st.error.key, st.canSkip, st.canRecheck], ['failed_charged', 'unknown', 'save_full', undefined, true]);
  for (const [locale, text] of Object.entries(TURN_TEXT)) {
    assert.equal(sentence(st, text), text.failed_recheck_full, `${locale}: the full save is named, never as not sent`);
  }
  // A refusal of its own keeps its line and its next step.
  const out = make({ throws: Object.assign(new Error('signed out'), { code: 'UNAUTHORIZED' }) }, { autoRetry: 0, onSkip: () => true });
  await out.core.execute([{ step: 'think' }]).catch(() => {});
  const so = out.core.getState();
  assert.equal(so.canRecheck, true);
  assert.equal(sentence(so, TURN_TEXT.en).startsWith(TURN_TEXT.en.e_signed_out), true);
  // Refused before sending: the outcome is known, Skip stays.
  const before = make({ throws: Object.assign(new Error('Save value is too large'), { code: 'INVALID_ARGS', sent: false, charged: 0 }) }, { autoRetry: 0, onSkip: () => true });
  await before.core.execute([{ step: 'think' }]).catch(() => {});
  assert.equal(before.core.getState().canRecheck, undefined);
});

test('a known failure keeps Skip and offers no check', async () => {
  const known = make({ result: stopped('LIMIT_REACHED') }, { autoRetry: 0, onSkip: () => true });
  await known.core.execute([{ step: 'think' }]);
  assert.equal(known.core.getState().canSkip, true);
  assert.equal(known.core.getState().canRecheck, undefined);
});
