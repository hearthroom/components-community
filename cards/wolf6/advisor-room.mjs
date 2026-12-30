// Multiplayer advisor. Only the requesting player sees the answer.
//
// Zero-leak invariants:
// - Runs strictly on the asking player's own device using ONLY their `wolf.view()` + local marks.
// - NEVER calls `sdk.room.send`, `sdk.room.data.write`, `sdk.room.update`, or `wolf.touch()`.
// - Persists `pendingKey` strictly in local storage (e.g. `sessionStorage`) keyed by `roomCode`
//   so a page reload can recover an pending answer.
// - Disabled for eliminated players and spectators.
// - Automatically clears answer & pending key when the room/match changes or rolls back.

import { ADVISOR, advisorVars, isWolf } from './rules.mjs';
import { asRead } from './facts.mjs';
import { SLOW_S } from './waiting.mjs';

export const ADVISOR_TAG = Object.freeze({
  g: 'good',
  s: 'doubt',
  w: 'wolf',
  k: 'god',
});

const STORAGE_PREFIX = 'wolf6:advisor:';

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

function defaultStorage() {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null;
  } catch {
    return null;
  }
}

function mapErrorCode(errOrRes) {
  const raw = String(errOrRes?.code ?? errOrRes?.error ?? '').toUpperCase();
  const status = String(errOrRes?.data?.status ?? errOrRes?.status ?? '').toLowerCase();
  if (raw === 'INSUFFICIENT_CREDITS' || raw === 'PAYMENT_REQUIRED' || (raw === 'AI_UNAVAILABLE' && status === 'payer_short')) {
    return 'insufficient_credits';
  }
  if (raw === 'BUSY') return 'busy';
  if (raw === 'RATE_LIMITED') return 'rate_limited';
  if (raw === 'UNAUTHORIZED') return 'unauthorized';
  if (raw === 'NOT_SUPPORTED' || raw === 'NOT_ALLOWED' || raw === 'NOT_IN_ROOM' || raw === 'AI_UNAVAILABLE' || raw === 'CONTEXT_UNAVAILABLE' || raw === 'CARD_UNAVAILABLE' || raw === 'AI_OFF' || raw === 'ROOM_FUNDING_UNAVAILABLE' || raw === 'ROOM_FUNDING_UNSUPPORTED') {
    return 'unavailable';
  }
  if (raw === 'ABORTED' || errOrRes?.name === 'AbortError') return 'cancelled';
  return 'network';
}

function isNoChargeRefusal(mapped) {
  return mapped === 'insufficient_credits' || mapped === 'busy' || mapped === 'rate_limited' || mapped === 'unavailable' || mapped === 'unauthorized';
}

/**
 * Defense-in-depth sanitizer: strip every other seat's role, unauthorized channel, and AI
 * private thoughts/briefs from the view before building the advisor prompt variables.
 */
function sanitizeViewForAdvisor(v) {
  const me = v.viewer ?? null;
  const myRole = me ? (v.role ?? v.secret?.roles?.[me] ?? null) : null;
  const wolf = isWolf(myRole);
  const allowedChannels = new Set(['public', ...(me ? [`private:${me}`] : []), ...(wolf ? ['wolves'] : [])]);

  const roles = {};
  if (me && myRole) {
    roles[me] = myRole;
    if (wolf && v.secret?.roles) {
      for (const [id, r] of Object.entries(v.secret.roles)) {
        if (id !== me && isWolf(r)) roles[id] = r;
      }
    }
  }

  const checks = myRole === 'seer' && Array.isArray(v.secret?.checks)
    ? v.secret.checks.filter((c) => c && c.seer === me)
    : [];
  const potions = myRole === 'witch' && v.secret?.potions
    ? { ...v.secret.potions }
    : null;
  const lastGuard = myRole === 'guard' ? (v.secret?.lastGuard ?? null) : null;

  const seats = Array.isArray(v.table?.seats)
    ? v.table.seats.map((s) => ({
      ...s,
      channels: s.seatId === me
        ? (Array.isArray(s.channels) ? s.channels.filter((ch) => allowedChannels.has(ch)) : [...allowedChannels])
        : ['public'],
    }))
    : [];

  const events = Array.isArray(v.table?.events)
    ? v.table.events.filter((e) => e && allowedChannels.has(e.channel) && e.kind !== 'thought' && e.kind !== 'brief')
    : [];

  return {
    ...v,
    revealed: null,
    log: null,
    table: {
      ...v.table,
      seats,
      events,
    },
    secret: {
      roles,
      pending: [],
      picks: {},
      packRound: 0,
      kill: null,
      saved: false,
      poisoned: null,
      guarded: null,
      lastGuard,
      potions,
      checks,
      votes: {},
      runs: {},
      dawn: [],
      shot: null,
      log: [],
    },
  };
}

function normalizeTags(rawTags, seats) {
  if (!rawTags || typeof rawTags !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(rawTags)) {
    if (!v) continue;
    const tag = Object.hasOwn(ADVISOR_TAG, v) ? ADVISOR_TAG[v] : String(v);
    if (seats.includes(k)) {
      out[k] = tag;
    } else {
      const idx = Number(k);
      if (Number.isInteger(idx) && idx >= 1 && idx <= seats.length) {
        out[seats[idx - 1]] = tag;
      }
    }
  }
  return out;
}

function normalizeAnswer(args) {
  if (!args || typeof args !== 'object') return null;
  if (typeof args.read !== 'string' || typeof args.tip !== 'string' || !Array.isArray(args.suspects)) return null;
  return {
    read: args.read,
    tip: args.tip,
    suspects: args.suspects
      .filter((x) => x && typeof x.seat === 'string' && typeof x.why === 'string')
      .slice(0, 3)
      .map((x) => ({ seat: x.seat, why: x.why })),
  };
}

/**
 * Creates a strictly local Advisor controller for a multiplayer Wolf6 session.
 */
export function createWolfAdvisor(options = {}) {
  const {
    sdk = null,
    table,
    getView,
    getSeen = () => Infinity,
    getTags = () => ({}),
    getLang = () => 'zh-Hant',
    runPersonalAi = null,
    isAvailable = null,
    storage: customStorage = undefined,
    slowMs = SLOW_S * 1000,
    schedule = (fn, ms) => setTimeout(fn, ms),
    cancelSchedule = (h) => clearTimeout(h),
  } = options;

  if (!table || typeof table.attachTable !== 'function') {
    throw new TypeError('createWolfAdvisor requires { table } (multi-context-table module)');
  }
  if (typeof getView !== 'function') {
    throw new TypeError('createWolfAdvisor requires { getView }');
  }

  const store = customStorage === undefined ? defaultStorage() : customStorage;
  const listeners = new Set();

  let disposed = false;
  let roomCode = null;
  let runId = null;
  let lastEventCount = 0;
  let askSeq = 0;
  let pendingKey = null;
  let pendingFromStorage = false;
  let busy = false;
  let slow = false;
  let answer = null;
  let error = null;
  let activeCall = null;

  function currentSelf() {
    try {
      return sdk?.room?.info?.()?.self ?? '';
    } catch {
      return '';
    }
  }

  const storageKeyOf = (code) => {
    const self = currentSelf();
    return `${STORAGE_PREFIX}${code || 'local'}${self ? `:${self}` : ''}`;
  };

  function currentRoomCode() {
    try {
      return sdk?.room?.info?.()?.code ?? null;
    } catch {
      return null;
    }
  }

  function readPersisted(code) {
    if (!store) return null;
    try {
      const raw = store.getItem(storageKeyOf(code));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  function writePersisted(code) {
    if (!store) return;
    try {
      store.setItem(storageKeyOf(code), JSON.stringify({
        runId,
        askSeq,
        pendingKey,
        lastEventCount,
      }));
    } catch { /* ignore private-mode storage failures */ }
  }

  function clearPersisted(code) {
    if (!store) return;
    try {
      store.removeItem(storageKeyOf(code));
    } catch { /* ignore */ }
  }

  function checkAvailable() {
    if (typeof isAvailable === 'function') {
      try { return Boolean(isAvailable()); } catch { return false; }
    }
    if (typeof sdk?.capabilities === 'function' && typeof sdk?.room?.ai?.ask === 'function') {
      try {
        return sdk.capabilities()?.roomAsk === true;
      } catch {
        return false;
      }
    }
    return false;
  }

  function emit() {
    if (disposed || listeners.size === 0) return;
    const snap = view();
    for (const fn of [...listeners]) {
      try { fn(snap); } catch { /* listener errors never break controller */ }
    }
  }

  function abortActive(reason = 'reset', { sendAbort = true } = {}) {
    if (!activeCall) return;
    const call = activeCall;
    activeCall = null;
    if (call.slowTimer !== null) {
      try { cancelSchedule(call.slowTimer); } catch { /* ignore */ }
      call.slowTimer = null;
    }
    call.reason = reason;
    if (sendAbort) {
      try { call.controller.abort(reason); } catch { /* ignore */ }
    }
    busy = false;
    slow = false;
  }

  function resetLocal(code, nextRunId, eventCount) {
    abortActive('reset');
    roomCode = code;
    runId = nextRunId;
    lastEventCount = eventCount;
    askSeq = 0;
    pendingKey = null;
    pendingFromStorage = false;
    answer = null;
    error = null;
    if (nextRunId) writePersisted(code);
    else clearPersisted(code);
  }

  /** Synchronizes local advisor state with the latest `wolf.view()` (handles match change & rollback). */
  function sync() {
    if (disposed) return view();
    const v = getView();
    const code = currentRoomCode();
    const nextRunId = v?.table?.runId ?? null;
    const eventCount = Array.isArray(v?.table?.events) ? v.table.events.length : 0;

    if (!v || v.phase === 'lobby' || !nextRunId) {
      if (runId !== null || answer !== null || pendingKey !== null || error !== null || busy) {
        resetLocal(code, null, 0);
        emit();
      } else {
        roomCode = code;
      }
      return view();
    }

    // Room switch or new match deal: attempt to hydrate persisted pendingKey for this room+runId.
    if (code !== roomCode || nextRunId !== runId) {
      abortActive('reset');
      roomCode = code;
      runId = nextRunId;
      answer = null;
      error = null;
      const saved = readPersisted(code);
      if (saved && saved.runId === nextRunId && eventCount >= (Number(saved.lastEventCount) || 0)) {
        askSeq = Number.isSafeInteger(saved.askSeq) && saved.askSeq >= 0 ? saved.askSeq : 0;
        pendingKey = typeof saved.pendingKey === 'string' && saved.pendingKey ? saved.pendingKey : null;
        pendingFromStorage = Boolean(pendingKey);
        lastEventCount = eventCount;
        writePersisted(code);
      } else {
        askSeq = 0;
        pendingKey = null;
        pendingFromStorage = false;
        lastEventCount = eventCount;
        writePersisted(code);
      }
      emit();
      return view();
    }

    // Rollback / restore to an earlier point in the same run: wipe advisor history & pending key
    // so the advisor cannot remember events from after the restore point.
    if (eventCount < lastEventCount) {
      resetLocal(code, nextRunId, eventCount);
      emit();
      return view();
    }

    if (eventCount > lastEventCount) {
      lastEventCount = eventCount;
      writePersisted(code);
    }

    // Eliminated players cannot keep an in-flight advisor call running.
    if (v.viewer && Array.isArray(v.out) && v.out.includes(v.viewer) && busy) {
      abortActive('eliminated');
      pendingKey = null;
      writePersisted(code);
      emit();
    }
    return view();
  }

  function eligibleFor(v) {
    if (!v || v.phase === 'lobby' || v.phase === 'end') return false;
    if (!v.viewer || !Array.isArray(v.seats) || !v.seats.includes(v.viewer)) return false;
    // Matches single-player `app.mjs:792` (`view.advisorOn &&= !m.iAmOut`): disabled once eliminated.
    if (Array.isArray(v.out) && v.out.includes(v.viewer)) return false;
    return true;
  }

  function view() {
    const available = checkAvailable();
    const v = getView();
    const canAsk = available && !busy && eligibleFor(v);
    return {
      available,
      canAsk,
      busy,
      slow,
      pendingKey,
      needsRecovery: Boolean(pendingFromStorage && pendingKey),
      answer: answer ? clone(answer) : null,
      error,
    };
  }

  /**
   * Sends one personal AI advisor query directly from this player's device.
   * Must be called inside a user click gesture. Produces ZERO room messages or room data writes.
   */
  async function ask({ recoverPending = false } = {}) {
    if (disposed) return { ok: false, error: 'unavailable' };
    sync();
    if (!checkAvailable()) {
      error = 'unavailable';
      emit();
      return { ok: false, error: 'unavailable' };
    }
    const v = getView();
    if (!eligibleFor(v)) {
      return { ok: false, error: 'unavailable' };
    }
    if (busy) {
      return { ok: false, error: 'busy' };
    }
    if (recoverPending && !pendingKey) {
      return { ok: false, error: 'no_pending' };
    }

    const runner = runPersonalAi
      ?? (typeof sdk?.room?.ai?.ask === 'function' ? sdk.room.ai.ask.bind(sdk.room.ai) : null);
    if (!runner) {
      error = 'unavailable';
      emit();
      return { ok: false, error: 'unavailable' };
    }

    const seen = getSeen();
    const safeView = sanitizeViewForAdvisor(v);
    const scopedView = asRead(safeView, Number.isFinite(seen) ? seen : Infinity, { seat: v.viewer });
    const tags = normalizeTags(getTags(), v.seats);
    const language = getLang() || v.lang || 'zh-Hant';
    const vars = advisorVars(table, scopedView, { tags, language, seat: v.viewer });

    let stepKey = pendingKey;
    pendingFromStorage = false;
    if (!stepKey) {
      askSeq += 1;
      stepKey = `adv:${v.table.runId}:${v.viewer}:${v.day}:${v.phase}:${askSeq}`;
      pendingKey = stepKey;
      writePersisted(roomCode);
    }

    const controller = new AbortController();
    const call = { controller, stepKey, reason: null, slowTimer: null };
    activeCall = call;
    busy = true;
    slow = false;
    error = null;
    if (slowMs > 0) {
      call.slowTimer = schedule(() => {
        if (activeCall === call && !disposed) {
          slow = true;
          emit();
        }
      }, slowMs);
      call.slowTimer?.unref?.();
    }
    emit();

    try {
      const res = await runner(ADVISOR, clone(vars), {
        step: stepKey,
        tool: 'advise',
        instance: 'advisor',
        signal: controller.signal,
      });

      if (disposed || activeCall !== call) {
        return { ok: false, error: call.reason === 'cancel' ? 'cancelled' : 'reset' };
      }

      if (res && (res.status === 'admission_denied' || res.error || res.code)) {
        const mapped = mapErrorCode(res);
        console.warn('advisor ask refused', mapped, res?.code || res?.error || res?.status);
        if (recoverPending && mapped === 'unauthorized') {
          pendingKey = null;
          writePersisted(roomCode);
          error = null;
          return { ok: false, error: 'expired' };
        }
        if (isNoChargeRefusal(mapped)) {
          pendingKey = null;
          writePersisted(roomCode);
        }
        error = mapped === 'unauthorized' ? 'failed' : mapped;
        return { ok: false, error };
      }

      const parsed = res?.toolCall?.valid !== false ? normalizeAnswer(res?.toolCall?.args) : null;
      if (parsed) {
        pendingKey = null;
        writePersisted(roomCode);
        answer = parsed;
        error = null;
        return { ok: true, answer: clone(parsed), step: stepKey, stepKey, reused: Boolean(res?.reused) };
      }

      // Keep the step key for a resumable request. A fresh attempt gets a new key.
      if (res?.status === 'failed' && res?.needsRetry !== true) {
        error = 'failed';
        return { ok: false, error: 'failed', step: stepKey, stepKey };
      }
      pendingKey = null;
      writePersisted(roomCode);
      const mapped = res?.status === 'stopped' ? 'cancelled' : 'failed';
      error = mapped;
      return { ok: false, error: mapped, step: stepKey, stepKey };
    } catch (err) {
      if (disposed || activeCall !== call) {
        return { ok: false, error: call.reason === 'cancel' ? 'cancelled' : 'reset' };
      }
      const mapped = mapErrorCode(err);
      console.warn('advisor ask failed', mapped, err?.code || err?.name || '');
      if (recoverPending && mapped === 'unauthorized') {
        pendingKey = null;
        writePersisted(roomCode);
        error = null;
        return { ok: false, error: 'expired' };
      }
      if (isNoChargeRefusal(mapped) || mapped === 'cancelled') {
        pendingKey = null;
        writePersisted(roomCode);
      }
      error = mapped === 'unauthorized' ? 'failed' : mapped;
      return { ok: false, error };
    } finally {
      if (call.slowTimer !== null) {
        try { cancelSchedule(call.slowTimer); } catch { /* ignore */ }
        call.slowTimer = null;
      }
      if (activeCall === call) {
        activeCall = null;
        busy = false;
        slow = false;
        emit();
      }
    }
  }

  /** Attempts to retrieve an in-flight/cached personal advisor answer after reload without a click gesture. */
  function recover() {
    if (disposed) return Promise.resolve({ ok: false, error: 'unavailable' });
    sync();
    if (!pendingKey || busy) return Promise.resolve({ ok: false, error: 'no_pending' });
    return ask({ recoverPending: true });
  }

  function cancel() {
    if (!activeCall) {
      if (pendingKey !== null) {
        pendingKey = null;
        writePersisted(roomCode);
        emit();
      }
      return;
    }
    abortActive('cancel');
    pendingKey = null;
    error = 'cancelled';
    writePersisted(roomCode);
    emit();
  }

  function clear({ clearPending = false } = {}) {
    answer = null;
    error = null;
    if (clearPending && !activeCall && pendingKey !== null) {
      pendingKey = null;
      writePersisted(roomCode);
    }
    emit();
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') throw new TypeError('subscribe listener must be a function');
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }

  function destroy() {
    disposed = true;
    // Do NOT abort `controller.signal` on destroy/reload: aborting cancels the in-flight
    // `room.ai.ask` call that the reloaded page recovers via `recover()`.
    abortActive('destroy', { sendAbort: false });
    listeners.clear();
  }

  // Hydrate initial state from local storage if already in a match.
  sync();

  return {
    view,
    sync,
    ask,
    recover,
    cancel,
    clear,
    subscribe,
    destroy,
  };
}
