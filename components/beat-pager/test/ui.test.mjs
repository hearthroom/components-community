import test from 'node:test';
import assert from 'node:assert/strict';
import { createBeatPager, BEAT_TEXT, beatLocale, FORBIDDEN_COPY } from '../src/index.mjs';

function makeFakeDom() {
  const styles = [];
  let activeElement = null;
  function makeNode(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const childList = [];
    const classes = new Set();
    let _text = '';
    const node = {
      tagName: tag.toUpperCase(),
      dataset: {},
      style: {
        _props: new Map(),
        setProperty(k, v) { this._props.set(k, String(v)); },
        getPropertyValue(k) { return this._props.get(k) || ''; },
        removeProperty(k) { this._props.delete(k); },
      },
      hidden: false,
      disabled: false,
      type: '',
      lang: '',
      id: '',
      parentNode: null,
      ownerDocument: null,
      get children() {
        // HTMLCollection-like object (no .some() method, matching real browsers)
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
      get textContent() {
        if (childList.length === 0) return _text;
        return childList.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        childList.length = 0;
        _text = String(v ?? '');
      },
      get innerHTML() { return ''; },
      set innerHTML(_v) {
        throw new Error('SECURITY VIOLATION: innerHTML must never be used in beat-pager');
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
      removeChild(n) {
        const i = childList.indexOf(n);
        if (i >= 0) { childList.splice(i, 1); n.parentNode = null; }
        return n;
      },
      remove() {
        if (node.parentNode) node.parentNode.removeChild(node);
      },
      addEventListener(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev).add(fn);
      },
      removeEventListener(ev, fn) {
        listeners.get(ev)?.delete(fn);
      },
      dispatch(ev, eventObj = {}) {
        const e = { target: node, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...eventObj };
        for (const fn of [...(listeners.get(ev) || [])]) fn(e);
        return e;
      },
      querySelector(sel) {
        return node.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const match = (el) => {
          if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
          if (sel.startsWith('[')) {
            const m = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(sel);
            if (!m) return false;
            return m[2] === undefined ? el.getAttribute(m[1]) !== null : el.getAttribute(m[1]) === m[2];
          }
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

  const head = {
    appendChild(s) { styles.push(s); },
    children: styles,
  };
  const docListeners = new Map();
  const doc = {
    head,
    get activeElement() { return activeElement; },
    set activeElement(el) { activeElement = el; },
    createElement: (tag) => makeNode(tag),
    getElementById: (id) => styles.find((s) => s.id === id) || null,
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      docListeners.get(ev)?.delete(fn);
    },
    dispatch(ev, eventObj = {}) {
      const e = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...eventObj };
      for (const fn of [...(docListeners.get(ev) || [])]) fn(e);
      return e;
    },
    styles,
  };
  const container = makeNode('div');
  return { doc, container };
}

test('createBeatPager renders purely via textContent (XSS-safe), deduplicates CSS, clears speaker color on fallback, and guards button keyboard focus', () => {
  const { doc, container } = makeFakeDom();
  const pager = createBeatPager({
    locale: 'zh-Hant',
    reducedMotion: true,
    speakerColors: { 梅普露: '#ff6d97' },
    parser: { speakers: ['梅普露'] },
  });
  const unmount = pager.mount(container);

  assert.equal(doc.styles.length, 1);
  assert.equal(doc.styles[0].id, 'hr-comp-beat-pager-css');
  assert.match(doc.styles[0].textContent, /@layer hr-comp/);
  assert.match(doc.styles[0].textContent, /\.hr-bp \[hidden\]\{display:none\}/);

  // Inject malicious HTML payload inside dialogue -> must render strictly as plain text (no innerHTML!)
  pager.setPage('m-xss', '梅普露（笑）「<img src=x onerror=alert(1)>測試」\n路人甲（驚訝）「快跑！」\n下一拍。', { complete: true });
  const box = container.querySelector('.hr-bp-body');
  assert.ok(box.textContent.includes('<img src=x onerror=alert(1)>測試'));
  const speaker = container.querySelector('.hr-bp-speaker');
  assert.equal(speaker.textContent, '梅普露');
  assert.equal(speaker.style.getPropertyValue('--hr-bp-speaker'), '#ff6d97');

  // Tap on stage advances to beat 1 (unregistered NPC) -> inline speaker color MUST be removed
  const stage = container.querySelector('.hr-bp-stage');
  stage.dispatch('click');
  assert.equal(pager.getState().index, 1);
  assert.equal(speaker.textContent, '路人甲');
  assert.equal(speaker.style.getPropertyValue('--hr-bp-speaker'), '', 'speaker color must not leak to unknown speaker');

  // Keyboard ignored while focused inside an input/textarea or on a button (no Enter/Space hijack)
  const fakeInput = doc.createElement('textarea');
  doc.activeElement = fakeInput;
  doc.dispatch('keydown', { key: 'ArrowLeft', target: fakeInput });
  assert.equal(pager.getState().index, 1, 'keyboard shortcut does not steal focus from textarea');

  const nextBtn = container.querySelector('.hr-bp-btn--primary');
  doc.activeElement = nextBtn;
  const btnEv = doc.dispatch('keydown', { key: ' ', target: nextBtn });
  assert.equal(btnEv.defaultPrevented, false, 'Space on focused button is not hijacked');
  assert.equal(pager.getState().index, 1, 'focused button Enter/Space does not double-fire core.next()');

  // Modifier combos are ignored
  doc.activeElement = null;
  doc.dispatch('keydown', { key: 'ArrowLeft', metaKey: true, target: stage });
  assert.equal(pager.getState().index, 1);

  // Keyboard works when focus is not in an input or button
  doc.dispatch('keydown', { key: 'ArrowLeft', target: stage });
  assert.equal(pager.getState().index, 0);

  unmount();
  pager.dispose();
});

test('bindSdk accepts real sandbox role "ai", treats cold-start replay as history, and treats live non-streaming replies as live', () => {
  const handlers = new Map();
  const coldMessages = [{ id: 'old-1', role: 'ai', content: '歷史舊訊息。' }];
  const sdk = {
    user: { get: () => ({ locale: 'en' }) },
    on(ev, fn) {
      if (!handlers.has(ev)) handlers.set(ev, new Set());
      handlers.get(ev).add(fn);
      // Real sandbox replays completed messages synchronously on message:done registration
      if (ev === 'message:done') {
        for (const m of coldMessages) fn(m);
      }
    },
    emit(ev, payload) {
      for (const fn of handlers.get(ev) || []) fn(payload);
    },
  };

  const pager = createBeatPager({ sdk, reducedMotion: true });
  const unbind = pager.bindSdk(sdk);

  // Cold-start replay rendered in history mode (no animation)
  assert.equal(pager.getState().key, 'old-1');
  assert.equal(pager.getState().isHistory, true);

  // User message is ignored by default
  sdk.emit('message:done', { id: 'u1', role: 'user', content: '玩家說的話' });
  assert.equal(pager.getState().key, 'old-1');

  // Live streaming reply with real sandbox role: 'ai'
  sdk.emit('message:stream', { id: 'a1', role: 'ai', content: '第一句。\n第二句。\n半截' });
  assert.equal(pager.getState().key, 'a1');
  assert.equal(pager.getState().complete, false);
  assert.equal(pager.getState().isHistory, false);
  assert.equal(pager.getState().total, 2);

  // Live done unlocks all beats
  sdk.emit('message:done', { id: 'a1', role: 'ai', content: '第一句。\n第二句。\n第三句。' });
  assert.equal(pager.getState().complete, true);
  assert.equal(pager.getState().isHistory, false);
  assert.equal(pager.getState().total, 3);

  // Live NON-streaming reply (e.g. after retry-stream-off, no prior message:stream) stays live (isHistory: false)
  sdk.emit('message:done', { id: 'a2', role: 'ai', content: '非串流回覆。' });
  assert.equal(pager.getState().key, 'a2');
  assert.equal(pager.getState().isHistory, false);

  // Conversation switch resets cleanly
  sdk.emit('conversation:switch', { conversationId: 'conv-2' });
  assert.equal(pager.getState().key, '');
  assert.equal(pager.getState().total, 0);

  unbind();
  pager.dispose();
});

test('five-language copy is complete and complies with cost/free forbidden-copy policy', () => {
  const locales = ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko'];
  const keys = Object.keys(BEAT_TEXT['zh-Hant']).sort();
  for (const l of locales) {
    assert.deepEqual(Object.keys(BEAT_TEXT[l]).sort(), keys, `${l} has all keys`);
    for (const [k, v] of Object.entries(BEAT_TEXT[l])) {
      assert.equal(typeof v, 'string');
      assert.ok(v.length > 0, `${l}.${k} non-empty`);
      assert.doesNotMatch(v, FORBIDDEN_COPY, `${l}.${k} forbidden copy`);
    }
  }
  assert.equal(beatLocale('zh-TW'), 'zh-Hant');
  assert.equal(beatLocale('zh-CN'), 'zh-Hans');
  assert.equal(beatLocale('ja-JP'), 'ja');
  assert.equal(beatLocale('ko-KR'), 'ko');
  assert.equal(beatLocale('fr-FR'), 'en');
});

test('beat-pager yields keyboard shortcuts to active dialogs, uses locale quotes, and unbind() detaches dispose', () => {
  const { doc, container } = makeFakeDom();
  let dialogOpen = false;
  doc.querySelector = (sel) => (dialogOpen && sel.includes('[role="dialog"]') ? { contains: () => false } : null);

  const pager = createBeatPager({ locale: 'en', reducedMotion: true, parser: { speakers: ['Alice'] } });
  const unmount = pager.mount(container);
  pager.setPage('en-1', 'Alice: "Hello there!"\nSecond line.', { complete: true });
  assert.equal(container.querySelector('.hr-bp-body').textContent, '“Hello there!”');

  dialogOpen = true;
  const stage = container.querySelector('.hr-bp-stage');
  doc.dispatch('keydown', { key: 'ArrowRight', target: stage });
  assert.equal(pager.getState().index, 0, 'does not advance behind open modal dialog');

  dialogOpen = false;
  doc.dispatch('keydown', { key: 'ArrowRight', target: stage });
  assert.equal(pager.getState().index, 1);

  const handlers = new Map();
  let unsubCount = 0;
  const sdk = {
    on(ev, fn) {
      handlers.set(ev, fn);
      return () => { unsubCount++; };
    },
  };
  const unbind = pager.bindSdk(sdk);
  unbind();
  assert.ok(unsubCount >= 4, 'unbind calls returned sdk unsubscribe hooks');
  handlers.get('dispose')?.();
  assert.equal(pager.next(), 'ended', 'unbound pager is not disposed by old sdk dispose event');

  unmount();
  pager.dispose();
});

test('bindSdk treats early-boot pre-ready and post-switch batches as history, pauses aria-live while typing, and yields Space when ended', () => {
  const { doc, container } = makeFakeDom();
  const handlers = new Map();
  let genPhase = 'idle';
  const sdk = {
    user: { get: () => ({ locale: 'zh-Hant' }) },
    generation: { get: () => ({ phase: genPhase, since: 0, outcome: null }) },
    on(ev, fn) {
      if (!handlers.has(ev)) handlers.set(ev, new Set());
      handlers.get(ev).add(fn);
      return () => handlers.get(ev)?.delete(fn);
    },
    emit(ev, payload) {
      for (const fn of handlers.get(ev) || []) fn(payload);
    },
  };

  const pager = createBeatPager({ sdk, reducedMotion: false, charsPerSecond: 30 });
  const unmount = pager.mount(container);
  const unbind = pager.bindSdk(sdk);

  // Early boot: host sends historical messages asynchronously BEFORE ready -> must be history (no typewriter)
  sdk.emit('message:done', { id: 'boot-1', role: 'ai', content: '開場歷史訊息。' });
  assert.equal(pager.getState().isHistory, true);
  assert.equal(pager.getState().typing, false);
  assert.equal(container.querySelector('.hr-bp-body').getAttribute('aria-live'), 'polite');
  sdk.emit('ready', {});

  // Live non-streaming reply after ready -> animates, and aria-live pauses during typing
  genPhase = 'thinking';
  sdk.emit('generation:phase', { phase: 'thinking', since: 100 });
  genPhase = 'idle';
  sdk.emit('generation:phase', { phase: 'idle', since: 0 });
  sdk.emit('message:done', { id: 'live-1', role: 'ai', content: '這是一段即時送達的新對話內容。' });
  assert.equal(pager.getState().isHistory, false);
  assert.equal(pager.getState().typing, true);
  assert.equal(container.querySelector('.hr-bp-body').getAttribute('aria-live'), 'off');

  pager.finishTyping();
  assert.equal(container.querySelector('.hr-bp-body').getAttribute('aria-live'), 'polite');
  pager.next(); // ended
  assert.equal(pager.getState().ended, true);

  // Space when ended must NOT preventDefault page scroll
  const spaceEv = doc.dispatch('keydown', { key: ' ', target: container.querySelector('.hr-bp-stage') });
  assert.equal(spaceEv.defaultPrevented, false);

  // Post conversation:switch historical batch while generation is idle -> history mode
  sdk.emit('conversation:switch', { conversationId: 'conv-3' });
  sdk.emit('message:done', { id: 'c3-old', role: 'ai', content: '新對話的歷史紀錄。' });
  assert.equal(pager.getState().isHistory, true);
  assert.equal(pager.getState().typing, false);

  unbind();
  unmount();
  pager.dispose();
});
