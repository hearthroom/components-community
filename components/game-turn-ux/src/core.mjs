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
// Failures that the same request will hit again: retrying them on its own only wastes the
// player's wait (credits, a model that cannot use tools, a refused or changed step).
const NO_AUTO_RETRY = new Set(['cancelled', 'INSUFFICIENT', 'CHARGE_LIMIT', 'LIMIT_REACHED', 'UNAUTHORIZED',
  'INVALID_ARGS', 'NOT_SUPPORTED', 'MODEL_UNSUPPORTED', 'tool_mode_unsupported', 'moderated',
  'step_version_changed', 'budget_exceeded', 'confirmation_unavailable',
  'confirmation_timeout', 'newer_progress', 'progress_unverified']);
export const AUTO_RETRY_DEFAULT = Object.freeze({ attempts: 2, delaysMs: Object.freeze([1000, 3000]) });
const AUTO_RETRY_MAX = 5;

/** { attempts, delaysMs } from the card's autoRetry option: a count, an object, or 0 / false to turn it off. */
export function autoRetryPolicy(option) {
  if (option === undefined || option === null || option === true) return AUTO_RETRY_DEFAULT;
  if (option === false) return Object.freeze({ attempts: 0, delaysMs: AUTO_RETRY_DEFAULT.delaysMs });
  const raw = typeof option === 'number' ? { attempts: option } : (object(option) ? option : {});
  const n = Number(raw.attempts ?? AUTO_RETRY_DEFAULT.attempts);
  const attempts = Number.isFinite(n) ? Math.min(AUTO_RETRY_MAX, Math.max(0, Math.trunc(n))) : AUTO_RETRY_DEFAULT.attempts;
  const delays = Array.isArray(raw.delaysMs) ? raw.delaysMs.map(Number).filter((ms) => Number.isFinite(ms) && ms >= 0) : [];
  return Object.freeze({ attempts, delaysMs: Object.freeze(delays.length ? delays : [...AUTO_RETRY_DEFAULT.delaysMs]) });
}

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

/** The heavier of two charge words: 'some' over 'unknown' over 'none'. */
function heavierCharge(a, b) {
  if (a === 'some' || b === 'some') return 'some';
  if (a === 'unknown' || b === 'unknown') return 'unknown';
  return 'none';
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
 *   autoRetry?: number | false | { attempts?: number, delaysMs?: number[] },
 *   setTimer?: (fn: Function, ms: number) => unknown, clearTimer?: (id: unknown) => void }} options
 *   barrier: true when official/game-barrier is on the card. Main-chat failures and the
 *   locks are then the barrier's; this core stays 'ready' for them.
 *   autoRetry: how many times a failed AI turn is retried on its own before the bar shows
 *   Retry / Switch model / Skip (default 2, after 1 s then 3 s; 0 turns it off).
 */
export function createTurnUxCore({ game, sdk, onStatusChange, onSwitchModel, onSkip, barrier = false, autoRetry, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  if (!game || !game.turn || typeof game.turn.run !== 'function' || typeof game.turn.pending !== 'function') {
    throw new TypeError('game-turn-ux: game with turn.run and turn.pending is required');
  }
  let state = freeze({ status: 'ready' });
  let timer = null, live = true, turnNo = 0, running = null, lastSteps = null, skipping = false;
  const policy = autoRetryPolicy(autoRetry);
  // Automatic retries already spent on the current turn; a new turn or a success starts over.
  // autoCharge: the heaviest charge of this turn's earlier automatic attempts, kept across a
  // rate-limit cooldown so a free last attempt never hides a charged one.
  let autoUsed = 0, autoCharge = 'none', autoWait = null;
  const log = [], offs = [];

  function set(next) {
    if (!live) return;
    const same = next.status === state.status && next.actorLabel === state.actorLabel && next.retryAfterSec === state.retryAfterSec &&
      next.message === state.message && next.charge === state.charge && next.code === state.code &&
      next.canRetry === state.canRetry && next.canSwitchModel === state.canSwitchModel && next.canSkip === state.canSkip &&
      next.retryAttempt === state.retryAttempt;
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
      if (autoUsed < policy.attempts && !running && !skipping) { retryAfterCooldown(); return; }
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

  // Maps a finished (or thrown) turn to the next status. `earlier` is the charge of
  // automatic attempts before this result, so a free last attempt never hides a charged one.
  function settle(result, earlier = autoCharge) {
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
    if (code === 'INSUFFICIENT') return set({ status: 'insufficient', code, ...(earlier !== 'none' ? { charge: earlier } : {}), ...retryFlags() });
    if (TOOL_CODES.has(code)) return set({ status: 'tool_unsupported', code, ...retryFlags() });
    if (WAIT_CODES.has(code)) {
      autoCharge = heavierCharge(autoCharge, chargeOf(result));
      const s = Number(row.retryAfter);
      return Number.isSafeInteger(s) && s > 0 ? countdown(s, code) : quietWait(code);
    }
    // An unresolved step: the outcome must be checked before another turn can start.
    if (row.status === 'unknown' && ownsPending(pendingInfo())) return set({ status: 'needs_reconcile', code });
    const charge = heavierCharge(chargeOf(result), earlier);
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

  function retryStepsOf(info) {
    const offset = info?.offset ?? 0;
    return Array.isArray(info?.steps)
      ? info.steps.map((s, idx) => ({ ...s, actorLabel: labelOf(lastSteps, offset + idx) }))
      : [];
  }
  function logRows(result, steps, turn) {
    for (const [i, r] of (Array.isArray(result?.rows) ? result.rows : []).entries()) {
      log.push(freeze({ turn, step: String(r?.step ?? ''), actorLabel: labelOf(steps, i), status: String(r?.status ?? 'unknown') }));
    }
  }
  // A thrown retry: the bar shows what can be known, the same way for the player's click and the automatic one.
  function settleThrown(steps) {
    log.push(freeze({ turn: turnNo, step: steps[0]?.step ?? '', actorLabel: labelOf(steps, 0), status: 'error' }));
    if (lockStatus()) { settle(null); return; }
    if (ownsPending(pendingInfo())) { set({ status: 'needs_reconcile', code: 'error' }); return; }
    if (pendingInfo() && barrier) { set({ status: 'ready' }); return; }
    settleNotSent();
  }
  // game.turn.run()/retry() threw with no turn left pending: the core records a pending turn
  // before it sends anything, so this attempt never went out and charged nothing (a missing
  // capability, a closed stage, a conversation that changed). Earlier attempts keep their charge.
  // Retry runs the same steps again; the barrier's own panel covers a capability that is gone.
  function settleNotSent() {
    const charge = autoCharge;
    const canRetry = canRetryNow() || Boolean(lastSteps?.length);
    set({ status: charge === 'none' ? 'failed_uncharged' : 'failed_charged', charge, code: 'not_sent', ...retryFlags(), ...(canRetry ? { canRetry: true } : {}) });
  }

  function stopAutoWait() {
    if (!autoWait) return;
    const { id, resolve } = autoWait;
    autoWait = null;
    clearTimer(id);
    resolve(false);
  }
  // Resolves true after ms, or false when the wait is cancelled (dispose, route change).
  function pauseBeforeRetry(ms) {
    return new Promise((resolve) => {
      const entry = { id: null, resolve };
      autoWait = entry;
      entry.id = setTimer(() => { if (autoWait === entry) autoWait = null; resolve(true); }, ms);
    });
  }
  // Worth retrying on its own: the turn failed on something another attempt can get past
  // (upstream error, timeout, network, a tool call still missing after repair).
  function autoRetryable(result) {
    if (!live || autoUsed >= policy.attempts || lockStatus()) return false;
    const row = failingRow(result);
    if (!row || (barrier && row.channel === 'main') || LOCKS.has(row.error)) return false;
    const code = typeof row.error === 'string' ? row.error : undefined;
    if (code && (NO_AUTO_RETRY.has(code) || WAIT_CODES.has(code) || TOOL_CODES.has(code))) return false;
    return canRetryNow();
  }
  // An answer whose arrival is unknown (a timeout, a dropped reply, or a reply the platform kept
  // no record of): checking progress is the only safe next step, and it usually turns into a
  // plain retryable failure. A check sends nothing, so it does not use up an attempt.
  function autoCheckable(result) {
    if (!live || policy.attempts < 1 || lockStatus() || typeof game.turn.resume !== 'function') return false;
    const row = failingRow(result);
    if (!row || row.status !== 'unknown' || LOCKS.has(row.error)) return false;
    return ownsPending(pendingInfo());
  }
  // Retries the failed tail through game.turn.retry() (no repeat charge, no repeat apply)
  // until it succeeds, fails on something retrying cannot fix, or the attempts run out.
  // An unknown outcome is first checked with game.turn.resume(), at most once per send, so a
  // turn that ran out of attempts still ends on Retry rather than on "check progress".
  // `now` skips the check and the pause for the first attempt (the cooldown already waited).
  async function autoRetryTail(result, { now = false } = {}) {
    let first = now, checked = false;
    for (;;) {
      const mode = first
        ? (live && autoUsed < policy.attempts && canRetryNow() ? 'retry' : null)
        : (autoRetryable(result) ? 'retry' : !checked && autoCheckable(result) ? 'check' : null);
      if (!mode) break;
      if (mode === 'retry') autoUsed += 1;
      checked = mode === 'check';
      const attempt = autoUsed;
      const steps = mode === 'retry' ? retryStepsOf(retryableInfo()) : (lastSteps ?? []);
      running = { steps, index: 0, turn: turnNo, retryAttempt: attempt };
      set({ status: 'running', actorLabel: labelOf(steps, 0), ...(attempt ? { retryAttempt: attempt } : {}) });
      if (!first) {
        const delay = policy.delaysMs[Math.min(Math.max(attempt - 1, 0), policy.delaysMs.length - 1)];
        if (!(await pauseBeforeRetry(delay)) || !live) return { result, earlier: autoCharge, cancelled: true };
        if (mode === 'retry' ? !canRetryNow() : !ownsPending(pendingInfo())) return { result, earlier: autoCharge };
      }
      // A check reports on the same attempt, so its unknown outcome is not a charge of its own.
      if (result && mode === 'retry') autoCharge = heavierCharge(autoCharge, chargeOf(result));
      first = false;
      try {
        result = mode === 'retry' ? await game.turn.retry() : await game.turn.resume({ manual: true });
      } catch (error) {
        error.retrySteps = steps;
        throw error;
      }
      if (result === null) return { result, earlier: autoCharge };
      logRows(result, steps, turnNo);
    }
    return { result, earlier: autoCharge };
  }
  // resume() found nothing to report: still waiting on the platform, or a plain failure to show.
  function settleUnreported(earlier) {
    if (ownsPending(pendingInfo())) { set({ status: 'needs_reconcile', code: 'NETWORK' }); return; }
    set({ status: 'ready' });
    refresh();
    if (earlier !== 'none' && ['failed_uncharged', 'failed_charged'].includes(state.status)) {
      const charge = heavierCharge(state.charge ?? 'unknown', earlier);
      set({ ...state, status: charge === 'none' ? 'failed_uncharged' : 'failed_charged', charge });
    }
  }
  function retryAfterCooldown() {
    running = { steps: [], index: 0, turn: turnNo };
    autoRetryTail(null, { now: true }).then(({ result, earlier, cancelled }) => {
      running = null;
      if (cancelled) { set({ status: 'ready' }); return; }
      if (result === null) { settleUnreported(earlier); return; }
      settle(result, earlier);
    }, (error) => {
      running = null;
      settleThrown(error?.retrySteps ?? []);
    });
  }

  /** Runs the steps directly. Resolves to the TurnResult, or null when the player cannot act now. */
  async function execute(steps) {
    if (!live || running || !Array.isArray(steps) || !steps.length) return null;
    if (['needs_reconcile', 'locked'].includes(state.status) || (state.status === 'rate_limited' && timer !== null)) return null;
    stopTimer();
    turnNo += 1;
    autoUsed = 0;
    autoCharge = 'none';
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
      settleNotSent();
      throw error;
    }
    // Rows follow the steps in order (repairs reuse the same step), so the label comes from the same position.
    logRows(result, steps, turn);
    let tail;
    try {
      tail = await autoRetryTail(result);
    } catch (error) {
      running = null;
      settleThrown(error?.retrySteps ?? []);
      throw error;
    }
    running = null;
    // The route changed or the bar was closed while waiting to retry: the card starts again from ready.
    if (tail.cancelled) { lastSteps = null; set({ status: 'ready' }); return tail.result; }
    if (tail.result === null) { settleUnreported(tail.earlier); return null; }
    settle(tail.result, tail.earlier);
    return tail.result;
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
    // Nothing went out last time and the core kept no failed turn: send the same steps again.
    if (state.code === 'not_sent' && !canRetryNow() && lastSteps?.length) return execute(lastSteps);
    if (typeof game.turn.retry !== 'function' || !canRetryNow()) return null;
    stopTimer();
    const retrySteps = retryStepsOf(retryableInfo());
    running = { steps: retrySteps, index: 0, turn: turnNo };
    set({ status: 'running', actorLabel: labelOf(retrySteps, 0) });
    let result;
    try {
      result = await game.turn.retry();
    } catch (error) {
      running = null;
      settleThrown(retrySteps);
      throw error;
    }
    running = null;
    logRows(result, retrySteps, turnNo);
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
      set({ status: 'running', actorLabel: labelOf(running.steps, running.index),
        ...(running.retryAttempt ? { retryAttempt: running.retryAttempt } : {}) });
    }));
    offs.push(game.on('turn:needs-attention', (row) => {
      if (LOCKS.has(row?.error) && !barrier) set({ status: 'locked', code: row.error });
    }));
    offs.push(game.on('route:invalidate', () => {
      stopTimer();
      stopAutoWait();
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
    live = false; stopTimer(); stopAutoWait();
    for (const off of offs) { try { if (typeof off === 'function') off(); } catch { /* ignore */ } }
  }

  return freeze({ execute, retry, reconcile, switchModel, skip, refresh, setInvalid, clearInvalid, dismiss, getRunLog, getState, dispose });
}
