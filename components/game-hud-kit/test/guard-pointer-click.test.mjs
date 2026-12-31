import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { guardPointerClick } from '../src/guard-pointer-click.mjs';
import * as entry from '../src/index.mjs';

function makeNode(tag, { id = '', parent = null, connected = true } = {}) {
  const children = new Set();
  const node = {
    tagName: tag.toUpperCase(),
    id,
    parentNode: parent,
    isConnected: connected,
    closest(selector) {
      let cur = this;
      const tags = selector.split(',').map((s) => s.trim().toLowerCase());
      while (cur) {
        if (tags.includes(cur.tagName.toLowerCase())) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    addChild(child) {
      child.parentNode = this;
      children.add(child);
      return child;
    },
  };
  if (parent) parent.addChild(node);
  return node;
}

function makeTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn, opts) {
      const key = `${type}:${Boolean(typeof opts === 'object' ? opts?.capture : opts)}`;
      if (!listeners.has(key)) listeners.set(key, new Set());
      listeners.get(key).add(fn);
      const signal = typeof opts === 'object' ? opts?.signal : undefined;
      if (signal) {
        if (signal.aborted) listeners.get(key).delete(fn);
        else signal.addEventListener('abort', () => listeners.get(key)?.delete(fn), { once: true });
      }
    },
    removeEventListener(type, fn, opts) {
      const key = `${type}:${Boolean(typeof opts === 'object' ? opts?.capture : opts)}`;
      listeners.get(key)?.delete(fn);
    },
    dispatch(type, detail = {}) {
      const event = {
        type,
        isPrimary: true,
        button: 0,
        detail: 1,
        target: null,
        defaultPrevented: false,
        stopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopImmediatePropagation() { this.stopped = true; },
        ...detail,
      };
      for (const phase of ['true', 'false']) {
        for (const fn of [...(listeners.get(`${type}:${phase}`) || [])]) {
          fn(event);
          if (event.stopped) break;
        }
        if (event.stopped) break;
      }
      return event;
    },
    listenerCount() {
      let total = 0;
      for (const set of listeners.values()) total += set.size;
      return total;
    },
  };
}

test('guardPointerClick is standalone with zero HUD imports and also exported from index', () => {
  assert.equal(entry.guardPointerClick, guardPointerClick);
  const src = readFileSync(new URL('../src/guard-pointer-click.mjs', import.meta.url), 'utf8');
  assert.equal(/\bimport\b/.test(src), false, 'standalone module must have zero imports');
  assert.equal(src.includes('createGameHud'), false);
  assert.equal(src.includes('hr-hud'), false);
});

test('1-arg guardPointerClick(root) keeps ordinary click buttons working while blocking A->B ghost clicks', () => {
  const root = makeTarget();
  const stage = makeNode('div', { id: 'stage' });
  const btnA = makeNode('button', { id: 'a', parent: stage });
  const spanA = makeNode('span', { id: 'a-label', parent: btnA });
  const btnB = makeNode('button', { id: 'b', parent: stage });

  const controller = new AbortController();
  guardPointerClick(root, undefined, controller.signal);

  let clicks = [];
  root.addEventListener('click', (e) => { clicks.push(e.target?.id || 'unknown'); });

  // 1. Ordinary click-only button A (touch or mouse): pointerdown on child span -> click on button A -> ALLOWED
  root.dispatch('pointerdown', { target: spanA });
  root.dispatch('pointerup', { target: btnA });
  const ok1 = root.dispatch('click', { target: btnA, detail: 1 });
  assert.equal(ok1.defaultPrevented, false);
  assert.deepEqual(clicks, ['a']);

  // 2. Ghost click: pressed A, pointerup mounted B over same point, synthetic click hits B -> BLOCKED
  root.dispatch('pointerdown', { target: btnA });
  root.dispatch('pointerup', { target: btnA });
  const ghost = root.dispatch('click', { target: btnB, detail: 1 });
  assert.equal(ghost.defaultPrevented, true);
  assert.equal(ghost.stopped, true);
  assert.deepEqual(clicks, ['a']);

  // 3. Deliberate next click on B -> ALLOWED
  root.dispatch('pointerdown', { target: btnB });
  root.dispatch('pointerup', { target: btnB });
  const okB = root.dispatch('click', { target: btnB, detail: 1 });
  assert.equal(okB.defaultPrevented, false);
  assert.deepEqual(clicks, ['a', 'b']);

  // 4. Pressed A detached during pointerup, click falls on parent container -> BLOCKED
  const tempBtn = makeNode('button', { id: 'temp', parent: stage });
  root.dispatch('pointerdown', { target: tempBtn });
  tempBtn.isConnected = false;
  root.dispatch('pointerup', { target: tempBtn });
  const detachedGhost = root.dispatch('click', { target: stage, detail: 1 });
  assert.equal(detachedGhost.defaultPrevented, true);
  assert.deepEqual(clicks, ['a', 'b']);

  // 5. Plain container pressed, newly mounted button B inside it receives ghost click -> BLOCKED
  root.dispatch('pointerdown', { target: stage });
  root.dispatch('pointerup', { target: stage });
  const nestedGhost = root.dispatch('click', { target: btnB, detail: 1 });
  assert.equal(nestedGhost.defaultPrevented, true);
  assert.deepEqual(clicks, ['a', 'b']);

  // 6. Keyboard / assistive click (detail === 0) on B right after press on A -> ALLOWED
  root.dispatch('pointerdown', { target: btnA });
  root.dispatch('pointerup', { target: btnA });
  const a11y = root.dispatch('click', { target: btnB, detail: 0 });
  assert.equal(a11y.defaultPrevented, false);
  assert.deepEqual(clicks, ['a', 'b', 'b']);

  controller.abort();
  assert.equal(root.listenerCount(), 1, 'only the test click listener remains on root');
});

test('1-arg guardPointerClick(root, signal) accepts AbortSignal directly as second argument', () => {
  const root = makeTarget();
  const stage = makeNode('div', { id: 'stage' });
  const btnA = makeNode('button', { id: 'a', parent: stage });
  const btnB = makeNode('button', { id: 'b', parent: stage });
  const controller = new AbortController();

  guardPointerClick(root, controller.signal);
  let clicks = 0;
  root.addEventListener('click', () => { clicks++; });

  // Same button works
  root.dispatch('pointerdown', { target: btnA });
  root.dispatch('pointerup', { target: btnA });
  root.dispatch('click', { target: btnA, detail: 1 });
  assert.equal(clicks, 1);

  // Different target B is blocked
  root.dispatch('pointerdown', { target: btnA });
  root.dispatch('pointerup', { target: btnA });
  root.dispatch('click', { target: btnB, detail: 1 });
  assert.equal(clicks, 1);

  controller.abort();
  assert.equal(root.listenerCount(), 1);
});

test('2-arg guardPointerClick(root, surface, signal) suppresses all trailing clicks from pointerup surface', () => {
  const root = makeTarget();
  const surface = makeTarget();
  const stage = makeNode('div', { id: 'stage' });
  const btnA = makeNode('button', { id: 'a', parent: stage });
  const controller = new AbortController();
  guardPointerClick(root, surface, controller.signal);

  let downstreamClicks = 0;
  root.addEventListener('click', () => { downstreamClicks++; });

  // Even if click lands back on the same button A inside surface, it is suppressed because surface commits on pointerup
  root.dispatch('pointerdown', { target: btnA });
  surface.dispatch('pointerup', { isPrimary: true, button: 0, target: btnA });
  const ghost = root.dispatch('click', { detail: 1, target: btnA });
  assert.equal(ghost.defaultPrevented, true);
  assert.equal(ghost.stopped, true);
  assert.equal(downstreamClicks, 0);

  // Subsequent click outside surface (no surface pointerup) passes through
  root.dispatch('pointerdown', { target: btnA });
  const normal = root.dispatch('click', { detail: 1, target: btnA });
  assert.equal(normal.defaultPrevented, false);
  assert.equal(downstreamClicks, 1);

  controller.abort();
  assert.equal(root.listenerCount(), 1, 'only the test click listener remains on root');
  assert.equal(surface.listenerCount(), 0);
});

test('guardPointerClick preserves keyboard and assistive click (detail === 0) in 2-arg mode', () => {
  const root = makeTarget();
  const surface = makeTarget();
  const dispose = guardPointerClick(root, surface);

  let clicks = 0;
  root.addEventListener('click', () => { clicks++; });

  root.dispatch('pointerdown');
  surface.dispatch('pointerup', { isPrimary: true, button: 0 });
  const a11yClick = root.dispatch('click', { detail: 0 });
  assert.equal(a11yClick.defaultPrevented, false);
  assert.equal(a11yClick.stopped, false);
  assert.equal(clicks, 1);

  const nextClick = root.dispatch('click', { detail: 1 });
  assert.equal(nextClick.defaultPrevented, false);
  assert.equal(clicks, 2);

  dispose();
  assert.equal(root.listenerCount(), 1, 'only the test click listener remains on root');
  assert.equal(surface.listenerCount(), 0);
});

test('guardPointerClick ignores non-primary pointers, secondary buttons, pointercancel, and aborted signal', () => {
  const root = makeTarget();
  const surface = makeTarget();
  const dispose = guardPointerClick(root, surface);

  let clicks = 0;
  root.addEventListener('click', () => { clicks++; });

  surface.dispatch('pointerup', { isPrimary: false, button: 0 });
  root.dispatch('click', { detail: 1 });
  assert.equal(clicks, 1);

  surface.dispatch('pointerup', { isPrimary: true, button: 2 });
  root.dispatch('click', { detail: 1 });
  assert.equal(clicks, 2);

  surface.dispatch('pointerup', { isPrimary: true, button: 0 });
  root.dispatch('pointercancel');
  root.dispatch('click', { detail: 1 });
  assert.equal(clicks, 3);

  dispose();

  const already = new AbortController();
  already.abort();
  const noop = guardPointerClick(root, surface, already.signal);
  assert.equal(root.listenerCount(), 1, 'only the test click listener remains on root');
  assert.equal(surface.listenerCount(), 0);
  noop();

  assert.throws(() => guardPointerClick(null), TypeError);
  assert.throws(() => guardPointerClick(root, 'bad'), TypeError);
});
