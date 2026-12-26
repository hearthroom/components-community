import { browser } from './support/tabs.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { createGame, hashState } from '../src/index.mjs';

import { completeMainReply, definition, fixture, model, nextGameEvent, noArgs, planSteps, quote, tool } from '../conformance/fixture.mjs';
import { registerRuntimeConformance } from '../conformance/runtime.mjs';
import { noise, read } from './stored-noise.mjs';

registerRuntimeConformance(test, { createGame, hashState });

test('commands are atomic, share schema validation, and replay the seeded RNG', async () => {
  const def = definition();
  const game = createGame(def, {}, { seed: 'custom seed' });
  assert.equal(game.dispatch('move', { by: '2' }, { source: 'model' }).ok, false);
  assert.equal(game.dispatch('broken', {}).ok, false);
  assert.equal(game.dispatch('move', { by: 2 }).ok, true);
  assert.equal(game.dispatch('roll', {}).ok, true);
  const observed = game.state;
  assert.equal(Reflect.set(observed, 'value', 999) && game.state.value === 999, false);
  assert.deepEqual(game.replay(game.log()), game.state);
  assert.equal(await hashState({ b: 2, a: 1 }), await hashState({ a: 1, b: 2 }));
  assert.deepEqual(game.log().map((row) => row.g), [1, 2]);
});

test('state changes distinguish player commands from automatic initialization', () => {
  const page = createGame(definition(), {});
  const sources = [];
  page.on('state:change', event => {
    if (event.reason === 'command') sources.push(event.source);
  });
  assert.equal(page.dispatch('move', { by: 1 }, { source: 'system' }).ok, true);
  assert.equal(page.dispatch('move', { by: 1 }).ok, true);
  assert.deepEqual(sources, ['system', 'player']);
});

test('planning charges nothing, stale confirmation cannot run, and each final quote uses the actual input', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk, { seed: 'custom' });
  const stale = await game.turn.plan(planSteps);
  assert.equal(stale.expectedCharge, 2);
  assert.equal(stale.maxCharge, 6);
  assert.equal(f.calls.some(([kind]) => kind === 'open' || kind === 'run'), false);
  game.dispatch(tool, { by: 1 });
  await assert.rejects(game.turn.run(stale, { maxCharge: 6 }), /stale/i);
  const confirmed = await game.turn.plan([...planSteps, ...planSteps]);
  assert.equal(confirmed.expectedCharge, 4);
  assert.equal(confirmed.maxCharge, 12);
  const result = await game.turn.run(confirmed, { maxCharge: 6 });
  assert.equal(result.charged, 4);
  const quotes = f.calls.filter(([kind]) => kind === 'quote');
  const runs = f.calls.filter(([kind]) => kind === 'run');
  assert.equal(quotes[1][2].before, 3);
  assert.deepEqual(quotes[1][2], runs[1][2]);
  assert.equal(runs[1][2].hg.commands[0].args.by, 2);
  assert.equal(runs[0][2].hg.execution, runs[1][2].hg.execution);
  assert.notEqual(runs[0][2].hg.operation, runs[1][2].hg.operation);
  assert.equal(game.state.value, 5);
});

test('unsettled context stops unknown, recovers with the same key, then a new route uses a new key', async () => {
  const f = fixture();
  const run = f.sdk.context.run;
  const debits = new Map();
  let canReadSettlement = false;
  f.sdk.context.run = async (...args) => {
    const result = await run(...args);
    const key = args[2].idempotencyKey;
    if (!debits.has(key)) {
      debits.set(key, result.charged);
      f.admit(args[1]);
    }
    return { ...result, settled: canReadSettlement };
  };
  const game = createGame(definition(), f.sdk, { seed: 'seed' });
  const attention = [];
  game.on('turn:needs-attention', (event) => attention.push(event));
  const result = await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
  assert.deepEqual(result.rows.map((row) => row.status), ['unknown']);
  assert.equal(game.state.value, 0);
  assert.equal(attention.length, 1);
  const keys = () => f.calls.filter(([kind]) => kind === 'run').map((call) => call[3].idempotencyKey);
  assert.equal(new Set(keys()).size, 1);
  canReadSettlement = true;
  const reopened = createGame(definition(), f.sdk, { seed: 'different' });
  const resumed = await reopened.turn.resume({ manual: true });
  assert.equal(resumed.rows.at(-1).status, 'applied');
  assert.equal(resumed.charged, 2);
  assert.equal(reopened.state.value, 2);
  assert.equal(new Set(keys()).size, 1);
  assert.deepEqual([...debits.values()], [2]);
  await reopened.save.checkpoint();
  assert.equal(await reopened.save.restore(), true);
  await reopened.turn.run(await reopened.turn.plan(planSteps), { maxCharge: 3 });
  assert.equal(new Set(keys()).size, 2);
  assert.deepEqual([...debits.values()], [2, 2]);
});

test('main chat with unknown identity never adopts another tab reply, falls back, or resends', async () => {
  const f = fixture();
  f.transcript.messages.push({ id: 'from-another-tab', role: 'user', complete: true, replyTo: null });
  const game = createGame(definition(), f.sdk, { seed: 'seed', mainReplyTimeoutMs: 15 });
  const result = await game.turn.run(await game.turn.plan([{ step: 'main' }, ...planSteps]), { maxCharge: 10 });
  assert.equal(result.rows[0].status, 'unknown');
  assert.equal(result.rows[0].charged, null);
  assert.equal(result.rows[0].error, 'confirmation_timeout');
  f.transcript.messages.push({ id: 'unrelated-answer', role: 'ai', complete: true,
    replyTo: 'from-another-tab', toolCall: model().toolCall });
  const reopened = createGame(definition(), f.sdk, { seed: 'seed' });
  await reopened.turn.resume();
  assert.equal(f.calls.filter(([kind]) => kind === 'send').length, 1);
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 0);
  assert.equal(reopened.state.value, 0);
});

test('live main chat adopts a new terminal tool reply without B2 or spending the remaining budget', async () => {
  const f = fixture();
  f.sdk.message.send = async () => {
    f.calls.push(['send']);
    completeMainReply(f, 'answer');
  };
  const game = createGame(definition(), f.sdk, { mainReplyTimeoutMs: 15 });
  const blockers = [];
  game.on('turn:needs-attention', event => blockers.push(event));
  const result = await game.turn.run(await game.turn.plan([{ step: 'main' }, ...planSteps]), { maxCharge: 10 });
  assert.deepEqual(result.rows.map(row => row.status), ['applied', 'stopped']);
  assert.equal(result.rows[0].charged, null);
  assert.equal(result.rows[1].error, 'main_charge_unknown');
  assert.equal(game.state.value, 2);
  assert.deepEqual(blockers, []);
  assert.equal(f.calls.filter(([kind]) => kind === 'send').length, 1);
  assert.equal(f.calls.some(([kind]) => kind === 'run'), false);
});

test('live main chat keeps unrelated or competing same-text replies unresolved', async () => {
  for (const scenario of ['foreign text', 'same text', 'multiple replies', 'wrong conversation']) {
    const f = fixture();
    f.sdk.message.send = async () => {
      if (scenario === 'foreign text') completeMainReply(f, 'elsewhere', model().toolCall, 'Other tab text');
      if (scenario === 'same text') { completeMainReply(f, 'elsewhere'); completeMainReply(f, 'own'); }
      if (scenario === 'multiple replies') {
        completeMainReply(f, 'own');
        f.transcript.messages.push({ id: 'another-answer', role: 'ai', complete: true, replyTo: 'user-own', toolCall: model().toolCall });
      }
      if (scenario === 'wrong conversation') { f.transcript.id = 'changed'; completeMainReply(f, 'moved'); }
    };
    const game = createGame(definition(), f.sdk, { mainReplyTimeoutMs: 12 });
    const result = await game.turn.run(await game.turn.plan([{ step: 'main' }, ...planSteps]), { maxCharge: 10 });
    assert.equal(result.rows[0].error, 'confirmation_timeout', scenario);
    assert.equal(game.state.value, 0, scenario);
    assert.equal(f.calls.some(([kind]) => kind === 'run'), false, scenario);
  }
});

test('reopening after the main result was saved restores it and never sends again', async () => {
  const f = fixture();
  const write = f.sdk.save.set;
  f.sdk.save.set = async (key, value) => {
    await write(key, value);
    if (key === 'hg-pending' && value.completed) throw new Error('Closed after persisting the result');
  };
  f.sdk.message.send = async () => {
    f.calls.push(['send']);
    completeMainReply(f, 'own');
  };
  const first = createGame(definition(), f.sdk, { mainReplyTimeoutMs: 50 });
  const prepared = await first.turn.plan([{ step: 'main' }, ...planSteps]);
  await assert.rejects(first.turn.run(prepared, { maxCharge: 10 }), /Closed after persisting the result/);
  f.sdk.save.set = write;
  const reopened = createGame(definition(), f.sdk);
  assert.equal(await reopened.save.restore(), true);
  assert.equal(reopened.state.value, 2);
  assert.equal(f.calls.filter(([kind]) => kind === 'send').length, 1);
  assert.equal(f.calls.some(([kind]) => kind === 'run'), false);
  assert.equal(await reopened.turn.resume(), null);
});

test('a late same-text conflict before the final history check stays unresolved', async () => {
  const f = fixture();
  const list = f.sdk.history.list;
  let checks = 0;
  f.sdk.history.list = async (options) => {
    if (options.content && f.transcript.messages.some(({ id }) => id === 'own') && ++checks === 2) {
      completeMainReply(f, 'other');
      f.transcript.revision = '3';
    }
    return list(options);
  };
  f.sdk.message.send = async () => completeMainReply(f, 'own');
  const game = createGame(definition(), f.sdk, { mainReplyTimeoutMs: 18 });
  const result = await game.turn.run(await game.turn.plan([{ step: 'main' }]), { maxCharge: 10 });
  assert.equal(result.rows[0].error, 'confirmation_timeout');
  assert.equal(game.state.value, 0);
  const reopened = createGame(definition(), f.sdk);
  assert.equal((await reopened.turn.resume({ manual: true })).rows[0].status, 'unknown');
  assert.equal(reopened.state.value, 0);
});

test('live main chat ignores a replay and waits through generation before using its fallback', async () => {
  const f = fixture();
  f.transcript.messages.push({ id: 'old-answer', role: 'ai', complete: true, replyTo: null, toolCall: model().toolCall });
  let phase = 'idle';
  f.sdk.generation.get = () => ({ phase });
  let sendStarted;
  const sent = new Promise(resolve => { sendStarted = resolve; });
  f.sdk.message.send = async () => {
    f.emit('message:done', { serverId: 'old-answer', role: 'ai' });
    phase = 'writing';
    f.emit('generation:phase', { phase });
    sendStarted();
  };
  const game = createGame(definition(), f.sdk, { mainReplyTimeoutMs: 10 });
  const blockers = [];
  game.on('turn:needs-attention', event => blockers.push(event));
  const running = game.turn.run(await game.turn.plan([{ step: 'main' }]), { maxCharge: 10 });
  await sent;
  await pause(30);
  assert.equal(game.state.value, 0);
  assert.deepEqual(blockers, []);
  completeMainReply(f, 'new-answer', null);
  phase = 'idle';
  f.emit('generation:phase', { phase });
  const result = await running;
  assert.equal(result.rows[0].status, 'fallback');
  assert.equal(game.state.value, 100);
  assert.deepEqual(blockers, []);
});

test('fork recovery uses the custom initial seed and fails closed on a gap or missing baseline', async () => {
  const f = fixture();
  const first = createGame(definition(), f.sdk, { seed: 'author-selected seed' });
  const run = f.sdk.context.run;
  first.dispatch('roll', {});
  f.sdk.context.run = async (...args) => {
    f.transcript.contexts.push({ seq: 1, vars: structuredClone(args[1]) });
    await run(...args);
    return { ...model(), toolCall: null, status: 'failed' };
  };
  const def = definition();
  def.steps.resolve.fallback = () => null;
  await createGame(def, f.sdk).save.restore();
  const expected = first.state;
  await first.turn.run(await first.turn.plan(planSteps), { maxCharge: 3 });
  f.transcript.id = 'fork';
  f.stored.clear();
  const fork = createGame(def, f.sdk, { seed: 'irrelevant' });
  assert.equal(await fork.save.restore(undefined, { manual: true }), true);
  assert.deepEqual(fork.state, expected);
  const hg = f.transcript.contexts[0].vars.hg;
  hg.commands[0].g = 2;
  const missing = [];
  fork.on('save:missing', (event) => missing.push(event));
  assert.equal(await fork.save.restore(undefined, { manual: true }), false);
  assert.equal(missing.length, 1);
  hg.commands[0].g = 1;
  hg.base = { kind: 'snapshot', g: 0, hash: 'a'.repeat(64) };
  assert.equal(await fork.save.restore(undefined, { manual: true }), false);
  assert.equal(missing.length, 2);
});

test('snapshot index is written last, rejects oversized saves and checks rollback positions', async () => {
  const f = fixture();
  const def = definition();
  def.commands.fill = { description: 'Synthetic snapshot payload', schema: noArgs,
    apply(state) { state.large = '港'.repeat(70000); return []; } };
  f.transcript.messages = [{ id: 'before', role: 'user', complete: true, replyTo: null }];
  const game = createGame(def, f.sdk, { seed: 'seed' });
  await game.save.checkpoint('before');
  assert.deepEqual(f.writes, ['hg-0', 'hg-meta']);
  const previous = structuredClone(f.stored.get('hg-meta'));
  f.transcript.messages.push({ id: 'after', role: 'ai', complete: true, replyTo: 'before' });
  game.dispatch(tool, { by: 2 });
  const set = f.sdk.save.set;
  f.sdk.save.set = async (key, value) => {
    if (key === 'hg-1') throw new Error('host refused write');
    return set(key, value);
  };
  assert.deepEqual(await game.save.checkpoint('partial'), { ok: false, reason: 'denied' });
  assert.deepEqual(f.stored.get('hg-meta'), previous);
  f.sdk.save.set = set;
  await game.save.checkpoint('after');
  const after = game.save.slots().find((slot) => slot.label === 'after').slot;
  game.dispatch('fill', {});
  assert.deepEqual(await game.save.checkpoint('huge'), { ok: false, reason: 'over-budget' });
  f.transcript.messages.pop();
  assert.equal(await game.save.restore(after, { manual: true }), false);
  assert.equal(await game.save.restore(), true);
  assert.equal(game.state.value, 0);
});

test('version migration is explicit and unavailable negotiated capabilities prevent paid work', async () => {
  const f = fixture();
  const v1 = createGame(definition(), f.sdk, { seed: 'v1' });
  v1.dispatch(tool, { by: 42 });
  await v1.save.checkpoint();
  const v2 = createGame(definition({ saveVersion: 2, migrate: (from, state) => ({ ...state, migrated: from }) }), f.sdk);
  assert.equal(await v2.save.restore(), true);
  assert.deepEqual(v2.state, { seed: 'v1', value: 42, migrated: 1 });
  f.sdk.capabilities = () => ({ contexts: false });
  const missing = [];
  const unsupported = createGame(definition({ requires: ['contexts'] }), f.sdk);
  unsupported.on('capability:missing', (event) => missing.push(event));
  const planned = await unsupported.turn.plan(planSteps);
  assert.equal(planned.steps[0].ok, false);
  assert.equal(f.calls.some(([kind]) => kind === 'run' || kind === 'open'), false);
  assert.ok(missing.some((event) => event.capability === 'contexts'));
});

test('confirmed pre-send denial is zero charge, while an ambiguous transport never says free', async () => {
  for (const [error, expectedStatus, expectedCharge] of [['UNAUTHORIZED', 'failed', 0], ['NETWORK', 'unknown', null]]) {
    const f = fixture();
    f.sdk.message.send = async () => { throw Object.assign(new Error('Denied'), { code: error }); };
    const game = createGame(definition(), f.sdk);
    const result = await game.turn.run(await game.turn.plan([{ step: 'main' }]), { maxCharge: 10 });
    assert.equal(result.rows[0].status, expectedStatus);
    assert.equal(result.rows[0].charged, expectedCharge);
    assert.equal(result.rows[0].channel, 'main');
    assert.equal(result.rows[0].delivery, expectedCharge === 0 ? 'not_sent' : 'unknown');
    assert.equal(result.rows[0].error, expectedCharge === 0 ? 'main_not_sent' : 'send_failed');
  }
});

test('explicit cancellation retires an unknown main operation without a second send', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk, { mainReplyTimeoutMs: 15 });
  const result = await game.turn.run(await game.turn.plan([{ step: 'main' }]), { maxCharge: 10 });
  assert.equal(result.rows[0].status, 'unknown');
  await game.turn.cancel();
  assert.equal(game.turn.pending(), null);
  assert.equal(await game.turn.resume(), null);
  assert.equal(f.calls.filter(([kind]) => kind === 'send').length, 1);
});

test('repair and late denial use the confirmed budget and keep adopted game history', async () => {
  const f = fixture();
  const run = f.sdk.context.run;
  f.sdk.context.run = async (...args) => { await run(...args); return model(0); };
  const game = createGame(definition(), f.sdk);
  const result = await game.turn.run(await game.turn.plan([...planSteps, ...planSteps]), { maxCharge: 5 });
  assert.deepEqual(result.rows.map((row) => row.status), ['failed', 'fallback', 'stopped']);
  assert.equal(result.charged, 4);
  const runs = f.calls.filter(([kind]) => kind === 'run');
  assert.equal(runs.length, 2);
  assert.notEqual(runs[0][3].idempotencyKey, runs[1][3].idempotencyKey);
  assert.deepEqual(runs[1][2], f.calls.filter(([kind]) => kind === 'quote')[1][2]);
  assert.equal(game.state.value, 1);
});

test('portable browser bundle exposes the same deterministic API and does not need runtime imports', async () => {
  const built = await import('../dist/index.mjs');
  const def = definition();
  const game = built.createGame(def, {}, { seed: 'bundle-match' });
  game.dispatch('roll', {});
  const source = createGame(def, {}, { seed: 'bundle-match' });
  source.dispatch('roll', {});
  assert.equal(await built.hashState(game.state), await hashState(source.state));
});

test('cancelling after journaling and before SDK start cannot begin a paid context', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk);
  const set = f.sdk.save.set;
  f.sdk.save.set = async (key, value) => {
    await set(key, value);
    if (key === 'hg-pending' && value.inFlight?.channel === 'context' && f.calls.every(([kind]) => kind !== 'run')) {
      await game.turn.cancel();
    }
  };
  const result = await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 0);
  assert.equal(result.charged, 0);
  assert.equal(game.state.value, 0);
});

test('failed replacement never invalidates a snapshot still referenced by hg-meta', async () => {
  const f = fixture();
  const def = definition({ initial: (seed) => ({ seed, value: 0, pad: 'x'.repeat(145000) }) });
  const game = createGame(def, f.sdk, { seed: 'large' });
  assert.equal((await game.save.checkpoint('first')).ok, true);
  game.dispatch(tool, { by: 1 });
  assert.equal((await game.save.checkpoint('second')).ok, true);
  const indexed = game.save.slots();
  const set = f.sdk.save.set;
  f.sdk.save.set = async (key, value) => {
    if (key === 'hg-meta') throw new Error('metadata unavailable');
    await set(key, value);
  };
  game.dispatch(tool, { by: 2 });
  assert.equal((await game.save.checkpoint('third')).ok, false);
  assert.deepEqual(game.save.slots(), indexed);
  for (const row of indexed) assert.equal(await game.save.restore(row.slot), true);
});

test('switching to an empty conversation prevents the previous route from being saved or played', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk, { seed: 'route-a' });
  game.dispatch(tool, { by: 7 });
  await game.save.checkpoint();
  const missing = new Promise((resolve) => game.on('save:missing', resolve));
  f.transcript.id = 'empty';
  f.emit('conversation:switch', {});
  assert.equal(game.dispatch(tool, { by: 3 }).ok, false);
  await missing;
  assert.equal(game.dispatch(tool, { by: 3 }).ok, false);
  assert.deepEqual(await game.save.checkpoint(), { ok: false, reason: 'denied' });
  await assert.rejects(game.turn.plan(planSteps), /restore|new game/i);
  assert.equal(game.save.startNew('route-b'), true);
  assert.deepEqual(game.state, { seed: 'route-b', value: 0 });
  assert.equal((await game.save.checkpoint()).ok, true);
});

test('relay media retries once and exposes a deterministic relay error when it remains missing', async () => {
  const original = { Image: globalThis.Image, location: globalThis.location, fetch: globalThis.fetch };
  const addresses = [];
  class SyntheticImage extends EventTarget {
    set src(address) {
      addresses.push(address);
      queueMicrotask(() => this.dispatchEvent(new Event('error')));
    }
    removeAttribute() {}
  }
  globalThis.Image = SyntheticImage;
  globalThis.location = { origin: 'https://c123.example.test' };
  globalThis.fetch = async (address) => {
    addresses.push(address);
    return new Response('{"error":{"code":"source_missing"}}', {
      status: 404, headers: { 'X-HR-Relay-Error': 'source_missing' },
    });
  };
  try {
    const hash = 'b'.repeat(64);
    const base = '/gh/fixture/assets/' + 'a'.repeat(40);
    const path = base + '/map.webp?h=' + hash + '&n=42&s=' + 'a'.repeat(43);
    const game = createGame(definition(), {}, {
      assetManifest: { version: 1, assets: { map: { path: 'map.webp', group: 'start', kind: 'image', url: path,
        bytes: 42, sha256: hash, aiGenerated: false } } },
    });
    const events = [];
    game.on('asset:fallback', (event) => events.push(event.type));
    game.on('asset:missing', (event) => events.push(event.code));
    await assert.rejects(game.assets.preload('start'), /source_missing/);
    assert.equal(addresses.length, 3);
    assert.equal(new URL(addresses[0]).searchParams.has('relay'), false);
    assert.equal(new URL(addresses[1]).searchParams.get('relay'), '1');
    assert.equal(addresses[2], addresses[1]);
    assert.equal(game.assets.url('map'), addresses[1]);
    assert.deepEqual(events, ['asset:fallback', 'source_missing']);
  } finally {
    for (const [key, prior] of Object.entries(original)) {
      if (prior === undefined) delete globalThis[key];
      else globalThis[key] = prior;
    }
  }
});

test('cancelling a submitted unsettled call prevents in-page reconciliation', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk);
  const run = f.sdk.context.run;
  f.sdk.context.run = async (...args) => {
    await run(...args);
    if (f.calls.filter(([kind]) => kind === 'run').length === 1) await game.turn.cancel();
    return { ...model(), settled: false };
  };
  const result = await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
  assert.equal(result.rows[0].status, 'unknown');
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 1);
  assert.equal(game.state.value, 0);
});

test('a crash after persisting a budget stop cannot send the next step on resume', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk);
  const goodQuote = f.sdk.context.quote;
  f.sdk.context.quote = async () => ({ ...quote, maxCharge: 6 });
  const set = f.sdk.save.set;
  f.sdk.save.set = async (key, value) => {
    await set(key, value);
    if (key === 'hg-pending' && value.completed && value.rows[0]?.error === 'budget_exceeded') {
      throw new Error('simulated browser loss');
    }
  };
  await assert.rejects(game.turn.run(await game.turn.plan([...planSteps, ...planSteps]), { maxCharge: 3 }), /browser loss/);
  f.sdk.save.set = set;
  f.sdk.context.quote = goodQuote;
  const reopened = createGame(definition(), f.sdk);
  assert.equal(await reopened.turn.resume(), null);
  assert.equal(f.calls.some(([kind]) => kind === 'run'), false);
});

test('an ambiguous batch open cannot start a model call after reopen', async () => {
  const f = fixture();
  const open = f.sdk.batch.open;
  let key;
  f.sdk.batch.open = async (options) => {
    key = options.idempotencyKey;
    throw Object.assign(new Error('Connection lost after opening'), { code: 'NETWORK' });
  };
  const game = createGame(definition(), f.sdk);
  await assert.rejects(game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 }), { code: 'NETWORK' });
  f.sdk.batch.open = open;
  const reopened = createGame(definition(), f.sdk);
  assert.equal(await reopened.turn.resume(), null);
  assert.equal(f.calls.some(([kind]) => kind === 'open' || kind === 'run'), false);
  await reopened.turn.run(await reopened.turn.plan(planSteps), { maxCharge: 3 });
  assert.notEqual(f.calls.find(([kind]) => kind === 'open')[1].idempotencyKey, key);
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 1);
});

test('a context denial whose receipt cannot be saved closes the batch and retires the old intent', async () => {
  const f = fixture();
  const write = f.sdk.save.set;
  const run = f.sdk.context.run;
  f.sdk.save.set = async (key, value) => {
    if (key === 'hg-pending' && value.completed && value.contextAdmissionError) throw new Error('Receipt could not be saved');
    await write(key, value);
  };
  let deniedCalls = 0;
  f.sdk.context.run = async () => {
    deniedCalls++;
    throw Object.assign(new Error('Insufficient credits'), { code: 'INSUFFICIENT' });
  };
  const first = createGame(definition(), f.sdk);
  await assert.rejects(first.turn.run(await first.turn.plan(planSteps), { maxCharge: 3 }), /Receipt could not be saved/);
  assert.equal(deniedCalls, 1);
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'close'), [['close', 'batch']]);
  assert.equal(f.stored.has('hg-pending'), false);
  f.sdk.save.set = write;
  f.sdk.context.run = run;
  const reopened = createGame(definition(), f.sdk);
  assert.equal(await reopened.turn.resume(), null);
  assert.equal(f.calls.some(([kind]) => kind === 'run'), false);
  await reopened.turn.run(await reopened.turn.plan(planSteps), { maxCharge: 3 });
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 1);
});

test('pending exposes all three journal states without writing, quoting or sending', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk);
  const states = [];
  const check = () => {
    const count = f.calls.length + f.writes.length;
    states.push(game.turn.pending());
    assert.equal(f.calls.length + f.writes.length, count);
  };
  const open = f.sdk.batch.open;
  const run = f.sdk.context.run;
  const close = f.sdk.batch.close;
  f.sdk.batch.open = async (...args) => { check(); return open(...args); };
  f.sdk.context.run = async (...args) => { check(); return run(...args); };
  f.sdk.batch.close = async (...args) => { check(); return close(...args); };
  check();
  await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
  check();
  assert.deepEqual(states, [null, ...['not-sent', 'in-flight', 'finished'].map(state => ({ step: 'resolve', channel: 'context', state })), null]);
});

test('three paid steps use two actual saves per step and restore the last committed state', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk);
  for (let step = 0; step < 3; step++) {
    const before = f.writes.length;
    const result = await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
    assert.equal(result.charged, 2);
    assert.deepEqual(f.writes.slice(before), ['hg-pending', 'hg-pending']);
  }
  const reopened = createGame(definition(), f.sdk);
  assert.equal(await reopened.save.restore(), true);
  assert.equal(reopened.state.value, 6);
  assert.equal(reopened.turn.pending(), null);
});

test('a cold fork with indistinguishable paid history cannot adopt an older replay baseline', async () => {
  const f = fixture();
  const def = definition();
  const run = f.sdk.context.run;
  f.sdk.context.run = async (...args) => { f.admit(args[1]); return run(...args); };
  const play = async game => game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
  const game = createGame(def, f.sdk, { seed: 'chosen-seed' });
  await play(game);
  const reopened = createGame(def, f.sdk);
  assert.equal(await reopened.save.restore(), true);
  await play(reopened);
  const forkSdk = fixture({ transcript: { ...f.transcript, id: 'fork' } }).sdk;
  const fork = createGame(def, forkSdk);
  const previous = fork.state;
  // Refused, and since 1.9.12 nothing locks: a new game can be started.
  assert.equal(await fork.save.restore(undefined, { manual: true }), false);
  assert.equal(fork.locked, null);
  assert.deepEqual(fork.state, previous);
  assert.equal(fork.save.startNew(), true);
});

test('a fork without the required paid checkpoint locks without adopting incomplete progress', async () => {
  const def = definition();
  const f = fixture();
  f.sdk.context.run = async (_, vars) => {
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.at(-1).seq + 1, callId, ...model() });
    return { ...model(), callId };
  };
  const play = async page => page.turn.run(await page.turn.plan(planSteps), { maxCharge: 6 });
  const parent = createGame(def, f.sdk, { seed: 'parent' });
  assert.equal((await play(parent)).rows.at(-1).status, 'applied');
  assert.equal(parent.dispatch(tool, { by: 3 }).ok, true);
  assert.equal((await parent.save.checkpoint()).ok, true);
  const continued = createGame(def, f.sdk);
  assert.equal(await continued.save.restore(), true);
  assert.equal((await play(continued)).rows.at(-1).status, 'applied');
  assert.deepEqual(f.transcript.contexts.filter(entry => entry.vars).map(entry => entry.vars.hg.base.kind), ['initial', 'snapshot']);

  const child = fixture({ transcript: { ...f.transcript, id: 'fork' } });
  const fork = createGame(def, child.sdk, { seed: 'fork' });
  assert.equal(await fork.save.restore(), false);
  // The parent's own move after its first call is only in the parent's save: since 1.9.12 a restore that
  // could not keep its word is not offered, and one asked for all the same locks nothing.
  assert.equal(await fork.save.historyAvailable(), false);
  const notice = [];
  fork.on('turn:needs-attention', row => notice.push(row.error));
  assert.equal(await fork.save.restore(undefined, { manual: true }), false);
  assert.equal(fork.locked, null);
  assert.deepEqual(notice, []);
  assert.equal(fork.state.value, 0);
  assert.equal(fork.turn.pending(), null);
  assert.equal(fork.save.startNew(), true);
  assert.deepEqual(child.writes, []);
  assert.equal(child.calls.some(([kind]) => kind === 'open' || kind === 'run'), false);
});

test('a private replay step saves its anchor with the submitted key and sends no private command parameters', async () => {
  const f = fixture();
  const def = definition();
  def.steps.hidden = { ...def.steps.resolve, replay: 'none', vars: () => ({ knows: 'public' }) };
  def.commands.secret = {
    schema: { type: 'object', required: ['role'], properties: { role: { type: 'string' } } },
    apply(state, { role }) { state.secret = role; return []; },
  };
  const game = createGame(def, f.sdk);
  assert.equal(game.dispatch('secret', { role: 'hidden-player-role' }).ok, true);
  const quoted = await game.turn.plan([{ step: 'hidden' }]);
  assert.equal(f.writes.length, 0);
  const run = f.sdk.context.run;
  f.sdk.context.run = async (context, variables, options) => {
    const journal = f.stored.get('hg-pending');
    assert.equal(journal.inFlight.key, options.idempotencyKey);
    assert.equal(journal.frame.machine.state.secret, 'hidden-player-role');
    assert.deepEqual(Object.keys(variables.hg).sort(), ['base', 'execution', 'operation']);
    assert.equal(variables.hg.operation, options.idempotencyKey);
    assert.equal(variables.knows, 'public');
    assert.doesNotMatch(JSON.stringify(variables), /hidden-player-role|commands/);
    return run(context, variables, options);
  };
  await game.turn.run(quoted, { maxCharge: 3 });
  assert.deepEqual(f.writes, ['hg-pending', 'hg-pending']);
  const reopened = createGame(def, f.sdk);
  assert.equal(await reopened.save.restore(), true);
  assert.equal(reopened.state.secret, 'hidden-player-role');
  await reopened.turn.plan(planSteps);
  assert.doesNotMatch(JSON.stringify(f.calls.at(-1)), /hidden-player-role/);
});

test('a direct private step cannot send on the new route after its projection switches conversations', async () => {
  const f = fixture();
  const def = definition();
  def.steps.hidden = { ...def.steps.resolve, replay: 'none', vars: () => {
    f.transcript.id = 'new-route';
    f.emit('conversation:switch', { conversationId: 'new-route' });
    return {};
  } };
  const game = createGame(def, f.sdk);
  assert.equal((await game.ai.call('hidden', null, { batch: 'original-batch' })).status, 'unknown');
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 0);
});

test('a turn in another conversation preserves the original submitted key for recovery', { timeout: 5000 }, async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk);
  const run = f.sdk.context.run;
  const debits = new Set();
  const conversations = new Map([['opaque', f.transcript.contexts], ['other', []]]);
  let originalReady = false;
  f.sdk.context.run = async (...args) => {
    const key = args[2].idempotencyKey;
    if (!debits.has(key)) {
      debits.add(key);
      f.admit(args[1]);
    }
    const result = await run(...args);
    return { ...result, settled: f.transcript.id !== 'opaque' || originalReady };
  };
  const switchTo = (conversationId, event) => {
    const restored = nextGameEvent(game, event);
    f.transcript.id = conversationId;
    f.transcript.contexts = conversations.get(conversationId);
    f.emit('conversation:switch', { conversationId });
    return restored;
  };
  const runNew = async () => game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
  assert.equal((await runNew()).rows[0].status, 'unknown');
  const originalKey = f.stored.get('hg-pending').inFlight.key;
  await switchTo('other', 'save:missing');
  assert.equal(game.turn.pending(), null);
  assert.equal(game.save.startNew('other-seed'), true);
  assert.equal((await runNew()).rows[0].status, 'applied');
  assert.equal(f.stored.get('hg-pending').journals.length, 2);
  assert.equal(debits.size, 2);
  const history = f.sdk.history.list;
  let releaseHistory;
  const waitingForHistory = new Promise(resolve => { releaseHistory = resolve; });
  f.sdk.history.list = async (...args) => { await waitingForHistory; return history(...args); };
  const restored = switchTo('opaque', 'state:change');
  assert.equal(game.turn.pending(), null);
  releaseHistory();
  assert.equal((await restored).reason, 'restore');
  assert.deepEqual(game.turn.pending(), { step: 'resolve', channel: 'context', state: 'in-flight' });
  originalReady = true;
  assert.equal((await game.turn.resume({ manual: true })).rows[0].status, 'applied');
  assert.equal(f.calls.filter(([kind]) => kind === 'run').at(-1)[3].idempotencyKey, originalKey);
  assert.equal(game.state.value, 2);
  assert.equal(debits.size, 2);
});

test('unresolved journals from other conversations give way when the current turn needs the room', { timeout: 5000 }, async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk);
  const run = f.sdk.context.run;
  // Every conversation but the last leaves its turn unresolved, as a model that never called its tool does.
  f.sdk.context.run = async (...args) => {
    const result = await run(...args);
    return /^(opaque$|old-)/.test(f.transcript.id) ? { ...result, settled: false } : result;
  };
  const switchTo = async (conversationId) => {
    const missing = nextGameEvent(game, 'save:missing');
    f.transcript.id = conversationId;
    f.transcript.contexts = [];
    f.emit('conversation:switch', { conversationId });
    await missing;
    assert.equal(game.save.startNew(`${conversationId}-seed`), true);
  };
  let seed = 10;
  // Each journal carries different text, as different games would.
  const big = () => [{ step: 'resolve', input: { extra: noise(13500, seed++) } }];
  assert.equal((await game.turn.run(big())).rows[0].status, 'unknown');
  for (const id of ['old-1', 'old-2', 'old-3']) {
    await switchTo(id);
    assert.equal((await game.turn.run(big())).rows[0].status, 'unknown');
  }
  assert.equal(read(f.stored.get('hg-pending')).journals.length, 4);
  await switchTo('now');
  assert.equal((await game.turn.run(big())).rows[0].status, 'applied');
  // A paid plan writes its journal before sending: the oldest unresolved journal makes room.
  await switchTo('plan');
  const planned = await game.turn.run([...big(), ...big()].map((step) => ({ ...step, input: { extra: noise(9000, seed++) } })), { maxCharge: 9 });
  assert.equal(planned.rows.every((row) => row.status === 'applied'), true);
  const stored = f.stored.get('hg-pending');
  const saved = read(stored);
  const kept = (saved?.journals ?? (saved ? [saved] : [])).map((task) => task.position.conversation);
  assert.ok(new TextEncoder().encode(JSON.stringify(stored ?? null)).length <= 65536);
  assert.equal(kept.includes('opaque'), false, 'the oldest unresolved journal gave way');
  assert.equal(kept.includes('old-3'), true, 'newer unresolved journals stay while they fit');
});

test('a second step budget refusal stays stopped when the page closes before the batch close returns', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk);
  const quoteStep = f.sdk.context.quote;
  let quotes = 0;
  f.sdk.context.quote = async (...args) => ++quotes === 2 ? { ...quote, maxCharge: 8 } : quoteStep(...args);
  let confirmClose;
  let releaseClose;
  const closing = new Promise(resolve => { confirmClose = resolve; });
  const closed = new Promise(resolve => { releaseClose = resolve; });
  f.sdk.batch.close = async () => { confirmClose(); await closed; };
  const running = game.turn.run(await game.turn.plan([...planSteps, ...planSteps]), { maxCharge: 6 });
  await closing;
  const next = fixture({ stored: structuredClone(f.stored), transcript: f.transcript });
  try {
    const reopened = createGame(definition(), next.sdk);
    assert.equal(await reopened.save.restore(), true);
    await reopened.turn.resume();
    assert.equal(reopened.state.value, 2);
    assert.equal(next.calls.some(([kind]) => ['open', 'quote', 'run'].includes(kind)), false);
    assert.equal(reopened.turn.pending(), null);
    const confirmed = await reopened.turn.plan(planSteps);
    await reopened.turn.run(confirmed, { maxCharge: confirmed.maxCharge });
    assert.equal(next.calls.filter(([kind]) => kind === 'run').length, 1);
  } finally {
    releaseClose();
    await running;
  }
});

test('a stale not-sent journal cannot start the next step after refusal persistence and batch close fail', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk);
  const quoteStep = f.sdk.context.quote;
  const write = f.sdk.save.set;
  let quotes = 0;
  f.sdk.context.quote = async (...args) => {
    if (++quotes === 2) throw Object.assign(new Error('Insufficient funds'), { code: 'INSUFFICIENT' });
    return quoteStep(...args);
  };
  f.sdk.save.set = async (key, value) => {
    if (value.completed) throw new Error('Terminal save failed');
    await write(key, value);
  };
  f.sdk.batch.close = async () => { throw Error('Close interrupted'); };
  const priced = await game.turn.plan([...planSteps, ...planSteps]);
  await assert.rejects(game.turn.run(priced, { maxCharge: 6 }), /Terminal save failed/);
  const next = fixture({ stored: structuredClone(f.stored), transcript: f.transcript });
  const reopened = createGame(definition(), next.sdk);
  const result = await reopened.turn.resume({ manual: true });
  assert.deepEqual(result.rows.map(row => row.status), ['applied', 'stopped']);
  assert.equal(result.rows[1].error, 'confirmation_required');
  assert.equal(reopened.state.value, 2);
  assert.equal(next.calls.some(([kind]) => ['open', 'quote', 'run'].includes(kind)), false);
  assert.equal(reopened.turn.pending(), null);
});

test('a recovered invalid reply uses the free fallback without sending a paid repair', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk);
  let callId;
  f.sdk.context.run = async (_, vars) => {
    callId ??= f.admit(vars);
    return { ...model(), callId, settled: false };
  };
  assert.equal((await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 6 })).rows[0].status, 'unknown');
  const key = f.stored.get('hg-pending').inFlight.key;
  const replays = [];
  f.sdk.context.run = async (_, __, options) => { replays.push(options.idempotencyKey); return { ...model(0), callId }; };
  const reopened = createGame(definition(), f.sdk);
  assert.equal((await reopened.turn.resume({ manual: true })).rows.at(-1).status, 'fallback');
  assert.equal(reopened.state.value, 1);
  assert.deepEqual(replays, [key]);
});

test('cancel closes and rechecks an old batch before a terminal write can replace a later paid result', async () => {
  const live = fixture();
  const def = definition();
  const original = createGame(def, live.sdk);
  let announceFirst;
  let releaseFirst;
  const started = new Promise(resolve => { announceFirst = resolve; });
  const firstReady = new Promise(resolve => { releaseFirst = resolve; });
  let firstCall;
  live.sdk.context.run = async (_, vars) => {
    const callId = live.admit(vars);
    if (!firstCall) {
      firstCall = callId;
      announceFirst();
      await firstReady;
    }
    return { ...model(), callId };
  };
  const running = original.turn.run(await original.turn.plan([...planSteps, ...planSteps]), { maxCharge: 6 });
  await started;
  const stale = fixture({ stored: structuredClone(live.stored), transcript: live.transcript });
  const letOriginalFinish = async () => { releaseFirst(); await running; };
  stale.sdk.batch.close = letOriginalFinish;
  const write = stale.sdk.save.set;
  stale.sdk.save.set = async (key, value) => {
    await letOriginalFinish();
    await write(key, value);
    live.stored.set(key, structuredClone(value));
  };
  const recovering = createGame(def, stale.sdk);
  const attention = nextGameEvent(recovering, 'turn:needs-attention');
  try {
    await recovering.turn.cancel();
    const reopened = createGame(def, live.sdk);
    assert.equal(await reopened.save.restore(), true);
    assert.equal(reopened.state.value, 4);
    assert.equal((await attention).error, 'newer_progress');
    assert.deepEqual(stale.writes, []);
  } finally {
    await letOriginalFinish();
  }
});

test('a disconnected cancel exposes the pending turn until its newer progress can be verified', async () => {
  const f = fixture();
  const def = definition();
  const original = createGame(def, f.sdk);
  let originalCall;
  f.sdk.context.run = async (_, vars) => {
    originalCall ??= f.admit(vars);
    return { ...model(), callId: originalCall, settled: false };
  };
  await original.turn.run(await original.turn.plan(planSteps), { maxCharge: 6 });
  const next = fixture();
  const other = createGame(def, next.sdk);
  next.sdk.context.run = async (_, vars) => ({ ...model(), callId: next.admit(vars) });
  await other.turn.run(await other.turn.plan(planSteps), { maxCharge: 6 });
  const reopened = createGame(def, f.sdk);
  const before = f.writes.length;
  f.sdk.batch.close = async () => { throw Error('Disconnected'); };
  const uncertain = nextGameEvent(reopened, 'turn:needs-attention');
  await reopened.turn.cancel();
  assert.equal((await uncertain).status, 'unknown');
  assert.equal(reopened.turn.pending()?.state, 'in-flight');
  assert.equal(reopened.locked, null);
  assert.equal(f.writes.length, before);
  f.sdk.batch.close = async () => {
    f.admit(next.transcript.contexts[0].vars);
    throw Error('Disconnected');
  };
  await reopened.turn.cancel();
  assert.equal(reopened.locked, 'newer_progress');
  assert.equal(f.writes.length, before);
});

test('main recovery recognizes its recorded player message and its one reply as its own activity', async () => {
  const f = fixture();
  const def = definition();
  const live = createGame(def, f.sdk);
  f.sdk.message.send = async text => completeMainReply(f, 'recorded-main', model().toolCall, text);
  const originalWrite = f.sdk.save.set;
  f.sdk.save.set = async (key, value) => {
    if (value.completed) throw Error('Final write interrupted');
    await originalWrite(key, value);
  };
  await assert.rejects(live.turn.run(await live.turn.plan([{ step: 'main' }]), { maxCharge: 3 }), /Final write interrupted/);
  const journal = f.stored.get('hg-pending');
  journal.inFlight.userId = 'user-recorded-main';
  f.stored.set('hg-pending', journal);
  f.sdk.save.set = originalWrite;
  f.sdk.message.send = async () => assert.fail('A recovery must not send a main message');
  const reopened = createGame(def, f.sdk);
  const result = await reopened.turn.resume({ manual: true });
  assert.equal(result.rows.at(-1).status, 'applied');
  assert.equal(reopened.state.value, 2);
});

test('cancelling a pending accepted context preserves its original key without interpreting projection history', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk);
  let callId;
  f.sdk.context.run = async (_, vars) => {
    callId ??= f.admit(vars);
    return { ...model(), callId, settled: false };
  };
  await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 6 });
  // A direct narration does not generate an operation marker or change the game state.
  f.admit({ hg: { execution: 'direct-narration' } });
  const reopened = createGame(definition(), f.sdk);
  await reopened.turn.cancel();
  assert.equal(await reopened.save.restore(), true);
  assert.equal((await reopened.turn.resume()).rows.at(-1).status, 'unknown');
  assert.equal(f.stored.get('hg-pending').cancelledPending, true);
  assert.equal(reopened.turn.pending()?.state, 'in-flight');
});

test('quote and batch refusals expose the platform delay without scheduling a later send', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk);
  const batchQuote = f.sdk.context.quoteMany;
  const quoteStep = f.sdk.context.quote;
  const batchOpen = f.sdk.batch.open;
  const paused = Object.assign(new Error('Paused'), { code: 'PAUSED', data: { retryAfter: 17 } });
  f.sdk.context.quoteMany = async () => { throw paused; };
  const unavailable = await game.turn.plan(planSteps);
  assert.deepEqual(unavailable.steps[0], { step: 'resolve', channel: 'context', ok: false,
    code: 'PAUSED', retryAfter: 17, expectedCharge: null });
  f.sdk.context.quoteMany = batchQuote;
  f.sdk.batch.open = async () => { throw paused; };
  const stopped = nextGameEvent(game, 'turn:step');
  await assert.rejects(game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 }), { code: 'PAUSED' });
  assert.equal((await stopped).retryAfter, 17);
  assert.deepEqual(f.writes, []);
  f.sdk.batch.open = batchOpen;
  f.sdk.context.quote = async () => { throw paused; };
  const result = await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
  assert.equal(result.rows[0].status, 'stopped');
  assert.equal(result.rows[0].retryAfter, 17);
  assert.equal(f.calls.some(([kind]) => kind === 'run'), false);
  assert.equal(await game.turn.resume(), null);
  f.sdk.context.quote = quoteStep;
  await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 1);
});

test('direct narration surfaces a rate limit after one call even when a delay is available', async () => {
  const f = fixture();
  const limited = Object.assign(new Error('Rate limited'), { code: 'RATE_LIMITED', data: { retryAfter: 0.001 } });
  let attempts = 0;
  f.sdk.context.run = async () => { attempts++; throw limited; };
  const game = createGame(definition(), f.sdk);
  await assert.rejects(game.ai.narrate('turn', {}), limited);
  assert.equal(attempts, 1);
});

test('a failed denial receipt and failed batch close leave earlier paid state without a new debit', async () => {
  const f = fixture();
  const write = f.sdk.save.set;
  const debits = new Set();
  let hasFunds = false;
  f.sdk.batch.close = async () => { throw Object.assign(new Error('Batch close lost'), { code: 'NETWORK' }); };
  f.sdk.save.set = async (key, value) => {
    if (value.completed && value.contextAdmissionError) throw new Error('Denial receipt failed');
    await write(key, value);
  };
  let attempts = 0;
  f.sdk.context.run = async (_, vars, options) => {
    attempts++;
    if (debits.has(options.idempotencyKey)) return model();
    if (debits.size && !hasFunds) throw Object.assign(new Error('Insufficient funds'), { code: 'INSUFFICIENT' });
    debits.add(options.idempotencyKey);
    f.admit(vars);
    return model();
  };
  const game = createGame(definition(), f.sdk);
  const quoted = await game.turn.plan([...planSteps, ...planSteps]);
  await assert.rejects(game.turn.run(quoted, { maxCharge: 6 }), /Denial receipt failed/);
  assert.equal(game.state.value, 2);
  assert.equal(debits.size, 1);
  hasFunds = true;
  const refused = f.stored.get('hg-pending').inFlight;
  // A direct author call with the same game facts must not be mistaken for admission of the refused step.
  const { hg, ...facts } = refused.vars;
  await game.ai.narrate(refused.context, facts);
  const otherEntry = f.transcript.contexts.at(-1);
  assert.equal(otherEntry.vars.hg.operation, undefined);
  const { answer, direct, ...sent } = otherEntry.vars.hg;
  assert.ok(direct && direct !== hg.operation);
  assert.equal(answer, 'text');
  assert.deepEqual({ ...otherEntry.vars, hg: { ...sent, operation: hg.operation } }, refused.vars);
  const reopened = createGame(definition(), f.sdk);
  assert.equal(await reopened.save.restore(), true);
  await reopened.turn.resume();
  assert.equal(reopened.state.value, 2);
  assert.equal(debits.size, 2);
  assert.equal(attempts, 3);
});

test('quoted limits reserve budget for configured repairs, and the estimate still counts one call', async () => {
  const f = fixture();
  const def = definition();
  def.steps.noRepair = { ...def.steps.resolve, repair: 0 };
  def.steps.twoRepairs = { ...def.steps.resolve, repair: 2 };
  const game = createGame(def, f.sdk);
  const result = await game.turn.plan([{ step: 'noRepair' }, { step: 'twoRepairs' }]);
  assert.equal(result.maxCharge, 12);
  assert.equal(result.expectedCharge, 4);
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 0);
  const run = f.sdk.context.run;
  let attempts = 0;
  f.sdk.context.run = async (...args) => { await run(...args); return ++attempts === 1 ? model(0) : model(); };
  const repairQuote = await game.turn.plan(planSteps);
  const repaired = await game.turn.run(repairQuote, { maxCharge: repairQuote.maxCharge });
  assert.equal(attempts, 2);
  assert.equal(repaired.charged, 4);
  assert.equal(repaired.rows.at(-1).status, 'applied');
  assert.deepEqual(f.writes, ['hg-pending', 'hg-pending', 'hg-pending']);
});

test('each paid repair adds exactly one write and is durable before its own submission', async () => {
  const f = fixture();
  const def = definition();
  def.steps.resolve.repair = 2;
  const submitted = [];
  f.sdk.context.run = async (_, vars, options) => {
    const journal = f.stored.get('hg-pending');
    assert.equal(journal.inFlight.key, options.idempotencyKey);
    assert.equal(journal.inFlight.key, vars.hg.operation);
    assert.equal(f.writes.length, submitted.length + 1);
    submitted.push(options.idempotencyKey);
    return model(submitted.length === 3 ? 2 : 0);
  };
  const game = createGame(def, f.sdk);
  const priced = await game.turn.plan(planSteps);
  const result = await game.turn.run(priced, { maxCharge: priced.maxCharge });
  assert.equal(new Set(submitted).size, 3);
  assert.deepEqual(result.rows.map(row => row.status), ['failed', 'failed', 'applied']);
  assert.deepEqual(f.writes, ['hg-pending', 'hg-pending', 'hg-pending', 'hg-pending']);
  assert.equal(f.stored.get('hg-pending').completed, true);
});

test('a smaller repair budget uses the local fallback without sending a second call', async () => {
  const f = fixture();
  f.sdk.context.run = async (...args) => { f.calls.push(['run', ...args]); return { ...model(), toolCall: null }; };
  const game = createGame(definition(), f.sdk);
  const priced = await game.turn.plan(planSteps);
  assert.equal(priced.maxCharge, 6);
  const result = await game.turn.run(priced, { maxCharge: 3 });
  assert.equal(result.charged, 2);
  assert.deepEqual(result.rows.map(({ status, charged, error }) => ({ status, charged, error })), [
    { status: 'failed', charged: 2, error: 'tool_missing' },
    { status: 'fallback', charged: 0, error: 'budget_exceeded' },
  ]);
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 1);
  assert.equal(f.writes.length, 2);
  assert.equal(game.state.value, 1);
});

// The shape found on a player's card on 2026-12-19: two earlier conversations each left a
// completed paid turn that never reached a checkpoint (56 KB and 7 KB), and every new
// conversation was refused before its first turn was sent.
test('completed games from other conversations that fill the pending key make room for a new one and both still continue', { timeout: 5000 }, async () => {
  const f = fixture();
  const big = definition({ initial: seed => ({ seed, value: 0, data: noise(55000, 1) }) });
  const small = definition({ initial: seed => ({ seed, value: 0, data: noise(5500, 2) }) });
  const bytes = (value) => Buffer.byteLength(JSON.stringify(value));
  const first = createGame(big, f.sdk);
  await first.turn.run(await first.turn.plan(planSteps), { maxCharge: 3 });
  let missing = nextGameEvent(first, 'save:missing');
  f.transcript.id = 'other';
  f.emit('conversation:switch', { conversationId: 'other' });
  await missing;
  const second = createGame(small, f.sdk);
  await second.save.restore().catch(() => {});
  assert.equal(second.save.startNew(), true);
  await second.turn.run(await second.turn.plan(planSteps), { maxCharge: 3 });
  assert.deepEqual(read(f.sdk.save.get('hg-pending')).journals.map((j) => [j.position.conversation, j.completed]),
    [['opaque', true], ['other', true]]);
  assert.ok(bytes(f.sdk.save.get('hg-pending')) > 63000);

  missing = nextGameEvent(second, 'save:missing');
  f.transcript.id = 'third';
  f.emit('conversation:switch', { conversationId: 'third' });
  await missing;
  assert.equal(second.save.startNew(), true);
  const result = await second.turn.run(await second.turn.plan(planSteps), { maxCharge: 3 });
  assert.ok(result.rows.length > 0 && result.rows.every((row) => row.status === 'applied'), JSON.stringify(result.rows));
  assert.ok(f.sdk.save.keys().length <= 10);
  for (const key of f.sdk.save.keys()) assert.ok(bytes(f.sdk.save.get(key)) <= 64 * 1024, key);

  for (const [id, def] of [['opaque', big], ['other', small], ['third', small]]) {
    f.transcript.id = id;
    const reopened = createGame(def, f.sdk);
    assert.equal(await reopened.save.restore(), true, id);
    assert.equal(reopened.state.value, 2, id);
  }

  // Back in the parked game: the next turn plays on from it and the parked copy goes away.
  assert.equal(read(f.sdk.save.get('hg-pending-1')).position.conversation, 'opaque');
  f.transcript.id = 'opaque';
  const back = createGame(big, f.sdk);
  assert.equal(await back.save.restore(), true);
  await back.turn.run(await back.turn.plan(planSteps), { maxCharge: 3 });
  const reread = createGame(big, f.sdk);
  assert.equal(await reread.save.restore(), true);
  assert.equal(reread.state.value, 4);
  const copies = ['hg-pending', 'hg-pending-1', 'hg-pending-2'].flatMap((key) => {
    const value = read(f.sdk.save.get(key));
    return (value?.journals ?? (value ? [value] : [])).filter((j) => j.position.conversation === 'opaque');
  });
  assert.equal(copies.length, 1);
  for (const [id, def] of [['other', small], ['third', small]]) {
    f.transcript.id = id;
    const reopened = createGame(def, f.sdk);
    assert.equal(await reopened.save.restore(), true, id);
    assert.equal(reopened.state.value, 2, id);
  }
});

test('a direct AI step in a new game also makes room beside completed games of other conversations', { timeout: 5000 }, async () => {
  const f = fixture();
  const big = definition({ initial: seed => ({ seed, value: 0, data: noise(55000, 1) }) });
  const small = definition({ initial: seed => ({ seed, value: 0, data: noise(5500, 2) }) });
  const first = createGame(big, f.sdk);
  await first.turn.run(await first.turn.plan(planSteps), { maxCharge: 3 });
  let missing = nextGameEvent(first, 'save:missing');
  f.transcript.id = 'other';
  f.emit('conversation:switch', { conversationId: 'other' });
  await missing;
  const second = createGame(small, f.sdk);
  await second.save.restore().catch(() => {});
  assert.equal(second.save.startNew(), true);
  await second.turn.run(await second.turn.plan(planSteps), { maxCharge: 3 });
  missing = nextGameEvent(second, 'save:missing');
  f.transcript.id = 'third';
  f.emit('conversation:switch', { conversationId: 'third' });
  await missing;
  assert.equal(second.save.startNew(), true);
  const result = await second.turn.run([{ step: 'resolve', input: {} }]);
  assert.ok(result.rows.length > 0 && result.rows.every((row) => row.status === 'applied'), JSON.stringify(result.rows));
  for (const [id, def] of [['opaque', big], ['other', small]]) {
    f.transcript.id = id;
    const reopened = createGame(def, f.sdk);
    assert.equal(await reopened.save.restore(), true, id);
    assert.equal(reopened.state.value, 2, id);
  }
});

test('a full journal never evicts a paid checkpoint from a different conversation', { timeout: 5000 }, async () => {
  const f = fixture();
  const def = definition({ initial: seed => ({ seed, value: 0, data: noise(36000, 3) }) });
  const game = createGame(def, f.sdk);
  await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
  const missing = nextGameEvent(game, 'save:missing');
  f.transcript.id = 'other';
  f.emit('conversation:switch', { conversationId: 'other' });
  await missing;
  assert.equal(game.save.startNew(), true);
  // The earlier paid turn moves to a key of its own; the new game is not refused.
  await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 2);
  assert.equal(read(f.sdk.save.get('hg-pending-1')).position.conversation, 'opaque');
  for (const id of ['opaque', 'other']) {
    f.transcript.id = id;
    const reopened = createGame(def, f.sdk);
    assert.equal(await reopened.save.restore(), true, id);
    assert.equal(reopened.state.value, 2, id);
  }
});

test('with no free key left, a full journal still refuses the new game instead of evicting paid progress', { timeout: 5000 }, async () => {
  const f = fixture();
  for (let i = 0; i < 9; i++) f.stored.set('other-' + i, { filler: true });
  const def = definition({ initial: seed => ({ seed, value: 0, data: noise(36000, 3) }) });
  const game = createGame(def, f.sdk);
  await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
  const missing = nextGameEvent(game, 'save:missing');
  f.transcript.id = 'other';
  f.emit('conversation:switch', { conversationId: 'other' });
  await missing;
  assert.equal(game.save.startNew(), true);
  await assert.rejects(game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 }), /storage budget/);
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 1);
  f.transcript.id = 'opaque';
  const reopened = createGame(def, f.sdk);
  assert.equal(await reopened.save.restore(), true);
  assert.equal(reopened.state.value, 2);
});

test('switching conversations during the first journal write prevents the first paid call', async () => {
  const f = fixture();
  const write = f.sdk.save.set;
  f.sdk.save.set = async (key, value) => {
    if (key === 'hg-pending' && !value.completed) {
      f.transcript.id = 'second';
      f.emit('conversation:switch', { conversationId: 'second' });
    }
    await write(key, value);
  };
  const game = createGame(definition(), f.sdk);
  await assert.rejects(game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 }), /Conversation changed/);
  assert.equal(f.calls.filter(([kind]) => kind === 'open').length, 1);
  assert.equal(f.calls.some(([kind]) => kind === 'run'), false);
  f.sdk.save.set = write;
  f.transcript.id = 'opaque';
  const reopened = createGame(definition(), f.sdk);
  assert.equal(await reopened.save.restore(), true);
  assert.equal(reopened.turn.pending(), null);
  assert.equal(await reopened.turn.resume({ manual: true }), null);
  assert.equal(f.calls.some(([kind]) => kind === 'run'), false);
});

test('resuming a terminal journal without a batch never opens one', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk);
  f.sdk.context.run = async () => ({ status: 'complete', settled: false, charged: 0 });
  await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
  const pending = f.stored.get('hg-pending');
  pending.offset = pending.steps.length;
  pending.stopReason = 'cancelled';
  pending.batch = null;
  pending.inFlight = null;
  f.stored.set('hg-pending', pending);
  f.sdk.batch.open = async () => assert.fail('Cannot open a batch for a terminal journal');
  const reopened = createGame(definition(), f.sdk);
  assert.deepEqual(await reopened.turn.resume({ manual: true }), { rows: [], charged: 0 });
  assert.equal(reopened.turn.pending(), null);
});

test('truncating a previously adopted context anchor invalidates the pending turn', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk);
  const run = f.sdk.context.run;
  let first = true;
  f.sdk.context.run = async (...args) => {
    await run(...args);
    if (first) {
      first = false;
      f.transcript.contexts.push({ seq: 1, callId: 'context-1', role: 'assistant' });
      return { ...model(), callId: 'context-1' };
    }
    return { ...model(), settled: false };
  };
  const result = await game.turn.run(await game.turn.plan([...planSteps, ...planSteps]), { maxCharge: 9 });
  assert.deepEqual(result.rows.map((row) => row.status), ['applied', 'unknown']);
  const before = f.calls.filter(([kind]) => kind === 'run').length;
  f.transcript.contexts.length = 0;
  f.sdk.context.run = run;
  const reopened = createGame(definition(), f.sdk);
  assert.equal(await reopened.turn.resume(), null);
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, before);
  assert.equal(reopened.state.value, 0);
});

test('retry quote restores the confirmed-not-sent step input and never sends by itself', async () => {
  const f = fixture();
  let status = 'UNAUTHORIZED';
  f.sdk.message.send = async (text) => {
    f.calls.push(['main.attempt', text]);
    throw Object.assign(new Error('Denied'), { code: status });
  };
  const def = definition();
  def.steps.main.text = (_, input) => input.text;
  const game = createGame(def, f.sdk);
  const original = await game.turn.plan([{ step: 'main', input: { text: 'original step input' }, instance: 'same-instance' }]);
  await game.turn.run(original, { maxCharge: 5 });
  const retry = await game.turn.retryQuote();
  assert.notEqual(retry.id, original.id);
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'main.attempt').map(([, text]) => text), ['original step input']);
  status = 'NETWORK';
  await game.turn.run(retry, { maxCharge: 5 });
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'main.attempt').map(([, text]) => text),
    ['original step input', 'original step input']);
  await assert.rejects(game.turn.retryQuote(), /confirmed as unsent/);
});

test('an acknowledged cancelled attempt stays unknown after reload without another SDK invocation', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk);
  const run = f.sdk.context.run;
  f.sdk.context.run = async (...args) => {
    await run(...args);
    await game.turn.cancel();
    throw Object.assign(new Error('Connection dropped before admission could be confirmed'), { code: 'NETWORK' });
  };
  const result = await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
  assert.equal(result.rows.at(-1).status, 'unknown');
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 1);
  f.sdk.context.run = run;
  const reopened = createGame(definition(), f.sdk);
  assert.equal(await reopened.save.restore(), true);
  assert.equal((await reopened.turn.resume()).rows.at(-1).status, 'unknown');
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 1);
  assert.equal(reopened.state.value, 0);
});

// official/game-barrier reads exactly these events. B1: an unsent main row as
// turn:step, then turn:done, after which retryQuote works. B2: turn:needs-attention
// on the main channel. Change them only together with the barrier.
test('main-chat outcomes reach the barrier as the events it listens to', async () => {
  const f = fixture();
  f.sdk.message.send = async () => { throw Object.assign(new Error('Denied'), { code: 'UNAUTHORIZED' }); };
  const game = createGame(definition(), f.sdk);
  const seen = [];
  game.on('turn:step', (e) => seen.push(['step', e.channel, e.delivery, e.charged, e.settled]));
  game.on('turn:done', () => seen.push(['done']));
  game.on('turn:needs-attention', (e) => seen.push(['attention', e.channel]));
  await game.turn.run(await game.turn.plan([{ step: 'main' }]), { maxCharge: 10 });
  assert.deepEqual(seen, [['step', 'main', 'not_sent', 0, true], ['done']]);
  const again = await game.turn.retryQuote();
  assert.equal(again.steps[0].ok, true);

  const g = fixture();
  g.sdk.message.send = async () => { throw Object.assign(new Error('Lost'), { code: 'NETWORK' }); };
  const unsure = createGame(definition(), g.sdk);
  const events = [];
  unsure.on('turn:needs-attention', (e) => events.push([e.channel, e.delivery, e.charged]));
  await unsure.turn.run(await unsure.turn.plan([{ step: 'main' }]), { maxCharge: 10 });
  assert.deepEqual(events, [['main', 'unknown', null]]);
});

// The shared restore entry tells players "restoring doesn't cost credits". A manual
// restore and its cold replay only read saves and chat/Context history: no quote, run,
// budget, close or main-chat send, whether the replay succeeds or fails.
test('a manual restore from chat history makes no call that can charge', async () => {
  const f = fixture();
  const first = createGame(definition(), f.sdk, { seed: 'restore seed' });
  const run = f.sdk.context.run;
  first.dispatch('roll', {});
  f.sdk.context.run = async (...args) => {
    f.transcript.contexts.push({ seq: 1, vars: structuredClone(args[1]) });
    await run(...args);
    return { ...model(), toolCall: null, status: 'failed' };
  };
  const def = definition();
  def.steps.resolve.fallback = () => null;
  await createGame(def, f.sdk).save.restore();
  await first.turn.run(await first.turn.plan(planSteps), { maxCharge: 3 });
  f.transcript.id = 'fork';
  f.stored.clear();
  const charging = () => f.calls.filter(([name]) => ['plan', 'quote', 'run', 'open', 'close', 'send'].includes(name)).length;

  const before = charging();
  const fork = createGame(def, f.sdk, { seed: 'irrelevant' });
  assert.equal(await fork.save.restore(undefined, { manual: true }), true, 'restored from history');
  assert.equal(charging(), before, 'success: no charging call');

  f.transcript.contexts[0].vars.hg.commands[0].g = 2;
  const broken = createGame(def, f.sdk, { seed: 'irrelevant' });
  assert.equal(await broken.save.restore(undefined, { manual: true }), false, 'nothing to restore');
  assert.equal(charging(), before, 'failure: no charging call');
});

test('a card that replaced its game starts fresh over the old game\'s saves', async () => {
  const f = fixture();
  f.transcript.messages = [{ id: 'm1', role: 'user', complete: true, replyTo: null }];
  const old = definition();
  old.id = 'replaced-game';
  const before = createGame(old, f.sdk, { seed: 'old' });
  assert.equal(before.dispatch(tool, { by: 2 }).ok, true);
  assert.equal((await before.save.checkpoint('old run')).ok, true);
  assert.equal(f.stored.get('hg-meta').game, 'replaced-game');

  // The old game also left a turn journal for this chat.
  f.stored.set('hg-pending', { position: { conversation: 'opaque', historyKey: 'opaque', paid: [] }, game: 'replaced-game', operation: 'hg:replaced-game:x', steps: [], offset: 0 });
  const game = createGame(definition(), f.sdk, { seed: 'new' });
  assert.equal(await game.save.restore(), false, 'the old game is never restored');
  assert.equal(game.save.startNew('fresh'), true);
  assert.equal(game.dispatch(tool, { by: 1 }).ok, true);
  assert.equal((await game.save.checkpoint('new run')).ok, true);
  assert.equal(f.stored.get('hg-meta').game, 'fixture-game');
  assert.equal(f.stored.get('hg-meta').entries.length, 1);
  const again = createGame(definition(), f.sdk, { seed: 'later' });
  assert.equal(await again.save.restore(), true, 'the new game\'s own save comes back');
});

test('a damaged save index of this game still blocks a fresh start', async () => {
  const f = fixture();
  f.transcript.messages = [{ id: 'm1', role: 'user', complete: true, replyTo: null }];
  f.stored.set('hg-meta', { version: 1, game: 'fixture-game', entries: 'broken' });
  const game = createGame(definition(), f.sdk, { seed: 'new' });
  assert.equal(await game.save.restore(), false);
  assert.equal(game.save.startNew('fresh'), false);
});

test('turn.run(steps) executes context steps directly without quote or batch when quotes are unavailable', async () => {
  const f = fixture();
  f.sdk.context.quoteMany = async () => { throw Object.assign(new Error('No quote'), { code: 'NETWORK' }); };
  f.sdk.context.quote = async () => { throw Object.assign(new Error('No quote'), { code: 'NETWORK' }); };
  f.sdk.batch.open = async () => { throw new Error('batch.open should not be called'); };
  const game = createGame(definition(), f.sdk, { seed: 'direct' });
  const result = await game.turn.run(planSteps);
  assert.equal(result.charged, 2);
  assert.deepEqual(result.rows.map((r) => r.status), ['applied']);
  assert.equal(game.state.value, 2);
  const runs = f.calls.filter(([kind]) => kind === 'run');
  assert.equal(runs.length, 1);
  assert.equal('batch' in runs[0][3], false);
  assert.equal(game.turn.pending(), null);
});

test('turn.run(quote) without maxCharge proceeds when plan() could not obtain an estimate and still surfaces INSUFFICIENT', async () => {
  const f = fixture();
  f.sdk.context.quoteMany = async () => { throw Object.assign(new Error('No quote'), { code: 'NETWORK' }); };
  f.sdk.context.quote = async () => { throw Object.assign(new Error('No quote'), { code: 'NETWORK' }); };
  f.sdk.batch.open = async () => { throw new Error('batch.open should not be called'); };
  const game = createGame(definition(), f.sdk, { seed: 'unquoted' });
  const unquoted = await game.turn.plan(planSteps);
  const result = await game.turn.run(unquoted);
  assert.equal(result.charged, 2);
  assert.equal(game.state.value, 2);

  f.sdk.context.run = async () => { throw Object.assign(new Error('Insufficient'), { code: 'INSUFFICIENT' }); };
  const second = await game.turn.plan(planSteps);
  const denied = await game.turn.run(second);
  assert.equal(denied.rows[0].status, 'stopped');
  assert.equal(denied.rows[0].charged, 0);
  assert.equal(denied.rows[0].settled, true);
  assert.equal(denied.rows[0].error, 'INSUFFICIENT');
  assert.equal(game.turn.pending(), null);
});

test('ai.call executes directly without requiring a batch', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk, { seed: 'direct-call' });
  const row = await game.ai.call('resolve', null);
  assert.equal(row.status, 'applied');
  assert.equal(row.charged, 2);
  assert.equal(row.settled, true);
  assert.equal(game.state.value, 2);
  const runs = f.calls.filter(([kind]) => kind === 'run');
  assert.equal(runs.length, 1);
  assert.equal('batch' in runs[0][3], false);
});

test('turn.run(steps) rejects if conversation switches while probing capabilities', async () => {
  const f = fixture();
  let releaseProbe;
  const probeBlocked = new Promise(resolve => { releaseProbe = resolve; });
  let switched = false;
  const origList = f.sdk.archive.list;
  f.sdk.archive.list = async (...args) => {
    if (!switched) {
      switched = true;
      f.emit('conversation:switch', { id: 'conv-2' });
      await probeBlocked;
    }
    return origList(...args);
  };
  const game = createGame(definition(), f.sdk, { seed: 'switch-race' });
  const pending = game.turn.run(planSteps);
  releaseProbe();
  await assert.rejects(pending, /Conversation changed/);
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 0);
});

test('1.0.6: ai.narrate does not block dispatch, forwards options.signal, and advances sentThrough monotonically', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk, { seed: 'narrate-dispatch' });
  assert.equal(game.dispatch('move', { by: 2 }).ok, true);

  let releaseNarrate;
  let capturedSignal;
  let capturedOnDelta;
  const seenPackets = [];
  f.sdk.context.run = async (id, vars, opts) => {
    seenPackets.push(structuredClone(vars.hg));
    capturedSignal = opts.signal;
    capturedOnDelta = opts.onDelta;
    if (seenPackets.length === 1) {
      await new Promise((resolve) => { releaseNarrate = resolve; });
    }
    opts.onDelta?.('hello', 'hello');
    return { status: 'complete', text: 'hello', charged: 1, settled: true };
  };

  const deltas = [];
  const ac = new AbortController();
  const pending = game.ai.narrate('narrator', { mood: 'tense' }, {
    signal: ac.signal,
    onDelta: (d) => deltas.push(d),
  });
  await new Promise((r) => setImmediate(r));
  assert.ok(capturedSignal instanceof AbortSignal);
  assert.equal(capturedSignal.aborted, false);

  // Player can dispatch while narration is streaming
  const dispatched = game.dispatch('move', { by: 5 });
  assert.equal(dispatched.ok, true);
  assert.equal(game.state.value, 7);

  releaseNarrate();
  const res = await pending;
  assert.deepEqual(res, { text: 'hello', charged: 1, settled: true });
  assert.deepEqual(deltas, ['hello']);

  // Second narration only sends commands after g=1 (the g=2 command dispatched during first narration)
  await game.ai.narrate('narrator', { mood: 'calm' });
  assert.equal(seenPackets[0].through, 1);
  assert.equal(seenPackets[1].from, 2);
  assert.equal(seenPackets[1].through, 2);
  assert.equal(seenPackets[1].commands.length, 1);
  assert.equal(seenPackets[1].commands[0].args.by, 5);
});

test('1.0.6: ai.narrate aborts via options.signal, drops late deltas, and rejects with AbortError/ABORTED', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk, { seed: 'narrate-abort' });
  let capturedSignal;
  let capturedOnDelta;
  f.sdk.context.run = async (_id, _vars, opts) => {
    capturedSignal = opts.signal;
    capturedOnDelta = opts.onDelta;
    return new Promise(() => {});
  };

  const deltas = [];
  const ac = new AbortController();
  const pending = game.ai.narrate('narrator', {}, { signal: ac.signal, onDelta: (d) => deltas.push(d) });
  await new Promise((r) => setImmediate(r));
  capturedOnDelta?.('before', 'before');
  ac.abort();
  await assert.rejects(pending, (err) => err?.name === 'AbortError' && err?.code === 'ABORTED');
  assert.equal(capturedSignal.aborted, true);
  capturedOnDelta?.('after', 'before after');
  assert.deepEqual(deltas, ['before']);

  // Already-aborted signal rejects without calling sdk.context.run
  let called = false;
  f.sdk.context.run = async () => { called = true; return { status: 'complete', text: '', charged: 0, settled: true }; };
  await assert.rejects(
    game.ai.narrate('narrator', {}, { signal: AbortSignal.abort() }),
    (err) => err?.name === 'AbortError' && err?.code === 'ABORTED',
  );
  assert.equal(called, false);
});

test('1.0.6: starting a new ai.narrate automatically aborts the previous narration', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk, { seed: 'narrate-supersede' });
  const signals = [];
  let count = 0;
  f.sdk.context.run = async (_id, _vars, opts) => {
    const idx = ++count;
    signals.push(opts.signal);
    if (idx === 1) return new Promise(() => {});
    return { status: 'complete', text: 'second', charged: 1, settled: true };
  };

  const first = game.ai.narrate('narrator', { n: 1 });
  await new Promise((r) => setImmediate(r));
  const second = game.ai.narrate('narrator', { n: 2 });
  await assert.rejects(first, (err) => err?.name === 'AbortError' && err?.code === 'ABORTED');
  assert.equal(signals[0].aborted, true);
  assert.deepEqual(await second, { text: 'second', charged: 1, settled: true });
  assert.equal(signals[1].aborted, false);
});

test('1.0.6: conversation:switch, back, and dispose abort active narration', async () => {
  for (const eventName of ['conversation:switch', 'back', 'dispose']) {
    const f = fixture();
    const game = createGame(definition(), f.sdk, { seed: 'narrate-' + eventName });
    let capturedSignal;
    f.sdk.context.run = async (_id, _vars, opts) => {
      capturedSignal = opts.signal;
      return new Promise(() => {});
    };
    const pending = game.ai.narrate('narrator', {});
    await new Promise((r) => setImmediate(r));
    f.emit(eventName, eventName === 'conversation:switch' ? { conversationId: 'conv-2' } : undefined);
    if (eventName === 'dispose') {
      await assert.rejects(pending, (err) => err?.name === 'AbortError' && err?.code === 'ABORTED');
    } else {
      await assert.rejects(pending, /Conversation changed/);
    }
    assert.equal(capturedSignal.aborted, true);
  }
});

test('1.0.6: narrate is mutually exclusive with paid turns, and a late-settling narration does not break resume', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk, { seed: 'narrate-turn-mutex' });

  // 1) Active narration is aborted when a paid turn starts; even if that narration settles in transcript
  //    while the paid turn step is unresolved, manual resume succeeds without newer_progress or lock.
  let narrationVars;
  let narrationSignal;
  let turnKey;
  let turnCallId;
  f.sdk.context.run = async (id, vars, opts) => {
    if (id === 'narrator') {
      narrationVars = structuredClone(vars);
      narrationSignal = opts.signal;
      return new Promise(() => {});
    }
    if (!turnCallId) {
      turnKey = opts.idempotencyKey;
      turnCallId = f.admit(vars);
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId: turnCallId, settled: true });
      // Simulate the earlier aborted narration also settling later in the context transcript
      const narSeq = f.transcript.contexts.length + 1;
      f.transcript.contexts.push({ role: 'user', seq: narSeq, callId: 'nar-call', vars: narrationVars });
      f.transcript.contexts.push({ role: 'assistant', seq: narSeq + 1, callId: 'nar-call', settled: true });
    }
    // Paid turn transport drops -> unresolved
    throw Object.assign(new Error('network drop'), { code: 'NETWORK' });
  };

  const nar = game.ai.narrate('narrator', { line: 'intro' });
  const narRejected = assert.rejects(nar, (err) => err?.name === 'AbortError' && err?.code === 'ABORTED');
  await new Promise((r) => setImmediate(r));
  const turnOutcome = await game.turn.run(planSteps);
  await narRejected;
  assert.equal(narrationSignal.aborted, true);
  assert.equal(turnOutcome.rows[0].status, 'unknown');
  assert.equal(game.locked, null);

  // Manual resume replays the paid turn cleanly despite the narration entry in transcript
  f.sdk.context.run = async (_id, _vars, opts) => {
    assert.equal(opts.idempotencyKey, turnKey);
    return { ...model(4), callId: turnCallId };
  };
  const resumed = await game.turn.resume({ manual: true });
  assert.equal(resumed.rows[0].status, 'applied');
  assert.equal(game.state.value, 4);
  assert.equal(game.locked, null);

  // 2) Calling ai.narrate while a paid turn is running rejects with BUSY / "A turn is already running"
  let releaseTurn;
  let notifyTurnStarted;
  const turnStarted = new Promise((resolve) => { notifyTurnStarted = resolve; });
  f.sdk.context.run = async (id) => {
    if (id === 'narrator') throw new Error('narrator should not have been called during turn');
    notifyTurnStarted();
    await new Promise((resolve) => { releaseTurn = resolve; });
    return model(1);
  };
  const runningTurn = game.turn.run(planSteps);
  await turnStarted;
  await assert.rejects(
    game.ai.narrate('narrator', {}),
    (err) => err?.code === 'BUSY' && /A turn is already running/i.test(err.message),
  );
  releaseTurn();
  await runningTurn;
});

test('1.0.6: turn.cancel() during active narration aborts narration without discarding saved pending', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk, { seed: 'narrate-cancel' });

  // First create an unresolved saved pending turn
  f.sdk.context.run = async (_id, vars) => {
    f.admit(vars);
    throw Object.assign(new Error('drop'), { code: 'NETWORK' });
  };
  const unresolved = await game.turn.run(planSteps);
  assert.equal(unresolved.rows[0].status, 'unknown');
  const pendingBefore = structuredClone(f.stored.get('hg-pending'));
  assert.ok(pendingBefore?.inFlight);

  // Start a narration, then call turn.cancel() (default discardPending=true)
  let narrationSignal;
  f.sdk.context.run = async (_id, _vars, opts) => {
    narrationSignal = opts.signal;
    return new Promise(() => {});
  };
  const nar = game.ai.narrate('narrator', {});
  const narRejected = assert.rejects(nar, (err) => err?.name === 'AbortError' && err?.code === 'ABORTED');
  await new Promise((r) => setImmediate(r));
  await game.turn.cancel();
  await narRejected;
  assert.equal(narrationSignal.aborted, true);
  // Saved pending turn must remain untouched
  assert.deepEqual(f.stored.get('hg-pending'), pendingBefore);
});

test('1.0.9: compact multi-step unbatched turns coalesce writes to 1 on flush without stalling up to MAX_STEPS', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk, { storage: browser(), seed: 'coalesce-count' });

  // 5-step unbatched turn -> 0 immediate writes, 1 write on flush/dispose (was 6 in 1.0.6, 10 in 1.0.5)
  await game.turn.run(Array.from({ length: 5 }, () => ({ step: 'resolve' })));
  assert.equal(f.writes.length, 0);
  assert.equal(game.state.value, 10);
  f.emit('dispose');
  assert.equal(f.writes.length, 1);

  // 16-step unbatched turn (MAX_STEPS) -> 1 write on flush (no 20/min throttle stall)
  const f16 = fixture();
  const g16 = createGame(definition(), f16.sdk, { storage: browser(), seed: 'coalesce-16' });
  const t0 = Date.now();
  await g16.turn.run(Array.from({ length: 16 }, () => ({ step: 'resolve' })));
  assert.equal(f16.writes.length, 0);
  assert.equal(g16.state.value, 32);
  f16.emit('dispose');
  assert.equal(f16.writes.length, 1);
  assert.ok(Date.now() - t0 < 5000);
});

test('1.0.6: crash between step i completion and step i+1 persistBeforeSend on a batched turn recovers cleanly via resume', async () => {
  const f = fixture();
  const origWrite = f.sdk.save.set;
  let step0Key;
  let step0CallId;
  let runs = 0;
  f.sdk.context.run = async (_id, vars, opts) => {
    runs += 1;
    step0Key = opts.idempotencyKey;
    step0CallId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId: step0CallId, settled: true });
    return { ...model(3), callId: step0CallId };
  };
  let writeCount = 0;
  f.sdk.save.set = async (key, value) => {
    writeCount += 1;
    if (writeCount === 3) {
      // Simulate non-rate-limit write failure on step 1 persistBeforeSend (write 1=step0 pre, write 2=step0 post, write 3=step1 pre)
      throw Object.assign(new Error('Storage offline'), { code: 'NETWORK' });
    }
    return origWrite(key, value);
  };

  const game = createGame(definition(), f.sdk, { seed: 'coalesce-recover' });
  const quoted = await game.turn.plan([{ step: 'resolve' }, { step: 'resolve' }]);
  // 1.2.0: a save that fails with NETWORK before step 1 is sent no longer throws out of the
  // turn. Step 0 stays applied and step 1 stops, retryable, because it was never sent.
  const result = await game.turn.run(quoted, { maxCharge: quoted.maxCharge });
  assert.deepEqual(result.rows.map((r) => [r.status, r.error ?? null]), [['applied', null], ['stopped', 'NETWORK']]);
  assert.equal(runs, 1); // Step 1 was never sent
  assert.equal(game.locked, null);
  assert.equal(game.state.value, 3);
  assert.ok(game.turn.retryable(), 'the step that was not sent can be retried');

  // Fresh reopen: step 0 is kept and is not sent again.
  f.sdk.save.set = origWrite;
  await game.save.checkpoint();
  let replayRuns = 0;
  f.sdk.context.run = async (_id, _vars, opts) => {
    replayRuns += 1;
    assert.notEqual(opts.idempotencyKey, step0Key, 'step 0 is not sent again');
    const callId = f.admit(_vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, settled: true });
    return { ...model(3), callId };
  };
  const reopened = createGame(definition(), f.sdk, { seed: 'coalesce-recover' });
  assert.equal(await reopened.save.restore(), true);
  assert.equal(reopened.state.value, 3);
  assert.equal(reopened.locked, null);
  const retried = await reopened.turn.retry();
  assert.equal(retried.rows.at(-1).status, 'applied', JSON.stringify(retried.rows));
  assert.equal(replayRuns, 1);
  assert.equal(reopened.state.value, 6);
  assert.equal(reopened.locked, null);
});

test('1.0.6: crash after step 0 succeeds via repair before step 1 persistBeforeSend on a batched turn recovers cleanly', async () => {
  const f = fixture();
  const def = definition();
  def.steps.resolve.repair = 1;
  const origWrite = f.sdk.save.set;
  const admitted = [];
  f.sdk.context.run = async (_id, vars, opts) => {
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, settled: true });
    admitted.push({ key: opts.idempotencyKey, callId });
    return { ...(admitted.length === 1 ? model(0) : model(5)), callId };
  };
  let writeCount = 0;
  f.sdk.save.set = async (key, value) => {
    writeCount += 1;
    // write 1 = step 0 attempt 0, write 2 = step 0 attempt 1, write 3 = step 0 post-step, write 4 = step 1 persistBeforeSend (fail here)
    if (writeCount === 4) throw new Error('Crash before step 1');
    return origWrite(key, value);
  };

  const game = createGame(def, f.sdk, { seed: 'coalesce-repair' });
  const quoted = await game.turn.plan([{ step: 'resolve' }, { step: 'resolve' }]);
  await assert.rejects(game.turn.run(quoted, { maxCharge: quoted.maxCharge }), /Crash before step 1/);
  assert.equal(admitted.length, 2);

  f.sdk.save.set = origWrite;
  let replayRuns = 0;
  f.sdk.context.run = async () => { replayRuns += 1; return model(5); };
  const reopened = createGame(def, f.sdk, { seed: 'coalesce-repair' });
  assert.equal(await reopened.save.restore(), true);
  const recovered = await reopened.turn.resume({ manual: true });
  assert.equal(replayRuns, 0);
  assert.deepEqual(recovered.rows.map((r) => r.status), ['failed', 'applied', 'stopped']);
  assert.equal(reopened.state.value, 5);
  assert.equal(reopened.locked, null);
});

test('1.0.6: navigation during exclusive awaiting preempted narration packet rejects cleanly without locking restore', async () => {
  const f = fixture();
  const def = definition({
    commands: {
      ...definition().commands,
      pad: {
        description: 'Pad state with large payload',
        schema: { type: 'object', required: ['text'], additionalProperties: false, properties: { text: { type: 'string' } } },
        apply(state, { text }) { state.pad = text; return []; },
      },
    },
  });
  const game = createGame(def, f.sdk, { seed: 'nav-packet-race' });
  await new Promise((r) => setImmediate(r)); // let initial probe() complete so turn.run() enters exclusive() synchronously
  // Exceed MAX_HG (8 KiB) so ai.narrate enters saves.packet(true) -> checkpoint()
  assert.equal(game.dispatch('pad', { text: 'x'.repeat(9000) }).ok, true);

  let releaseArchive;
  let notifyCheckpointCapture;
  const checkpointCapturing = new Promise((resolve) => { notifyCheckpointCapture = resolve; });
  const origArchive = f.sdk.archive.list;
  let blockArchive = true;
  f.sdk.archive.list = async () => {
    if (blockArchive) {
      blockArchive = false;
      notifyCheckpointCapture();
      await new Promise((resolve) => { releaseArchive = resolve; });
    }
    return origArchive();
  };

  const nar = game.ai.narrate('narrator', {});
  const narRejected = assert.rejects(nar, (err) => err?.name === 'AbortError' && err?.code === 'ABORTED');
  await checkpointCapturing;
  const turnPromise = game.turn.run(planSteps);
  const turnRejected = assert.rejects(turnPromise, /Conversation changed/);
  await new Promise((r) => setImmediate(r));

  // Switch conversation while exclusive() is waiting for preempted narration's packetDone
  f.transcript.id = 'conv-2';
  const missing = nextGameEvent(game, 'save:missing');
  f.emit('conversation:switch', { conversationId: 'conv-2' });
  releaseArchive();
  await narRejected;
  await turnRejected;
  await missing;
  assert.equal(game.locked, null);
});

test('1.0.6: aborted narration checkpoint after turn.cancel() or save.import() does not lock a live turn or clobber import', async () => {
  const f = fixture();
  const def = definition({
    commands: {
      ...definition().commands,
      pad: {
        description: 'Pad state',
        schema: { type: 'object', required: ['text'], additionalProperties: false, properties: { text: { type: 'string' } } },
        apply(state, { text }) { state.pad = text; return []; },
      },
    },
  });
  const game = createGame(def, f.sdk, { seed: 'cancel-checkpoint-race' });
  assert.equal(game.dispatch('pad', { text: 'y'.repeat(9000) }).ok, true);

  let releaseArchive;
  const origArchive = f.sdk.archive.list;
  let pauseOnce = true;
  f.sdk.archive.list = async () => {
    if (pauseOnce) {
      pauseOnce = false;
      await new Promise((resolve) => { releaseArchive = resolve; });
    }
    return origArchive();
  };

  const nar = game.ai.narrate('narrator', {});
  const narRejected = assert.rejects(nar, (err) => err?.name === 'AbortError' && err?.code === 'ABORTED');
  await new Promise((r) => setImmediate(r));
  await game.turn.cancel();

  // Start a paid turn right after turn.cancel(); releasing the cancelled narration's capture must not lock the turn
  f.sdk.context.run = async (_id, vars) => {
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, settled: true });
    return { ...model(3), callId };
  };
  const turnPromise = game.turn.run(planSteps);
  releaseArchive();
  await narRejected;
  const result = await turnPromise;
  assert.equal(result.rows[0].status, 'applied');
  assert.equal(game.state.value, 3);
  assert.equal(game.locked, null);

  // save.import() while a narration checkpoint is paused must not be clobbered when capture releases
  const f2 = fixture();
  const donor = createGame(def, fixture().sdk, { seed: 'imported' });
  donor.dispatch('move', { by: 77 });
  const exported = donor.save.export();

  const g2 = createGame(def, f2.sdk, { seed: 'original' });
  g2.dispatch('pad', { text: 'z'.repeat(9000) });
  let releaseArchive2;
  const origArchive2 = f2.sdk.archive.list;
  let pause2 = true;
  f2.sdk.archive.list = async () => {
    if (pause2) {
      pause2 = false;
      await new Promise((resolve) => { releaseArchive2 = resolve; });
    }
    return origArchive2();
  };
  const nar2 = g2.ai.narrate('narrator', {});
  const nar2Rejected = assert.rejects(nar2, (err) => err?.name === 'AbortError' && err?.code === 'ABORTED');
  await new Promise((r) => setImmediate(r));
  assert.equal(await g2.save.import(exported), true);
  assert.equal(g2.state.value, 77);
  releaseArchive2();
  await nar2Rejected;
  assert.equal(f2.writes.length, 0);
});

test('1.0.6: dispose notifies listeners synchronously and rejects subsequent ai.narrate with AbortError/ABORTED', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk, { seed: 'dispose-narrate' });
  let disposedEvents = 0;
  let called = false;
  game.on('dispose', () => { disposedEvents += 1; });
  f.sdk.context.run = async () => { called = true; return model(1); };

  f.emit('dispose');
  assert.equal(disposedEvents, 1);
  await assert.rejects(
    game.ai.narrate('narrator', {}),
    (err) => err?.name === 'AbortError' && err?.code === 'ABORTED',
  );
  assert.equal(called, false);
});

test('1.0.6: route:invalidate fires synchronously on startNew, import, switch, back, restore, and dispose', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk, { seed: 'inv' });
  const reasons = [];
  game.on('route:invalidate', (ev) => reasons.push(ev.reason));

  // Normal dispatch & turn.run do not emit route:invalidate
  assert.equal(game.dispatch('move', { by: 1 }).ok, true);
  await game.turn.run(planSteps);
  assert.deepEqual(reasons, []);

  assert.equal(game.save.startNew('next'), true);
  assert.equal(reasons.at(-1), 'startNew');

  const exported = game.save.export();
  assert.equal(await game.save.import(exported), true);
  assert.equal(reasons.at(-1), 'import');

  f.emit('conversation:switch', { conversationId: 'conv-2' });
  assert.ok(reasons.includes('navigation'));

  const beforeBack = reasons.length;
  f.emit('back');
  assert.equal(reasons[beforeBack], 'navigation');

  f.emit('dispose');
  assert.equal(reasons.at(-1), 'dispose');
});

function hiddenContextFixture(defOverrides = {}) {
  const f = fixture();
  const byScope = new Map();
  const scopeId = (context, instance = '', source = 'card') => JSON.stringify([context, instance ?? '', source ?? 'card']);
  f.sdk.context.instances = async () => [];
  f.sdk.context.list = async (context, opts = {}) => {
    const key = scopeId(context, opts.instance, opts.source);
    if (!byScope.has(key)) {
      throw Object.assign(new Error('Context unavailable'), { code: 'CONTEXT_UNAVAILABLE' });
    }
    const afterSeq = opts.afterSeq ?? 0;
    const limit = opts.limit ?? 100;
    const entries = byScope.get(key).filter((e) => e.seq > afterSeq).slice(0, limit);
    return { entries: structuredClone(entries), nextAfterSeq: entries.at(-1)?.seq ?? afterSeq };
  };
  let seqCounter = 0;
  function recordHidden(context, instance, vars, { settled = true, charge = 1, by = 2, includeAssistant = true } = {}) {
    const key = scopeId(context, instance, 'card');
    if (!byScope.has(key)) byScope.set(key, []);
    const list = byScope.get(key);
    const userSeq = (list.at(-1)?.seq ?? 0) + 1;
    const callId = `hidden-call-${++seqCounter}`;
    list.push({ role: 'user', seq: userSeq, callId, vars: structuredClone(vars) });
    if (includeAssistant) {
      list.push({
        role: 'assistant', seq: userSeq + 1, callId, status: 'complete', settled, charged: charge,
        toolCall: { valid: true, name: 'move', args: { by } },
      });
    }
    return callId;
  }
  f.sdk.context.run = async (context, vars, opts = {}) => {
    f.calls.push(['run', context, vars, opts]);
    const callId = recordHidden(context, opts.instance ?? '', vars);
    return { status: 'complete', text: 'ok', charged: 1, settled: true, callId, toolCall: { valid: true, name: 'move', args: { by: 2 } } };
  };
  const def = definition({
    steps: {
      resolve: { version: 1, channel: 'context', context: 'judge', tool: 'move', purpose: 'resolve',
        fallback: () => ({ name: 'move', args: { by: 1 } }) },
    },
    ...defOverrides,
  });
  return { f, def, byScope, scopeId, recordHidden };
}

test('1.0.9: hidden context (visible:false, omitted from instances()) completes 2-step direct turn with 1 coalesced write on flush and reloads cleanly', async () => {
  const { f, def } = hiddenContextFixture();
  const game = createGame(def, f.sdk, { storage: browser(), seed: 'hidden-b6' });

  const result = await game.turn.run([{ step: 'resolve' }, { step: 'resolve' }]);
  assert.deepEqual(result.rows.map((r) => r.status), ['applied', 'applied']);
  assert.equal(result.charged, 2);
  assert.equal(game.state.value, 4);
  assert.equal(game.turn.pending(), null);
  assert.deepEqual(f.writes, []);
  f.emit('dispose');
  assert.deepEqual(f.writes, ['hg-pending']);

  const reloaded = createGame(def, f.sdk, { seed: 'other' });
  assert.equal(await reloaded.save.restore(), true);
  assert.equal(reloaded.state.value, 4);
  assert.equal(reloaded.turn.pending(), null);
});

test('1.0.6: hidden context turn aborts concurrent ai.narrate and completes applied', async () => {
  const { f, def, recordHidden } = hiddenContextFixture();
  const game = createGame(def, f.sdk, { seed: 'hidden-b7' });
  let narratorStarted;
  const started = new Promise((resolve) => { narratorStarted = resolve; });
  f.sdk.context.run = async (context, vars, opts = {}) => {
    if (context === 'narrator') {
      narratorStarted();
      return new Promise((_, reject) => {
        opts.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError', code: 'ABORTED' })), { once: true });
      });
    }
    const callId = recordHidden(context, opts.instance ?? '', vars);
    return { status: 'complete', text: 'ok', charged: 1, settled: true, callId, toolCall: { valid: true, name: 'move', args: { by: 2 } } };
  };

  const nar = game.ai.narrate('narrator', {});
  const narCheck = assert.rejects(nar, (err) => err?.name === 'AbortError' && err?.code === 'ABORTED');
  await started;
  const result = await game.turn.run([{ step: 'resolve' }]);
  await narCheck;
  assert.equal(result.rows[0].status, 'applied');
  assert.equal(game.state.value, 2);
  assert.equal(game.turn.pending(), null);
});

test('1.0.6: hidden dynamic-instance context (multi-context-table seat) verifies callId, resumes after crash, and locks if history vanishes', async () => {
  const { f, def, byScope, scopeId, recordHidden } = hiddenContextFixture({
    steps: {
      seat: { version: 1, channel: 'context', context: 'table_seat', tool: 'move', purpose: 'seat',
        fallback: () => ({ name: 'move', args: { by: 1 } }) },
    },
  });

  // 1) Normal run with dynamic instance 'seat-2'
  const game = createGame(def, f.sdk, { seed: 'hidden-mct' });
  const r1 = await game.turn.run([{ step: 'seat', instance: 'seat-2' }]);
  assert.equal(r1.rows[0].status, 'applied');
  assert.equal(game.state.value, 2);
  assert.equal(game.turn.pending(), null);

  // 2) Crash after server admission on 'seat-3', reload, and manual resume recovers via hg-pending
  let seat3CallId = null;
  let seat3Runs = 0;
  f.sdk.context.run = async (context, vars, opts = {}) => {
    seat3Runs++;
    if (seat3Runs === 1) {
      seat3CallId = recordHidden(context, opts.instance ?? '', vars, { includeAssistant: false });
      throw Object.assign(new Error('Connection dropped'), { code: 'NETWORK' });
    }
    if (seat3Runs === 2) {
      throw Object.assign(new Error('Still offline'), { code: 'NETWORK' });
    }
    const list = byScope.get(scopeId(context, opts.instance ?? '', 'card'));
    list.push({ role: 'assistant', seq: list.at(-1).seq + 1, callId: seat3CallId, status: 'complete', settled: true, charged: 1 });
    return { status: 'complete', text: 'ok', charged: 1, settled: true, callId: seat3CallId, toolCall: { valid: true, name: 'move', args: { by: 3 } } };
  };
  const interrupted = await game.turn.run([{ step: 'seat', instance: 'seat-3' }]);
  assert.equal(interrupted.rows[0].status, 'unknown');
  assert.equal(game.turn.pending()?.state, 'in-flight');

  const reloaded = createGame(def, f.sdk, { seed: 'other' });
  assert.equal(await reloaded.save.restore(), true);
  assert.equal(reloaded.turn.pending()?.state, 'in-flight');
  const resumed = await reloaded.turn.resume({ manual: true });
  assert.equal(resumed.rows[0].status, 'applied');
  assert.equal(reloaded.state.value, 5);
  assert.equal(reloaded.turn.pending(), null);

  // 3) If hidden 'seat-3' history disappears on server, next turn fails closed with progress_unverified
  byScope.delete(scopeId('table_seat', 'seat-3', 'card'));
  const reloaded2 = createGame(def, f.sdk, { seed: 'other' });
  assert.equal(await reloaded2.save.restore(), true);
  const blocked = await reloaded2.turn.run([{ step: 'seat', instance: 'seat-2' }]);
  assert.equal(blocked.rows.at(-1).error, 'progress_unverified');
  assert.equal(reloaded2.locked, 'progress_unverified');
});

test('1.0.6: hidden context supports historyAvailable() and manual restore protection/coldReplay after local storage wipe', async () => {
  const { f, def } = hiddenContextFixture();

  // Before any call, historyAvailable() returns false (CONTEXT_UNAVAILABLE is not a network failure)
  const fresh = createGame(def, f.sdk, { seed: 'cold-hidden' });
  assert.equal(await fresh.save.restore(), false);
  assert.equal(await fresh.save.historyAvailable(), false);

  // 1) Replayable non-paid hg segment in hidden judge can be cold-replayed after local storage wipe
  assert.equal(fresh.dispatch('move', { by: 7 }).ok, true);
  await fresh.ai.narrate('judge', {});
  f.stored.clear();
  const replayed = createGame(def, f.sdk, { seed: 'other' });
  assert.equal(await replayed.save.restore(), false);
  assert.equal(await replayed.save.restore(undefined, { manual: true }), true);
  assert.equal(replayed.state.value, 7);

  // 2) After a paid turn on hidden judge + local storage wipe, historyAvailable() returns true
  // and, since 1.9.12, a manual restore brings the paid progress back instead of locking
  const r = await replayed.turn.run([{ step: 'resolve' }]);
  assert.equal(r.rows[0].status, 'applied');
  assert.equal(replayed.state.value, 9);
  f.stored.clear();

  const wiped = createGame(def, f.sdk, { seed: 'wiped' });
  assert.equal(await wiped.save.restore(), false);
  assert.equal(await wiped.save.historyAvailable(), true);
  assert.equal(await wiped.save.restore(undefined, { manual: true }), true);
  assert.deepEqual([wiped.state.value, wiped.locked], [9, null]);
});

test('1.0.6: hidden context fails closed on NETWORK error and detects cross-tab newer_progress', async () => {
  const { f, def } = hiddenContextFixture();

  // 1) Cross-tab newer_progress on hidden default-instance judge
  const tab1 = createGame(def, f.sdk, { seed: 'shared-seed' });
  const tab2 = createGame(def, { ...f.sdk, save: { get: () => undefined, keys: () => [], set: async () => {}, remove: async () => {} } }, { seed: 'shared-seed' });
  const tab2Result = await tab2.turn.run([{ step: 'resolve' }]);
  assert.equal(tab2Result.rows[0].status, 'applied');

  const tab1Result = await tab1.turn.run([{ step: 'resolve' }]);
  assert.equal(tab1Result.rows.at(-1).error, 'newer_progress');
  assert.equal(tab1.locked, 'newer_progress');

  // 2) NETWORK error on hidden context list must fail closed (not treated as absent):
  // - Before route verification (no restore yet), locks progress_unverified.
  // - On a verified route (after restore), 1.0.7 returns fail-closed retryable NETWORK without sending.
  const { f: fUnverified, def: defUnverified } = hiddenContextFixture();
  let unverifiedRuns = 0;
  fUnverified.sdk.context.list = async () => { throw Object.assign(new Error('offline'), { code: 'NETWORK' }); };
  fUnverified.sdk.context.run = async () => { unverifiedRuns += 1; return model(1); };
  const unverifiedGame = createGame(defUnverified, fUnverified.sdk, { seed: 'net-unverified' });
  const unverifiedRes = await unverifiedGame.turn.run([{ step: 'resolve' }]);
  assert.equal(unverifiedRes.rows.at(-1).error, 'progress_unverified');
  assert.equal(unverifiedGame.locked, 'progress_unverified');
  assert.equal(unverifiedRuns, 0);

  const { f: fNet, def: defNet } = hiddenContextFixture();
  let netRuns = 0;
  fNet.sdk.context.list = async () => { throw Object.assign(new Error('offline'), { code: 'NETWORK' }); };
  fNet.sdk.context.run = async () => { netRuns += 1; return model(1); };
  const netGame = createGame(defNet, fNet.sdk, { seed: 'net-fail' });
  assert.equal(await netGame.save.restore(), false);
  assert.equal(await netGame.save.historyAvailable(), null);
  const netRes = await netGame.turn.run([{ step: 'resolve' }]);
  assert.equal(netRes.rows.at(-1).error, 'NETWORK');
  assert.equal(netRes.rows.at(-1).status, 'stopped');
  assert.equal(netGame.locked, null);
  assert.equal(netGame.turn.retryable()?.error, 'NETWORK');
  assert.equal(netRuns, 0);
});

test('1.0.6: hidden context detects cross-tab newer_progress on checkpoint after restore and across distinct declared steps', async () => {
  // 1) Tab 1 restores a pre-paid checkpoint (statePosition truthy), Tab 2 completes a paid hidden judge turn,
  // Tab 1 tries save.checkpoint() -> must detect newer_progress and lock instead of overwriting
  const { f, def } = hiddenContextFixture({
    steps: {
      judgeA: { version: 1, channel: 'context', context: 'judge_a', tool: 'move', purpose: 'a',
        fallback: () => ({ name: 'move', args: { by: 1 } }) },
      judgeB: { version: 1, channel: 'context', context: 'judge_b', tool: 'move', purpose: 'b',
        fallback: () => ({ name: 'move', args: { by: 1 } }) },
    },
  });
  const seedTab = createGame(def, f.sdk, { seed: 'shared' });
  assert.equal((await seedTab.save.checkpoint()).ok, true);

  const tab1Store = new Map(structuredClone([...f.stored.entries()]));
  const tab1Sdk = {
    ...f.sdk,
    save: {
      get: (k) => structuredClone(tab1Store.get(k)),
      keys: () => [...tab1Store.keys()],
      set: async (k, v) => { tab1Store.set(k, structuredClone(v)); },
      remove: async (k) => { tab1Store.delete(k); },
    },
  };
  const tab1 = createGame(def, tab1Sdk, { seed: 'other' });
  assert.equal(await tab1.save.restore(), true);

  const tab2 = createGame(def, f.sdk, { seed: 'other' });
  assert.equal(await tab2.save.restore(), true);
  assert.equal((await tab2.turn.run([{ step: 'judgeB' }])).rows[0].status, 'applied');

  assert.equal(tab1.dispatch('move', { by: 5 }).ok, true);
  assert.equal((await tab1.save.checkpoint()).ok, false);
  assert.equal(tab1.locked, 'newer_progress');

  // 2) Tab 1 running a DIFFERENT declared step (judgeA) after Tab 2 paid judgeB -> newer_progress
  const tab1b = createGame(def, tab1Sdk, { seed: 'other' });
  assert.equal(await tab1b.save.restore(), true);
  const runOther = await tab1b.turn.run([{ step: 'judgeA' }]);
  assert.equal(runOther.rows.at(-1).error, 'newer_progress');
  assert.equal(tab1b.locked, 'newer_progress');
});

test('1.0.6: hidden dynamic-instance scopes stay isolated per conversation across switches', async () => {
  const { f, def, byScope, scopeId } = hiddenContextFixture({
    steps: {
      seat: { version: 1, channel: 'context', context: 'table_seat', tool: 'move', purpose: 'seat',
        fallback: () => ({ name: 'move', args: { by: 1 } }) },
    },
  });
  const listCalls = [];
  const origList = f.sdk.context.list;
  f.sdk.context.list = async (context, opts = {}) => {
    listCalls.push([f.transcript.id, context, opts.instance ?? '']);
    return origList(context, opts);
  };

  const game = createGame(def, f.sdk, { seed: 'conv-a' });
  assert.equal((await game.turn.run([{ step: 'seat', instance: 'seat-a1' }])).rows[0].status, 'applied');
  assert.equal(game.state.value, 2);

  // Switch to Conversation B (empty history)
  const missing = nextGameEvent(game, 'save:missing');
  f.transcript.id = 'conv-b';
  byScope.clear();
  f.emit('conversation:switch', { conversationId: 'conv-b' });
  await missing;
  assert.equal(game.save.startNew('conv-b-seed'), true);

  listCalls.length = 0;
  assert.equal((await game.turn.run([{ step: 'seat', instance: 'seat-b1' }])).rows[0].status, 'applied');
  assert.equal(game.locked, null);
  assert.equal(game.state.value, 2);
  // Conversation B must never probe Conversation A's dynamic seat-a1
  assert.equal(listCalls.some(([, , inst]) => inst === 'seat-a1'), false);
  assert.ok(byScope.has(scopeId('table_seat', 'seat-b1', 'card')));
});

test('1.0.6: historyAvailable() returns null (not false) on conversation switch during optional hidden CONTEXT_UNAVAILABLE', async () => {
  const { f, def } = hiddenContextFixture();
  const game = createGame(def, f.sdk, { seed: 'switch-race' });
  assert.equal(await game.save.restore(), false);

  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  f.sdk.context.list = async () => {
    started.resolve();
    await release.promise;
    throw Object.assign(new Error('Context unavailable'), { code: 'CONTEXT_UNAVAILABLE' });
  };

  const queried = game.save.historyAvailable();
  await started.promise;
  const missing = nextGameEvent(game, 'save:missing');
  f.transcript.id = 'conv-2';
  f.emit('conversation:switch', { conversationId: 'conv-2' });
  await missing;
  release.resolve();

  assert.equal(await queried, null);
});

test('1.0.6: hidden context pagination fails closed on page > 0 CONTEXT_UNAVAILABLE and handles turn.cancel on admitted vs unadmitted in-flight', async () => {
  const { f, def, byScope, scopeId, recordHidden } = hiddenContextFixture();

  // 1) Multi-page pagination (>100 entries): CONTEXT_UNAVAILABLE on page 2 (afterSeq > 0) must fail closed
  const key = scopeId('judge', '', 'card');
  const many = [];
  for (let i = 1; i <= 105; i++) {
    many.push({ role: 'assistant', seq: i, callId: `c-${i}`, status: 'complete', settled: true });
  }
  byScope.set(key, many);
  const origList = f.sdk.context.list;
  f.sdk.context.list = async (context, opts = {}) => {
    if ((opts.afterSeq ?? 0) > 0) {
      throw Object.assign(new Error('Mid-pagination gone'), { code: 'CONTEXT_UNAVAILABLE' });
    }
    return origList(context, opts);
  };
  const pageGame = createGame(def, f.sdk, { seed: 'page-fail' });
  const pageRes = await pageGame.turn.run([{ step: 'resolve' }]);
  assert.equal(pageRes.rows.at(-1).error, 'progress_unverified');
  assert.equal(pageGame.locked, 'progress_unverified');

  // 2) turn.cancel() on admitted in-flight hidden context retains pending (never discards admitted paid step)
  const { f: f2, def: def2, recordHidden: rec2 } = hiddenContextFixture();
  let calls2 = 0;
  f2.sdk.context.run = async (context, vars, opts = {}) => {
    calls2++;
    if (calls2 === 1) rec2(context, opts.instance ?? '', vars, { includeAssistant: false });
    throw Object.assign(new Error('network lost'), { code: 'NETWORK' });
  };
  const gAdmitted = createGame(def2, f2.sdk, { seed: 'cancel-admitted' });
  const unk = await gAdmitted.turn.run([{ step: 'resolve' }]);
  assert.equal(unk.rows[0].status, 'unknown');
  assert.equal(gAdmitted.turn.pending()?.state, 'in-flight');
  await gAdmitted.turn.cancel({ discardPending: true });
  // Admitted hidden step must NOT be discarded
  assert.equal(gAdmitted.turn.pending()?.state, 'in-flight');

  // 3) turn.cancel() on unadmitted in-flight hidden context cleanly discards pending
  const { f: f3, def: def3 } = hiddenContextFixture();
  f3.sdk.context.run = async () => { throw Object.assign(new Error('network lost before admit'), { code: 'NETWORK' }); };
  const gUnadmitted = createGame(def3, f3.sdk, { seed: 'cancel-unadmitted' });
  const unk3 = await gUnadmitted.turn.run([{ step: 'resolve' }]);
  assert.equal(unk3.rows[0].status, 'unknown');
  assert.equal(gUnadmitted.turn.pending()?.state, 'in-flight');
  await gUnadmitted.turn.cancel({ discardPending: true });
  assert.equal(gUnadmitted.turn.pending(), null);
});

test('1.0.6: restore() and turn.run() are mutually exclusive (107259 boot race regression)', { timeout: 3000 }, async () => {
  const { f, def } = hiddenContextFixture();
  // Seed a saved game (value=4) in storage
  const seedGame = createGame(def, f.sdk, { seed: 'race-seed' });
  assert.equal((await seedGame.turn.run([{ step: 'resolve' }, { step: 'resolve' }])).rows.length, 2);
  assert.equal(seedGame.state.value, 4);
  f.emit('dispose');

  // Reopen with a slow archive.list() so initial restore() stays in-flight (107259 timing)
  const releaseArchive = Promise.withResolvers();
  const origArchive = f.sdk.archive.list;
  let holdArchive = true;
  f.sdk.archive.list = async () => {
    if (holdArchive) {
      holdArchive = false;
      await releaseArchive.promise;
    }
    return origArchive();
  };
  const runsBefore = f.calls.filter(([k]) => k === 'run').length;

  const reopened = createGame(def, f.sdk, { seed: 'fresh-boot' });
  let dispatchedInRestoreEvent = false;
  reopened.on('state:change', (ev) => {
    if (ev.reason === 'restore' && !dispatchedInRestoreEvent) {
      dispatchedInRestoreEvent = true;
      assert.equal(reopened.dispatch('move', { by: 1 }).ok, true);
    }
  });
  const restorePromise = reopened.save.restore();

  // While restore() is in-flight, turn.run / turn.plan / ai.narrate / dispatch / checkpoint must all be refused
  await assert.rejects(
    reopened.turn.run([{ step: 'resolve' }]),
    (err) => err?.code === 'BUSY',
  );
  await assert.rejects(
    reopened.turn.plan([{ step: 'resolve' }]),
    (err) => err?.code === 'BUSY',
  );
  await assert.rejects(
    reopened.ai.narrate('narrator', {}),
    (err) => err?.code === 'BUSY',
  );
  assert.equal(reopened.dispatch('move', { by: 1 }).ok, false);
  assert.equal((await reopened.save.checkpoint()).ok, false);
  assert.equal(f.calls.filter(([k]) => k === 'run').length, runsBefore);

  // Completing restore() adopts the saved state (value=4), allows synchronous state:change dispatch (+1 -> 5), and unblocks
  releaseArchive.resolve();
  assert.equal(await restorePromise, true);
  assert.equal(dispatchedInRestoreEvent, true);
  assert.equal(reopened.state.value, 5);
  assert.equal(reopened.dispatch('move', { by: 1 }).ok, true);
  assert.equal(reopened.state.value, 6);
});

test('1.0.6: restore() called during an active turn.run() returns false without overwriting state, and startNew() / second restore() preserve mutex', { timeout: 3000 }, async () => {
  const { f, def, recordHidden } = hiddenContextFixture();
  const game = createGame(def, f.sdk, { seed: 'busy-restore' });
  assert.equal(game.dispatch('move', { by: 3 }).ok, true);
  assert.equal((await game.save.checkpoint()).ok, true);
  assert.equal(game.dispatch('move', { by: 1 }).ok, true);

  // Pause context.run mid-turn so runtime.busy === true
  const runStarted = Promise.withResolvers();
  const releaseRun = Promise.withResolvers();
  f.sdk.context.run = async (context, vars, opts = {}) => {
    runStarted.resolve();
    await releaseRun.promise;
    const callId = recordHidden(context, opts.instance ?? '', vars);
    return { status: 'complete', text: 'ok', charged: 1, settled: true, callId, toolCall: { valid: true, name: 'move', args: { by: 2 } } };
  };

  const turnPromise = game.turn.run([{ step: 'resolve' }]);
  await runStarted.promise;

  // Calling restore() while turn.run() is active must return false and not touch state
  assert.equal(await game.save.restore(), false);
  releaseRun.resolve();
  const turnResult = await turnPromise;
  assert.equal(turnResult.rows[0].status, 'applied');
  assert.equal(game.state.value, 6);

  // Overlapping restore #1 and restore #2: #1 exiting must not clear restoring while #2 is still in-flight
  const r1Gate = Promise.withResolvers();
  const r2Gate = Promise.withResolvers();
  const origArchive = f.sdk.archive.list;
  let archiveCall = 0;
  f.sdk.archive.list = async () => {
    archiveCall++;
    if (archiveCall === 1) await r1Gate.promise;
    else if (archiveCall === 2) await r2Gate.promise;
    return origArchive();
  };
  const restore1 = game.save.restore();
  const restore2 = game.save.restore();
  r1Gate.resolve();
  assert.equal(await restore1, false);
  // #2 is still in-flight -> turn.run must STILL be rejected with BUSY
  await assert.rejects(game.turn.run([{ step: 'resolve' }]), (err) => err?.code === 'BUSY');
  r2Gate.resolve();
  assert.equal(await restore2, true);
  assert.equal(game.state.value, 6);

  // Since 1.9.9 startNew() is refused while a slow restore() is still reading: the save it would
  // start over may be about to come. Once it is read, a new game starts as before.
  const releaseSlow = Promise.withResolvers();
  let hold = true;
  f.sdk.archive.list = async () => {
    if (hold) {
      hold = false;
      await releaseSlow.promise;
    }
    return origArchive();
  };
  const slowRestore = game.save.restore();
  assert.equal(game.save.startNew('fresh-seed'), false);
  assert.equal(game.state.value, 6);
  releaseSlow.resolve();
  assert.equal(await slowRestore, true);
  assert.equal(game.state.value, 6);
  assert.equal(game.save.startNew('fresh-seed'), true);
  assert.equal(game.dispatch('move', { by: 9 }).ok, true);
  assert.equal(game.state.value, 9);
});
