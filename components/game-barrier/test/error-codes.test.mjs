// Each barrier panel names its failure with the same short code game-turn-ux uses.
import test from 'node:test';
import assert from 'node:assert/strict';

function makeEl(tag) {
  const listeners = new Map();
  const el = {
    tagName: tag.toUpperCase(), className: '', textContent: '', innerHTML: '', id: '', lang: '', tabIndex: 0,
    dataset: {}, style: { setProperty() {}, removeProperty() {} }, attributes: {}, children: [], parentNode: null, isConnected: true,
    setAttribute(k, v) { this.attributes[k] = String(v); }, getAttribute(k) { return this.attributes[k]; },
    hasAttribute(k) { return k in this.attributes; }, removeAttribute(k) { delete this.attributes[k]; },
    append(...nodes) { for (const n of nodes) { if (typeof n === 'string') continue; n.parentNode = this; this.children.push(n); } },
    appendChild(n) { this.append(n); return n; }, prepend(...nodes) { for (const n of nodes) { n.parentNode = this; this.children.unshift(n); } },
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((c) => c !== this); this.parentNode = null; },
    get firstElementChild() { return this.children[0] ?? null; },
    focus() {}, blur() {}, contains() { return false; }, querySelector() { return null; }, querySelectorAll() { return []; },
    addEventListener(type, fn) { (listeners.get(type) ?? listeners.set(type, []).get(type)).push(fn); }, removeEventListener() {},
    click() { for (const fn of listeners.get('click') ?? []) fn({ preventDefault() {} }); },
    getBoundingClientRect() { return { width: 390, height: 640, top: 0, left: 0 }; },
    findAll(pred) { const out = []; const walk = (n) => { if (pred(n)) out.push(n); n.children.forEach(walk); }; walk(this); return out; },
  };
  return el;
}
const head = makeEl('head'), body = makeEl('body');
globalThis.document = {
  head, body, createElement: makeEl, getElementById: (id) => head.children.find((c) => c.id === id) ?? null,
  querySelector: () => null, querySelectorAll: () => [], activeElement: null,
};

const { createBarrier } = await import('../src/index.mjs');

function setup({ capabilities = { contexts: true, saves: true }, locale = 'en', errorPrefix, needs, onNewGame, onRetry = async () => {} } = {}) {
  const listeners = new Map();
  const game = {
    capabilities,
    save: { restore: async () => false },
    on(type, fn) { (listeners.get(type) ?? listeners.set(type, new Set()).get(type)).add(fn); return () => listeners.get(type).delete(fn); },
  };
  const emit = (type, e) => { for (const fn of [...(listeners.get(type) ?? [])]) fn(e); };
  const sdk = {
    user: { get: () => ({ locale }) },
    stage: { visible: () => true, open() {}, close() {} },
    on() {},
  };
  const root = makeEl('div');
  const barrier = createBarrier({ sdk, game, root, mount: () => {}, unmount: () => {}, onRetry, pollMs: 60000, ...(errorPrefix ? { errorPrefix } : {}), ...(needs ? { needs } : {}), ...(onNewGame ? { onNewGame } : {}) });
  const code = () => root.findAll((n) => n.className === 'hr-game-barrier__code').map((n) => n.textContent);
  return { emit, root, barrier, code };
}

test('the site panel names the missing capability', () => {
  const a = setup({ capabilities: { contexts: false, saves: true } });
  assert.deepEqual(a.code(), ['Error code HR-AI-OFF']);
  a.barrier.dispose?.();
  const b = setup({ capabilities: { contexts: true, saves: true } });
  b.emit('capability:missing', { capability: 'contexts' });
  assert.deepEqual(b.code(), ['Error code HR-AI-OFF']);
  b.barrier.dispose?.();
  const c = setup({ capabilities: { contexts: false, saves: false }, errorPrefix: 'WG' });
  assert.deepEqual(c.code(), ['Error code WG-AI-OFF'], 'contexts is the one the card needs');
  c.barrier.dispose?.();
});

test('an unsent main step names why it was refused, and an unknown one says so', () => {
  const a = setup({ locale: 'zh-TW' });
  a.emit('turn:step', { step: 'main', channel: 'main', status: 'stopped', error: 'INSUFFICIENT', delivery: 'not_sent', charged: 0, settled: true });
  a.emit('turn:done', {});
  assert.deepEqual(a.code(), ['錯誤代碼 HR-NO-CREDITS']);
  a.barrier.dispose?.();

  const b = setup();
  b.emit('turn:step', { step: 'main', channel: 'main', status: 'failed', error: 'main_not_sent', delivery: 'not_sent' });
  b.emit('turn:done', {});
  assert.deepEqual(b.code(), ['Error code HR-MSG-NOT-SENT']);
  b.barrier.dispose?.();

  const d = setup();
  d.emit('turn:needs-attention', { step: 'main', channel: 'main', status: 'unknown', error: 'send_failed', charged: null, settled: null });
  assert.equal(d.root.findAll((n) => n.dataset?.barrier === 'b2').length, 1);
  assert.deepEqual(d.code(), ['Error code HR-UNKNOWN'], 'a failed send that may have gone out is not called unsent');
  d.barrier.dispose?.();

  const c = setup({ locale: 'ja' });
  c.emit('turn:needs-attention', { step: 'main', channel: 'main', status: 'unknown', charged: null, settled: null });
  assert.deepEqual(c.code(), ['エラーコード HR-UNKNOWN']);
  c.barrier.dispose?.();
});

const flush = () => new Promise((r) => setImmediate(r));
const button = (root, label) => root.findAll((n) => n.tagName === 'BUTTON' && n.textContent === label)[0];

test('a card that needs saving names the save capability', () => {
  const a = setup({ capabilities: { contexts: true, saves: false }, needs: ['saves'] });
  assert.deepEqual(a.code(), ['Error code HR-SAVE-OFF']);
  a.barrier.dispose?.();
});

test('a retry that fails again shows the unknown-outcome code', async () => {
  const a = setup({ onRetry: async () => { throw new Error('socket closed'); } });
  a.emit('turn:step', { step: 'main', channel: 'main', status: 'stopped', error: 'RATE_LIMITED', delivery: 'not_sent', charged: 0, settled: true });
  a.emit('turn:done', {});
  assert.deepEqual(a.code(), ['Error code HR-RATE']);
  button(a.root, 'Try again').click();
  await flush();
  assert.equal(a.root.findAll((n) => n.dataset?.barrier === 'b2').length, 1);
  assert.deepEqual(a.code(), ['Error code HR-UNKNOWN']);
  a.barrier.dispose?.();
});

test('the panel that cannot confirm progress names it', async () => {
  const a = setup({ onNewGame: () => false });
  a.emit('save:missing', { type: 'save:missing', localSlotMismatch: true });
  assert.deepEqual(a.code(), [], 'the restore choice is not a failure');
  button(a.root, 'Restore from chat history').click();
  await flush();
  button(a.root, 'Start a new run').click();
  assert.equal(a.root.findAll((n) => n.dataset?.barrier === 'stuck').length, 1);
  assert.deepEqual(a.code(), ['Error code HR-SAVE-UNCHECKED']);
  a.barrier.dispose?.();
});
