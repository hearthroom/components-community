// Headless core of official/game-turn-ux: one status for "can the player act now",
// driven by game-core's direct turn path. execute(steps) runs game.turn.run(steps)
// with no quote and no confirmation, then maps the result to one status. No DOM.
//
// Ten public statuses (components-spec §3.3). A failure whose charge cannot be known
// (charged null or not settled) is reported as 'failed_charged' with charge 'unknown':
// that status never claims an amount, only points at the host record, which is the
// honest thing to show when the outcome is unknown. state.charge tells the three apart:
// 'none' (settled, nothing charged), 'some' (charged > 0), 'unknown'.

import { TURN_ERRORS, errorCode, keyOfRow, keyOfThrown, clip } from './errors.mjs';

export const STATUSES = Object.freeze(['ready', 'invalid_input', 'running', 'insufficient', 'tool_unsupported',
  'rate_limited', 'needs_reconcile', 'locked', 'failed_uncharged', 'failed_charged']);

const SUCCESS = new Set(['applied', 'fallback']);
const LOCKS = new Set(['newer_progress', 'progress_unverified']);
const TOOL_CODES = new Set(['MODEL_UNSUPPORTED', 'tool_mode_unsupported']);
const WAIT_CODES = new Set(['RATE_LIMITED', 'PAUSED']);
// Failures that the same request will hit again: retrying them on its own only wastes the
// player's wait (credits, a model that cannot use tools, a refused or changed step). 'stopped' is
// a call stopped on purpose, mostly by the player in the AI call panel: only the player sends it again.
// 'discarded' ran and was dropped from the record: sending it again pays for it again.
const NO_AUTO_RETRY = new Set(['cancelled', 'stopped', 'discarded', 'INSUFFICIENT', 'CHARGE_LIMIT', 'LIMIT_REACHED', 'UNAUTHORIZED',
  'INVALID_ARGS', 'NOT_SUPPORTED', 'MODEL_UNSUPPORTED', 'tool_mode_unsupported', 'moderated',
  'step_version_changed', 'budget_exceeded', 'confirmation_unavailable',
  'confirmation_timeout', 'newer_progress', 'progress_unverified', 'progress_adopted', 'unsaved_progress']);
// The turn did not run because the game moved on to what the platform already settled: the
// card plans again from the new state.
const MOVED_ON = new Set(['cancelled', 'progress_adopted']);
export const AUTO_RETRY_DEFAULT = Object.freeze({ attempts: 2, toolAttempts: 0, delaysMs: Object.freeze([1000, 3000]) });
const AUTO_RETRY_MAX = 5;

/** { attempts, toolAttempts, delaysMs } from the card's autoRetry option: a count, an object, or 0 / false to turn it off.
 * attempts covers failures another try can get past on its own (upstream errors, timeouts, a
 * dropped connection). toolAttempts (option toolFailures, default 0) covers an AI that still did
 * not make a valid move after its repairs: every try is charged, so by default the bar stops and
 * asks; a card that runs without anyone watching can allow some. */
export function autoRetryPolicy(option) {
  if (option === undefined || option === null || option === true) return AUTO_RETRY_DEFAULT;
  if (option === false) return Object.freeze({ attempts: 0, toolAttempts: 0, delaysMs: AUTO_RETRY_DEFAULT.delaysMs });
  const raw = typeof option === 'number' ? { attempts: option } : (object(option) ? option : {});
  const count = (v, d) => { const n = Number(v ?? d); return Number.isFinite(n) ? Math.min(AUTO_RETRY_MAX, Math.max(0, Math.trunc(n))) : d; };
  const attempts = count(raw.attempts, AUTO_RETRY_DEFAULT.attempts);
  const toolAttempts = count(raw.toolFailures, 0);
  const delays = Array.isArray(raw.delaysMs) ? raw.delaysMs.map(Number).filter((ms) => Number.isFinite(ms) && ms >= 0) : [];
  return Object.freeze({ attempts, toolAttempts, delaysMs: Object.freeze(delays.length ? delays : [...AUTO_RETRY_DEFAULT.delaysMs]) });
}

// The AI answered but did not make a valid move after its repairs: no call, several calls or an
// undeclared name, the wrong tool, bad arguments, or a move the card refused. Only game-core
// 1.6.0 marks the row (toolError) after the repairs are spent; older rows cannot tell a tool
// failure from a later timeout, so they keep the automatic tries they always had.
export const TOOL_FAILURE_KEYS = new Set(['ai_no_action', 'ai_bad_action']);
export function isToolFailure(row) {
  return object(row) && row.status === 'failed' && typeof row.toolError === 'string';
}
const FAILED = new Set(['failed_uncharged', 'failed_charged']);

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

/** Whether a checked turn only waits to go on: every row after the last step that went through is
 * a step this page never sent (nothing charged, settled), and the game says so of the turn it keeps
 * (game-core 1.9.7: such a step is charged once, whichever page sends it). A step that may have been
 * sent has no settled charge, and a message to the main chat has no key: both wait for the player. */
function onlyUnsent(result, kept) {
  if (kept?.unsent !== true) return false;
  const rows = Array.isArray(result?.rows) ? result.rows.filter(object) : [];
  const left = rows.slice(rows.findLastIndex((r) => SUCCESS.has(r.status)) + 1);
  return left.length > 0 && left.every((r) => r.channel !== 'main' && r.status === 'stopped' && r.error === 'confirmation_required' && r.charged === 0 && r.settled === true);
}

/** The heavier of two charge words: 'some' over 'unknown' over 'none'. */
function heavierCharge(a, b) {
  if (a === 'some' || b === 'some') return 'some';
  if (a === 'unknown' || b === 'unknown') return 'unknown';
  return 'none';
}

/** 'none' | 'some' | 'unknown' for a whole turn result. */
// What the failed step itself was charged, over this result's rows and earlier attempts' rows.
// A turn may run several seats (a vote round): the seats before the failed one were applied
// and charged, and that is not a charge of the failed step.
export function stepChargeOf(rows, step) {
  const own = (Array.isArray(rows) ? rows : []).filter((r) => object(r) && r.step === step);
  if (own.some((r) => Number.isFinite(r.charged) && r.charged > 0)) return 'some';
  return own.every((r) => r.charged === 0 && r.settled === true) ? 'none' : 'unknown';
}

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
// Statuses that name a failure: they carry state.error ({ key, code, ... }) for the code line and the report.
// Between the tries of a check that got no answer: a minute in all, then it is the player's.
const CHECK_DELAYS_MS = [2000, 4000, 8000, 15_000, 30_000];
const OFFLINE_WAIT_MS = 60_000;
const ERROR_STATUSES = new Set(['insufficient', 'tool_unsupported', 'needs_reconcile', 'locked', 'failed_uncharged', 'failed_charged']);

export function createTurnUxCore({ game, sdk, onStatusChange, onSwitchModel, onSkip, barrier = false, autoRetry, autoCheck = true, page = globalThis.document, errorPrefix = 'HR', setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  if (!game || !game.turn || typeof game.turn.run !== 'function' || typeof game.turn.pending !== 'function') {
    throw new TypeError('game-turn-ux: game with turn.run and turn.pending is required');
  }
  let state = freeze({ status: 'ready' });
  let timer = null, live = true, turnNo = 0, running = null, lastSteps = null, skipping = false;
  const policy = autoRetryPolicy(autoRetry);
  // The other pages of this browser must not take the turn up while the bar is on it, the pauses
  // between two tries included.
  let leave = null;
  function busy(what) { running = what; leave ??= game.turn.playing?.() ?? null; }
  function idle() { running = null; leave?.(); leave = null; }
  // Automatic retries already spent on the current turn; a new turn or a success starts over.
  // autoCharge: the heaviest charge of this turn's earlier automatic attempts, kept across a
  // rate-limit cooldown so a free last attempt never hides a charged one.
  let autoUsed = 0, toolUsed = 0, autoCharge = 'none', autoWait = null, thrownChecked = false;
  // The player pressed the card's stop button: nothing is retried until they choose to.
  let halted = false;
  // Retry is between checking the earlier call and sending the step again.
  let continuing = false;
  // The bar is checking a step by itself, or waits to be let to.
  let byItself = false;
  // How many tries in a row of the same step (its place in this turn) ended on the bar as a tool
  // failure. Counted when a try's result is settled, never when a kept failure is shown again;
  // a success, another kind of failure, a model switch, Skip or a new turn starts over.
  let streak = { id: null, n: 0 };
  // The rows of this turn's earlier automatic attempts, for the failed step's own charge.
  let autoRows = [];
  const keepRows = (result) => { if (Array.isArray(result?.rows)) autoRows.push(...result.rows); };
  // A failure's charge words with this turn's earlier automatic attempts folded in: the step's
  // own attempts into charge, every attempt into turnCharge (set only when it says more).
  function withEarlier(own, step, turnOwn = own) {
    const charge = step === undefined ? heavierCharge(own, autoCharge) : heavierCharge(own, stepChargeOf(autoRows, step));
    const turnCharge = heavierCharge(heavierCharge(turnOwn, own), autoCharge);
    return { charge, ...(turnCharge !== charge ? { turnCharge } : {}) };
  }
  // A kept failure shown once the automatic attempts are over (a wait ended, a check found
  // nothing): game-core's charge words cover its last run only.
  function failedWithEarlier(next) {
    if (!['failed_uncharged', 'failed_charged'].includes(next.status)) return next;
    const { turnCharge: _t, ...rest } = next;
    const words = withEarlier(next.charge ?? 'unknown', failure?.step, next.turnCharge ?? next.charge ?? 'unknown');
    return { ...rest, ...words, status: words.charge === 'none' ? 'failed_uncharged' : 'failed_charged' };
  }
  // What the last failure was, for state.error: the failing row or the thrown error, and its steps.
  let failure = null;
  // A model that cannot do this step is refused again: Retry waits until the player has switched.
  let modelPicked = false;
  const log = [], offs = [];

  // The table key and report fields for a failure status. `errorKey` from the caller wins;
  // otherwise the code on the status decides, with the details of the last failure seen.
  function describe(next) {
    if (!ERROR_STATUSES.has(next.status)) return undefined;
    let key = next.errorKey;
    if (!key && next.code === 'not_sent') key = failure && TURN_ERRORS[failure.key]?.kind === 'before' ? failure.key : 'not_sent';
    if (!key && failure && next.status !== 'locked' && next.code === failure.raw) key = failure.key;
    if (!key) key = keyOfRow({ error: next.code, status: next.status === 'needs_reconcile' ? 'unknown' : undefined });
    const f = failure && failure.key === key ? failure : null;
    const raw = f?.raw ?? (typeof next.code === 'string' && !['not_sent', 'error'].includes(next.code) ? next.code : undefined);
    return freeze({
      key, code: errorCode(key, errorPrefix),
      ...(f?.step ? { step: f.step } : {}), ...(f?.actorLabel ? { actorLabel: f.actorLabel } : {}),
      ...(raw ? { raw } : {}),
      ...(f?.reason ? { reason: f.reason } : {}), ...(f?.rowStatus ? { rowStatus: f.rowStatus } : {}),
      ...(f?.sent === false ? { sent: false } : {}),
      ...(f?.name ? { name: f.name } : {}), ...(f?.message ? { message: f.message } : {}),
      ...(autoUsed > 0 ? { attempts: autoUsed } : {}),
    });
  }
  // The failed step's place in this turn: game-core's kept failure gives it (seats may share a
  // step name); otherwise the first step of that name.
  function placeOf(step, steps = lastSteps) {
    const info = retryableInfo();
    if (Number.isSafeInteger(info?.offset) && info.steps?.[0]?.step === step && (!steps || steps[info.offset]?.step === step)) return info.offset;
    return Array.isArray(steps) ? steps.findIndex((s) => s?.step === step) : -1;
  }
  function stopId(step) { return `${turnNo}:${placeOf(step)}:${step}`; }
  function rememberRow(row, steps) {
    if (!row) { failure = null; return; }
    const index = placeOf(row.step, steps);
    failure = { key: keyOfRow(row), step: typeof row.step === 'string' ? row.step : undefined,
      actorLabel: index >= 0 ? labelOf(steps, index) : undefined,
      raw: typeof row.error === 'string' ? row.error : undefined,
      reason: typeof row.reason === 'string' ? row.reason : undefined,
      rowStatus: typeof row.status === 'string' ? row.status : undefined };
  }
  function rememberThrown(error, steps) {
    // game-core 1.5.1 names the step a not-sent error stopped at; otherwise the first step run.
    const byIndex = Number.isSafeInteger(error?.stepIndex) && steps?.[error.stepIndex]?.step === error?.step ? error.stepIndex : -1;
    const at = byIndex >= 0 ? byIndex
      : typeof error?.step === 'string' ? Math.max(0, (steps ?? []).findIndex((s) => s?.step === error.step)) : 0;
    failure = { key: keyOfThrown(error), step: typeof error?.step === 'string' ? error.step : steps?.[0]?.step, actorLabel: labelOf(steps, at),
      raw: typeof error?.code === 'string' ? error.code : undefined,
      ...(error?.sent === false ? { sent: false } : {}), thrown: true,
      name: clip(error?.name || 'Error', 40), message: clip(error?.message ?? error) };
  }

  function set(next) {
    if (!live) return;
    const error = describe(next);
    const { errorKey: _key, ...rest } = next;
    // A failure that trying again cannot get past offers no Retry.
    if (error && TURN_ERRORS[error.key] && !TURN_ERRORS[error.key].retry) delete rest.canRetry;
    if (rest.status === 'tool_unsupported' && !modelPicked) delete rest.canRetry;
    const own = error && failure && failure.key === error.key ? failure : null;
    // The step itself may have gone through: its row is unknown, or the turn threw after a send
    // that may have happened with its charge unknown. A failure whose outcome is known keeps
    // Skip even when only its charge is unknown.
    const maybeSent = own && (own.rowStatus === 'unknown' || (own.thrown && own.sent !== false && rest.charge === 'unknown'));
    if (FAILED.has(rest.status) && maybeSent) {
      // Skipping would put the card's move over one the AI may have made. With nothing left to
      // confirm or retry, going on lets the next turn check the seats before it sends.
      delete rest.canSkip;
      if (!rest.canRetry && !lockStatus() && !ownsPending(pendingInfo())) rest.canRecheck = true;
    }
    if (FAILED.has(rest.status) && streak.n >= 2 && error && TOOL_FAILURE_KEYS.has(error.key) && streak.id === stopId(error.step)) {
      rest.failedStops = streak.n;
    }
    const same = rest.status === state.status && rest.actorLabel === state.actorLabel && rest.retryAfterSec === state.retryAfterSec &&
      rest.message === state.message && rest.charge === state.charge && rest.turnCharge === state.turnCharge && rest.code === state.code &&
      rest.canRetry === state.canRetry && rest.canSwitchModel === state.canSwitchModel && rest.canSkip === state.canSkip &&
      rest.canRecheck === state.canRecheck && rest.stopping === state.stopping && rest.rejoining === state.rejoining &&
      rest.retryAttempt === state.retryAttempt && rest.failedStops === state.failedStops && error?.key === state.error?.key && error?.step === state.error?.step;
    if (same) return;
    state = freeze({ ...rest, ...(error ? { error } : {}) });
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
      if (!halted && autoUsed - toolUsed < policy.attempts && !running && !skipping) { retryAfterCooldown(); return; }
      const info = retryableInfo();
      set(failedWithEarlier(statusForRetryable({ ...info, error: info?.error || code })));
      return;
    }
    set({ status: 'ready' });
  }

  // The platform gave no wait time: show rate_limited without a number and return to
  // ready (or retryable failure when a turn is waiting) after a fixed pause.
  const QUIET_WAIT_MS = 15000;
  function quietWait(code) {
    stopTimer();
    // The timer comes before the news of it: a stop pressed right then has it to clear.
    timer = setTimer(() => {
      timer = null;
      finishCooldown(code);
    }, QUIET_WAIT_MS);
    set({ status: 'rate_limited', code });
  }

  function countdown(seconds, code) {
    stopTimer();
    let left = seconds;
    const tick = () => {
      timer = null;
      if (!live || state.status !== 'rate_limited') return;
      left -= 1;
      if (left <= 0) { finishCooldown(code); return; }
      show();
    };
    const show = () => {
      timer = setTimer(tick, 1000);
      set({ status: 'rate_limited', retryAfterSec: left, code });
    };
    show();
  }

  function lockStatus() {
    const reason = game.locked;
    return LOCKS.has(reason) ? reason : null;
  }

  function statusForRetryable(info) {
    const code = typeof info?.error === 'string' ? info.error : undefined;
    const steps = retryStepsOf(info);
    // A kept failure names the refusal's reason as the run row did, so a reload shows the same error.
    const reason = typeof info?.reason === 'string' ? info.reason : undefined;
    const toolError = typeof info?.toolError === 'string' ? info.toolError : undefined;
    failure = { key: keyOfRow({ error: code, reason, ...(toolError ? { toolError } : {}) }), step: steps[0]?.step, actorLabel: steps[0]?.actorLabel, raw: code };
    if (code === 'INSUFFICIENT') return { status: 'insufficient', code, ...retryFlags() };
    if (TOOL_CODES.has(code)) { modelPicked = false; return { status: 'tool_unsupported', code, ...retryFlags() }; }
    // stepCharge (game-core 1.5.0) is the failed step's own charge; charge covers the whole turn.
    const own = ['none', 'some', 'unknown'].includes(info?.stepCharge) ? info.stepCharge : info?.charge;
    const turnCharge = info?.charge === 'some' || info?.charge === 'none' ? info.charge : 'unknown';
    const extra = (charge) => (info?.stepCharge !== undefined && turnCharge !== charge ? { turnCharge } : {});
    if (own === 'none' && code !== 'confirmation_required') {
      return { status: 'failed_uncharged', charge: 'none', ...extra('none'), code, ...retryFlags() };
    }
    const charge = own === 'some' ? 'some' : 'unknown';
    return { status: 'failed_charged', charge, ...extra(charge), code, ...retryFlags() };
  }

  // Maps a finished (or thrown) turn to the next status. `earlier` is the charge of
  // automatic attempts before this result, so a free last attempt never hides a charged one.
  function settle(result, earlier = autoCharge) {
    stopTimer();
    const lock = lockStatus();
    const row = failingRow(result);
    rememberRow(row, lastSteps);
    if (isToolFailure(row)) {
      const id = stopId(row.step);
      streak = streak.id === id ? { id, n: streak.n + 1 } : { id, n: 1 };
    } else if (!(row && (row.status === 'unknown' || WAIT_CODES.has(row.error) || row.error === 'INSUFFICIENT'))) {
      // A success or a stop of another kind ends the run; waiting or a check keeps it.
      streak = { id: null, n: 0 };
    }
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
    if (MOVED_ON.has(code)) { lastSteps = null; return set({ status: 'ready' }); }
    if (code === 'INSUFFICIENT') {
      const turnCharge = heavierCharge(chargeOf(result), earlier);
      const charge = row.step === undefined ? turnCharge : heavierCharge(stepChargeOf(result.rows, row.step), stepChargeOf(autoRows, row.step));
      // A refusal for credits is charged nothing itself: only earlier attempts can be.
      const own = charge === 'none' && !autoRows.length ? {} : { charge };
      return set({ status: 'insufficient', code, ...own, ...(turnCharge !== charge && turnCharge !== 'none' ? { turnCharge } : {}), ...retryFlags() });
    }
    if (TOOL_CODES.has(code)) { modelPicked = false; return set({ status: 'tool_unsupported', code, ...retryFlags() }); }
    if (WAIT_CODES.has(code)) {
      autoCharge = heavierCharge(autoCharge, chargeOf(result));
      keepRows(result);
      const s = Number(row.retryAfter);
      return Number.isSafeInteger(s) && s > 0 ? countdown(s, code) : quietWait(code);
    }
    // An unresolved step: the outcome must be checked before another turn can start.
    if (row.status === 'unknown' && ownsPending(pendingInfo())) return set({ status: 'needs_reconcile', code });
    const turnCharge = heavierCharge(chargeOf(result), earlier);
    const charge = row.step === undefined ? turnCharge
      : heavierCharge(stepChargeOf(result.rows, row.step), stepChargeOf(autoRows, row.step));
    return set({ status: charge === 'none' ? 'failed_uncharged' : 'failed_charged', charge,
      ...(turnCharge !== charge ? { turnCharge } : {}), code, ...retryFlags() });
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
    const rows = Array.isArray(result?.rows) ? result.rows : [];
    let at = 0;
    for (const [i, r] of rows.entries()) {
      log.push(freeze({ turn, step: String(r?.step ?? ''), actorLabel: labelOf(steps, at), status: String(r?.status ?? 'unknown') }));
      // A failed row followed by another attempt of the same step was repaired: same seat. A
      // stopped row of the same name is either that seat's repair stopped before sending (a
      // failed flush, quote or budget) or the next seat stopped with the turn (previous_step_stopped,
      // cancelled); a stopped turn ends with one row per step left, so the rows left tell which.
      const next = rows[i + 1];
      const sameName = r?.status === 'failed' && next?.step === r?.step;
      const repaired = sameName && (next?.status !== 'stopped' || rows.length - 1 - i === steps.length - at);
      if (!repaired) at += 1;
    }
  }
  // A thrown retry: the bar shows what can be known, the same way for the player's click and the automatic one.
  function settleThrown(steps, error) {
    log.push(freeze({ turn: turnNo, step: steps[0]?.step ?? '', actorLabel: labelOf(steps, 0), status: 'error' }));
    rememberThrown(error, steps);
    if (lockStatus()) { settle(null); return; }
    // A journal is left to check first; a step refused before sending keeps its own code.
    if (ownsPending(pendingInfo())) {
      set({ status: 'needs_reconcile', code: 'error', ...(error?.sent === false ? { errorKey: failure.key } : {}) });
      checkAfterThrow();
      return;
    }
    if (pendingInfo() && barrier) { set({ status: 'ready' }); return; }
    if (error?.sent === false) { settleNotSent(error); return; }
    // Thrown after the call may have gone out, with nothing left pending to check: the charge
    // is unknown, and Retry is offered only when game-core keeps the turn as retryable.
    set({ status: 'failed_charged', charge: 'unknown', code: failure.raw, errorKey: failure.key, ...retryFlags() });
  }
  // game-core marks an error it threw before the call reached the model (err.sent === false) with
  // what earlier steps of the turn were charged (err.charged). Earlier automatic attempts keep
  // their charge. Retry runs the same steps again; the barrier's own panel covers a capability that is gone.
  function settleNotSent(error) {
    // err.charged is what the turn was charged so far, this step's earlier attempts included.
    // game-core 1.5.1 also gives err.stepCharge, this step's own; without it the turn's is used.
    const turnOwn = error?.charged === 0 ? 'none' : Number.isFinite(error?.charged) && error.charged > 0 ? 'some' : 'unknown';
    const own = ['none', 'some', 'unknown'].includes(error?.stepCharge) ? error.stepCharge : turnOwn;
    const words = withEarlier(own, failure?.step, turnOwn);
    const canRetry = canRetryNow() || Boolean(lastSteps?.length);
    set({ status: words.charge === 'none' ? 'failed_uncharged' : 'failed_charged', ...words, code: 'not_sent', ...retryFlags(), ...(canRetry ? { canRetry: true } : {}) });
  }

  /** The card's own stop button. Stops the call on its way (it settles at what it used), a pause
   * before an automatic retry and a countdown alike; nothing is sent again until the player
   * chooses to, and the bar ends on what to do next. Returns false when there was nothing to stop. */
  function stop() {
    if (!live) return false;
    if (!running && continuing) { halted = true; return true; }
    if (!running) {
      if (timer === null || state.status !== 'rate_limited') return false;
      halted = true;
      stopTimer();
      // Nothing is on its way, but the browser must know that the turn is not to go on by itself.
      game.turn.stop?.();
      finishCooldown(state.code);
      return true;
    }
    if (!autoWait && typeof game.turn.stop !== 'function') return false; // game-core before 1.7.0
    if (!halted) {
      halted = true;
      // It has stopped once the platform has settled the call, not before.
      set({ ...state, stopping: true });
    }
    // Between two tries nothing is on its way, but the browser must know at once that the turn is not
    // to go on by itself: the page may close before the wait has ended.
    if (state.rejoining) game.turn.stop?.();
    if (autoWait) stopAutoWait('stop');
    else game.turn.stop();
    return true;
  }
  // Starts a turn, a retry or a check. A stop pressed as the bar changed, before the game had
  // begun, is passed on to it: what is not sent yet stays unsent.
  function begin(start) {
    const going = start();
    if (halted) game.turn.stop?.();
    return going;
  }

  function stopAutoWait(by = false) {
    if (!autoWait) return;
    const { id, resolve } = autoWait;
    autoWait = null;
    clearTimer(id);
    resolve(by);
  }
  // Resolves true after ms, 'stop' when the player stops, or false when the wait is cancelled
  // (dispose, route change).
  function pauseBeforeRetry(ms) {
    return new Promise((resolve) => {
      const entry = { id: null, resolve };
      autoWait = entry;
      entry.id = setTimer(() => { if (autoWait === entry) autoWait = null; resolve(true); }, ms);
    });
  }
  // Worth retrying on its own: the turn failed on something another attempt can get past
  // (upstream error, timeout, network). An AI still without a valid move after its repairs is
  // retried only as often as the card allows (toolFailures), since each try is charged.
  function autoRetryable(result) {
    if (!live || halted || lockStatus()) return false;
    const row = failingRow(result);
    if (isToolFailure(row)) return toolUsed < policy.toolAttempts && !(barrier && row.channel === 'main') && canRetryNow();
    if (autoUsed - toolUsed >= policy.attempts) return false;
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
        ? (live && autoUsed - toolUsed < policy.attempts && canRetryNow() ? 'retry' : null)
        : (autoRetryable(result) ? 'retry' : !checked && autoCheckable(result) ? 'check' : null);
      if (!mode) break;
      if (mode === 'retry') { autoUsed += 1; if (!first && isToolFailure(failingRow(result))) toolUsed += 1; }
      checked = mode === 'check';
      const attempt = autoUsed;
      const steps = mode === 'retry' ? retryStepsOf(retryableInfo()) : (lastSteps ?? []);
      busy({ steps, index: 0, turn: turnNo, retryAttempt: attempt });
      set({ status: 'running', actorLabel: labelOf(steps, 0), ...(attempt ? { retryAttempt: attempt } : {}), ...(halted ? { stopping: true } : {}) });
      if (!first) {
        const delay = policy.delaysMs[Math.min(Math.max(attempt - 1, 0), policy.delaysMs.length - 1)];
        const waited = halted ? 'stop' : await pauseBeforeRetry(delay);
        // Stopped before a retry: it is not sent. Before a check, the check goes on at once: the
        // call may still be running, and only taking it back can stop it.
        if (waited && halted && live && mode === 'retry') return { result, earlier: autoCharge };
        if (!waited || !live) return { result, earlier: autoCharge, cancelled: true };
        if (mode === 'retry' ? !canRetryNow() : !ownsPending(pendingInfo())) return { result, earlier: autoCharge };
      }
      // A check reports on the same attempt, so its unknown outcome is not a charge of its own.
      if (result && mode === 'retry') { autoCharge = heavierCharge(autoCharge, chargeOf(result)); keepRows(result); }
      first = false;
      try {
        result = await begin(() => (mode === 'retry' ? game.turn.retry() : game.turn.resume({ manual: true })));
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
    if (['failed_uncharged', 'failed_charged'].includes(state.status)) set(failedWithEarlier(state));
  }
  // A thrown turn that left a step to check: check it once on its own (and retry it when the
  // check finds it failed), the same way as an unknown outcome in a result.
  function checkAfterThrow() {
    if (!live || running || thrownChecked || policy.attempts < 1 || typeof game.turn.resume !== 'function') return;
    thrownChecked = true;
    const step = failure?.step;
    busy({ steps: [], index: 0, turn: turnNo });
    autoRetryTail({ rows: [{ status: 'unknown', error: failure?.raw ?? 'NETWORK', ...(step ? { step } : {}) }] }).then(({ result, earlier, cancelled }) => {
      idle();
      if (cancelled) { set({ status: 'ready' }); return; }
      if (result === null) { settleUnreported(earlier); return; }
      settle(result, earlier);
    }, (error) => {
      idle();
      settleThrown(error?.retrySteps ?? [], error);
    });
  }
  function retryAfterCooldown() {
    busy({ steps: [], index: 0, turn: turnNo });
    autoRetryTail(null, { now: true }).then(({ result, earlier, cancelled }) => {
      idle();
      if (cancelled) { set({ status: 'ready' }); return; }
      if (result === null) { settleUnreported(earlier); return; }
      settle(result, earlier);
    }, (error) => {
      idle();
      settleThrown(error?.retrySteps ?? [], error);
    });
  }

  /** Runs the steps directly. Resolves to the TurnResult, or null when the player cannot act now. */
  async function execute(steps) {
    if (!live || running || !Array.isArray(steps) || !steps.length) return null;
    if (['needs_reconcile', 'locked'].includes(state.status) || (state.status === 'rate_limited' && timer !== null)) return null;
    stopTimer();
    halted = false;
    turnNo += 1;
    autoUsed = 0;
    toolUsed = 0;
    streak = { id: null, n: 0 };
    autoCharge = 'none';
    autoRows = [];
    thrownChecked = false;
    const turn = turnNo;
    lastSteps = steps.map((s) => ({ ...s }));
    failure = null;
    busy({ steps, index: 0, turn });
    set({ status: 'running', actorLabel: labelOf(steps, 0) });
    const plain = steps.map(({ step, input, instance }) => ({ step, ...(input === undefined ? {} : { input }), ...(instance === undefined ? {} : { instance }) }));
    let result;
    try {
      result = await begin(() => game.turn.run(plain));
    } catch (error) {
      idle();
      settleThrown(steps, error);
      throw error;
    }
    // Rows follow the steps in order; a repaired step has a failed row, then its next attempt.
    logRows(result, steps, turn);
    let tail;
    try {
      tail = await autoRetryTail(result);
    } catch (error) {
      idle();
      settleThrown(error?.retrySteps ?? [], error);
      throw error;
    }
    idle();
    // The route changed or the bar was closed while waiting to retry: the card starts again from ready.
    if (tail.cancelled) { lastSteps = null; set({ status: 'ready' }); return tail.result; }
    if (tail.result === null) { settleUnreported(tail.earlier); return null; }
    settle(tail.result, tail.earlier);
    return tail.result;
  }

  /** Asks the platform how the unfinished turn ended. Sends nothing new. */
  async function check(options = {}) {
    if (!live || running || skipping || typeof game.turn.resume !== 'function') return null;
    halted = false;
    busy({ steps: [], index: 0, turn: turnNo });
    set({ status: 'running' });
    let result;
    try { result = await begin(() => game.turn.resume({ manual: true, ...options })); } catch (error) {
      idle();
      // Turned to another chat meanwhile: what waited there is not this chat's to check.
      set(ownsPending(pendingInfo()) || error?.code !== 'conversation_changed' ? { status: 'needs_reconcile', code: 'error' } : { status: 'ready' });
      throw error;
    } finally { idle(); }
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

  // check(), as the first half of a press that may go on: a stop pressed between the two holds.
  async function checkThenRetry(follows, options) {
    let checked;
    continuing = true;
    try { checked = await check(options); } finally { continuing = false; }
    return follows(checked) && mayFollow(checked) ? retryKept() : checked;
  }
  // Whether the rest may follow a check. Stopped meanwhile, here or in the platform's call list:
  // going on takes another press.
  function mayFollow(checked) {
    return Boolean(checked) && live && !halted && !checked.rows?.some((row) => row?.error === 'stopped') &&
      state.code !== 'discarded' && FAILED.has(state.status) && canRetryNow();
  }

  /** Only from the player's click: asks the platform how the unfinished turn ended. The steps of
   * the turn after it that were certainly never sent then follow; with any doubt the bar stops
   * and shows Retry. */
  async function reconcile() {
    if (!live || running || skipping) return null;
    return checkThenRetry((checked) => onlyUnsent(checked, retryableInfo()));
  }

  // A step was on its way when the page went or lost the line: opened again, shown again or back on
  // line, the bar does what a press on the check would, once each time. Only in the browser that sent
  // it, and while no page there has seen the turn end; not after a stop, not for a message to the main
  // chat, not on a page nobody sees, and not while another page of this browser plays the turn. With
  // no record of the call the turn stays as it is, for the player to decide.
  function mayCheckByItself() {
    if (!autoCheck || !live || running || skipping || halted || state.status !== 'needs_reconcile') return false;
    if (typeof game.turn.alone !== 'function' || page?.visibilityState === 'hidden' || lockStatus()) return false;
    const pending = pendingInfo();
    return Boolean(pending) && pending.channel !== 'main' && Boolean(pending.own);
  }
  const offLine = () => page?.defaultView?.navigator?.onLine === false;
  // The line gave no answer: nothing is known, so the same request goes out again after a while.
  // Anything the platform did say, a refusal or no record of the call, is for the player.
  async function askUntilAnswered(ask) {
    for (const ms of CHECK_DELAYS_MS) {
      await ask();
      if (state.code !== 'NETWORK' || !mayCheckByItself()) return;
      const before = state;
      busy({ steps: [], index: 0, turn: turnNo });
      set({ status: 'running', rejoining: true });
      // Known to be off line: no use asking before the line is back, which ends the wait too.
      let waited = true;
      for (let left = offLine() ? OFFLINE_WAIT_MS : ms; left > 0 && waited === true; left -= 1000) {
        waited = await pauseBeforeRetry(Math.min(left, 1000));
        // Given up, or played by another page meanwhile.
        if (!pendingInfo()?.own) waited = false;
      }
      idle();
      if (!live) return;
      if (lockStatus()) { refresh(); return; }
      set(ownsPending(pendingInfo()) ? before : { status: 'ready' });
      if (!waited || offLine() || !mayCheckByItself()) return;
    }
    if (mayCheckByItself()) await ask();
  }
  // The game says that it is back before it has found the step that was on its way: one whose save
  // had not arrived when the page went is known only once the restore has ended.
  function checkOnceRestored() {
    if (typeof game.turn.alone !== 'function') { checkByItself(); return; }
    void game.turn.alone(() => {}).catch(() => {}).then(() => {
      if (!live || running) return;
      if (['ready', 'needs_reconcile'].includes(state.status)) refresh();
      checkByItself();
    });
  }
  function checkByItself() {
    // Between two tries: the line is back, so the next one goes out now; out of sight, none does.
    if (byItself && state.rejoining && autoWait) {
      if (page?.visibilityState === 'hidden') stopAutoWait(); else if (!offLine()) stopAutoWait('now');
      return;
    }
    if (byItself || !mayCheckByItself()) return;
    byItself = true;
    void (async () => {
      try {
        await game.turn.alone(async () => {
          // Given up on another page while the answer was on its way: the rest is not sent. The game
          // lets go of the turn as it ends, so this is read as the answer comes in.
          let allowed = true;
          const off = game.on?.('turn:step', () => { if (pendingInfo() && !pendingInfo().own) allowed = false; });
          try {
            if (mayCheckByItself()) await askUntilAnswered(() => checkThenRetry((checked) => allowed && onlyUnsent(checked, retryableInfo()), { keep: true }));
          } finally { off?.(); }
        });
      } catch { /* the bar says what happened */ } finally { byItself = false; }
    })();
  }

  /** Only from the player's click: safely retries the unapplied failed tail on the same turn. */
  async function retry() {
    if (!live || running || skipping || lockStatus()) return null;
    if (state.status === 'rate_limited' && timer !== null) return null;
    if (ownsPending(pendingInfo())) {
      // Retry on a step still to confirm: confirm it first on the same request (charged once
      // at most), then send it again only if it did not go through. One that was charged and is
      // gone from the record shows its charge first: paying again takes another press.
      return checkThenRetry(() => true);
    }
    // Nothing went out last time and the core kept no failed turn: send the same steps again.
    if (state.code === 'not_sent' && !canRetryNow() && lastSteps?.length) return execute(lastSteps);
    return retryKept();
  }

  // Sends the failed tail the game keeps.
  async function retryKept() {
    if (typeof game.turn.retry !== 'function' || !canRetryNow()) return null;
    stopTimer();
    halted = false;
    const retrySteps = retryStepsOf(retryableInfo());
    busy({ steps: retrySteps, index: 0, turn: turnNo });
    set({ status: 'running', actorLabel: labelOf(retrySteps, 0) });
    let result;
    try {
      result = await begin(() => game.turn.retry());
    } catch (error) {
      idle();
      settleThrown(retrySteps, error);
      throw error;
    }
    idle();
    logRows(result, retrySteps, turnNo);
    settle(result);
    return result;
  }

  /** Only from the player's click, on a step whose result is unknown and that the game neither
   * holds to confirm nor keeps to retry: checks again what the game holds. A step to confirm is
   * confirmed, a kept failed turn shows its Retry; otherwise the step was not applied, and the
   * card plans its next turn from the game as it stands. */
  async function recheck() {
    if (!live || running || skipping || !state.canRecheck) return null;
    if (ownsPending(pendingInfo())) return reconcile();
    const info = retryableInfo();
    if (canRetryNow() && info) { set(statusForRetryable(info)); return null; }
    lastSteps = null;
    set({ status: 'ready' });
    refresh();
    return null;
  }

  /** Only from the player's click, after paid turns past the save could not be brought back:
   * the game goes on from the save and the stopped steps run again from there. */
  async function continueFromSave() {
    if (!live || running || skipping || state.error?.key !== 'unsaved_progress') return null;
    if (typeof game.save?.continueFromSave !== 'function' || !game.save.continueFromSave()) return null;
    // A turn the save kept as retryable goes on with its failed tail; otherwise the steps that
    // stopped run again; with neither (a reload), the card plans its next turn.
    if (canRetryNow()) return retry();
    if (lastSteps?.length) return execute(lastSteps);
    set({ status: 'ready' });
    return null;
  }

  /** Opens the card's model switcher or the platform model picker when available. */
  async function switchModel() {
    if (!live || running || skipping) return false;
    const before = state;
    if (typeof onSwitchModel === 'function') await onSwitchModel(state);
    else if (typeof sdk?.model?.openPicker === 'function') await sdk.model.openPicker();
    else return false;
    // Another model starts the count of failed tries over.
    streak = { id: null, n: 0 };
    if (live && state === before && FAILED.has(state.status) && state.failedStops) {
      const { failedStops: _n, error: _e, ...rest } = state;
      set(rest);
    }
    // The picker has closed: Retry now tries the step on what the player chose.
    if (live && state === before && state.status === 'tool_unsupported') {
      modelPicked = true;
      set({ status: 'tool_unsupported', code: state.code, ...retryFlags() });
    }
    return true;
  }

  /** Only from the player's click: delegates skipping a failed turn to the card's onSkip hook. */
  async function skip() {
    if (!live || running || skipping || lockStatus() || ownsPending(pendingInfo())) return false;
    if (!['failed_uncharged', 'failed_charged', 'insufficient', 'tool_unsupported'].includes(state.status)) return false;
    if (typeof onSkip !== 'function' || !state.canSkip) return false;
    skipping = true;
    const snapshot = state;
    try {
      const out = await onSkip(snapshot);
      if (out === false) return false;
      streak = { id: null, n: 0 };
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
    offs.push(game.on('turn:step', (row) => {
      if (!running || !running.steps.length) return;
      // A failed attempt of the step running now may be repaired (sent again): the bar stays on
      // that step until it is applied or the turn stops.
      const current = running.steps[running.index]?.step;
      if (!(row?.step === current && row?.status === 'failed')) running.index += 1;
      set({ status: 'running', actorLabel: labelOf(running.steps, running.index),
        ...(running.retryAttempt ? { retryAttempt: running.retryAttempt } : {}), ...(halted ? { stopping: true } : {}) });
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
      if (e?.reason === 'restore' && !running) { refresh(); checkOnceRestored(); }
    }));
  }
  for (const [target, type] of [[page, 'visibilitychange'], [page?.defaultView, 'online']]) {
    if (typeof target?.addEventListener !== 'function') continue;
    target.addEventListener(type, checkByItself);
    offs.push(() => target.removeEventListener(type, checkByItself));
  }

  refresh();
  checkByItself();

  function getRunLog() { return log.map((r) => ({ ...r })); }
  function getState() { return state; }
  function dispose() {
    live = false; stopTimer(); stopAutoWait();
    for (const off of offs) { try { if (typeof off === 'function') off(); } catch { /* ignore */ } }
  }

  return freeze({ execute, stop, retry, reconcile, recheck, continueFromSave, switchModel, skip, refresh, setInvalid, clearInvalid, dismiss, getRunLog, getState, dispose });
}
