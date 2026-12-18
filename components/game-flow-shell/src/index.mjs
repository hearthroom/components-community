// official/game-flow-shell: standard game flow overlays (loading, title, pause, result).
// Integrates optionally with official/game-core (save slots/restore/export/import + assets.preload)
// and coexists cleanly with host 36px control row, official/game-barrier, and official/game-hud-kit.

import { FLOW_TEXT, flowLocale } from './copy.mjs';
import { OUTCOMES, normalizeProgress, sanitizeOutcome, hasAvailableSave, formatResultStats, copyPlainText } from './core.mjs';
import { FLOW_CSS_ID, FLOW_CSS_VARS, FLOW_CSS } from './styles.mjs';

export {
  FLOW_TEXT,
  FLOW_CSS_VARS,
  OUTCOMES,
  flowLocale,
  normalizeProgress,
  sanitizeOutcome,
  hasAvailableSave,
  formatResultStats,
  copyPlainText,
};

const svg = (body) =>
  `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const OUTCOME_ICON = {
  victory: svg('<path d="M5 4h10v4a5 5 0 0 1-10 0V4z"/><path d="M5 6H3a2 2 0 0 0 2 2M15 6h2a2 2 0 0 1-2 2M10 13v3M7 16h6"/>'),
  defeat: svg('<circle cx="10" cy="10" r="7"/><path d="M7.5 7.5l5 5M12.5 7.5l-5 5"/>'),
  complete: svg('<circle cx="10" cy="10" r="7"/><path d="M6.8 10.3l2.2 2.2 4.3-4.6"/>'),
};

let seq = 0;

function injectCss(doc) {
  if (doc.getElementById(FLOW_CSS_ID)) return;
  const style = doc.createElement('style');
  style.id = FLOW_CSS_ID;
  style.textContent = FLOW_CSS;
  doc.head.appendChild(style);
}

function isProtectedSibling(node) {
  return (
    node.classList?.contains('hr-game-barrier') ||
    node.classList?.contains('hr-game-resume--hint') ||
    node.classList?.contains('hr-hud-layer') ||
    (node.classList?.contains('hr-vi') && Boolean(node.querySelector?.('.hr-vi-layer')))
  );
}

function hasHigherOverlay(container) {
  if (typeof container.querySelector !== 'function') return false;
  if (container.querySelector('.hr-game-barrier')) return true;
  if (container.querySelector('.hr-vi-layer')) return true;
  for (const hudLayer of container.querySelectorAll?.('.hr-hud-layer') || []) {
    if (!hudLayer.hidden) return true;
  }
  return false;
}

/**
 * Create a standard game flow overlay shell (loading, title, pause, result).
 * @param {object} options
 */
export function createFlowShell(options) {
  const opts = options || {};
  const { container, title = '', onStart, onRestart } = opts;
  if (!container) throw new TypeError('createFlowShell requires a container element');
  if (typeof onStart !== 'function') throw new TypeError('createFlowShell requires an onStart callback');
  if (typeof onRestart !== 'function') throw new TypeError('createFlowShell requires an onRestart callback');

  const doc = container.ownerDocument;
  const win = doc.defaultView;
  injectCss(doc);

  let lang = flowLocale(opts.locale ?? opts.sdk?.user?.get?.()?.locale);
  let currentGame = opts.game ?? null;
  const copyOverrides = opts.copy && typeof opts.copy === 'object' ? opts.copy : {};
  const t = () => ({ ...FLOW_TEXT[lang], ...copyOverrides });

  const difficulties = Array.isArray(opts.difficulties)
    ? opts.difficulties.filter((d) => d && typeof d.id === 'string' && d.id && typeof d.label === 'string')
    : [];
  let selectedDifficulty = difficulties.length
    ? (difficulties.some((d) => d.id === opts.defaultDifficulty) ? opts.defaultDifficulty : difficulties[0].id)
    : undefined;

  const rules = Array.isArray(opts.rules)
    ? opts.rules.map((r) => String(r ?? '').trim()).filter(Boolean)
    : [];

  const timers = new Set();
  const intervals = new Set();
  const later = (fn, ms) => {
    const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
    timers.add(id);
    return id;
  };
  const every = (fn, ms) => {
    const id = setInterval(fn, ms);
    intervals.add(id);
    return id;
  };
  const clearAllTimers = () => {
    for (const id of timers) clearTimeout(id);
    timers.clear();
    for (const id of intervals) clearInterval(id);
    intervals.clear();
  };

  const el = (tag, cls, text) => {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const btn = (cls, text, onClick, action) => {
    const b = el('button', 'hr-flow-btn ' + cls, text);
    b.type = 'button';
    if (action) b.setAttribute('data-flow-action', action);
    if (onClick) b.addEventListener('click', onClick);
    return b;
  };

  container.classList.add('hr-flow-root');
  const layer = el('div', 'hr-flow-layer');
  layer.lang = lang;
  layer.hidden = true;
  container.appendChild(layer);

  let currentScreen = 'none';
  let isPaused = false;
  let titleBusy = false;
  let pauseBusy = false;
  let lastTitleCanContinue = false;
  let lastPauseCanExport = false;
  let lastPauseCanImport = false;
  let destroyed = false;
  let screenSeq = 0;
  let loadSeq = 0;
  let returnFocus = null;
  let inerted = [];
  let lastLoading = { tip: '', progress: null, error: false };
  let lastResult = null;
  let loadingRefs = null;
  let retryHandler = null;
  let abortRetryWait = null;

  function cancelPendingRetry() {
    retryHandler = null;
    if (abortRetryWait) {
      const fn = abortRetryWait;
      abortRetryWait = null;
      fn();
    }
  }

  function emitPause(nextPaused) {
    if (isPaused === nextPaused) return;
    isPaused = nextPaused;
    try { opts.onPauseChange?.(nextPaused); } catch { /* keep UI consistent */ }
  }

  function applyInert() {
    for (const child of container.children) {
      if (child === layer || child.inert || isProtectedSibling(child)) continue;
      child.inert = true;
      inerted.push(child);
    }
  }

  function releaseVirtualInputInert() {
    inerted = inerted.filter((child) => {
      if (child.classList?.contains('hr-vi')) {
        child.inert = false;
        return false;
      }
      return true;
    });
  }

  function invokeSettings() {
    releaseVirtualInputInert();
    opts.onOpenSettings?.();
  }

  function releaseInert() {
    for (const child of inerted) child.inert = false;
    inerted = [];
  }

  function openLayer(nextScreen, card, headingEl) {
    if (currentScreen === 'none') {
      returnFocus = doc.activeElement;
    }
    const wasPaused = isPaused;
    currentScreen = nextScreen;
    if (nextScreen !== 'title') titleBusy = false;
    if (nextScreen !== 'pause') pauseBusy = false;
    layer.lang = lang;
    layer.setAttribute('data-flow-screen', nextScreen);
    layer.replaceChildren(card);
    layer.hidden = false;
    applyInert();
    if (nextScreen === 'pause') {
      if (!wasPaused) emitPause(true);
    } else if (wasPaused) {
      emitPause(false);
    }
    headingEl?.focus?.({ preventScroll: true });
  }

  function createDialogCard(titleText, subtitleText) {
    const id = 'hr-flow-title-' + (++seq);
    const card = el('div', 'hr-flow-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', id);
    const head = el('div', 'hr-flow-head');
    const h = el('h2', 'hr-flow-title', titleText);
    h.id = id;
    h.tabIndex = -1;
    head.append(h);
    if (subtitleText) head.append(el('p', 'hr-flow-subtitle', subtitleText));
    card.append(head);
    return { card, head, heading: h };
  }

  function makeFallbackCopyBox(textValue) {
    const copy = t();
    const wrap = el('div', 'hr-flow-fallback');
    wrap.hidden = true;
    const note = el('p', 'hr-flow-status', copy.copyFail);
    const input = el('input', 'hr-flow-fallback-input');
    input.readOnly = true;
    input.value = textValue;
    input.addEventListener('focus', () => input.select());
    input.addEventListener('click', () => input.select());
    wrap.append(note, input);
    return { wrap, input };
  }

  function renderLoadingScreen(loadingOpts = {}, { force = false } = {}) {
    if (destroyed) return;
    const copy = t();
    const staying = !force && currentScreen === 'loading' && Boolean(loadingRefs);
    const hasTip = Object.hasOwn(loadingOpts, 'tip');
    const hasProgress = Object.hasOwn(loadingOpts, 'progress');
    const tip = hasTip ? String(loadingOpts.tip ?? '') : (staying ? lastLoading.tip : '');
    const progress = hasProgress ? normalizeProgress(loadingOpts.progress) : (staying ? lastLoading.progress : null);
    const error = force ? lastLoading.error : false;
    lastLoading = { tip, progress, error };

    if (staying && loadingRefs) {
      updateLoadingView(loadingRefs, tip, progress, '');
      return;
    }

    screenSeq += 1;
    const { card, heading } = createDialogCard(title || copy.loading, title ? copy.loading : '');
    const wrap = el('div', 'hr-flow-progress-wrap');
    const meta = el('div', 'hr-flow-progress-meta');
    const tipEl = el('span', 'hr-flow-loading-tip', tip);
    const pctEl = el('span', 'hr-flow-progress-pct', progress === null ? '' : `${progress}%`);
    meta.append(tipEl, pctEl);

    const track = el('div', 'hr-flow-progress');
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    const fill = el('div', 'hr-flow-progress__fill');
    track.append(fill);
    wrap.append(meta, track);

    const alertEl = el('p', 'hr-flow-alert');
    alertEl.setAttribute('role', 'alert');
    alertEl.hidden = true;

    const retrySlot = el('div', 'hr-flow-actions');
    card.append(wrap, alertEl, retrySlot);
    loadingRefs = { tipEl, pctEl, track, fill, alertEl, retrySlot };
    updateLoadingView(loadingRefs, tip, progress, error ? copy.loadFailed : '');
    if (error && retryHandler) {
      retrySlot.replaceChildren(btn('hr-flow-btn--primary', copy.retryLoad, retryHandler, 'retry-load'));
    }
    openLayer('loading', card, heading);
  }

  function showLoading(loadingOpts = {}) {
    cancelPendingRetry();
    renderLoadingScreen(loadingOpts, { force: false });
  }

  function updateLoadingView(refs, tip, progress, errorMessage) {
    refs.tipEl.textContent = tip || '';
    if (progress === null) {
      refs.track.classList.add('hr-flow-progress--indeterminate');
      refs.track.removeAttribute('aria-valuenow');
      refs.fill.style.setProperty('width', '');
      refs.pctEl.textContent = '';
    } else {
      refs.track.classList.remove('hr-flow-progress--indeterminate');
      refs.track.setAttribute('aria-valuenow', String(progress));
      refs.fill.style.setProperty('width', `${progress}%`);
      refs.pctEl.textContent = `${progress}%`;
    }
    if (errorMessage) {
      refs.alertEl.textContent = errorMessage;
      refs.alertEl.hidden = false;
    } else {
      refs.alertEl.hidden = true;
      refs.retrySlot.replaceChildren();
    }
  }

  async function loadAssetGroup(group, loadOpts = {}) {
    if (destroyed) return;
    const myLoad = ++loadSeq;
    const tips = Array.isArray(loadOpts.tips) ? loadOpts.tips.map((s) => String(s ?? '')).filter(Boolean) : [];
    const tipIntervalMs = Number.isFinite(loadOpts.tipIntervalMs) && loadOpts.tipIntervalMs >= 200 ? loadOpts.tipIntervalMs : 2400;
    const waitForRetry = loadOpts.waitForRetry === true;

    const runOnce = async () => {
      let tipIndex = 0;
      let fakeProgress = 12;
      retryHandler = null;
      lastLoading.error = false;
      renderLoadingScreen({ tip: tips[0] || '', progress: typeof loadOpts.loader === 'function' ? 0 : fakeProgress });

      let tipTimer = null;
      let progressTimer = null;
      const stopLoadTimers = () => {
        if (tipTimer !== null) { clearInterval(tipTimer); intervals.delete(tipTimer); tipTimer = null; }
        if (progressTimer !== null) { clearInterval(progressTimer); intervals.delete(progressTimer); progressTimer = null; }
      };

      if (tips.length > 1) {
        tipTimer = every(() => {
          if (destroyed || myLoad !== loadSeq || currentScreen !== 'loading') { stopLoadTimers(); return; }
          tipIndex = (tipIndex + 1) % tips.length;
          renderLoadingScreen({ tip: tips[tipIndex] });
        }, tipIntervalMs);
      }

      try {
        if (typeof loadOpts.loader === 'function') {
          await loadOpts.loader((pct) => {
            if (destroyed || myLoad !== loadSeq || currentScreen !== 'loading') return;
            renderLoadingScreen({ progress: pct });
          });
        } else if (typeof currentGame?.assets?.preload === 'function') {
          progressTimer = every(() => {
            if (destroyed || myLoad !== loadSeq || currentScreen !== 'loading') { stopLoadTimers(); return; }
            fakeProgress = Math.min(88, fakeProgress + 9);
            renderLoadingScreen({ progress: fakeProgress });
          }, 180);
          await currentGame.assets.preload(group);
        }
        stopLoadTimers();
        if (!destroyed && myLoad === loadSeq && currentScreen === 'loading') {
          renderLoadingScreen({ progress: 100 });
          loadOpts.onLoaded?.();
        }
        return { ok: true };
      } catch (error) {
        stopLoadTimers();
        return { ok: false, error };
      }
    };

    for (;;) {
      const result = await runOnce();
      if (result.ok) return;
      if (destroyed || myLoad !== loadSeq || currentScreen !== 'loading' || !loadingRefs) {
        throw result.error;
      }
      const copy = t();
      lastLoading.error = true;
      updateLoadingView(loadingRefs, lastLoading.tip, lastLoading.progress, copy.loadFailed);

      if (waitForRetry) {
        const shouldContinue = await new Promise((resolve) => {
          let settled = false;
          const finish = (val) => {
            if (settled) return;
            settled = true;
            retryHandler = null;
            abortRetryWait = null;
            resolve(val);
          };
          abortRetryWait = () => finish(false);
          retryHandler = () => finish(true);
          loadingRefs.retrySlot.replaceChildren(
            btn('hr-flow-btn--primary', copy.retryLoad, retryHandler, 'retry-load'),
          );
        });
        if (!shouldContinue || destroyed || myLoad !== loadSeq || currentScreen !== 'loading') {
          throw result.error;
        }
        continue;
      }

      retryHandler = () => {
        retryHandler = null;
        void loadAssetGroup(group, loadOpts).catch(() => {});
      };
      loadingRefs.retrySlot.replaceChildren(
        btn('hr-flow-btn--primary', copy.retryLoad, retryHandler, 'retry-load'),
      );
      throw result.error;
    }
  }

  function showTitle() {
    if (destroyed) return;
    cancelPendingRetry();
    clearAllTimers();
    loadingRefs = null;
    titleBusy = false;
    screenSeq += 1;
    const mySeq = screenSeq;
    const copy = t();
    const { card, heading } = createDialogCard(title, opts.subtitle);

    if (difficulties.length > 0) {
      const sec = el('div', 'hr-flow-section');
      const lbl = el('p', 'hr-flow-label', copy.difficulty);
      const groupId = 'hr-flow-diff-' + (++seq);
      lbl.id = groupId;
      const group = el('div', 'hr-flow-diffs');
      group.setAttribute('role', 'radiogroup');
      group.setAttribute('aria-labelledby', groupId);
      const radioEls = [];
      const syncRadios = () => {
        for (const item of radioEls) {
          const active = item.id === selectedDifficulty;
          item.el.setAttribute('aria-checked', String(active));
          item.el.tabIndex = active ? 0 : -1;
        }
      };
      for (const diff of difficulties) {
        const rb = el('button', 'hr-flow-diff', diff.label);
        rb.type = 'button';
        rb.setAttribute('role', 'radio');
        rb.setAttribute('data-flow-difficulty', diff.id);
        rb.addEventListener('click', () => {
          selectedDifficulty = diff.id;
          syncRadios();
        });
        rb.addEventListener('keydown', (e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
          e.preventDefault();
          const idx = radioEls.findIndex((r) => r.id === selectedDifficulty);
          const step = e.key === 'ArrowRight' ? 1 : -1;
          const next = radioEls[(idx + step + radioEls.length) % radioEls.length];
          selectedDifficulty = next.id;
          syncRadios();
          next.el.focus?.();
        });
        radioEls.push({ id: diff.id, el: rb });
        group.append(rb);
      }
      syncRadios();
      sec.append(lbl, group);
      card.append(sec);
    }

    if (rules.length > 0) {
      const sec = el('div', 'hr-flow-section');
      sec.append(el('p', 'hr-flow-label', copy.rules));
      const list = el('ol', 'hr-flow-rules');
      for (const line of rules.slice(0, 3)) {
        list.append(el('li', '', line));
      }
      sec.append(list);
      card.append(sec);
    }

    const alertEl = el('p', 'hr-flow-alert');
    alertEl.setAttribute('role', 'alert');
    alertEl.hidden = true;
    card.append(alertEl);

    const actions = el('div', 'hr-flow-actions');
    const canCont = hasAvailableSave(currentGame, opts.canContinue);
    lastTitleCanContinue = canCont;
    const actionButtons = [];
    const setBusy = (next) => {
      titleBusy = next;
      for (const b of actionButtons) b.disabled = next;
    };

    const runStart = async (mode) => {
      if (titleBusy || destroyed) return;
      setBusy(true);
      alertEl.hidden = true;
      try {
        if (mode === 'continue' && opts.autoRestore !== false && typeof currentGame?.save?.restore === 'function') {
          const restored = await currentGame.save.restore();
          if (destroyed || screenSeq !== mySeq) return;
          if (!restored) {
            alertEl.textContent = copy.restoreFailed;
            alertEl.hidden = false;
            setBusy(false);
            return;
          }
        }
        await onStart({
          mode,
          ...(selectedDifficulty !== undefined ? { difficulty: selectedDifficulty } : {}),
        });
        if (!destroyed && screenSeq === mySeq) {
          hideAll();
        }
      } catch {
        if (!destroyed && screenSeq === mySeq) {
          alertEl.textContent = copy.actionFailed;
          alertEl.hidden = false;
          setBusy(false);
        }
      }
    };

    if (canCont) {
      const contBtn = btn('hr-flow-btn--primary', copy.continueGame, () => { void runStart('continue'); }, 'continue');
      const newBtn = btn('hr-flow-btn--secondary', copy.newGame, () => { void runStart('new'); }, 'start-new');
      actionButtons.push(contBtn, newBtn);
      actions.append(contBtn, newBtn);
    } else {
      const startBtn = btn('hr-flow-btn--primary', copy.startGame, () => { void runStart('new'); }, 'start-new');
      actionButtons.push(startBtn);
      actions.append(startBtn);
    }

    if (typeof opts.onOpenSettings === 'function') {
      const settingsBtn = btn('hr-flow-btn--ghost', copy.settings, () => { invokeSettings(); }, 'settings');
      actionButtons.push(settingsBtn);
      actions.append(settingsBtn);
    }

    card.append(actions);
    openLayer('title', card, heading);
  }

  function renderPauseScreen({ force = false } = {}) {
    if (destroyed || (!force && currentScreen === 'pause')) return;
    cancelPendingRetry();
    clearAllTimers();
    loadingRefs = null;
    pauseBusy = false;
    screenSeq += 1;
    const mySeq = screenSeq;
    const copy = t();
    const { card, heading } = createDialogCard(copy.paused, title);

    const alertEl = el('p', 'hr-flow-alert');
    alertEl.setAttribute('role', 'alert');
    alertEl.hidden = true;

    const actions = el('div', 'hr-flow-actions');
    const busyButtons = [];
    const setPauseBusy = (next) => {
      pauseBusy = next;
      for (const b of busyButtons) b.disabled = next;
    };

    const resumeBtn = btn('hr-flow-btn--primary', copy.resume, () => {
      if (!pauseBusy) closePause();
    }, 'resume');
    busyButtons.push(resumeBtn);
    actions.append(resumeBtn);

    const runRestart = async () => {
      if (pauseBusy || destroyed) return;
      setPauseBusy(true);
      alertEl.hidden = true;
      try {
        await onRestart();
        if (!destroyed && screenSeq === mySeq) {
          pauseBusy = false;
          hideAll();
        }
      } catch {
        if (!destroyed && screenSeq === mySeq) {
          setPauseBusy(false);
          alertEl.textContent = copy.actionFailed;
          alertEl.hidden = false;
        }
      }
    };

    const confirmBox = el('div', 'hr-flow-confirm');
    confirmBox.hidden = true;
    confirmBox.append(el('p', 'hr-flow-confirm__text', copy.restartConfirmText));
    const confirmRow = el('div', 'hr-flow-actions hr-flow-actions--row');
    const confirmRestartBtn = btn('hr-flow-btn--danger', copy.restartConfirm, () => { void runRestart(); }, 'restart-confirm');
    const cancelRestartBtn = btn('hr-flow-btn--secondary', copy.restartCancel, () => { confirmBox.hidden = true; }, 'restart-cancel');
    busyButtons.push(confirmRestartBtn, cancelRestartBtn);
    confirmRow.append(confirmRestartBtn, cancelRestartBtn);
    confirmBox.append(confirmRow);

    const restartBtn = btn('hr-flow-btn--secondary', copy.restart, () => {
      if (pauseBusy) return;
      if (opts.confirmRestart === false) {
        void runRestart();
      } else {
        confirmBox.hidden = !confirmBox.hidden;
      }
    }, 'restart-request');
    busyButtons.push(restartBtn);
    actions.append(restartBtn, confirmBox);

    if (typeof opts.onOpenSettings === 'function') {
      const settingsBtn = btn('hr-flow-btn--secondary', copy.settings, () => { if (!pauseBusy) invokeSettings(); }, 'settings');
      busyButtons.push(settingsBtn);
      actions.append(settingsBtn);
    }

    if (rules.length > 0) {
      const rulesPanel = el('div', 'hr-flow-panel');
      rulesPanel.hidden = true;
      const list = el('ol', 'hr-flow-rules');
      for (const line of rules.slice(0, 3)) list.append(el('li', '', line));
      rulesPanel.append(list);
      actions.append(
        btn('hr-flow-btn--ghost', copy.rules, () => { rulesPanel.hidden = !rulesPanel.hidden; }, 'toggle-rules'),
        rulesPanel,
      );
    }

    const canExport = typeof currentGame?.save?.export === 'function';
    const canImport = typeof currentGame?.save?.import === 'function';
    lastPauseCanExport = canExport;
    lastPauseCanImport = canImport;
    if (opts.showSaveTransfer !== false && (canExport || canImport)) {
      const savePanel = el('div', 'hr-flow-panel');
      savePanel.hidden = true;
      const saveStatus = el('p', 'hr-flow-status');
      saveStatus.setAttribute('data-flow-save-status', '');
      saveStatus.setAttribute('aria-live', 'polite');

      if (canExport) {
        const fb = makeFallbackCopyBox('');
        const exportBtn = btn('hr-flow-btn--secondary', copy.exportSave, async () => {
          if (pauseBusy || destroyed) return;
          let payload;
          try {
            if (typeof currentGame?.save?.export !== 'function') throw new Error('export unavailable');
            payload = String(currentGame.save.export() ?? '');
          } catch {
            saveStatus.textContent = copy.actionFailed;
            return;
          }
          const ok = await copyPlainText(payload, win?.navigator?.clipboard);
          if (destroyed || screenSeq !== mySeq) return;
          if (ok) {
            fb.wrap.hidden = true;
            saveStatus.textContent = copy.copied;
            later(() => { if (!destroyed && screenSeq === mySeq && saveStatus.textContent === copy.copied) saveStatus.textContent = ''; }, 2400);
          } else {
            fb.input.value = payload;
            fb.wrap.hidden = false;
            fb.input.focus();
            fb.input.select();
          }
        }, 'export-save');
        busyButtons.push(exportBtn);
        savePanel.append(exportBtn, fb.wrap);
      }

      if (canImport) {
        const importInput = el('input', 'hr-flow-input hr-flow-import-input');
        importInput.setAttribute('placeholder', copy.importPlaceholder);
        importInput.setAttribute('aria-label', copy.importPlaceholder);
        const importBtn = btn('hr-flow-btn--secondary', copy.importSave, async () => {
          if (pauseBusy || destroyed) return;
          const raw = String(importInput.value ?? '').trim();
          if (!raw) {
            saveStatus.textContent = copy.importFailed;
            return;
          }
          setPauseBusy(true);
          let ok = false;
          try {
            ok = typeof currentGame?.save?.import === 'function' && Boolean(await currentGame.save.import(raw));
          } catch { ok = false; }
          if (destroyed || screenSeq !== mySeq) return;
          if (ok) {
            importInput.value = '';
            try { await opts.onSaveImport?.(); } catch { /* keep imported state & status */ }
            if (destroyed || screenSeq !== mySeq) return;
            setPauseBusy(false);
            saveStatus.textContent = copy.importSuccess;
          } else {
            setPauseBusy(false);
            saveStatus.textContent = copy.importFailed;
          }
        }, 'import-save');
        busyButtons.push(importBtn);
        savePanel.append(importInput, importBtn);
      }

      savePanel.append(saveStatus);
      actions.append(
        btn('hr-flow-btn--ghost', copy.saveTransfer, () => { savePanel.hidden = !savePanel.hidden; }, 'toggle-save'),
        savePanel,
      );
    }

    if (opts.showBackToTitle !== false) {
      const backBtn = btn('hr-flow-btn--ghost', copy.backToTitle, () => { if (!pauseBusy) showTitle(); }, 'back-to-title');
      busyButtons.push(backBtn);
      actions.append(backBtn);
    }

    card.append(alertEl, actions);
    openLayer('pause', card, heading);
  }

  function openPause() {
    renderPauseScreen({ force: false });
  }

  function closePause() {
    if (destroyed || currentScreen !== 'pause') return;
    hideAll();
  }

  function showResult(result) {
    if (destroyed) return;
    if (!result || typeof result !== 'object') throw new TypeError('showResult requires a result object');
    const outcome = sanitizeOutcome(result.outcome);
    cancelPendingRetry();
    clearAllTimers();
    loadingRefs = null;
    screenSeq += 1;
    const mySeq = screenSeq;
    lastResult = {
      outcome,
      headline: result.headline !== undefined ? String(result.headline) : undefined,
      grade: result.grade !== undefined ? String(result.grade) : undefined,
      stats: formatResultStats(result.stats),
      summary: result.summary !== undefined ? String(result.summary) : undefined,
      shareText: result.shareText !== undefined ? String(result.shareText) : undefined,
    };

    const copy = t();
    const headline = lastResult.headline || copy[outcome];
    const { card, head, heading } = createDialogCard(headline, title);

    const badgeRow = el('div', 'hr-flow-badge-row');
    const badge = el('span', `hr-flow-badge hr-flow-badge--${outcome}`);
    const iconWrap = el('span', '');
    iconWrap.innerHTML = OUTCOME_ICON[outcome];
    badge.append(iconWrap, el('span', '', copy[outcome]));
    badgeRow.append(badge);
    if (lastResult.grade) {
      const gradeEl = el('span', 'hr-flow-grade', lastResult.grade);
      gradeEl.setAttribute('aria-label', `${copy.grade}: ${lastResult.grade}`);
      badgeRow.append(gradeEl);
    }
    head.append(badgeRow);

    if (lastResult.stats.length > 0) {
      const grid = el('div', 'hr-flow-stats');
      grid.setAttribute('data-count', String(lastResult.stats.length));
      for (const row of lastResult.stats) {
        const cell = el('div', 'hr-flow-stat');
        cell.append(
          el('span', 'hr-flow-stat__label', row.label),
          el('span', 'hr-flow-stat__value', row.value),
        );
        grid.append(cell);
      }
      card.append(grid);
    }

    if (lastResult.summary) {
      const sec = el('div', 'hr-flow-section');
      sec.append(el('p', 'hr-flow-label', copy.summary));
      sec.append(el('p', 'hr-flow-summary', lastResult.summary));
      card.append(sec);
    }

    const alertEl = el('p', 'hr-flow-alert');
    alertEl.setAttribute('role', 'alert');
    alertEl.hidden = true;
    card.append(alertEl);

    const actions = el('div', 'hr-flow-actions');
    let busy = false;
    const playAgainBtn = btn('hr-flow-btn--primary', copy.playAgain, async () => {
      if (busy || destroyed) return;
      busy = true;
      playAgainBtn.disabled = true;
      alertEl.hidden = true;
      try {
        await onRestart();
        if (!destroyed && screenSeq === mySeq) hideAll();
      } catch {
        if (!destroyed && screenSeq === mySeq) {
          busy = false;
          playAgainBtn.disabled = false;
          alertEl.textContent = copy.actionFailed;
          alertEl.hidden = false;
        }
      }
    }, 'play-again');
    actions.append(playAgainBtn);

    if (lastResult.shareText) {
      const fb = makeFallbackCopyBox(lastResult.shareText);
      const shareBtn = btn('hr-flow-btn--secondary', copy.share, async () => {
        const ok = await copyPlainText(lastResult.shareText, win?.navigator?.clipboard);
        if (destroyed || screenSeq !== mySeq) return;
        if (ok) {
          fb.wrap.hidden = true;
          shareBtn.textContent = `✓ ${copy.copied}`;
          later(() => { if (!destroyed && screenSeq === mySeq) shareBtn.textContent = copy.share; }, 2200);
        } else {
          fb.wrap.hidden = false;
          fb.input.focus();
          fb.input.select();
        }
      }, 'share');
      actions.append(shareBtn, fb.wrap);
    }

    if (opts.showBackToTitle !== false) {
      actions.append(btn('hr-flow-btn--ghost', copy.backToTitle, () => showTitle(), 'back-to-title'));
    }

    card.append(actions);
    openLayer('result', card, heading);
  }

  function hideAll() {
    if (destroyed) return;
    cancelPendingRetry();
    clearAllTimers();
    loadingRefs = null;
    titleBusy = false;
    pauseBusy = false;
    screenSeq += 1;
    const wasPaused = isPaused;
    currentScreen = 'none';
    layer.hidden = true;
    layer.removeAttribute('data-flow-screen');
    layer.replaceChildren();
    releaseInert();
    if (wasPaused) emitPause(false);
    if (returnFocus?.isConnected) returnFocus.focus?.({ preventScroll: true });
    returnFocus = null;
  }

  function setGame(nextGame) {
    if (destroyed) return;
    currentGame = nextGame ?? null;
    if (currentScreen === 'title' && !titleBusy) {
      if (hasAvailableSave(currentGame, opts.canContinue) !== lastTitleCanContinue) {
        showTitle();
      }
    } else if (currentScreen === 'pause' && !pauseBusy) {
      const canExport = typeof currentGame?.save?.export === 'function';
      const canImport = typeof currentGame?.save?.import === 'function';
      if (opts.showSaveTransfer !== false && (canExport !== lastPauseCanExport || canImport !== lastPauseCanImport)) {
        renderPauseScreen({ force: true });
      }
    }
  }

  function setLocale(nextLocale) {
    if (destroyed) return;
    lang = flowLocale(nextLocale);
    layer.lang = lang;
    if (currentScreen === 'title') showTitle();
    else if (currentScreen === 'pause') renderPauseScreen({ force: true });
    else if (currentScreen === 'result' && lastResult) showResult(lastResult);
    else if (currentScreen === 'loading') renderLoadingScreen(lastLoading, { force: true });
  }

  const onKeydown = (e) => {
    if (
      e.key === 'Escape' &&
      !e.defaultPrevented &&
      currentScreen === 'pause' &&
      !pauseBusy &&
      !destroyed &&
      !layer.inert &&
      !hasHigherOverlay(container)
    ) {
      e.preventDefault();
      e.stopImmediatePropagation();
      closePause();
    }
  };
  const onBackdropClick = (e) => {
    if (e.target === layer && currentScreen === 'pause' && !pauseBusy && !destroyed) {
      closePause();
    }
  };
  win?.addEventListener?.('keydown', onKeydown, true);
  layer.addEventListener('click', onBackdropClick);

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    titleBusy = false;
    pauseBusy = false;
    cancelPendingRetry();
    clearAllTimers();
    loadingRefs = null;
    win?.removeEventListener?.('keydown', onKeydown, true);
    layer.removeEventListener('click', onBackdropClick);
    const wasPaused = isPaused;
    currentScreen = 'none';
    releaseInert();
    layer.remove();
    container.classList.remove('hr-flow-root');
    if (wasPaused) emitPause(false);
    if (returnFocus?.isConnected) returnFocus.focus?.({ preventScroll: true });
    returnFocus = null;
  }

  return Object.freeze({
    get screen() { return currentScreen; },
    get paused() { return isPaused; },
    get difficulty() { return selectedDifficulty; },
    showLoading,
    loadAssetGroup,
    showTitle,
    hideAll,
    openPause,
    closePause,
    showResult,
    setGame,
    setLocale,
    destroy,
  });
}
