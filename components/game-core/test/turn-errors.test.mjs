import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createGame, TURN_ERROR_CODES } from '../src/index.mjs';
import { definition, fixture, model, nextGameEvent, planSteps } from '../conformance/fixture.mjs';
import { noise } from './stored-noise.mjs';

async function ready(f, def = definition()) {
  const game = createGame(def, f.sdk, { seed: 'seed' });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  return game;
}

async function rejection(promise) {
  try { await promise; } catch (error) { return error; }
  assert.fail('expected the call to throw');
}

test('a turn refused before it reaches the model carries a code, sent: false and charged: 0', async () => {
  const f = fixture();
  const game = await ready(f);

  const empty = await rejection(game.turn.run([]));
  assert.deepEqual([empty.code, empty.sent, empty.charged], ['invalid_plan', false, 0]);
  assert.equal(empty.message, 'Plan requires 1–16 steps', 'the message stays as it was');

  const unknown = await rejection(game.turn.run([{ step: 'nope' }]));
  assert.deepEqual([unknown.code, unknown.sent, unknown.charged], ['invalid_plan', false, 0]);

  const nothing = await rejection(game.turn.retry());
  assert.deepEqual([nothing.code, nothing.sent, nothing.charged], ['nothing_to_retry', false, 0]);

  const stale = await rejection(game.turn.run({ id: 'old', steps: [] }));
  assert.deepEqual([stale.code, stale.sent], ['quote_stale', false]);

  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 0, 'nothing reached the model');
});

test('a batch the platform refuses to open was not sent and charged nothing, for run and retry', async () => {
  for (const refusal of ['INSUFFICIENT', 'RATE_LIMITED', 'CHARGE_LIMIT', 'LIMIT_REACHED', 'BATCH_CLOSED', 'NETWORK']) {
    const f = fixture();
    const game = await ready(f);
    f.sdk.batch.open = async () => { throw Object.assign(new Error('Refused'), { code: refusal }); };
    const first = await rejection(game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 }));
    assert.deepEqual([first.code, first.sent, first.charged], [refusal, false, 0], `run: ${refusal}`);
    if (refusal !== 'NETWORK') {
      const again = await rejection(game.turn.retry());
      assert.deepEqual([again.code, again.sent, again.charged], [refusal, false, 0], `retry: ${refusal}`);
    }
    assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 0, 'nothing reached the model');
  }
});

test('a missing capability names it; a busy game says BUSY; neither was sent', async () => {
  const f = fixture();
  const game = await ready(f);
  f.sdk.capabilities = () => ({});
  const missing = await rejection(game.turn.run([{ step: 'resolve' }]));
  assert.deepEqual([missing.code, missing.data?.capability, missing.sent, missing.charged],
    ['capability_missing', 'contexts', false, 0]);

  f.sdk.capabilities = () => ({ contexts: true });
  let release;
  f.sdk.context.run = () => new Promise((resolve) => { release = () => resolve(model()); });
  const first = game.turn.run([{ step: 'resolve' }]);
  while (!release) await new Promise((r) => setImmediate(r));
  const busy = await rejection(game.turn.run([{ step: 'resolve' }]));
  assert.deepEqual([busy.code, busy.sent, busy.charged], ['BUSY', false, 0]);
  release();
  assert.equal((await first).rows[0].status, 'applied');
});

test('a run in a conversation with no game loaded yet is not_ready and was not sent', async () => {
  const f = fixture();
  const game = await ready(f);
  const missing = nextGameEvent(game, 'save:missing');
  f.transcript.id = 'another';
  f.transcript.contexts = [];
  f.emit('conversation:switch', { conversationId: 'another' });
  await missing;
  const error = await rejection(game.turn.run([{ step: 'resolve' }]));
  assert.deepEqual([error.code, error.sent, error.charged], ['not_ready', false, 0]);
});

test('a step whose journal would pass the save budget is not sent, and says what earlier steps charged', async () => {
  // The projection grows once the first move lands, so only the second step's journal is too big.
  const def = definition({ project: (state) => ({ before: state.value, extra: state.value > 0 ? noise(70000, 6) : '' }) });
  const f = fixture();
  const game = await ready(f, def);
  f.sdk.context.run = async (id, vars, opts) => { f.calls.push(['run', id]); return { ...model(), callId: f.admit(vars) }; };

  const later = await rejection(game.turn.run([{ step: 'resolve' }, { step: 'resolve' }], { maxCharge: 9 }));
  assert.deepEqual([later.code, later.sent, later.charged], ['save_over_budget', false, 2],
    'the first step went out and was charged 2; the second never did');
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 1);
});

test('a first step whose journal would pass the save budget is not sent and charged nothing', async () => {
  const f = fixture();
  const game = await ready(f);
  const big = { step: 'resolve', input: { extra: noise(70000, 6) } };
  const alone = await rejection(game.turn.run([big], { maxCharge: 9 }));
  assert.deepEqual([alone.code, alone.sent, alone.charged], ['save_over_budget', false, 0]);
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 0);
});

test('the platform reason for a failed model call stays on the row', async () => {
  for (const reasonCode of ['output_limit', 'forced_tool_missing', 'service_unavailable']) {
    const f = fixture();
    const game = await ready(f, definition({ steps: { resolve: { version: 1, channel: 'context', context: 'turn', tool: 'move', purpose: 'resolve' } } }));
    f.sdk.context.run = async (_id, vars) => {
      const callId = f.admit(vars);
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.at(-1).seq + 1, callId, status: 'failed', settled: true, charged: 1 });
      return { callId, status: 'failed', text: '', charged: 1, settled: true, toolCall: null, reasonCode };
    };
    const result = await game.turn.run([{ step: 'resolve' }]);
    assert.deepEqual([result.rows[0].status, result.rows[0].error, result.rows[0].reason], ['failed', 'failed', reasonCode]);
  }
});

test('an unknown platform reason is left off the row', async () => {
  const f = fixture();
  const game = await ready(f, definition({ steps: { resolve: { version: 1, channel: 'context', context: 'turn', tool: 'move', purpose: 'resolve' } } }));
  f.sdk.context.run = async (_id, vars) => {
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.at(-1).seq + 1, callId, status: 'failed', settled: true, charged: 0 });
    return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null, reasonCode: 'something <b>else</b>' };
  };
  const result = await game.turn.run([{ step: 'resolve' }]);
  assert.equal('reason' in result.rows[0], false);
});

test('every code game-core throws is listed, and every listed code is thrown somewhere', () => {
  const src = ['turn.mjs', 'saves.mjs', 'slot-store.mjs', 'slot-save.mjs', 'live-record.mjs'].map((name) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8')).join('\n');
  const thrown = new Set([...src.matchAll(/turnError\('([^']+)'/g)].map((m) => m[1]));
  if (/busyError\(/.test(src)) thrown.add('BUSY');
  assert.deepEqual([...thrown].sort(), [...TURN_ERROR_CODES].sort());
  assert.equal(/\bnew Error\('(Plan requires|Unknown step|Turn quote is stale|Missing step capability|Conversation changed|Pending turn exceeds)/.test(src), false,
    'turn errors go through turnError so they carry a code');
});

// 12-20 (P0): a vote step failed as forced_tool_missing stopped at once, and Retry sent the
// same input again. The platform's forced_tool_missing is a reply without the tool, so the
// step is repaired like one.
test('a call failed as forced_tool_missing is sent again with the missing-tool hint', async () => {
  const f = fixture();
  const game = await ready(f, definition({ steps: { resolve: { version: 1, channel: 'context', context: 'turn', tool: 'move', purpose: 'resolve' } } }));
  const sent = [];
  f.sdk.context.run = async (_id, vars) => {
    sent.push(vars);
    const callId = f.admit(vars);
    const failed = sent.length === 1;
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.at(-1).seq + 1, callId, status: failed ? 'failed' : 'complete', settled: true, charged: 1 });
    return failed
      ? { callId, status: 'failed', text: '', charged: 1, settled: true, toolCall: null, reasonCode: 'forced_tool_missing' }
      : { callId, status: 'complete', text: '', charged: 1, settled: true, toolCall: { valid: true, name: 'move', args: { by: 1 } } };
  };
  const result = await game.turn.run([{ step: 'resolve' }]);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].hgRepair, undefined);
  assert.equal(sent[1].hgRepair, 'Call move exactly once, with every argument its schema requires.');
  assert.deepEqual(result.rows.map((r) => [r.status, r.reason ?? null]), [['failed', 'forced_tool_missing'], ['applied', null]]);
  assert.equal(result.charged, 2);
});

test('forced_tool_missing on every repair stops with the platform reason', async () => {
  const f = fixture();
  const game = await ready(f, definition({ steps: { resolve: { version: 1, channel: 'context', context: 'turn', tool: 'move', purpose: 'resolve', repair: 2 } } }));
  let calls = 0;
  f.sdk.context.run = async (_id, vars) => {
    calls += 1;
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.at(-1).seq + 1, callId, status: 'failed', settled: true, charged: 1 });
    return { callId, status: 'failed', text: '', charged: 1, settled: true, toolCall: null, reasonCode: 'forced_tool_missing' };
  };
  const result = await game.turn.run([{ step: 'resolve' }]);
  assert.equal(calls, 3);
  const last = result.rows.at(-1);
  assert.deepEqual([last.status, last.error, last.reason, last.toolError], ['failed', 'failed', 'forced_tool_missing', 'tool_missing']);
  assert.ok(result.rows.slice(0, -1).every((r) => r.toolError === undefined), 'only the final failure is marked');
  // The kept failure (what a reload shows) keeps the reason the row gave.
  assert.equal(game.turn.retryable().reason, 'forced_tool_missing');
});

test("a step's own repair line is sent in place of the generic one", async () => {
  const f = fixture();
  const seen = [];
  const game = await ready(f, definition({ steps: { resolve: { version: 1, channel: 'context', context: 'turn', tool: 'move', purpose: 'resolve',
    repairHint(state, input, spec) {
      seen.push(spec);
      return `This round is vote: call move with kind "vote" and target set to a seat number (value is ${state.value}).`;
    } } } }));
  const sent = [];
  f.sdk.context.run = async (_id, vars) => {
    sent.push(vars);
    const callId = f.admit(vars);
    const failed = sent.length === 1;
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.at(-1).seq + 1, callId, status: failed ? 'failed' : 'complete', settled: true, charged: 1 });
    return failed
      ? { callId, status: 'failed', text: '', charged: 1, settled: true, toolCall: null, reasonCode: 'forced_tool_missing' }
      : { callId, status: 'complete', text: '', charged: 1, settled: true, toolCall: { valid: true, name: 'move', args: { by: 1 } } };
  };
  const result = await game.turn.run([{ step: 'resolve' }]);
  assert.equal(result.rows.at(-1).status, 'applied');
  assert.equal(sent[0].hgRepair, undefined);
  assert.equal(sent[1].hgRepair, 'This round is vote: call move with kind "vote" and target set to a seat number (value is 0).');
  assert.deepEqual(seen, [{ code: 'tool_missing', forced: true, hint: 'Call move exactly once, with every argument its schema requires.' }]);
});

test('a repair line hook that throws or returns nothing leaves the generic line', async () => {
  for (const hook of [() => { throw new Error('card bug'); }, () => '  ', () => 42]) {
    let called = 0;
    const repairHint = (...args) => { called += 1; return hook(...args); };
    const f = fixture();
    const game = await ready(f, definition({ steps: { resolve: { version: 1, channel: 'context', context: 'turn', tool: 'move', purpose: 'resolve', repairHint } } }));
    const sent = [];
    f.sdk.context.run = async (_id, vars) => {
      sent.push(vars);
      const callId = f.admit(vars);
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.at(-1).seq + 1, callId, status: 'complete', settled: true, charged: 1 });
      return { callId, status: 'complete', text: '', charged: 1, settled: true, toolCall: sent.length === 1 ? null : { valid: true, name: 'move', args: { by: 1 } } };
    };
    await game.turn.run([{ step: 'resolve' }]);
    assert.equal(called, 1, 'the hook was asked');
    // A complete reply with no tool call: the model did make no call, and the line says so.
    assert.equal(sent[1].hgRepair, 'No tool call was returned. Call move with valid arguments instead of replying with plain text.');
  }
});

// A vote round runs several seats in one turn: a seat that failed free after others were
// applied and charged is not a charged failure.
test("a kept failure gives the failed step's own charge beside the turn's", async () => {
  const f = fixture();
  const step = (purpose) => ({ version: 1, channel: 'context', context: 'turn', tool: 'move', purpose, repair: 0 });
  const game = await ready(f, definition({ steps: { a: step('a'), b: step('b') } }));
  let calls = 0;
  f.sdk.context.run = async (_id, vars) => {
    calls += 1;
    const callId = f.admit(vars);
    const ok = calls === 1;
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.at(-1).seq + 1, callId, status: ok ? 'complete' : 'failed', settled: true, charged: ok ? 2 : 0 });
    return ok
      ? { callId, status: 'complete', text: '', charged: 2, settled: true, toolCall: { valid: true, name: 'move', args: { by: 1 } } }
      : { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null, reasonCode: 'service_unavailable' };
  };
  const result = await game.turn.run([{ step: 'a' }, { step: 'b' }]);
  assert.deepEqual(result.rows.map((r) => [r.step, r.status, r.charged]), [['a', 'applied', 2], ['b', 'failed', 0]]);
  const kept = game.turn.retryable();
  assert.deepEqual([kept.charge, kept.stepCharge], ['some', 'none']);
});

// 1.6.0: the final failed row says when the AI answered without a valid move (toolError), so a
// status bar can tell it from an upstream failure; a later failure of another kind is not named
// after an earlier attempt's tool problem.
for (const [name, answers, expected] of [
  ['no call', ['none', 'none'], ['tool_missing', 'tool_missing']],
  ['the wrong tool', ['wrong', 'wrong'], ['wrong_tool', 'wrong_tool']],
  ['bad arguments', ['bad', 'bad'], ['invalid_tool_args', 'invalid_tool_args']],
  ['a move the card refused', ['refused', 'refused'], [undefined, 'command_rejected']],
  ['a timeout after a missing move', ['none', 'timeout'], ['failed', undefined]],
]) test(`the final failed row marks a tool failure: ${name}`, async () => {
  const f = fixture();
  const game = await ready(f, definition({ steps: { resolve: { version: 1, channel: 'context', context: 'turn', tool: 'move', purpose: 'resolve' } } }));
  f.sdk.context.run = async (_id, vars) => {
    const next = answers.shift();
    const callId = f.admit(vars);
    const status = next === 'timeout' ? 'failed' : 'complete';
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.at(-1).seq + 1, callId, status, settled: true, charged: 1 });
    const toolCall = next === 'wrong' ? { valid: true, name: 'other', args: {} } : next === 'bad' ? { valid: false, name: 'move', error: 'by must be a number' }
      : next === 'refused' ? { valid: true, name: 'move', args: { by: 0 } } : null;
    return { callId, status, text: '', charged: 1, settled: true, toolCall };
  };
  const result = await game.turn.run([{ step: 'resolve' }]);
  const last = result.rows.at(-1);
  assert.equal(last.status, 'failed');
  if (expected[0] !== undefined) assert.equal(last.error, expected[0]);
  assert.equal(last.toolError, expected[1]);
});

// 1.6.1: a card may give a step a fallback move. When the call was stopped and the game refuses
// that move too, the row names the stop: a status bar must not send a stopped call again.
for (const [status, error] of [['stopped', 'stopped'], ['failed', 'Zero move']]) {
  test(`a refused fallback does not hide a stop: ${status}`, async () => {
    const f = fixture();
    const step = { version: 1, channel: 'context', context: 'turn', tool: 'move', purpose: 'resolve', fallback: () => ({ name: 'move', args: { by: 0 } }) };
    const game = await ready(f, definition({ steps: { resolve: step } }));
    f.sdk.context.run = async (_id, vars) => {
      const callId = f.admit(vars);
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.at(-1).seq + 1, callId, status, settled: true, charged: 3 });
      return { callId, status, text: '', charged: 3, settled: true, toolCall: null };
    };
    const result = await game.turn.run([{ step: 'resolve' }]);
    assert.deepEqual([result.rows.at(-1).status, result.rows.at(-1).error], ['failed', error]);
    assert.equal(game.turn.retryable().error, error);
  });
}
