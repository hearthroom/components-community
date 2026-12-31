import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createAndroidFullscreen,
  isAndroidDevice,
  isStandaloneDisplay,
  fullscreenLabel,
  FULLSCREEN_LABELS,
} from '../src/android-fullscreen.mjs';
import * as entry from '../src/index.mjs';

function makeEnv({
  ua = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  platform = 'Linux armv8l',
  uaPlatform = 'Android',
  maxTouchPoints = 5,
  queries = { '(pointer: coarse)': true, '(hover: none)': true },
  standalone = false,
  hasButton = true,
  initialPressed = false,
  clickBehavior = 'toggle',
  storageSeed = {},
} = {}) {
  const add = (map, type, fn) => {
    if (!map.has(type)) map.set(type, new Set());
    map.get(type).add(fn);
  };
  const remove = (map, type, fn) => map.get(type)?.delete(fn);
  const makeTarget = () => {
    const map = new Map();
    return {
      addEventListener(type, fn, opts) {
        add(map, type, fn);
        opts?.signal?.addEventListener?.('abort', () => remove(map, type, fn), { once: true });
      },
      removeEventListener(type, fn) { remove(map, type, fn); },
      dispatch(type, event = {}) {
        for (const fn of [...(map.get(type) ?? [])]) fn({ type, ...event });
      },
    };
  };

  let pressed = initialPressed;
  let clicks = 0;
  let requestFullscreenCalls = 0;
  const observers = [];

  class FakeMutationObserver {
    constructor(cb) { this.cb = cb; this.target = null; observers.push(this); }
    observe(target) { this.target = target; }
    disconnect() { this.target = null; }
  }

  let button = hasButton ? makeButton() : null;
  function makeButton() {
    const el = {
      isConnected: true,
      getAttribute(name) { return name === 'aria-pressed' ? String(pressed) : null; },
      setPressed(next) {
        pressed = !!next;
        for (const ob of observers) if (ob.target === el) ob.cb();
      },
      contains(node) { return node === el; },
      click() {
        clicks++;
        if (clickBehavior === 'throw') throw new Error('denied');
        if (clickBehavior === 'toggle') el.setPressed(!pressed);
      },
    };
    return el;
  }

  const root = makeTarget();
  const docTarget = makeTarget();
  const winTarget = makeTarget();
  const doc = {
    ...docTarget,
    hidden: false,
    documentElement: {
      requestFullscreen() { requestFullscreenCalls++; },
    },
    querySelector(sel) { return sel === '[data-lt="fullscreen"]' ? button : null; },
  };
  const storeMap = new Map(Object.entries(storageSeed));
  const storage = {
    getItem(k) { return storeMap.has(k) ? storeMap.get(k) : null; },
    setItem(k, v) { storeMap.set(k, String(v)); },
  };
  const win = {
    ...winTarget,
    navigator: {
      userAgent: ua,
      platform,
      maxTouchPoints,
      standalone,
      userAgentData: uaPlatform ? { platform: uaPlatform } : undefined,
    },
    matchMedia(q) { return { matches: !!queries[q] }; },
    localStorage: storage,
    MutationObserver: FakeMutationObserver,
  };
  doc.defaultView = win;
  root.ownerDocument = doc;

  return {
    root, doc, win, storage, storeMap,
    get button() { return button; },
    get clicks() { return clicks; },
    get pressed() { return pressed; },
    get requestFullscreenCalls() { return requestFullscreenCalls; },
    unmountButton() {
      if (button) button.isConnected = false;
      button = null;
      for (const ob of observers) if (ob.target === doc.documentElement) ob.cb();
    },
    replaceButton(nextPressed = false) {
      if (button) button.isConnected = false;
      pressed = nextPressed;
      button = makeButton();
      for (const ob of observers) if (ob.target === doc.documentElement) ob.cb();
      return button;
    },
    mountButton() {
      button = makeButton();
      for (const ob of observers) if (ob.target === doc.documentElement) ob.cb();
      return button;
    },
  };
}

test('android-fullscreen is standalone with zero HUD imports and also exported from index', () => {
  assert.equal(entry.createAndroidFullscreen, createAndroidFullscreen);
  assert.equal(entry.isAndroidDevice, isAndroidDevice);
  assert.equal(entry.isStandaloneDisplay, isStandaloneDisplay);
  assert.equal(entry.fullscreenLabel, fullscreenLabel);
  assert.equal(entry.FULLSCREEN_LABELS, FULLSCREEN_LABELS);

  const src = readFileSync(new URL('../src/android-fullscreen.mjs', import.meta.url), 'utf8');
  assert.equal(/\bimport\b/.test(src), false, 'standalone module must have zero imports');
  assert.equal(src.includes('createGameHud'), false);
  assert.equal(src.includes('hr-hud'), false);
});

test('fullscreenLabel resolves five BCP-47 locales and legacy numeric indices', () => {
  assert.deepEqual(Object.keys(FULLSCREEN_LABELS).sort(), ['en', 'ja', 'ko', 'zh-Hans', 'zh-Hant']);
  assert.equal(fullscreenLabel('zh-Hant'), '自動全螢幕');
  assert.equal(fullscreenLabel('zh-TW'), '自動全螢幕');
  assert.equal(fullscreenLabel('zh-Hans'), '自动全屏');
  assert.equal(fullscreenLabel('zh-CN'), '自动全屏');
  assert.equal(fullscreenLabel('en'), 'Auto fullscreen');
  assert.equal(fullscreenLabel('ja-JP'), '自動で全画面表示');
  assert.equal(fullscreenLabel('ko-KR'), '자동 전체 화면');
  assert.equal(fullscreenLabel('fr'), 'Auto fullscreen');
  assert.equal(fullscreenLabel(), 'Auto fullscreen');
  assert.equal(fullscreenLabel(0), '自動全螢幕');
  assert.equal(fullscreenLabel(1), '自动全屏');
  assert.equal(fullscreenLabel(2), 'Auto fullscreen');
  assert.equal(fullscreenLabel(3), '自動で全画面表示');
  assert.equal(fullscreenLabel(4), '자동 전체 화면');
});

test('isAndroidDevice distinguishes Android phones and tablets (including Desktop site) from other platforms', () => {
  assert.equal(isAndroidDevice(makeEnv().win), true);
  assert.equal(isAndroidDevice(makeEnv({
    ua: 'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
    uaPlatform: 'Android',
  }).win), true);
  assert.equal(isAndroidDevice(makeEnv({
    ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    platform: 'Linux x86_64',
    uaPlatform: 'Linux',
    maxTouchPoints: 5,
    queries: { '(pointer: coarse)': true, '(hover: none)': true },
  }).win), true);

  // Windows, iPhone, iPad, iPad desktop UA, Linux desktop touchscreen, ChromeOS -> false
  for (const cfg of [
    { ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0', platform: 'Win32', uaPlatform: 'Windows', maxTouchPoints: 10 },
    { ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Safari/604.1', platform: 'iPhone', uaPlatform: '' },
    { ua: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) Safari/604.1', platform: 'iPad', uaPlatform: '' },
    { ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', platform: 'MacIntel', uaPlatform: '', maxTouchPoints: 5 },
    { ua: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/126.0', platform: 'Linux x86_64', uaPlatform: 'Linux', maxTouchPoints: 10, queries: { '(pointer: coarse)': false, '(hover: none)': false } },
    { ua: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) Chrome/126.0', platform: 'Linux x86_64', uaPlatform: 'Chrome OS', maxTouchPoints: 10 },
  ]) {
    assert.equal(isAndroidDevice(makeEnv(cfg).win), false, cfg.ua);
  }
});

test('Android first tap clicks host fullscreen button once, preserves original action, never calls requestFullscreen', () => {
  const env = makeEnv();
  const fs = createAndroidFullscreen({ target: env.root, doc: env.doc, win: env.win, storage: env.storage });
  assert.equal(fs.supported(), true);
  assert.equal(fs.enabled, true);

  let originalRan = false;
  env.root.addEventListener('pointerup', () => { originalRan = true; });
  env.root.dispatch('pointerup', { isPrimary: true, button: 0 });
  assert.equal(originalRan, true);
  assert.equal(env.clicks, 1);
  assert.equal(env.pressed, true);
  assert.equal(env.requestFullscreenCalls, 0);

  // Subsequent click does not click again
  env.root.dispatch('click', {});
  assert.equal(env.clicks, 1);

  // Reloading re-enters on first tap when player did not opt out
  fs.dispose();
  env.button.setPressed(false);
  const fs2 = createAndroidFullscreen({ target: env.root, doc: env.doc, win: env.win, storage: env.storage });
  env.root.dispatch('pointerup', { isPrimary: true, button: 0 });
  assert.equal(env.clicks, 2);
  assert.equal(env.pressed, true);
  fs2.dispose();
});

test('player exiting fullscreen is remembered; settings toggle can re-enable or disable', () => {
  const env = makeEnv();
  const changes = [];
  const fs = createAndroidFullscreen({
    target: env.root, doc: env.doc, win: env.win, storage: env.storage,
    onChange: (s) => changes.push(s),
  });

  env.root.dispatch('pointerup', { isPrimary: true, button: 0 });
  assert.equal(env.pressed, true);
  assert.equal(fs.enabled, true);

  // Player exits fullscreen -> aria-pressed flips false on same connected button
  env.button.setPressed(false);
  assert.equal(fs.enabled, false);
  assert.equal(env.storeMap.get('lt.android.fullscreen.v1'), '0');
  assert.ok(changes.length >= 2);

  // Reload does NOT force fullscreen back
  fs.dispose();
  const fs2 = createAndroidFullscreen({ target: env.root, doc: env.doc, win: env.win, storage: env.storage });
  assert.equal(fs2.enabled, false);
  env.root.dispatch('pointerup', { isPrimary: true, button: 0 });
  assert.equal(env.clicks, 1);

  // Settings toggle ON enters immediately; OFF exits and saves opt-out
  fs2.setEnabled(true);
  assert.equal(fs2.enabled, true);
  assert.equal(env.clicks, 2);
  assert.equal(env.pressed, true);

  fs2.setEnabled(false);
  assert.equal(fs2.enabled, false);
  assert.equal(env.clicks, 3);
  assert.equal(env.pressed, false);
  fs2.dispose();
});

test('button unmount/replace, app switch/lockscreen, pagehide, and dispose do NOT count as player opt-out', () => {
  // 1. Temporary button removal during header re-render
  const env1 = makeEnv();
  const fs1 = createAndroidFullscreen({ target: env1.root, doc: env1.doc, win: env1.win, storage: env1.storage });
  env1.root.dispatch('pointerup', { isPrimary: true, button: 0 });
  env1.unmountButton();
  fs1.sync();
  assert.equal(fs1.enabled, true);
  assert.equal(env1.storeMap.get('lt.android.fullscreen.v1'), undefined);
  env1.replaceButton(true);
  fs1.sync();
  env1.button.setPressed(false);
  assert.equal(fs1.enabled, false, 'real player exit on re-mounted button still opts out');
  assert.equal(env1.storeMap.get('lt.android.fullscreen.v1'), '0');
  fs1.dispose();

  // 2. Atomic button replacement with aria-pressed=false
  const env2 = makeEnv();
  const fs2 = createAndroidFullscreen({ target: env2.root, doc: env2.doc, win: env2.win, storage: env2.storage });
  env2.root.dispatch('pointerup', { isPrimary: true, button: 0 });
  env2.replaceButton(false);
  fs2.sync();
  assert.equal(fs2.enabled, true);
  assert.equal(env2.storeMap.get('lt.android.fullscreen.v1'), undefined);
  fs2.dispose();

  // 3. App switch / lockscreen (doc.hidden = true) + OS exits fullscreen
  const env3 = makeEnv();
  const fs3 = createAndroidFullscreen({ target: env3.root, doc: env3.doc, win: env3.win, storage: env3.storage });
  env3.root.dispatch('pointerup', { isPrimary: true, button: 0 });
  env3.doc.hidden = true;
  env3.doc.dispatch('visibilitychange');
  env3.button.setPressed(false);
  env3.doc.hidden = false;
  env3.doc.dispatch('visibilitychange');
  assert.equal(fs3.enabled, true);
  assert.equal(env3.storeMap.get('lt.android.fullscreen.v1'), undefined);
  fs3.dispose();

  // 4. pagehide
  const env4 = makeEnv();
  const fs4 = createAndroidFullscreen({ target: env4.root, doc: env4.doc, win: env4.win, storage: env4.storage });
  env4.root.dispatch('pointerup', { isPrimary: true, button: 0 });
  env4.win.dispatch('pagehide');
  env4.button.setPressed(false);
  assert.equal(fs4.enabled, true);
  assert.equal(env4.storeMap.get('lt.android.fullscreen.v1'), undefined);
  fs4.dispose();

  // 5. dispose / AbortSignal
  const env5 = makeEnv();
  const controller = new AbortController();
  createAndroidFullscreen({ target: env5.root, doc: env5.doc, win: env5.win, storage: env5.storage, signal: controller.signal });
  env5.root.dispatch('pointerup', { isPrimary: true, button: 0 });
  controller.abort();
  env5.button.setPressed(false);
  assert.equal(env5.storeMap.get('lt.android.fullscreen.v1'), undefined);
});

test('standalone PWA, late-mounted button, throwing click, and non-Android devices stay silent and safe', () => {
  const pwa = makeEnv({ queries: { '(display-mode: standalone)': true, '(pointer: coarse)': true, '(hover: none)': true } });
  assert.equal(isStandaloneDisplay(pwa.win), true);
  const fsPwa = createAndroidFullscreen({ target: pwa.root, doc: pwa.doc, win: pwa.win, storage: pwa.storage });
  assert.equal(fsPwa.supported(), false);
  pwa.root.dispatch('pointerup', { isPrimary: true, button: 0 });
  assert.equal(pwa.clicks, 0);
  fsPwa.dispose();

  const asyncBtn = makeEnv({ hasButton: false });
  const fsAsync = createAndroidFullscreen({ target: asyncBtn.root, doc: asyncBtn.doc, win: asyncBtn.win, storage: asyncBtn.storage });
  assert.equal(fsAsync.supported(), false);
  asyncBtn.root.dispatch('pointerup', { isPrimary: true, button: 0 });
  assert.equal(asyncBtn.clicks, 0);
  asyncBtn.mountButton();
  assert.equal(fsAsync.supported(), true);
  asyncBtn.root.dispatch('pointerup', { isPrimary: true, button: 0 });
  assert.equal(asyncBtn.clicks, 1);
  fsAsync.dispose();

  const rej = makeEnv({ clickBehavior: 'throw' });
  const fsRej = createAndroidFullscreen({ target: rej.root, doc: rej.doc, win: rej.win, storage: rej.storage });
  assert.doesNotThrow(() => rej.root.dispatch('pointerup', { isPrimary: true, button: 0 }));
  assert.equal(rej.clicks, 1);
  rej.root.dispatch('pointerup', { isPrimary: true, button: 0 });
  assert.equal(rej.clicks, 1, 'does not retry rejected fullscreen on later taps');
  fsRej.dispose();

  const desk = makeEnv({ ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0', platform: 'Win32', uaPlatform: 'Windows' });
  const fsDesk = createAndroidFullscreen({ target: desk.root, doc: desk.doc, win: desk.win, storage: desk.storage });
  assert.equal(fsDesk.supported(), false);
  desk.root.dispatch('pointerup', { isPrimary: true, button: 0 });
  assert.equal(desk.clicks, 0);
  fsDesk.dispose();
});
