// The status bar over the real game-core when the server stops answering mid-turn (the
// reported HR-UNKNOWN with only Switch model / Skip): the bar names it HR-NETWORK, checks on
// its own, and Retry goes on without charging twice.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../../game-core/src/index.mjs';
import { definition, fixture, model } from '../../game-core/conformance/fixture.mjs';
import { createTurnUxCore } from '../src/core.mjs';
import { sentence, TURN_TEXT } from '../src/copy.mjs';

const offline = () => Object.assign(new Error('服務暫時無法回應，請稍後再試'), { name: 'SdkError', code: 'NETWORK' });

// A platform that keeps one result per idempotency key and can go down.
// lose: the call is accepted and charged, but its reply never reaches the page.
// result: what a model call returns (a complete tool call, or a failed call).
function platform({ result = () => model(2) } = {}) {
  const f = fixture();
  // dropAtSend: the server goes down the moment the model call is sent (after the turn began).
  const net = { down: false, lose: false, saveDown: false, dropAtSend: false };
  const byKey = new Map();
  const runs = [];
  f.sdk.context.run = async (_id, vars, opts) => {
    runs.push(opts.idempotencyKey);
    if (net.dropAtSend) { net.dropAtSend = false; net.down = true; }
    const known = byKey.get(opts.idempotencyKey);
    if (known) {
      if (net.down) throw offline();
      return structuredClone(known);
    }
    if (net.down && !net.lose) throw offline();
    const callId = f.admit(vars);
    const out = { ...result(), callId };
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId,
      status: out.status, settled: true, charged: out.charged });
    byKey.set(opts.idempotencyKey, out);
    if (net.down) throw offline();
    return structuredClone(out);
  };
  const list = f.sdk.context.list;
  f.sdk.context.list = async (...args) => { if (net.down) throw offline(); return list(...args); };
  const history = f.sdk.history.list;
  f.sdk.history.list = async (...args) => { if (net.down) throw offline(); return history(...args); };
  const set = f.sdk.save.set;
  f.sdk.save.set = async (...args) => { if (net.down || net.saveDown) throw offline(); return set(...args); };
  const charged = () => [...byKey.values()].reduce((sum, r) => sum + (r.charged ?? 0), 0);
  return { f, net, runs, byKey, charged };
}

// No fallback: a failed model call stays failed instead of falling back to a default move.
const noFallback = () => {
  const def = definition();
  const { fallback: _f, ...resolve } = def.steps.resolve;
  return { ...def, steps: { ...def.steps, resolve } };
};

async function ready(f) {
  const game = createGame(noFallback(), f.sdk, { seed: 'seed' });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  return game;
}


const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
const later = () => { skew += 61_000; }; // the save has sat for a minute: no other tab is playing it

// Timers run at once, so the automatic check and retries do not wait 1 s and 3 s.
const now = { setTimer: (fn) => { queueMicrotask(fn); return 1; }, clearTimer: () => {} };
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

test('server down for the whole turn: HR-NETWORK with Retry, and Retry charges once when it is back', async () => {
  const p = platform();
  const game = await ready(p.f);
  const ux = createTurnUxCore({ game, onSkip: () => true, onSwitchModel: () => {}, ...now });
  p.net.dropAtSend = true;
  p.net.lose = true;
  await ux.execute([{ step: 'resolve' }]);
  await until(() => ux.getState().status === 'needs_reconcile', 'the automatic check to finish');
  const st = ux.getState();
  assert.equal(st.status, 'needs_reconcile', 'the outcome is still unknown after the automatic check');
  assert.equal(st.error.code, 'HR-NETWORK');
  assert.equal(sentence(st, TURN_TEXT['zh-Hant']), TURN_TEXT['zh-Hant'].reconcile_network);
  p.net.down = false;
  p.net.lose = false;
  const result = await ux.retry();
  assert.equal(result.rows.at(-1).status, 'applied');
  assert.equal(ux.getState().status, 'ready');
  assert.equal(game.state.value, 2);
  assert.equal(p.charged(), 2, 'the call that went through is used, not sent again');
});

test('the call never reached the server: Retry confirms it was not sent, then sends it', async () => {
  const p = platform();
  const game = await ready(p.f);
  const ux = createTurnUxCore({ game, onSkip: () => true, ...now });
  p.net.dropAtSend = true; // down before the call is admitted
  await ux.execute([{ step: 'resolve' }]);
  await until(() => ux.getState().error?.code === 'HR-NETWORK' && ux.getState().status !== 'running', 'HR-NETWORK');
  assert.equal(ux.getState().error?.code, 'HR-NETWORK');
  assert.ok(ux.getState().status === 'needs_reconcile' || ux.getState().canRetry, JSON.stringify(ux.getState()));
  p.net.down = false;
  await ux.retry();
  await until(() => ux.getState().status === 'ready', 'the retried turn');
  assert.equal(ux.getState().status, 'ready', JSON.stringify(ux.getState()));
  assert.equal(game.state.value, 2);
  assert.equal(p.charged(), 2);
});

for (const [label, lose] of [['the reply was lost', true], ['the call never reached the server', false]]) {
  test(`no automatic retry, ${label}: the bar still says the server is not answering, and Retry charges once`, async () => {
    const p = platform();
    const game = await ready(p.f);
    const ux = createTurnUxCore({ game, onSkip: () => true, onSwitchModel: () => {}, autoRetry: 0 });
    p.net.dropAtSend = true;
    p.net.lose = lose;
    await ux.execute([{ step: 'resolve' }]);
    const st = ux.getState();
    assert.equal(st.status, 'needs_reconcile', JSON.stringify(st));
    assert.equal(st.error.code, 'HR-NETWORK', JSON.stringify(st.error));
    assert.equal(sentence(st, TURN_TEXT['zh-Hant']), TURN_TEXT['zh-Hant'].reconcile_network);
    p.net.down = false;
    p.net.lose = false;
    await ux.retry();
    await until(() => ux.getState().status === 'ready', 'the retried turn');
    assert.equal(ux.getState().status, 'ready', JSON.stringify(ux.getState()));
    assert.equal(game.state.value, 2);
    assert.equal(p.charged(), 2, 'one call charged');
  });
}

test('the server comes back before the automatic check: the bar goes on with no button', async () => {
  const p = platform();
  const game = await ready(p.f);
  let wake;
  const ux = createTurnUxCore({ game, setTimer: (fn) => { wake = fn; return 1; }, clearTimer: () => {} });
  p.net.dropAtSend = true;
  p.net.lose = true;
  const run = ux.execute([{ step: 'resolve' }]);
  await until(() => wake, 'the automatic check to be scheduled');
  p.net.down = false;
  p.net.lose = false;
  wake();
  await run;
  assert.equal(ux.getState().status, 'ready');
  assert.equal(game.state.value, 2);
  assert.equal(p.charged(), 2);
});

test('a model failure whose save also failed still offers Retry (never only Switch model)', async () => {
  const p = platform({ result: () => ({ status: 'failed', text: '', charged: 0, settled: true }) });
  const game = await ready(p.f);
  const ux = createTurnUxCore({ game, onSkip: () => true, onSwitchModel: () => {}, autoRetry: 0 });
  // The pre-send receipt succeeds. Only the write of the failed result goes offline.
  const run = p.f.sdk.context.run;
  p.f.sdk.context.run = (...args) => { p.net.saveDown = true; return run(...args); };
  await ux.execute([{ step: 'resolve' }]);
  assert.equal(p.runs.length, 1);
  const st = ux.getState();
  assert.ok(['failed_uncharged', 'failed_charged'].includes(st.status), st.status);
  assert.equal(st.canRetry, true, JSON.stringify(st));
});

test('paid turns past the save are gone (seat steps carry no commands): the bar offers to continue from the save', async () => {
  const p = platform();
  const def = noFallback();
  const plainDef = { ...def, steps: { ...def.steps, resolve: { ...def.steps.resolve, replay: 'none' } } };
  const make = () => createGame(plainDef, p.f.sdk, { seed: 'seed', slots: true });
  const first = make();
  await first.save.restore();
  first.save.startNew();
  await first.turn.run([{ step: 'resolve' }]);
  await first.save.checkpoint();
  const saved = first.state.value;
  p.net.saveDown = true;
  await first.turn.run([{ step: 'resolve' }]);
  await first.turn.run([{ step: 'resolve' }]);
  p.f.emit('dispose');
  p.net.saveDown = false;
  const before = p.charged();
  later();

  const game = make();
  await game.save.restore();
  assert.equal(game.state.value, saved);
  const ux = createTurnUxCore({ game, onSkip: () => true, onSwitchModel: () => {}, ...now });
  await ux.execute([{ step: 'resolve' }]).catch(() => null);
  const st = ux.getState();
  assert.equal(st.error?.code, 'HR-UNSAVED', JSON.stringify(st));
  assert.equal(sentence(st, TURN_TEXT['zh-Hant']), TURN_TEXT['zh-Hant'].e_unsaved_progress);
  assert.equal(p.charged(), before, 'nothing sent');
  const result = await ux.continueFromSave();
  assert.equal(result.rows.at(-1).status, 'applied');
  assert.equal(ux.getState().status, 'ready');
  assert.equal(game.state.value, saved + 2);
  assert.equal(game.locked, null);
});
