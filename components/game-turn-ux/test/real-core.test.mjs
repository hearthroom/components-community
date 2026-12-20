// game-turn-ux driven by the real official/game-core direct turn path (not a fake game).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../../game-core/src/index.mjs';
import { definition, fixture, model, planSteps, tool } from '../../game-core/conformance/fixture.mjs';
import { createTurnUxCore } from '../src/core.mjs';
import { createTurnUx } from '../src/index.mjs';
import { TURN_TEXT } from '../src/copy.mjs';

function defNoFallback() {
  const base = definition();
  return {
    ...base,
    steps: {
      ...base.steps,
      resolve: { version: 1, channel: 'context', context: 'turn', tool, purpose: 'resolve' },
    },
  };
}

function fakeDom() {
  const makeEl = (tag) => {
    const listeners = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      className: '',
      hidden: false,
      lang: '',
      id: '',
      textContent: '',
      innerHTML: '',
      dataset: {},
      attributes: {},
      children: [],
      parentNode: null,
      ownerDocument: null,
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return this.attributes[k]; },
      append(...nodes) {
        for (const n of nodes) {
          n.parentNode = this;
          this.children.push(n);
        }
      },
      appendChild(n) {
        this.append(n);
        return n;
      },
      prepend(...nodes) {
        for (const n of nodes.reverse()) {
          n.parentNode = this;
          this.children.unshift(n);
        }
      },
      remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
        this.parentNode = null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      click() {
        for (const fn of listeners.get('click') || []) fn();
      },
      findAll(pred) {
        const out = [];
        const walk = (node) => {
          if (pred(node)) out.push(node);
          for (const c of node.children) walk(c);
        };
        walk(this);
        return out;
      },
    };
    return el;
  };
  const head = makeEl('head');
  const doc = {
    head,
    getElementById: (id) => head.children.find((c) => c.id === id) || null,
    createElement(tag) {
      const el = makeEl(tag);
      el.ownerDocument = doc;
      return el;
    },
  };
  head.ownerDocument = doc;
  const container = doc.createElement('div');
  return { doc, container };
}

async function run(failure) {
  const f = fixture();
  if (failure) f.sdk.context.run = async () => { throw Object.assign(new Error(failure.code), failure); };
  const game = createGame(definition(), f.sdk, { seed: 'seed' });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  const timers = [];
  const ux = createTurnUxCore({ autoRetry: 0, game, setTimer: (fn, ms) => { timers.push(ms); return timers.length; }, clearTimer: () => {} });
  const result = await ux.execute(planSteps);
  return { state: ux.getState(), result, f, timers };
}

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

test('a successful turn runs once with no quote or batch and returns to ready', async () => {
  const { state, result, f } = await run(null);
  assert.equal(state.status, 'ready');
  assert.deepEqual(result.rows.map((r) => r.status), ['applied']);
  assert.equal(f.calls.filter(([k]) => k === 'run').length, 1);
  assert.equal(f.calls.some(([k]) => k === 'quote' || k === 'plan' || k === 'open'), false);
});

test('platform refusals map to their statuses with nothing charged', async () => {
  for (const [code, status] of [['INSUFFICIENT', 'insufficient'], ['MODEL_UNSUPPORTED', 'tool_unsupported'], ['RATE_LIMITED', 'rate_limited']]) {
    const { state, result } = await run({ code });
    assert.equal(state.status, status, code);
    assert.deepEqual(result.rows.map((r) => [r.status, r.charged]), [['stopped', 0]], code);
  }
});

test('a rate limit with a wait time counts it down; without one it clears quietly', async () => {
  const timed = await run({ code: 'RATE_LIMITED', data: { retryAfter: 7 } });
  assert.equal(timed.state.retryAfterSec, 7);
  assert.deepEqual(timed.timers, [1000]);
  const quiet = await run({ code: 'RATE_LIMITED' });
  assert.equal(quiet.state.retryAfterSec, undefined);
  assert.deepEqual(quiet.timers, [15000]);
});

test('a network failure with an unknown outcome asks the player to check progress', async () => {
  const { state } = await run({ code: 'NETWORK' });
  assert.equal(state.status, 'needs_reconcile');
});

test('upstream 5xx settled failure shows canRetry and ux.retry recovers with zero extra code', async () => {
  const f = fixture();
  let failOnce = true;
  f.sdk.context.run = async (_id, vars) => {
    const callId = f.admit(vars);
    if (failOnce) {
      failOnce = false;
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
      return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
    }
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
    return { ...model(4), callId };
  };
  const game = createGame(defNoFallback(), f.sdk, { seed: 'ux-5xx' });
  await game.save.restore();
  assert.equal(game.save.startNew('ux-5xx'), true);

  const { container } = fakeDom();
  const ux = createTurnUx({ autoRetry: 0, game, locale: 'zh-Hant' });
  const unmount = ux.renderBanner(container);
  await ux.execute([{ step: 'resolve', actorLabel: '2 號' }]);

  assert.equal(ux.getState().status, 'failed_uncharged');
  assert.equal(ux.getState().canRetry, true);
  assert.equal(ux.getState().canSwitchModel, undefined);
  const retryBtns = container.findAll((n) => n.dataset?.action === 'retry');
  const switchBtns = container.findAll((n) => n.dataset?.action === 'switch-model');
  assert.equal(retryBtns.length, 1);
  assert.equal(retryBtns[0].textContent, '重試');
  assert.equal(switchBtns.length, 0, 'no switch-model button when platform picker is absent');

  const retried = await ux.retry();
  assert.equal(retried.rows[0].status, 'applied');
  assert.equal(ux.getState().status, 'ready');
  assert.equal(game.state.value, 4);
  unmount();
  ux.dispose();
});

test('mid-flight disconnect with barrier: true still shows reconcile for context steps, survives offline recheck, then retries cleanly', async () => {
  const f = fixture();
  let offline = true;
  const origInstances = f.sdk.context.instances;
  f.sdk.context.run = async (_id, vars) => {
    if (offline) throw Object.assign(new Error('Offline'), { code: 'NETWORK' });
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
    return { ...model(5), callId };
  };
  const game = createGame(defNoFallback(), f.sdk, { seed: 'ux-net' });
  await game.save.restore();
  assert.equal(game.save.startNew('ux-net'), true);

  const ux = createTurnUxCore({ autoRetry: 0, game, barrier: true });
  await ux.execute(planSteps);
  assert.equal(ux.getState().status, 'needs_reconcile', 'barrier: true must still reconcile context steps');

  // Reconcile while still offline keeps needs_reconcile
  f.sdk.context.instances = async () => { throw Object.assign(new Error('Still offline'), { code: 'NETWORK' }); };
  await ux.reconcile();
  assert.equal(ux.getState().status, 'needs_reconcile');

  // Reconnect -> reconcile finds unsubmitted -> exposes retry -> retry succeeds
  offline = false;
  f.sdk.context.instances = origInstances;
  await ux.reconcile();
  assert.equal(ux.getState().status, 'failed_charged');
  assert.equal(ux.getState().charge, 'unknown');
  assert.equal(ux.getState().canRetry, true);

  const done = await ux.retry();
  assert.equal(done.rows[0].status, 'applied');
  assert.equal(ux.getState().status, 'ready');
  assert.equal(game.state.value, 5);
  ux.dispose();
});

test('renderBanner shows Switch model button when sdk.model.openPicker or onSwitchModel is available', async () => {
  const f = fixture();
  f.sdk.context.run = async () => { throw Object.assign(new Error('Unsupported'), { code: 'MODEL_UNSUPPORTED' }); };
  let pickerOpened = 0;
  f.sdk.model = { get: () => ({ name: 'M', cost: '1', capabilities: {} }), openPicker: async () => { pickerOpened += 1; } };
  const game = createGame(defNoFallback(), f.sdk, { seed: 'ux-picker' });
  await game.save.restore();
  assert.equal(game.save.startNew('ux-picker'), true);

  const { container } = fakeDom();
  const ux = createTurnUx({ game, sdk: f.sdk, locale: 'en' });
  ux.renderBanner(container);
  await ux.execute(planSteps);

  assert.equal(ux.getState().status, 'tool_unsupported');
  // 12-20: the same model is refused again, so Retry waits until the player has switched.
  assert.equal(ux.getState().canRetry, undefined);
  assert.equal(ux.getState().canSwitchModel, true);
  assert.equal(container.findAll((n) => n.dataset?.action === 'retry').length, 0);
  const switchBtn = container.findAll((n) => n.dataset?.action === 'switch-model')[0];
  assert.ok(switchBtn);
  assert.equal(switchBtn.textContent, 'Switch model');
  assert.equal(container.findAll((n) => n.className === 'hr-turn-text')[0].textContent, TURN_TEXT.en.e_model_tools,
    'the button opens the picker, so the line does not point at the model button above');
  switchBtn.click();
  await until(() => pickerOpened > 0, 'the model picker');
  assert.equal(pickerOpened, 1);
  await until(() => ux.getState().canRetry === true, 'Retry after the switch');
  assert.equal(container.findAll((n) => n.dataset?.action === 'retry').length, 1);
  ux.dispose();
});

test("a failure report names the seat's model the card gives, and the chat model as the chat model", async () => {
  const f = fixture();
  f.sdk.context.run = async () => { throw Object.assign(new Error('Unsupported'), { code: 'MODEL_UNSUPPORTED' }); };
  f.sdk.model = { get: () => ({ name: 'Chat Model', cost: '1', capabilities: {} }), openPicker: async () => {} };
  const game = createGame(defNoFallback(), f.sdk, { seed: 'ux-seat-model' });
  await game.save.restore();
  assert.equal(game.save.startNew('ux-seat-model'), true);
  const seen = [];
  const ux = createTurnUx({ game, sdk: f.sdk, locale: 'en', seatModel: (state) => { seen.push(state.error?.step); return 'Seat Model · Lane 2'; } });
  await ux.execute(planSteps);
  const report = ux.reportText();
  assert.match(report, /^seat model: Seat Model · Lane 2$/m);
  assert.match(report, /^chat model: Chat Model$/m);
  assert.doesNotMatch(report, /^model: /m);
  assert.equal(seen.at(-1), planSteps[0].step, 'the card is told which step failed');
  const plain = createTurnUx({ game, sdk: f.sdk, locale: 'en' });
  assert.doesNotMatch(plain.reportText(), /seat model/);
  ux.dispose();
  plain.dispose();
});

test('rate_limited countdown transitions to retryable failure when turn is still waiting so auto-driven cards do not stall', async () => {
  const f = fixture();
  let limited = true;
  f.sdk.context.run = async (_id, vars) => {
    if (limited) {
      limited = false;
      throw Object.assign(new Error('Limit'), { code: 'RATE_LIMITED', data: { retryAfter: 2 } });
    }
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 1 });
    return { ...model(3), callId };
  };
  const game = createGame(defNoFallback(), f.sdk, { seed: 'ux-rl' });
  await game.save.restore();
  assert.equal(game.save.startNew('ux-rl'), true);

  const queue = [];
  const ux = createTurnUxCore({ autoRetry: 0, game, setTimer: (fn) => { queue.push(fn); return queue.length; }, clearTimer: () => { queue.length = 0; } });
  await ux.execute(planSteps);
  assert.equal(ux.getState().status, 'rate_limited');
  assert.equal(ux.getState().retryAfterSec, 2);
  queue.shift()();
  assert.equal(ux.getState().retryAfterSec, 1);
  queue.shift()();
  assert.equal(ux.getState().status, 'failed_uncharged');
  assert.equal(ux.getState().canRetry, true);

  const retried = await ux.retry();
  assert.equal(retried.rows[0].status, 'applied');
  assert.equal(ux.getState().status, 'ready');
  assert.equal(game.state.value, 3);
  ux.dispose();
});

test('reload restore hydrates retryable failure state and route:invalidate clears it', async () => {
  const f = fixture();
  f.sdk.context.run = async (_id, vars) => {
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
    return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
  };
  const first = createGame(defNoFallback(), f.sdk, { seed: 'ux-reload' });
  await first.save.restore();
  assert.equal(first.save.startNew('ux-reload'), true);
  await first.turn.run(planSteps);

  const reopened = createGame(defNoFallback(), f.sdk, { seed: 'other' });
  const ux = createTurnUxCore({ game: reopened });
  assert.equal(await reopened.save.restore(), true);
  assert.equal(ux.getState().status, 'failed_uncharged');
  assert.equal(ux.getState().canRetry, true);

  reopened.save.startNew('fresh');
  assert.equal(ux.getState().status, 'ready');
  ux.dispose();
});

test('reload restore preserves charged failure honesty (failed_charged, never claims uncharged)', async () => {
  const f = fixture();
  f.sdk.context.run = async (_id, vars) => {
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 1 });
    return { callId, status: 'complete', text: 'bad', charged: 1, settled: true, toolCall: { valid: false, name: 'step', args: {} } };
  };
  const first = createGame(defNoFallback(), f.sdk, { seed: 'ux-reload-charged' });
  await first.save.restore();
  assert.equal(first.save.startNew('ux-reload-charged'), true);
  await first.turn.run(planSteps);
  assert.equal(first.turn.retryable()?.charge, 'some');

  const reopened = createGame(defNoFallback(), f.sdk, { seed: 'other' });
  const ux = createTurnUxCore({ game: reopened });
  assert.equal(await reopened.save.restore(), true);
  assert.equal(ux.getState().status, 'failed_charged');
  assert.equal(ux.getState().charge, 'some');
  assert.equal(ux.getState().canRetry, true);
  ux.dispose();
});

test('dismissible: false omits the close button while keeping retry and switch-model actions', async () => {
  const f = fixture();
  f.sdk.context.run = async (_id, vars) => {
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
    return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
  };
  const game = createGame(defNoFallback(), f.sdk, { seed: 'ux-nodismiss' });
  await game.save.restore();
  assert.equal(game.save.startNew('ux-nodismiss'), true);

  const dom = fakeDom();
  const ux = createTurnUx({ game, sdk: f.sdk, locale: 'zh-Hant', dismissible: false, onSwitchModel: () => {} });
  const remove = ux.renderBanner(dom.container);
  await ux.execute(planSteps);
  const actions = dom.container.children[0].children[2].children.map((b) => b.dataset.action);
  assert.deepEqual(actions, ['retry', 'switch-model']);
  remove();
  ux.dispose();
});

test('repair success, repair-pending, and rate-limited cooldown preserve charge honesty and needs_reconcile', async () => {
  const err = (code) => Object.assign(new Error(code), { code, retryAfter: 1 });
  const expected = {
    limit: 'failed_charged',
    repaired: 'ready',
    unsettled: 'needs_reconcile',
    zero: 'failed_uncharged',
    paidRepair: 'failed_charged',
    repairedPending: 'needs_reconcile',
  };
  for (const mode of Object.keys(expected)) {
    const f = fixture();
    let n = 0;
    let tick = null;
    f.sdk.context.run = async (_id, vars) => {
      n += 1;
      if (mode === 'repairedPending' && n > 1) {
        if (n === 2) f.admit(vars);
        throw err('NETWORK');
      }
      if (mode === 'unsettled') {
        if (n === 1) f.admit(vars);
        if (n <= 2) throw err('NETWORK');
        throw err('RATE_LIMITED');
      }
      if (((mode === 'limit' || mode === 'paidRepair') && n === 2) || mode === 'zero') {
        throw err('RATE_LIMITED');
      }
      const callId = f.admit(vars);
      const m = model(['repaired', 'paidRepair', 'repairedPending'].includes(mode) && n === 1 ? 0 : 2);
      f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: m.status, settled: true, charged: m.charged });
      return { ...m, callId };
    };
    const game = createGame(defNoFallback(), f.sdk, { seed: `ux-${mode}` });
    await game.save.restore();
    assert.equal(game.save.startNew(`ux-${mode}`), true);
    const ux = createTurnUxCore({ autoRetry: 0, game, setTimer: (fn) => { tick = fn; return 1; }, clearTimer: () => {} });
    await ux.execute(mode === 'limit' ? [...planSteps, ...planSteps] : planSteps);
    if (mode === 'unsettled') await ux.reconcile();
    if (tick) tick();
    assert.equal(ux.getState().status, expected[mode], `mode=${mode}`);
    ux.dispose();
  }
});

test('renderBanner omits Skip when onSkip is absent and wires Skip button when onSkip is provided', async () => {
  const f1 = fixture();
  f1.sdk.context.run = async (_id, vars) => {
    const callId = f1.admit(vars);
    f1.transcript.contexts.push({ role: 'assistant', seq: f1.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
    return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
  };
  const g1 = createGame(defNoFallback(), f1.sdk, { seed: 'ux-no-skip' });
  await g1.save.restore();
  assert.equal(g1.save.startNew('ux-no-skip'), true);

  const dom1 = fakeDom();
  const ux1 = createTurnUx({ autoRetry: 0, game: g1, sdk: f1.sdk, locale: 'zh-Hant', dismissible: false, onSwitchModel: () => {} });
  const rm1 = ux1.renderBanner(dom1.container);
  await ux1.execute(planSteps);
  assert.equal(ux1.getState().canSkip, undefined);
  assert.deepEqual(dom1.container.findAll((n) => n.dataset?.action).map((n) => n.dataset.action), ['retry', 'switch-model', 'copy-report'],
    'Skip is absent; the error details carry their own copy button');
  rm1();
  ux1.dispose();

  const f2 = fixture();
  let runCount = 0;
  f2.sdk.context.run = async (_id, vars) => {
    runCount += 1;
    const callId = f2.admit(vars);
    f2.transcript.contexts.push({ role: 'assistant', seq: f2.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
    return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
  };
  const g2 = createGame(defNoFallback(), f2.sdk, { seed: 'ux-with-skip' });
  await g2.save.restore();
  assert.equal(g2.save.startNew('ux-with-skip'), true);

  let skipped = 0;
  let seenState = null;
  const dom2 = fakeDom();
  const ux2 = createTurnUx({ autoRetry: 0,
    game: g2,
    sdk: f2.sdk,
    locale: 'zh-Hant',
    dismissible: false,
    onSwitchModel: () => {},
    onSkip: (st) => {
      skipped += 1;
      seenState = st;
      // Card plays its own rule-book move; game-turn-ux never applies a fallback on its own.
      g2.dispatch('move', { by: 1 }, { source: 'system' });
    },
  });
  const rm2 = ux2.renderBanner(dom2.container);
  await ux2.execute(planSteps);
  assert.equal(ux2.getState().status, 'failed_uncharged');
  assert.equal(ux2.getState().canSkip, true);
  const btns = dom2.container.findAll((n) => n.dataset?.action);
  assert.deepEqual(btns.map((n) => n.dataset.action), ['retry', 'switch-model', 'skip', 'copy-report']);
  const skipBtn = btns.find((n) => n.dataset.action === 'skip');
  assert.equal(skipBtn.textContent, '跳過');
  assert.match(skipBtn.className, /hr-turn-btn--secondary/);
  assert.equal(g2.state.value, 0, 'component must not auto-apply fallback before player clicks Skip');

  skipBtn.click();
  await until(() => g2.state.value === 1, 'the card to apply its own move');
  assert.equal(skipped, 1);
  assert.equal(seenState.status, 'failed_uncharged');
  assert.equal(g2.state.value, 1, 'card onSkip applied its own fallback move');
  assert.equal(ux2.getState().status, 'ready');
  assert.equal(runCount, 1, 'skip must not trigger another AI call');
  rm2();
  ux2.dispose();
});

test('O3: refresh clears a stale failure banner to ready when barrier: true and game becomes locked', async () => {
  const f = fixture();
  f.sdk.context.run = async (_id, vars) => {
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 0 });
    return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
  };
  const game = createGame(defNoFallback(), f.sdk, { seed: 'o3-lock' });
  await game.save.restore();
  assert.equal(game.save.startNew('o3-lock'), true);
  const ux = createTurnUxCore({ game, barrier: true });
  await ux.execute(planSteps);
  assert.equal(ux.getState().status, 'failed_uncharged');

  // Another tab advances paid history; a background checkpoint locks the page.
  const otherVars = { hg: { execution: 'other-tab', operation: `hg:${defNoFallback().id}:other-tab:2:0:0` } };
  const callId = f.admit(otherVars);
  f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
  await game.save.checkpoint('bg');
  assert.equal(game.locked, 'newer_progress');
  ux.refresh();
  assert.equal(ux.getState().status, 'ready');
  ux.dispose();
});
