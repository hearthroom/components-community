// Throttled, non-mutating live AI narrator built on official/game-core game.ai.narrate.

import {
  assertId,
  assertInt,
  cloneJson,
  fail,
  isPlainObject,
  sanitizeNarratorVars,
  sanitizePlainText,
} from './guard.mjs';

export const DEFAULT_NARRATOR_OPTIONS = Object.freeze({
  threshold: 60,
  cooldownMs: 12_000,
  cooldownTurns: 2,
  maxCallsPerMatch: 12,
  overlapPolicy: 'drop',
  enabled: true,
  maxLineChars: 360,
});

function safeSnapshot(game) {
  try {
    return cloneJson(game.state, 'state');
  } catch {
    return game.state;
  }
}

function isBusyError(err) {
  if (err && typeof err === 'object' && err.code === 'BUSY') return true;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /turn is already running|already running|BUSY/i.test(msg);
}

function isAbortOrSwitchError(err) {
  if (err && typeof err === 'object') {
    if (err.name === 'AbortError' || err.code === 'ABORTED') return true;
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /Conversation changed|Restore or start a new game first|Game disposed/i.test(msg);
}

function hasPendingTurn(game) {
  try {
    return Boolean(game.turn?.pending?.());
  } catch {
    return false;
  }
}

/**
 * Attaches a salience-filtered, triple-throttled AI narrator to an official/game-core instance.
 * - Routes all model calls through game.ai.narrate (no cardTool needed; supports lightweight models).
 * - Cancels ONLY its own narration AbortSignal (never calls game.turn.cancel).
 * - Invalidates queued bursts, turn:done timers, and pending abortPrevious waiters synchronously
 *   on route:invalidate / dispose / restore / save:missing so stale-match narration never fires.
 * - Never mutates game.state, never calls game.dispatch, and never touches ctx.rng.
 */
export function createAiNarrator(options) {
  if (!isPlainObject(options)) fail('createAiNarrator requires an options object');
  const { game } = options;
  if (!game || typeof game.on !== 'function' || typeof game.ai?.narrate !== 'function') {
    fail('game must be an official/game-core instance exposing on() and ai.narrate()');
  }
  const context = assertId(options.context, 'context');
  if (typeof options.project !== 'function') fail('project must be a whitelist projection function');
  if (typeof options.scoreEvent !== 'function') fail('scoreEvent must be a function');
  if (options.localFallback !== undefined && typeof options.localFallback !== 'function') {
    fail('localFallback must be a function when provided');
  }
  if (options.onLine !== undefined && typeof options.onLine !== 'function') {
    fail('onLine must be a function when provided');
  }
  if (options.now !== undefined && typeof options.now !== 'function') {
    fail('now must be a function when provided');
  }

  const threshold = options.threshold ?? DEFAULT_NARRATOR_OPTIONS.threshold;
  if (typeof threshold !== 'number' || !Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
    fail('threshold must be a finite number in [0, 100]');
  }
  const cooldownMs = assertInt(options.cooldownMs ?? DEFAULT_NARRATOR_OPTIONS.cooldownMs, 'cooldownMs', { min: 0, max: 3_600_000 });
  const cooldownTurns = assertInt(options.cooldownTurns ?? DEFAULT_NARRATOR_OPTIONS.cooldownTurns, 'cooldownTurns', { min: 0, max: 1000 });
  const maxCallsPerMatch = assertInt(options.maxCallsPerMatch ?? DEFAULT_NARRATOR_OPTIONS.maxCallsPerMatch, 'maxCallsPerMatch', { min: 0, max: 500 });
  const overlapPolicy = options.overlapPolicy ?? DEFAULT_NARRATOR_OPTIONS.overlapPolicy;
  if (overlapPolicy !== 'drop' && overlapPolicy !== 'abortPrevious') {
    fail('overlapPolicy must be "drop" or "abortPrevious"');
  }
  const maxLineChars = assertInt(options.maxLineChars ?? DEFAULT_NARRATOR_OPTIONS.maxLineChars, 'maxLineChars', { min: 20, max: 2000 });
  const now = options.now ?? (() => Date.now());

  let enabled = options.enabled ?? DEFAULT_NARRATOR_OPTIONS.enabled;
  if (typeof enabled !== 'boolean') fail('enabled must be a boolean');

  let destroyed = false;
  let generation = 0;
  let callsUsed = 0;
  let lastCallAt = null;
  let lastCallTurn = null;
  let lastCallCommandTick = null;
  let commandTicks = 0;
  let droppedCount = 0;
  let localFallbackCount = 0;
  let activeToken = 0;
  let latestRequestSeq = 0;
  let inFlight = null; // { token, controller, promise, aborted }
  let scheduledBurst = null;
  let deferredAfterTurn = null;
  let turnDoneTimer = null;

  function emitLine(line) {
    if (destroyed || !options.onLine) return;
    try {
      options.onLine(line);
    } catch {
      // Presentation callback errors never interrupt the narrator or game
    }
  }

  function tryLocalFallback(event, stateSnapshot, reason) {
    if (!options.localFallback) return null;
    try {
      const raw = options.localFallback(event, stateSnapshot, reason);
      if (typeof raw !== 'string') return null;
      const text = sanitizePlainText(raw, maxLineChars);
      if (!text) return null;
      localFallbackCount += 1;
      emitLine({
        text,
        streaming: false,
        source: 'local',
        reason,
        eventType: event?.type ?? null,
      });
      return text;
    } catch {
      return null;
    }
  }

  function clearQueued() {
    scheduledBurst = null;
    deferredAfterTurn = null;
    if (turnDoneTimer !== null) {
      clearTimeout(turnDoneTimer);
      turnDoneTimer = null;
    }
  }

  /** Synchronously invalidates queued bursts, timers, waiting abortPrevious calls, and in-flight streams. */
  function invalidatePending() {
    generation += 1;
    latestRequestSeq += 1;
    activeToken += 1;
    clearQueued();
    const current = inFlight;
    if (current) {
      current.aborted = true;
      try {
        current.controller.abort();
      } catch { /* ignore */ }
    }
  }

  function parkDeferredBurst(burst) {
    if (destroyed) return;
    if (!deferredAfterTurn || burst.score >= deferredAfterTurn.score) {
      deferredAfterTurn = burst;
    }
  }

  /**
   * Aborts ONLY this narrator's own in-flight AbortSignal.
   * Never calls game.turn.cancel(), so an active or newly started turn/ai.call is never affected.
   */
  async function abort() {
    activeToken += 1;
    clearQueued();
    const current = inFlight;
    if (!current) return;
    current.aborted = true;
    try {
      current.controller.abort();
    } catch { /* ignore */ }
    try {
      await current.promise;
    } catch { /* ignore */ }
  }

  async function runNarration({
    reason,
    events,
    primaryEvent,
    score,
    extraVars,
    bypassCooldown,
    bypassQuota,
    fromAutoBurst = false,
  }) {
    const myGen = generation;
    if (destroyed) {
      return { spoke: false, source: 'none', text: '', skippedReason: 'destroyed' };
    }

    const stateSnapshot = safeSnapshot(game);
    const safeEvent = primaryEvent ?? { type: reason };

    // Validate projection & extraVars up front so developer anti-theft errors always surface deterministically
    const projectedVars = sanitizeNarratorVars(options.project(stateSnapshot, events), 'project');
    const cleanExtra = sanitizeNarratorVars(extraVars, 'extraVars');

    if (!enabled) {
      const fallbackText = tryLocalFallback(safeEvent, stateSnapshot, reason);
      return fallbackText
        ? { spoke: true, source: 'local', text: fallbackText, skippedReason: 'disabled' }
        : { spoke: false, source: 'none', text: '', skippedReason: 'disabled' };
    }

    if (!bypassQuota && callsUsed >= maxCallsPerMatch) {
      droppedCount += 1;
      const fallbackText = tryLocalFallback(safeEvent, stateSnapshot, reason);
      return fallbackText
        ? { spoke: true, source: 'local', text: fallbackText, skippedReason: 'quota_exhausted' }
        : { spoke: false, source: 'none', text: '', skippedReason: 'quota_exhausted' };
    }

    const ts = now();
    const currentTurn = Number.isSafeInteger(game.turnNo) ? game.turnNo : 0;
    if (!bypassCooldown) {
      if (cooldownMs > 0 && lastCallAt !== null && (ts - lastCallAt) < cooldownMs) {
        droppedCount += 1;
        return { spoke: false, source: 'none', text: '', skippedReason: 'cooldown_ms' };
      }
      if (cooldownTurns > 0 && lastCallTurn !== null) {
        const turnAdvanced = currentTurn > 0 || lastCallTurn > 0;
        const delta = turnAdvanced
          ? (currentTurn - lastCallTurn)
          : (commandTicks - (lastCallCommandTick ?? 0));
        if (delta < cooldownTurns) {
          droppedCount += 1;
          return { spoke: false, source: 'none', text: '', skippedReason: 'cooldown_turns' };
        }
      }
    }

    if (game.capabilities && game.capabilities.contexts === false) {
      const fallbackText = tryLocalFallback(safeEvent, stateSnapshot, reason);
      return fallbackText
        ? { spoke: true, source: 'local', text: fallbackText, skippedReason: 'no_context_capability' }
        : { spoke: false, source: 'none', text: '', skippedReason: 'no_context_capability' };
    }

    if (hasPendingTurn(game)) {
      if (fromAutoBurst) {
        parkDeferredBurst({ reason, events, primaryEvent, score, gen: myGen });
        return { spoke: false, source: 'none', text: '', skippedReason: 'busy' };
      }
      const fallbackText = tryLocalFallback(safeEvent, stateSnapshot, reason);
      return fallbackText
        ? { spoke: true, source: 'local', text: fallbackText, skippedReason: 'busy' }
        : { spoke: false, source: 'none', text: '', skippedReason: 'busy' };
    }

    const reqSeq = ++latestRequestSeq;
    while (inFlight) {
      if (overlapPolicy === 'drop') {
        droppedCount += 1;
        return { spoke: false, source: 'none', text: '', skippedReason: 'overlap_dropped' };
      }
      await abort();
      if (destroyed || !enabled) {
        return { spoke: false, source: 'none', text: '', skippedReason: destroyed ? 'destroyed' : 'disabled' };
      }
      if (myGen !== generation) {
        return { spoke: false, source: 'none', text: '', skippedReason: 'aborted' };
      }
      if (reqSeq !== latestRequestSeq) {
        droppedCount += 1;
        return { spoke: false, source: 'none', text: '', skippedReason: 'overlap_dropped' };
      }
      if (!bypassQuota && callsUsed >= maxCallsPerMatch) {
        droppedCount += 1;
        const fallbackText = tryLocalFallback(safeEvent, stateSnapshot, reason);
        return fallbackText
          ? { spoke: true, source: 'local', text: fallbackText, skippedReason: 'quota_exhausted' }
          : { spoke: false, source: 'none', text: '', skippedReason: 'quota_exhausted' };
      }
      if (hasPendingTurn(game)) {
        if (fromAutoBurst) {
          parkDeferredBurst({ reason, events, primaryEvent, score, gen: myGen });
          return { spoke: false, source: 'none', text: '', skippedReason: 'busy' };
        }
        const fallbackText = tryLocalFallback(safeEvent, stateSnapshot, reason);
        return fallbackText
          ? { spoke: true, source: 'local', text: fallbackText, skippedReason: 'busy' }
          : { spoke: false, source: 'none', text: '', skippedReason: 'busy' };
      }
    }

    if (myGen !== generation || destroyed) {
      return { spoke: false, source: 'none', text: '', skippedReason: 'aborted' };
    }

    const payload = {
      ...projectedVars,
      ...cleanExtra,
      narratorEvent: {
        reason: sanitizePlainText(String(reason), 80) || 'event',
        type: primaryEvent?.type ? sanitizePlainText(String(primaryEvent.type), 80) : null,
        score: typeof score === 'number' && Number.isFinite(score) ? Math.round(score) : null,
      },
    };

    activeToken += 1;
    const token = activeToken;
    const controller = new AbortController();
    callsUsed += 1;
    const prevCallAt = lastCallAt;
    const prevCallTurn = lastCallTurn;
    const prevCallCommandTick = lastCallCommandTick;
    lastCallAt = ts;
    lastCallTurn = currentTurn;
    lastCallCommandTick = commandTicks;

    let lastStreamed = '';
    const entry = {
      token,
      controller,
      promise: null,
      aborted: false,
    };

    const runPromise = (async () => {
      try {
        const res = await game.ai.narrate(context, payload, {
          signal: controller.signal,
          onDelta(_delta, fullText) {
            if (destroyed || !enabled || myGen !== generation || token !== activeToken || controller.signal.aborted) return;
            const clean = sanitizePlainText(fullText, maxLineChars);
            if (!clean) return;
            lastStreamed = clean;
            emitLine({
              text: clean,
              streaming: true,
              source: 'ai',
              reason,
              eventType: primaryEvent?.type ?? null,
            });
          },
        });
        if (inFlight === entry) inFlight = null;

        if (destroyed || !enabled || myGen !== generation || token !== activeToken || controller.signal.aborted) {
          return { spoke: false, source: 'none', text: '', skippedReason: 'aborted' };
        }
        const finalText = sanitizePlainText(res?.text || lastStreamed, maxLineChars);
        if (finalText) {
          emitLine({
            text: finalText,
            streaming: false,
            source: 'ai',
            reason,
            eventType: primaryEvent?.type ?? null,
          });
          return { spoke: true, source: 'ai', text: finalText };
        }
        const fallbackText = tryLocalFallback(safeEvent, stateSnapshot, reason);
        return fallbackText
          ? { spoke: true, source: 'local', text: fallbackText }
          : { spoke: false, source: 'none', text: '' };
      } catch (err) {
        if (inFlight === entry) inFlight = null;

        if (isBusyError(err)) {
          // Call was refused before sending because a turn is running; refund quota & cooldown
          callsUsed = Math.max(0, callsUsed - 1);
          lastCallAt = prevCallAt;
          lastCallTurn = prevCallTurn;
          lastCallCommandTick = prevCallCommandTick;
          if (destroyed || !enabled || myGen !== generation || token !== activeToken || controller.signal.aborted || entry.aborted) {
            return { spoke: false, source: 'none', text: '', skippedReason: 'aborted' };
          }
          if (fromAutoBurst) {
            parkDeferredBurst({ reason, events, primaryEvent, score, gen: myGen });
            return { spoke: false, source: 'none', text: '', skippedReason: 'busy' };
          }
          const fallbackText = tryLocalFallback(safeEvent, stateSnapshot, reason);
          return fallbackText
            ? { spoke: true, source: 'local', text: fallbackText, skippedReason: 'busy' }
            : { spoke: false, source: 'none', text: '', skippedReason: 'busy' };
        }

        if (destroyed || !enabled || myGen !== generation || token !== activeToken || controller.signal.aborted || entry.aborted) {
          return { spoke: false, source: 'none', text: '', skippedReason: 'aborted' };
        }
        // Preempted by a player turn, superseded, disposed, or conversation switched: stay silent without fallback noise
        if (isAbortOrSwitchError(err)) {
          return { spoke: false, source: 'none', text: '', skippedReason: 'aborted' };
        }
        // Upstream refusal / network / insufficient credits: keep cooldown to prevent hammering, degrade gracefully
        const fallbackText = tryLocalFallback(safeEvent, stateSnapshot, reason);
        return fallbackText
          ? { spoke: true, source: 'local', text: fallbackText, skippedReason: 'error' }
          : { spoke: false, source: 'none', text: '', skippedReason: 'error' };
      }
    })();

    entry.promise = runPromise;
    inFlight = entry;
    return runPromise;
  }

  const unsubRouteInvalidate = game.on('route:invalidate', (ev) => {
    invalidatePending();
    if (ev?.reason === 'dispose') destroyed = true;
  });

  const unsubDispose = game.on('dispose', () => {
    invalidatePending();
    destroyed = true;
  });

  const unsubState = game.on('state:change', (change) => {
    if (destroyed) return;
    if (change?.reason === 'restore') {
      invalidatePending();
      return;
    }
    if (!change || change.reason !== 'command') return;
    commandTicks += 1;
    const events = Array.isArray(change.events) ? change.events : [];
    if (events.length === 0) return;

    const stateSnapshot = safeSnapshot(game);
    let bestEvent = null;
    let bestScore = -Infinity;
    for (const ev of events) {
      if (!ev || typeof ev.type !== 'string') continue;
      let s;
      try {
        s = options.scoreEvent(ev, stateSnapshot);
      } catch {
        continue;
      }
      if (typeof s === 'number' && Number.isFinite(s) && s > bestScore) {
        bestScore = s;
        bestEvent = ev;
      }
    }
    if (!bestEvent || bestScore < threshold) return;

    const burstGen = generation;
    const burst = {
      reason: bestEvent.type,
      events: cloneJson(events, 'events'),
      primaryEvent: cloneJson(bestEvent, 'event'),
      score: bestScore,
      gen: burstGen,
    };

    if (hasPendingTurn(game)) {
      parkDeferredBurst(burst);
      return;
    }

    if (!scheduledBurst || burst.score >= scheduledBurst.score) {
      const needMicrotask = scheduledBurst === null;
      scheduledBurst = burst;
      if (needMicrotask) {
        queueMicrotask(() => {
          const batch = scheduledBurst;
          scheduledBurst = null;
          if (!batch || destroyed || batch.gen !== generation) return;
          void runNarration({
            ...batch,
            extraVars: undefined,
            bypassCooldown: false,
            bypassQuota: false,
            fromAutoBurst: true,
          }).catch(() => { /* presentation-side errors never crash game loop */ });
        });
      }
    }
  });

  const unsubTurnDone = game.on('turn:done', () => {
    if (destroyed || !deferredAfterTurn) return;
    const deferGen = deferredAfterTurn.gen ?? generation;
    if (deferGen !== generation) {
      deferredAfterTurn = null;
      return;
    }
    if (turnDoneTimer !== null) clearTimeout(turnDoneTimer);
    turnDoneTimer = setTimeout(() => {
      turnDoneTimer = null;
      const batch = deferredAfterTurn;
      deferredAfterTurn = null;
      if (!batch || destroyed || (batch.gen ?? generation) !== generation) return;
      void runNarration({
        ...batch,
        extraVars: undefined,
        bypassCooldown: false,
        bypassQuota: false,
        fromAutoBurst: false,
      }).catch(() => { /* presentation-side errors never crash game loop */ });
    }, 0);
  });

  const unsubAttention = game.on('turn:needs-attention', () => {
    deferredAfterTurn = null;
  });

  return {
    async trigger(reason, extraVars, triggerOpts = {}) {
      if (typeof reason !== 'string' || !reason.trim()) {
        fail('trigger requires a non-empty reason string');
      }
      const bypassCooldown = triggerOpts?.bypassCooldown ?? true;
      const bypassQuota = triggerOpts?.bypassQuota ?? false;
      return runNarration({
        reason: reason.trim(),
        events: [{ type: reason.trim() }],
        primaryEvent: { type: reason.trim() },
        score: 100,
        extraVars,
        bypassCooldown,
        bypassQuota,
        fromAutoBurst: false,
      });
    },
    setEnabled(next) {
      if (typeof next !== 'boolean') fail('setEnabled requires a boolean');
      enabled = next;
      if (!enabled && inFlight) {
        void abort();
      }
    },
    get enabled() {
      return enabled;
    },
    resetMatchQuota() {
      callsUsed = 0;
      lastCallAt = null;
      lastCallTurn = null;
      lastCallCommandTick = null;
      droppedCount = 0;
      localFallbackCount = 0;
    },
    abort,
    getStats() {
      return {
        callsUsed,
        maxCallsPerMatch,
        remainingCalls: Math.max(0, maxCallsPerMatch - callsUsed),
        enabled,
        inFlight: inFlight !== null,
        lastCallAt,
        lastCallTurn,
        droppedCount,
        localFallbackCount,
      };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      invalidatePending();
      try { unsubRouteInvalidate?.(); } catch { /* ignore */ }
      try { unsubDispose?.(); } catch { /* ignore */ }
      try { unsubState?.(); } catch { /* ignore */ }
      try { unsubTurnDone?.(); } catch { /* ignore */ }
      try { unsubAttention?.(); } catch { /* ignore */ }
    },
  };
}

/**
 * Verifies a narrator configuration obeys pure-narrative, tool-free, throttled rules.
 */
export function assertNarratorConfigSafe(config) {
  if (!isPlainObject(config)) fail('config must be an object');
  assertId(config.context, 'context');
  if (config.tool !== undefined && config.tool !== null && config.tool !== '') {
    throw new Error('ai-narrator: pure narrative context must not bind a cardTool so lightweight models work');
  }
  if (config.maxCallsPerMatch !== undefined) {
    assertInt(config.maxCallsPerMatch, 'maxCallsPerMatch', { min: 1, max: 500 });
  }
  if (config.cooldownMs !== undefined) {
    assertInt(config.cooldownMs, 'cooldownMs', { min: 0, max: 3_600_000 });
  }
  return true;
}
