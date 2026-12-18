// Headless AI wait-stage & recovery state machine for official/wait-stage.
// Binds sdk.generation (four waiting phases + official failure outcome recovery)
// and optional game-core turn events without ever reading or mutating game.state or ctx.rng.

import { WAIT_TEXT, waitLocale, phaseCopy, mapActionError } from './copy.mjs';

export const WAIT_PHASES = Object.freeze(['idle', 'preparing', 'summarizing', 'thinking', 'writing']);

function normalizePhase(p) {
  const s = String(p || '').trim();
  return WAIT_PHASES.includes(s) ? s : 'idle';
}

function normalizeOutcome(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const actions = Array.isArray(raw.actions)
    ? raw.actions
        .filter((a) => a && typeof a.action === 'string' && a.action.trim())
        .map((a) => ({ action: String(a.action), label: String(a.label || a.action) }))
    : [];
  return Object.freeze({
    kind: String(raw.kind || 'model-error'),
    label: String(raw.label || ''),
    sub: String(raw.sub || ''),
    actions: Object.freeze(actions),
  });
}

function banterPoolFor(banters, phase) {
  if (Array.isArray(banters)) return banters.filter((s) => typeof s === 'string' && s.trim());
  if (banters && typeof banters === 'object') {
    const specific = banters[phase];
    if (Array.isArray(specific) && specific.length) {
      return specific.filter((s) => typeof s === 'string' && s.trim());
    }
    const def = banters.default;
    if (Array.isArray(def) && def.length) {
      return def.filter((s) => typeof s === 'string' && s.trim());
    }
  }
  return [];
}

/**
 * Creates a headless wait-stage controller.
 *
 * @param {{
 *   sdk?: object,
 *   game?: object,
 *   recovery?: boolean | 'auto',
 *   locale?: string,
 *   copy?: Record<string, string>,
 *   elapsedThresholdSec?: number,
 *   rotateMs?: number,
 *   banters?: string[] | Record<string, string[]>,
 *   interactions?: Array<{ id: string, label: string, reply?: string | ((ctx: object) => string), onTap?: (ctx: object) => void }>,
 *   onStateChange?: (state: object) => void,
 *   onInteraction?: (item: object, ctx: object) => void,
 *   now?: () => number,
 *   setTimer?: (fn: () => void, ms: number) => any,
 *   clearTimer?: (id: any) => void,
 *   setInterval?: (fn: () => void, ms: number) => any,
 *   clearInterval?: (id: any) => void,
 * }} [options]
 */
export function createWaitStageCore(options = {}) {
  const lang = waitLocale(options.locale ?? options.sdk?.user?.get?.()?.locale);
  const text = Object.freeze({ ...WAIT_TEXT[lang], ...(options.copy || {}) });
  const recoveryMode = options.recovery === false ? false : options.recovery === true ? true : 'auto';
  const recoveryEnabled = recoveryMode === true ? true : recoveryMode === false ? false : !options.game;
  const elapsedThresholdSec =
    typeof options.elapsedThresholdSec === 'number' && options.elapsedThresholdSec >= 0
      ? options.elapsedThresholdSec
      : 3;
  const rotateMs = typeof options.rotateMs === 'number' && options.rotateMs > 0 ? options.rotateMs : 3800;
  const nowFn = options.now || (() => Date.now());
  const setTimer = options.setTimer || ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer || ((id) => clearTimeout(id));
  const setIv = options.setInterval || ((fn, ms) => setInterval(fn, ms));
  const clearIv = options.clearInterval || ((id) => clearInterval(id));
  const banters = options.banters || [];
  const interactions = Array.isArray(options.interactions)
    ? options.interactions.filter((x) => x && typeof x.id === 'string' && typeof x.label === 'string')
    : [];

  let disposed = false;
  let phase = 'idle';
  let since = 0;
  let outcome = null;
  let actorLabel = '';
  let manualActorLabel = false;
  let preview = '';
  let banterIndex = 0;
  let interactionFeedback = '';
  const interactionCounts = new Map();
  let actingAction = '';
  let actionError = '';
  let actSeq = 0;

  let tickTimer = null;
  let banterTimer = null;
  let previewTimer = null;
  const unsubs = [];

  function stopTimers() {
    if (tickTimer != null) { clearIv(tickTimer); tickTimer = null; }
    if (banterTimer != null) { clearIv(banterTimer); banterTimer = null; }
  }

  function stopPreviewTimer() {
    if (previewTimer != null) { clearTimer(previewTimer); previewTimer = null; }
  }

  function currentBanter() {
    const pool = banterPoolFor(banters, phase);
    if (!pool.length) return '';
    return pool[banterIndex % pool.length];
  }

  function elapsedSecOf() {
    if (phase === 'idle' || !since) return 0;
    return Math.max(0, Math.floor((nowFn() - since) / 1000));
  }

  function snapshot() {
    const elapsedSec = elapsedSecOf();
    const showElapsed = phase !== 'idle' && elapsedSec >= elapsedThresholdSec;
    const pCopy = phaseCopy(phase, text);
    const pool = banterPoolFor(banters, phase);
    const visible = phase !== 'idle' || outcome !== null || preview.length > 0;
    return Object.freeze({
      visible,
      phase,
      since,
      elapsedSec,
      showElapsed,
      title: outcome ? outcome.label : pCopy.title,
      sub: outcome
        ? (outcome.sub || (outcome.kind === 'outcome-unconfirmed' ? text.unconfirmedSub : ''))
        : pCopy.sub,
      actorLabel,
      preview,
      banter: currentBanter(),
      hasMultipleBanters: pool.length > 1,
      interactionFeedback,
      interactions,
      outcome,
      recoveryEnabled,
      actingAction,
      actionError,
    });
  }

  function notify() {
    if (disposed) return;
    if (typeof options.onStateChange === 'function') options.onStateChange(snapshot());
  }

  function syncTimers() {
    stopTimers();
    if (disposed || phase === 'idle') return;
    tickTimer = setIv(() => {
      if (disposed || phase === 'idle') { stopTimers(); return; }
      notify();
    }, 1000);
    const pool = banterPoolFor(banters, phase);
    if (pool.length > 1) {
      banterTimer = setIv(() => {
        if (disposed || phase === 'idle') { stopTimers(); return; }
        banterIndex = (banterIndex + 1) % pool.length;
        notify();
      }, rotateMs);
    }
  }

  /** Sets the current waiting phase (`idle` | `preparing` | `summarizing` | `thinking` | `writing`). */
  function setPhase(nextPhase, nextSince) {
    if (disposed) return snapshot();
    const normalized = normalizePhase(nextPhase);
    const changed = normalized !== phase;
    phase = normalized;
    if (phase === 'idle') {
      since = 0;
      actorLabel = '';
      manualActorLabel = false;
      stopTimers();
      stopPreviewTimer();
      preview = '';
      interactionFeedback = '';
    } else {
      actSeq++;
      outcome = null;
      actionError = '';
      actingAction = '';
      since = typeof nextSince === 'number' && nextSince > 0 ? nextSince : (changed || !since ? nowFn() : since);
      if (changed) banterIndex = 0;
      syncTimers();
    }
    notify();
    return snapshot();
  }

  /** Sets or clears a platform failure outcome (`{ kind, label, sub, actions }`). */
  function setOutcome(nextOutcome) {
    if (disposed) return snapshot();
    actSeq++;
    const normalized = normalizeOutcome(nextOutcome);
    actionError = '';
    actingAction = '';
    if (!recoveryEnabled) {
      outcome = null;
      if (normalized) {
        phase = 'idle';
        since = 0;
        actorLabel = '';
        manualActorLabel = false;
        stopTimers();
        stopPreviewTimer();
        preview = '';
        interactionFeedback = '';
      }
      notify();
      return snapshot();
    }
    outcome = normalized;
    if (outcome) {
      phase = 'idle';
      since = 0;
      stopTimers();
      stopPreviewTimer();
      preview = '';
    }
    notify();
    return snapshot();
  }

  /** Shows a short local preview line (e.g., immediate judgment reaction) before rotating banters. */
  function setPreview(line, durationMs = 2400) {
    if (disposed) return snapshot();
    stopPreviewTimer();
    preview = String(line || '').trim();
    if (preview && durationMs > 0) {
      previewTimer = setTimer(() => {
        previewTimer = null;
        preview = '';
        notify();
      }, durationMs);
    }
    notify();
    return snapshot();
  }

  /**
   * Manually enters a waiting stage (for instant reaction on send or custom async work).
   */
  function start(initialPhase = 'preparing', startOpts = {}) {
    if (disposed) return snapshot();
    const target = normalizePhase(initialPhase);
    if (startOpts.actorLabel) {
      actorLabel = String(startOpts.actorLabel);
      manualActorLabel = true;
    } else {
      manualActorLabel = false;
    }
    interactionFeedback = '';
    if (startOpts.preview) {
      setPreview(startOpts.preview, startOpts.previewMs ?? 2400);
    }
    return setPhase(target === 'idle' ? 'preparing' : target, startOpts.since);
  }

  /** Exits waiting back to `idle` and clears any active preview. */
  function stop() {
    if (disposed) return snapshot();
    stopPreviewTimer();
    preview = '';
    interactionFeedback = '';
    return setPhase('idle', 0);
  }

  /** Dismisses the currently displayed failure outcome card. */
  function dismissOutcome() {
    if (disposed) return snapshot();
    actSeq++;
    outcome = null;
    actionError = '';
    actingAction = '';
    notify();
    return snapshot();
  }

  /** Manually cycles to the next local banter line (zero cost, deterministic). */
  function nextBanter() {
    const pool = banterPoolFor(banters, phase);
    if (!pool.length) return '';
    banterIndex = (banterIndex + 1) % pool.length;
    notify();
    return pool[banterIndex];
  }

  /**
   * Triggers a zero-cost local idle interaction by id.
   * Never makes AI calls and never touches game-core state or rng.
   */
  function triggerInteraction(id) {
    if (disposed) return { ok: false, count: 0, feedback: '' };
    const item = interactions.find((x) => x.id === id);
    if (!item) return { ok: false, count: 0, feedback: '' };
    const count = (interactionCounts.get(id) || 0) + 1;
    interactionCounts.set(id, count);
    const ctx = { id, count, phase, elapsedSec: elapsedSecOf() };
    const replyText = typeof item.reply === 'function' ? String(item.reply(ctx) ?? '') : String(item.reply ?? '');
    interactionFeedback = replyText;
    if (typeof item.onTap === 'function') item.onTap(ctx);
    if (typeof options.onInteraction === 'function') options.onInteraction(item, ctx);
    notify();
    return { ok: true, count, feedback: replyText };
  }

  function handleActError(err, seq) {
    const code = String(err?.code || '');
    if (disposed || seq !== actSeq) {
      return Promise.resolve({ ok: false, code: code || 'STALE', error: err });
    }
    actingAction = '';
    actionError = mapActionError(code, text);
    notify();
    return Promise.resolve({ ok: false, code: code || 'UNKNOWN', error: err });
  }

  /**
   * Runs one of the platform's failure recovery actions via `sdk.generation.act(action)`.
   * Invokes `sdk.generation.act` SYNCHRONOUSLY before updating UI/returning a Promise
   * so the browser's trusted click gesture is preserved and a throwing listener cannot
   * prevent the call or strand `actingAction`.
   */
  function act(action) {
    if (disposed || !action) return Promise.resolve({ ok: false, code: 'INVALID_ARGS' });
    if (!recoveryEnabled) return Promise.resolve({ ok: false, code: 'RECOVERY_DISABLED' });
    if (actingAction) return Promise.resolve({ ok: false, code: 'BUSY' });
    const gen = options.sdk?.generation;
    if (!gen || typeof gen.act !== 'function') {
      actionError = text.errNotSupported;
      notify();
      return Promise.resolve({ ok: false, code: 'NOT_SUPPORTED' });
    }
    const target = String(action);
    const seq = ++actSeq;
    actingAction = target;
    actionError = '';
    let resultPromise;
    try {
      resultPromise = gen.act(target);
    } catch (err) {
      return handleActError(err, seq);
    }
    try {
      notify();
    } catch {
      /* keep settlement wired even if a caller listener throws */
    }
    return Promise.resolve(resultPromise).then(
      (res) => {
        if (disposed || seq !== actSeq) return { ok: true, result: res, stale: true };
        actingAction = '';
        actionError = '';
        notify();
        return { ok: true, result: res };
      },
      (err) => handleActError(err, seq),
    );
  }

  function resetAll() {
    actSeq++;
    stopTimers();
    stopPreviewTimer();
    phase = 'idle';
    since = 0;
    outcome = null;
    actorLabel = '';
    manualActorLabel = false;
    preview = '';
    banterIndex = 0;
    interactionFeedback = '';
    interactionCounts.clear();
    actingAction = '';
    actionError = '';
    notify();
  }

  // Bind Hearthroom SDK generation lifecycle if present (gracefully skips missing APIs on older pages).
  const sdk = options.sdk;
  if (sdk) {
    try {
      const initial = sdk.generation?.get?.();
      if (initial && typeof initial === 'object') {
        const initPhase = normalizePhase(initial.phase);
        if (initPhase !== 'idle') {
          phase = initPhase;
          since = typeof initial.since === 'number' && initial.since > 0 ? initial.since : nowFn();
          syncTimers();
        } else if (recoveryEnabled && initial.outcome) {
          outcome = normalizeOutcome(initial.outcome);
        }
      }
    } catch {
      /* older host without sdk.generation */
    }
    if (typeof sdk.on === 'function') {
      let alive = true;
      unsubs.push(() => { alive = false; });
      const addSdkListener = (ev, fn) => {
        const off = sdk.on(ev, fn);
        if (typeof off === 'function') unsubs.push(off);
      };
      addSdkListener('generation:phase', (payload) => {
        if (!alive || disposed || !payload) return;
        setPhase(payload.phase, payload.since);
      });
      addSdkListener('generation:outcome', (payload) => {
        if (!alive || disposed) return;
        setOutcome(payload || null);
      });
      addSdkListener('conversation:switch', () => {
        if (!alive || disposed) return;
        resetAll();
      });
      addSdkListener('dispose', () => {
        if (!alive) return;
        dispose();
      });
    }
  }

  // Optional read-only subscription to real official/game-core turn events
  // (`turn:step`, `turn:done`, `turn:needs-attention`); never touches game.state or ctx.rng.
  const game = options.game;
  if (game && typeof game.on === 'function') {
    const offStep = game.on('turn:step', (payload) => {
      if (disposed || !payload) return;
      if (payload.status === 'failed' || payload.status === 'stopped') return;
      if (payload.step && !manualActorLabel) actorLabel = String(payload.step);
      setPhase('thinking', since || nowFn());
    });
    const offDone = game.on('turn:done', () => {
      if (disposed) return;
      stop();
    });
    const offAttn = game.on('turn:needs-attention', () => {
      if (disposed) return;
      stop();
    });
    for (const off of [offStep, offDone, offAttn]) {
      if (typeof off === 'function') unsubs.push(off);
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    actSeq++;
    stopTimers();
    stopPreviewTimer();
    while (unsubs.length) {
      const fn = unsubs.pop();
      try { fn(); } catch { /* ignore */ }
    }
  }

  return Object.freeze({
    start,
    stop,
    setPhase,
    setOutcome,
    setPreview,
    dismissOutcome,
    nextBanter,
    triggerInteraction,
    act,
    getState: snapshot,
    dispose,
    recoveryEnabled,
    text,
    locale: lang,
  });
}
