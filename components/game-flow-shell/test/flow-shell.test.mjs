import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import Ajv from 'ajv';

import {
  createFlowShell,
  FLOW_TEXT,
  FLOW_CSS_VARS,
  flowLocale,
  normalizeProgress,
  hasAvailableSave,
  copyPlainText,
} from '../src/index.mjs';
import { createGame, hashState } from '../../game-core/src/index.mjs';

const ROOT = new URL('../../../', import.meta.url);

// Spec-faithful minimal DOM stub (no Array methods on children, real textContent isolation).
function makeDom() {
  const listeners = new Map();
  let activeElement = null;

  class ClassList {
    constructor(el) { this.el = el; this.set = new Set(); }
    add(...names) { for (const n of names) if (n) this.set.add(n); }
    remove(...names) { for (const n of names) this.set.delete(n); }
    toggle(name, force) {
      const on = force === undefined ? !this.set.has(name) : Boolean(force);
      if (on) this.set.add(name); else this.set.delete(name);
      return on;
    }
    contains(name) { return this.set.has(name); }
    toString() { return [...this.set].join(' '); }
  }

  class FakeElement {
    constructor(tagName, ownerDocument) {
      this.tagName = tagName.toUpperCase();
      this.ownerDocument = ownerDocument;
      this._children = [];
      this.parentNode = null;
      this.attributes = new Map();
      this.dataset = {};
      this.style = {
        _props: new Map(),
        setProperty(k, v) { this._props.set(k, String(v)); },
        getPropertyValue(k) { return this._props.get(k) || ''; },
        removeProperty(k) { this._props.delete(k); },
      };
      this.classList = new ClassList(this);
      this.hidden = false;
      this.disabled = false;
      this.inert = false;
      this.value = '';
      this.readOnly = false;
      this.tabIndex = 0;
      this.type = '';
      this.id = '';
      this.lang = '';
      this._text = '';
      this._innerHTML = '';
      this._events = new Map();
      this.selected = false;
    }
    get className() { return this.classList.toString(); }
    set className(v) {
      this.classList.set.clear();
      for (const token of String(v || '').split(/\s+/)) if (token) this.classList.set.add(token);
    }
    get textContent() {
      if (this._children.length === 0) return this._text;
      return this._text + this._children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this._children.forEach((c) => { c.parentNode = null; });
      this._children = [];
      this._innerHTML = '';
      this._text = v == null ? '' : String(v);
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._children.forEach((c) => { c.parentNode = null; });
      this._children = [];
      this._text = '';
      this._innerHTML = String(v || '');
    }
    // HTMLCollection-like iterable without Array prototype methods (.some/.filter)
    get children() {
      const list = this._children;
      return {
        get length() { return list.length; },
        [Symbol.iterator]() { return list[Symbol.iterator](); },
      };
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') {
          this._text += n;
        } else if (n) {
          if (n.parentNode) n.remove();
          n.parentNode = this;
          this._children.push(n);
        }
      }
    }
    appendChild(n) { this.append(n); return n; }
    replaceChildren(...nodes) {
      for (const c of this._children) c.parentNode = null;
      this._children = [];
      this._text = '';
      this.append(...nodes);
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode._children.indexOf(this);
      if (idx !== -1) this.parentNode._children.splice(idx, 1);
      this.parentNode = null;
    }
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
      if (name === 'id') this.id = String(value);
      if (name === 'lang') this.lang = String(value);
    }
    getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
    removeAttribute(name) { this.attributes.delete(name); }
    addEventListener(type, fn) {
      if (!this._events.has(type)) this._events.set(type, new Set());
      this._events.get(type).add(fn);
    }
    removeEventListener(type, fn) { this._events.get(type)?.delete(fn); }
    click() {
      if (this.disabled) return;
      const ev = { target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} };
      for (const fn of [...(this._events.get('click') || [])]) fn(ev);
    }
    focus() { activeElement = this; }
    select() { this.selected = true; }
    queryAll(predicate, acc = []) {
      for (const c of this._children) {
        if (predicate(c)) acc.push(c);
        c.queryAll(predicate, acc);
      }
      return acc;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    querySelectorAll(sel) {
      return this.queryAll((el) => matchesSelector(el, sel));
    }
  }

  function matchesSelector(el, sel) {
    const parts = sel.split(',').map((s) => s.trim());
    return parts.some((p) => {
      if (p.startsWith('#')) return el.id === p.slice(1);
      if (p.startsWith('.')) return el.classList.contains(p.slice(1));
      const attrMatch = p.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (attrMatch) {
        const val = el.getAttribute(attrMatch[1]);
        return attrMatch[2] === undefined ? val !== null : val === attrMatch[2];
      }
      return el.tagName === p.toUpperCase();
    });
  }

  const win = {
    navigator: {
      clipboard: {
        written: [],
        fail: false,
        async writeText(text) {
          if (this.fail) throw new Error('clipboard denied');
          this.written.push(text);
        },
      },
    },
    addEventListener(type, fn, capture = false) {
      const key = `${type}:${Boolean(capture)}`;
      if (!listeners.has(key)) listeners.set(key, new Set());
      listeners.get(key).add(fn);
    },
    removeEventListener(type, fn, capture = false) {
      listeners.get(`${type}:${Boolean(capture)}`)?.delete(fn);
    },
    dispatchKeydown(key) {
      let stopped = false;
      const ev = {
        key,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopImmediatePropagation() { stopped = true; },
      };
      for (const capture of [true, false]) {
        for (const fn of [...(listeners.get(`keydown:${capture}`) || [])]) {
          if (stopped) break;
          fn(ev);
        }
      }
      return ev;
    },
  };

  const doc = {
    defaultView: win,
    get activeElement() { return activeElement; },
    createElement(tag) { return new FakeElement(tag, doc); },
    getElementById(id) {
      return doc.head.queryAll((e) => e.id === id)[0] || doc.body.queryAll((e) => e.id === id)[0] || null;
    },
  };
  doc.head = new FakeElement('head', doc);
  doc.body = new FakeElement('body', doc);
  return { doc, win };
}

test('pure helpers: flowLocale, normalizeProgress, hasAvailableSave, copyPlainText', async () => {
  assert.equal(flowLocale('zh-TW'), 'zh-Hant');
  assert.equal(flowLocale('zh-HK'), 'zh-Hant');
  assert.equal(flowLocale('zh-CN'), 'zh-Hans');
  assert.equal(flowLocale('zh-Hans-SG'), 'zh-Hans');
  assert.equal(flowLocale('ja-JP'), 'ja');
  assert.equal(flowLocale('ko-KR'), 'ko');
  assert.equal(flowLocale('fr-FR'), 'en');
  assert.equal(flowLocale(''), 'en');

  assert.equal(normalizeProgress(undefined), null);
  assert.equal(normalizeProgress(null), null);
  assert.equal(normalizeProgress(-20), 0);
  assert.equal(normalizeProgress(42.6), 43);
  assert.equal(normalizeProgress(180), 100);
  assert.equal(normalizeProgress(Number.NaN), null);

  assert.equal(hasAvailableSave(null, undefined), false);
  assert.equal(hasAvailableSave(null, true), true);
  assert.equal(hasAvailableSave(null, () => true), true);
  assert.equal(hasAvailableSave({ save: { slots: () => [{ slot: 's1' }] } }), true);
  assert.equal(hasAvailableSave({ save: { slots: () => [] } }), false);
  assert.equal(hasAvailableSave({ save: { slots: () => { throw new Error('boom'); } } }), false);

  assert.equal(await copyPlainText('hi', { writeText: async () => {} }), true);
  assert.equal(await copyPlainText('hi', { writeText: async () => { throw new Error('no'); } }), false);
  assert.equal(await copyPlainText('hi', null), false);
});

test('title screen: difficulties, rules, start new vs continue with real game.save restore, and CSS dedupe', async () => {
  const { doc } = makeDom();
  const container = doc.createElement('div');
  const stageCanvas = doc.createElement('canvas');
  const barrierPanel = doc.createElement('div');
  barrierPanel.className = 'hr-game-barrier';
  container.append(stageCanvas, barrierPanel);
  doc.body.append(container);

  const started = [];
  let restoreReturns = true;
  let slotsList = [];
  const fakeGame = {
    save: {
      slots: () => slotsList,
      restore: async () => restoreReturns,
    },
  };

  const shell = createFlowShell({
    container,
    game: fakeGame,
    title: 'Harbor Sprint',
    subtitle: 'Deliver cargo in 10 turns',
    rules: ['Pick a route', 'Avoid storms', 'Return before dusk'],
    difficulties: [
      { id: 'normal', label: 'Normal' },
      { id: 'hard', label: 'Hard' },
    ],
    locale: 'zh-Hant',
    onStart: (opts) => { started.push(opts); },
    onRestart: () => {},
  });

  // Style injected once with @layer hr-comp and single deduplicated id.
  const styleEl = doc.getElementById('hr-comp-game-flow-shell-css');
  assert.ok(styleEl);
  assert.match(styleEl.textContent, /@layer hr-comp/);
  assert.match(styleEl.textContent, /--hr-game-strip-h/);
  assert.ok(FLOW_CSS_VARS.includes('--hr-flow-accent'));

  // Without save slots: only "開始遊戲" primary CTA appears.
  shell.showTitle();
  assert.equal(shell.screen, 'title');
  assert.equal(stageCanvas.inert, true);
  // Must NEVER inert game-barrier overlays!
  assert.equal(barrierPanel.inert, false);

  const radios = container.querySelectorAll('[role="radio"]');
  assert.equal(radios.length, 2);
  assert.equal(shell.difficulty, 'normal');
  radios[1].click();
  assert.equal(shell.difficulty, 'hard');
  assert.equal(radios[1].getAttribute('aria-checked'), 'true');

  const startBtn = container.querySelector('[data-flow-action="start-new"]');
  assert.ok(startBtn);
  assert.equal(container.querySelector('[data-flow-action="continue"]'), null);
  startBtn.click();
  await Promise.resolve();
  assert.deepEqual(started, [{ mode: 'new', difficulty: 'hard' }]);
  assert.equal(shell.screen, 'none');
  assert.equal(stageCanvas.inert, false);

  // With save slots: Continue + New Game both appear; failed restore keeps Title open with alert.
  slotsList = [{ slot: 'slot-1', turn: 4 }];
  restoreReturns = false;
  shell.showTitle();
  const contBtn = container.querySelector('[data-flow-action="continue"]');
  assert.ok(contBtn);
  assert.ok(container.querySelector('[data-flow-action="start-new"]'));
  contBtn.click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(shell.screen, 'title');
  assert.equal(started.length, 1);
  assert.equal(container.querySelector('[role="alert"]').hidden, false);

  // Successful restore calls onStart({ mode: 'continue' }) and hides Title.
  restoreReturns = true;
  contBtn.click();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(started[1], { mode: 'continue', difficulty: 'hard' });
  assert.equal(shell.screen, 'none');

  // If onStart itself opens another screen (e.g. loading), resolving onStart must NOT hide it!
  const shell2 = createFlowShell({
    container,
    title: 'Chain Test',
    onStart: () => { shell2.showLoading({ tip: 'Preparing...', progress: 50 }); },
    onRestart: () => {},
  });
  shell2.showTitle();
  container.querySelector('[data-flow-action="start-new"]').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(shell2.screen, 'loading');

  shell.destroy();
  shell2.destroy();
});

test('pause menu: onPauseChange symmetry, Escape close, restart confirm, settings, and save export/import', async () => {
  const { doc, win } = makeDom();
  const container = doc.createElement('div');
  doc.body.append(container);

  const pauseLog = [];
  let restarts = 0;
  let settingsOpens = 0;
  let importedPayload = null;
  let importResult = true;

  const fakeGame = {
    save: {
      slots: () => [],
      export: () => '{"game":"demo","turn":3}',
      import: async (text) => { importedPayload = text; return importResult; },
    },
  };

  const shell = createFlowShell({
    container,
    game: fakeGame,
    title: 'Dungeon',
    rules: ['Survive 5 floors'],
    locale: 'en',
    onStart: () => {},
    onRestart: () => { restarts += 1; },
    onPauseChange: (paused) => { pauseLog.push(paused); },
    onOpenSettings: () => { settingsOpens += 1; },
  });

  shell.openPause();
  assert.equal(shell.screen, 'pause');
  assert.equal(shell.paused, true);
  assert.deepEqual(pauseLog, [true]);

  // Duplicate openPause does not double-fire callback.
  shell.openPause();
  assert.deepEqual(pauseLog, [true]);

  // Settings button works.
  container.querySelector('[data-flow-action="settings"]').click();
  assert.equal(settingsOpens, 1);

  // Save code export copies to clipboard.
  container.querySelector('[data-flow-action="toggle-save"]').click();
  container.querySelector('[data-flow-action="export-save"]').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(win.navigator.clipboard.written, ['{"game":"demo","turn":3}']);

  // Clipboard failure falls back to selectable readonly input.
  win.navigator.clipboard.fail = true;
  container.querySelector('[data-flow-action="export-save"]').click();
  await new Promise((r) => setTimeout(r, 0));
  const fallbackInput = container.querySelector('.hr-flow-fallback-input');
  assert.ok(fallbackInput);
  assert.equal(fallbackInput.value, '{"game":"demo","turn":3}');

  // Import invalid code shows error, valid code succeeds.
  const importBox = container.querySelector('.hr-flow-import-input');
  importBox.value = 'bad-json';
  importResult = false;
  container.querySelector('[data-flow-action="import-save"]').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(importedPayload, 'bad-json');
  assert.match(container.querySelector('[data-flow-save-status]').textContent, /invalid|unchanged/i);

  importBox.value = '{"game":"demo","turn":9}';
  importResult = true;
  container.querySelector('[data-flow-action="import-save"]').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(importedPayload, '{"game":"demo","turn":9}');

  // Escape closes pause cleanly and fires onPauseChange(false).
  const ev = win.dispatchKeydown('Escape');
  assert.equal(ev.defaultPrevented, true);
  assert.equal(shell.screen, 'none');
  assert.equal(shell.paused, false);
  assert.deepEqual(pauseLog, [true, false]);

  // Restart with inline confirmation.
  shell.openPause();
  assert.deepEqual(pauseLog, [true, false, true]);
  container.querySelector('[data-flow-action="restart-request"]').click();
  assert.equal(restarts, 0);
  container.querySelector('[data-flow-action="restart-confirm"]').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(restarts, 1);
  assert.equal(shell.screen, 'none');
  assert.deepEqual(pauseLog, [true, false, true, false]);

  // Destroy while paused emits onPauseChange(false) once.
  shell.openPause();
  shell.destroy();
  shell.destroy();
  assert.deepEqual(pauseLog, [true, false, true, false, true, false]);
});

test('loading screen, loadAssetGroup, result screen with shareText copy and XSS-safe textContent', async () => {
  const { doc, win } = makeDom();
  const container = doc.createElement('div');
  doc.body.append(container);

  let preloadedGroup = null;
  let shouldFail = false;
  const fakeGame = {
    assets: {
      manifest: () => ({ version: 1, assets: { hero: { group: 'boot', kind: 'image', url: 'https://example.com/a.png' } } }),
      preload: async (group) => {
        preloadedGroup = group;
        if (shouldFail) throw new Error('network error');
      },
    },
  };

  let restarted = 0;
  const shell = createFlowShell({
    container,
    game: fakeGame,
    title: 'Arena',
    locale: 'zh-Hant',
    onStart: () => {},
    onRestart: () => { restarted += 1; },
  });

  shell.showLoading({ tip: '載入貼圖中', progress: 35 });
  assert.equal(shell.screen, 'loading');
  const bar = container.querySelector('[role="progressbar"]');
  assert.equal(bar.getAttribute('aria-valuenow'), '35');

  await shell.loadAssetGroup('boot', { tips: ['提示一', '提示二'] });
  assert.equal(preloadedGroup, 'boot');
  assert.equal(container.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'), '100');

  // Failed preload shows error and rejects cleanly.
  shouldFail = true;
  await assert.rejects(() => shell.loadAssetGroup('boot'), /network error/);
  assert.equal(container.querySelector('[role="alert"]').hidden, false);

  // Result screen: stats, grade, plain-text summary (no HTML injection), shareText copy, play again.
  const maliciousSummary = '<img src=x onerror="alert(1)">勝利戰報';
  shell.showResult({
    outcome: 'victory',
    grade: 'S',
    stats: [
      { label: '分數', value: 1280 },
      { label: '回合', value: 7 },
    ],
    summary: maliciousSummary,
    shareText: 'Arena S 1280pts 7T',
  });
  assert.equal(shell.screen, 'result');
  const summaryEl = container.querySelector('.hr-flow-summary');
  assert.equal(summaryEl.textContent, maliciousSummary);
  assert.equal(summaryEl.innerHTML, '');

  container.querySelector('[data-flow-action="share"]').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(win.navigator.clipboard.written, ['Arena S 1280pts 7T']);

  // setLocale dynamically re-renders active result screen in Japanese.
  shell.setLocale('ja');
  assert.equal(container.querySelector('[data-flow-action="play-again"]').textContent, FLOW_TEXT.ja.playAgain);

  // Play again invokes onRestart and hides overlay.
  container.querySelector('[data-flow-action="play-again"]').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(restarted, 1);
  assert.equal(shell.screen, 'none');

  // Clipboard failure on shareText reveals selectable fallback input.
  win.navigator.clipboard.fail = true;
  shell.showResult({
    outcome: 'defeat',
    stats: [{ label: 'Floor', value: 2 }],
    shareText: 'Arena F2',
  });
  container.querySelector('[data-flow-action="share"]').click();
  await new Promise((r) => setTimeout(r, 0));
  const fb = container.querySelector('.hr-flow-fallback-input');
  assert.ok(fb);
  assert.equal(fb.value, 'Arena F2');

  // Back to title from result returns to title cleanly.
  container.querySelector('[data-flow-action="back-to-title"]').click();
  assert.equal(shell.screen, 'title');

  // Indeterminate loading progress removes aria-valuenow.
  shell.showLoading({ tip: 'Waiting...', progress: undefined });
  assert.equal(container.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'), null);

  // Custom loader updates progress and completes cleanly.
  const seen = [];
  await shell.loadAssetGroup('custom', {
    loader: async (onProgress) => {
      onProgress(40);
      seen.push(container.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'));
      onProgress(85);
      seen.push(container.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'));
    },
  });
  assert.deepEqual(seen, ['40', '85']);
  assert.equal(container.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'), '100');

  // Invalid outcome throws TypeError.
  assert.throws(() => shell.showResult({ outcome: 'bogus', stats: [] }), TypeError);

  shell.destroy();
});

test('game-flow-shell preserves game-core determinism (never touches ctx.rng or mutates state)', async () => {
  const { doc } = makeDom();
  const container = doc.createElement('div');
  doc.body.append(container);

  let rngCalls = 0;
  const def = {
    id: 'flow-isolation',
    saveVersion: 1,
    initial: () => ({ score: 0 }),
    commands: {
      roll: {
        schema: { type: 'null' },
        apply(draft, _args, { rng }) {
          rngCalls += 1;
          draft.score += rng.int(10) + 1;
          return [{ type: 'rolled', score: draft.score }];
        },
      },
    },
  };

  const sdk = { on: () => () => {} };
  const g1 = createGame(def, sdk, { seed: 'iso-seed' });
  const g2 = createGame(def, sdk, { seed: 'iso-seed' });

  const shell = createFlowShell({
    container,
    game: g2,
    title: 'Isolation',
    onStart: () => {},
    onRestart: () => {},
  });

  shell.showTitle();
  shell.openPause();
  shell.closePause();
  shell.showResult({ outcome: 'complete', stats: [{ label: 'Score', value: 0 }] });
  shell.hideAll();

  assert.equal(rngCalls, 0);
  g1.dispatch('roll', null);
  g2.dispatch('roll', null);
  assert.equal(await hashState(g1.state), await hashState(g2.state));
  shell.destroy();
});

test('regression: retry clears button & advances with waitForRetry/onLoaded, Escape yields to higher overlays, virtual-input settings un-inert, setLocale preserves returnFocus, pause busy lock', async () => {
  const { doc, win } = makeDom();
  const container = doc.createElement('div');
  const playBtn = doc.createElement('button');
  const viRoot = doc.createElement('div');
  viRoot.className = 'hr-vi';
  container.append(playBtn, viRoot);
  doc.body.append(container);

  // #4: container-type: inline-size lives on .hr-flow-root (so @container matches .hr-flow-layer).
  let attempts = 0;
  let loadedCallbacks = 0;
  let releaseRestart = null;
  let viSettingsOpened = false;

  const shell = createFlowShell({
    container,
    game: {
      assets: {
        preload: async () => {
          attempts += 1;
          if (attempts === 1) throw new Error('flaky');
        },
      },
    },
    title: 'Regressions',
    locale: 'en',
    onStart: () => {},
    onRestart: () => new Promise((resolve) => { releaseRestart = resolve; }),
    onOpenSettings: () => {
      viSettingsOpened = true;
      const viLayer = doc.createElement('div');
      viLayer.className = 'hr-vi-layer';
      viRoot.append(viLayer);
    },
  });

  const css = doc.getElementById('hr-comp-game-flow-shell-css').textContent;
  assert.match(css, /\.hr-flow-root\{[^}]*container-type:inline-size/);

  // #1: waitForRetry stays pending until user clicks Retry, clears retry button, calls onLoaded, and resolves.
  const bootPromise = shell.loadAssetGroup('boot', {
    waitForRetry: true,
    onLoaded: () => { loadedCallbacks += 1; },
  });
  await new Promise((r) => setTimeout(r, 10));
  const retryBtn = container.querySelector('[data-flow-action="retry-load"]');
  assert.ok(retryBtn);
  // #3 (loading): setLocale preserves loading error & retry button.
  shell.setLocale('zh-Hant');
  const retryBtnZh = container.querySelector('[data-flow-action="retry-load"]');
  assert.ok(retryBtnZh);
  assert.equal(retryBtnZh.textContent, FLOW_TEXT['zh-Hant'].retryLoad);

  retryBtnZh.click();
  await bootPromise;
  assert.equal(attempts, 2);
  assert.equal(loadedCallbacks, 1);
  assert.equal(container.querySelector('[data-flow-action="retry-load"]'), null);

  // #5: sibling mounted after showLoading is still inerted on showTitle.
  const lateCanvas = doc.createElement('canvas');
  container.append(lateCanvas);
  shell.showTitle();
  assert.equal(lateCanvas.inert, true);
  shell.hideAll();
  assert.equal(lateCanvas.inert, false);

  // #3: setLocale on pause preserves original returnFocus.
  playBtn.focus();
  assert.equal(doc.activeElement, playBtn);
  shell.openPause();
  shell.setLocale('ja');
  assert.equal(shell.screen, 'pause');
  shell.closePause();
  assert.equal(doc.activeElement, playBtn);

  // #2: Escape yields when game-barrier or hr-hud-layer or hr-vi-layer is open; settings un-inerts .hr-vi.
  shell.openPause();
  assert.equal(viRoot.inert, true);
  container.querySelector('[data-flow-action="settings"]').click();
  assert.equal(viSettingsOpened, true);
  assert.equal(viRoot.inert, false);
  // Escape while .hr-vi-layer is open must NOT close pause.
  win.dispatchKeydown('Escape');
  assert.equal(shell.screen, 'pause');
  viRoot.querySelector('.hr-vi-layer').remove();

  // Escape while .hr-game-barrier is open must NOT close pause.
  const barrier = doc.createElement('div');
  barrier.className = 'hr-game-barrier';
  container.append(barrier);
  win.dispatchKeydown('Escape');
  assert.equal(shell.screen, 'pause');
  barrier.remove();

  // Escape while .hr-hud-layer (visible) is open must NOT close pause.
  const hudDrawer = doc.createElement('div');
  hudDrawer.className = 'hr-hud-layer';
  hudDrawer.hidden = false;
  container.append(hudDrawer);
  win.dispatchKeydown('Escape');
  assert.equal(shell.screen, 'pause');
  hudDrawer.hidden = true;

  // #6: async onRestart disables pause buttons and ignores Escape until settled.
  container.querySelector('[data-flow-action="restart-request"]').click();
  container.querySelector('[data-flow-action="restart-confirm"]').click();
  assert.equal(container.querySelector('[data-flow-action="resume"]').disabled, true);
  win.dispatchKeydown('Escape');
  assert.equal(shell.screen, 'pause');
  releaseRestart();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(shell.screen, 'none');

  shell.destroy();
});

test('regression (QA R1): setGame rebinds without locking title, onSaveImport fires on valid import with real game-core, 44px touch targets, contrast fallback, and symmetric 4-stat grid', async () => {
  const { doc } = makeDom();
  const container = doc.createElement('div');
  const stage = doc.createElement('div');
  container.append(stage);
  doc.body.append(container);

  const makeTestDef = (enemyHp) => ({
    id: 'qa-r1-rebind',
    saveVersion: 1,
    initial: () => ({ enemyHp }),
    commands: {
      hit: {
        schema: { type: 'null' },
        apply(draft) {
          draft.enemyHp = Math.max(0, draft.enemyHp - 6);
          return [{ type: 'hit', enemyHp: draft.enemyHp }];
        },
      },
    },
  });

  const sdk = { on: () => () => {} };
  let activeGame = createGame(makeTestDef(36), sdk, { seed: 'qa-r1-normal' });
  const stateChanges = [];
  let unsub = activeGame.on('state:change', (ev) => stateChanges.push({ reason: ev.reason, enemyHp: activeGame.state.enemyHp }));
  const importCallbacks = [];
  let resolveValidImport;
  const validImportDone = new Promise((resolve) => { resolveValidImport = resolve; });

  const shell = createFlowShell({
    container,
    game: activeGame,
    title: 'Rebind Test',
    difficulties: [
      { id: 'normal', label: 'Normal' },
      { id: 'hard', label: 'Hard' },
    ],
    locale: 'zh-Hant',
    onStart: ({ mode, difficulty }) => {
      if (mode === 'new') {
        unsub();
        activeGame = createGame(makeTestDef(difficulty === 'hard' ? 48 : 36), sdk, { seed: `qa-r1-${difficulty}` });
        unsub = activeGame.on('state:change', (ev) => stateChanges.push({ reason: ev.reason, enemyHp: activeGame.state.enemyHp }));
        shell.setGame(activeGame);
      }
    },
    onRestart: () => {
      unsub();
      activeGame = createGame(makeTestDef(shell.difficulty === 'hard' ? 48 : 36), sdk, { seed: 'qa-r1-restart' });
      unsub = activeGame.on('state:change', (ev) => stateChanges.push({ reason: ev.reason, enemyHp: activeGame.state.enemyHp }));
      shell.setGame(activeGame);
    },
    onSaveImport: () => {
      importCallbacks.push(activeGame.state.enemyHp);
      resolveValidImport();
    },
  });

  // QA #1: selecting Hard + clicking Start must rebind game AND close title (not stay stuck on title).
  shell.showTitle();
  const radios = container.querySelectorAll('[role="radio"]');
  radios[1].click();
  container.querySelector('[data-flow-action="start-new"]').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(shell.screen, 'none');
  assert.equal(stage.inert, false);
  assert.equal(activeGame.state.enemyHp, 48);

  // QA #2: export from rebound game, deal more damage, import invalid (no callback), then import valid (fires state:change + onSaveImport & restores 42 HP).
  activeGame.dispatch('hit', null);
  assert.equal(activeGame.state.enemyHp, 42);
  const exported = activeGame.save.export();
  activeGame.dispatch('hit', null);
  assert.equal(activeGame.state.enemyHp, 36);

  shell.openPause();
  container.querySelector('[data-flow-action="toggle-save"]').click();
  const importBox = container.querySelector('.hr-flow-import-input');

  importBox.value = 'not-a-valid-save';
  container.querySelector('[data-flow-action="import-save"]').click();
  for (let i = 0; i < 40 && container.querySelector('[data-flow-action="import-save"]').disabled; i++) {
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.equal(importCallbacks.length, 0);
  assert.equal(activeGame.state.enemyHp, 36);

  importBox.value = exported;
  container.querySelector('[data-flow-action="import-save"]').click();
  await validImportDone;
  assert.equal(activeGame.state.enemyHp, 42);
  assert.deepEqual(importCallbacks, [42]);
  assert.ok(stateChanges.some((e) => e.reason === 'restore' && e.enemyHp === 42));

  // QA #3, #4, #5: 44px touch targets, high-contrast color-mix muted fallback, and symmetric 4-stat grid.
  const css = doc.getElementById('hr-comp-game-flow-shell-css').textContent;
  assert.match(css, /\.hr-flow-diff\{[^}]*min-height:44px/);
  assert.doesNotMatch(css, /\.hr-flow-btn--ghost\{[^}]*min-height:40px/);
  assert.match(css, /color-mix\(in srgb,var\(--hr-flow-fg/);
  assert.match(css, /\.hr-flow-stats\[data-count="4"\]\{[^}]*repeat\(2,minmax\(0,1fr\)\)/);

  shell.showResult({
    outcome: 'victory',
    grade: 'S',
    stats: [
      { label: 'Score', value: 400 },
      { label: 'Turns', value: 3 },
      { label: 'HP', value: '30/30' },
      { label: 'Diff', value: 'Hard' },
    ],
  });
  const statsGrid = container.querySelector('.hr-flow-stats');
  assert.equal(statsGrid.getAttribute('data-count'), '4');

  unsub();
  shell.destroy();
});

test('regression (R2 review): setGame refreshes idle title/pause capabilities, import locks pauseBusy, and hideAll resets pauseBusy', async () => {
  const { doc, win } = makeDom();
  const container = doc.createElement('div');
  doc.body.append(container);

  let releaseImport = null;
  let importDoneCount = 0;
  const gameWithSave = {
    save: {
      slots: () => [{ slot: 's1' }],
      restore: async () => true,
      export: () => '{"ok":1}',
      import: () => new Promise((resolve) => { releaseImport = () => resolve(true); }),
    },
  };

  let shell;
  shell = createFlowShell({
    container,
    game: null,
    title: 'Busy & Rebind',
    locale: 'en',
    onStart: () => {},
    onRestart: async () => {
      // Caller manually closes overlay inside async onRestart.
      shell.hideAll();
    },
    onSaveImport: () => { importDoneCount += 1; },
  });

  // Idle title refreshes when save availability changes via setGame().
  shell.showTitle();
  assert.equal(container.querySelector('[data-flow-action="continue"]'), null);
  shell.setGame(gameWithSave);
  assert.ok(container.querySelector('[data-flow-action="continue"]'));
  shell.setGame(null);
  assert.equal(container.querySelector('[data-flow-action="continue"]'), null);

  // Idle pause refreshes when save export/import capability changes via setGame().
  shell.openPause();
  assert.equal(container.querySelector('[data-flow-action="toggle-save"]'), null);
  shell.setGame(gameWithSave);
  assert.ok(container.querySelector('[data-flow-action="toggle-save"]'));

  // Async import locks pauseBusy so Escape cannot close mid-import and drop onSaveImport.
  container.querySelector('[data-flow-action="toggle-save"]').click();
  container.querySelector('.hr-flow-import-input').value = '{"ok":1}';
  container.querySelector('[data-flow-action="import-save"]').click();
  assert.equal(container.querySelector('[data-flow-action="resume"]').disabled, true);
  win.dispatchKeydown('Escape');
  assert.equal(shell.screen, 'pause');
  releaseImport();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(importDoneCount, 1);
  assert.equal(container.querySelector('[data-flow-action="resume"]').disabled, false);

  // If onRestart calls hideAll(), pauseBusy must reset so next openPause() works normally.
  container.querySelector('[data-flow-action="restart-request"]').click();
  container.querySelector('[data-flow-action="restart-confirm"]').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(shell.screen, 'none');

  shell.openPause();
  assert.equal(container.querySelector('[data-flow-action="resume"]').disabled, false);
  win.dispatchKeydown('Escape');
  assert.equal(shell.screen, 'none');

  shell.destroy();
});

test('five-language FLOW_TEXT and manifests obey 12/17 zero-billing-copy rule and contract schema', () => {
  const FORBIDDEN = /預估|预估|最多扣|上限|實扣|实扣|免費|免费|\bfree\b|無料|무료/i;
  for (const [locale, bundle] of Object.entries(FLOW_TEXT)) {
    for (const [key, val] of Object.entries(bundle)) {
      assert.doesNotMatch(val, FORBIDDEN, `FLOW_TEXT.${locale}.${key}: ${val}`);
    }
  }
  const shared = JSON.parse(readFileSync(new URL('contracts/schemas/shared.schema.json', ROOT), 'utf8'));
  const componentSchema = JSON.parse(readFileSync(new URL('contracts/schemas/component.schema.json', ROOT), 'utf8'));
  const ajv = new Ajv({ allErrors: true });
  ajv.addSchema(shared);
  const validate = ajv.compile(componentSchema);
  const manifest = JSON.parse(readFileSync(new URL('../component.json', import.meta.url), 'utf8'));
  assert.equal(validate(manifest), true, JSON.stringify(validate.errors));
  assert.equal(manifest.kind, 'ui');
  assert.ok(Array.isArray(manifest.keywords) && manifest.keywords.length >= 6);
});
