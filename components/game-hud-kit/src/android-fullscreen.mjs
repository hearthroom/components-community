// Zero-dependency Android auto-fullscreen helper for cards running inside a host stage.
// Activates the host's own [data-lt="fullscreen"] control on the first user gesture on
// Android phones/tablets so platform dialogs stay inside fullscreen, and remembers if
// the player explicitly exits fullscreen.

export const FULLSCREEN_LABELS = Object.freeze({
  'zh-Hant': '自動全螢幕',
  'zh-Hans': '自动全屏',
  en: 'Auto fullscreen',
  ja: '自動で全画面表示',
  ko: '자동 전체 화면',
});

const LEGACY_LOCALE_ORDER = Object.freeze(['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko']);

function resolveLocale(locale) {
  if (typeof locale === 'number' && Number.isInteger(locale)) {
    return LEGACY_LOCALE_ORDER[locale] ?? 'en';
  }
  const raw = String(locale || '').trim();
  if (Object.prototype.hasOwnProperty.call(FULLSCREEN_LABELS, raw)) return raw;
  const base = raw.split(/[-_]/)[0].toLowerCase();
  if (base === 'zh') return /hans|cn|sg/i.test(raw) ? 'zh-Hans' : 'zh-Hant';
  return Object.prototype.hasOwnProperty.call(FULLSCREEN_LABELS, base) ? base : 'en';
}

export function fullscreenLabel(locale = 'en') {
  return FULLSCREEN_LABELS[resolveLocale(locale)];
}

export function isAndroidDevice(win = globalThis) {
  const nav = win?.navigator;
  if (!nav) return false;
  const ua = String(nav.userAgent ?? '');
  const plat = String(nav.userAgentData?.platform ?? '');
  const legacyPlat = String(nav.platform ?? '');
  // Direct Android phone or tablet signal (checked before host legacy platform for DevTools UA emulation).
  if (/^android$/i.test(plat) || /android/i.test(ua)) return true;
  // Exclude iPhone, iPad (including iPadOS reporting Macintosh/MacIntel), macOS, Windows, ChromeOS.
  if (/iphone|ipad|ipod/i.test(ua)) return false;
  if (/macintosh|mac os x/i.test(ua) || /^mac/i.test(plat) || /^mac/i.test(legacyPlat)) return false;
  if (/windows|cros/i.test(ua) || /^(win|chrome os)/i.test(plat) || /^win/i.test(legacyPlat)) return false;
  // Android tablet requesting "Desktop site" reports Linux + coarse touch primary pointer + no hover.
  const linux = /linux/i.test(plat) || /linux/i.test(legacyPlat) || /\blinux\b/i.test(ua);
  if (!linux) return false;
  const touch = (nav.maxTouchPoints ?? 0) > 0;
  const coarse = !!win.matchMedia?.('(pointer: coarse)')?.matches;
  const noHover = !!win.matchMedia?.('(hover: none)')?.matches;
  return touch && coarse && noHover;
}

export function isStandaloneDisplay(win = globalThis) {
  const mm = (query) => !!win?.matchMedia?.(query)?.matches;
  return !!win?.navigator?.standalone || mm('(display-mode: standalone)') || mm('(display-mode: fullscreen)');
}

function readFlag(storage, key) {
  try { return storage?.getItem(key) !== '0'; } catch { return true; }
}

function writeFlag(storage, key, enabled) {
  try { storage?.setItem(key, enabled ? '1' : '0'); } catch { /* ignore private-mode storage errors */ }
}

/**
 * Automatically click the host's fullscreen control on the player's first gesture on
 * Android phones/tablets, remember explicit exits, and ignore transient unmount,
 * visibility change, pagehide, or dispose.
 *
 * @param {{
 *   target?: EventTarget,
 *   doc?: Document,
 *   win?: Window,
 *   storage?: Storage | null,
 *   storageKey?: string,
 *   selector?: string,
 *   onChange?: (state: { supported: boolean, enabled: boolean, active: boolean }) => void,
 *   signal?: AbortSignal,
 * }} [options]
 */
export function createAndroidFullscreen({
  target,
  doc = target?.ownerDocument ?? globalThis.document,
  win = doc?.defaultView ?? globalThis,
  storage,
  storageKey = 'lt.android.fullscreen.v1',
  selector = '[data-lt="fullscreen"]',
  onChange,
  signal,
} = {}) {
  const store = storage ?? (() => { try { return win?.localStorage; } catch { return null; } })();
  const android = isAndroidDevice(win);
  const findButton = () => {
    try {
      const btn = doc?.querySelector?.(selector) ?? null;
      return btn && btn.isConnected !== false ? btn : null;
    } catch {
      return null;
    }
  };
  const isActive = () => findButton()?.getAttribute?.('aria-pressed') === 'true';
  // Capture home-screen / PWA standalone launch once before web fullscreen toggles display-mode.
  const launchedStandalone = isStandaloneDisplay(win) && !isActive();

  let enabled = readFlag(store, storageKey);
  let attempted = false;
  let wasActive = !doc?.hidden && isActive();
  let clicking = false;
  let togglingOff = false;
  let disposed = false;
  let observedBtn = null;
  let btnObserver = null;
  let rootObserver = null;

  const supported = () => !disposed && android && !launchedStandalone && !!findButton();
  const snapshot = () => ({ supported: supported(), enabled, active: isActive() });
  let last = snapshot();

  function notify() {
    const next = snapshot();
    if (next.supported !== last.supported || next.enabled !== last.enabled || next.active !== last.active) {
      last = next;
      onChange?.(next);
    }
  }

  function clickButton() {
    const btn = findButton();
    if (!btn || typeof btn.click !== 'function') return false;
    clicking = true;
    try {
      btn.click();
      return true;
    } catch {
      return false;
    } finally {
      clicking = false;
    }
  }

  function ensureRootObserver() {
    if (rootObserver || disposed || !android || launchedStandalone) return;
    if (doc?.documentElement && typeof win?.MutationObserver === 'function') {
      rootObserver = new win.MutationObserver(sync);
      rootObserver.observe(doc.documentElement, { childList: true, subtree: true });
    }
  }

  function watchButton(btn) {
    if (btn === observedBtn) return;
    btnObserver?.disconnect();
    btnObserver = null;
    observedBtn = btn;
    if (btn && typeof win?.MutationObserver === 'function') {
      btnObserver = new win.MutationObserver(sync);
      btnObserver.observe(btn, { attributes: true, attributeFilter: ['aria-pressed'] });
    }
    if (btn && rootObserver) {
      rootObserver.disconnect();
      rootObserver = null;
    } else if (!btn) {
      ensureRootObserver();
    }
  }

  function sync() {
    if (disposed) return snapshot();
    const prevBtn = observedBtn;
    const btn = findButton();
    watchButton(btn);
    // Button gone (header re-render / stage close) or page hidden (app switch / screen lock)
    // must never be recorded as a player opting out of fullscreen.
    if (!btn || doc?.hidden) {
      wasActive = false;
      notify();
      return last;
    }
    const pressedAttr = btn.getAttribute?.('aria-pressed');
    const active = pressedAttr === 'true';
    const sameButton = btn === prevBtn;
    if (wasActive && sameButton && pressedAttr === 'false' && !togglingOff) {
      enabled = false;
      attempted = true;
      writeFlag(store, storageKey, false);
    }
    wasActive = active;
    notify();
    return last;
  }

  function onVisibility() {
    if (disposed) return;
    if (doc?.hidden) {
      wasActive = false;
      return;
    }
    // Returning from background / lockscreen: adopt current state without treating OS exit as opt-out.
    const btn = findButton();
    watchButton(btn);
    wasActive = btn?.getAttribute?.('aria-pressed') === 'true';
    notify();
  }

  function onPageHide() {
    wasActive = false;
  }

  function onGesture(event) {
    if (disposed || clicking || attempted || !enabled || !android || launchedStandalone || doc?.hidden) return;
    if (event?.type === 'pointerup' && (event.isPrimary === false || (event.button != null && event.button !== 0))) return;
    const btn = findButton();
    if (!btn) return;
    if (event?.target && btn.contains?.(event.target)) return;
    watchButton(btn);
    if (btn.getAttribute?.('aria-pressed') === 'true') {
      wasActive = true;
      attempted = true;
      notify();
      return;
    }
    attempted = true;
    clickButton();
    sync();
  }

  function setEnabled(next) {
    if (disposed) return;
    const value = !!next;
    enabled = value;
    writeFlag(store, storageKey, value);
    if (value) {
      attempted = false;
      if (supported() && !isActive()) {
        attempted = true;
        clickButton();
      }
    } else {
      attempted = true;
      if (isActive()) {
        togglingOff = true;
        try { clickButton(); } finally { togglingOff = false; }
      }
    }
    sync();
  }

  const lifetime = new AbortController();
  const opts = { capture: true, passive: true, signal: lifetime.signal };
  const listenTarget = target ?? doc;
  listenTarget?.addEventListener?.('pointerup', onGesture, opts);
  listenTarget?.addEventListener?.('click', onGesture, opts);
  doc?.addEventListener?.('fullscreenchange', sync, { signal: lifetime.signal });
  doc?.addEventListener?.('visibilitychange', onVisibility, { signal: lifetime.signal });
  win?.addEventListener?.('pagehide', onPageHide, { signal: lifetime.signal });

  watchButton(findButton());
  if (!observedBtn) ensureRootObserver();

  function dispose() {
    if (disposed) return;
    disposed = true;
    wasActive = false;
    lifetime.abort();
    btnObserver?.disconnect();
    rootObserver?.disconnect();
    btnObserver = null;
    rootObserver = null;
    observedBtn = null;
  }

  if (signal?.aborted) dispose();
  else signal?.addEventListener?.('abort', dispose, { once: true });

  return Object.freeze({
    get enabled() { return enabled; },
    supported,
    isActive,
    setEnabled,
    sync,
    dispose,
  });
}
