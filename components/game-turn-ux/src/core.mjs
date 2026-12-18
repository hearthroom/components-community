// Headless core of official/game-turn-ux: one status for "can the player act now",
// driven by game-core's direct turn path. execute(steps) runs game.turn.run(steps)
// with no quote and no confirmation, then maps the result to one status. No DOM.
//
// Ten public statuses (components-spec §3.3). A failure whose charge cannot be known
// (charged null or not settled) is reported as 'failed_charged' with charge 'unknown':
// that status never claims an amount, only points at the host record, which is the
// honest thing to show when the outcome is unknown. state.charge tells the three apart:
// 'none' (settled, nothing charged), 'some' (charged > 0), 'unknown'.

export const STATUSES = Object.freeze(['ready', 'invalid_input', 'running', 'insufficient', 'tool_unsupported',
  'rate_limited', 'needs_reconcile', 'locked', 'failed_uncharged', 'failed_charged']);

const SUCCESS = new Set(['applied', 'fallback']);
const LOCKS = new Set(['newer_progress', 'progress_unverified']);
const TOOL_CODES = new Set(['MODEL_UNSUPPORTED', 'tool_mode_unsupported']);
const WAIT_CODES = new Set(['RATE_LIMITED', 'PAUSED']);

const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const freeze = (x) => Object.freeze(x);

/** The terminal outcome row if the turn did not succeed, or null.
 * A failed attempt followed by a repair attempt of the same step is superseded by the repair row;
 * trailing `previous_step_stopped` cascade rows yield to the actual failing step before them. */
function failingRow(result) {
  const rows = Array.isArray(result?.rows) ? result.rows : [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (!object(r)) continue;
    if (r.status === 'stopped' && r.error === 'previous_step_stopped') continue;
    return SUCCESS.has(r.status) ? null : r;
  }
  return null;
}

/** 'none' | 'some' | 'unknown' for a whole turn result. */
export function chargeOf(result) {
  const rows = Array.isArray(result?.rows) ? result.rows : [];
  const total = result?.charged;
  if ((Number.isFinite(total) && total > 0) || rows.some((r) => Number.isFinite(r?.charged) && r.charged > 0)) return 'some';
  if (total === 0 && rows.every((r) => r?.charged === 0 && r?.settled === true)) return 'none';
  return 'unknown';
}

/**
 * @param {{ game: object, sdk?: object, onStatusChange?: (state: object) => void,
 *   onSwitchModel?: (state: object) => void | Promise<void>,
 *   onSkip?: (state: object) => boolean | void | Promise<boolean | void>, barrier?: boolean,
 *   setTimer?: (fn: Function, ms: number) => unknown, clearTimer?: (id: unknown) => void }} options
 *   barrier: true when official/game-barrier is on the card. Main-chat failures and the
 *   locks are then the barrier's; this core stays 'ready' for them.
 */
export function createTurnUxCore({ game, sdk, onStatusChange, onSwitchModel, onSkip, barrier = false, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  if (!game || !game.turn || typeof game.turn.run !== 'function' || typeof game.turn.pending !== 'function') {
    throw new TypeError('game-turn-ux: game with turn.run and turn.pending is required');
  }
  let state = freeze({ status: 'ready' });
  let timer = null, live = true, turnNo = 0, running = null, lastSteps = null, skipping = false;
  const log = [], offs = [];

  function set(next) {
    if (!live) return;
    const same = next.status === state.status && next.actorLabel === state.actorLabel && next.retryAfterSec === state.retryAfterSec &&
      next.message === state.message && next.charge === state.charge && next.code === state.code &&
      next.canRetry === state.canRetry && next.canSwitchModel === state.canSwitchModel && next.canSkip === state.canSkip;
    if (same) return;
    state = freeze({ ...next });
    if (typeof onStatusChange === 'function') { try { onStatusChange(state); } catch { /* card bug */ } }
  }
  function stopTimer() { if (timer !== null) { clearTimer(timer); timer = null; } }

  function pendingInfo() {
    try { return game.turn.pending() || null; } catch { return null; }
  }
  function ownsPending(p) {
    return Boolean(p && !(barrier && p.channel === 'main'));
  }
  function retryableInfo() {
    if (typeof game.turn.retryable !== 'function') return null;
    try { return game.turn.retryable() || null; } catch { return null; }
  }
  function canRetryNow() {
    if (lockStatus() || ownsPending(pendingInfo())) return false;
    if (typeof game.turn.retryable === 'function' && typeof game.turn.retry === 'function') {
      const info = retryableInfo();
      return Boolean(info && !(barrier && info.channel === 'main'));
    }
    return false;
  }
  function canSwitchModelNow() {
    return typeof onSwitchModel === 'function' || typeof sdk?.model?.openPicker === 'function';
  }
  function canSkipNow() {
    return typeof onSkip === 'function';
  }
  function retryFlags() {
    const canRetry = canRetryNow();
    const canSwitchModel = canSwitchModelNow();
    const canSkip = canSkipNow();
    return {
      ...(canRetry ? { canRetry: true } : {}),
      ...(canSwitchModel ? { canSwitchModel: true } : {}),
      ...(canSkip ? { canSkip: true } : {}),
    };
  }

  function finishCooldown(code) {
    if (!live || state.status !== 'rate_limited') return;
    const lock = lockStatus();
    if (lock) { set(barrier ? { status: 'ready' } : { status: 'locked', code: lock }); return; }
    if (ownsPending(pendingInfo())) { set({ status: 'needs_reconcile', code }); return; }
    if (canRetryNow()) {
      const info = retryableInfo();
      set(statusForRetryable({ ...info, error: info?.error || code }));
      return;
    }
    set({ status: 'ready' });
  }

  // The platform gave no wait time: show rate_limited without a number and return to
  // ready (or retryable failure when a turn is waiting) after a fixed pause.
  const QUIET_WAIT_MS = 15000;
  function quietWait(code) {
    stopTimer();
    set({ status: 'rate_limited', code });
    timer = setTimer(() => {
      timer = null;
      finishCooldown(code);
    }, QUIET_WAIT_MS);
  }

  function countdown(seconds, code) {
    stopTimer();
    let left = seconds;
    set({ status: 'rate_limited', retryAfterSec: left, code });
    const tick = () => {
      timer = null;
      if (!live || state.status !== 'rate_limited') return;
      left -= 1;
      if (left <= 0) { finishCooldown(code); return; }
      set({ status: 'rate_limited', retryAfterSec: left, code });
      timer = setTimer(tick, 1000);
    };
    timer = setTimer(tick, 1000);
  }

  function lockStatus() {
    const reason = game.locked;
    return LOCKS.has(reason) ? reason : null;
  }

  function statusForRetryable(info) {
    const code = typeof info?.error === 'string' ? info.error : undefined;
    if (code === 'INSUFFICIENT') return { status: 'insufficient', code, ...retryFlags() };
    if (TOOL_CODES.has(code)) return { status: 'tool_unsupported', code, ...retryFlags() };
    if (info?.charge === 'none' && code !== 'confirmation_required') {
      return { status: 'failed_uncharged', charge: 'none', code, ...retryFlags() };
    }
    const charge = info?.charge === 'some' ? 'some' : 'unknown';
    return { status: 'failed_charged', charge, code, ...retryFlags() };
  }

  // Maps a finished (or thrown) turn to the next status.
  function settle(result) {
    stopTimer();
    const lock = lockStatus();
    const row = failingRow(result);
    if (lock || (row && LOCKS.has(row.error))) {
      return barrier ? set({ status: 'ready' }) : set({ status: 'locked', code: lock || row.error });
    }
    if (!row) {
      if (ownsPending(pendingInfo())) return set({ status: 'needs_reconcile' });
      lastSteps = null;
      return set({ status: 'ready' });
    }
    if (barrier && row.channel === 'main') return set({ status: 'ready' }); // the barrier's B1/B2 dialogs own these
    const code = typeof row.error === 'string' ? row.error : undefined;
    if (code === 'cancelled') { lastSteps = null; return set({ status: 'ready' }); }
    if (code === 'INSUFFICIENT') return set({ status: 'insufficient', code, ...retryFlags() });
    if (TOOL_CODES.has(code)) return set({ status: 'tool_unsupported', code, ...retryFlags() });
    if (WAIT_CODES.has(code)) {
      const s = Number(row.retryAfter);
      return Number.isSafeInteger(s) && s > 0 ? countdown(s, code) : quietWait(code);
    }
    // An unresolved step: the outcome must be checked before another turn can start.
    if (row.status === 'unknown' && ownsPending(pendingInfo())) return set({ status: 'needs_reconcile', code });
    const charge = chargeOf(result);
    return set({ status: charge === 'none' ? 'failed_uncharged' : 'failed_charged', charge, code, ...retryFlags() });
  }

  // Reads local state only: game.turn.pending(), game.turn.retryable() and game.locked never touch the network.
  function refresh() {
    if (!live || running) return state;
    const lock = lockStatus();
    if (lock) { set(barrier ? { status: 'ready' } : { status: 'locked', code: lock }); return state; }
    const pending = pendingInfo();
    if (ownsPending(pending)) { set({ status: 'needs_reconcile' }); return state; }
    const retryInfo = retryableInfo();
    if (retryInfo && !(barrier && retryInfo.channel === 'main')) {
      if (state.status === 'ready' || state.status === 'needs_reconcile' || state.status === 'locked') {
        set(statusForRetryable(retryInfo));
      }
      return state;
    }
    if (['needs_reconcile', 'locked', 'failed_uncharged', 'failed_charged', 'insufficient', 'tool_unsupported'].includes(state.status)) {
      set({ status: 'ready' });
    }
    return state;
  }

  function labelOf(steps, index) {
    if (!Array.isArray(steps) || !steps.length) return undefined;
    const s = steps[Math.min(index, steps.length - 1)];
    return typeof s?.actorLabel === 'string' && s.actorLabel ? s.actorLabel : undefined;
  }

  /** Runs the steps directly. Resolves to the TurnResult, or null when the player cannot act now. */
  async function execute(steps) {
    if (!live || running || !Array.isArray(steps) || !steps.length) return null;
    if (['needs_reconcile', 'locked'].includes(state.status) || (state.status === 'rate_limited' && timer !== null)) return null;
    stopTimer();
    turnNo += 1;
    const turn = turnNo;
    lastSteps = steps.map((s) => ({ ...s }));
    running = { steps, index: 0, turn };
    set({ status: 'running', actorLabel: labelOf(steps, 0) });
    const plain = steps.map(({ step, input, instance }) => ({ step, ...(input === undefined ? {} : { input }), ...(instance === undefined ? {} : { instance }) }));
    let result;
    try {
      result = await game.turn.run(plain);
    } catch (error) {
      running = null;
      log.push(freeze({ turn, step: steps[0].step, actorLabel: labelOf(steps, 0), status: 'error' }));
      if (lockStatus()) { settle(null); throw error; }
      if (ownsPending(pendingInfo())) { set({ status: 'needs_reconcile' }); throw error; }
      if (pendingInfo() && barrier) { set({ status: 'ready' }); throw error; }
      // Thrown before or around sending: nothing proves a charge either way.
      set({ status: 'failed_charged', charge: 'unknown', code: 'error', ...retryFlags() });
      throw error;
    }
    running = null;
    // Rows follow the steps in order (repairs reuse the same step), so the label comes from the same position.
    for (const [i, r] of (Array.isArray(result?.rows) ? result.rows : []).entries()) {
      log.push(freeze({ turn, step: String(r?.step ?? ''), actorLabel: labelOf(steps, i), status: String(r?.status ?? 'unknown') }));
    }
    settle(result);
    return result;
  }

  /** Only from the player's click: asks the platform how the unfinished turn ended. */
  async function reconcile() {
    if (!live || running || skipping || typeof game.turn.resume !== 'function') return null;
    running = { steps: [], index: 0, turn: turnNo };
    set({ status: 'running' });
    let result;
    try { result = await game.turn.resume({ manual: true }); } catch (error) {
      running = null;
      set({ status: 'needs_reconcile', code: 'error' });
      throw error;
    } finally { running = null; }
    if (result === null) {
      if (ownsPending(pendingInfo())) {
        set({ status: 'needs_reconcile', code: 'NETWORK' });
        return null;
      }
      set({ status: 'ready' });
      refresh();
      return null;
    }
    settle(result);
    return result;
  }

  /** Only from the player's click: safely retries the unapplied failed tail on the same turn. */
  async function retry() {
    if (!live || running || skipping || lockStatus()) return null;
    if (state.status === 'rate_limited' && timer !== null) return null;
    if (ownsPending(pendingInfo())) return reconcile();
    if (typeof game.turn.retry !== 'function' || !canRetryNow()) return null;
    stopTimer();
    const info = retryableInfo();
    const offset = info?.offset ?? 0;
    const retrySteps = Array.isArray(info?.steps)
      ? info.steps.map((s, idx) => ({
          ...s,
          actorLabel: labelOf(lastSteps, offset + idx),
        }))
      : [];
    running = { steps: retrySteps, index: 0, turn: turnNo };
    set({ status: 'running', actorLabel: labelOf(retrySteps, 0) });
    let result;
    try {
      result = await game.turn.retry();
    } catch (error) {
      running = null;
      log.push(freeze({ turn: turnNo, step: retrySteps[0]?.step ?? '', actorLabel: labelOf(retrySteps, 0), status: 'error' }));
      if (lockStatus()) { settle(null); throw error; }
      if (ownsPending(pendingInfo())) { set({ status: 'needs_reconcile', code: 'error' }); throw error; }
      if (pendingInfo() && barrier) { set({ status: 'ready' }); throw error; }
      set({ status: 'failed_charged', charge: 'unknown', code: 'error', ...retryFlags() });
      throw error;
    }
    running = null;
    for (const [i, r] of (Array.isArray(result?.rows) ? result.rows : []).entries()) {
      log.push(freeze({ turn: turnNo, step: String(r?.step ?? ''), actorLabel: labelOf(retrySteps, i), status: String(r?.status ?? 'unknown') }));
    }
    settle(result);
    return result;
  }

  /** Opens the card's model switcher or the platform model picker when available. */
  async function switchModel() {
    if (!live || running || skipping) return false;
    if (typeof onSwitchModel === 'function') {
      await onSwitchModel(state);
      return true;
    }
    if (typeof sdk?.model?.openPicker === 'function') {
      await sdk.model.openPicker();
      return true;
    }
    return false;
  }

  /** Only from the player's click: delegates skipping a failed turn to the card's onSkip hook. */
  async function skip() {
    if (!live || running || skipping || lockStatus() || ownsPending(pendingInfo())) return false;
    if (!['failed_uncharged', 'failed_charged', 'insufficient', 'tool_unsupported'].includes(state.status)) return false;
    if (typeof onSkip !== 'function') return false;
    skipping = true;
    const snapshot = state;
    try {
      const out = await onSkip(snapshot);
      if (out === false) return false;
      if (live && !running && state === snapshot) dismiss();
      return true;
    } finally {
      skipping = false;
    }
  }

  function setInvalid(message) {
    if (!live || running || !['ready', 'invalid_input'].includes(state.status)) return false;
    set({ status: 'invalid_input', message: typeof message === 'string' ? message : undefined });
    return true;
  }
  function clearInvalid() { if (state.status === 'invalid_input') set({ status: 'ready' }); }

  /** The player closed a failure line. */
  function dismiss() {
    if (['failed_uncharged', 'failed_charged', 'insufficient', 'tool_unsupported'].includes(state.status)) set({ status: 'ready' });
  }

  // Step progress moves the running label to the next actor; locks and route changes land at once.
  if (typeof game.on === 'function') {
    offs.push(game.on('turn:step', () => {
      if (!running || !running.steps.length) return;
      running.index += 1;
      set({ status: 'running', actorLabel: labelOf(running.steps, running.index) });
    }));
    offs.push(game.on('turn:needs-attention', (row) => {
      if (LOCKS.has(row?.error) && !barrier) set({ status: 'locked', code: row.error });
    }));
    offs.push(game.on('route:invalidate', () => {
      stopTimer();
      lastSteps = null;
      if (!running) set({ status: 'ready' });
    }));
    offs.push(game.on('state:change', (e) => {
      if (e?.reason === 'restore' && !running) refresh();
    }));
  }

  refresh();

  function getRunLog() { return log.map((r) => ({ ...r })); }
  function getState() { return state; }
  function dispose() {
    live = false; stopTimer();
    for (const off of offs) { try { if (typeof off === 'function') off(); } catch { /* ignore */ } }
  }

  return freeze({ execute, retry, reconcile, switchModel, skip, refresh, setInvalid, clearInvalid, dismiss, getRunLog, getState, dispose });
}
