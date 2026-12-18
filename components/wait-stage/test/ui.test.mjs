import test from 'node:test';
import assert from 'node:assert/strict';
import { createWaitStage } from '../src/index.mjs';

function makeFakeDom({ strictInnerHtml = true } = {}) {
  const styles = [];
  let doc;
  function makeNode(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const childList = [];
    const classes = new Set();
    let _text = '';
    const node = {
      tagName: tag.toUpperCase(),
      dataset: {},
      style: {},
      hidden: false,
      disabled: false,
      type: '',
      lang: '',
      id: '',
      parentNode: null,
      ownerDocument: null,
      get children() {
        const obj = { length: childList.length };
        childList.forEach((c, i) => { obj[i] = c; });
        obj[Symbol.iterator] = () => childList[Symbol.iterator]();
        return obj;
      },
      get firstChild() { return childList[0] || null; },
      get childNodes() { return childList; },
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, f) { const on = f === undefined ? !classes.has(c) : !!f; on ? classes.add(c) : classes.delete(c); return on; },
        contains(c) { return classes.has(c); },
      },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
      get textContent() { return childList.length === 0 ? _text : childList.map((c) => c.textContent).join(''); },
      set textContent(v) { childList.length = 0; _text = String(v ?? ''); },
      get innerHTML() { return ''; },
      set innerHTML(v) {
        if (strictInnerHtml) throw new Error('SECURITY VIOLATION: innerHTML must never be used in wait-stage');
        _text = String(v ?? '');
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      append(...nodes) {
        for (const n of nodes) {
          if (typeof n === 'string') {
            const tn = makeNode('#text');
            tn.textContent = n;
            tn.parentNode = node;
            childList.push(tn);
          } else if (n) {
            n.parentNode = node;
            childList.push(n);
          }
        }
      },
      appendChild(n) { node.append(n); return n; },
      prepend(...nodes) {
        for (let i = nodes.length - 1; i >= 0; i--) {
          const n = nodes[i];
          if (n) { n.parentNode = node; childList.unshift(n); }
        }
      },
      removeChild(n) {
        const i = childList.indexOf(n);
        if (i >= 0) { childList.splice(i, 1); n.parentNode = null; }
        return n;
      },
      remove() { if (node.parentNode) node.parentNode.removeChild(node); },
      addEventListener(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev).add(fn);
      },
      removeEventListener(ev, fn) { listeners.get(ev)?.delete(fn); },
      dispatch(ev) {
        for (const fn of [...(listeners.get(ev) || [])]) fn({ target: node });
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const match = (el) => {
          if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
          return el.tagName === sel.toUpperCase();
        };
        const walk = (el) => {
          for (const c of el.childNodes) {
            if (match(c)) out.push(c);
            walk(c);
          }
        };
        walk(node);
        return out;
      },
    };
    node.ownerDocument = doc;
    return node;
  }
  const head = { appendChild(s) { styles.push(s); }, children: styles };
  let container;
  doc = {
    head,
    createElement: (tag) => makeNode(tag),
    getElementById: (id) => styles.find((s) => s.id === id) || null,
    querySelector: (sel) => container.querySelector(sel),
    querySelectorAll: (sel) => container.querySelectorAll(sel),
    styles,
  };
  container = makeNode('div');
  return { doc, container };
}

test('createWaitStage renders XSS-safely, wires custom slot, local interaction buttons, and sync recovery action clicks', () => {
  const { doc, container } = makeFakeDom();
  const actCalls = [];
  let syncCall = false;
  const sdk = {
    user: { get: () => ({ locale: 'zh-Hant' }) },
    generation: {
      get: () => ({ phase: 'idle', since: 0, outcome: null }),
      act(action) {
        syncCall = true;
        actCalls.push(action);
        return Promise.resolve({ ok: true });
      },
    },
    on() {},
  };

  let slotDraws = 0;
  const stage = createWaitStage({
    sdk,
    banters: ['<script>alert(1)</script>艦橋正在分析訊號…'],
    interactions: [{ id: 'tea', label: '倒一杯茶', reply: '熱茶倒好了！' }],
  });

  const unmount = stage.mount(container, {
    mode: 'overlay',
    renderSlot(el, state) {
      slotDraws++;
      el.textContent = `slot:${state.phase}`;
    },
  });

  assert.equal(doc.styles.length, 1);
  assert.equal(doc.styles[0].id, 'hr-comp-wait-stage-css');
  assert.match(doc.styles[0].textContent, /@layer hr-comp/);
  assert.match(doc.styles[0].textContent, /\.hr-ws-btn--ghost\{min-height:44px/);
  assert.match(doc.styles[0].textContent, /\.hr-ws\[hidden\],\.hr-ws \[hidden\]\{display:none\}/);

  const root = container.querySelector('.hr-ws');
  assert.equal(root.hidden, true, 'hidden when idle with no outcome');

  // Enter summarizing phase
  stage.setPhase('summarizing', Date.now() - 4000);
  assert.equal(root.hidden, false);
  assert.ok(slotDraws >= 1);
  assert.ok(container.querySelector('.hr-ws-banter').textContent.includes('<script>alert(1)</script>'));
  assert.match(container.querySelector('.hr-ws-timer').textContent, /\ds/);

  // Click local interaction button
  const interactBtns = container.querySelectorAll('.hr-ws-act-btn');
  assert.equal(interactBtns.length, 1);
  interactBtns[0].dispatch('click');
  assert.equal(container.querySelector('.hr-ws-feedback').textContent, '熱茶倒好了！');

  // Show platform failure outcome with native action buttons
  stage.setOutcome({
    kind: 'filtered',
    label: '內容被過濾',
    sub: '可以改用非串流重試或切換線路。',
    actions: [
      { action: 'retry-stream-off', label: '關閉串流重試' },
      { action: 'switch-lane', label: '切換線路' },
    ],
  });
  const recoveryBtns = container.querySelectorAll('.hr-ws-recovery-btn');
  assert.equal(recoveryBtns.length, 2);
  assert.equal(recoveryBtns[0].textContent, '關閉串流重試');

  // Click recovery button -> synchronously triggers sdk.generation.act and preserves button node identity
  const firstBtnRef = recoveryBtns[0];
  recoveryBtns[0].dispatch('click');
  assert.equal(syncCall, true);
  assert.deepEqual(actCalls, ['retry-stream-off']);
  assert.equal(container.querySelectorAll('.hr-ws-recovery-btn')[0], firstBtnRef, 'recovery button node preserved in place');

  unmount();
  stage.dispose();
});

test('coexistence with official/game-turn-ux never renders duplicate recovery buttons in DOM', async () => {
  const { createTurnUx } = await import('../../game-turn-ux/src/index.mjs');
  const { container } = makeFakeDom({ strictInnerHtml: false });
  const gameHandlers = new Map();
  let pendingTurn = null;
  const fakeGame = {
    locked: null,
    on(ev, fn) {
      if (!gameHandlers.has(ev)) gameHandlers.set(ev, new Set());
      gameHandlers.get(ev).add(fn);
      return () => gameHandlers.get(ev)?.delete(fn);
    },
    emit(ev, payload) {
      for (const fn of gameHandlers.get(ev) || []) fn(payload);
    },
    turn: {
      run: () => {
        pendingTurn = { step: 'judge' };
        return Promise.resolve({ rows: [{ step: 'judge', channel: 'context', status: 'unknown', error: 'timeout' }] });
      },
      pending: () => pendingTurn,
      resume: () => Promise.resolve(null),
      reconcile: () => Promise.resolve({ ok: true }),
    },
  };
  const actCalls = [];
  const sdk = {
    user: { get: () => ({ locale: 'zh-Hant' }) },
    generation: {
      get: () => ({ phase: 'idle', since: 0, outcome: null }),
      act(action) { actCalls.push(action); return Promise.resolve({ ok: true }); },
    },
    on() {},
  };

  // Mount real game-turn-ux banner in the same container
  const turnUx = createTurnUx({ game: fakeGame, sdk });
  const removeBanner = turnUx.renderBanner(container);

  // Even if author mounts wait-stage WITHOUT passing `game`, auto-detection of `.hr-turn-bar` suppresses duplicate recovery buttons
  const waitSlot = container.ownerDocument.createElement('div');
  container.appendChild(waitSlot);
  const stage = createWaitStage({ sdk, banters: ['等待演出中…'] });
  const unmount = stage.mount(waitSlot);

  // While waiting, wait-stage shows normal wait staging
  stage.start('thinking');
  assert.equal(waitSlot.querySelector('.hr-ws').hidden, false);

  // When a failure happens on both game-turn-ux and sdk.generation.outcome:
  await turnUx.execute([{ step: 'judge' }]);
  stage.setOutcome({
    kind: 'network-error',
    label: '連線中斷',
    sub: '請重試',
    actions: [{ action: 'retry', label: '重試' }],
  });

  // game-turn-ux owns the single recovery/reconcile button; wait-stage renders ZERO recovery buttons and hides
  const turnBar = container.querySelector('.hr-turn-bar');
  assert.ok(turnBar, 'game-turn-ux banner is mounted');
  assert.equal(turnBar.querySelectorAll('.hr-turn-btn').length, 1, 'game-turn-ux owns the single recovery button');
  assert.equal(waitSlot.querySelectorAll('.hr-ws-recovery-btn').length, 0, 'wait-stage must NOT render duplicate recovery buttons');
  assert.equal(waitSlot.querySelector('.hr-ws').hidden, true, 'wait-stage hides cleanly when yielding outcome to game-turn-ux');
  assert.equal(actCalls.length, 0);

  unmount();
  stage.dispose();
  removeBanner();
  turnUx.dispose();
});
