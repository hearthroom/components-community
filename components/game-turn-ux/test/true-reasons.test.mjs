// Each line on the bar says only what the platform reported. On 2026-12-22 a seat answered for
// ten minutes over four calls, three of them cut off and charged, and the bar said the AI
// service did not respond.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../../game-core/src/index.mjs';
import { definition, fixture, model, tool } from '../../game-core/conformance/fixture.mjs';
import { createTurnUxCore } from '../src/core.mjs';
import { TURN_TEXT, sentence } from '../src/copy.mjs';
import { TURN_ERRORS, keyOfRow } from '../src/errors.mjs';

const LOCALES = Object.keys(TURN_TEXT);

function turn() {
  const base = definition();
  return { ...base, steps: { ...base.steps, resolve: { version: 1, channel: 'context', context: 'turn', tool, purpose: 'resolve' } } };
}

// Plays one turn against real game-core; each entry of `plan` is what the platform returns for
// one call. Returns every state the bar showed and what was sent.
async function play(plan, { seats = ['Seat 3'], offline = false } = {}) {
  const f = fixture();
  let calls = 0;
  f.sdk.context.run = async (_id, vars) => {
    const next = { status: 'failed', charged: 0, ...plan[Math.min(calls, plan.length - 1)] };
    calls++;
    const callId = f.admit(vars);
    const seq = f.transcript.contexts.length + 1;
    f.transcript.contexts.push({ role: 'assistant', seq, callId, status: next.status, settled: true, charged: next.charged });
    if (next.status === 'complete') return { ...model(4), charged: next.charged, callId };
    return { callId, text: '', settled: true, toolCall: null, ...next };
  };
  const game = createGame(turn(), f.sdk, { seed: 'reasons' });
  await game.save.restore();
  assert.equal(game.save.startNew('reasons'), true);
  const seen = [];
  const ux = createTurnUxCore({ game, setTimer: (fn) => setTimeout(fn, 0), clearTimer: clearTimeout, onStatusChange: (s) => seen.push(s) });
  if (offline) for (const part of ['history', 'context', 'archive']) f.sdk[part].list = async () => { throw Object.assign(new Error('offline'), { code: 'NETWORK' }); };
  await ux.execute(seats.map((actorLabel) => ({ step: 'resolve', actorLabel })));
  const state = ux.getState();
  ux.dispose();
  return { state, seen, calls, game, f };
}

test('the ten-minute wait of 2026-12-22: which retry is running, then a reply cut off and charged', async () => {
  const cut = { status: 'interrupted', charged: 59 };
  const { state, seen, calls } = await play([{ status: 'failed', reasonCode: 'forced_tool_missing' }, cut, cut, cut]);
  assert.equal(calls, 4);
  const t = TURN_TEXT['zh-Hant'];
  assert.deepEqual(seen.slice(0, 3).map((s) => sentence(s, t)), ['Seat 3 思考中…', 'Seat 3 第 1 次重試中…', 'Seat 3 第 2 次重試中…']);
  assert.equal(state.status, 'failed_charged');
  assert.equal(state.error.key, 'ai_interrupted');
  for (const lang of LOCALES) {
    const text = TURN_TEXT[lang];
    const line = sentence(state, text);
    assert.ok(line.startsWith(text.e_ai_interrupted), lang);
    assert.ok(line.endsWith(text.charge_some), lang);
  }
});

test('a reply cut off is named so even when the platform also says the service was unavailable', async () => {
  const { state } = await play([{ status: 'interrupted', charged: 5, reason: 'service_unavailable' }]);
  assert.equal(state.error.key, 'ai_interrupted');
  const tooLong = await play([{ status: 'interrupted', charged: 5, reasonCode: 'output_limit' }]);
  assert.equal(tooLong.state.error.key, 'ai_too_long', 'a known cause still says more');
});

test('a call that ended with nothing keeps its own line and says nothing was charged', async () => {
  const { state } = await play([{ status: 'failed' }]);
  assert.equal(state.error.key, 'ai_failed');
  assert.equal(state.charge, 'none');
});

test('a line the platform says is out of service is named, with another model as the first way on', async () => {
  for (const reason of [{ reason: 'service_unavailable' }, { reasonCode: 'service_unavailable' }]) {
    const { state } = await play([{ status: 'failed', ...reason }]);
    assert.deepEqual([state.status, state.error.key, state.error.code, state.charge, state.canRetry], ['failed_uncharged', 'line_down', 'HR-LINE-DOWN', 'none', true]);
    for (const lang of LOCALES) {
      const { e_line_down: line, charge_none: charge } = TURN_TEXT[lang];
      assert.equal(sentence(state, TURN_TEXT[lang]), line + (line.endsWith('。') ? '' : ' ') + charge, lang);
    }
  }
  // An earlier try that was charged is not hidden behind it.
  const paid = await play([{ status: 'interrupted', charged: 7 }, { status: 'failed', reasonCode: 'service_unavailable' }]);
  assert.deepEqual([paid.state.error.key, paid.state.charge], ['line_down', 'some']);
});

test('a stopped call is not called a failure of the AI', async () => {
  assert.equal((await play([{ status: 'stopped', charged: 3 }])).state.error.key, 'ai_stopped');
});

test('a step that was never sent is not said to be waiting for its result', async () => {
  const { state, calls } = await play([{ status: 'complete', charged: 5 }], { offline: true });
  assert.equal(calls, 0);
  assert.equal(state.error.key, 'network');
  assert.equal(state.charge, 'none');
  for (const lang of LOCALES) {
    const t = TURN_TEXT[lang];
    const line = sentence(state, t);
    assert.ok(!line.includes(t.e_network), `${lang}: ${line}`);
    assert.ok(line.startsWith(t.e_network_not_done), `${lang}: ${line}`);
  }
});

test('a refused move with an unknown charge is a known outcome', () => {
  const t = TURN_TEXT['zh-Hant'];
  const state = { status: 'failed_charged', charge: 'unknown', error: { key: 'other', rowStatus: 'failed' } };
  assert.equal(sentence(state, t), t.failed_charged);
  assert.equal(sentence({ ...state, error: { key: 'other', rowStatus: 'unknown' } }, t), t.failed_unknown);
});

test('the charge line does not say whose charge it was: two seats can share one step name', async () => {
  const { state } = await play([{ status: 'complete', charged: 5 }, { status: 'failed', charged: 0 }], { seats: ['Seat 1', 'Seat 2'] });
  assert.equal(state.actorLabel ?? state.error.actorLabel, 'Seat 2');
  const thisStep = { 'zh-Hant': '這一步', 'zh-Hans': '这一步', en: 'This step', ja: 'このステップ', ko: '이 단계' };
  for (const lang of LOCALES) {
    assert.ok(thisStep[lang], lang);
    assert.ok(!TURN_TEXT[lang].charge_some.includes(thisStep[lang]), lang);
  }
});

test('a call the player stopped is not sent again until the player presses Retry, reload included', async () => {
  const { state, calls, seen, game, f } = await play([{ status: 'stopped', charged: 3 }]);
  assert.equal(calls, 1);
  assert.ok(!seen.some((s) => s.retryAttempt), 'the bar never says it is retrying');
  assert.equal(state.status, 'failed_charged');
  assert.equal(state.canRetry, true);
  const t = TURN_TEXT['zh-Hant'];
  assert.equal(sentence(state, t), t.e_ai_stopped + t.charge_some);
  await game.save.checkpoint();

  let sent = 0;
  const run = f.sdk.context.run;
  f.sdk.context.run = async (...args) => { sent++; return run(...args); };
  const reopened = createGame(turn(), f.sdk, { seed: 'other' });
  const ux = createTurnUxCore({ game: reopened, setTimer: (fn) => setTimeout(fn, 0), clearTimer: clearTimeout });
  assert.equal(await reopened.save.restore(), true);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(ux.getState().error.key, 'ai_stopped');
  assert.equal(ux.getState().canRetry, true);
  assert.equal(sent, 0);
  await ux.retry();
  assert.equal(sent, 1, 'the click is one call, and stopping that one stays stopped too');
  assert.equal(ux.getState().error.key, 'ai_stopped');
  ux.dispose();
});

test('a stop during the repair of a move, or during an automatic retry, also ends there', async () => {
  const repair = await play([{ status: 'failed', reasonCode: 'forced_tool_missing' }, { status: 'stopped', charged: 3 }]);
  assert.equal(repair.calls, 2);
  assert.equal(repair.state.error.key, 'ai_stopped');
  const retry = await play([{ status: 'interrupted', charged: 5 }, { status: 'stopped', charged: 3 }]);
  assert.equal(retry.calls, 2);
  assert.equal(retry.state.error.key, 'ai_stopped');
});

test('an error nobody has named is not given a cause', () => {
  assert.equal(keyOfRow({ status: 'stopped', error: 'something new' }), 'other');
  assert.equal(keyOfRow({ status: 'failed', error: 'something new' }), 'other');
  assert.equal(keyOfRow({ status: 'failed' }), 'ai_failed');
});

test('while the outcome is unknown no line says the step did not finish', () => {
  for (const lang of LOCALES) {
    const t = TURN_TEXT[lang];
    const claims = [t.failed_charged, t.failed_uncharged].map((s) => s.split(/[。，,.]/)[0]);
    const lines = [];
    for (const [key, entry] of Object.entries(TURN_ERRORS)) {
      // no_record: the platform was asked and has no such step.
      if (entry.kind !== 'unknown' || key === 'no_record' || key === 'other') continue;
      for (const charge of ['some', 'unknown']) lines.push(sentence({ status: 'failed_charged', charge, error: { key } }, t));
      lines.push(sentence({ status: 'needs_reconcile', error: { key } }, t));
    }
    for (const line of lines) for (const claim of claims) assert.ok(!line.includes(claim), `${lang}: ${line}`);
  }
});
