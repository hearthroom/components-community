import assert from 'node:assert/strict';
import { completeMainReply, definition, fixture, model, nextGameEvent, planSteps, tool } from './fixture.mjs';

function failNextHistoryRead(fixture, failures = 1) {
  const list = fixture.sdk.context.list;
  fixture.sdk.context.list = async () => {
    if (--failures === 0) fixture.sdk.context.list = list;
    throw Object.assign(new Error('History read failed'), { code: 'NETWORK' });
  };
}

function registerCases(check, { createGame, hashState }) {
  check('batch-denial-reopen', 'confirmed batch denial clears the paid intent and requires fresh player confirmation', async () => {
    const f = fixture();
    const open = f.sdk.batch.open;
    f.sdk.batch.open = async () => { throw Object.assign(new Error('Insufficient credits'), { code: 'INSUFFICIENT' }); };
    const game = createGame(definition(), f.sdk);
    const steps = [];
    game.on('turn:step', row => steps.push(row));
    const denied = await game.turn.plan(planSteps);
    await assert.rejects(game.turn.run(denied, { maxCharge: 3 }), { code: 'INSUFFICIENT' });
    assert.deepEqual(steps.map(({ status, charged, error }) => ({ status, charged, error })),
      [{ status: 'stopped', charged: 0, error: 'INSUFFICIENT' }]);
    assert.equal(f.stored.has('hg-pending'), false);
    f.sdk.batch.open = open;
    const reopened = createGame(definition(), f.sdk);
    assert.equal(await reopened.turn.resume(), null);
    assert.equal(f.calls.some(([kind]) => kind === 'open' || kind === 'run'), false);
    await reopened.turn.run(await reopened.turn.plan(planSteps), { maxCharge: 3 });
    assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 1);
  });

  check('context-denial-reopen', 'a context admission denial is never sent again after step progress fails to save', async () => {
    const f = fixture();
    const write = f.sdk.save.set;
    const run = f.sdk.context.run;
    f.sdk.save.set = async (key, value) => {
      if (key === 'hg-pending' && value.offset === 1) throw new Error('Progress write interrupted');
      await write(key, value);
    };
    let rejectedCalls = 0;
    f.sdk.context.run = async () => {
      rejectedCalls++;
      throw Object.assign(new Error('Insufficient credits'), { code: 'INSUFFICIENT' });
    };
    const game = createGame(definition(), f.sdk);
    await assert.rejects(game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 }), /Progress write interrupted/);
    assert.equal(rejectedCalls, 1);
    f.sdk.save.set = write;
    f.sdk.context.run = run;
    const reopened = createGame(definition(), f.sdk);
    assert.equal(await reopened.turn.resume(), null);
    assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 0);
    await reopened.turn.run(await reopened.turn.plan(planSteps), { maxCharge: 3 });
    assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 1);
  });

  check('two-preloaded-pages', 'two preloaded copies can recover the admitted context without sending the following main step', async () => {
    const first = fixture();
    const def = definition();
    const game = createGame(def, first.sdk, { mainReplyTimeoutMs: 5 });
    let callId;
    first.sdk.context.run = async (_, vars) => {
      callId ??= first.admit(vars);
      return { ...model(), callId, settled: false };
    };
    const priced = await game.turn.plan([...planSteps, { step: 'main' }]);
    assert.equal((await game.turn.run(priced, { maxCharge: 12 })).rows[0].status, 'unknown');
    const originalKey = first.stored.get('hg-pending').inFlight.key;
    const other = fixture({ stored: structuredClone(first.stored), transcript: first.transcript });
    const recoveredKeys = [];
    const sends = [];
    for (const tab of [first, other]) {
      tab.sdk.context.run = async (_, __, options) => { recoveredKeys.push(options.idempotencyKey); return { ...model(), callId }; };
      tab.sdk.message.send = async text => { sends.push(text); };
      const reopened = createGame(def, tab.sdk, { mainReplyTimeoutMs: 5 });
      const result = await reopened.turn.resume({ manual: true });
      assert.equal(reopened.state.value, 2);
      assert.deepEqual(result.rows.map(row => row.status), ['applied', 'stopped']);
      assert.equal(result.rows[1].error, 'confirmation_required');
    }
    assert.deepEqual(recoveredKeys, [originalKey, originalKey]);
    assert.deepEqual(sends, []);
  });

  check('two-pages-late-admission', 'a reopened page checks for late admission after fencing the batch before it saves a stopped turn', async () => {
    const f = fixture();
    const def = definition();
    const original = createGame(def, f.sdk);
    let announceAttempt;
    let releaseAttempt;
    const started = new Promise(resolve => { announceAttempt = resolve; });
    const admitted = new Promise(resolve => { releaseAttempt = resolve; });
    let callId;
    let originalKey;
    f.sdk.context.run = async (_, vars, options) => {
      originalKey = options.idempotencyKey;
      announceAttempt();
      await admitted;
      callId = f.admit(vars);
      return { ...model(), callId };
    };
    const running = original.turn.run(await original.turn.plan(planSteps), { maxCharge: 3 });
    await started;
    const next = fixture({ stored: structuredClone(f.stored), transcript: f.transcript });
    const write = next.sdk.save.set;
    next.sdk.save.set = async (key, value) => { await write(key, value); f.stored.set(key, structuredClone(value)); };
    next.sdk.batch.close = async () => { releaseAttempt(); await running; };
    const keys = [];
    next.sdk.context.run = async (_, __, options) => { keys.push(options.idempotencyKey); return { ...model(), callId }; };
    try {
      const resumed = createGame(def, next.sdk);
      assert.equal((await resumed.turn.resume({ manual: true })).rows.at(-1).status, 'applied');
      assert.deepEqual(keys, [originalKey]);
      const another = createGame(def, f.sdk);
      assert.equal(await another.save.restore(), true);
      assert.equal(another.state.value, 2);
    } finally {
      releaseAttempt();
      await running;
    }
  });

  check('later-paid-admission', 'late evidence of a later paid step prevents a stale recovery from overwriting its checkpoint', async () => {
    const live = fixture();
    const def = definition();
    const original = createGame(def, live.sdk);
    let announceFirst;
    let finishFirst;
    const started = new Promise(resolve => { announceFirst = resolve; });
    const firstReady = new Promise(resolve => { finishFirst = resolve; });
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
    const write = stale.sdk.save.set;
    stale.sdk.save.set = async (key, value) => { await write(key, value); live.stored.set(key, structuredClone(value)); };
    let earlyClose = false;
    stale.sdk.batch.close = async () => { earlyClose = true; };
    stale.sdk.context.run = async (_, __, options) => {
      assert.equal(options.idempotencyKey, stale.stored.get('hg-pending').inFlight.key);
      finishFirst();
      await running;
      return { ...model(), callId: firstCall };
    };
    const recovering = createGame(def, stale.sdk);
    try {
      const result = await recovering.turn.resume({ manual: true });
      assert.equal(result.rows.at(-1).status, 'unknown');
      assert.equal(result.rows.at(-1).error, 'newer_progress');
      const reopened = createGame(def, live.sdk);
      assert.equal(await reopened.save.restore(), true);
      assert.equal(reopened.state.value, 4);
      assert.equal(earlyClose, true);
    } finally {
      finishFirst();
      await running;
    }
  });

  check('newer-checkpoint', 'preloaded resume and cancel preserve a newer paid checkpoint across turns and executions', async t => {
    for (const mode of ['same-turn', 'next-turn', 'different-execution', 'next-main']) {
      for (const repair of [0, 1]) await t.test(`${mode}, ${repair} repairs`, async () => {
        const live = fixture();
        const def = definition();
        def.steps.resolve.repair = repair;
        const current = createGame(def, live.sdk);
        let old;
        let firstCall;
        let firstKey;
        live.sdk.context.run = async (_, vars, options) => {
          const callId = live.admit(vars);
          if (!old) {
            old = fixture({ stored: structuredClone(live.stored), transcript: live.transcript });
            firstCall = callId;
            firstKey = options.idempotencyKey;
          }
          return { ...model(), callId };
        };
        const play = async (game, steps) => game.turn.run(await game.turn.plan(steps), { maxCharge: 12 });
        await play(current, mode === 'same-turn' ? [...planSteps, ...planSteps] : planSteps);
        if (mode === 'next-turn') await play(current, planSteps);
        if (mode === 'next-main') {
          live.sdk.message.send = async text => completeMainReply(live, 'new-main', model().toolCall, text);
          await play(current, [{ step: 'main' }]);
        }
        if (mode === 'different-execution') {
          const reopened = createGame(def, live.sdk);
          assert.equal(await reopened.save.restore(), true);
          await play(reopened, planSteps);
          const [first, second] = live.transcript.contexts.map(entry => entry.vars.hg.execution);
          assert.notEqual(first, second);
        }
        const readProgress = async () => {
          const fresh = createGame(def, live.sdk);
          assert.equal(await fresh.save.restore(), true);
          return fresh.state.value;
        };
        assert.equal(await readProgress(), 4);
        const write = old.sdk.save.set;
        old.sdk.save.set = async (key, value) => { await write(key, value); live.stored.set(key, structuredClone(value)); };
        let replays = 0;
        old.sdk.context.run = async (_, __, { idempotencyKey }) => {
          assert.equal(idempotencyKey, firstKey);
          replays++;
          return { ...model(), callId: firstCall };
        };
        const stale = createGame(def, old.sdk);
        if (repair === 0) await stale.save.restore();
        const result = await stale.turn.resume({ manual: true });
        assert.equal(await readProgress(), 4, 'resume must preserve 4');
        const manual = await stale.turn.resume({ manual: true });
        const attention = nextGameEvent(stale, 'turn:needs-attention');
        await stale.turn.cancel();
        assert.equal(await readProgress(), 4, 'cancel must preserve 4');
        assert.equal(result.rows.at(-1).error, 'newer_progress');
        assert.equal(manual.rows.at(-1).error, 'newer_progress');
        assert.equal((await attention).error, 'newer_progress');
        assert.deepEqual(old.writes, []);
        assert.equal(replays, 0);
      });
    }
  });

  check('cancel-without-history', 'cancel during recovery preserves the newer checkpoint when history is unavailable', async t => {
    for (const outcome of ['unsettled', 'network-error']) {
      for (const failures of [0, 1, 2]) await t.test(`${outcome}, failed reads=${failures}`, async () => {
        const live = fixture();
        const def = definition();
        def.steps.resolve.repair = 0;
        const original = createGame(def, live.sdk);
        let cached;
        let firstCall;
        let firstKey;
        live.sdk.context.run = async (_, vars, { idempotencyKey }) => {
          const callId = live.admit(vars);
          if (!cached) {
            firstCall = callId;
            firstKey = idempotencyKey;
            cached = fixture({ stored: structuredClone(live.stored), transcript: live.transcript });
          }
          return { ...model(), callId };
        };
        const play = () => original.turn.plan(planSteps).then(priced => original.turn.run(priced, { maxCharge: 3 }));
        const restored = async () => {
          const reader = createGame(def, live.sdk);
          assert.equal(await reader.save.restore(), true);
          return reader.state.value;
        };
        await play();
        const stale = createGame(def, cached.sdk);
        const write = cached.sdk.save.set;
        cached.sdk.save.set = async (key, value) => {
          await write(key, value);
          live.stored.set(key, structuredClone(value));
        };
        let lookups = 0;
        cached.sdk.context.run = async (_, __, { idempotencyKey, signal }) => {
          assert.equal(idempotencyKey, firstKey);
          lookups++;
          await play();
          assert.equal(await restored(), 4);
          if (failures) failNextHistoryRead(cached, failures);
          await stale.turn.cancel();
          assert.equal(signal.aborted, true);
          if (outcome === 'network-error') throw Object.assign(new Error('Connection lost'), { code: 'NETWORK' });
          return { ...model(), callId: firstCall, settled: false };
        };
        const result = await stale.turn.resume({ manual: true });
        assert.equal(await restored(), 4);
        assert.deepEqual(cached.writes, []);
        assert.equal(lookups, 1);
        assert.equal(result.rows.at(-1).status, 'unknown');
        // The check could not read the history: the step stays unknown. A call the server did not
        // answer says so (NETWORK, 1.2.2); one that answered without settling cannot be confirmed.
        const unconfirmed = outcome === 'network-error' ? 'NETWORK' : 'confirmation_unavailable';
        assert.equal(result.rows.at(-1).error, failures === 2 ? unconfirmed : 'newer_progress');
        assert.equal(stale.locked, failures === 2 ? null : 'newer_progress');
        if (failures === 2) assert.equal(stale.turn.pending()?.state, 'in-flight');
      });
    }
  });

  check('same-key-settles-during-recovery', 'a terminal result on the original page prevents a stale refusal or cancellation write', async t => {
    for (const outcome of ['PAUSED', 'RATE_LIMITED', 'cancel']) await t.test(outcome, async () => {
      const live = fixture();
      const def = definition();
      let notifyStarted;
      let finish;
      let callId;
      let key;
      const started = new Promise(resolve => { notifyStarted = resolve; });
      const hold = new Promise(resolve => { finish = resolve; });
      live.sdk.context.run = async (_, vars, options) => {
        callId = live.admit(vars);
        key = options.idempotencyKey;
        const assistant = { role: 'assistant', seq: 2, callId, status: 'streaming', settled: false };
        live.transcript.contexts.push(assistant);
        notifyStarted();
        await hold;
        Object.assign(assistant, { status: 'complete', settled: true });
        return { ...model(), callId };
      };
      const original = createGame(def, live.sdk);
      const running = original.turn.run(await original.turn.plan(planSteps), { maxCharge: 6 });
      await started;
      const cached = fixture({ stored: structuredClone(live.stored), transcript: live.transcript });
      const stale = createGame(def, cached.sdk);
      const write = cached.sdk.save.set;
      cached.sdk.save.set = async (storageKey, value) => {
        await write(storageKey, value);
        live.stored.set(storageKey, structuredClone(value));
      };
      const restored = async () => {
        const reader = createGame(def, live.sdk);
        assert.equal(await reader.save.restore(), true);
        return reader.state.value;
      };
      cached.sdk.context.run = async (_, __, options) => {
        assert.equal(options.idempotencyKey, key);
        finish();
        await running;
        assert.equal(await restored(), 2);
        if (outcome === 'cancel') {
          await stale.turn.cancel();
          return { ...model(), callId, settled: false };
        }
        failNextHistoryRead(cached);
        throw Object.assign(new Error(outcome), { code: outcome, retryAfter: 7 });
      };
      try {
        const result = await stale.turn.resume({ manual: true });
        assert.equal(await restored(), 2);
        assert.deepEqual(cached.writes, []);
        assert.equal(result.rows.at(-1).status, 'unknown');
        cached.sdk.context.run = async () => { throw Object.assign(new Error('Still refused'), { code: 'PAUSED' }); };
        await stale.turn.cancel();
        await stale.turn.resume({ manual: true });
        await stale.turn.resume();
        assert.equal((await stale.save.checkpoint()).ok, false);
        assert.deepEqual(cached.writes, []);
        assert.equal(await restored(), 2);
      } finally {
        finish();
        await running;
      }
    });
  });

  check('refused-recovery-reopens-locally', 'reopen stays local even if a refusal cannot be recorded', async t => {
    for (const scenario of ['settled-before', 'settles-during', 'one-failed-read', 'two-failed-reads']) {
      await t.test(scenario, async () => {
        const f = fixture();
        const def = definition();
        const original = createGame(def, f.sdk);
        let callId;
        f.sdk.context.run = async (_, vars) => {
          callId ??= f.admit(vars);
          return { ...model(), callId, settled: false };
        };
        await original.turn.run(await original.turn.plan(planSteps), { maxCharge: 6 });
        const settle = () => f.transcript.contexts.push({ role: 'assistant', seq: 2, callId, status: 'complete', settled: true });
        if (scenario === 'settled-before') settle();
        const key = f.stored.get('hg-pending').inFlight.key;
        const checked = [];
        f.sdk.context.run = async (_, __, { idempotencyKey }) => {
          checked.push(idempotencyKey);
          if (checked.length === 1) {
            if (scenario === 'settles-during') settle();
            if (scenario === 'one-failed-read') failNextHistoryRead(f);
            if (scenario === 'two-failed-reads') failNextHistoryRead(f, 2);
            throw Object.assign(new Error('Paused'), { code: 'PAUSED', data: { retryAfter: 7 } });
          }
          return { ...model(), callId };
        };
        const refused = await createGame(def, f.sdk).turn.resume({ manual: true });
        assert.equal(refused.rows.at(-1).error, 'PAUSED');
        assert.equal(refused.rows.at(-1).retryAfter, 7);
        const reopened = createGame(def, f.sdk);
        assert.equal(await reopened.save.restore(), true);
        const automatic = await reopened.turn.resume();
        assert.deepEqual(checked, [key]);
        assert.equal(automatic.rows.at(-1).status, 'unknown');
        assert.equal(reopened.state.value, 0);
        const recovered = await reopened.turn.resume({ manual: true });
        assert.deepEqual(checked, [key, key]);
        assert.equal(recovered.rows.at(-1).status, 'applied');
        assert.equal(reopened.state.value, 2);
        assert.equal(f.calls.filter(([kind]) => kind === 'open').length, 1);
      });
    }
  });

  check('sticky-lock', 'a page locked by newer paid progress stays locked across conversation switches and restores', async () => {
    const old = fixture();
    const def = definition();
    const original = createGame(def, old.sdk);
    old.sdk.context.run = async (_, vars) => ({ ...model(), settled: false, callId: old.admit(vars) });
    await original.turn.run(await original.turn.plan(planSteps), { maxCharge: 6 });
    const pending = old.stored.get('hg-pending');
    const next = fixture();
    const progressed = createGame(def, next.sdk);
    next.sdk.context.run = async (_, vars) => ({ ...model(), callId: next.admit(vars) });
    await progressed.turn.run(await progressed.turn.plan(planSteps), { maxCharge: 6 });
    const nextVars = next.transcript.contexts[0].vars;
    assert.notEqual(nextVars.hg.operation, pending.inFlight.key);
    old.admit(nextVars);
    const page = createGame(def, old.sdk);
    assert.equal(page.locked, null);
    assert.equal((await page.turn.resume({ manual: true })).rows.at(-1).error, 'newer_progress');
    assert.equal(page.locked, 'newer_progress');
    const missing = [];
    page.on('save:missing', event => missing.push(event));
    const callsBefore = old.calls.length;

    const other = fixture({ transcript: { id: 'other', messages: [], contexts: [], revision: '1' } });
    const author = createGame(def, other.sdk);
    assert.equal(author.dispatch(tool, { by: 10 }).ok, true);
    assert.equal((await author.save.checkpoint()).ok, true);
    old.stored.clear();
    for (const [key, value] of other.stored) old.stored.set(key, structuredClone(value));
    old.transcript.id = 'other';
    old.transcript.contexts = [];
    old.emit('conversation:switch', { conversationId: 'other' });
    assert.equal(await page.save.restore(), false);
    old.emit('back');
    assert.equal(page.locked, 'newer_progress');
    assert.equal(page.save.startNew(), false);
    assert.equal(await page.save.import(author.save.export()), false);
    assert.equal(page.dispatch(tool, { by: 1 }).ok, false);
    assert.deepEqual(await page.save.checkpoint(), { ok: false, reason: 'denied' });
    const cached = await page.turn.resume();
    assert.equal(cached.rows.at(-1).error, 'newer_progress');
    assert.deepEqual(await page.turn.resume({ manual: true }), cached);
    await page.turn.cancel();
    assert.deepEqual(missing, []);
    assert.equal(old.calls.length, callsBefore);
    assert.equal(old.writes.length, 1);

    const reloaded = createGame(def, old.sdk);
    assert.equal(reloaded.locked, null);
    assert.equal(await reloaded.save.restore(), true);
    assert.equal(reloaded.state.value, 10);
    assert.equal(reloaded.dispatch(tool, { by: 1 }).ok, true);
  });

  check('manual-original-key', 'a refusal during reconciliation blocks automatic reopen and allows an explicit same-key check', async () => {
    const f = fixture();
    const def = definition();
    const game = createGame(def, f.sdk);
    let callId;
    f.sdk.context.run = async (_, vars) => {
      callId ??= f.admit(vars);
      return { ...model(), callId, settled: false };
    };
    await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
    const key = f.stored.get('hg-pending').inFlight.key;
    const recoveredKeys = [];
    f.sdk.context.run = async (_, __, options) => {
      recoveredKeys.push(options.idempotencyKey);
      if (recoveredKeys.length === 1) throw Object.assign(new Error('Paused'), { code: 'PAUSED', retryAfter: 5 });
      if (recoveredKeys.length === 2) throw Object.assign(new Error('Busy'), { code: 'BUSY' });
      return { ...model(), callId };
    };
    const denied = await createGame(def, f.sdk).turn.resume({ manual: true });
    assert.equal(denied.rows.at(-1).retryAfter, 5);
    for (let page = 0; page < 2; page++) {
      const reopened = createGame(def, f.sdk);
      await reopened.save.restore();
      const result = await reopened.turn.resume();
      assert.equal(result.rows.at(-1).status, 'unknown');
      assert.equal(result.rows.at(-1).retryAfter, 5);
      assert.equal(reopened.state.value, 0);
    }
    assert.deepEqual(recoveredKeys, [key]);
    const player = createGame(def, f.sdk);
    const recorded = f.transcript.contexts.splice(0);
    assert.equal((await player.turn.resume({ manual: true })).rows.at(-1).status, 'unknown');
    assert.deepEqual(recoveredKeys, [key]);
    f.transcript.contexts.push(...recorded);
    const refused = await player.turn.resume({ manual: true });
    assert.equal(refused.rows.at(-1).error, 'BUSY');
    assert.equal(refused.rows.at(-1).retryAfter, undefined);
    assert.equal((await player.turn.resume()).rows.at(-1).error, 'BUSY');
    assert.deepEqual(recoveredKeys, [key, key]);
    const result = await player.turn.resume({ manual: true });
    assert.equal(result.rows.at(-1).status, 'applied');
    assert.equal(player.state.value, 2);
    assert.deepEqual(recoveredKeys, [key, key, key]);
  });

  check('explicit-refusal-reopen', 'explicit context admission refusals never trigger a second send or a send after reopen', async () => {
    for (const refusal of ['BUSY', 'LIMIT_REACHED', 'CONFLICT', 'PAUSED', 'RATE_LIMITED']) {
      const f = fixture();
      const game = createGame(definition(), f.sdk);
      let attempts = 0;
      f.sdk.context.run = async () => {
        if (++attempts === 1) throw Object.assign(new Error('Request rejected'), { code: refusal, data: { retryAfter: 1.2 } });
        return model();
      };
      const result = await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
      assert.equal(result.rows[0].error, refusal);
      assert.equal(result.rows[0].retryAfter, ['PAUSED', 'RATE_LIMITED'].includes(refusal) ? 2 : undefined);
      const reopened = createGame(definition(), f.sdk);
      await reopened.turn.resume();
      assert.equal(attempts, 1, refusal);
      assert.equal(reopened.state.value, 0);
      assert.equal(reopened.turn.pending(), null);
      const confirmed = await reopened.turn.plan(planSteps);
      await reopened.turn.run(confirmed, { maxCharge: confirmed.maxCharge });
      assert.equal(attempts, 2, refusal);
    }
  });

  check('live-refused-retry-with-later-admission', 'a live same-key retry cannot write over a later admitted operation', async t => {
    for (const transient of [false, true]) await t.test(`failed read=${transient}`, async () => {
      const f = fixture();
      const game = createGame(definition(), f.sdk);
      const keys = [];
      let previousWrites;
      f.sdk.context.run = async (_, vars, { idempotencyKey }) => {
        keys.push(idempotencyKey);
        if (keys.length === 1) {
          f.admit(vars);
          throw Object.assign(new Error('Connection lost'), { code: 'NETWORK' });
        }
        const later = structuredClone(vars);
        later.hg.operation += ':later';
        f.admit(later);
        previousWrites = f.writes.length;
        if (transient) failNextHistoryRead(f);
        throw Object.assign(new Error('Paused'), { code: 'PAUSED' });
      };
      const result = await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 6 });
      assert.equal(result.rows.at(-1).error, 'newer_progress');
      assert.equal(result.charged, null);
      assert.equal(game.locked, 'newer_progress');
      assert.equal(f.writes.length, previousWrites);
      assert.equal(f.stored.get('hg-pending').completed, undefined);
      assert.equal(keys.length, 2);
      assert.equal(new Set(keys).size, 1);
    });
  });

  check('intervening-admission-in-one-scope', 'the last admission cannot hide a different paid step between pages', async () => {
    const def = definition();
    const first = fixture();
    const earlierPage = fixture({ transcript: first.transcript });
    const stores = new Map();
    for (const page of [first, earlierPage]) {
      const write = page.sdk.save.set;
      page.sdk.save.set = async (key, value) => { await write(key, value); stores.set(key, structuredClone(value)); };
    }
    let notifyWaiting;
    let allowAdmission;
    const waiting = new Promise(resolve => { notifyWaiting = resolve; });
    const late = new Promise(resolve => { allowAdmission = resolve; });
    const settle = (page, vars, by) => {
      const callId = page.admit(vars);
      page.transcript.contexts.push({ role: 'assistant', seq: page.transcript.contexts.at(-1).seq + 1,
        callId, status: 'complete', settled: true });
      return { ...model(by), callId };
    };
    first.sdk.context.run = async (_, vars) => {
      notifyWaiting();
      await late;
      return settle(first, vars, 5);
    };
    earlierPage.sdk.context.run = async (_, vars) => settle(earlierPage, vars, 2);
    const submit = async page => {
      const game = createGame(def, page.sdk);
      return game.turn.run(await game.turn.plan(planSteps), { maxCharge: 6 });
    };
    const running = submit(first);
    await waiting;
    try {
      assert.equal((await submit(earlierPage)).rows.at(-1).status, 'applied');
      allowAdmission();
      assert.equal((await running).rows.at(-1).error, 'newer_progress');
      const reader = createGame(def, fixture({ stored: stores, transcript: first.transcript }).sdk);
      assert.equal(await reader.save.restore(), true);
      assert.equal(reader.state.value, 2);
      assert.equal(first.writes.length, 1);
    } finally {
      allowAdmission();
      await running;
    }
  });

  check('truncated-paid-anchor', 'a local restore with an unavailable paid anchor cannot write or start a new paid step', async () => {
    const f = fixture();
    const def = definition();
    const initial = createGame(def, f.sdk);
    let runs = 0;
    f.sdk.context.run = async (_, vars) => {
      runs++;
      return { ...model(), callId: f.admit(vars) };
    };
    await initial.turn.run(await initial.turn.plan(planSteps), { maxCharge: 6 });
    f.transcript.contexts.length = 0;
    const reopened = createGame(def, f.sdk);
    assert.equal(await reopened.save.restore(), true);
    assert.equal(reopened.state.value, 2);
    const written = f.writes.length;
    const result = await reopened.turn.run(await reopened.turn.plan(planSteps), { maxCharge: 6 });
    assert.equal(result.rows.at(-1).error, 'progress_unverified');
    assert.equal(reopened.locked, 'progress_unverified');
    assert.equal(reopened.turn.pending(), null);
    assert.equal(reopened.dispatch(tool, { by: 1 }).ok, false);
    const checkpointPage = createGame(def, f.sdk);
    assert.equal(await checkpointPage.save.restore(), true);
    const attention = nextGameEvent(checkpointPage, 'turn:needs-attention');
    assert.deepEqual(await checkpointPage.save.checkpoint(), { ok: false, reason: 'denied' });
    assert.equal((await attention).error, 'progress_unverified');
    assert.equal(checkpointPage.locked, 'progress_unverified');
    assert.equal(f.writes.length, written);
    assert.equal(f.calls.filter(([kind]) => kind === 'open').length, 1);
    assert.equal(runs, 1);
  });

  check('cross-conversation-writes', 'a new turn preserves every known paid conversation in the shared journal', async t => {
    for (const settled of [true, false]) {
      for (const firstWrite of ['turn', 'checkpoint']) await t.test(`settled=${settled}, ${firstWrite}`, async () => {
        const def = definition();
        const live = fixture();
        const original = createGame(def, live.sdk);
        const started = Promise.withResolvers();
        const finish = Promise.withResolvers();
        let key;
        live.sdk.context.run = async (_, vars, options) => {
          key = options.idempotencyKey;
          const callId = live.admit(vars);
          const terminal = { seq: 2, role: 'assistant', callId, status: 'streaming', settled: false };
          live.transcript.contexts.push(terminal);
          started.resolve();
          await finish.promise;
          Object.assign(terminal, { status: 'complete', settled: true });
          return { ...model(), callId };
        };
        const running = original.turn.run(await original.turn.plan(planSteps), { maxCharge: 6 });
        await started.promise;
        const cached = fixture({ stored: structuredClone(live.stored), transcript: { ...live.transcript } });
        const page = createGame(def, cached.sdk);
        const read = async transcript => {
          const reader = createGame(def, fixture({ stored: structuredClone(live.stored), transcript }).sdk);
          const restored = await reader.save.restore();
          return { restored, state: reader.state.value, pending: reader.turn.pending()?.state ?? null };
        };
        const expected = { restored: true, state: settled ? 2 : 0, pending: settled ? null : 'in-flight' };
        cached.sdk.context.run = async (_, __, options) => {
          assert.equal(options.idempotencyKey, key);
          if (settled) {
            finish.resolve();
            await running;
          }
          throw Object.assign(new Error('Rate limited'), { code: 'RATE_LIMITED' });
        };
        try {
          assert.equal(await page.save.restore(), true);
          assert.equal((await page.turn.resume({ manual: true })).rows.at(-1).error, 'RATE_LIMITED');
          const checked = nextGameEvent(page, 'save:missing');
          cached.transcript.id = 'other';
          cached.transcript.contexts = [];
          cached.emit('conversation:switch', { conversationId: 'other' });
          await checked;
          assert.equal(page.save.startNew('other-seed'), true);
          const writes = cached.writes.length;
          const write = cached.sdk.save.set;
          const remove = cached.sdk.save.remove;
          const observed = [];
          let submits = 0;
          for (const [method, fn] of [['set', write], ['remove', remove]]) {
            cached.sdk.save[method] = async (storageKey, value) => {
              await fn(storageKey, value);
              if (method === 'set') live.stored.set(storageKey, structuredClone(value));
              else live.stored.delete(storageKey);
              observed.push({ original: await read(live.transcript), other: await read(cached.transcript), submits });
            };
          }
          cached.sdk.context.run = async (_, vars) => {
            submits++;
            const callId = cached.admit(vars);
            return { ...model(5), callId };
          };
          if (firstWrite === 'checkpoint') {
            assert.equal((await page.save.checkpoint()).ok, !settled);
          } else {
            const result = await page.turn.run(await page.turn.plan(planSteps), { maxCharge: 6 });
            assert.equal(result.rows.at(-1).status, settled ? 'unknown' : 'applied');
            assert.equal(submits, settled ? 0 : 1);
            assert.equal(cached.calls.filter(([method]) => method === 'open').length, settled ? 0 : 1);
          }
          if (!settled && firstWrite === 'turn') assert.equal((await page.save.checkpoint()).ok, true);
          for (const item of observed) {
            assert.deepEqual(item.original, expected);
            if (item.submits === 0) assert.equal(item.other.state, 0);
          }
          assert.deepEqual(await read(live.transcript), expected);
          if (settled) {
            assert.equal(page.locked, 'newer_progress');
            assert.equal(cached.writes.length, writes);
          } else {
            assert.equal((await read(cached.transcript)).state, firstWrite === 'turn' ? 5 : 0);
          }
        } finally {
          finish.resolve();
          await running;
        }
      });
    }
  });

  check('cross-conversation-main-progress', 'an observed main reply protects its conversation during another write', async () => {
    const live = fixture();
    const def = definition();
    const started = Promise.withResolvers();
    const finish = Promise.withResolvers();
    live.sdk.message.send = async text => {
      started.resolve();
      await finish.promise;
      completeMainReply(live, 'main-answer', model().toolCall, text);
    };
    const original = createGame(def, live.sdk);
    const main = await original.turn.plan([{ step: 'main' }]);
    const running = original.turn.run(main, { maxCharge: 6 });
    await started.promise;
    const cached = fixture({ stored: structuredClone(live.stored), transcript: { ...live.transcript } });
    const write = cached.sdk.save.set;
    cached.sdk.save.set = async (key, value) => { await write(key, value); live.stored.set(key, structuredClone(value)); };
    finish.resolve();
    assert.equal((await running).rows.at(-1).status, 'applied');
    const page = createGame(def, cached.sdk);
    assert.equal(await page.save.restore(), true);
    assert.equal(page.state.value, 0);
    const missing = nextGameEvent(page, 'save:missing');
    cached.transcript.id = 'other';
    cached.transcript.messages = [];
    cached.transcript.contexts = [];
    cached.emit('conversation:switch', { conversationId: 'other' });
    await missing;
    assert.equal(page.save.startNew(), true);
    const result = await page.turn.run(await page.turn.plan(planSteps), { maxCharge: 6 });
    assert.equal(result.rows.at(-1).error, 'newer_progress');
    assert.deepEqual(cached.writes, []);
    assert.equal(cached.calls.some(([kind]) => kind === 'open' || kind === 'run'), false);
    const reader = createGame(def, live.sdk);
    assert.equal(await reader.save.restore(), true);
    assert.equal(reader.state.value, 2);
    assert.equal(reader.turn.pending(), null);
  });

  check('paid-snapshot-capacity', 'snapshot capacity preserves paid saves without a stale-progress lock', async () => {
    const f = fixture();
    const def = definition();
    const game = createGame(def, f.sdk);
    f.sdk.context.run = async (_, vars) => ({ ...model(), callId: f.admit(vars) });
    f.sdk.message.send = async text => completeMainReply(f, 'capacity-main', model().toolCall, text);
    for (const number of [1, 2, 3, 4]) {
      if (number > 1) {
        const missing = nextGameEvent(game, 'save:missing');
        f.transcript.id = 'conversation-' + number;
        f.transcript.contexts = [];
        f.transcript.messages = [];
        f.transcript.revision = '1';
        f.emit('conversation:switch', { conversationId: f.transcript.id });
        await missing;
        assert.equal(game.save.startNew(), true);
      }
      const steps = number === 1 ? [{ step: 'main' }] : planSteps;
      const result = await game.turn.run(await game.turn.plan(steps), { maxCharge: 6 });
      assert.equal(result.rows.at(-1).status, 'applied');
      if (number < 4) {
        assert.equal((await game.save.checkpoint()).ok, true);
      } else {
        const previous = structuredClone(f.stored);
        const writes = f.writes.length;
        const notice = nextGameEvent(game, 'save:over-budget');
        assert.deepEqual(await game.save.checkpoint(), { ok: false, reason: 'over-budget' });
        assert.ok((await notice).bytes > 0);
        assert.deepEqual(f.stored, previous);
        assert.equal(f.writes.length, writes);
        assert.equal(game.locked, null);
      }
    }
  });

  check('known-conversation-missing-from-bundle', 'a missing cached conversation cannot erase a known paid journal', async () => {
    const live = fixture();
    const def = definition();
    const original = createGame(def, live.sdk);
    live.sdk.context.run = async (_, vars) => ({ ...model(), callId: live.admit(vars) });
    await original.turn.run(await original.turn.plan(planSteps), { maxCharge: 6 });
    const cached = fixture({ transcript: { ...live.transcript } });
    const page = createGame(def, cached.sdk);
    // The authoritative receipt can be observed even without a local journal.
    assert.equal(await page.turn.resume({ manual: true }), null);
    const missing = nextGameEvent(page, 'save:missing');
    cached.transcript.id = 'other';
    cached.transcript.contexts = [];
    cached.emit('conversation:switch', { conversationId: 'other' });
    await missing;
    assert.equal(page.save.startNew(), true);
    const result = await page.turn.run(await page.turn.plan(planSteps), { maxCharge: 6 });
    assert.equal(result.rows.at(-1).error, 'newer_progress');
    assert.equal(page.locked, 'newer_progress');
    assert.deepEqual(cached.writes, []);
    assert.equal(cached.calls.some(([kind]) => kind === 'open' || kind === 'run'), false);
  });

  check('stale-checkpoint-lock', 'a rejected stale checkpoint reports newer paid progress and locks the page', async () => {
    const live = fixture();
    const def = definition();
    const original = createGame(def, live.sdk);
    live.sdk.context.run = async (_, vars) => ({ ...model(), callId: live.admit(vars) });
    const submit = async () => original.turn.run(await original.turn.plan(planSteps), { maxCharge: 6 });
    await submit();
    const cached = fixture({ stored: structuredClone(live.stored), transcript: { ...live.transcript } });
    const page = createGame(def, cached.sdk);
    assert.equal(await page.save.restore(), true);
    await submit();
    assert.equal(page.dispatch(tool, { by: 7 }).ok, true);
    const attention = nextGameEvent(page, 'turn:needs-attention');
    assert.deepEqual(await page.save.checkpoint(), { ok: false, reason: 'denied' });
    assert.equal((await attention).error, 'newer_progress');
    assert.equal(page.locked, 'newer_progress');
    assert.deepEqual(cached.writes, []);
    cached.emit('back');
    assert.equal(await page.save.restore(), false);
    assert.equal(page.save.startNew(), false);
    const fresh = createGame(def, live.sdk);
    assert.equal(await fresh.save.restore(), true);
    assert.equal(fresh.state.value, 4);
  });

  check('known-duplicate-receipt', 'a conflicting call identity stays unresolved without querying the original key', async () => {
    const f = fixture();
    const def = definition();
    const page = createGame(def, f.sdk);
    let callId;
    f.sdk.context.run = async (_, vars) => {
      callId ??= f.admit(vars);
      return { ...model(), settled: false, callId };
    };
    await page.turn.run(await page.turn.plan(planSteps), { maxCharge: 6 });
    const original = f.transcript.contexts[0];
    f.transcript.contexts.push({ ...original, seq: 2, callId: 'conflicting-receipt' });
    const old = createGame(def, f.sdk);
    let calls = 0;
    f.sdk.context.run = async () => { calls++; return { ...model(), callId: original.callId }; };
    assert.equal((await old.turn.resume({ manual: true })).rows.at(-1).status, 'unknown');
    f.transcript.contexts.pop();
    assert.equal((await old.turn.resume({ manual: true })).rows.at(-1).status, 'unknown');
    assert.equal(calls, 0);
    const reopened = createGame(def, f.sdk);
    assert.equal((await reopened.turn.resume({ manual: true })).rows.at(-1).status, 'applied');
    assert.equal(calls, 1);
  });

  check('separate-context-receipts', 'a settled SDK response stays settled when another context is saved', async () => {
    const f = fixture();
    const def = definition();
    def.steps.followup = { ...def.steps.resolve, context: 'other' };
    const scopes = new Map();
    f.sdk.context.instances = async () => [...scopes.keys()].map(context => ({ context, instance: '', source: 'card' }));
    f.sdk.context.list = async context => ({ entries: structuredClone(scopes.get(context) ?? []), nextAfterSeq: 0 });
    f.sdk.context.run = async (context, vars) => {
      const callId = context + '-receipt';
      scopes.set(context, [{ role: 'user', seq: 1, callId, vars: structuredClone(vars) }]);
      return { ...model(), callId };
    };
    const page = createGame(def, f.sdk);
    for (const step of ['resolve', 'followup']) {
      const result = await page.turn.run(await page.turn.plan([{ step }]), { maxCharge: 6 });
      assert.deepEqual(result.rows.map(row => row.status), ['applied']);
    }
    assert.equal(page.locked, null);
    const reader = createGame(def, f.sdk);
    assert.equal(await reader.save.restore(), true);
    assert.equal(reader.state.value, 4);
  });

  check('paid-progress-sequences', 'shuffled recovery, rejection and navigation cannot decrease known paid progress', async t => {
    for (let seed = 1; seed <= 16; seed++) await t.test(`seed ${seed}`, async () => {
      const live = fixture();
      const def = definition();
      const original = createGame(def, live.sdk);
      let seedState = seed;
      const random = limit => {
        seedState = (Math.imul(seedState, 1664525) + 1013904223) >>> 0;
        return (seedState >>> 16) % limit;
      };
      let notifyStarted;
      let finish;
      let firstKey;
      let firstCall;
      const started = new Promise(resolve => { notifyStarted = resolve; });
      const hold = new Promise(resolve => { finish = resolve; });
      live.sdk.context.run = async (_, vars, options) => {
        const callId = live.admit(vars);
        const terminal = { seq: live.transcript.contexts.at(-1).seq + 1,
          role: 'assistant', callId, status: 'streaming', settled: false };
        live.transcript.contexts.push(terminal);
        if (!firstKey) {
          firstKey = options.idempotencyKey;
          firstCall = callId;
          notifyStarted();
          await hold;
        }
        Object.assign(terminal, { status: 'complete', settled: true });
        return { ...model(), callId };
      };
      const submit = () => original.turn.plan(planSteps).then(priced => original.turn.run(priced, { maxCharge: 6 }));
      const running = submit();
      await started;
      let requests = 0;
      // In a chat without a save the page looks once, read-only, at what was played there.
      let elsewhere = false;
      let attempts = 0;
      const cached = fixture({ stored: structuredClone(live.stored), transcript: { ...live.transcript } });
      const write = cached.sdk.save.set;
      cached.sdk.save.set = async (key, value) => {
        await write(key, value);
        live.stored.set(key, structuredClone(value));
      };
      const remove = cached.sdk.save.remove;
      cached.sdk.save.remove = async key => { await remove(key); live.stored.delete(key); };
      for (const method of ['instances', 'list']) {
        const call = cached.sdk.context[method];
        cached.sdk.context[method] = (...args) => { if (!elsewhere) requests++; return call(...args); };
      }
      cached.sdk.context.run = async (_, __, { idempotencyKey }) => {
        attempts++;
        requests++;
        assert.equal(idempotencyKey, firstKey);
        if (random(3) === 0) return { ...model(), callId: firstCall };
        if (random(2)) failNextHistoryRead(cached, 1 + random(2));
        throw Object.assign(new Error('Paused'), { code: 'PAUSED' });
      };
      let page = createGame(def, cached.sdk);
      try {
        if (random(2)) {
          const before = requests;
          await page.save.restore();
          await page.turn.resume();
          assert.equal(requests, before);
        }
        finish();
        await running;
        const moreProgress = random(2);
        if (moreProgress) await submit();
        const floor = moreProgress ? 4 : 2;
        const actions = ['cancel', 'manual', 'open', 'checkpoint', 'switch', 'manual', 'open'];
        while (actions.length) {
          const [action] = actions.splice(random(actions.length), 1);
          if (action === 'cancel') await page.turn.cancel();
          if (action === 'manual') await page.turn.resume({ manual: true });
          if (action === 'checkpoint') await page.save.checkpoint();
          if (action === 'open' || action === 'switch') {
            const before = requests;
            if (action === 'switch') {
              const missing = nextGameEvent(page, 'save:missing');
              elsewhere = true;
              cached.transcript.id = 'other';
              cached.emit('conversation:switch', { conversationId: 'other' });
              if (page.locked === null) { await missing; await page.save.earlier(); }
              elsewhere = false;
              cached.transcript.id = 'opaque';
              cached.emit('conversation:switch', { conversationId: 'opaque' });
            }
            page = createGame(def, cached.sdk);
            await page.save.restore();
            await page.turn.resume();
            assert.equal(requests, before, `${action} triggered Context`);
          }
          const reader = createGame(def, live.sdk);
          assert.equal(await reader.save.restore(), true);
          assert.equal(reader.state.value, floor, `${action} changed the highest saved paid state`);
        }
        assert.equal(cached.calls.filter(([kind]) => kind === 'open').length, 0);
        if (moreProgress) assert.equal(attempts, 0);
      } finally {
        finish();
        await running;
      }
    });
  });

  check('stable-conversation-identity', 'archive failure and recovery preserve the original conversation and same-key lookup', async t => {
    for (const initiallyOffline of [false, true]) {
      for (const settled of [false, true]) await t.test(`offline first=${initiallyOffline}, settled=${settled}`, async () => {
        const f = fixture();
        const def = definition();
        const original = createGame(def, f.sdk);
        const archive = f.sdk.archive.list;
        let callId;
        const keys = [];
        f.sdk.context.run = async (_, vars, opts) => {
          keys.push(opts.idempotencyKey);
          callId ??= f.admit(vars);
          return { ...model(), callId, settled };
        };
        assert.equal(await original.save.restore(), false);
        if (initiallyOffline) f.sdk.archive.list = async () => { throw Object.assign(new Error('Timeout'), { code: 'NETWORK' }); };
        const result = await original.turn.run(await original.turn.plan(planSteps), { maxCharge: 6 });
        assert.equal(result.rows.at(-1).status, settled ? 'applied' : 'unknown');
        const saved = f.stored.get('hg-pending');
        assert.equal(saved.position.conversation, 'opaque');
        assert.equal(saved.position.historyKey, 'history-opaque');
        f.sdk.archive.list = initiallyOffline ? archive : async () => { throw Object.assign(new Error('Timeout'), { code: 'NETWORK' }); };
        let contextReads = 0;
        const list = f.sdk.context.list;
        f.sdk.context.list = (...args) => { contextReads++; return list(...args); };
        const reopened = createGame(def, f.sdk);
        assert.equal(await reopened.save.restore(), true);
        assert.equal(reopened.state.value, settled ? 2 : 0);
        assert.equal((await reopened.turn.resume())?.rows.at(-1).status ?? null, settled ? null : 'unknown');
        assert.equal(await reopened.save.historyAvailable(), null);
        assert.equal(contextReads, 0);
        if (!settled) {
          const originalKey = keys.at(-1);
          const before = keys.length;
          f.sdk.context.run = async (_, __, opts) => {
            keys.push(opts.idempotencyKey);
            return { ...model(), callId };
          };
          assert.equal((await reopened.turn.resume({ manual: true })).rows.at(-1).status, 'applied');
          assert.deepEqual(keys.slice(before), [originalKey]);
          f.sdk.archive.list = archive;
          const reader = createGame(def, f.sdk);
          assert.equal(await reader.save.restore(), true);
          assert.equal(reader.state.value, 2);
        }
      });
    }
  });

  check('legacy-conversation-identity', 'a history-key journal keeps its pinned route when archives become available', async () => {
    const f = fixture();
    const archive = f.sdk.archive;
    delete f.sdk.archive;
    const def = definition();
    const original = createGame(def, f.sdk);
    let callId;
    f.sdk.context.run = async (_, vars) => {
      callId ??= f.admit(vars);
      return { ...model(), callId, settled: false };
    };
    await original.turn.run(await original.turn.plan(planSteps), { maxCharge: 6 });
    const saved = f.stored.get('hg-pending');
    assert.equal(saved.position.conversation, 'history-opaque');
    const key = saved.inFlight.key;

    f.sdk.archive = archive;
    const restored = createGame(def, f.sdk);
    assert.equal(await restored.save.restore(), true);
    assert.equal(restored.turn.pending()?.state, 'in-flight');
    f.sdk.context.run = async (_, __, opts) => {
      assert.equal(opts.idempotencyKey, key);
      return { ...model(), callId };
    };
    assert.equal((await restored.turn.resume({ manual: true })).rows.at(-1).status, 'applied');
    assert.equal(f.stored.get('hg-pending').position.conversation, 'history-opaque');
    assert.equal(f.stored.get('hg-pending').position.archiveId, 'opaque');
    const read = createGame(def, f.sdk);
    const history = f.sdk.history.list;
    f.sdk.history.list = async () => { throw new Error('History timeout'); };
    f.sdk.archive.list = async () => ({ items: [{ id: 'opaque', isCurrent: true, messageCount: 0 }] });
    const before = structuredClone(f.stored);
    assert.equal(await read.save.restore(), false);
    assert.equal(await read.save.historyAvailable(), null);
    assert.equal(read.save.startNew(), false);
    assert.deepEqual(f.stored, before);
    f.sdk.history.list = history;
    assert.equal(await read.save.restore(), true);
    assert.equal(read.state.value, 2);
  });

  check('unknown-or-conflicting-identity', 'without a trustworthy identity no slot probe, paid send or write is allowed', async () => {
    const f = fixture();
    const def = definition();
    const archive = f.sdk.archive.list;
    f.sdk.archive.list = async () => { throw Object.assign(new Error('Timeout'), { code: 'NETWORK' }); };
    const unknown = createGame(def, f.sdk);
    assert.equal(await unknown.save.restore(), false);
    assert.equal(await unknown.save.historyAvailable(), null);
    const result = await unknown.turn.run(await unknown.turn.plan(planSteps), { maxCharge: 6 });
    assert.equal(result.rows.at(-1).error, 'progress_unverified');
    assert.deepEqual(f.writes, []);
    assert.equal(f.calls.some(([kind]) => kind === 'open' || kind === 'run'), false);

    f.sdk.archive.list = archive;
    const original = createGame(def, f.sdk);
    assert.equal((await original.save.checkpoint()).ok, true);
    const snapshot = structuredClone(f.stored);
    f.sdk.archive.list = async () => ({ items: [{ id: 'unrelated', isCurrent: true }] });
    const conflict = createGame(def, f.sdk);
    assert.equal(await conflict.save.restore(), false);
    assert.equal(await conflict.save.historyAvailable(), null);
    assert.equal(conflict.save.startNew(), false);
    assert.deepEqual(await conflict.save.checkpoint(), { ok: false, reason: 'denied' });
    assert.deepEqual(f.stored, snapshot);
  });

  check('identity-during-switch', 'a switch without an ID cannot combine new history with the previous archive', async () => {
    const f = fixture();
    const def = definition();
    const page = createGame(def, f.sdk);
    assert.equal(page.dispatch(tool, { by: 4 }).ok, true);
    assert.equal((await page.save.checkpoint()).ok, true);
    const initial = structuredClone(f.stored);
    const archive = f.sdk.archive.list;
    f.transcript.id = 'other';
    f.sdk.archive.list = async () => ({ items: [{ id: 'opaque', isCurrent: true }] });
    const missing = nextGameEvent(page, 'save:missing');
    f.emit('conversation:switch', {});
    f.emit('conversation:switch', {});
    await missing;
    assert.equal(await page.save.historyAvailable(), null);
    assert.equal(page.save.startNew(), false);
    assert.deepEqual(await page.save.checkpoint(), { ok: false, reason: 'denied' });
    assert.deepEqual(f.stored, initial);

    f.sdk.archive.list = archive;
    assert.equal(await page.save.restore(), false);
    assert.equal(await page.save.historyAvailable(), false);
    assert.equal(page.save.startNew(), true);
    assert.equal((await page.save.checkpoint()).ok, true);
    const otherSnapshot = f.stored.get('hg-meta').entries.at(-1);
    assert.equal(otherSnapshot.conversation, 'other');
    assert.equal(otherSnapshot.position.historyKey, 'history-other');
  });

  check('empty-archive-during-switch', 'an unidentified switch cannot reopen the previous empty archive', async () => {
    const f = fixture();
    const def = definition();
    let archiveId = 'opaque';
    f.sdk.archive.list = async () => ({ items: [{ id: archiveId, isCurrent: true, messageCount: 0 }] });
    f.sdk.history.list = async () => { throw new Error('History not yet available'); };
    const page = createGame(def, f.sdk);
    await page.save.restore();
    assert.equal(page.dispatch(tool, { by: 4 }).ok, true);
    assert.equal((await page.save.checkpoint()).ok, true);
    const initial = structuredClone(f.stored);
    const missing = nextGameEvent(page, 'save:missing');
    f.emit('conversation:switch', {});
    await missing;
    assert.equal(page.dispatch(tool, { by: 7 }).ok, false);
    assert.equal((await page.save.checkpoint()).ok, false);
    assert.deepEqual(f.stored, initial);

    archiveId = 'other';
    assert.equal(await page.save.restore(), false);
    assert.equal(page.save.startNew(), true);
    assert.equal((await page.save.checkpoint()).ok, true);
    const other = f.stored.get('hg-meta').entries.at(-1);
    assert.equal(other.conversation, 'other');
    archiveId = 'opaque';
    const original = createGame(def, f.sdk);
    assert.equal(await original.save.restore(), true);
    assert.equal(original.state.value, 4);
  });

  check('previous-history-during-switch', 'a new archive cannot bind to the previous conversation history', async () => {
    const f = fixture();
    const archive = f.sdk.archive;
    delete f.sdk.archive;
    const def = definition();
    const page = createGame(def, f.sdk);
    assert.equal(page.dispatch(tool, { by: 4 }).ok, true);
    assert.equal((await page.save.checkpoint()).ok, true);
    const initial = structuredClone(f.stored);
    f.sdk.archive = archive;
    f.transcript.id = 'other';
    const current = f.sdk.history.list;
    f.sdk.history.list = async () => ({ conversationKey: 'history-opaque', revision: '1', complete: true, items: [] });
    const missing = nextGameEvent(page, 'save:missing');
    f.emit('conversation:switch', { conversationId: 'other' });
    await missing;
    assert.equal(await page.save.historyAvailable(), null);
    assert.equal(page.save.startNew(), false);
    assert.equal(page.dispatch(tool, { by: 1 }).ok, false);
    assert.deepEqual(f.stored, initial);
    f.sdk.history.list = current;
    assert.equal(await page.save.restore(), false);
    assert.equal(await page.save.historyAvailable(), false);
    assert.equal(page.save.startNew(), true);
  });

  check('late-history-after-empty-switch', 'an empty archive does not clear the previous conversation history check', async () => {
    const f = fixture();
    const archive = f.sdk.archive;
    const history = f.sdk.history.list;
    delete f.sdk.archive;
    const page = createGame(definition(), f.sdk);
    assert.equal(page.dispatch(tool, { by: 4 }).ok, true);
    assert.equal((await page.save.checkpoint()).ok, true);
    const initial = structuredClone(f.stored);

    f.transcript.id = 'other';
    f.sdk.archive = { async list() { return { items: [{ id: 'other', isCurrent: true, messageCount: 0 }] }; } };
    f.sdk.history.list = async () => { throw new Error('History not yet ready'); };
    const missing = nextGameEvent(page, 'save:missing');
    f.emit('conversation:switch', { conversationId: 'other' });
    await missing;
    assert.equal(page.save.startNew('other-seed'), false);
    assert.equal(page.state.value, 4);
    assert.equal(await page.save.historyAvailable(), null);

    f.sdk.history.list = async () => ({ conversationKey: 'history-opaque', revision: '1', complete: true, items: [] });
    assert.equal(await page.save.restore(), false);
    assert.equal(page.state.value, 4);
    assert.equal(page.dispatch(tool, { by: 8 }).ok, false);
    assert.equal((await page.save.checkpoint()).ok, false);
    assert.deepEqual(f.stored, initial);
    assert.equal(f.calls.some(([kind]) => kind === 'open' || kind === 'run'), false);

    f.sdk.archive = archive;
    f.sdk.history.list = history;
    assert.equal(await page.save.restore(), false);
    assert.equal(page.save.startNew('other-seed'), true);
    assert.equal((await page.save.checkpoint()).ok, true);
  });

  check('unbound-local-save-in-empty-archive', 'an empty archive cannot replace an unbound local save when history fails', async t => {
    for (const storage of ['unsettled journal', 'snapshot', 'legacy snapshot index']) {
      await t.test(storage, async () => {
        const f = fixture();
        delete f.sdk.archive;
        const def = definition();
        const original = createGame(def, f.sdk);
        assert.equal(original.dispatch(tool, { by: 3 }).ok, true);
        const isPending = storage === 'unsettled journal';
        if (isPending) {
          let callId;
          f.sdk.context.run = async (_, vars) => {
            callId ??= f.admit(vars);
            return { ...model(), callId, settled: false };
          };
          const result = await original.turn.run(await original.turn.plan(planSteps), { maxCharge: 6 });
          assert.equal(result.rows.at(-1).status, 'unknown');
        } else {
          assert.equal((await original.save.checkpoint()).ok, true);
          if (storage === 'legacy snapshot index') {
            const index = f.stored.get('hg-meta');
            for (const entry of index.entries) delete entry.position;
            f.stored.set('hg-meta', index);
          }
        }
        const before = structuredClone(f.stored);
        const writes = f.writes.length;
        f.sdk.archive = { async list() { return { items: [{ id: 'opaque', isCurrent: true, messageCount: 0 }] }; } };
        const history = f.sdk.history.list;
        f.sdk.history.list = async () => { throw new Error('History timeout'); };
        const reopened = createGame(def, f.sdk);
        assert.equal(await reopened.save.restore(), false);
        assert.equal(await reopened.save.historyAvailable(), null);
        assert.equal(reopened.save.startNew(), false);
        assert.equal(reopened.dispatch(tool, { by: 6 }).ok, false);
        assert.deepEqual(await reopened.save.checkpoint(), { ok: false, reason: 'denied' });
        assert.deepEqual(f.stored, before);
        assert.equal(f.writes.length, writes);
        f.sdk.history.list = history;
        assert.equal(await reopened.save.restore(), true);
        assert.equal(reopened.state.value, 3);
        assert.equal(reopened.turn.pending()?.state, isPending ? 'in-flight' : undefined);
      });
    }
  });

  check('unreadable-local-save-in-empty-archive', 'incomplete storage is not proof that a conversation has no local save', async t => {
    for (const key of ['hg-pending', 'hg-meta', 'hg-0']) await t.test(key, async () => {
      const f = fixture();
      f.sdk.save.keys = () => [key];
      if (key === 'hg-0') f.stored.set(key, 'orphaned checkpoint chunk');
      f.sdk.archive.list = async () => ({ items: [{ id: 'opaque', isCurrent: true, messageCount: 0 }] });
      f.sdk.history.list = async () => { throw new Error('History timeout'); };
      const page = createGame(definition(), f.sdk);
      assert.equal(await page.save.restore(), false);
      assert.equal(await page.save.historyAvailable(), null);
      assert.equal(page.save.startNew(), false);
      assert.equal(page.dispatch(tool, { by: 6 }).ok, false);
      assert.deepEqual(await page.save.checkpoint(), { ok: false, reason: 'denied' });
      assert.deepEqual(f.writes, []);
    });
  });

  check('invalid-checkpoint-binding', 'an unreadable checkpoint or invalid archive alias cannot prove an empty slot', async t => {
    for (const corrupt of ['missing chunk', 'bad checksum', 'invalid alias']) await t.test(corrupt, async () => {
      const f = fixture();
      if (corrupt === 'invalid alias') {
        delete f.sdk.archive;
      } else {
        f.sdk.archive.list = async () => ({ items: [{ id: 'opaque', isCurrent: true, messageCount: 0 }] });
        f.sdk.history.list = async () => { throw new Error('History unavailable'); };
      }
      const def = definition();
      const original = createGame(def, f.sdk);
      assert.equal(original.dispatch(tool, { by: 3 }).ok, true);
      assert.equal((await original.save.checkpoint()).ok, true);
      const index = f.stored.get('hg-meta');
      const saved = index.entries.at(-1);
      if (corrupt === 'missing chunk') f.stored.delete(saved.keys[0]);
      if (corrupt === 'bad checksum') {
        const checkpoint = JSON.parse(f.stored.get(saved.keys[0]));
        checkpoint.machine.state.value = 7;
        f.stored.set(saved.keys[0], JSON.stringify(checkpoint));
      }
      if (corrupt === 'invalid alias') {
        saved.position.archiveId = 17;
        f.stored.set('hg-meta', index);
      }
      f.sdk.archive = { async list() { return { items: [{ id: 'opaque', isCurrent: true, messageCount: 0 }] }; } };
      f.sdk.history.list = async () => { throw new Error('History timeout'); };
      const before = structuredClone(f.stored);
      const reopened = createGame(def, f.sdk);
      assert.equal(await reopened.save.restore(), false);
      assert.equal(await reopened.save.historyAvailable(), null);
      assert.equal(reopened.save.startNew(), false);
      assert.equal(reopened.dispatch(tool, { by: 6 }).ok, false);
      assert.deepEqual(await reopened.save.checkpoint(), { ok: false, reason: 'denied' });
      assert.deepEqual(f.stored, before);
    });
  });

  check('verified-other-archive', 'an empty archive can start when the saved conversation is verified to be different', async () => {
    const f = fixture();
    const def = definition();
    const original = createGame(def, f.sdk);
    assert.equal(original.dispatch(tool, { by: 3 }).ok, true);
    assert.equal((await original.save.checkpoint()).ok, true);
    const archive = f.sdk.archive.list;
    const history = f.sdk.history.list;
    f.sdk.archive.list = async () => ({ items: [{ id: 'new-archive', isCurrent: true, messageCount: 0 }] });
    f.sdk.history.list = async () => { throw new Error('History timeout'); };
    const page = createGame(def, f.sdk);
    assert.equal(await page.save.restore(), false);
    assert.equal(page.save.startNew(), true);
    assert.equal(page.dispatch(tool, { by: 6 }).ok, true);
    assert.equal((await page.save.checkpoint()).ok, true);
    f.sdk.archive.list = archive;
    f.sdk.history.list = history;
    const reader = createGame(def, f.sdk);
    assert.equal(await reader.save.restore(), true);
    assert.equal(reader.state.value, 3);
  });

  check('unidentified-local-save', 'an identity timeout cannot turn a saved conversation into an empty board', async () => {
    const f = fixture();
    delete f.sdk.archive;
    const def = definition();
    const original = createGame(def, f.sdk);
    assert.equal(original.dispatch(tool, { by: 3 }).ok, true);
    assert.equal((await original.save.checkpoint()).ok, true);
    const before = structuredClone(f.stored);
    const list = f.sdk.history.list;
    f.sdk.history.list = async () => { throw new Error('History timeout'); };
    const reopened = createGame(def, f.sdk);
    assert.equal(await reopened.save.restore(), false);
    assert.equal(await reopened.save.historyAvailable(), null);
    assert.equal(reopened.save.startNew(), false);
    assert.equal(reopened.dispatch(tool, { by: 10 }).ok, false);
    assert.equal((await reopened.save.checkpoint()).ok, false);
    assert.deepEqual(f.stored, before);
    f.sdk.history.list = list;
    assert.equal(await reopened.save.restore(), true);
    assert.equal(reopened.state.value, 3);
  });

  check('local-missing-hint', 'a late subscriber learns that the local save no longer matches this conversation', async () => {
    const f = fixture();
    const def = definition();
    f.transcript.messages = [{ id: 'before', role: 'user', complete: true, replyTo: null }];
    const original = createGame(def, f.sdk);
    assert.equal((await original.save.checkpoint()).ok, true);
    f.transcript.messages = [];
    let contextReads = 0;
    f.sdk.context.instances = async () => { contextReads++; return []; };
    const reopened = createGame(def, f.sdk);
    assert.equal(await reopened.save.restore(), false);
    const events = [];
    reopened.on('save:missing', event => events.push(event));
    await Promise.resolve();
    assert.deepEqual(events, [{ type: 'save:missing', localSlotMismatch: true }]);
    assert.equal(await reopened.save.historyAvailable(), null);
    assert.equal(contextReads, 0);
  });

  check('nonempty-or-invalid-local-slot', 'an old conversation key or invalid local data is not an empty history-probe slot', async () => {
    const f = fixture();
    const def = definition();
    const original = createGame(def, f.sdk);
    await original.turn.run(await original.turn.plan(planSteps), { maxCharge: 6 });
    const journal = f.stored.get('hg-pending');
    journal.position.historyKey = 'before-rewind';
    f.stored.set('hg-pending', journal);
    let reads = 0;
    f.sdk.context.instances = async () => { reads++; return []; };
    const reopened = createGame(def, f.sdk);
    const missing = nextGameEvent(reopened, 'save:missing');
    assert.equal(await reopened.save.restore(), false);
    assert.equal((await missing).localSlotMismatch, true);
    assert.equal(await reopened.save.historyAvailable(), null);
    f.stored.set('hg-pending', 'invalid-local-journal');
    assert.equal(await reopened.save.restore(), false);
    assert.equal(await reopened.save.historyAvailable(), null);
    assert.equal(reads, 0);
  });

  check('read-only-history-trace', 'history discovery for an empty slot is read-only and discards late results', async () => {
    const f = fixture();
    const def = definition();
    const game = createGame(def, f.sdk);
    // A call as a page sends it: with the moves made before it, here none.
    const paidMarker = { hg: { execution: 'trace', operation: 'hg:' + def.id + ':trace:1:0:0', base: { kind: 'initial', seed: 'trace', g: 0 }, from: 1, through: 0, commands: [] } };
    f.transcript.contexts = [{ seq: 1, callId: 'assistant-only', role: 'assistant', vars: paidMarker }];
    const requests = [];
    for (const method of ['instances', 'list', 'run']) {
      const call = f.sdk.context[method];
      f.sdk.context[method] = (...args) => { requests.push(method); return call(...args); };
    }
    const before = game.state;
    assert.equal(await game.save.restore(), false);
    assert.equal(await game.turn.resume(), null);
    // No save here: the page looks once at what was played in the chat, and sends nothing.
    assert.ok(requests.every(method => method !== 'run'));
    assert.equal(await game.save.historyAvailable(), false);
    const callId = f.admit(paidMarker);
    // Still being answered: what it brings is not known yet.
    assert.equal(await game.save.historyAvailable(), null);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.at(-1).seq + 1, callId, ...model() });
    assert.equal(await game.save.historyAvailable(), true);
    const list = f.sdk.context.list;
    f.sdk.context.list = async () => { throw new Error('History unavailable'); };
    assert.equal(await game.save.historyAvailable(), null);
    const started = Promise.withResolvers();
    const release = Promise.withResolvers();
    f.sdk.context.list = async (...args) => {
      started.resolve();
      await release.promise;
      return list(...args);
    };
    const queried = game.save.historyAvailable();
    await started.promise;
    const missing = nextGameEvent(game, 'save:missing');
    f.transcript.id = 'other';
    f.emit('conversation:switch', { conversationId: 'other' });
    await missing;
    release.resolve();
    assert.equal(await queried, null);
    assert.deepEqual(game.state, before);
    assert.equal(game.turn.pending(), null);
    assert.deepEqual(f.writes, []);
    assert.ok(requests.every(method => method !== 'run'));
  });

  check('open-is-local', 'opening and restoring a page makes zero Context requests', async () => {
    const f = fixture();
    const def = definition();
    const live = createGame(def, f.sdk);
    let key;
    let callId;
    f.sdk.context.run = async (_, vars, options) => {
      key = options.idempotencyKey;
      callId ??= f.admit(vars);
      return { ...model(), callId, settled: false };
    };
    await live.turn.run(await live.turn.plan(planSteps), { maxCharge: 6 });
    const refs = [];
    for (const method of ['instances', 'list', 'run']) {
      const fn = f.sdk.context[method];
      f.sdk.context[method] = (...args) => {
        refs.push([method, args[2]?.idempotencyKey]);
        return fn(...args);
      };
    }
    const reopened = createGame(def, f.sdk);
    assert.equal(await reopened.save.restore(), true);
    assert.equal((await reopened.turn.resume()).rows.at(-1).status, 'unknown');
    assert.deepEqual(refs, []);
    f.sdk.context.run = async (_, __, options) => {
      refs.push(['run', options.idempotencyKey]);
      return { ...model(), callId };
    };
    assert.equal((await reopened.turn.resume({ manual: true })).rows.at(-1).status, 'applied');
    assert.deepEqual(refs.filter(([kind]) => kind === 'run'), [['run', key]]);
  });

  check('deterministic-replay', 'two real core replays match each other and the original state hash', async () => {
    const def = definition();
    const seed = 'conformance-replay';
    const game = createGame(def, {}, { seed });
    assert.equal(game.dispatch('move', { by: 3 }, { source: 'player' }).ok, true);
    assert.equal(game.dispatch('roll', {}, { source: 'model' }).ok, true);
    assert.equal(game.dispatch('move', { by: -1 }, { source: 'system' }).ok, true);
    assert.equal(game.log().length, 3);
    const log = structuredClone(game.log());
    const first = createGame(def, {}, { seed });
    const second = createGame(def, {}, { seed });
    const [original, replayA, replayB] = await Promise.all([
      hashState(game.state),
      hashState(first.replay(structuredClone(log))),
      hashState(second.replay(structuredClone(log))),
    ]);
    assert.equal(replayA, original);
    assert.equal(replayB, original);
    assert.equal(replayA, replayB);
  });
}

export function registerRuntimeConformance(test, core) {
  registerCases((id, name, run) => test(`conformance [${id}]: ${name}`, run), core);
}

export async function runRuntimeConformance(core, { caseTimeoutMs = 10_000 } = {}) {
  const cases = [];
  registerCases((id, _, run) => cases.push({ id, run }), core);
  const checks = [];
  for (const { id, run } of cases) {
    let timeout;
    const deadline = new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error(`Check timed out after ${caseTimeoutMs} ms`)), caseTimeoutMs);
    });
    const context = {
      async test(name, subcase) {
        try {
          await subcase();
        } catch (cause) {
          throw new Error(`${name}: ${cause.message}`, { cause });
        }
      },
    };
    try {
      await Promise.race([run(context), deadline]);
      checks.push({ id, status: 'passed' });
    } catch (error) {
      checks.push({ id, status: 'failed', message: error.message });
    } finally {
      clearTimeout(timeout);
    }
  }
  return checks;
}
