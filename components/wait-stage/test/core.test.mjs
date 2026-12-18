import test from 'node:test';
import assert from 'node:assert/strict';
import { createWaitStageCore, WAIT_PHASES } from '../src/core.mjs';
import { WAIT_TEXT, waitLocale, FORBIDDEN_COPY } from '../src/copy.mjs';

function makeClock(startMs = 10000) {
  let nowMs = startMs;
  let id = 0;
  const timers = new Map();
  return {
    now: () => nowMs,
    advance(ms) {
      nowMs += ms;
      for (const [k, t] of [...timers.entries()]) {
        if (!timers.has(k)) continue;
        if (nowMs >= t.nextAt) {
          if (t.interval) t.nextAt = nowMs + t.ms;
          else timers.delete(k);
          t.fn();
        }
      }
    },
    setTimer(fn, ms) {
      const k = ++id;
      timers.set(k, { fn, ms, nextAt: nowMs + ms, interval: false });
      return k;
    },
    clearTimer(k) { timers.delete(k); },
    setInterval(fn, ms) {
      const k = ++id;
      timers.set(k, { fn, ms, nextAt: nowMs + ms, interval: true });
      return k;
    },
    clearInterval(k) { timers.delete(k); },
    timers,
  };
}

function makeFakeSdk({ initial = null, actImpl = null } = {}) {
  const handlers = new Map();
  const actCalls = [];
  let genState = initial || { phase: 'idle', since: 0, outcome: null };
  return {
    actCalls,
    user: { get: () => ({ locale: 'zh-Hant' }) },
    generation: {
      get: () => ({ ...genState }),
      act(action) {
        actCalls.push(action);
        if (actImpl) return actImpl(action);
        return Promise.resolve({ ok: true });
      },
    },
    on(ev, fn) {
      if (!handlers.has(ev)) handlers.set(ev, new Set());
      handlers.get(ev).add(fn);
    },
    emitPhase(phase, since) {
      genState = { ...genState, phase, since, outcome: phase === 'idle' ? genState.outcome : null };
      for (const fn of handlers.get('generation:phase') || []) fn({ phase, since });
    },
    emitOutcome(outcome) {
      genState = { ...genState, phase: 'idle', outcome };
      for (const fn of handlers.get('generation:outcome') || []) fn(outcome);
    },
    emit(ev, payload) {
      for (const fn of handlers.get(ev) || []) fn(payload);
    },
  };
}

test('tracks sdk.generation four phases, shows elapsed seconds only after threshold (3s), and rotates banters', () => {
  const clock = makeClock(10000);
  const sdk = makeFakeSdk();
  const stage = createWaitStageCore({
    sdk,
    ...clock,
    elapsedThresholdSec: 3,
    rotateMs: 2000,
    banters: {
      default: ['正在整理茶具…', '窗外有飛船經過。'],
      summarizing: ['正在把剛才的章節壓縮成記憶卡片…', '長篇劇情整理需要一點時間。'],
    },
  });

  assert.equal(stage.getState().visible, false);
  assert.equal(stage.getState().phase, 'idle');

  // Entering summarizing phase at t=10000
  sdk.emitPhase('summarizing', 10000);
  assert.equal(stage.getState().visible, true);
  assert.equal(stage.getState().phase, 'summarizing');
  assert.equal(stage.getState().showElapsed, false);
  assert.equal(stage.getState().banter, '正在把剛才的章節壓縮成記憶卡片…');

  // At +2000ms: banter rotates, elapsed still < 3s so showElapsed remains false
  clock.advance(2000);
  assert.equal(stage.getState().showElapsed, false);
  assert.equal(stage.getState().banter, '長篇劇情整理需要一點時間。');

  // At +3000ms: elapsed hits 3s -> showElapsed turns true
  clock.advance(1000);
  assert.equal(stage.getState().elapsedSec, 3);
  assert.equal(stage.getState().showElapsed, true);

  // Switch to thinking -> banter switches pool
  sdk.emitPhase('thinking', 13000);
  assert.equal(stage.getState().phase, 'thinking');
  assert.equal(stage.getState().banter, '正在整理茶具…');

  // Back to idle -> hides cleanly and stops timers
  sdk.emitPhase('idle', 15000);
  assert.equal(stage.getState().visible, false);
  assert.equal(clock.timers.size, 0);

  stage.dispose();
});

test('local interactions and instant preview work with zero AI cost and never touch game-core rng/state', () => {
  const clock = makeClock(5000);
  const touched = [];
  const fakeGame = {
    state: new Proxy({ hp: 10 }, {
      get() { touched.push('state:get'); return 10; },
      set() { touched.push('state:set'); return true; },
    }),
    rng: new Proxy({}, { get() { touched.push('rng'); return () => 0; } }),
    handlers: new Map(),
    on(ev, fn) {
      if (!this.handlers.has(ev)) this.handlers.set(ev, new Set());
      this.handlers.get(ev).add(fn);
      return () => this.handlers.get(ev).delete(fn);
    },
    emit(ev, payload) {
      for (const fn of this.handlers.get(ev) || []) fn(payload);
    },
  };

  const tapped = [];
  const stage = createWaitStageCore({
    game: fakeGame,
    ...clock,
    interactions: [
      { id: 'cheer', label: '喊聲加油', reply: '隊友朝你揮了揮手！', onTap: (ctx) => tapped.push(ctx.count) },
    ],
    banters: ['預設吐槽'],
  });

  // Start immediately with an instant preview animation (e.g. judgment result)
  stage.start('preparing', { preview: '判定成功！艦橋歡呼中…', previewMs: 1500 });
  assert.equal(stage.getState().visible, true);
  assert.equal(stage.getState().preview, '判定成功！艦橋歡呼中…');

  // Tap local interaction while waiting
  const res = stage.triggerInteraction('cheer');
  assert.equal(res.ok, true);
  assert.equal(res.count, 1);
  assert.equal(stage.getState().interactionFeedback, '隊友朝你揮了揮手！');
  assert.deepEqual(tapped, [1]);

  // Preview auto-clears after previewMs and falls through to banter
  clock.advance(1500);
  assert.equal(stage.getState().preview, '');
  assert.equal(stage.getState().banter, '預設吐槽');

  // Real game-core events: turn:step ({ step, status: 'applied' }) -> thinking, updates actorLabel across steps, turn:done / turn:needs-attention -> idle
  fakeGame.emit('turn:step', { step: 'judge', channel: 'context', status: 'applied', charged: 2, settled: true });
  assert.equal(stage.getState().phase, 'thinking');
  assert.equal(stage.getState().actorLabel, 'judge');
  fakeGame.emit('turn:step', { step: 'narrator', channel: 'context', status: 'applied', charged: 1, settled: true });
  assert.equal(stage.getState().actorLabel, 'narrator');
  fakeGame.emit('turn:done', { result: { rows: [], charged: 3 } });
  assert.equal(stage.getState().phase, 'idle');

  stage.start('preparing', { actorLabel: '裁判長' });
  fakeGame.emit('turn:step', { step: 'judge', status: 'applied' });
  assert.equal(stage.getState().actorLabel, '裁判長', 'manual actorLabel is preserved across turn:step');
  fakeGame.emit('turn:needs-attention', { step: 'judge', status: 'unknown' });
  assert.equal(stage.getState().phase, 'idle');
  assert.deepEqual(touched, [], 'wait-stage must never read/write game.state or ctx.rng');

  stage.dispose();
});

test('outcome recovery calls sdk.generation.act SYNCHRONOUSLY inside gesture and handles error codes cleanly', async () => {
  const clock = makeClock(1000);
  let syncObserved = false;
  let resolveAct;
  const sdk = makeFakeSdk({
    actImpl: () => {
      syncObserved = true;
      return new Promise((r) => { resolveAct = r; });
    },
  });
  const stage = createWaitStageCore({ sdk, ...clock });

  const outcome = {
    kind: 'network-error',
    label: '連線中斷',
    sub: '網路似乎斷開了，請再試一次。',
    actions: [
      { action: 'retry', label: '重試' },
      { action: 'switch-model', label: '切換模型' },
    ],
  };
  sdk.emitOutcome(outcome);
  assert.equal(stage.getState().visible, true);
  assert.equal(stage.getState().outcome.kind, 'network-error');

  // Call act('retry') and assert sdk.generation.act was invoked synchronously BEFORE returning promise
  const p = stage.act('retry');
  assert.equal(syncObserved, true, 'sdk.generation.act MUST run synchronously to preserve user gesture');
  assert.deepEqual(sdk.actCalls, ['retry']);
  assert.equal(stage.getState().actingAction, 'retry');

  // Concurrent duplicate click while acting is ignored to protect 3/min rate limit
  const dup = await stage.act('retry');
  assert.equal(dup.ok, false);
  assert.equal(sdk.actCalls.length, 1);

  resolveAct({ ok: true });
  const done = await p;
  assert.equal(done.ok, true);
  assert.equal(stage.getState().actingAction, '');

  // Error code mapping (e.g. RATE_LIMITED) shows friendly message without leaking raw code
  const sdkErr = makeFakeSdk({
    actImpl: () => Promise.reject(Object.assign(new Error('too fast'), { code: 'RATE_LIMITED' })),
  });
  const s2 = createWaitStageCore({ sdk: sdkErr, ...clock });
  sdkErr.emitOutcome(outcome);
  const failed = await s2.act('retry');
  assert.equal(failed.ok, false);
  assert.equal(failed.code, 'RATE_LIMITED');
  assert.ok(s2.getState().actionError.length > 0);
  assert.doesNotMatch(s2.getState().actionError, /RATE_LIMITED/);

  stage.dispose();
  s2.dispose();
});

test('gracefully degrades on older pages without sdk.generation and resets on conversation:switch', () => {
  const handlers = new Map();
  const oldSdk = {
    user: { get: () => ({ locale: 'en' }) },
    on(ev, fn) {
      if (!handlers.has(ev)) handlers.set(ev, new Set());
      handlers.get(ev).add(fn);
    },
    emit(ev, p) { for (const fn of handlers.get(ev) || []) fn(p); },
  };
  const stage = createWaitStageCore({ sdk: oldSdk });
  assert.equal(stage.getState().phase, 'idle');
  stage.start('thinking');
  assert.equal(stage.getState().visible, true);

  oldSdk.emit('conversation:switch', { conversationId: 'c2' });
  assert.equal(stage.getState().phase, 'idle');
  assert.equal(stage.getState().visible, false);
  stage.dispose();
});

test('WAIT_PHASES and five-language copy comply with forbidden-copy policy', () => {
  assert.deepEqual(WAIT_PHASES, ['idle', 'preparing', 'summarizing', 'thinking', 'writing']);
  const locales = ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko'];
  const keys = Object.keys(WAIT_TEXT['zh-Hant']).sort();
  for (const l of locales) {
    assert.deepEqual(Object.keys(WAIT_TEXT[l]).sort(), keys, `${l} keys match`);
    for (const [k, v] of Object.entries(WAIT_TEXT[l])) {
      assert.equal(typeof v, 'string');
      assert.ok(v.length > 0);
      assert.doesNotMatch(v, FORBIDDEN_COPY, `${l}.${k} forbidden copy`);
    }
  }
  assert.equal(waitLocale('zh-HK'), 'zh-Hant');
  assert.equal(waitLocale('zh-SG'), 'zh-Hans');
  assert.equal(waitLocale('ja'), 'ja');
  assert.equal(waitLocale('ko-KR'), 'ko');
  assert.equal(waitLocale('de'), 'en');
});

test('covers initial generation.get(), nextBanter(), stop(), dismissOutcome(), outcome-unconfirmed, and helper functions', async () => {
  const { phaseCopy, mapActionError } = await import('../src/copy.mjs');
  const clock = makeClock(20000);
  const sdk = makeFakeSdk({
    initial: { phase: 'summarizing', since: 15000, outcome: null },
  });
  const stage = createWaitStageCore({
    sdk,
    ...clock,
    banters: ['第一句吐槽', '第二句吐槽'],
  });
  // Picks up active phase and elapsed seconds immediately from sdk.generation.get()
  assert.equal(stage.getState().phase, 'summarizing');
  assert.equal(stage.getState().elapsedSec, 5);
  assert.equal(stage.getState().showElapsed, true);
  assert.equal(stage.getState().banter, '第一句吐槽');

  // nextBanter cycles deterministically
  assert.equal(stage.nextBanter(), '第二句吐槽');
  assert.equal(stage.getState().banter, '第二句吐槽');

  // stop() returns cleanly to idle
  stage.stop();
  assert.equal(stage.getState().phase, 'idle');
  assert.equal(stage.getState().visible, false);

  // outcome-unconfirmed renders with empty actions and default unconfirmed copy
  stage.setOutcome({ kind: 'outcome-unconfirmed', label: '正在確認上一輪', sub: '', actions: [] });
  assert.equal(stage.getState().visible, true);
  assert.equal(stage.getState().outcome.actions.length, 0);
  assert.equal(stage.getState().sub, WAIT_TEXT['zh-Hant'].unconfirmedSub);

  // dismissOutcome hides the outcome card
  stage.dismissOutcome();
  assert.equal(stage.getState().visible, false);
  assert.equal(stage.getState().outcome, null);

  // Exported copy helpers
  assert.equal(phaseCopy('writing', WAIT_TEXT.en).title, WAIT_TEXT.en.writingTitle);
  assert.equal(phaseCopy('idle', WAIT_TEXT.en).title, '');
  assert.equal(mapActionError('BUSY', WAIT_TEXT.en), WAIT_TEXT.en.errBusy);
  assert.equal(mapActionError('UNAUTHORIZED', WAIT_TEXT.en), WAIT_TEXT.en.errUnauthorized);
  assert.equal(mapActionError('INVALID_ARGS', WAIT_TEXT.en), WAIT_TEXT.en.errInvalidArgs);
  assert.equal(mapActionError('NOT_SUPPORTED', WAIT_TEXT.en), WAIT_TEXT.en.errNotSupported);
  assert.equal(mapActionError('SOMETHING_ELSE', WAIT_TEXT.en), WAIT_TEXT.en.errGeneric);

  stage.dispose();
});

test('act() guards stale settlements across conversation:switch and setOutcome() clears active preview', async () => {
  const clock = makeClock(1000);
  let rejectInFlight;
  const order = [];
  const sdk = makeFakeSdk({
    actImpl: () => {
      order.push('gen.act');
      return new Promise((_res, rej) => { rejectInFlight = rej; });
    },
  });
  const stage = createWaitStageCore({
    sdk,
    ...clock,
    onStateChange: (st) => {
      if (st.actingAction) order.push('notify-acting');
    },
  });

  // Preview is active, then outcome arrives -> dismissing outcome must hide completely (no stale preview)
  stage.start('preparing', { preview: '短暫先行反應', previewMs: 3000 });
  stage.setOutcome({ kind: 'network-error', label: '連線中斷', sub: '', actions: [{ action: 'retry', label: '重試' }] });
  assert.equal(stage.getState().preview, '');
  stage.dismissOutcome();
  assert.equal(stage.getState().visible, false);

  // Start an in-flight act(), verify gen.act ran BEFORE notify(), then switch conversation before rejection
  stage.setOutcome({ kind: 'network-error', label: '連線中斷', sub: '', actions: [{ action: 'retry', label: '重試' }] });
  const pending = stage.act('retry');
  assert.deepEqual(order.slice(0, 2), ['gen.act', 'notify-acting']);

  sdk.emit('conversation:switch', { conversationId: 'conv-new' });
  rejectInFlight(Object.assign(new Error('late error'), { code: 'RATE_LIMITED' }));
  await pending;

  assert.equal(stage.getState().actionError, '', 'late rejection must not pollute new conversation');
  assert.equal(stage.getState().visible, false);

  // setPhase('idle') clears active preview and interactionFeedback so no headless card stays visible
  stage.start('preparing', { preview: '快速先行反應', previewMs: 5000 });
  assert.equal(stage.getState().visible, true);
  stage.setPhase('idle', 0);
  assert.equal(stage.getState().preview, '');
  assert.equal(stage.getState().visible, false);

  // Entering a new active phase bumps actSeq so a late act() rejection cannot pollute the active wait stage
  stage.setOutcome({ kind: 'network-error', label: '連線中斷', sub: '', actions: [{ action: 'retry', label: '重試' }] });
  const pending2 = stage.act('retry');
  sdk.emitPhase('preparing', 2000);
  rejectInFlight(Object.assign(new Error('late error 2'), { code: 'RATE_LIMITED' }));
  await pending2;
  assert.equal(stage.getState().phase, 'preparing');
  assert.equal(stage.getState().actionError, '', 'late rejection must not pollute new active phase');

  stage.dispose();
});

test('recovery boundary: auto-disables when game-core is passed or recovery:false is set, preventing duplicate sdk.generation.act calls', async () => {
  const sdk = makeFakeSdk({
    initial: {
      phase: 'idle',
      since: 0,
      outcome: { kind: 'filtered', label: '失敗', sub: '', actions: [{ action: 'retry', label: '重試' }] },
    },
  });
  const fakeGame = { on: () => () => {} };

  // Auto mode with game-core -> recoveryEnabled === false; ignores initial and incoming outcomes
  const withGame = createWaitStageCore({ sdk, game: fakeGame });
  assert.equal(withGame.recoveryEnabled, false);
  assert.equal(withGame.getState().recoveryEnabled, false);
  assert.equal(withGame.getState().outcome, null);
  assert.equal(withGame.getState().visible, false);

  withGame.start('thinking');
  sdk.emitOutcome({ kind: 'network-error', label: '連線中斷', sub: '', actions: [{ action: 'retry', label: '重試' }] });
  assert.equal(withGame.getState().phase, 'idle', 'hides wait stage when generation ends in failure');
  assert.equal(withGame.getState().outcome, null, 'does not store duplicate recovery outcome');
  assert.equal(withGame.getState().visible, false);

  const actRes = await withGame.act('retry');
  assert.equal(actRes.ok, false);
  assert.equal(actRes.code, 'RECOVERY_DISABLED');
  assert.equal(sdk.actCalls.length, 0, 'must never call sdk.generation.act when yielded to game-turn-ux');
  withGame.dispose();

  // Explicit recovery: false without game -> also disables recovery
  const noRecovery = createWaitStageCore({ sdk, recovery: false });
  assert.equal(noRecovery.recoveryEnabled, false);
  noRecovery.setOutcome({ kind: 'filtered', label: '失敗', sub: '', actions: [{ action: 'retry', label: '重試' }] });
  assert.equal(noRecovery.getState().outcome, null);
  assert.equal(noRecovery.getState().visible, false);
  noRecovery.dispose();
});
