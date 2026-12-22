import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, hashState } from '../src/index.mjs';
import { definition, fixture, model } from '../conformance/fixture.mjs';

function createVirtualClock() {
  const realDateNow = Date.now;
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  const realSetImmediate = globalThis.setImmediate;
  let now = 1_700_000_000_000;
  let nextId = 1;
  const timers = new Map();

  Date.now = () => now;
  globalThis.setTimeout = (fn, ms = 0, ...args) => {
    const id = nextId++;
    const handle = { id, at: now + Math.max(0, Number(ms) || 0), fn, args, unref() { return handle; } };
    timers.set(id, handle);
    return handle;
  };
  globalThis.clearTimeout = (handle) => {
    if (handle && typeof handle === 'object' && 'id' in handle) timers.delete(handle.id);
    else timers.delete(handle);
  };

  // The core hashes state with WebCrypto, which finishes on the thread pool in real time, not
  // within a fixed number of event-loop turns: under load it can take longer than the spins
  // below. Count the digests under way and wait for them (bounded) before calling the loop idle.
  const realDigest = crypto.subtle.digest;
  let digests = 0;
  crypto.subtle.digest = function (...args) {
    digests += 1;
    return realDigest.apply(this, args).finally(() => { digests -= 1; });
  };

  async function flushMicrotasks() {
    const end = performance.now() + 10_000;
    do {
      for (let i = 0; i < 6; i++) await new Promise((r) => realSetImmediate(r));
      if (digests > 0) await new Promise((r) => realSetTimeout(r, 1));
    } while (digests > 0 && performance.now() < end);
    if (digests > 0) throw new Error('A state hash did not finish within 10 s');
  }

  async function advance(ms) {
    const target = now + Math.max(0, ms);
    for (;;) {
      await flushMicrotasks();
      let earliest = null;
      for (const t of timers.values()) {
        if (t.at <= target && (!earliest || t.at < earliest.at || (t.at === earliest.at && t.id < earliest.id))) {
          earliest = t;
        }
      }
      if (!earliest) break;
      timers.delete(earliest.id);
      now = Math.max(now, earliest.at);
      earliest.fn(...earliest.args);
    }
    now = Math.max(now, target);
    await flushMicrotasks();
  }

  async function runUntil(promise) {
    let settled = false;
    let value;
    let error;
    let hasError = false;
    promise.then(
      (v) => { settled = true; value = v; },
      (e) => { settled = true; error = e; hasError = true; },
    );
    while (!settled) {
      await flushMicrotasks();
      if (settled) break;
      let earliest = null;
      for (const t of timers.values()) {
        if (!earliest || t.at < earliest.at || (t.at === earliest.at && t.id < earliest.id)) earliest = t;
      }
      if (!earliest) {
        await new Promise((r) => realSetTimeout(r, 5));
        await flushMicrotasks();
        if (settled || timers.size > 0) continue;
        throw new Error('Virtual clock deadlock');
      }
      timers.delete(earliest.id);
      now = Math.max(now, earliest.at);
      earliest.fn(...earliest.args);
    }
    if (hasError) throw error;
    return value;
  }

  function restore() {
    crypto.subtle.digest = realDigest;
    Date.now = realDateNow;
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
  }

  return { now: () => now, advance, runUntil, restore, flushMicrotasks };
}

function settledContextFixture() {
  const f = fixture();
  f.sdk.context.run = async (_id, vars) => {
    const callId = f.admit(vars);
    f.transcript.contexts.push({
      role: 'assistant',
      seq: f.transcript.contexts.length + 1,
      callId,
      status: 'complete',
      settled: true,
      charged: 2,
    });
    return { ...model(2), callId };
  };
  return f;
}

test('1.0.9: single and multi-step unbatched AI turn writes at most once and restores latest state', async () => {
  const clock = createVirtualClock();
  try {
    const f = settledContextFixture();
    const def = definition();
    const game = createGame(def, f.sdk, { seed: 'single-coalesce' });

    const r = await clock.runUntil(game.turn.run([
      { step: 'resolve' }, { step: 'resolve' }, { step: 'resolve' }, { step: 'resolve' },
    ]));
    assert.deepEqual(r.rows.map((x) => x.status), ['applied', 'applied', 'applied', 'applied']);
    assert.equal(game.state.value, 8);
    // Deferred trailing write: zero writes immediately upon turn return
    assert.equal(f.writes.length, 0);

    // Waiting past debounce flushes exactly 1 write
    await clock.advance(2500);
    assert.deepEqual(f.writes, ['hg-pending']);

    // Reload restores exact latest state and accepts subsequent paid turns without lock
    const reopened = createGame(def, f.sdk, { seed: 'other' });
    assert.equal(await clock.runUntil(reopened.save.restore()), true);
    assert.equal(reopened.state.value, 8);
    assert.equal(reopened.turn.pending(), null);
    assert.equal(reopened.locked, null);
    const next = await clock.runUntil(reopened.turn.run([{ step: 'resolve' }]));
    assert.equal(next.rows[0].status, 'applied');
    assert.equal(reopened.state.value, 10);
    f.emit('dispose');
  } finally {
    clock.restore();
  }
});

test('1.0.9: consecutive unbatched AI turns within debounce window coalesce into one trailing write', async () => {
  const clock = createVirtualClock();
  try {
    const f = settledContextFixture();
    const def = definition();
    const game = createGame(def, f.sdk, { seed: 'chain-coalesce' });

    for (let i = 0; i < 8; i++) {
      // System dispatch between AI turns (like wolf6 begin_turn) must not force a flush
      assert.equal(game.dispatch('move', { by: 1 }, { source: 'system' }).ok, true);
      const r = await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
      assert.equal(r.rows[0].status, 'applied');
      if (i < 7) await clock.advance(300);
    }
    assert.equal(game.state.value, 24); // 8 * (1 system + 2 model)
    assert.equal(f.writes.length, 0);

    // Idle after the burst (waiting for player input) triggers one trailing flush
    await clock.advance(2500);
    assert.deepEqual(f.writes, ['hg-pending']);

    const expectedHash = await hashState(game.state);
    const reopened = createGame(def, f.sdk, { seed: 'other' });
    assert.equal(await clock.runUntil(reopened.save.restore()), true);
    assert.equal(await hashState(reopened.state), expectedHash);
    assert.equal(reopened.state.value, 24);
    assert.equal(reopened.locked, null);
    f.emit('dispose');
  } finally {
    clock.restore();
  }
});

test('1.0.9: continuous AI burst longer than maxWaitMs flushes periodically without stalling', async () => {
  const clock = createVirtualClock();
  try {
    const f = settledContextFixture();
    const def = definition();
    const game = createGame(def, f.sdk, { seed: 'max-wait' });

    // 14 turns spaced 1000ms apart = ~13s continuous burst (each gap < 2000ms debounce, total > 10s maxWait)
    for (let i = 0; i < 14; i++) {
      await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
      if (i < 13) await clock.advance(1000);
    }
    // Should have flushed once at ~10s maxWait during the burst, NOT 14 or 28 times
    assert.equal(f.writes.length, 1);

    // Trailing debounce flushes the remainder
    await clock.advance(2500);
    assert.equal(f.writes.length, 2);

    const reopened = createGame(def, f.sdk, { seed: 'other' });
    assert.equal(await clock.runUntil(reopened.save.restore()), true);
    assert.equal(reopened.state.value, 28);
    f.emit('dispose');
  } finally {
    clock.restore();
  }
});

test('1.0.9: dispose and page lifecycle events (pagehide/visibilitychange) flush immediately before teardown', async () => {
  const clock = createVirtualClock();
  const prevAdd = globalThis.addEventListener;
  const prevRemove = globalThis.removeEventListener;
  const prevDoc = globalThis.document;
  const winListeners = new Map();
  const docListeners = new Map();
  let visState = 'visible';

  globalThis.addEventListener = (type, fn) => {
    if (!winListeners.has(type)) winListeners.set(type, new Set());
    winListeners.get(type).add(fn);
  };
  globalThis.removeEventListener = (type, fn) => {
    winListeners.get(type)?.delete(fn);
  };
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      get visibilityState() { return visState; },
      addEventListener: (type, fn) => {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type).add(fn);
      },
      removeEventListener: (type, fn) => {
        docListeners.get(type)?.delete(fn);
      },
    },
  });

  try {
    // 1) pagehide flushes immediately without waiting for debounce
    const f1 = settledContextFixture();
    const def = definition();
    const g1 = createGame(def, f1.sdk, { seed: 'pagehide-flush' });
    await clock.runUntil(g1.turn.run([{ step: 'resolve' }]));
    assert.equal(f1.writes.length, 0);
    for (const fn of winListeners.get('pagehide') ?? []) fn();
    await clock.flushMicrotasks();
    assert.deepEqual(f1.writes, ['hg-pending']);
    const r1 = createGame(def, f1.sdk, { seed: 'other' });
    assert.equal(await clock.runUntil(r1.save.restore()), true);
    assert.equal(r1.state.value, 2);
    f1.emit('dispose');
    // Listeners must be cleaned up on dispose
    assert.equal(winListeners.get('pagehide')?.size ?? 0, 0);
    assert.equal(docListeners.get('visibilitychange')?.size ?? 0, 0);

    // 2) visibilitychange -> hidden flushes immediately
    const f2 = settledContextFixture();
    const g2 = createGame(def, f2.sdk, { seed: 'vis-flush' });
    await clock.runUntil(g2.turn.run([{ step: 'resolve' }]));
    assert.equal(f2.writes.length, 0);
    visState = 'hidden';
    for (const fn of docListeners.get('visibilitychange') ?? []) fn();
    await clock.flushMicrotasks();
    assert.deepEqual(f2.writes, ['hg-pending']);
    const r2 = createGame(def, f2.sdk, { seed: 'other' });
    assert.equal(await clock.runUntil(r2.save.restore()), true);
    assert.equal(r2.state.value, 2);
    f2.emit('dispose');

    // 3) sdk dispose flushes immediately (even synchronously before epoch advances)
    const f3 = settledContextFixture();
    const g3 = createGame(def, f3.sdk, { seed: 'dispose-flush' });
    await clock.runUntil(g3.turn.run([{ step: 'resolve' }]));
    assert.equal(f3.writes.length, 0);
    f3.emit('dispose');
    await clock.flushMicrotasks();
    assert.deepEqual(f3.writes, ['hg-pending']);
    const r3 = createGame(def, f3.sdk, { seed: 'other' });
    assert.equal(await clock.runUntil(r3.save.restore()), true);
    assert.equal(r3.state.value, 2);
  } finally {
    globalThis.addEventListener = prevAdd;
    globalThis.removeEventListener = prevRemove;
    if (prevDoc === undefined) delete globalThis.document;
    else Object.defineProperty(globalThis, 'document', { configurable: true, value: prevDoc });
    clock.restore();
  }
});

test('1.0.9: player dispatch flushes pending AI state including the player move; conversation:switch preserves prior conversation', async () => {
  const clock = createVirtualClock();
  try {
    const f = settledContextFixture();
    const def = definition();
    const game = createGame(def, f.sdk, { seed: 'player-flush' });

    await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
    assert.equal(f.writes.length, 0);

    // Player action flushes dirty AI state + player command together
    assert.equal(game.dispatch('move', { by: 3 }, { source: 'player' }).ok, true);
    await clock.flushMicrotasks();
    assert.deepEqual(f.writes, ['hg-pending']);

    const reopened = createGame(def, f.sdk, { seed: 'other' });
    assert.equal(await clock.runUntil(reopened.save.restore()), true);
    assert.equal(reopened.state.value, 5);

    // Conversation switch flushes unflushed AI turn before switching
    const f2 = settledContextFixture();
    const g2 = createGame(def, f2.sdk, { seed: 'switch-flush' });
    await clock.runUntil(g2.turn.run([{ step: 'resolve' }]));
    assert.equal(f2.writes.length, 0);
    f2.transcript.id = 'conv-b';
    f2.emit('conversation:switch', { conversationId: 'conv-b' });
    await clock.advance(50);
    assert.deepEqual(f2.writes, ['hg-pending']);
    // Switching back to original conversation restores the flushed turn
    f2.transcript.id = 'opaque';
    const back = createGame(def, f2.sdk, { seed: 'other' });
    assert.equal(await clock.runUntil(back.save.restore()), true);
    assert.equal(back.state.value, 2);
    f.emit('dispose');
    f2.emit('dispose');
  } finally {
    clock.restore();
  }
});

test('1.0.9: checkpoint supersedes pending coalesced write without redundant hg-pending write', async () => {
  const clock = createVirtualClock();
  try {
    const f = settledContextFixture();
    const def = definition();
    const game = createGame(def, f.sdk, { seed: 'checkpoint-supersede' });

    await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
    await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
    assert.equal(f.writes.length, 0);

    const cp = await clock.runUntil(game.save.checkpoint('dawn'));
    assert.equal(cp.ok, true);
    // Only hg-0 and hg-meta written; zero hg-pending writes!
    assert.deepEqual(f.writes, ['hg-0', 'hg-meta']);

    // Waiting past debounce must NOT trigger any late hg-pending write
    await clock.advance(5000);
    assert.deepEqual(f.writes, ['hg-0', 'hg-meta']);

    const reopened = createGame(def, f.sdk, { seed: 'other' });
    assert.equal(await clock.runUntil(reopened.save.restore()), true);
    assert.equal(reopened.state.value, 4);
    f.emit('dispose');
  } finally {
    clock.restore();
  }
});

test('1.0.9: quota exhaustion and SDK RATE_LIMITED queue and wait without error or lost writes, collapsing burst updates', async () => {
  const clock = createVirtualClock();
  try {
    const f = settledContextFixture();
    const def = definition();
    const stageStamps = [];
    let stageRateLimitedCount = 0;
    const origSet = f.sdk.save.set;
    f.sdk.save.set = async (key, value) => {
      const t = clock.now();
      while (stageStamps.length && t - stageStamps[0] >= 60_000) stageStamps.shift();
      if (stageStamps.length >= 20) {
        stageRateLimitedCount += 1;
        throw Object.assign(new Error('Rate limited'), { code: 'RATE_LIMITED' });
      }
      stageStamps.push(t);
      return origSet(key, value);
    };

    // Pre-fill 19 of the 20 external stage slots so the 2nd write from game-core hits SDK RATE_LIMITED!
    const t0 = clock.now();
    for (let i = 0; i < 19; i++) stageStamps.push(t0);

    const game = createGame(def, f.sdk, { seed: 'quota-queue' });
    // Turn 1 + flush -> uses slot #20 (succeeds immediately)
    await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
    await clock.advance(2500);
    assert.equal(f.writes.length, 1);

    // Turn 2 -> flush triggers SDK RATE_LIMITED (external slots full), must queue & wait without error!
    await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
    await clock.advance(2500); // debounce fires, hits RATE_LIMITED, starts waiting
    assert.ok(stageRateLimitedCount >= 1, 'should have encountered external SDK RATE_LIMITED');

    // While waiting for quota, Turns 3 & 4 also complete -> must collapse into the SAME pending write!
    await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
    await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
    assert.equal(game.state.value, 8);

    // Advance past the 60s window so stage quota opens
    await clock.advance(60_000);
    // Only 2 total successful writes (Turn 1 + collapsed Turns 2..4), zero errors!
    assert.equal(f.writes.length, 2);
    assert.equal(game.locked, null);

    const reopened = createGame(def, f.sdk, { seed: 'other' });
    assert.equal(await clock.runUntil(reopened.save.restore()), true);
    assert.equal(reopened.state.value, 8);
    f.emit('dispose');
  } finally {
    clock.restore();
  }
});

test('1.0.9: mid-flight dispose flushes inFlight so reload + manual resume recovers without double-charge', async () => {
  const clock = createVirtualClock();
  try {
    const f = fixture();
    const def = definition();
    let callId;
    let origKey;
    const started = Promise.withResolvers();
    const release = Promise.withResolvers();
    f.sdk.context.run = async (_id, vars, opts) => {
      origKey = opts.idempotencyKey;
      callId = f.admit(vars);
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
      started.resolve();
      await release.promise;
      return { ...model(5), callId };
    };

    const game = createGame(def, f.sdk, { seed: 'midflight-dispose' });
    const running = game.turn.run([{ step: 'resolve' }]);
    await clock.runUntil(started.promise);
    // Zero writes before send
    assert.equal(f.writes.length, 0);

    // Page closes while AI call is in-flight -> flushes inFlight to hg-pending
    f.emit('dispose');
    await clock.flushMicrotasks();
    assert.deepEqual(f.writes, ['hg-pending']);
    assert.equal(f.stored.get('hg-pending')?.inFlight?.key, origKey);

    // Cleanly settle old promise
    release.resolve();
    await running.catch(() => {});

    // Reopen fresh instance and recover via manual resume with exact idempotencyKey
    let resumeKey;
    f.sdk.context.run = async (_id, _vars, opts) => {
      resumeKey = opts.idempotencyKey;
      return { ...model(5), callId };
    };
    const reopened = createGame(def, f.sdk, { seed: 'other' });
    assert.equal(await clock.runUntil(reopened.save.restore()), true);
    assert.equal(reopened.turn.pending()?.state, 'in-flight');
    const recovered = await clock.runUntil(reopened.turn.resume({ manual: true }));
    assert.equal(resumeKey, origKey);
    assert.equal(recovered.rows[0].status, 'applied');
    assert.equal(reopened.state.value, 5);
  } finally {
    clock.restore();
  }
});

test('1.0.9: offline Turn 2 after clean Turn 1 preserves Turn 1 dirty state and flushes it', async () => {
  const clock = createVirtualClock();
  try {
    const f = settledContextFixture();
    const def = definition();
    const game = createGame(def, f.sdk, { seed: 'offline-after-clean' });
    await clock.runUntil(game.save.restore());
    assert.equal(game.save.startNew('offline-after-clean'), true);

    await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
    assert.equal(game.state.value, 2);
    assert.equal(f.writes.length, 0);

    // Turn 2 hits offline NETWORK during captureOutcome -> returns transientOfflineResult
    const origList = f.sdk.context.list;
    f.sdk.context.list = async () => { throw Object.assign(new Error('offline'), { code: 'NETWORK' }); };
    const off = await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
    assert.equal(off.rows[0].error, 'NETWORK');
    f.sdk.context.list = origList;

    // Turn 1's state MUST still flush cleanly!
    await clock.advance(2500);
    assert.deepEqual(f.writes, ['hg-pending']);

    const reopened = createGame(def, f.sdk, { seed: 'other' });
    assert.equal(await clock.runUntil(reopened.save.restore()), true);
    assert.equal(reopened.state.value, 2);
    f.emit('dispose');
  } finally {
    clock.restore();
  }
});

test('1.0.9 review #1: a transient flush error backs off, then is tried once a minute, and never livelocks past maxWaitMs', async () => {
  const clock = createVirtualClock();
  try {
    const f = settledContextFixture();
    const def = definition();
    const origSet = f.sdk.save.set;
    let attempts = 0;
    f.sdk.save.set = async (key, value) => {
      attempts += 1;
      throw Object.assign(new Error('disk offline'), { code: 'NETWORK' });
    };

    const game = createGame(def, f.sdk, { seed: 'no-livelock' });
    await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
    // Advance past debounce + multiple exponential backoff intervals + well past maxWaitMs
    await clock.advance(60_000);
    // Five quick ones, then one a minute: never an infinite microtask loop
    assert.ok(attempts >= 5 && attempts <= 6, `${attempts} in the first minute`);
    const before = attempts;
    await clock.advance(10 * 60_000);
    assert.ok(attempts - before >= 9 && attempts - before <= 11, `${attempts - before} in the next ten`);
    assert.equal(game.locked, null);

    // Once storage recovers and player acts, flush succeeds cleanly
    f.sdk.save.set = origSet;
    assert.equal(game.dispatch('move', { by: 1 }, { source: 'player' }).ok, true);
    await clock.flushMicrotasks();
    assert.deepEqual(f.writes, ['hg-pending']);
    f.emit('dispose');
  } finally {
    clock.restore();
  }
});

test('1.0.9 review #2: conversation:switch while runtime.busy flushes live unbatched inFlight before switching', async () => {
  const clock = createVirtualClock();
  try {
    const f = fixture();
    const def = definition();
    const started = Promise.withResolvers();
    const release = Promise.withResolvers();
    let callId;
    let origKey;
    f.sdk.context.run = async (_id, vars, opts) => {
      origKey = opts.idempotencyKey;
      callId = f.admit(vars);
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
      started.resolve();
      await release.promise;
      return { ...model(4), callId };
    };

    const game = createGame(def, f.sdk, { seed: 'busy-switch' });
    const running = game.turn.run([{ step: 'resolve' }]);
    await clock.runUntil(started.promise);

    // Switch conversation while Turn is in-flight
    f.transcript.id = 'conv-b';
    f.emit('conversation:switch', { conversationId: 'conv-b' });
    await clock.flushMicrotasks();
    assert.equal(f.stored.get('hg-pending')?.inFlight?.key, origKey);

    release.resolve();
    await running.catch(() => {});
    f.emit('dispose');
  } finally {
    clock.restore();
  }
});

test('1.0.9 review #3: visibilitychange during mid-turn gap (step 0 settled, inFlight null) persists step 0 without locking', async () => {
  const clock = createVirtualClock();
  const prevDoc = globalThis.document;
  const docListeners = new Map();
  let visState = 'visible';
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      get visibilityState() { return visState; },
      addEventListener: (type, fn) => {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type).add(fn);
      },
      removeEventListener: (type, fn) => { docListeners.get(type)?.delete(fn); },
    },
  });

  try {
    const f = settledContextFixture();
    const step1Started = Promise.withResolvers();
    const releaseStep1 = Promise.withResolvers();
    let stepCalls = 0;
    const origRun = f.sdk.context.run;
    f.sdk.context.run = async (id, vars, opts) => {
      stepCalls += 1;
      if (stepCalls === 1) return origRun(id, vars, opts); // Turn 1
      if (stepCalls === 2) return origRun(id, vars, opts); // Turn 2 Step 0
      return origRun(id, vars, opts); // Turn 2 Step 1
    };
    const def = definition();
    const origVars = def.steps.resolve.vars;
    let varCalls = 0;
    def.steps.resolve.vars = (state, input) => {
      varCalls += 1;
      if (varCalls === 3) {
        // Right in the gap after Turn 2 Step 0 settled (inFlight === null) before Step 1 is sent!
        visState = 'hidden';
        for (const fn of docListeners.get('visibilitychange') ?? []) fn();
        step1Started.resolve();
      }
      return origVars ? origVars(state, input) : {};
    };

    const game = createGame(def, f.sdk, { seed: 'midgap-vis' });
    // Turn 1 coalesces in dirtyPending
    await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
    assert.equal(f.writes.length, 0);

    // Turn 2 (2 steps): visibilitychange fires after Step 0 settled while inFlight === null
    const r2 = await clock.runUntil(game.turn.run([{ step: 'resolve' }, { step: 'resolve' }]));
    await clock.runUntil(step1Started.promise);
    releaseStep1.resolve();
    assert.deepEqual(r2.rows.map((x) => x.status), ['applied', 'applied']);
    assert.equal(game.locked, null);
    assert.equal(game.state.value, 6);
    f.emit('dispose');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else Object.defineProperty(globalThis, 'document', { configurable: true, value: prevDoc });
    clock.restore();
  }
});

test('1.0.9 review #4: checkpoint after flushed hg-pending cleans up stale journal and restore prefers newer checkpoint', async () => {
  const clock = createVirtualClock();
  try {
    const f = settledContextFixture();
    const def = definition();
    const game = createGame(def, f.sdk, { seed: 'stale-pending-cleanup' });

    // Turn 1 flushes to hg-pending (value=2)
    await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
    await clock.advance(2500);
    assert.deepEqual(f.writes, ['hg-pending']);

    // Turn 2 stays in dirtyPending (value=4), then checkpoint commits (value=4) and clears hg-pending
    await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
    assert.equal((await clock.runUntil(game.save.checkpoint('after-t2'))).ok, true);
    assert.equal(f.stored.has('hg-pending'), false);

    // Simulate crash leaving a stale equal-paid completed hg-pending (value=4) alongside a newer checkpoint (value=14)
    const stalePending = {
      version: 1, compact: true, completed: true, game: def.id, execution: 'old-exec', turn: 2,
      position: f.stored.get('hg-meta').entries.at(-1).position,
      frame: { game: def.id, saveVersion: 1, componentVersions: { 'official/game-core': 1 }, execution: 'old-exec',
        machine: { seed: 'stale-pending-cleanup', rng: 0, g: 2, turn: 2, state: { seed: 'stale-pending-cleanup', value: 4 } },
        position: f.stored.get('hg-meta').entries.at(-1).position,
        stateHash: await hashState({ seed: 'stale-pending-cleanup', value: 4 }) },
      startG: 2, steps: [], maxCharge: null, spent: 0, batch: null, offset: 0, attempt: 0,
      inFlight: null, rows: [], commands: [], carry: [], sentThrough: 2,
      replayBaseline: { kind: 'initial', seed: 'stale-pending-cleanup', g: 0 },
    };
    assert.equal(game.dispatch('move', { by: 10 }, { source: 'player' }).ok, true);
    assert.equal((await clock.runUntil(game.save.checkpoint('after-player'))).ok, true);
    // Re-inject the stale equal-paid completed hg-pending as if crash occurred before clearPending
    f.stored.set('hg-pending', stalePending);

    const reopened = createGame(def, f.sdk, { seed: 'other' });
    assert.equal(await clock.runUntil(reopened.save.restore()), true);
    assert.equal(reopened.state.value, 14);
    f.emit('dispose');
  } finally {
    clock.restore();
  }
});

test('1.0.9 review #5 & #7: detached RATE_LIMITED honors retryAfter, skips stale snapshot after Turn 2, and switch aborts rate-limit sleep', async () => {
  const clock = createVirtualClock();
  const prevDoc = globalThis.document;
  const docListeners = new Map();
  let visState = 'visible';
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      get visibilityState() { return visState; },
      addEventListener: (type, fn) => {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type).add(fn);
      },
      removeEventListener: (type, fn) => { docListeners.get(type)?.delete(fn); },
    },
  });

  try {
    const f = settledContextFixture();
    const def = definition();
    const origSet = f.sdk.save.set;
    const setTimes = [];
    let rateLimitOnce = true;
    f.sdk.save.set = async (key, value) => {
      setTimes.push(clock.now());
      if (rateLimitOnce) {
        rateLimitOnce = false;
        throw Object.assign(new Error('Rate limited'), { code: 'RATE_LIMITED', retryAfter: 5 });
      }
      return origSet(key, value);
    };

    const game = createGame(def, f.sdk, { seed: 'detached-superseded' });
    await clock.runUntil(game.turn.run([{ step: 'resolve' }])); // Turn 1 (value=2)

    // Hide tab -> sync fast-path hits RATE_LIMITED(retryAfter: 5)
    visState = 'hidden';
    for (const fn of docListeners.get('visibilitychange') ?? []) fn();
    await clock.flushMicrotasks();
    assert.equal(setTimes.length, 1);

    // Before 5s passes, NO 0ms duplicate call should have fired!
    await clock.advance(1000);
    assert.equal(setTimes.length, 1);

    // User returns and runs Turn 2 (value=4) before the 5s retry wakes up
    visState = 'visible';
    await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
    assert.equal(game.state.value, 4);

    // Advance past 5s retry + debounce -> stale detached Turn 1 must skip (NOT lock newer_progress!), Turn 2 flushes!
    await clock.advance(7000);
    assert.equal(game.locked, null);
    assert.equal(f.stored.get('hg-pending')?.commands?.at(-1)?.g, 2);

    // Review #7: conversation:switch during a long RATE_LIMITED wait aborts stale wait immediately
    let blockForever = true;
    f.sdk.save.set = async (key, value) => {
      if (blockForever) throw Object.assign(new Error('Rate limited'), { code: 'RATE_LIMITED', retryAfter: 50 });
      return origSet(key, value);
    };
    await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
    await clock.advance(2500); // enters 50s retryAfter sleep
    blockForever = false;
    const tBeforeSwitch = clock.now();
    f.transcript.id = 'conv-2';
    f.emit('conversation:switch', { conversationId: 'conv-2' });
    await clock.advance(100);
    // Switching did not stall for 50s
    assert.ok(clock.now() - tBeforeSwitch < 1000);
    f.emit('dispose');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else Object.defineProperty(globalThis, 'document', { configurable: true, value: prevDoc });
    clock.restore();
  }
});

test('1.0.9 review #6: turn.cancel() while offline during unbatched step still persists inFlight for manual resume', async () => {
  const clock = createVirtualClock();
  try {
    const f = fixture();
    const def = definition();
    let callId;
    let origKey;
    const started = Promise.withResolvers();
    f.sdk.context.run = async (_id, vars, opts) => {
      origKey = opts.idempotencyKey;
      callId = f.admit(vars);
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
      started.resolve();
      return new Promise((_, reject) => {
        opts.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { code: 'NETWORK' })), { once: true });
      });
    };

    const game = createGame(def, f.sdk, { seed: 'offline-cancel-inflight' });
    const running = game.turn.run([{ step: 'resolve' }]);
    await clock.runUntil(started.promise);

    // Go offline before user clicks cancel
    const origList = f.sdk.context.list;
    f.sdk.context.list = async () => { throw Object.assign(new Error('offline'), { code: 'NETWORK' }); };
    await game.turn.cancel();
    const res = await clock.runUntil(running);
    assert.equal(res.rows[0].status, 'unknown');
    // inFlight MUST be persisted on disk even though capture was offline!
    assert.equal(f.stored.get('hg-pending')?.inFlight?.key, origKey);

    // Back online after reload: manual resume recovers without double-charge
    f.sdk.context.list = origList;
    let resumeKey;
    f.sdk.context.run = async (_id, _vars, opts) => {
      resumeKey = opts.idempotencyKey;
      return { ...model(4), callId };
    };
    const reopened = createGame(def, f.sdk, { seed: 'other' });
    assert.equal(await clock.runUntil(reopened.save.restore()), true);
    assert.equal(reopened.turn.pending()?.state, 'in-flight');
    const recovered = await clock.runUntil(reopened.turn.resume({ manual: true }));
    assert.equal(resumeKey, origKey);
    assert.equal(recovered.rows[0].status, 'applied');
    assert.equal(reopened.state.value, 4);
  } finally {
    clock.restore();
  }
});

test('1.0.9 review #8: checkpoint completing after a concurrent player dispatch flush does not delete newer hg-pending', async () => {
  const clock = createVirtualClock();
  try {
    const f = settledContextFixture();
    const def = definition();
    const game = createGame(def, f.sdk, { seed: 'cp-player-race' });

    // Turn 1 coalesces in dirtyPending (value=2, g=1)
    await clock.runUntil(game.turn.run([{ step: 'resolve' }]));

    // Hold archive.list so checkpoint() pauses mid-flight with snapshot at value=2, g=1
    const paused = Promise.withResolvers();
    const release = Promise.withResolvers();
    const origArchive = f.sdk.archive.list;
    let holdOnce = true;
    f.sdk.archive.list = async () => {
      if (holdOnce) {
        holdOnce = false;
        paused.resolve();
        await release.promise;
      }
      return origArchive();
    };

    const cpPromise = game.save.checkpoint('mid');
    await clock.runUntil(paused.promise);

    // While checkpoint is paused, player dispatches move (+5 -> value=7, g=2), flushing hg-pending at g=2
    assert.equal(game.dispatch('move', { by: 5 }, { source: 'player' }).ok, true);
    await clock.flushMicrotasks();
    assert.equal(f.stored.get('hg-pending')?.commands?.at(-1)?.g, 2);

    // Release checkpoint (which captured g=1): must NOT delete newer hg-pending (g=2)!
    release.resolve();
    assert.equal((await clock.runUntil(cpPromise)).ok, true);
    assert.equal(f.stored.get('hg-pending')?.commands?.at(-1)?.g, 2);

    // Reload restores value=7 (not rolled back to checkpoint's value=2)
    const reopened = createGame(def, f.sdk, { seed: 'other' });
    assert.equal(await clock.runUntil(reopened.save.restore()), true);
    assert.equal(reopened.state.value, 7);
    f.emit('dispose');
  } finally {
    clock.restore();
  }
});

test('1.0.9 review #9: player dispatch flush followed immediately (0ms) by turn.run never races or self-locks newer_progress', async () => {
  const clock = createVirtualClock();
  try {
    const f = settledContextFixture();
    const def = definition();
    const origSet = f.sdk.save.set;
    f.sdk.save.set = async (key, value) => {
      await new Promise((r) => setTimeout(r, 15));
      return origSet(key, value);
    };
    const game = createGame(def, f.sdk, { seed: 'player-then-turn-race' });

    await clock.runUntil(game.turn.run([{ step: 'resolve' }]));
    // Player acts (starts async flushCoalesced), then IMMEDIATELY starts a 2-step AI turn on the same tick!
    assert.equal(game.dispatch('move', { by: 1 }, { source: 'player' }).ok, true);
    const r = await clock.runUntil(game.turn.run([{ step: 'resolve' }, { step: 'resolve' }]));
    assert.deepEqual(r.rows.map((x) => x.status), ['applied', 'applied']);
    assert.equal(game.locked, null);
    assert.equal(game.state.value, 7);

    f.emit('dispose');
    await clock.advance(50);
    const reopened = createGame(def, f.sdk, { seed: 'other' });
    assert.equal(await clock.runUntil(reopened.save.restore()), true);
    assert.equal(reopened.state.value, 7);
  } finally {
    clock.restore();
  }
});
