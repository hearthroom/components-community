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
  const src = ['turn.mjs', 'saves.mjs', 'slot-store.mjs', 'slot-save.mjs'].map((name) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8')).join('\n');
  const thrown = new Set([...src.matchAll(/turnError\('([^']+)'/g)].map((m) => m[1]));
  if (/busyError\(/.test(src)) thrown.add('BUSY');
  assert.deepEqual([...thrown].sort(), [...TURN_ERROR_CODES].sort());
  assert.equal(/\bnew Error\('(Plan requires|Unknown step|Turn quote is stale|Missing step capability|Conversation changed|Pending turn exceeds)/.test(src), false,
    'turn errors go through turnError so they carry a code');
});
