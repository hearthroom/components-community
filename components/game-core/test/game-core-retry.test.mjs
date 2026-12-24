import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/index.mjs';
import { definition, fixture, model, planSteps, tool } from '../conformance/fixture.mjs';
import { noise } from './stored-noise.mjs';

function defWithoutFallback(overrides = {}) {
  const base = definition(overrides);
  const steps = { ...base.steps };
  steps.resolve = {
    version: 1,
    channel: 'context',
    context: 'turn',
    tool,
    purpose: 'resolve',
  };
  steps.resolve2 = {
    version: 1,
    channel: 'context',
    context: 'turn',
    tool,
    purpose: 'resolve2',
  };
  return { ...base, steps };
}

async function bootGame(def, f) {
  const game = createGame(def, f.sdk, { seed: 'retry-seed' });
  await game.save.restore();
  assert.equal(game.save.startNew('retry-seed'), true);
  return game;
}

test('opt-in fallback: step without fallback fails cleanly and exposes retryable without silently applying rules', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  f.sdk.context.run = async (_id, vars) => ({
    callId: f.admit(vars),
    status: 'failed',
    text: '',
    charged: 0,
    settled: true,
    toolCall: null,
  });
  const game = await bootGame(def, f);
  const result = await game.turn.run([{ step: 'resolve' }]);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].status, 'failed');
  assert.equal(result.rows[0].error, 'failed');
  assert.equal(game.state.value, 0);
  assert.equal(game.turn.pending(), null);
  const info = game.turn.retryable();
  assert.ok(info);
  assert.equal(info.turn, 1);
  assert.equal(info.offset, 0);
  assert.equal(info.retryCount, 1);
  assert.equal(info.channel, 'context');
  assert.equal(info.error, 'failed');
  assert.equal(info.steps.length, 1);
  assert.equal(info.steps[0].step, 'resolve');
});

test('upstream 5xx / settled model failures retry safely on the same turn with fresh idempotency keys', async () => {
  for (const status of ['failed', 'interrupted', 'stopped', 'moderated', 'discarded']) {
    const f = fixture();
    const def = defWithoutFallback();
    const keys = [];
    let attempt = 0;
    f.sdk.context.run = async (_id, vars, opts) => {
      keys.push(opts.idempotencyKey);
      const callId = f.admit(vars);
      attempt += 1;
      if (attempt <= 2) {
        f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status, settled: true, charged: 0 });
        return { callId, status, text: '', charged: 0, settled: true, toolCall: null };
      }
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
      return { ...model(3), callId };
    };
    const game = await bootGame(def, f);
    const first = await game.turn.run([{ step: 'resolve' }]);
    assert.equal(first.rows[0].status, 'failed', status);
    assert.equal(game.turnNo, 1);
    assert.equal(game.state.value, 0);

    const second = await game.turn.retry();
    assert.equal(second.rows[0].status, 'failed', status);
    assert.equal(game.turnNo, 1);
    assert.equal(game.state.value, 0);
    assert.equal(game.turn.retryable()?.retryCount, 2);

    const third = await game.turn.retry();
    assert.equal(third.rows[0].status, 'applied', status);
    assert.equal(game.turnNo, 1);
    assert.equal(game.state.value, 3);
    assert.equal(game.turn.retryable(), null);
    assert.equal(new Set(keys).size, 3, 'each retry must use a distinct idempotencyKey');
    assert.match(keys[1], /:r1$/);
    assert.match(keys[2], /:r2$/);
  }
});

test('repair exhaustion without fallback becomes retryable and clears stale hgRepair on retry', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  const sentVars = [];
  let calls = 0;
  f.sdk.context.run = async (_id, vars) => {
    sentVars.push(structuredClone(vars));
    const callId = f.admit(vars);
    calls += 1;
    if (calls <= 2) {
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 1 });
      return { ...model(0), charged: 1, callId }; // validate rejects by === 0
    }
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
    return { ...model(4), charged: 2, callId };
  };
  const game = await bootGame(def, f);
  const first = await game.turn.run([{ step: 'resolve' }]);
  assert.deepEqual(first.rows.map((r) => r.status), ['failed', 'failed']);
  assert.equal(sentVars[0].hgRepair, undefined);
  assert.equal(sentVars[1].hgRepair, 'Zero move');
  assert.ok(game.turn.retryable());

  const retried = await game.turn.retry();
  assert.deepEqual(retried.rows.map((r) => r.status), ['applied']);
  assert.equal(sentVars[2].hgRepair, undefined, 'retry starts fresh without stale repair hint');
  assert.equal(game.state.value, 4);
  assert.equal(game.turnNo, 1);
  assert.equal(game.turn.retryable(), null);
});

test('admission refusals are retryable on the same turn without double charging', async () => {
  for (const code of ['INSUFFICIENT', 'MODEL_UNSUPPORTED', 'RATE_LIMITED', 'PAUSED', 'BUSY', 'CONTEXT_UNAVAILABLE']) {
    const f = fixture();
    const def = defWithoutFallback();
    let fail = true;
    const keys = [];
    f.sdk.context.run = async (_id, vars, opts) => {
      keys.push(opts.idempotencyKey);
      if (fail) {
        fail = false;
        throw Object.assign(new Error(code), { code, ...(code === 'RATE_LIMITED' ? { data: { retryAfter: 3 } } : {}) });
      }
      const callId = f.admit(vars);
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
      return { ...model(5), callId };
    };
    const game = await bootGame(def, f);
    const first = await game.turn.run([{ step: 'resolve' }]);
    assert.equal(first.rows[0].status, 'stopped', code);
    assert.equal(first.rows[0].error, code);
    assert.equal(first.charged, 0);
    assert.equal(game.turn.retryable()?.error, code);

    const retried = await game.turn.retry();
    assert.equal(retried.rows[0].status, 'applied', code);
    assert.equal(retried.charged, 2);
    assert.equal(game.state.value, 5);
    assert.equal(game.turnNo, 1);
    assert.equal(new Set(keys).size, 2);
  }
});

test('multi-step partial failure retries only unapplied tail without double-applying or double-charging earlier steps', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  let runCalls = 0;
  const seenSteps = [];
  f.sdk.context.run = async (_id, vars, opts) => {
    runCalls += 1;
    seenSteps.push(opts.idempotencyKey);
    const callId = f.admit(vars);
    if (runCalls === 2) {
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
      return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
    }
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
    return { ...model(runCalls === 1 ? 2 : 3), callId };
  };
  const game = await bootGame(def, f);
  const first = await game.turn.run([{ step: 'resolve' }, { step: 'resolve2' }, { step: 'resolve' }]);
  assert.deepEqual(first.rows.map((r) => r.status), ['applied', 'failed', 'stopped']);
  assert.equal(first.rows[2].error, 'previous_step_stopped');
  assert.equal(game.state.value, 2, 'only step 0 applied');
  assert.equal(runCalls, 2, 'step 2 did not run after step 1 failed');

  const info = game.turn.retryable();
  assert.equal(info.offset, 1);
  assert.deepEqual(info.steps.map((s) => s.step), ['resolve2', 'resolve']);

  const second = await game.turn.retry();
  assert.deepEqual(second.rows.map((r) => r.status), ['applied', 'applied']);
  assert.equal(second.charged, 4);
  assert.equal(game.state.value, 8, '2 (step 0) + 3 (step 1) + 3 (step 2), step 0 never re-applied');
  assert.equal(game.turnNo, 1);
  assert.equal(runCalls, 4);
  assert.equal(new Set(seenSteps).size, 4);
});

test('mid-flight NETWORK refuses blind retry until manual reconcile proves outcome', async () => {
  // Case A: never reached server (admission === 'missing') -> reconcile -> retryable -> retry succeeds
  {
    const f = fixture();
    const def = defWithoutFallback();
    let offline = true;
    f.sdk.context.run = async (_id, vars) => {
      if (offline) throw Object.assign(new Error('Offline'), { code: 'NETWORK' });
      const callId = f.admit(vars);
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
      return { ...model(7), callId };
    };
    const game = await bootGame(def, f);
    const first = await game.turn.run([{ step: 'resolve' }]);
    assert.equal(first.rows[0].status, 'unknown');
    assert.ok(game.turn.pending());
    assert.equal(game.turn.retryable(), null);
    await assert.rejects(game.turn.retry(), /Resume the unfinished turn first/);

    offline = false;
    const reconciled = await game.turn.resume({ manual: true });
    assert.equal(reconciled.rows[0].status, 'stopped');
    assert.equal(reconciled.rows[0].error, 'confirmation_required');
    assert.equal(game.turn.pending(), null);
    assert.equal(game.turn.retryable()?.error, 'confirmation_required');

    const retried = await game.turn.retry();
    assert.equal(retried.rows[0].status, 'applied');
    assert.equal(game.state.value, 7);
    assert.equal(game.turnNo, 1);
  }

  // Case B: server actually received and completed it -> reconcile applies once, no retry needed
  {
    const f = fixture();
    const def = defWithoutFallback();
    let dropRemaining = 2;
    let callId;
    let savedKey;
    f.sdk.context.run = async (_id, vars, opts) => {
      if (dropRemaining > 0) {
        dropRemaining -= 1;
        savedKey ??= opts.idempotencyKey;
        if (!callId) {
          callId = f.admit(vars);
          f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
        }
        throw Object.assign(new Error('Drop after send'), { code: 'NETWORK' });
      }
      assert.equal(opts.idempotencyKey, savedKey, 'reconcile must replay original idempotency key');
      return { ...model(6), callId };
    };
    const game = await bootGame(def, f);
    const first = await game.turn.run([{ step: 'resolve' }]);
    assert.equal(first.rows[0].status, 'unknown');
    await assert.rejects(game.turn.retry(), /Resume the unfinished turn first/);

    const reconciled = await game.turn.resume({ manual: true });
    assert.equal(reconciled.rows[0].status, 'applied');
    assert.equal(game.state.value, 6);
    assert.equal(game.turn.retryable(), null);
  }

  // Case C: server received and settled as failed -> reconcile marks retryable -> retry uses fresh key
  {
    const f = fixture();
    const def = defWithoutFallback();
    let drops = 2;
    let callId;
    const keys = [];
    f.sdk.context.run = async (_id, vars, opts) => {
      keys.push(opts.idempotencyKey);
      if (drops > 0) {
        drops -= 1;
        if (!callId) {
          callId = f.admit(vars);
          f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
        }
        throw Object.assign(new Error('Drop'), { code: 'NETWORK' });
      }
      if (opts.idempotencyKey === keys[0]) {
        return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
      }
      const nextId = f.admit(vars);
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId: nextId, status: 'complete', settled: true, charged: 2 });
      return { ...model(9), callId: nextId };
    };
    const game = await bootGame(def, f);
    await game.turn.run([{ step: 'resolve' }]);
    const reconciled = await game.turn.resume({ manual: true });
    assert.equal(reconciled.rows[0].status, 'failed');
    assert.ok(game.turn.retryable());

    const retried = await game.turn.retry();
    assert.equal(retried.rows[0].status, 'applied');
    assert.equal(game.state.value, 9);
    assert.notEqual(keys.at(-1), keys[0]);
  }
});

test('offline before send on an already-verified route returns retryable NETWORK without locking the page', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  const game = await bootGame(def, f);
  // First establish verified route via checkpoint or restore (bootGame already ran restore() with valid identity)
  const origInstances = f.sdk.context.instances;
  const origArchive = f.sdk.archive.list;
  f.sdk.context.instances = async () => { throw Object.assign(new Error('Offline'), { code: 'NETWORK' }); };
  f.sdk.archive.list = async () => { throw Object.assign(new Error('Offline'), { code: 'NETWORK' }); };

  const offlineRes = await game.turn.run([{ step: 'resolve' }]);
  assert.equal(offlineRes.rows[0].status, 'stopped');
  assert.equal(offlineRes.rows[0].error, 'NETWORK');
  assert.equal(offlineRes.charged, 0);
  assert.equal(game.locked, null, 'transient offline on verified route must not brick the page');
  assert.equal(game.turn.retryable()?.error, 'NETWORK');

  // Reconnect and retry
  f.sdk.context.instances = origInstances;
  f.sdk.archive.list = origArchive;
  f.sdk.context.run = async (_id, vars) => {
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
    return { ...model(8), callId };
  };
  const retried = await game.turn.retry();
  assert.equal(retried.rows[0].status, 'applied');
  assert.equal(game.state.value, 8);
  assert.equal(game.turnNo, 1);
  assert.equal(game.turn.retryable(), null);
});

test('settled failure survives page reload via 1.0.5 restore and can still be retried without re-running applied steps', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  let calls = 0;
  f.sdk.context.run = async (_id, vars) => {
    calls += 1;
    const callId = f.admit(vars);
    if (calls === 2) {
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
      return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
    }
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
    return { ...model(calls === 1 ? 2 : 5), callId };
  };
  const game = await bootGame(def, f);
  await game.turn.run([{ step: 'resolve' }, { step: 'resolve2' }]);
  assert.equal(game.state.value, 2);

  const reloaded = createGame(def, f.sdk, { seed: 'other' });
  assert.equal(await reloaded.save.restore(), true);
  assert.equal(reloaded.state.value, 2);
  assert.equal(reloaded.turn.pending(), null);
  const info = reloaded.turn.retryable();
  assert.ok(info, 'retryable tail restored after reload');
  assert.equal(info.offset, 1);
  assert.deepEqual(info.steps.map((s) => s.step), ['resolve2']);

  const retried = await reloaded.turn.retry();
  assert.deepEqual(retried.rows.map((r) => r.status), ['applied']);
  assert.equal(reloaded.state.value, 7);
  assert.equal(reloaded.turnNo, 1);
});

test('1.0.6 invalidation: dispatch, startNew, navigation, dispose, and cancel all clear retryable synchronously', async () => {
  const scenarios = ['dispatch', 'startNew', 'switch', 'back', 'dispose', 'cancel'];
  for (const action of scenarios) {
    const f = fixture();
    const def = defWithoutFallback();
    f.sdk.context.run = async () => { throw Object.assign(new Error('Rate limited'), { code: 'RATE_LIMITED' }); };
    const game = await bootGame(def, f);
    await game.turn.run([{ step: 'resolve' }]);
    assert.ok(game.turn.retryable(), `setup retryable for ${action}`);

    if (action === 'dispatch') game.dispatch('roll', {});
    else if (action === 'startNew') game.save.startNew('fresh');
    else if (action === 'switch') f.emit('conversation:switch', { conversationId: 'other' });
    else if (action === 'back') f.emit('back');
    else if (action === 'dispose') f.emit('dispose');
    else if (action === 'cancel') await game.turn.cancel();

    assert.equal(game.turn.retryable(), null, `${action} must clear retryable`);
    await assert.rejects(game.turn.retry(), /No failed turn to retry|Restore or start a new game first|A restore is in progress|Game disposed/);
  }
});

test('1.0.6 consistency: turn.retry preempts active ai.narrate just like turn.run', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  let failOnce = true;
  let narrateSignal;
  f.sdk.context.run = async (id, vars, opts) => {
    if (id === 'narrator') {
      narrateSignal = opts.signal;
      return new Promise((_resolve, reject) => {
        opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError', code: 'ABORTED' })));
      });
    }
    if (failOnce) {
      failOnce = false;
      throw Object.assign(new Error('Rate limit'), { code: 'RATE_LIMITED' });
    }
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 1 });
    return { ...model(2), callId };
  };
  const game = await bootGame(def, f);
  await game.turn.run([{ step: 'resolve' }]);
  assert.ok(game.turn.retryable());

  const narrateP = game.ai.narrate('narrator', { line: 'hi' });
  const narrateRejection = assert.rejects(narrateP, /aborted/i);
  await new Promise((r) => setImmediate(r));
  const retried = await game.turn.retry();
  assert.equal(narrateSignal?.aborted, true);
  await narrateRejection;
  assert.equal(retried.rows[0].status, 'applied');
  assert.equal(game.state.value, 2);
});

test('quoted turn retry preserves remaining maxCharge budget and uses fresh batch idempotency key', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  let failBatch = true;
  const batchKeys = [];
  const batchLimits = [];
  const origOpen = f.sdk.batch.open;
  f.sdk.batch.open = async (opts) => {
    batchKeys.push(opts.idempotencyKey);
    batchLimits.push(opts.maxCharge);
    if (failBatch) {
      failBatch = false;
      throw Object.assign(new Error('Rate limited'), { code: 'RATE_LIMITED' });
    }
    return origOpen(opts);
  };
  let runCalls = 0;
  f.sdk.context.run = async (_id, vars) => {
    runCalls += 1;
    const callId = f.admit(vars);
    if (runCalls === 2) {
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
      return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
    }
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
    return { ...model(2), callId };
  };
  const game = await bootGame(def, f);
  const quoted = await game.turn.plan([{ step: 'resolve' }, { step: 'resolve2' }]);
  await assert.rejects(game.turn.run(quoted, { maxCharge: 8 }), { code: 'RATE_LIMITED' });
  assert.equal(game.turn.retryable()?.error, 'RATE_LIMITED');

  // First retry opens batch (limit 8): step 0 applies (charged 2), step 1 fails (charged 0)
  const partial = await game.turn.retry();
  assert.deepEqual(partial.rows.map((r) => r.status), ['applied', 'failed']);
  assert.equal(game.state.value, 2);
  assert.equal(game.turn.retryable()?.offset, 1);

  // Second retry opens fresh batch with remaining budget 8 - 2 = 6, runs only step 1
  const done = await game.turn.retry();
  assert.deepEqual(done.rows.map((r) => r.status), ['applied']);
  assert.equal(game.state.value, 4);
  assert.equal(game.turnNo, 1);
  assert.equal(new Set(batchKeys).size, 3);
  assert.deepEqual(batchLimits, [8, 8, 6]);
});

test('two-tab conflict: another tab advancing after failure causes stale turn.retry to lock newer_progress without sending', async () => {
  const live = fixture();
  const def = defWithoutFallback();
  let failOnce = true;
  live.sdk.context.run = async (_id, vars) => {
    const callId = live.admit(vars);
    if (failOnce) {
      failOnce = false;
      live.transcript.contexts.push({ role: 'assistant', seq: live.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
      return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
    }
    live.transcript.contexts.push({ role: 'assistant', seq: live.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
    return { ...model(5), callId };
  };
  const stale = await bootGame(def, live);
  await stale.turn.run([{ step: 'resolve' }]);
  assert.ok(stale.turn.retryable());

  // Snapshot stale storage before another tab progresses
  const other = createGame(def, live.sdk, { seed: 'retry-seed' });
  assert.equal(await other.save.restore(), true);
  const progressed = await other.turn.retry();
  assert.equal(progressed.rows[0].status, 'applied');
  assert.equal(other.state.value, 5);

  const callsBefore = live.calls.length;
  const locked = await stale.turn.retry();
  assert.equal(locked.rows.at(-1).error, 'newer_progress');
  assert.equal(stale.locked, 'newer_progress');
  assert.equal(stale.turn.retryable(), null);
  assert.equal(live.calls.length, callsBefore, 'stale retry must not send another paid call');
});

test('main-chat main_not_sent becomes retryable via turn.retry', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  let failOnce = true;
  f.sdk.message.send = async (text) => {
    if (failOnce) {
      failOnce = false;
      throw Object.assign(new Error('Denied'), { code: 'UNAUTHORIZED' });
    }
    f.transcript.revision = '2';
    f.transcript.messages.push(
      { id: 'u-1', role: 'user', complete: true, replyTo: null, content: text },
      { id: 'a-1', role: 'ai', complete: true, replyTo: 'u-1', toolCall: model(3).toolCall },
    );
    f.emit('message:done', { id: 'shell-a-1', serverId: 'a-1', role: 'ai', toolCall: model(3).toolCall });
  };
  const game = await bootGame(def, f);
  const first = await game.turn.run([{ step: 'main' }]);
  assert.equal(first.rows[0].error, 'main_not_sent');
  assert.equal(game.turn.retryable()?.channel, 'main');

  const retried = await game.turn.retry();
  assert.equal(retried.rows[0].status, 'applied');
  assert.equal(game.state.value, 3);
  assert.equal(game.turn.retryable(), null);
});

test('explicit user cancel before send does not mark the turn retryable', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  const game = await bootGame(def, f);
  let release;
  const hold = new Promise((r) => { release = r; });
  const origCapture = f.sdk.context.instances;
  f.sdk.context.instances = async () => {
    await hold;
    return origCapture();
  };
  const running = game.turn.run([{ step: 'resolve' }]);
  await new Promise((r) => setImmediate(r));
  await game.turn.cancel();
  release();
  const res = await running;
  assert.equal(res.rows[0].error, 'cancelled');
  assert.equal(game.turn.retryable(), null);
});

test('built dist/index.mjs bundle exposes turn.retryable and turn.retry cleanly', async () => {
  const { createGame: createDistGame } = await import('../dist/index.mjs');
  const f = fixture();
  const def = defWithoutFallback();
  let calls = 0;
  f.sdk.context.run = async (_id, vars) => {
    calls += 1;
    const callId = f.admit(vars);
    if (calls === 1) {
      f.transcript.contexts.push({ role: 'assistant', seq: 1, callId, status: 'failed', settled: true, charged: 0 });
      return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
    }
    f.transcript.contexts.push({ role: 'assistant', seq: 2, callId, status: 'complete', settled: true, charged: 1 });
    return { ...model(4), callId };
  };
  const game = createDistGame(def, f.sdk, { seed: 'dist-retry-seed' });
  await game.save.restore();
  assert.equal(game.save.startNew('dist-retry-seed'), true);

  const first = await game.turn.run([{ step: 'resolve' }]);
  assert.equal(first.rows[0].status, 'failed');
  assert.equal(game.turn.retryable()?.turn, 1);

  const second = await game.turn.retry();
  assert.equal(second.rows[0].status, 'applied');
  assert.equal(game.state.value, 4);
  assert.equal(game.turn.retryable(), null);
});

test('two tabs restoring the same failed turn and retrying in parallel share one idempotency key and charge once', async () => {
  for (const impl of ['src', 'dist']) {
    const { createGame: makeGame } = await import(`../${impl}/index.mjs`);
    const f = fixture();
    const def = defWithoutFallback();
    f.sdk.context.run = async (_id, vars) => {
      const callId = f.admit(vars);
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
      return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
    };
    const first = makeGame(def, f.sdk, { seed: 'two-tab-retry' });
    await first.save.restore();
    assert.equal(first.save.startNew('two-tab-retry'), true);
    await first.turn.run([{ step: 'resolve' }]);

    const ledger = new Map();
    const keys = [];
    let release;
    const gate = new Promise((r) => { release = r; });
    const openTab = async () => {
      const s = fixture({ stored: structuredClone(f.stored), transcript: f.transcript });
      s.sdk.context.run = async (_id, vars, opts) => {
        keys.push(opts.idempotencyKey);
        if (keys.length === 2) release();
        await gate;
        if (!ledger.has(opts.idempotencyKey)) {
          const callId = s.admit(vars);
          s.transcript.contexts.push({ role: 'assistant', seq: s.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
          ledger.set(opts.idempotencyKey, { ...model(5), callId });
        }
        return structuredClone(ledger.get(opts.idempotencyKey));
      };
      const g = makeGame(def, s.sdk, { seed: 'other' });
      assert.equal(await g.save.restore(), true);
      assert.ok(g.turn.retryable());
      return g;
    };
    const [tabB, tabC] = await Promise.all([openTab(), openTab()]);
    await Promise.allSettled([tabB.turn.retry(), tabC.turn.retry()]);
    assert.equal(keys.length, 2);
    assert.equal(keys[0], keys[1], `${impl}: parallel tabs must reuse the persisted retry idempotency key`);
    assert.equal(ledger.size, 1, `${impl}: server ledger must only bill once`);
  }
});

test('two tabs with staggered settlement share one retry key while a fresh turn after restore uses a new execution', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  let failedKey = null;
  f.sdk.context.run = async (_id, vars, opts) => {
    failedKey = opts.idempotencyKey;
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
    return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
  };
  const first = await bootGame(def, f);
  await first.turn.run([{ step: 'resolve' }]);

  const ledger = new Map();
  const keys = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  const tabs = [];
  const openTab = async () => {
    const s = fixture({ stored: structuredClone(f.stored), transcript: f.transcript });
    s.sdk.context.run = async (_id, vars, opts) => {
      const k = opts.idempotencyKey;
      keys.push(k);
      if (keys.length === 2) release();
      await gate;
      if (keys.indexOf(k) === 1) await new Promise((r) => setTimeout(r, 20));
      if (!ledger.has(k)) {
        const callId = s.admit(vars);
        s.transcript.contexts.push({ role: 'assistant', seq: s.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
        ledger.set(k, { ...model(5), callId });
      }
      return structuredClone(ledger.get(k));
    };
    const g = createGame(def, s.sdk, { seed: 'other' });
    assert.equal(await g.save.restore(), true);
    tabs.push({ s, g });
    return g;
  };
  const [tabB, tabC] = await Promise.all([openTab(), openTab()]);
  await Promise.allSettled([tabB.turn.retry(), tabC.turn.retry()]);
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  assert.equal(ledger.size, 1);

  // A new turn after restoring the settled save still gets a fresh execution id.
  let freshKey = null;
  const sFresh = fixture({ stored: structuredClone(tabs[0].s.stored), transcript: f.transcript });
  sFresh.sdk.context.run = async (_id, vars, opts) => {
    freshKey = opts.idempotencyKey;
    const callId = sFresh.admit(vars);
    sFresh.transcript.contexts.push({ role: 'assistant', seq: sFresh.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
    return { ...model(2), callId };
  };
  const gFresh = createGame(def, sFresh.sdk, { seed: 'other' });
  assert.equal(await gFresh.save.restore(), true);
  await gFresh.turn.run([{ step: 'resolve' }]);
  assert.ok(freshKey);
  assert.notEqual(freshKey.split(':')[2], failedKey.split(':')[2]);
});

test('cancel during probe or active narration prevents retry from dispatching a model call', async () => {
  for (const mode of ['delayed', 'active']) {
    const f = fixture();
    const def = defWithoutFallback();
    let releaseProbe = null;
    let blockProbe = false;
    f.sdk.shared = {
      read: async () => {
        if (blockProbe) await new Promise((r) => { releaseProbe = r; });
        else throw Object.assign(new Error('NETWORK'), { code: 'NETWORK' });
      },
    };
    let modelCalls = 0;
    f.sdk.context.run = async (id, vars) => {
      if (id === 'narrator') return new Promise(() => {});
      modelCalls += 1;
      const callId = f.admit(vars);
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
      return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
    };
    const g = createGame(def, f.sdk, { seed: `cancel-${mode}`, sharedProbeKey: 'probe' });
    await g.save.restore();
    assert.equal(g.save.startNew(`cancel-${mode}`), true);
    await g.turn.run([{ step: 'resolve' }]);
    assert.equal(modelCalls, 1);
    if (mode === 'active') {
      void g.ai.narrate('narrator', {}).catch(() => {});
      await new Promise((r) => setTimeout(r, 2));
    }
    blockProbe = mode === 'delayed';
    const retryPromise = g.turn.retry();
    await g.turn.cancel();
    releaseProbe?.();
    const res = await retryPromise;
    assert.equal(res.rows[0].error, 'cancelled');
    assert.equal(modelCalls, 1, `${mode}: cancelled retry must not send a second model call`);
    assert.equal(g.turn.retryable(), null);
  }
});

test('pre-send save.set failure, save.set RATE_LIMITED retry, and offline retry preserve retryable and retryCount without billing', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  let calls = 0;
  f.sdk.context.run = async (_id, vars, opts) => {
    calls += 1;
    const callId = f.admit(vars);
    if (calls === 1) {
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
      return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
    }
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
    return { ...model(4), callId, key: opts.idempotencyKey };
  };
  const g = await bootGame(def, f);
  await g.turn.run([{ step: 'resolve' }]);
  const beforeCount = g.turn.retryable()?.retryCount;
  assert.equal(beforeCount, 1);

  // Pre-send non-rate-limit save failure on a batched retry must preserve retryable without calling the model.
  const origSet = f.sdk.save.set;
  let failNetworkOnce = true;
  f.sdk.save.set = async (...args) => {
    if (failNetworkOnce) {
      failNetworkOnce = false;
      throw Object.assign(new Error('NETWORK'), { code: 'NETWORK' });
    }
    return origSet(...args);
  };
  await assert.rejects(() => g.turn.retry({ maxCharge: 6 }), /NETWORK/);
  assert.equal(calls, 1);
  // Batched open() failed after opening a batch, so retryCount advanced once to avoid reusing a closed batch key.
  const afterBatchedCount = g.turn.retryable()?.retryCount;
  assert.ok(afterBatchedCount >= beforeCount);

  // Transient offline capture during retry must not bump retryCount.
  const origInstances = f.sdk.context.instances;
  f.sdk.context.instances = async () => { throw Object.assign(new Error('offline'), { code: 'NETWORK' }); };
  const offlineRes = await g.turn.retry();
  assert.equal(offlineRes.rows[0].error, 'NETWORK');
  assert.equal(g.turn.retryable()?.retryCount, afterBatchedCount);
  f.sdk.context.instances = origInstances;

  // Stage save.set RATE_LIMITED on terminal retry flush queues and retries without error or lost write.
  let rateLimitOnce = true;
  f.sdk.save.set = async (...args) => {
    if (rateLimitOnce) {
      rateLimitOnce = false;
      throw Object.assign(new Error('RATE_LIMITED'), { code: 'RATE_LIMITED', retryAfter: 0.02 });
    }
    return origSet(...args);
  };
  const ok = await g.turn.retry();
  assert.equal(ok.rows[0].status, 'applied');
  assert.equal(g.state.value, 4);
  assert.equal(g.turn.retryable(), null);
  assert.equal(rateLimitOnce, false);
});

test('large failed step avoids duplicating tail steps and rejects over-budget turns before sending', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  let calls = 0;
  f.sdk.context.run = async (_id, vars) => {
    calls += 1;
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 2 });
    return { callId, status: 'failed', text: '', charged: 2, settled: true, toolCall: null };
  };
  const a = await bootGame(def, f);
  const res = await a.turn.run([{ step: 'resolve', input: { extra: 'X'.repeat(33500) } }]);
  assert.equal(res.rows[0].status, 'failed');
  assert.equal(a.turn.pending(), null);
  assert.ok(a.turn.retryable());

  const b = createGame(def, f.sdk, { seed: 'other' });
  assert.equal(await b.save.restore(), true);
  assert.equal(b.turn.pending(), null);
  assert.ok(b.turn.retryable());
  assert.equal(b.turn.retryable().steps[0].input.extra.length, 33500);

  // Near-64 KiB payload is rejected before any model call so settlement cannot exceed the 64 KiB cap.
  const f2 = fixture();
  let calls2 = 0;
  f2.sdk.context.run = async () => { calls2 += 1; return model(1); };
  const c = await bootGame(def, f2);
  await assert.rejects(() => c.turn.run([{ step: 'resolve', input: { extra: noise(63800, 6) } }]), /storage budget/);
  assert.equal(calls2, 0);
});

test('manual checkpoint after a partial failure preserves retryable across reload', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  let n = 0;
  f.sdk.context.run = async (_id, vars) => {
    const callId = f.admit(vars);
    n += 1;
    if (n === 2) {
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
      return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
    }
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
    return { ...model(3), callId };
  };
  const a = await bootGame(def, f);
  await a.turn.run([{ step: 'resolve' }, { step: 'resolve2' }]);
  assert.equal(a.turn.retryable()?.offset, 1);
  assert.equal((await a.save.checkpoint('manual')).ok, true);

  const b = createGame(def, f.sdk, { seed: 'other' });
  assert.equal(await b.save.restore(), true);
  assert.equal(b.state.value, 3);
  assert.equal(b.turn.retryable()?.offset, 1);
  await b.turn.retry();
  assert.equal(n, 3);
  assert.equal(b.state.value, 6);
  assert.equal(b.turn.retryable(), null);
});

test('R1: unadmitted refusal or reconcile(missing) on retry #1 keeps retryCount aligned across tabs so concurrent retries bill once', async () => {
  const errOf = (code) => Object.assign(new Error(code), { code, retryAfter: 1 });
  const settle = (fx, vars, m) => {
    const callId = fx.admit(vars);
    fx.transcript.contexts.push({ role: 'assistant', seq: fx.transcript.contexts.length + 1, callId, status: m.status, settled: true, charged: m.charged });
    return { ...m, callId };
  };
  const failed = { status: 'failed', text: '', charged: 0, settled: true, toolCall: null };

  for (const mode of ['MODEL_UNSUPPORTED', 'RATE_LIMITED', 'INSUFFICIENT', 'reconcile-missing']) {
    const f = fixture();
    const def = defWithoutFallback();
    f.sdk.context.run = async (_id, vars) => settle(f, vars, failed);
    const origin = await bootGame(def, f);
    await origin.turn.run([{ step: 'resolve' }]);

    const fA = fixture({ stored: structuredClone(f.stored), transcript: f.transcript });
    const fB = fixture({ stored: structuredClone(f.stored), transcript: f.transcript });
    const tabA = createGame(def, fA.sdk, { seed: 'other' });
    const tabB = createGame(def, fB.sdk, { seed: 'other' });
    assert.equal(await tabA.save.restore(), true);
    assert.equal(await tabB.save.restore(), true);

    if (mode === 'reconcile-missing') {
      fA.sdk.context.run = async () => { throw errOf('NETWORK'); };
      await tabA.turn.retry();
      assert.ok(tabA.turn.pending());
      await tabA.turn.resume({ manual: true });
    } else {
      fA.sdk.context.run = async () => { throw errOf(mode); };
      await tabA.turn.retry();
    }
    assert.equal(tabA.turn.retryable()?.retryCount, 1, `${mode}: unadmitted retry must not drift retryCount`);
    assert.equal(tabB.turn.retryable()?.retryCount, 1);

    const ledger = new Map();
    const keys = [];
    let release;
    const gate = new Promise((r) => { release = r; });
    const timer = setTimeout(release, 100);
    const sharedRun = (fx) => async (_id, vars, opts) => {
      const k = opts.idempotencyKey;
      keys.push(k);
      if (keys.length === 2) release();
      await gate;
      if (keys.indexOf(k) === 1) await new Promise((r) => setTimeout(r, 20));
      if (!ledger.has(k)) ledger.set(k, settle(fx, vars, model(5)));
      return structuredClone(ledger.get(k));
    };
    fA.sdk.context.run = sharedRun(fA);
    fB.sdk.context.run = sharedRun(fB);

    await Promise.allSettled([tabA.turn.retry(), tabB.turn.retry()]);
    clearTimeout(timer);
    assert.equal(keys.length, 2, `${mode}: both tabs submitted`);
    assert.equal(keys[0], keys[1], `${mode}: both tabs must share the exact same idempotency key`);
    assert.equal(ledger.size, 1, `${mode}: server ledger must only bill once`);
  }
});

test('R1 boundary: retry #1 that settled an attempt (e.g. paid repair rate-limited) still advances retryCount to r2', async () => {
  const errOf = (code) => Object.assign(new Error(code), { code, retryAfter: 1 });
  const settle = (fx, vars, m) => {
    const callId = fx.admit(vars);
    fx.transcript.contexts.push({ role: 'assistant', seq: fx.transcript.contexts.length + 1, callId, status: m.status, settled: true, charged: m.charged });
    return { ...m, callId };
  };
  const f = fixture();
  const def = defWithoutFallback();
  let calls = 0;
  const keys = [];
  f.sdk.context.run = async (_id, vars, opts) => {
    calls += 1;
    keys.push(opts.idempotencyKey);
    if (calls === 1) return settle(f, vars, { status: 'failed', text: '', charged: 0, settled: true, toolCall: null });
    if (calls === 2) return settle(f, vars, model(0)); // invalid tool output -> triggers repair attempt 1
    if (calls === 3) throw errOf('RATE_LIMITED'); // repair attempt refused after attempt 0 already settled
    return settle(f, vars, model(4));
  };
  const g = await bootGame(def, f);
  await g.turn.run([{ step: 'resolve' }]);
  assert.equal(g.turn.retryable()?.retryCount, 1);

  await g.turn.retry();
  assert.equal(g.turn.retryable()?.retryCount, 2, 'settled attempt 0 must advance retryCount so retry #2 uses a fresh key');
  const ok = await g.turn.retry();
  assert.equal(ok.rows[0].status, 'applied');
  assert.ok(keys[1].endsWith(':r1'));
  assert.ok(keys[3].endsWith(':r2'));
});

test('O2: corrupted negative or out-of-bounds failedOffset in hg-pending is ignored safely on restore', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  f.sdk.context.run = async (_id, vars) => {
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
    return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
  };
  const a = await bootGame(def, f);
  await a.turn.run([{ step: 'resolve' }]);
  const raw = f.stored.get('hg-pending');
  raw.retryable.failedOffset = -1;
  const b = createGame(def, f.sdk, { seed: 'other' });
  assert.equal(await b.save.restore(), true);
  assert.equal(b.turn.retryable(), null);
});

function hiddenSeatHarness() {
  const f = fixture();
  const byScope = new Map();
  const scopeId = (context, instance = '', source = 'card') => JSON.stringify([context, instance, source]);
  let nextCall = 0;

  // Simulate visible:false hidden contexts: omitted from sdk.context.instances(),
  // accessible via direct sdk.context.list(context, { instance, source }).
  const wrapSdk = (fx) => {
    fx.sdk.context.instances = async () => [];
    fx.sdk.context.list = async (context, { instance = '', source = 'card', afterSeq = 0, limit = 100 } = {}) => {
      const entries = byScope.get(scopeId(context, instance, source));
      if (!entries) throw Object.assign(new Error('Context unavailable'), { code: 'CONTEXT_UNAVAILABLE' });
      const slice = entries.filter((e) => e.seq > afterSeq).slice(0, limit);
      return { entries: structuredClone(slice), nextAfterSeq: slice.at(-1)?.seq ?? afterSeq };
    };
  };
  wrapSdk(f);

  const recordHidden = (context, instance, vars, { status = 'complete', charged = 2, settled = true, includeAssistant = true, toolCall } = {}) => {
    const key = scopeId(context, instance, 'card');
    let list = byScope.get(key);
    if (!list) byScope.set(key, list = []);
    const callId = `hidden-call-${++nextCall}`;
    list.push({ role: 'user', seq: list.length + 1, callId, vars: structuredClone(vars) });
    if (includeAssistant) {
      list.push({ role: 'assistant', seq: list.length + 1, callId, status, settled, charged, ...(toolCall ? { toolCall } : {}) });
    }
    return callId;
  };

  const base = defWithoutFallback();
  const def = {
    ...base,
    steps: {
      ...base.steps,
      seat: { version: 1, channel: 'context', context: 'table_seat', tool, purpose: 'seat' },
    },
  };
  return { f, def, byScope, scopeId, wrapSdk, recordHidden };
}

test('1.0.7 + 1.0.6 hidden dynamic-instance mct seat: 5xx failure confirms callId and turn.retry() settles cleanly', async () => {
  const { f, def, recordHidden } = hiddenSeatHarness();
  let calls = 0;
  const keys = [];
  f.sdk.context.run = async (context, vars, opts = {}) => {
    calls += 1;
    keys.push(opts.idempotencyKey);
    if (calls === 1) {
      const callId = recordHidden(context, opts.instance ?? '', vars, { status: 'failed', charged: 0, settled: true });
      return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
    }
    const callId = recordHidden(context, opts.instance ?? '', vars, { status: 'complete', charged: 2, settled: true });
    return { ...model(6), callId, charged: 2 };
  };

  const game = await bootGame(def, f);
  const first = await game.turn.run([{ step: 'seat', instance: 'run1:seat-2' }]);
  assert.equal(first.rows[0].status, 'failed');
  assert.equal(game.locked, null);
  assert.equal(game.turn.pending(), null);
  assert.equal(game.turn.retryable()?.steps[0]?.instance, 'run1:seat-2');

  const retried = await game.turn.retry();
  assert.equal(retried.rows[0].status, 'applied');
  assert.equal(game.state.value, 6);
  assert.equal(game.turn.retryable(), null);
  assert.equal(keys.length, 2);
  assert.match(keys[1], /:r1$/);
});

test('1.0.7 + 1.0.6 hidden dynamic-instance mct seat: mid-flight NETWORK after admission reconciles as accepted without double-charge', async () => {
  const { f, def, recordHidden } = hiddenSeatHarness();
  let dropRemaining = 2;
  let callId;
  let savedKey;
  f.sdk.context.run = async (context, vars, opts = {}) => {
    if (dropRemaining > 0) {
      dropRemaining -= 1;
      savedKey ??= opts.idempotencyKey;
      if (!callId) {
        // Server admitted and settled hidden seat-2 before response dropped
        callId = recordHidden(context, opts.instance ?? '', vars, { status: 'complete', charged: 2, settled: true });
      }
      throw Object.assign(new Error('network drop'), { code: 'NETWORK' });
    }
    // Reconcile recovery call replays original idempotencyKey without creating a second server admission
    assert.equal(opts.idempotencyKey, savedKey, 'reconcile must replay original idempotency key');
    return { ...model(5), callId, charged: 2 };
  };

  const game = await bootGame(def, f);
  const unk = await game.turn.run([{ step: 'seat', instance: 'run1:seat-2' }]);
  assert.equal(unk.rows[0].status, 'unknown');
  assert.equal(game.turn.pending()?.state, 'in-flight');

  const resumed = await game.turn.resume({ manual: true });
  assert.equal(resumed.rows[0].status, 'applied');
  assert.equal(game.state.value, 5);
  assert.equal(game.turn.pending(), null);
  assert.equal(game.turn.retryable(), null);
});

test('1.0.7 + 1.0.6 hidden dynamic-instance mct seat: cross-tab retry after checkpoint + reload detects newer_progress on hidden scope', async () => {
  const { f, def, wrapSdk, recordHidden } = hiddenSeatHarness();
  f.sdk.context.run = async () => {
    throw Object.assign(new Error('unsupported'), { code: 'MODEL_UNSUPPORTED' });
  };
  const origin = await bootGame(def, f);
  const failed = await origin.turn.run([{ step: 'seat', instance: 'run1:seat-2' }]);
  assert.equal(failed.rows[0].status, 'stopped');
  assert.equal(failed.rows[0].error, 'MODEL_UNSUPPORTED');
  assert.equal(origin.turn.retryable()?.steps[0]?.instance, 'run1:seat-2');
  // Checkpoint saves retryable + retryScopes while hidden seat-2 has ZERO paid entries yet
  assert.equal((await origin.save.checkpoint('before-reload')).ok, true);

  // Clone storage for Tab A and Tab B (separate browser sessions sharing server transcript)
  const fA = fixture({ stored: structuredClone(f.stored), transcript: f.transcript });
  const fB = fixture({ stored: structuredClone(f.stored), transcript: f.transcript });
  wrapSdk(fA);
  wrapSdk(fB);

  let bCalls = 0;
  fB.sdk.context.run = async (context, vars, opts = {}) => {
    bCalls += 1;
    const callId = recordHidden(context, opts.instance ?? '', vars, { status: 'complete', charged: 2, settled: true, toolCall: model(7).toolCall });
    return { ...model(7), callId, charged: 2 };
  };
  const tabB = createGame(def, fB.sdk, { seed: 'other' });
  assert.equal(await tabB.save.restore(), true);
  assert.equal(tabB.turn.retryable()?.steps[0]?.instance, 'run1:seat-2');
  const bRes = await tabB.turn.retry();
  assert.equal(bRes.rows[0].status, 'applied');
  assert.equal(bCalls, 1);

  // Tab A reloads (non-manual restore, then clicks Retry) -> must detect Tab B's hidden seat-2 settlement and lock without sending
  let aCalls = 0;
  fA.sdk.context.run = async () => { aCalls += 1; return model(9); };
  const tabA = createGame(def, fA.sdk, { seed: 'other' });
  assert.equal(await tabA.save.restore(), true);
  assert.equal(tabA.turn.retryable()?.steps[0]?.instance, 'run1:seat-2');
  const aRes = await tabA.turn.retry();
  assert.equal(aRes.rows.at(-1).error, 'newer_progress');
  assert.equal(tabA.locked, 'newer_progress');
  assert.equal(aCalls, 0);

  // Tab C reloads with manual:true restore -> hg-meta retryScopes probes hidden seat-2 immediately, so the stale
  // checkpoint is not restored: since 1.9.12 Tab B's progress is worked out from the records instead
  const fC = fixture({ stored: structuredClone(f.stored), transcript: f.transcript });
  wrapSdk(fC);
  const tabC = createGame(def, fC.sdk, { seed: 'other' });
  assert.equal(await tabC.save.restore(undefined, { manual: true }), true);
  assert.equal(tabC.state.value, 7);
  assert.equal(tabC.locked, null);
});

test('1.0.7 captureOutcome isolation: concurrent checkpoint NETWORK failure never masks turn.run fatal capture error', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  const game = await bootGame(def, f);

  // A new game reads its chat once more before its first call (1.9.12); that is over before the two captures.
  f.sdk.context.run = async (_, vars) => ({ ...model(), callId: f.admit(vars) });
  assert.equal((await game.turn.run([{ step: 'resolve' }])).rows.at(-1).status, 'applied');

  // Start checkpoint (capture #1 -> NETWORK) overlapping with turn.run (capture #2 -> HOST_DENIED)
  const gateRun = Promise.withResolvers();
  let call = 0;
  f.sdk.context.instances = async () => {
    call += 1;
    if (call === 1) {
      await gateRun.promise;
      throw Object.assign(new Error('checkpoint offline'), { code: 'NETWORK' });
    }
    gateRun.resolve();
    await new Promise((r) => setTimeout(r, 10));
    throw Object.assign(new Error('host denied'), { code: 'HOST_DENIED' });
  };

  const cpPromise = game.save.checkpoint('concurrent');
  const runPromise = game.turn.run([{ step: 'resolve' }]);
  const [cpRes, runRes] = await Promise.all([cpPromise, runPromise]);
  assert.equal(cpRes.ok, false);
  assert.equal(runRes.rows.at(-1).error, 'progress_unverified');
  assert.equal(game.locked, 'progress_unverified');
});

test('1.0.7 history.list NETWORK failure on verified route returns retryable NETWORK instead of permanent lock', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  // Host without archive.list: identity depends on sdk.history.list
  f.sdk.archive = undefined;
  const game = await bootGame(def, f);

  const origHistory = f.sdk.history.list;
  f.sdk.history.list = async () => { throw Object.assign(new Error('history offline'), { code: 'NETWORK' }); };

  const res = await game.turn.run([{ step: 'resolve' }]);
  assert.equal(res.rows[0].status, 'stopped');
  assert.equal(res.rows[0].error, 'NETWORK');
  assert.equal(game.locked, null);
  assert.equal(game.turn.retryable()?.error, 'NETWORK');

  // Reconnect and retry succeeds
  f.sdk.history.list = origHistory;
  f.sdk.context.run = async (_id, vars) => {
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
    return { ...model(4), callId };
  };
  const ok = await game.turn.retry();
  assert.equal(ok.rows[0].status, 'applied');
  assert.equal(game.state.value, 4);
});

test('1.0.7 turn.cancel() during slow capture in turn.run() cancels cleanly without populating retryable', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  const game = await bootGame(def, f);

  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  f.sdk.context.instances = async () => {
    entered.resolve();
    await release.promise;
    throw Object.assign(new Error('offline'), { code: 'NETWORK' });
  };

  const pendingRun = game.turn.run([{ step: 'resolve' }]);
  await entered.promise;
  await game.turn.cancel();
  release.resolve();

  const res = await pendingRun;
  assert.equal(res.rows[0].status, 'stopped');
  assert.equal(res.rows[0].error, 'cancelled');
  assert.equal(game.turn.retryable(), null);
  assert.equal(game.locked, null);
});

test('1.0.7 + 1.0.6: turn.retry() and save.restore() are mutually exclusive', { timeout: 3000 }, async () => {
  const f = fixture();
  const def = defWithoutFallback();
  let calls = 0;
  f.sdk.context.run = async (_id, vars) => {
    calls += 1;
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
    return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
  };
  const origin = await bootGame(def, f);
  await origin.turn.run([{ step: 'resolve' }]);
  assert.ok(origin.turn.retryable());

  // 1) While save.restore() is in-flight, turn.retry() is refused with BUSY and retryable() is null until restore finishes
  const releaseArchive = Promise.withResolvers();
  const origArchive = f.sdk.archive.list;
  let hold = true;
  f.sdk.archive.list = async () => {
    if (hold) {
      hold = false;
      await releaseArchive.promise;
    }
    return origArchive();
  };
  const reopened = createGame(def, f.sdk, { seed: 'other' });
  let sawRetryableInEvent = false;
  reopened.on('state:change', (ev) => {
    if (ev.reason === 'restore' && reopened.turn.retryable()) sawRetryableInEvent = true;
  });
  const restorePromise = reopened.save.restore();
  assert.equal(reopened.turn.retryable(), null);
  await assert.rejects(reopened.turn.retry(), (err) => err?.code === 'BUSY');
  releaseArchive.resolve();
  assert.equal(await restorePromise, true);
  assert.equal(sawRetryableInEvent, true);
  assert.ok(reopened.turn.retryable());

  // 2) While turn.retry() is in-flight, save.restore() returns false without clearing state or aborting retry
  const retryStarted = Promise.withResolvers();
  const releaseRetry = Promise.withResolvers();
  f.sdk.context.run = async (_id, vars) => {
    retryStarted.resolve();
    await releaseRetry.promise;
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
    return { ...model(6), callId };
  };
  const retryPromise = reopened.turn.retry();
  await retryStarted.promise;
  assert.equal(await reopened.save.restore(), false);
  releaseRetry.resolve();
  const retried = await retryPromise;
  assert.equal(retried.rows[0].status, 'applied');
  assert.equal(reopened.state.value, 6);
  assert.equal(reopened.turn.retryable(), null);
});

test('1.0.8 adoptModel splits tool_missing, wrong_tool, and invalid_tool_args with actionable hgRepair hints (default repair=1)', async () => {
  // 1) tool_missing with required step.tool -> names required tool, says not plain text, repairs on attempt 1
  {
    const f = fixture();
    const def = defWithoutFallback();
    const sentVars = [];
    let calls = 0;
    f.sdk.context.run = async (_id, vars) => {
      sentVars.push(structuredClone(vars));
      const callId = f.admit(vars);
      calls += 1;
      if (calls === 1) {
        f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 0 });
        return { callId, status: 'complete', text: 'I move 2 spaces.', charged: 0, settled: true, toolCall: null };
      }
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
      return { ...model(3), callId };
    };
    const game = await bootGame(def, f);
    const res = await game.turn.run([{ step: 'resolve' }]);
    assert.deepEqual(res.rows.map((r) => [r.status, r.error]), [['failed', 'tool_missing'], ['applied', undefined]]);
    assert.equal(sentVars[0].hgRepair, undefined);
    assert.match(sentVars[1].hgRepair, /\bmove\b/);
    assert.match(sentVars[1].hgRepair, /plain text/i);
    assert.equal(game.state.value, 3);
  }

  // 2) wrong_tool -> error='wrong_tool', hgRepair names both wrong tool and required tool
  {
    const f = fixture();
    const def = defWithoutFallback();
    const sentVars = [];
    let calls = 0;
    f.sdk.context.run = async (_id, vars) => {
      sentVars.push(structuredClone(vars));
      const callId = f.admit(vars);
      calls += 1;
      if (calls === 1) {
        f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
        return { callId, status: 'complete', text: '', charged: 2, settled: true, toolCall: { valid: true, name: 'wrong_fn', args: {} } };
      }
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
      return { ...model(4), callId };
    };
    const game = await bootGame(def, f);
    const res = await game.turn.run([{ step: 'resolve' }]);
    assert.deepEqual(res.rows.map((r) => [r.status, r.error]), [['failed', 'wrong_tool'], ['applied', undefined]]);
    assert.match(sentVars[1].hgRepair, /wrong_fn/);
    assert.match(sentVars[1].hgRepair, /\bmove\b/);
    assert.equal(game.state.value, 4);
  }

  // 3) invalid_tool_args -> error='invalid_tool_args', includes tool name + bounded validation detail, default repair stays 1
  {
    const f = fixture();
    const def = defWithoutFallback();
    const sentVars = [];
    const hugeDetail = 'missing required field "by": ' + 'x'.repeat(600);
    f.sdk.context.run = async (_id, vars) => {
      sentVars.push(structuredClone(vars));
      const callId = f.admit(vars);
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
      return { callId, status: 'complete', text: '', charged: 2, settled: true, toolCall: { valid: false, name: 'move', args: {}, error: hugeDetail } };
    };
    const game = await bootGame(def, f);
    const res = await game.turn.run([{ step: 'resolve' }]);
    assert.equal(sentVars.length, 2, 'default repair count stays 1 (initial + 1 repair)');
    assert.deepEqual(res.rows.map((r) => [r.status, r.error]), [['failed', 'invalid_tool_args'], ['failed', 'invalid_tool_args']]);
    assert.match(sentVars[1].hgRepair, /\bmove\b/);
    assert.match(sentVars[1].hgRepair, /missing required field "by"/);
    assert.ok(sentVars[1].hgRepair.length < 600, 'hgRepair detail must stay bounded');
    assert.equal(game.turn.retryable()?.error, 'invalid_tool_args');
  }

  // 4) ai.call also reports split error codes
  {
    const f = fixture();
    const def = defWithoutFallback();
    f.sdk.context.run = async () => ({ status: 'complete', text: 'prose only', charged: 0, settled: true, toolCall: null });
    const game = await bootGame(def, f);
    const r = await game.ai.call('resolve', null);
    assert.equal(r.status, 'failed');
    assert.equal(r.error, 'tool_missing');
  }
});

test('1.0.8 repairHint clears between multi-step turn steps so step 1 does not inherit step 0 hgRepair', async () => {
  const f = fixture();
  const def = defWithoutFallback();
  const sentVars = [];
  let calls = 0;
  f.sdk.context.run = async (_id, vars) => {
    sentVars.push(structuredClone(vars));
    const callId = f.admit(vars);
    calls += 1;
    if (calls === 1) {
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 0 });
      return { callId, status: 'complete', text: 'prose', charged: 0, settled: true, toolCall: null };
    }
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
    return { ...model(2), callId };
  };
  const game = await bootGame(def, f);
  const res = await game.turn.run([{ step: 'resolve' }, { step: 'resolve2' }]);
  assert.deepEqual(res.rows.map((r) => r.status), ['failed', 'applied', 'applied']);
  assert.equal(sentVars[0].hgRepair, undefined);
  assert.match(sentVars[1].hgRepair, /\bmove\b/);
  assert.equal(sentVars[2].hgRepair, undefined, 'step 1 must not receive stale hgRepair from step 0');
});

test('1.0.8 edge cases: unknown_tool without step.tool, whitespace tool name, UTF-8 byte-bounded hgRepair, and no repairHint persisted in hg-pending', async () => {
  // 1) Omitted step.tool + unknown_tool -> wrong_tool (never instructs calling nonexistent tool again)
  {
    const f = fixture();
    const base = defWithoutFallback();
    const def = {
      ...base,
      steps: {
        ...base.steps,
        open: { version: 1, channel: 'context', context: 'turn', purpose: 'open' },
      },
    };
    const sentVars = [];
    let calls = 0;
    f.sdk.context.run = async (_id, vars) => {
      sentVars.push(structuredClone(vars));
      const callId = f.admit(vars);
      calls += 1;
      if (calls === 1) {
        f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 0 });
        return { callId, status: 'complete', text: '', charged: 0, settled: true, toolCall: { valid: false, name: 'hallucinated_fn', args: {}, error: 'unknown_tool' } };
      }
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
      return { ...model(2), callId };
    };
    const game = await bootGame(def, f);
    const res = await game.turn.run([{ step: 'open' }]);
    assert.deepEqual(res.rows.map((r) => [r.status, r.error]), [['failed', 'wrong_tool'], ['applied', undefined]]);
    assert.match(sentVars[1].hgRepair, /not an available tool/);
    assert.doesNotMatch(sentVars[1].hgRepair, /Call hallucinated_fn/);
    assert.equal(Object.hasOwn(f.stored.get('hg-pending') ?? {}, 'repairHint'), false);
  }

  // 2) Whitespace-only toolCall.name -> tool_missing
  {
    const f = fixture();
    const def = defWithoutFallback();
    f.sdk.context.run = async () => ({ status: 'complete', text: '', charged: 0, settled: true, toolCall: { valid: false, name: '   ', args: {} } });
    const game = await bootGame(def, f);
    const r = await game.ai.call('resolve', null);
    assert.equal(r.status, 'failed');
    assert.equal(r.error, 'tool_missing');
  }

  // 3) Huge CJK tool.error and huge command validate error are UTF-8 byte-bounded (<= 400 bytes)
  {
    const f = fixture();
    const base = defWithoutFallback();
    const def = {
      ...base,
      commands: {
        ...base.commands,
        move: {
          ...base.commands.move,
          validate: (_s, { by }) => (by === 0 ? '參數錯誤：' + '長'.repeat(1000) : null),
        },
      },
    };
    const sentVars = [];
    let calls = 0;
    f.sdk.context.run = async (_id, vars) => {
      sentVars.push(structuredClone(vars));
      const callId = f.admit(vars);
      calls += 1;
      if (calls === 1) {
        f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
        return { ...model(0), callId };
      }
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
      return { ...model(3), callId };
    };
    const game = await bootGame(def, f);
    const res = await game.turn.run([{ step: 'resolve' }]);
    assert.equal(res.rows.at(-1).status, 'applied');
    const bytes = new TextEncoder().encode(sentVars[1].hgRepair).length;
    assert.ok(bytes <= 250, `expected bounded UTF-8 hgRepair, got ${bytes} bytes`);
  }
});

test('1.0.8 hg-pending persistence: no write ever stores hgRepair prose in inFlight.vars across all 3 tool error modes, and mid-repair reload reconciles accepted', async () => {
  const cases = [
    {
      name: 'tool_missing',
      badResp: { status: 'complete', text: 'plain prose', charged: 0, settled: true, toolCall: null },
      forbidden: ['hgRepair', 'No tool call was returned', 'instead of replying with plain text'],
    },
    {
      name: 'wrong_tool',
      badResp: { status: 'complete', text: '', charged: 2, settled: true, toolCall: { valid: true, name: 'other_fn', args: {} } },
      forbidden: ['hgRepair', 'instead of move', 'Call move with valid arguments'],
    },
    {
      name: 'invalid_tool_args',
      badResp: { status: 'complete', text: '', charged: 2, settled: true, toolCall: { valid: false, name: 'move', args: {}, error: 'invalid_schema' } },
      forbidden: ['hgRepair', 'Arguments for move were invalid', 'matching its schema'],
    },
  ];

  for (const c of cases) {
    const f = fixture();
    const def = defWithoutFallback();
    const pendingWrites = [];
    const origSet = f.sdk.save.set;
    f.sdk.save.set = async (k, v) => {
      if (k === 'hg-pending') pendingWrites.push(structuredClone(v));
      return origSet(k, v);
    };

    const sentVars = [];
    let attempt = 0;
    let repairCallId = null;
    let repairKey = null;
    let dropRepair = 2;
    f.sdk.context.run = async (_id, vars, opts = {}) => {
      sentVars.push(structuredClone(vars));
      attempt += 1;
      if (attempt === 1) {
        const callId = f.admit(vars);
        f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: c.badResp.charged });
        return { ...c.badResp, callId };
      }
      // Attempt 1 (repair): server admits with full materialized hgRepair, then response drops twice so manual resume after reload is exercised
      if (dropRepair > 0) {
        dropRepair -= 1;
        repairKey ??= opts.idempotencyKey;
        if (!repairCallId) {
          repairCallId = f.admit(vars);
          f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId: repairCallId, status: 'complete', settled: true, charged: 2 });
        }
        throw Object.assign(new Error('drop mid-repair'), { code: 'NETWORK' });
      }
      assert.equal(opts.idempotencyKey, repairKey, `${c.name}: resume replays exact repair idempotencyKey`);
      assert.equal(vars.hgRepair, sentVars[1].hgRepair, `${c.name}: resume reconstructs byte-identical hgRepair`);
      return { ...model(5), callId: repairCallId };
    };

    const g1 = await bootGame(def, f);
    const unk = await g1.turn.run([{ step: 'resolve' }]);
    assert.equal(unk.rows.at(-1).status, 'unknown', `${c.name}: repair drop stays unknown`);
    assert.ok(pendingWrites.length >= 1, `${c.name}: captured persisted hg-pending write`);

    for (const [idx, snapshot] of pendingWrites.entries()) {
      assert.equal(snapshot?.inFlight?.vars?.hgRepair, undefined, `${c.name} write #${idx + 1}: inFlight.vars must not contain hgRepair`);
      const serialized = JSON.stringify(snapshot);
      for (const token of c.forbidden) {
        assert.equal(serialized.includes(token), false, `${c.name} write #${idx + 1}: hg-pending must not contain "${token}"`);
      }
    }

    // Reload fresh game instance and manually resume -> contextAdmission must match 'accepted' using reconstructed hgRepair
    const g2 = createGame(def, f.sdk, { seed: 'other' });
    assert.equal(await g2.save.restore(), true);
    assert.equal(g2.turn.pending()?.state, 'in-flight');
    const resumed = await g2.turn.resume({ manual: true });
    assert.equal(resumed.rows.at(-1).status, 'applied', `${c.name}: reload manual resume recovers accepted repair`);
    assert.equal(g2.state.value, 5);
    assert.equal(g2.turn.pending(), null);
  }
});
