// 1.10.0, on the real game-core turn path: an AI that still makes no valid move after its
// repairs stops on the bar (every try is charged), and the count of such stops in a row on
// one step is counted by tries, by the step's place in the turn, and only for tool failures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../../game-core/src/index.mjs';
import { definition, fixture, model } from '../../game-core/conformance/fixture.mjs';
import { createTurnUxCore, isToolFailure } from '../src/core.mjs';
import { TURN_TEXT, sentence } from '../src/copy.mjs';

function def() {
  const base = definition();
  return { ...base, steps: { ...base.steps, resolve: { version: 1, channel: 'context', context: 'turn', tool: 'move', purpose: 'resolve' } } };
}
async function newGame(f) {
  const game = createGame(def(), f.sdk, { seed: 'tool' });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  return game;
}
// Each entry answers one call: 'ok', 'none' (no call), 'refused' (a move the game refuses),
// 'timeout' (the call failed).
function script(f, plan) {
  const sent = [];
  f.sdk.context.run = async (_id, vars) => {
    const next = plan.shift() ?? 'ok';
    sent.push(next);
    const callId = f.admit(vars);
    const status = next === 'timeout' ? 'failed' : 'complete';
    const charged = next === 'timeout' ? 0 : 1;
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status, settled: true, charged });
    if (next === 'ok') return { ...model(4), callId, charged: 1 };
    const toolCall = next === 'refused' ? { valid: true, name: 'move', args: { by: 0 } } : null;
    return { callId, status, text: '', charged, settled: true, toolCall };
  };
  return sent;
}
const seats = [{ step: 'resolve', actorLabel: 'Seat 1' }, { step: 'resolve', actorLabel: 'Seat 2' }, { step: 'resolve', actorLabel: 'Seat 3' }];

test('a move the game refused, twice: the repeat line and its kind', async () => {
  const f = fixture();
  const sent = script(f, ['refused', 'refused', 'refused', 'refused']);
  const ux = createTurnUxCore({ game: await newGame(f), onSwitchModel: () => {} });
  await ux.execute([{ step: 'resolve' }]);
  assert.equal(sent.length, 2, 'the call and its repair, no automatic try');
  assert.deepEqual([ux.getState().error.key, ux.getState().failedStops], ['ai_bad_action', undefined]);
  await ux.retry();
  const st = ux.getState();
  assert.deepEqual([sent.length, st.error.key, st.failedStops], [4, 'ai_bad_action', 2]);
  assert.ok(sentence(st, TURN_TEXT.en).startsWith("The AI hasn't made a valid move on this step 2 times in a row."));
});

test('showing a kept failure again is not a try: dismiss and refresh keep the count', async () => {
  const f = fixture();
  const sent = script(f, ['none', 'none', 'none', 'none']);
  const ux = createTurnUxCore({ game: await newGame(f), onSwitchModel: () => {} });
  await ux.execute([{ step: 'resolve' }]);
  ux.dismiss();
  ux.refresh();
  assert.equal(sent.length, 2);
  assert.equal(ux.getState().failedStops, undefined);
  await ux.retry();
  assert.equal(ux.getState().failedStops, 2);
});

test('seats that share a step name are counted apart', async () => {
  const f = fixture();
  const sent = script(f, ['ok', 'none', 'none', 'ok', 'none', 'none']);
  const ux = createTurnUxCore({ game: await newGame(f), onSwitchModel: () => {} });
  await ux.execute(seats);
  assert.equal(sent.length, 3, 'seat 1 applied, seat 2 call and repair');
  assert.equal(ux.getState().error.actorLabel, 'Seat 2');
  await ux.retry();
  const st = ux.getState();
  assert.equal(sent.length, 6);
  assert.deepEqual([st.error.actorLabel, st.failedStops], ['Seat 3', undefined]);
});

test('only tool failures count, and another model starts over', async () => {
  const f = fixture();
  const sent = script(f, ['timeout', 'none', 'none', 'none', 'none', 'none', 'none']);
  const ux = createTurnUxCore({ game: await newGame(f), autoRetry: 0, onSwitchModel: () => {} });
  await ux.execute([{ step: 'resolve' }]);
  assert.equal(ux.getState().error.key, 'ai_failed');
  await ux.retry();
  assert.deepEqual([sent.length, ux.getState().error.key, ux.getState().failedStops], [3, 'ai_no_action', undefined], 'a timeout then a tool failure is one');
  await ux.retry();
  assert.equal(ux.getState().failedStops, 2);
  await ux.switchModel();
  assert.equal(ux.getState().failedStops, undefined);
  await ux.retry();
  assert.deepEqual([sent.length, ux.getState().failedStops], [7, undefined]);
});

test('a lost reply found to have no move still gets its repair', async () => {
  const f = fixture();
  let n = 0, first;
  f.sdk.context.run = async (_id, vars) => {
    n += 1;
    if (n === 1) {
      first = f.admit(vars);
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId: first, status: 'complete', settled: true, charged: 1 });
      throw Object.assign(new Error('net'), { code: 'NETWORK' });
    }
    if (n === 2) throw Object.assign(new Error('net'), { code: 'NETWORK' });
    if (n === 3) return { callId: first, status: 'complete', text: '', charged: 1, settled: true, toolCall: null };
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 1 });
    return { ...model(4), callId, charged: 1 };
  };
  const q = [];
  const game = await newGame(f);
  const ux = createTurnUxCore({ game, setTimer: (fn) => { q.push(fn); return q.length; }, clearTimer: () => { q.length = 0; } });
  let done = false;
  const running = ux.execute([{ step: 'resolve' }]).finally(() => { done = true; });
  while (!done) { await new Promise((r) => setImmediate(r)); q.shift()?.(); }
  await running;
  assert.equal(n, 4, 'the recovered answer had no repair yet: the retry sends it');
  assert.equal(ux.getState().status, 'ready');
  assert.equal(game.state.value, 4);
});

test('a kept tool failure keeps its kind after a reload', async () => {
  const f = fixture();
  script(f, ['refused', 'refused']);
  const game = await newGame(f);
  await createTurnUxCore({ game }).execute([{ step: 'resolve' }]);
  assert.equal(game.turn.retryable().toolError, 'command_rejected');
  const again = createGame(def(), f.sdk, { seed: 'tool' });
  await again.save.restore();
  assert.equal(again.turn.retryable()?.toolError, 'command_rejected');
  const ux = createTurnUxCore({ game: again });
  ux.refresh();
  assert.equal(ux.getState().error.key, 'ai_bad_action');
});

test('rows from an older game-core (no toolError) keep their automatic tries', () => {
  assert.equal(isToolFailure({ status: 'failed', error: 'tool_missing' }), false);
  assert.equal(isToolFailure({ status: 'failed', error: 'failed', toolError: 'tool_missing' }), true);
  assert.equal(isToolFailure({ status: 'fallback', toolError: 'tool_missing' }), false);
});

test('a kept failure that is not a tool failure keeps its own name after a reload', () => {
  for (const error of ['save_write_failed', undefined, 'Zero move', 'main_charge_unknown']) {
    const game = { on: () => () => {}, locked: null, turn: { run: async () => null, pending: () => null, retryable: () => ({ turn: 1, steps: [{ step: 'resolve' }], offset: 0, error, channel: 'context', charge: 'none' }), retry: async () => null } };
    const ux = createTurnUxCore({ game });
    ux.refresh();
    assert.equal(ux.getState().error.key, 'other', String(error));
  }
});
