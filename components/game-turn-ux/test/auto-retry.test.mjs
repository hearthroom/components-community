// Automatic retries before the bar asks the player, on the real official/game-core turn path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../../game-core/src/index.mjs';
import { definition, fixture, model, tool } from '../../game-core/conformance/fixture.mjs';
import { createTurnUxCore, autoRetryPolicy, AUTO_RETRY_DEFAULT } from '../src/core.mjs';
import { createTurnUx } from '../src/index.mjs';
import { TURN_TEXT, sentence, FORBIDDEN } from '../src/copy.mjs';

function defNoFallback() {
  const base = definition();
  return { ...base, steps: { ...base.steps, resolve: { version: 1, channel: 'context', context: 'turn', tool, purpose: 'resolve' } } };
}

// Each entry of `plan` answers one call: 'ok', 'fail' (settled, nothing charged), 'fail-charged',
// or an error code to throw before sending (RATE_LIMITED, INSUFFICIENT…).
function scripted(plan, value = 4) {
  const f = fixture();
  const sent = [];
  f.sdk.context.run = async (_id, vars, opts) => {
    const next = plan.shift() ?? 'ok';
    if (next !== 'ok' && next !== 'fail' && next !== 'fail-charged') {
      throw Object.assign(new Error(next), { code: next, ...(next === 'RATE_LIMITED' ? { data: { retryAfter: 1 } } : {}) });
    }
    const callId = f.admit(vars);
    sent.push({ key: opts?.idempotencyKey, outcome: next });
    const seq = f.transcript.contexts.length + 1;
    if (next === 'ok') {
      f.transcript.contexts.push({ role: 'assistant', seq, callId, status: 'complete', settled: true, charged: 2 });
      return { ...model(value), callId };
    }
    const charged = next === 'fail-charged' ? 3 : 0;
    f.transcript.contexts.push({ role: 'assistant', seq, callId, status: 'failed', settled: true, charged });
    return { callId, status: 'failed', text: '', charged, settled: true, toolCall: null };
  };
  return { f, sent };
}

function manualTimers() {
  const q = [];
  return {
    q,
    setTimer: (fn, ms) => { q.push({ fn, ms }); return q.length; },
    clearTimer: () => { q.length = 0; },
  };
}
const flush = () => new Promise((r) => setImmediate(r));
// Waits in real time for what a test checks next, not a fixed number of event-loop turns:
// game-core hashes the state with WebCrypto, which finishes on another thread, so a busy
// machine (CI runs many test files at once) needs more turns than a quiet one.
async function until(cond, label = 'the condition', ms = 10_000) {
  const end = performance.now() + ms;
  while (!cond()) {
    if (performance.now() > end) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setImmediate(r));
  }
}
// Fires queued timers until the turn settles, recording each pause.
async function drive(promise, t) {
  let done = false;
  const out = promise.finally(() => { done = true; });
  const waits = [];
  while (!done) {
    await flush();
    const next = t.q.shift();
    if (next) { waits.push(next.ms); next.fn(); }
  }
  return { result: await out, waits };
}

async function newGame(seed, f) {
  const game = createGame(defNoFallback(), f.sdk, { seed });
  await game.save.restore();
  assert.equal(game.save.startNew(seed), true);
  return game;
}

test('policy: two attempts after 1 s and 3 s by default; a number, an object or 0 / false', () => {
  assert.deepEqual(autoRetryPolicy(), AUTO_RETRY_DEFAULT);
  assert.deepEqual({ ...autoRetryPolicy(undefined) }, { attempts: 2, toolAttempts: 0, delaysMs: [1000, 3000] });
  // 1.10.0: an AI that still made no valid move after its repairs is not retried on its own
  // unless the card says so (every try is charged).
  assert.equal(autoRetryPolicy(3).toolAttempts, 0);
  assert.equal(autoRetryPolicy({ toolFailures: 2 }).toolAttempts, 2);
  assert.equal(autoRetryPolicy({ toolFailures: 2 }).attempts, 2);
  assert.equal(autoRetryPolicy({ toolFailures: 99 }).toolAttempts, 5);
  assert.equal(autoRetryPolicy(false).toolAttempts, 0);
  assert.equal(autoRetryPolicy(0).attempts, 0);
  assert.equal(autoRetryPolicy(false).attempts, 0);
  assert.equal(autoRetryPolicy(3).attempts, 3);
  assert.equal(autoRetryPolicy(99).attempts, 5, 'capped so a card cannot spin forever');
  assert.equal(autoRetryPolicy(-1).attempts, 0);
  assert.deepEqual([...autoRetryPolicy({ attempts: 1, delaysMs: [500] }).delaysMs], [500]);
  assert.deepEqual([...autoRetryPolicy({ delaysMs: 'x' }).delaysMs], [1000, 3000]);
});

test('two upstream failures are retried on their own and the third attempt lands once', async () => {
  const { f, sent } = scripted(['fail', 'fail', 'ok']);
  const game = await newGame('auto-ok', f);
  const t = manualTimers();
  const seen = [];
  const ux = createTurnUxCore({ game, setTimer: t.setTimer, clearTimer: t.clearTimer, onStatusChange: (s) => seen.push(s) });
  const { result, waits } = await drive(ux.execute([{ step: 'resolve', actorLabel: 'Seat 2' }]), t);

  assert.equal(result.rows.at(-1).status, 'applied');
  assert.equal(ux.getState().status, 'ready');
  assert.equal(game.state.value, 4, 'the answer is applied once');
  assert.deepEqual(waits, [1000, 3000]);
  assert.deepEqual(sent.map((s) => s.outcome), ['fail', 'fail', 'ok']);
  assert.equal(new Set(sent.map((s) => s.key)).size, 3, 'each attempt is its own request');
  assert.deepEqual(seen.map((s) => [s.status, s.retryAttempt ?? 0, s.actorLabel]),
    [['running', 0, 'Seat 2'], ['running', 1, 'Seat 2'], ['running', 2, 'Seat 2'], ['ready', 0, undefined]],
    'no failure flashes between attempts');
  ux.dispose();
});

test('when the automatic attempts run out the bar offers Retry, and a click still recovers', async () => {
  const { f, sent } = scripted(['fail', 'fail', 'fail', 'ok']);
  const game = await newGame('auto-out', f);
  const t = manualTimers();
  const ux = createTurnUxCore({ game, setTimer: t.setTimer, clearTimer: t.clearTimer });
  await drive(ux.execute([{ step: 'resolve' }]), t);
  assert.equal(sent.length, 3);
  assert.equal(ux.getState().status, 'failed_uncharged');
  assert.equal(ux.getState().canRetry, true);
  assert.equal(ux.getState().retryAttempt, undefined);

  const retried = await ux.retry();
  assert.equal(retried.rows[0].status, 'applied');
  assert.equal(sent.length, 4, 'a click is one attempt');
  assert.equal(game.state.value, 4);
  assert.equal(ux.getState().status, 'ready');
  ux.dispose();
});

test('a charged attempt is never hidden by a later free one', async () => {
  const { f } = scripted(['fail-charged', 'fail', 'fail']);
  const game = await newGame('auto-charge', f);
  const t = manualTimers();
  const ux = createTurnUxCore({ game, setTimer: t.setTimer, clearTimer: t.clearTimer });
  await drive(ux.execute([{ step: 'resolve' }]), t);
  assert.equal(ux.getState().status, 'failed_charged');
  assert.equal(ux.getState().charge, 'some');
  ux.dispose();
});

test('autoRetry: 0 shows the failure at once, as before', async () => {
  const { f, sent } = scripted(['fail', 'ok']);
  const game = await newGame('auto-off', f);
  const t = manualTimers();
  const ux = createTurnUxCore({ game, autoRetry: 0, setTimer: t.setTimer, clearTimer: t.clearTimer });
  await ux.execute([{ step: 'resolve' }]);
  assert.equal(ux.getState().status, 'failed_uncharged');
  assert.equal(sent.length, 1);
  assert.equal(t.q.length, 0);
  ux.dispose();
});

test('failures another attempt cannot fix are not retried on their own', async () => {
  for (const code of ['INSUFFICIENT', 'MODEL_UNSUPPORTED', 'CHARGE_LIMIT']) {
    const { f, sent } = scripted([code, 'ok']);
    const game = await newGame(`auto-no-${code}`, f);
    const t = manualTimers();
    const ux = createTurnUxCore({ game, setTimer: t.setTimer, clearTimer: t.clearTimer });
    await ux.execute([{ step: 'resolve' }]);
    assert.equal(sent.length, 0, code);
    assert.equal(t.q.length, 0, `${code}: nothing scheduled`);
    assert.notEqual(ux.getState().status, 'running', code);
    ux.dispose();
  }
});

test('a rate limit counts down and then retries on its own', async () => {
  const { f, sent } = scripted(['RATE_LIMITED', 'ok'], 3);
  const game = await newGame('auto-rl', f);
  const t = manualTimers();
  const ux = createTurnUxCore({ game, setTimer: t.setTimer, clearTimer: t.clearTimer });
  await ux.execute([{ step: 'resolve' }]);
  assert.equal(ux.getState().status, 'rate_limited');
  t.q.shift().fn();
  await until(() => ux.getState().status === 'ready', 'ready after cooldown retry');
  assert.equal(sent.length, 1);
  assert.equal(game.state.value, 3);
  ux.dispose();
});

test('a route change while waiting to retry cancels it and leaves the card ready', async () => {
  const { f, sent } = scripted(['fail', 'ok']);
  const game = await newGame('auto-route', f);
  const t = manualTimers();
  const handlers = new Map();
  const relay = {
    ...game,
    turn: game.turn,
    get locked() { return game.locked; },
    on(type, cb) { if (!handlers.has(type)) handlers.set(type, new Set()); handlers.get(type).add(cb); return () => handlers.get(type).delete(cb); },
  };
  const ux = createTurnUxCore({ game: relay, setTimer: t.setTimer, clearTimer: t.clearTimer });
  const p = ux.execute([{ step: 'resolve' }]);
  await until(() => t.q.length === 1, 'retry pause');
  assert.equal(ux.getState().retryAttempt, 1);
  for (const cb of handlers.get('route:invalidate') ?? []) cb({});
  await p;
  assert.equal(ux.getState().status, 'ready');
  assert.equal(sent.length, 1, 'the cancelled attempt is never sent');
  ux.dispose();
});

test('dispose during the pause stops the retry', async () => {
  const { f, sent } = scripted(['fail', 'ok']);
  const game = await newGame('auto-dispose', f);
  const t = manualTimers();
  const ux = createTurnUxCore({ game, setTimer: t.setTimer, clearTimer: t.clearTimer });
  const p = ux.execute([{ step: 'resolve' }]);
  await until(() => t.q.length === 1, 'retry pause');
  ux.dispose();
  await p;
  assert.equal(sent.length, 1);
});

test('the bar says which attempt is running, in five languages, without money words', async () => {
  for (const [lang, text] of Object.entries(TURN_TEXT)) {
    const withActor = sentence({ status: 'running', actorLabel: 'X', retryAttempt: 2 }, text);
    const plain = sentence({ status: 'running', retryAttempt: 1 }, text);
    assert.ok(withActor.includes('X') && withActor.includes('2'), `${lang}: ${withActor}`);
    assert.ok(plain.includes('1') && !plain.includes('{'), `${lang}: ${plain}`);
    for (const word of FORBIDDEN) {
      assert.ok(!withActor.toLowerCase().includes(word.toLowerCase()) && !plain.toLowerCase().includes(word.toLowerCase()), `${lang}: ${word}`);
    }
  }
  assert.equal(sentence({ status: 'running', actorLabel: '2 號', retryAttempt: 1 }, TURN_TEXT['zh-Hant']), '2 號 第 1 次重試中…');

  const { f } = scripted(['fail', 'ok']);
  const game = await newGame('auto-banner', f);
  const t = manualTimers();
  const doc = { head: { children: [], appendChild(n) { this.children.push(n); } }, getElementById: () => null,
    createElement: (tag) => ({ tag, dataset: {}, children: [], attributes: {}, className: '', textContent: '', innerHTML: '',
      setAttribute(k, v) { this.attributes[k] = v; }, getAttribute(k) { return this.attributes[k]; },
      append(...n) { this.children.push(...n); }, prepend(...n) { this.children.unshift(...n); }, addEventListener() {}, remove() {} }) };
  const container = { ownerDocument: doc, children: [], prepend(n) { this.children.unshift(n); } };
  const ux = createTurnUx({ game, locale: 'zh-Hant', setTimer: t.setTimer, clearTimer: t.clearTimer });
  ux.renderBanner(container);
  const p = ux.execute([{ step: 'resolve', actorLabel: '2 號' }]);
  await until(() => t.q.length === 1, 'retry pause');
  const bar = container.children[0];
  assert.equal(bar.children[1].textContent, '2 號 第 1 次重試中…');
  assert.equal(bar.getAttribute('aria-live'), 'polite', 'the new attempt is announced');
  assert.equal(bar.children.length, 2, 'no buttons while retrying on its own');
  t.q.shift().fn();
  await p;
  assert.equal(ux.getState().status, 'ready');
  ux.dispose();
});

test('a timeout after sending is checked on its own, then retried, and lands once', async () => {
  const f = fixture();
  let n = 0;
  f.sdk.context.run = async (_id, vars) => {
    n += 1;
    const callId = f.admit(vars);
    if (n === 1) throw Object.assign(new Error('Timeout'), { code: 'TIMEOUT' });
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
    return { ...model(4), callId };
  };
  const game = await newGame('auto-timeout', f);
  const t = manualTimers();
  const seen = [];
  const ux = createTurnUxCore({ game, setTimer: t.setTimer, clearTimer: t.clearTimer, onStatusChange: (s) => seen.push(s.status) });
  await drive(ux.execute([{ step: 'resolve' }]), t);
  assert.equal(ux.getState().status, 'ready');
  assert.equal(game.state.value, 4);
  assert.equal(n, 2);
  assert.ok(!seen.includes('needs_reconcile'), 'the player is not asked to check progress');
  ux.dispose();
});

test('with automatic retries off, a timeout still asks the player to check progress', async () => {
  const f = fixture();
  f.sdk.context.run = async (_id, vars) => { f.admit(vars); throw Object.assign(new Error('Timeout'), { code: 'TIMEOUT' }); };
  const game = await newGame('auto-timeout-off', f);
  const ux = createTurnUxCore({ game, autoRetry: 0 });
  await ux.execute([{ step: 'resolve' }]);
  assert.equal(ux.getState().status, 'needs_reconcile');
  ux.dispose();
});

test('a charge before a rate limit still shows after the cooldown retry fails for free', async () => {
  const { f } = scripted(['fail-charged', 'RATE_LIMITED', 'fail']);
  const game = await newGame('auto-charge-rl', f);
  const t = manualTimers();
  const seen = [];
  const ux = createTurnUxCore({ game, setTimer: t.setTimer, clearTimer: t.clearTimer, onStatusChange: (st) => seen.push(st.status) });
  await drive(ux.execute([{ step: 'resolve' }]), t);
  // Fire the countdown ticks and the retry pause until the turn settles, bounded in real time.
  const end = performance.now() + 10_000;
  while (['running', 'rate_limited'].includes(ux.getState().status)) {
    assert.ok(performance.now() < end, 'timed out waiting for the turn to settle');
    await flush();
    const next = t.q.shift();
    if (next) next.fn();
  }
  assert.ok(seen.includes('rate_limited'), 'the cooldown ran');
  assert.equal(ux.getState().status, 'failed_charged');
  assert.equal(ux.getState().charge, 'some');
  ux.dispose();
});

test('running out of credits after a charged attempt does not say the step never started', async () => {
  const { f } = scripted(['fail-charged', 'INSUFFICIENT']);
  const game = await newGame('auto-charge-insufficient', f);
  const t = manualTimers();
  const ux = createTurnUxCore({ game, setTimer: t.setTimer, clearTimer: t.clearTimer });
  await drive(ux.execute([{ step: 'resolve' }]), t);
  assert.equal(ux.getState().status, 'insufficient');
  assert.equal(ux.getState().charge, 'some');
  for (const lang of ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko']) {
    const text = TURN_TEXT[lang];
    assert.equal(sentence(ux.getState(), text), text.insufficient_charged, lang);
    assert.notEqual(text.insufficient_charged, text.insufficient, lang);
  }
  ux.dispose();
});

test('checking a timed-out attempt does not by itself count as a charge', async () => {
  const f = fixture();
  let n = 0;
  f.sdk.context.run = async (_id, vars) => {
    n += 1;
    const callId = f.admit(vars);
    if (n === 1) throw Object.assign(new Error('Timeout'), { code: 'TIMEOUT' });
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
    return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
  };
  const game = await newGame('auto-timeout-free', f);
  const t = manualTimers();
  const ux = createTurnUxCore({ game, setTimer: t.setTimer, clearTimer: t.clearTimer });
  await drive(ux.execute([{ step: 'resolve' }]), t);
  assert.equal(n, 4, 'the first send, the check (same request, same key), then both retries');
  assert.equal(ux.getState().status, 'failed_uncharged', JSON.stringify(ux.getState()));
  ux.dispose();
});

// 1.10.0: every try is charged, so an AI still without a valid move after its repairs stops on
// the bar by default; a card that runs unattended can allow automatic tries (toolFailures).
for (const [option, calls, status] of [[undefined, 2, 'failed_uncharged'], [{ toolFailures: 1 }, 3, 'ready']]) {
  test(`a model that finishes without calling the tool is repaired, then ${option ? 'retried on its own when the card allows it' : 'stops on the bar'}`, async () => {
    const f = fixture();
    let n = 0;
    // Complete with no tool call, nothing charged, and no context record on the platform.
    f.sdk.context.run = async (_id, vars) => {
      n += 1;
      if (n <= 2) return { status: 'complete', text: 'I pick seat 3', charged: 0, settled: true, toolCall: null };
      const callId = f.admit(vars);
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
      return { ...model(5), callId };
    };
    const game = await newGame('auto-no-tool', f);
    const t = manualTimers();
    const seen = [];
    const ux = createTurnUxCore({ game, autoRetry: option, setTimer: t.setTimer, clearTimer: t.clearTimer, onStatusChange: (s) => seen.push(s.status) });
    const { waits } = await drive(ux.execute([{ step: 'resolve' }]), t);
    assert.equal(n, calls, 'the first call and its repair, then an automatic try only when allowed');
    assert.deepEqual(waits, option ? [1000] : []);
    assert.equal(ux.getState().status, status);
    if (!option) assert.equal(ux.getState().error.key, 'ai_no_action');
    else assert.equal(game.state.value, 5);
    assert.ok(!seen.includes('needs_reconcile') && !seen.includes('locked'), seen.join(','));
    ux.dispose();
  });
}


// A reply the platform answered with a call id but kept no record of: the outcome is unknown,
// a check proves it was never admitted, and the step is sent again instead of stopping on
// "check progress".
for (const [bad, sends, status] of [[1, 2, 'ready'], [2, 3, 'ready'], [9, 3, 'failed_charged']]) {
  test(`a reply with no record is checked and retried on its own (${bad} without a record)`, async () => {
    const f = fixture();
    let n = 0;
    f.sdk.context.run = async (_id, vars) => {
      n += 1;
      if (n <= bad) return { callId: `ghost-${n}`, status: 'complete', text: 'I pick seat 3', charged: 0, settled: true, toolCall: null };
      const callId = f.admit(vars);
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
      return { ...model(5), callId };
    };
    const game = await newGame(`auto-ghost-${bad}`, f);
    const t = manualTimers();
    const seen = [];
    const ux = createTurnUxCore({ game, setTimer: t.setTimer, clearTimer: t.clearTimer, onStatusChange: (s) => seen.push(s.status) });
    await drive(ux.execute([{ step: 'resolve' }]), t);
    assert.equal(n, sends);
    assert.equal(ux.getState().status, status);
    assert.ok(!seen.includes('needs_reconcile'), 'never stops on check progress: ' + seen.join(','));
    if (status === 'ready') assert.equal(game.state.value, 5);
    else assert.equal(ux.getState().canRetry, true, 'ends on Retry');
    ux.dispose();
  });
}

test('a turn the core refuses before sending says nothing went out, and Retry sends it again', async () => {
  const f = fixture();
  let contexts = false;
  f.sdk.capabilities = () => ({ contexts });
  const game = await newGame('not-sent', f);
  const t = manualTimers();
  const ux = createTurnUxCore({ game, setTimer: t.setTimer, clearTimer: t.clearTimer });
  await assert.rejects(ux.execute([{ step: 'resolve', actorLabel: 'Seat 2' }]));
  const st = ux.getState();
  assert.deepEqual([st.status, st.charge, st.code, st.canRetry], ['failed_uncharged', 'none', 'not_sent', true]);
  assert.equal(t.q.length, 0, 'not retried on its own');
  assert.deepEqual([st.error.key, st.error.code, st.error.sent, st.error.raw], ['contexts_missing', 'HR-AI-OFF', false, 'capability_missing']);
  for (const lang of ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko']) {
    const words = sentence(st, TURN_TEXT[lang]);
    assert.ok(words.startsWith(TURN_TEXT[lang].e_contexts_missing) && words.endsWith(TURN_TEXT[lang].charge_none), lang);
    for (const word of FORBIDDEN) assert.ok(!words.includes(word), `${lang}: ${word}`);
  }
  contexts = true;
  const r = await ux.retry();
  assert.equal(r.rows.at(-1).status, 'applied');
  assert.ok(game.state.value > 0, 'the move landed');
  assert.equal(ux.getState().status, 'ready');
  ux.dispose();
});

