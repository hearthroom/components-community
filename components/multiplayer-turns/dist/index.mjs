/**
 * Headless multiplayer turn-taking, simultaneous selection, authoritative countdown,
 * timeout fallback, lead-failover continuation, and per-member offline recap logic
 * built strictly on public `sdk.room`.
 *
 * Known platform boundary: the current room lead executes authoritative state
 * transitions on their device and therefore receives lead-only keys
 * (`<prefix>.lead`). `snapshot()` always returns the player-safe view (even on
 * the lead's device when `hideOffline` or `secretPicks` is enabled); authoritative
 * game logic should read `leadState()` when `sdk.room.lead.get().self` is true.
 */

export const DEFAULT_KEY_PREFIX = 'turns';

const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,32}$/;
const MAX_RECAP_DEFAULT = 50;

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function assertPrefix(prefix) {
  if (typeof prefix !== 'string' || !KEY_RE.test(prefix)) {
    throw new TypeError(`Invalid keyPrefix "${prefix}": must match ${KEY_RE}`);
  }
  return prefix;
}

function normalizeActors(rawActors) {
  if (!Array.isArray(rawActors) || rawActors.length === 0) {
    throw new TypeError('actors must be a non-empty array');
  }
  const seen = new Set();
  return rawActors.map((item) => {
    const obj = typeof item === 'string' ? { id: item, memberId: item } : item;
    if (!obj || typeof obj.id !== 'string' || !obj.id || seen.has(obj.id)) {
      throw new TypeError(`Invalid or duplicate actor id: ${String(obj?.id)}`);
    }
    seen.add(obj.id);
    const memberId = typeof obj.memberId === 'string' && obj.memberId ? obj.memberId : null;
    const humanMemberId = typeof obj.humanMemberId === 'string' && obj.humanMemberId
      ? obj.humanMemberId
      : memberId;
    const control = obj.control ?? (memberId ? 'human' : (humanMemberId ? 'ai-takeover' : 'ai-seat'));
    return {
      id: obj.id,
      memberId,
      humanMemberId: humanMemberId ?? null,
      control,
    };
  });
}

function isBenignLeadError(err) {
  const code = err?.code;
  return code === 'NOT_ALLOWED' || code === 'OUTDATED' || code === 'NETWORK' || code === 'ROOM_UNAVAILABLE' || code === 'NOT_IN_ROOM';
}

function projectPublic(state) {
  const hide = Boolean(state.hideOffline);
  const step = state.step;
  const pubStep = !step ? null : {
    stepId: step.stepId,
    round: step.round,
    mode: step.mode,
    status: step.status,
    actorIds: step.actors.map((a) => a.id),
    activeIndex: step.mode === 'sequential' ? step.activeIndex : null,
    activeActorId: step.mode === 'sequential' ? (step.actors[step.activeIndex]?.id ?? null) : null,
    startedAt: step.startedAt,
    deadlineAt: step.deadlineAt,
    durationMs: step.durationMs,
    secretPicks: Boolean(step.secretPicks),
    hideOffline: hide,
    meta: step.meta ?? null,
    // Under hideOffline, never expose submitted/missing arrays in public state.
    submitted: hide || step.hideSubmitted ? null : Object.keys(step.picks),
    missing: hide || step.hideSubmitted ? null : step.actors.map((a) => a.id).filter((id) => !(id in step.picks)),
    // When !secretPicks && !hideOffline, live picks are visible as they arrive.
    picks: (!step.secretPicks && !hide) ? clone(step.picks) : null,
  };

  const res = state.lastResolution;
  const pubRes = !res ? null : {
    stepId: res.stepId,
    round: res.round,
    mode: res.mode,
    meta: res.meta ?? null,
    picks: res.publishPicks === false ? null : clone(res.picks),
    // Never leak timedOut or sources when hideOffline is enabled!
    timedOut: hide || res.hideOffline ? null : [...res.timedOut],
    sources: hide || res.hideOffline ? null : clone(res.sources),
  };

  const idle = state.idle ?? { status: 'active', reason: null, promptDeadlineAt: null, pausedAt: null };
  return {
    v: 1,
    nextStepId: state.nextStepId,
    round: state.round,
    hideOffline: hide,
    step: pubStep,
    lastResolution: pubRes,
    // Public idle-pause state NEVER reveals who is offline, who is AI-taken-over, or who clicked resume.
    idle: {
      status: idle.status,
      reason: idle.reason ?? null,
      promptDeadlineAt: idle.promptDeadlineAt ?? null,
      pausedAt: idle.pausedAt ?? null,
    },
  };
}

export function createRoomTurns(options = {}) {
  const {
    sdk,
    keyPrefix = DEFAULT_KEY_PREFIX,
    hiddenInfo = false,
    hideOffline: explicitHideOffline,
    secretPicks: defaultSecretPicks = false,
    hideSubmitted: explicitHideSubmitted,
    publishPicks: defaultPublishPicks = true,
    defaultAction = () => null,
    maxRecap = MAX_RECAP_DEFAULT,
    idleRoundsBeforePause = 1,
    idlePromptMs = 15_000,
    onStepComplete = null,
    onIdleChange = null,
    now: nowFn,
    schedule = (fn, ms) => setTimeout(fn, ms),
    cancelSchedule = (h) => clearTimeout(h),
  } = options;

  if (!sdk || !sdk.room || typeof sdk.on !== 'function') {
    throw new TypeError('createRoomTurns requires { sdk: { room, on } }');
  }
  if (
    idleRoundsBeforePause !== null &&
    (!Number.isSafeInteger(idleRoundsBeforePause) || idleRoundsBeforePause < 0)
  ) {
    throw new TypeError('idleRoundsBeforePause must be null, 0, or a positive integer');
  }
  if (!Number.isFinite(idlePromptMs) || idlePromptMs < 0) {
    throw new TypeError('idlePromptMs must be a non-negative finite number');
  }
  const idleRoundsLimit = idleRoundsBeforePause === null ? 0 : idleRoundsBeforePause;
  const idlePromptDurationMs = Math.round(idlePromptMs);

  const prefix = assertPrefix(keyPrefix);
  const { room } = sdk;
  const leadKey = `${prefix}.lead`;
  const publicKey = `${prefix}.public`;
  const selfKeyOf = (memberId) => `${prefix}.self.${memberId}`;
  const recapKeyOf = (memberId) => `${prefix}.recap.${memberId}`;
  const getNow = () => (typeof nowFn === 'function' ? nowFn() : typeof room.now === 'function' ? room.now() : Date.now());

  const defaultHideOffline = () => {
    if (typeof explicitHideOffline === 'boolean') return explicitHideOffline;
    if (hiddenInfo === true || defaultSecretPicks === true) return true;
    return room.info()?.presence === 'lead';
  };

  let disposed = false;
  let ended = false;
  let running = false;
  let again = false;
  let retryTimer = null;
  let consecutivePumpFailures = 0;
  let pendingCallbacks = [];
  let timerHandle = null;
  let timerTarget = null;
  let lastNotifiedStepId = 0;
  let lastNotifiedIdleKey = null;
  const listeners = new Set();

  function clearRetryTimer() {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function schedulePumpRetry(minDelayMs = 0) {
    if (disposed || ended || retryTimer !== null) return;
    const backoff = consecutivePumpFailures > 0
      ? Math.min(2000, 80 * (2 ** Math.min(5, consecutivePumpFailures - 1)))
      : 0;
    const delay = Math.max(minDelayMs, backoff);
    if (delay <= 0) {
      queueMicrotask(() => {
        if (!disposed && !ended) void pump();
      });
      return;
    }
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (!disposed && !ended) void pump();
    }, delay);
    retryTimer?.unref?.();
  }

  function makePausedError() {
    const e = new Error('ROOM_PAUSED');
    e.code = 'ROOM_PAUSED';
    return e;
  }

  function ensureIdleState(state) {
    if (!state.idle || typeof state.idle !== 'object') {
      state.idle = {
        status: 'active',
        reason: null,
        consecutiveIdleRounds: 0,
        promptDeadlineAt: null,
        pausedAt: null,
        pausedRemainingMs: null,
      };
    }
    if (!state.roundActivity || typeof state.roundActivity !== 'object') {
      state.roundActivity = {
        round: state.step?.round ?? null,
        hadHuman: false,
        stepsCompleted: 0,
        evaluated: false,
      };
    }
    return state.idle;
  }

  function safeRoomInfo() {
    try { return room.info(); } catch { return null; }
  }

  function safeRoomLead() {
    try { return room.lead.get(); } catch { return { id: null, term: 0, self: false }; }
  }

  function safeDataGet(key) {
    try { return room.data.get(key); } catch { return undefined; }
  }

  function safeDataVersion(key) {
    try { return room.data.version(key); } catch { return null; }
  }

  function clearTimer() {
    if (timerHandle !== null) {
      try { cancelSchedule(timerHandle); } catch { /* ignore */ }
      timerHandle = null;
      timerTarget = null;
    }
  }

  function armTimer(state) {
    if (disposed || !safeRoomLead().self || !state) {
      clearTimer();
      return;
    }
    const idle = ensureIdleState(state);
    const stepDeadline = (state.step && state.step.status === 'open' && idle.status !== 'paused' && state.step.deadlineAt !== null)
      ? state.step.deadlineAt
      : null;
    const promptDeadline = (idle.status === 'prompting' && idle.promptDeadlineAt !== null)
      ? idle.promptDeadlineAt
      : null;

    let nextAt = null;
    let kind = null;
    if (stepDeadline !== null && (promptDeadline === null || stepDeadline <= promptDeadline)) {
      nextAt = stepDeadline;
      kind = `step:${state.step.stepId}:${state.step.activeIndex ?? 'sim'}:${stepDeadline}`;
    } else if (promptDeadline !== null) {
      nextAt = promptDeadline;
      kind = `idle:${promptDeadline}`;
    }
    if (nextAt === null) {
      clearTimer();
      return;
    }
    if (timerTarget === kind && timerHandle !== null) return;
    clearTimer();
    const delay = Math.max(0, nextAt - getNow());
    timerTarget = kind;
    timerHandle = schedule(() => {
      timerHandle = null;
      timerTarget = null;
      if (!disposed) void pump();
    }, delay);
    timerHandle?.unref?.();
  }

  function emitChange() {
    if (disposed || listeners.size === 0) return;
    const snap = snapshot();
    for (const fn of [...listeners]) {
      try { fn(snap); } catch { /* listener errors do not break state sync */ }
    }
  }

  function buildInitialState() {
    return {
      v: 1,
      nextStepId: 1,
      round: 0,
      hideOffline: defaultHideOffline(),
      doneSeq: 0,
      step: null,
      lastResolution: null,
      recentSteps: [],
      selfStatus: {},
      recaps: {},
      idle: {
        status: 'active',
        reason: null,
        consecutiveIdleRounds: 0,
        promptDeadlineAt: null,
        pausedAt: null,
        pausedRemainingMs: null,
      },
      roundActivity: {
        round: null,
        hadHuman: false,
        stepsCompleted: 0,
        evaluated: false,
      },
    };
  }

  function recordHumanActivity(state) {
    const idle = ensureIdleState(state);
    state.roundActivity.hadHuman = true;
    idle.consecutiveIdleRounds = 0;
    if (idle.status === 'prompting') {
      idle.status = 'active';
      idle.reason = null;
      idle.promptDeadlineAt = null;
      idle.pausedAt = null;
      idle.pausedRemainingMs = null;
    }
  }

  function evaluateRoundIdle(state, now) {
    const idle = ensureIdleState(state);
    if (state.roundActivity.evaluated || state.roundActivity.stepsCompleted === 0) return false;
    state.roundActivity.evaluated = true;
    if (state.roundActivity.hadHuman) {
      idle.consecutiveIdleRounds = 0;
      return false;
    }
    idle.consecutiveIdleRounds += 1;
    if (idleRoundsLimit > 0 && idle.consecutiveIdleRounds >= idleRoundsLimit && idle.status === 'active') {
      if (idlePromptDurationMs > 0) {
        idle.status = 'prompting';
        idle.reason = 'no_human_action';
        idle.promptDeadlineAt = now + idlePromptDurationMs;
        idle.pausedAt = null;
      } else {
        idle.status = 'paused';
        idle.reason = 'no_human_action';
        idle.promptDeadlineAt = null;
        idle.pausedAt = now;
      }
      return true;
    }
    return false;
  }

  function applyIdlePromptTimeoutIfDue(state, now) {
    const idle = ensureIdleState(state);
    if (idle.status !== 'prompting' || idle.promptDeadlineAt === null) return false;
    if (now < idle.promptDeadlineAt) return false;
    idle.status = 'paused';
    idle.pausedAt = now;
    idle.promptDeadlineAt = null;
    if (state.step && state.step.status === 'open' && state.step.deadlineAt !== null) {
      idle.pausedRemainingMs = Math.max(0, state.step.deadlineAt - now);
      state.step.deadlineAt = null;
    }
    return true;
  }

  function applyResume(state, now) {
    const idle = ensureIdleState(state);
    if (idle.status === 'active') return false;
    const savedRemaining = idle.pausedRemainingMs;
    idle.status = 'active';
    idle.reason = null;
    idle.consecutiveIdleRounds = 0;
    idle.promptDeadlineAt = null;
    idle.pausedAt = null;
    idle.pausedRemainingMs = null;
    if (state.step && state.step.status === 'open' && savedRemaining !== null) {
      state.step.deadlineAt = now + savedRemaining;
    }
    return true;
  }

  function recordRecap(state, actor, step, action, source, extra = null) {
    if (source !== 'ai-takeover' && source !== 'timeout') return;
    const targetMemberId = actor.humanMemberId ?? actor.memberId;
    if (!targetMemberId) return;
    const list = Array.isArray(state.recaps[targetMemberId]) ? state.recaps[targetMemberId] : [];
    const existing = list.find((e) => e.stepId === step.stepId && e.actorId === actor.id);
    if (existing) {
      if (extra) Object.assign(existing, extra);
      state.recaps[targetMemberId] = list;
      return;
    }
    list.push({
      stepId: step.stepId,
      round: step.round,
      mode: step.mode,
      actorId: actor.id,
      action: clone(action),
      source,
      reason: source === 'timeout' ? 'timeout' : 'ai-takeover',
      lateSubmit: false,
      meta: step.meta ?? null,
      ...(extra ?? {}),
    });
    if (list.length > maxRecap) list.splice(0, list.length - maxRecap);
    state.recaps[targetMemberId] = list;
  }

  function recordLateSubmission(state, msg, d) {
    const targetStepId = typeof d.stepId === 'number' ? d.stepId : state.step?.stepId;
    if (!targetStepId || !msg.from) return false;

    // 1. Check current step (already resolved, or sequential actor already timed out / taken over)
    const cur = state.step;
    if (cur && cur.stepId === targetStepId) {
      const actor = (typeof d.actorId === 'string' && d.actorId
        ? cur.actors.find((a) => a.id === d.actorId && (a.memberId === msg.from || a.humanMemberId === msg.from))
        : cur.actors.find((a) => a.memberId === msg.from || a.humanMemberId === msg.from)) ?? null;
      if (!actor) return false;
      const src = cur.sources[actor.id];
      if (src !== 'timeout' && src !== 'ai-takeover') return false;
      recordRecap(state, actor, cur, cur.picks[actor.id], src, {
        reason: 'missed-deadline',
        lateSubmit: true,
        attemptedAction: clone(d.action),
      });
      return true;
    }

    // 2. Check recentSteps ring buffer for earlier closed steps (supports multi-step lag after disconnect)
    const recent = Array.isArray(state.recentSteps) ? state.recentSteps.find((s) => s.stepId === targetStepId) : null;
    if (recent) {
      const actor = (typeof d.actorId === 'string' && d.actorId
        ? recent.actors.find((a) => a.id === d.actorId && a.humanMemberId === msg.from)
        : recent.actors.find((a) => a.humanMemberId === msg.from)) ?? null;
      if (!actor) return false;
      if (actor.source !== 'timeout' && actor.source !== 'ai-takeover') return false;
      recordRecap(state, { id: actor.id, memberId: msg.from, humanMemberId: msg.from }, recent, actor.pick, actor.source, {
        reason: 'missed-deadline',
        lateSubmit: true,
        attemptedAction: clone(d.action),
      });
      return true;
    }
    return false;
  }

  function finalizeStep(state, now = getNow()) {
    const step = state.step;
    step.status = 'resolved';
    const timedOut = Object.entries(step.sources)
      .filter(([, src]) => src === 'timeout')
      .map(([actorId]) => actorId);
    state.lastResolution = {
      stepId: step.stepId,
      round: step.round,
      mode: step.mode,
      meta: step.meta ?? null,
      publishPicks: step.publishPicks,
      hideOffline: Boolean(step.hideOffline),
      picks: clone(step.picks),
      sources: clone(step.sources),
      timedOut,
    };
    const recent = Array.isArray(state.recentSteps) ? state.recentSteps : [];
    recent.push({
      stepId: step.stepId,
      round: step.round,
      mode: step.mode,
      meta: step.meta ?? null,
      actors: step.actors.map((a) => ({
        id: a.id,
        humanMemberId: a.humanMemberId ?? a.memberId ?? null,
        source: step.sources[a.id] ?? null,
        pick: clone(step.picks[a.id]),
      })),
    });
    if (recent.length > 20) recent.splice(0, recent.length - 20);
    state.recentSteps = recent;

    ensureIdleState(state);
    if (state.roundActivity.round !== step.round) {
      state.roundActivity = { round: step.round, hadHuman: false, stepsCompleted: 0, evaluated: false };
    }
    state.roundActivity.stepsCompleted += 1;
    if (Object.values(step.sources).includes('human')) {
      recordHumanActivity(state);
    }
    if (step.autoEndRound) {
      evaluateRoundIdle(state, now);
    }
  }

  function applyPick(state, actor, action, source, now) {
    const step = state.step;
    if (!step || step.status !== 'open') return false;
    if (actor.id in step.picks) return false;
    if (step.mode === 'sequential') {
      const active = step.actors[step.activeIndex];
      if (!active || active.id !== actor.id) return false;
    }

    step.picks[actor.id] = clone(action);
    step.sources[actor.id] = source;
    if (source === 'human') recordHumanActivity(state);
    recordRecap(state, actor, step, action, source);

    if (step.mode === 'sequential') {
      if (step.activeIndex + 1 < step.actors.length) {
        step.activeIndex += 1;
        step.startedAt = now;
        step.deadlineAt = step.durationMs !== null ? now + step.durationMs : null;
      } else {
        finalizeStep(state, now);
      }
    } else {
      const allDone = step.actors.every((a) => a.id in step.picks);
      if (allDone) finalizeStep(state, now);
    }
    return true;
  }

  function applyTimeoutIfDue(state, now) {
    const idle = ensureIdleState(state);
    if (idle.status === 'paused') return false;
    const step = state.step;
    if (!step || step.status !== 'open' || step.deadlineAt === null) return false;
    if (now < step.deadlineAt) return false;

    if (step.mode === 'sequential') {
      const active = step.actors[step.activeIndex];
      if (!active || active.id in step.picks) return false;
      const fallback = defaultAction({
        actorId: active.id,
        stepId: step.stepId,
        round: step.round,
        mode: step.mode,
        meta: step.meta,
      });
      return applyPick(state, active, fallback, 'timeout', now);
    }

    let changed = false;
    for (const actor of step.actors) {
      if (!(actor.id in step.picks)) {
        const fallback = defaultAction({
          actorId: actor.id,
          stepId: step.stepId,
          round: step.round,
          mode: step.mode,
          meta: step.meta,
        });
        step.picks[actor.id] = clone(fallback);
        step.sources[actor.id] = 'timeout';
        recordRecap(state, actor, step, fallback, 'timeout');
        changed = true;
      }
    }
    if (changed || step.status === 'open') {
      finalizeStep(state, now);
      return true;
    }
    return false;
  }

  function applyLeadMessage(state, msg) {
    const d = msg.data;
    if (!d || typeof d !== 'object' || d.$part !== prefix) return false;

    if (d.t === 'resume') {
      if (!msg.from) return false;
      return applyResume(state, getNow());
    }

    if (d.t === 'clearRecap') {
      if (!msg.from || !(msg.from in state.recaps)) return false;
      if (state.recaps[msg.from].length === 0) return false;
      state.recaps[msg.from] = [];
      return true;
    }

    if (d.t !== 'submit') return false;
    const idle = ensureIdleState(state);
    if (idle.status === 'paused') return false;
    const step = state.step;
    if (!step || step.status !== 'open') {
      return recordLateSubmission(state, msg, d);
    }
    if (d.stepId !== undefined && d.stepId !== null && d.stepId !== step.stepId) {
      return recordLateSubmission(state, msg, d);
    }

    let actor = null;
    if (typeof d.actorId === 'string' && d.actorId) {
      actor = step.actors.find((a) => a.id === d.actorId) ?? null;
    } else {
      // Infer actor by sender's memberId
      actor = step.actors.find((a) => a.memberId === msg.from && !(a.id in step.picks))
        ?? step.actors.find((a) => a.memberId === msg.from)
        ?? step.actors.find((a) => a.humanMemberId === msg.from)
        ?? null;
    }
    if (!actor) return false;

    // If this actor already resolved via timeout or AI takeover (e.g., sequential mode moved on
    // or human reconnected after AI already acted), record private 'missed-deadline' recap!
    if (actor.id in step.picks && (actor.memberId === msg.from || actor.humanMemberId === msg.from)) {
      return recordLateSubmission(state, msg, d);
    }

    // Anti-spoofing: human actors only accept their bound memberId; AI actors only accept current lead.
    let source = 'human';
    if (actor.memberId !== null) {
      if (msg.from !== actor.memberId) return false;
      source = 'human';
    } else {
      if (!msg.lead) return false;
      source = d.source === 'ai-takeover' || d.source === 'ai-seat'
        ? d.source
        : (actor.control === 'ai-takeover' || actor.humanMemberId ? 'ai-takeover' : 'ai-seat');
    }

    return applyPick(state, actor, d.action, source, getNow());
  }

  async function readAllLeadMessages(afterSeq) {
    const collected = [];
    let cursor = afterSeq;
    for (;;) {
      const res = await room.messages({ after: cursor, limit: 200 });
      for (const m of res.items) {
        if (m.seq !== null && m.seq > cursor) cursor = m.seq;
        collected.push(m);
      }
      if (!res.more || res.items.length === 0) break;
    }
    return { items: collected, lastSeq: cursor };
  }

  async function commitState(state, leadVersion, forcePublic = false) {
    const changes = [
      { key: leadKey, value: state, readers: 'lead', ifVersion: leadVersion },
    ];

    const nextPublic = projectPublic(state);
    const existingPublic = safeDataGet(publicKey);
    if (forcePublic || !sameJson(existingPublic, nextPublic)) {
      changes.push({ key: publicKey, value: nextPublic, readers: 'everyone' });
    }

    // Per-member private submission status (so each player knows if THEY submitted without leaking others)
    const step = state.step;
    const memberActors = new Map();
    if (step) {
      for (const a of step.actors) {
        const mid = a.memberId ?? a.humanMemberId;
        if (!mid) continue;
        const entry = {
          stepId: step.stepId,
          actorId: a.id,
          controllable: a.memberId !== null,
          submitted: a.id in step.picks,
        };
        memberActors.set(mid, entry);
      }
    }
    for (const [mid, nextSelf] of memberActors) {
      if (!sameJson(state.selfStatus[mid], nextSelf)) {
        state.selfStatus[mid] = nextSelf;
        changes.push({ key: selfKeyOf(mid), value: nextSelf, readers: [mid] });
      }
    }
    for (const mid of Object.keys(state.selfStatus)) {
      if (!memberActors.has(mid)) {
        const cleared = { stepId: step?.stepId ?? 0, actorId: null, controllable: false, submitted: false };
        if (!sameJson(state.selfStatus[mid], cleared)) {
          state.selfStatus[mid] = cleared;
          changes.push({ key: selfKeyOf(mid), value: cleared, readers: [mid] });
        }
      }
    }

    // Per-member private offline/timeout recap (ONLY visible to that member!)
    for (const [mid, list] of Object.entries(state.recaps)) {
      const key = recapKeyOf(mid);
      const existing = safeDataGet(key);
      // Compare against tracked version or existing value (lead cannot read other members' private keys via data.get!)
      const cacheKey = `_recapSent_${mid}`;
      if (!sameJson(state[cacheKey], list)) {
        state[cacheKey] = clone(list);
        changes.push({ key, value: clone(list), readers: [mid] });
      } else if (existing === undefined && mid === safeRoomInfo()?.self && list.length > 0) {
        changes.push({ key, value: clone(list), readers: [mid] });
      }
    }

    await room.data.write(changes);
  }

  async function maybeNotifyComplete(state) {
    if (!onStepComplete || !state?.lastResolution) return;
    const res = state.lastResolution;
    if (res.stepId <= lastNotifiedStepId) return;
    lastNotifiedStepId = res.stepId;
    try {
      await onStepComplete(clone(res), leadState());
    } catch { /* card callback errors do not break turn engine */ }
  }

  async function maybeNotifyIdle(state) {
    if (!onIdleChange || !state) return;
    const idle = ensureIdleState(state);
    const key = `${idle.status}:${idle.promptDeadlineAt ?? ''}:${idle.pausedAt ?? ''}`;
    if (key === lastNotifiedIdleKey) return;
    lastNotifiedIdleKey = key;
    try {
      await onIdleChange({
        status: idle.status,
        reason: idle.reason,
        promptDeadlineAt: idle.promptDeadlineAt,
        pausedAt: idle.pausedAt,
      }, leadState());
    } catch { /* card callback errors do not break turn engine */ }
  }

  async function pump() {
    if (disposed || ended) return;
    if (running) {
      again = true;
      return;
    }
    clearRetryTimer();
    running = true;
    let outdatedRetries = 0;
    let failedBenign = false;
    let rateLimited = false;
    try {
      do {
        again = false;
        if (disposed || ended) return;
        const info = safeRoomInfo();
        if (!info || room.connection() !== 'online' || !safeRoomLead().self) {
          clearTimer();
          return;
        }

        const leadVersion = safeDataVersion(leadKey);
        const raw = safeDataGet(leadKey);
        if (!raw) {
          clearTimer();
          return;
        }

        const state = clone(raw);
        const wasOpen = state.step?.status === 'open';
        const prevIdleStatus = ensureIdleState(state).status;
        let dirty = false;

        // ALWAYS catch up queued submissions & viewer resume clicks BEFORE evaluating deadlines
        // so valid pre-deadline actions sent during a lead switch are never wrongly timed out or paused!
        const { items } = await readAllLeadMessages(state.doneSeq);
        for (const m of items) {
          if (m.seq !== null && m.seq > state.doneSeq) {
            state.doneSeq = m.seq;
            dirty = true;
          }
          if (m.to === 'lead') {
            if (applyLeadMessage(state, m)) dirty = true;
          }
        }

        const now = getNow();
        if (applyIdlePromptTimeoutIfDue(state, now)) dirty = true;
        if (applyTimeoutIfDue(state, now)) dirty = true;

        if (dirty) {
          try {
            await commitState(state, leadVersion, false);
            outdatedRetries = 0;
          } catch (err) {
            if (err?.code === 'OUTDATED' && outdatedRetries < 5) {
              outdatedRetries += 1;
              again = true;
              continue;
            }
            throw err;
          }
        }

        armTimer(state);
        if (wasOpen && state.step?.status === 'resolved') {
          await maybeNotifyComplete(state);
        }
        if (state.idle.status !== prevIdleStatus) {
          await maybeNotifyIdle(state);
        }
      } while (again && !disposed && !ended);
      consecutivePumpFailures = 0;
    } catch (err) {
      if (err?.code === 'RATE_LIMITED') {
        failedBenign = true;
        rateLimited = true;
        consecutivePumpFailures += 1;
      } else if (isBenignLeadError(err)) {
        failedBenign = true;
        consecutivePumpFailures += 1;
      } else {
        throw err;
      }
    } finally {
      const needAgain = again;
      again = false;
      running = false;
      const cbs = pendingCallbacks;
      pendingCallbacks = [];
      for (const fn of cbs) fn();
      if (!disposed && !ended && room.connection() === 'online' && safeRoomLead().self) {
        if (rateLimited) {
          clearTimer();
          schedulePumpRetry(250);
        } else if (failedBenign) {
          clearTimer();
          schedulePumpRetry();
        } else {
          const latest = safeDataGet(leadKey);
          if (latest) armTimer(latest);
          if (needAgain) schedulePumpRetry(0);
        }
      }
    }
  }

  async function waitForPump() {
    await pump();
    while (running && !disposed) {
      await new Promise((resolve) => pendingCallbacks.push(resolve));
    }
  }

  async function leadMutate(mutator) {
    if (!safeRoomLead().self) {
      const e = new Error('NOT_ALLOWED');
      e.code = 'NOT_ALLOWED';
      throw e;
    }
    await waitForPump();
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!safeRoomLead().self) {
        const e = new Error('NOT_ALLOWED');
        e.code = 'NOT_ALLOWED';
        throw e;
      }
      const leadVersion = safeDataVersion(leadKey);
      const raw = safeDataGet(leadKey);
      const isInit = !raw;
      const state = isInit ? buildInitialState() : clone(raw);
      const wasOpen = state.step?.status === 'open';
      const prevIdleStatus = ensureIdleState(state).status;
      const result = mutator(state);
      if (result === false) return null;
      try {
        await commitState(state, leadVersion, isInit);
        armTimer(state);
        if (wasOpen && state.step?.status === 'resolved') {
          await maybeNotifyComplete(state);
        }
        if (state.idle.status !== prevIdleStatus) {
          await maybeNotifyIdle(state);
        }
        return result;
      } catch (err) {
        if (err?.code === 'OUTDATED') continue;
        throw err;
      }
    }
    return null;
  }

  function snapshot() {
    const info = safeRoomInfo();
    const lead = safeRoomLead();
    const pub = safeDataGet(publicKey);
    const selfId = info?.self ?? null;
    const selfStatus = selfId ? safeDataGet(selfKeyOf(selfId)) ?? null : null;
    const myMissedSteps = selfId ? clone(safeDataGet(recapKeyOf(selfId)) ?? []) : [];

    const step = pub?.step ?? null;
    const hideOffline = pub ? Boolean(pub.hideOffline) : defaultHideOffline();
    const myActorId = selfStatus && step && selfStatus.stepId === step.stepId ? selfStatus.actorId : null;
    const mySubmitted = Boolean(selfStatus && step && selfStatus.stepId === step.stepId && selfStatus.submitted);

    const myControllable = Boolean(selfStatus && step && selfStatus.stepId === step.stepId && selfStatus.controllable);
    const idlePub = pub?.idle ?? { status: 'active', reason: null, promptDeadlineAt: null, pausedAt: null };
    const idleStatus = idlePub.status ?? 'active';
    const paused = idleStatus === 'paused';
    const aiPaused = idleStatus === 'prompting' || idleStatus === 'paused';
    const canResume = Boolean(info && (idleStatus === 'prompting' || idleStatus === 'paused'));

    const canSubmit = Boolean(
      info &&
      !paused &&
      step &&
      step.status === 'open' &&
      myActorId &&
      myControllable &&
      !mySubmitted &&
      (step.mode === 'simultaneous' || step.activeActorId === myActorId)
    );

    return {
      ready: Boolean(pub),
      round: pub?.round ?? 0,
      hideOffline,
      stepId: step?.stepId ?? 0,
      mode: step?.mode ?? null,
      status: step?.status ?? 'idle',
      actors: step ? [...step.actorIds] : [],
      activeActorId: step?.activeActorId ?? null,
      // Player-safe view: under hideOffline, submitted/missing stay empty even on lead's device.
      submitted: step && Array.isArray(step.submitted) ? [...step.submitted] : [],
      missing: step && Array.isArray(step.missing) ? [...step.missing] : [],
      picks: step?.picks ? clone(step.picks) : null,
      startedAt: step?.startedAt ?? null,
      deadlineAt: step?.deadlineAt ?? null,
      remainingMs(at = getNow()) {
        if (!step || step.status !== 'open' || step.deadlineAt === null) return 0;
        return Math.max(0, step.deadlineAt - at);
      },
      meta: step?.meta ?? null,
      myActorId,
      mySubmitted,
      canSubmit,
      myMissedSteps,
      lastResolution: pub?.lastResolution ? clone(pub.lastResolution) : null,
      idleStatus,
      idleReason: idlePub.reason ?? null,
      idlePromptDeadlineAt: idlePub.promptDeadlineAt ?? null,
      idlePromptRemainingMs(at = getNow()) {
        if (idleStatus !== 'prompting' || idlePub.promptDeadlineAt === null) return 0;
        return Math.max(0, idlePub.promptDeadlineAt - at);
      },
      paused,
      aiPaused,
      canResume,
      lead,
    };
  }

  /** Authoritative state for card game logic running on the lead. Returns `null` on non-lead. */
  function leadState() {
    if (!safeRoomLead().self) return null;
    const raw = safeDataGet(leadKey);
    if (!raw) return null;
    const idle = raw.idle
      ? clone(raw.idle)
      : { status: 'active', reason: null, consecutiveIdleRounds: 0, promptDeadlineAt: null, pausedAt: null, pausedRemainingMs: null };
    return {
      round: raw.round,
      nextStepId: raw.nextStepId,
      hideOffline: Boolean(raw.hideOffline),
      doneSeq: raw.doneSeq,
      step: raw.step ? clone(raw.step) : null,
      lastResolution: raw.lastResolution ? clone(raw.lastResolution) : null,
      idle,
    };
  }

  const unsubs = [];
  const sub = (ev, handler) => {
    const maybeUnsub = sdk.on(ev, (payload) => {
      if (disposed) return;
      handler(payload);
    });
    if (typeof maybeUnsub === 'function') unsubs.push(maybeUnsub);
  };

  sub('room:lead', () => {
    void pump();
    emitChange();
  });
  sub('room:change', () => {
    void pump();
    emitChange();
  });
  sub('room:message', (m) => {
    if (m.to === 'lead' && m.data?.$part === prefix) {
      void pump();
    }
  });
  sub('room:data', (ev) => {
    if (
      ev.key === publicKey ||
      ev.key === leadKey ||
      ev.key.startsWith(`${prefix}.self.`) ||
      ev.key.startsWith(`${prefix}.recap.`)
    ) {
      if (ev.key === leadKey && safeRoomLead().self) {
        const raw = safeDataGet(leadKey);
        if (raw) armTimer(raw);
      }
      emitChange();
    }
  });
  sub('room:end', () => {
    ended = true;
    clearRetryTimer();
    clearTimer();
    emitChange();
  });

  if (safeRoomInfo() && safeRoomLead().self) {
    void pump();
  }

  return {
    keyPrefix: prefix,
    snapshot,
    leadState,
    tick: () => waitForPump(),

    subscribe(fn) {
      if (typeof fn !== 'function') throw new TypeError('subscribe listener must be a function');
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },

    /**
     * Lead starts a new turn/selection step with authoritative `startedAt` and `deadlineAt`
     * stored in shared room data so lead failover never resets or double-fires the timer.
     */
    async startStep({
      mode = 'sequential',
      actors,
      durationMs = null,
      round,
      roundEnd,
      meta = null,
      secretPicks = defaultSecretPicks,
      hideOffline,
      hideSubmitted,
      publishPicks = defaultPublishPicks,
    } = {}) {
      if (mode !== 'sequential' && mode !== 'simultaneous') {
        throw new TypeError('mode must be "sequential" or "simultaneous"');
      }
      if (durationMs !== null && (!Number.isFinite(durationMs) || durationMs < 0)) {
        throw new TypeError('durationMs must be null or a non-negative number');
      }
      const normalized = normalizeActors(actors);
      const stepHideOffline = typeof hideOffline === 'boolean'
        ? hideOffline
        : (typeof explicitHideOffline === 'boolean' ? explicitHideOffline : (hiddenInfo === true || secretPicks === true || safeRoomInfo()?.presence === 'lead'));
      const stepHideSubmitted = typeof hideSubmitted === 'boolean'
        ? hideSubmitted
        : (typeof explicitHideSubmitted === 'boolean' ? explicitHideSubmitted : stepHideOffline);
      const autoEndRound = typeof roundEnd === 'boolean' ? roundEnd : !Number.isInteger(round);

      const out = await leadMutate((state) => {
        const now = getNow();
        const idle = ensureIdleState(state);
        if (idle.status === 'paused') throw makePausedError();

        const nextRound = Number.isInteger(round) ? round : state.round + 1;
        if (
          state.roundActivity.round !== null &&
          nextRound !== state.roundActivity.round &&
          !state.roundActivity.evaluated &&
          state.roundActivity.stepsCompleted > 0
        ) {
          evaluateRoundIdle(state, now);
          if (idle.status === 'paused') {
            return { __blockedPaused: true };
          }
        }
        if (state.roundActivity.round !== nextRound) {
          state.roundActivity = { round: nextRound, hadHuman: false, stepsCompleted: 0, evaluated: false };
        }

        const stepId = state.nextStepId;
        state.nextStepId += 1;
        state.round = nextRound;
        state.hideOffline = stepHideOffline;
        state.step = {
          stepId,
          round: state.round,
          mode,
          status: 'open',
          actors: normalized,
          activeIndex: 0,
          picks: {},
          sources: {},
          startedAt: now,
          durationMs: durationMs === null ? null : Math.round(durationMs),
          deadlineAt: durationMs === null ? null : now + Math.round(durationMs),
          secretPicks: Boolean(secretPicks),
          hideOffline: stepHideOffline,
          hideSubmitted: stepHideSubmitted,
          publishPicks: Boolean(publishPicks),
          autoEndRound,
          meta: meta === undefined ? null : clone(meta),
        };
        return { stepId, round: state.round, startedAt: state.step.startedAt, deadlineAt: state.step.deadlineAt };
      });
      if (out?.__blockedPaused) throw makePausedError();
      return out;
    },

    /**
     * Lead explicitly marks the end of the current multi-step round so idle-pause
     * evaluation runs immediately (before deciding whether to start the next round / call AI).
     */
    async completeRound() {
      return await leadMutate((state) => {
        const changed = evaluateRoundIdle(state, getNow());
        return { idleStatus: state.idle.status, changed };
      });
    },

    /**
     * Any viewer in the room (seated player, eliminated player, or spectator) clicks "Continue"
     * to dismiss the idle prompt or unpause the room. Never reveals who clicked resume.
     */
    async resume() {
      const info = safeRoomInfo();
      if (!info) {
        const e = new Error('NOT_IN_ROOM');
        e.code = 'NOT_IN_ROOM';
        throw e;
      }
      const res = await room.send({
        to: 'lead',
        data: { $part: prefix, t: 'resume' },
        keep: true,
      });
      if (safeRoomLead().self) await waitForPump();
      return res;
    },

    /** Human player submits their choice for the active step (routed via `to: 'lead'`). */
    async submit(action, { actorId = null, stepId } = {}) {
      const info = safeRoomInfo();
      if (!info) {
        const e = new Error('NOT_IN_ROOM');
        e.code = 'NOT_IN_ROOM';
        throw e;
      }
      const targetStepId = stepId ?? snapshot().stepId;
      const res = await room.send({
        to: 'lead',
        data: { $part: prefix, t: 'submit', stepId: targetStepId, actorId, action },
        keep: true,
      });
      if (safeRoomLead().self) await waitForPump();
      return res;
    },

    /** Lead submits an action on behalf of an AI seat or AI-taken-over seat (`memberId === null`). */
    async submitForAi(actorId, action, { stepId, source } = {}) {
      if (typeof actorId !== 'string' || !actorId) {
        throw new TypeError('submitForAi requires a non-empty actorId');
      }
      if (!safeRoomLead().self) {
        const e = new Error('NOT_ALLOWED');
        e.code = 'NOT_ALLOWED';
        throw e;
      }
      return await leadMutate((state) => {
        const idle = ensureIdleState(state);
        if (idle.status === 'paused') throw makePausedError();
        const step = state.step;
        if (!step || step.status !== 'open') return false;
        if (stepId !== undefined && stepId !== null && stepId !== step.stepId) return false;
        const actor = step.actors.find((a) => a.id === actorId);
        if (!actor || actor.memberId !== null) return false;
        const resolvedSource = source === 'ai-takeover' || source === 'ai-seat'
          ? source
          : (actor.control === 'ai-takeover' || actor.humanMemberId ? 'ai-takeover' : 'ai-seat');
        return applyPick(state, actor, action, resolvedSource, getNow());
      });
    },

    /**
     * Lead updates who currently controls an actor mid-step (e.g., when a seated human goes
     * offline and AI takes over). Updates `turns.lead` ONLY — never leaks to `turns.public`.
     */
    async updateActorOwner(actorId, memberId, { humanMemberId, control } = {}) {
      return await leadMutate((state) => {
        const idle = ensureIdleState(state);
        if (idle.status === 'paused') throw makePausedError();
        const step = state.step;
        if (!step || step.status !== 'open') return false;
        const actor = step.actors.find((a) => a.id === actorId);
        if (!actor) return false;
        actor.memberId = typeof memberId === 'string' && memberId ? memberId : null;
        if (humanMemberId !== undefined) actor.humanMemberId = humanMemberId ?? null;
        actor.control = control ?? (actor.memberId ? 'human' : (actor.humanMemberId ? 'ai-takeover' : 'ai-seat'));
        return true;
      });
    },

    /** Player dismisses their personal "while you were away" recap list. */
    async clearRecap() {
      const info = safeRoomInfo();
      if (!info) return;
      await room.send({ to: 'lead', data: { $part: prefix, t: 'clearRecap' }, keep: true });
      if (safeRoomLead().self) await waitForPump();
    },

    /** Lead resets turn state cleanly (e.g., for multi-round games inside the same room). */
    async reset({ clearRecaps = true, round = 0 } = {}) {
      return await leadMutate((state) => {
        state.round = round;
        state.step = null;
        state.lastResolution = null;
        state.selfStatus = {};
        state.idle = {
          status: 'active',
          reason: null,
          consecutiveIdleRounds: 0,
          promptDeadlineAt: null,
          pausedAt: null,
          pausedRemainingMs: null,
        };
        state.roundActivity = {
          round: null,
          hadHuman: false,
          stepsCompleted: 0,
          evaluated: false,
        };
        if (clearRecaps) {
          for (const mid of Object.keys(state.recaps)) {
            state.recaps[mid] = [];
          }
        }
        return true;
      });
    },

    destroy() {
      disposed = true;
      clearRetryTimer();
      clearTimer();
      listeners.clear();
      for (const u of unsubs) {
        try { u(); } catch { /* ignore */ }
      }
      unsubs.length = 0;
    },
  };
}
