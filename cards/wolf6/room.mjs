// Headless multiplayer controller for Wolf6 on top of public `sdk.room`.
//
// Rules (`rules.mjs`) are stepped by the current room lead using `<prefix>.state` (`readers: 'lead'`).
// Each member reads `<prefix>.public` (shared public table state, `readers: 'everyone'`) and
// their own `<prefix>.seat.<memberId>` (private role/actions/chat/checks, `readers: [memberId]`),
// which `assembleSeatView()` combines synchronously into the exact `seatView(s, seat)` shape.
//
// Crash / failover safety:
// - `<prefix>.state` is written first (`ifVersion`) before per-member views.
// - Per-member views + `<prefix>.pub` (content-hash tracker) are written only for
//   keys whose content actually changed. If a lead disconnects between writing state and writing
//   views, the next lead recomputes views from `<prefix>.state` and backfills any
//   stale/missing keys.
//
// Privacy / fixed night cadence:
// - Night step windows and `dawnAt` are fixed solely from public board info (`n`, `level`) and
//   `sdk.room.now()`. Early completion never triggers early dawn or early next-step prompts;
//   human timeouts apply deterministic legal defaults without extending `dawnAt`.
// - Wolf night chat uses `sdk.room.send({ to: 'lead', text, ... })` and is forwarded strictly
//   to living human wolf member IDs via `room.forward(seq, wolfMemberIds)` (never `'everyone'`).
//
// Component seams:
// - Accepts optional `seats` (`community/multiplayer-seats`) and `turns` (`community/multiplayer-turns`)
//   instances rather than re-implementing seat/turn logic.

import {
  ALL_SEATS,
  BOARDS,
  LIMITS,
  PACK_ROUNDS,
  PERSONAS,
  SIGNALS,
  VOTE_WHY,
  WOLF_TEAM,
  aliveIds,
  autoMove,
  boardOf,
  chooseOptions,
  current,
  humansOf,
  isAiTakenOver,
  isHuman,
  isHumanSeat,
  isWolf,
  makeWolf,
  nightSteps,
  repairLine,
  stepFor,
  takeoverOf,
  toolFor,
} from './rules.mjs';

export const DEFAULT_KEY_PREFIX = 'wolf';

export const DEFAULT_AI_STEP_TIMEOUT_MS = 150_000;
export const DEFAULT_NIGHT_AI_BUDGET_MS = 240_000;
export const DEFAULT_NIGHT_AI_STEP_GRACE_MS = 60_000;
export const DEFAULT_FIRST_NIGHT_STEP_MS = 40_000;

export const DEFAULT_NIGHT_TIMING = Object.freeze({
  guard: 25_000,
  wolvesRound: 25_000,
  wolvesPerSeat: 12_000,
  witch: 25_000,
  seer: 25_000,
  firstNightStepMs: DEFAULT_FIRST_NIGHT_STEP_MS,
  aiStepTimeoutMs: DEFAULT_AI_STEP_TIMEOUT_MS,
  nightAiBudgetMs: DEFAULT_NIGHT_AI_BUDGET_MS,
});

export const DEFAULT_IDLE_PROMPT_MS = 15_000;

const KEY_PREFIX_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,24}$/;
const PLAYER_COMMANDS = new Set(['night_choice', 'signal', 'run', 'speak', 'explode', 'vote', 'choose']);
const ROOM_AI_UNAVAILABLE_STATUSES = new Set(['needs_payer', 'payer_short', 'card_unavailable', 'off']);
const ROOM_AI_STATUSES = new Set(['ready', ...ROOM_AI_UNAVAILABLE_STATUSES]);
const AI_STATUSES = new Set(['ready', ...ROOM_AI_UNAVAILABLE_STATUSES, 'paused', 'fallback', 'error']);
const AI_BLOCKING_STATUSES = new Set([...ROOM_AI_UNAVAILABLE_STATUSES, 'paused', 'error']);
const LEGACY_ERROR_TO_STATUS = Object.freeze({
  NEEDS_PAYER: 'needs_payer',
  NO_PAYER: 'needs_payer',
  PAYER_SHORT: 'payer_short',
  CARD_UNAVAILABLE: 'card_unavailable',
  AI_OFF: 'off',
  ROOM_FUNDING_UNAVAILABLE: 'off',
  ROOM_FUNDING_UNSUPPORTED: 'off',
});

function classifyAiError(err, sdk) {
  const code = String(err?.code ?? '').toUpperCase();
  if (code === 'NOT_ALLOWED' || code === 'NOT_IN_ROOM') {
    return { aborted: 'lead_lost' };
  }
  if (code === 'PAUSED') {
    return { billingStatus: 'paused' };
  }
  if (code === 'AI_UNAVAILABLE') {
    const raw = err?.data?.status ?? sdk?.room?.ai?.status?.();
    const mapped = ROOM_AI_UNAVAILABLE_STATUSES.has(raw) ? raw : 'off';
    return { billingStatus: mapped };
  }
  if (code === 'BUSY') {
    return { retryAfterMs: 300 };
  }
  if (code === 'RATE_LIMITED') {
    const sec = Number(err?.data?.retryAfter);
    const ms = Number(err?.data?.retryAfterMs);
    const retryAfterMs = Number.isFinite(sec) && sec > 0
      ? Math.max(250, Math.round(sec * 1000))
      : (Number.isFinite(ms) && ms > 0 ? Math.max(250, Math.round(ms)) : 1000);
    return { retryAfterMs };
  }
  if (code === 'NOT_SUPPORTED') {
    return { billingStatus: 'off' };
  }
  if (err?.aiStopped) {
    return { aiStopped: { step: err.stoppedStep ?? null } };
  }
  if (err?.aiStatusFailed) {
    return {
      aiFailed: {
        step: err.failedStep ?? null,
        attempt: Number.isInteger(err.failedAttempt) && err.failedAttempt > 0 ? err.failedAttempt : 0,
        repairText: typeof err.failedRepairText === 'string' ? err.failedRepairText : null,
      },
    };
  }
  const legacy = LEGACY_ERROR_TO_STATUS[code];
  if (legacy) {
    return { billingStatus: legacy };
  }
  return { transientError: true };
}
const encoder = new TextEncoder();

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const num = (id) => ALL_SEATS.indexOf(id) + 1;

function cryptoUniformInt(bound) {
  if (!Number.isInteger(bound) || bound <= 1) return 0;
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / bound) * bound;
    for (;;) {
      cryptoObj.getRandomValues(buf);
      if (buf[0] < limit) return buf[0] % bound;
    }
  }
  return Math.floor(Math.random() * bound);
}

/**
 * Unbiased Fisher-Yates permutation of `[0..n-1]` using a random source independent of role `seed`.
 * Returns `order` where `order[newIdx] = oldIdx`.
 */
function uniformSeatPermutation(n, randInt = null) {
  const nextInt = typeof randInt === 'function' ? randInt : cryptoUniformInt;
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = nextInt(i + 1);
    if (!Number.isInteger(j) || j < 0 || j > i) {
      throw new RangeError(`seatRng returned out-of-range index ${j} for bound ${i + 1}`);
    }
    const tmp = order[i];
    order[i] = order[j];
    order[j] = tmp;
  }
  return order;
}

function matchSeatOfMember(doc, memberId) {
  if (!doc?.seatMembers || !memberId) return null;
  for (const [matchSeatId, mid] of Object.entries(doc.seatMembers)) {
    if (mid === memberId) return matchSeatId;
  }
  return null;
}

function lobbySeatOfMember(ls, memberId) {
  if (!ls || !Array.isArray(ls.seats) || !memberId) return null;
  return ls.seats.find((x) => x.kind === 'human' && x.memberId === memberId) ?? null;
}

function assertPrefix(prefix) {
  if (typeof prefix !== 'string' || !KEY_PREFIX_RE.test(prefix)) {
    throw new TypeError(`Invalid keyPrefix "${prefix}"`);
  }
  return prefix;
}

/** Deterministic FNV-1a seed + Mulberry32 PRNG matching `game-core/src/state.mjs` bit-for-bit. */
function seedRng(seed) {
  let rng = 2166136261;
  for (const byte of encoder.encode(String(seed))) {
    rng = Math.imul(rng ^ byte, 16777619) >>> 0;
  }
  return rng;
}

function makeRng(initial) {
  let state = initial >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let r = Math.imul(state ^ (state >>> 15), 1 | state);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  return {
    state: () => state,
    next,
    int(maxExclusive) {
      if (!Number.isSafeInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > 4294967296) {
        throw new RangeError('RNG integer range must be between 1 and 2^32');
      }
      return Math.floor(next() * maxExclusive);
    },
  };
}

/** Fast deterministic FNV-1a 64-bit hex fingerprint for JSON change detection (lead-internal only). */
function jsonHash(value) {
  const str = JSON.stringify(value) ?? '';
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 2246822519) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}:${str.length}`;
}

function isBenignLeadError(err) {
  const code = err?.code;
  return (
    code === 'NOT_ALLOWED' ||
    code === 'OUTDATED' ||
    code === 'NETWORK' ||
    code === 'ROOM_UNAVAILABLE' ||
    code === 'NOT_IN_ROOM' ||
    code === 'CONFLICT'
  );
}

/**
 * Computes fixed public night step windows and `dawnAt` strictly from public board parameters
 * (`n`, `level`), `startAt`, and configured `timing`. Never depends on alive counts, roles,
 * human/AI split, or online presence.
 */
export function computeNightPlan(n, level, startAt, timing = DEFAULT_NIGHT_TIMING, day = 1) {
  const t = { ...DEFAULT_NIGHT_TIMING, ...(timing ?? {}) };
  const hasCustomSteps = Boolean(timing && timing !== DEFAULT_NIGHT_TIMING && (
    timing.guard !== undefined || timing.wolvesRound !== undefined || timing.witch !== undefined || timing.seer !== undefined
  ));
  const firstStepMs = day === 1 && !hasCustomSteps && typeof t.firstNightStepMs === 'number' && t.firstNightStepMs > 0
    ? Math.round(t.firstNightStepMs)
    : (day === 1 && typeof timing?.firstNightStepMs === 'number' && timing.firstNightStepMs > 0 ? Math.round(timing.firstNightStepMs) : null);
  const board = boardOf(n, level);
  const wolfCount = WOLF_TEAM.reduce((sum, r) => sum + (board[r] ?? 0), 0);
  const steps = nightSteps(n, level);
  const windows = {};
  let cursor = Math.round(startAt);
  for (const step of steps) {
    if (step === 'wolves') {
      const baseRound = firstStepMs ?? Math.round(t.wolvesRound);
      const roundMs = Math.max(baseRound, wolfCount * Math.round(t.wolvesPerSeat));
      const round1EndAt = cursor + roundMs;
      const endAt = cursor + PACK_ROUNDS * roundMs;
      windows.wolves = { startAt: cursor, round1EndAt, endAt, wolfCount, roundMs };
      cursor = endAt;
    } else {
      const dur = firstStepMs ?? Math.round(t[step] ?? 25_000);
      windows[step] = { startAt: cursor, endAt: cursor + dur };
      cursor += dur;
    }
  }
  return {
    startAt: Math.round(startAt),
    dawnAt: cursor,
    steps,
    windows,
  };
}

function captureNightPlan(s, startAt, timing) {
  const plan = computeNightPlan(s.n, s.level, startAt, timing, s.day);
  const pubEvents = s.table.events.filter((e) => e.channel === 'public');
  const lastPubSeq = pubEvents.length ? pubEvents.at(-1).seq : 0;
  return {
    ...plan,
    day: s.day,
    aiWaitMs: 0,
    nightStartEventSeq: lastPubSeq,
    outAtNightStart: [...s.out],
    deathsCount: s.deaths.length,
    votesCount: s.votes.length,
    badgesCount: (s.badges ?? []).length,
    sheriff: s.sheriff,
    badgeLost: Boolean(s.badgeLost),
    campaign: s.campaign ? { cands: [...s.campaign.cands] } : null,
    lastNight: [...(s.lastNight ?? [])],
    lastGuard: s.secret?.lastGuard ?? null,
  };
}

/** Shared public event filter matching `rules.mjs` `seatView`. */
const isPublicViewEvent = (e, over) => e.channel === 'public' || (over && e.kind === 'thought');

function stripEvent(e, seq) {
  const out = {
    seq,
    round: e.round,
    phase: e.phase,
    channel: e.channel,
    speaker: e.speaker,
    kind: e.kind,
    text: e.text,
    target: e.target,
  };
  if (e.action !== undefined) out.action = clone(e.action);
  return out;
}

function deriveSeqMetadata(viewEvents, seats, step) {
  const deathSeqBySeat = new Map();
  const badgeViewSeqs = [];
  const voteOpenSeqs = [];
  const voteResultSeqs = [];
  for (const e of viewEvents) {
    if (e.channel !== 'public') continue;
    const k = e.action?.kind;
    if (k === 'dawn') {
      for (const n of e.action.meta?.out ?? []) {
        const id = seats[n - 1];
        if (id && !deathSeqBySeat.has(id)) deathSeqBySeat.set(id, e.seq);
      }
    } else if (['exile', 'explode', 'shot', 'claw'].includes(k) && e.action.target) {
      if (!deathSeqBySeat.has(e.action.target)) deathSeqBySeat.set(e.action.target, e.seq);
    }
    if (k === 'sheriff' || k === 'badge' || k === 'badge-lost' || (k === 'explode' && ['campaign', 'sheriffpk'].includes(e.phase))) {
      badgeViewSeqs.push(e.seq);
    }
    if (k === 'vote-open') voteOpenSeqs.push(e.seq);
    if (['exile', 'tie', 'sheriff', 'badge-lost'].includes(k) && VOTE_WHY.includes(e.action.meta?.why)) {
      voteResultSeqs.push(e.seq);
    }
  }
  const openVoteSeq = step?.kind === 'vote' ? (voteOpenSeqs.at(-1) ?? 0) : null;
  const countedOpenSeqs = step?.kind === 'vote' ? voteOpenSeqs.slice(0, -1) : voteOpenSeqs;
  return { deathSeqBySeat, badgeViewSeqs, countedOpenSeqs, voteResultSeqs, openVoteSeq };
}

/** Public projection of the table-wide idle pause state (never leaks offline seats or actors). */
function projectIdlePublic(idle) {
  const status = idle?.status === 'prompting' || idle?.status === 'paused' ? idle.status : 'active';
  return {
    status,
    promptDeadlineAt: status === 'prompting' && typeof idle?.promptDeadlineAt === 'number' ? idle.promptDeadlineAt : null,
    pausedAt: status === 'paused' && typeof idle?.pausedAt === 'number' ? idle.pausedAt : null,
  };
}

/** Public projection of the room's shared AI state (never reads `takeover` so offline seats never leak). */
function projectAiPublic(s, ai, holding = false) {
  const over = !holding && (s.phase === 'end' || s.phase === 'lobby');
  const raw = ai?.status;
  const status = !over && AI_STATUSES.has(raw) ? raw : 'ready';
  const hasAiSeats = (s.seats?.length ?? 0) > humansOf(s).length;
  const needed = !over && (hasAiSeats || (status !== 'ready' && status !== 'fallback'));
  const canUseFallback = !over && AI_BLOCKING_STATUSES.has(status);
  const canRetry = !over && status === 'error';
  const failCount = !over && status === 'error' ? Math.max(1, Number(ai?.stepFailCount) || 1) : 0;
  return { status, needed, canUseFallback, canRetry, failCount };
}

/**
 * Pure projection of the shared public slice (`<prefix>.public`, readers: 'everyone').
 * When `holdNight` is provided (while `now < nightPlan.dawnAt`), masks any internal early-dawn
 * transition so public state remains frozen at Night `holdNight.day` until `dawnAt`.
 */
export function buildPublicSlice(s, holdNight = null, idle = null, ai = null, seatNames = null) {
  const holding = Boolean(holdNight);
  const over = !holding && s.phase === 'end';
  const phase = holding ? 'night' : s.phase;
  const day = holding ? holdNight.day : s.day;
  const out = holding ? [...holdNight.outAtNightStart] : [...s.out];
  const rawDeaths = holding ? s.deaths.slice(0, holdNight.deathsCount) : s.deaths;
  const rawBadges = holding ? (s.badges ?? []).slice(0, holdNight.badgesCount) : (s.badges ?? []);
  const rawVotes = holding ? s.votes.slice(0, holdNight.votesCount) : s.votes;

  const pubRawEvents = s.table.events.filter((e) => {
    if (e.channel !== 'public') return false;
    if (holding && e.seq > holdNight.nightStartEventSeq) return false;
    return true;
  });
  // Keep end-of-match AI thoughts separate so public event seqs stay identical before and after end.
  const thoughts = over
    ? s.table.events.filter((e) => e.kind === 'thought').map((e) => stripEvent(e, 0))
    : null;

  const evictedPublic = s.table.evictedThroughSeq > 0 && phase !== 'lobby'
    && !pubRawEvents.some((e) => e.channel === 'public' && e.round === 1 && e.action?.kind === 'night');
  const seqOffset = evictedPublic ? 1 : 0;
  const pubEvents = pubRawEvents.map((e, i) => stripEvent(e, seqOffset + i + 1));

  let step = null;
  if (!holding && s.step) {
    if (s.step.kind === 'choose' && s.step.why === 'shoot') {
      step = { kind: 'choose', why: null, seat: null };
    } else if (s.step.kind === 'run') {
      step = {
        kind: 'run',
        why: s.step.why,
        order: [...s.step.order].sort((a, b) => num(a) - num(b)),
        at: Object.keys(s.secret?.runs ?? {}).length,
      };
    } else {
      step = {
        ...s.step,
        ...(s.step.order ? { order: [...s.step.order] } : {}),
        ...(s.step.cands ? { cands: [...s.step.cands] } : {}),
      };
    }
  }

  const { deathSeqBySeat, badgeViewSeqs, countedOpenSeqs, voteResultSeqs, openVoteSeq } = deriveSeqMetadata(pubEvents, s.seats, step);
  if (step?.kind === 'vote') step.open = openVoteSeq;

  const badges = rawBadges.map((b, i) => {
    const idx = badgeViewSeqs.length - rawBadges.length + i;
    return { ...b, seq: idx >= 0 ? badgeViewSeqs[idx] : 0 };
  });
  const votes = rawVotes.map((v, i) => {
    const rIdx = voteResultSeqs.length - rawVotes.length + i;
    const oIdx = countedOpenSeqs.length - rawVotes.length + i;
    return {
      ...v,
      open: oIdx >= 0 ? countedOpenSeqs[oIdx] : 0,
      seq: rIdx >= 0 ? voteResultSeqs[rIdx] : 0,
      ballots: v.ballots.map((b) => [...b]),
    };
  });

  return {
    phase,
    match: s.match,
    day,
    lang: s.lang,
    n: s.n,
    level: s.level,
    humans: [...humansOf(s)],
    seats: [...s.seats],
    cast: { ...s.cast },
    ...(seatNames ? { seatNames: { ...seatNames } } : {}),
    ...(s.pack ? { pack: clone(s.pack) } : {}),
    ...(idle !== null ? { idle: over ? projectIdlePublic(null) : projectIdlePublic(idle) } : {}),
    ...(ai !== null ? { ai: projectAiPublic(s, ai, holding) } : {}),
    night: phase === 'night' ? { step: null } : null,
    step,
    out,
    voted: holding ? [] : [...s.voted],
    deaths: rawDeaths.map((d) => ({ ...d, seq: deathSeqBySeat.get(d.seat) ?? 0 })),
    sheriff: holding ? holdNight.sheriff : s.sheriff,
    badgeLost: holding ? Boolean(holdNight.badgeLost) : Boolean(s.badgeLost),
    badges,
    campaign: holding ? (holdNight.campaign ? { cands: [...holdNight.campaign.cands] } : null) : (s.campaign ? { cands: [...s.campaign.cands] } : null),
    lastNight: holding ? [...holdNight.lastNight] : [...(s.lastNight ?? [])],
    votes,
    winner: over ? s.winner : null,
    revealed: over && s.revealed ? { ...s.revealed } : null,
    log: over && s.log ? s.log.map((x) => ({ ...x, check: x.check ? { ...x.check } : null, died: [...x.died] })) : null,
    ...(thoughts ? { thoughts } : {}),
    table: {
      runId: s.table.runId,
      activeSeat: null,
      evictedThroughSeq: evictedPublic ? 1 : 0,
      seats: s.table.seats.map((row) => {
        const alive = holding ? !out.includes(row.seatId) : Boolean(row.alive);
        return {
          seatId: row.seatId,
          isHuman: isHumanSeat(s, row.seatId),
          label: row.label,
          alive,
          eliminatedAtSeq: alive ? null : (deathSeqBySeat.get(row.seatId) ?? 0),
          channels: ['public'],
        };
      }),
      events: pubEvents,
    },
  };
}

/**
 * Pure projection of one seated human's private slice (`<prefix>.seat.<memberId>`,
 * readers: [memberId]). Contains ONLY information specific to `seatId` (role, packmates,
 * own private events with public-event anchor offsets, own night/day turn, own takeover).
 * When `holdNight` is active (`now < dawnAt`), gates tonight's steps by `unlockedSteps`.
 */
export function buildSeatSlice(s, seatId, { holdNight = null, unlockedSteps = null, turnUntil, lastTimeout = null } = {}) {
  const me = seatId && s.seats.includes(seatId) ? seatId : null;
  if (!me) return null;

  const holding = Boolean(holdNight);
  const over = !holding && s.phase === 'end';
  const sec = s.secret ?? {};
  const myRole = sec.roles?.[me] ?? null;
  const wolf = Boolean(myRole && isWolf(myRole));
  const outNow = holding ? holdNight.outAtNightStart : s.out;
  const isOut = outNow.includes(me);

  const roles = {};
  if (!over && myRole) {
    roles[me] = myRole;
    if (wolf && sec.roles) {
      for (const id of s.seats) if (isWolf(sec.roles[id])) roles[id] = sec.roles[id];
    }
  }

  const nightDay = holding ? holdNight.day : s.day;
  const doneNight = holding && (s.phase !== 'night' || s.day !== nightDay)
    ? (sec.log.find((x) => x.night === nightDay) ?? null)
    : null;

  const stepUnlocked = (st) => !holding || !unlockedSteps || unlockedSteps.has(st);
  const inLiveNight = s.phase === 'night' && s.day === nightDay;
  const liveNightStep = inLiveNight && s.night && stepUnlocked(s.night.step) ? s.night.step : null;
  const act = holding
    ? (liveNightStep ? current(s) : null)
    : current(s);

  const myNightActing = Boolean(
    liveNightStep && act?.kind === 'night' && act.seat === me && isHuman(s, me)
  );
  const myWolfNight = Boolean(
    wolf && !isOut && liveNightStep === 'wolves'
  );

  const witchUnlocked = stepUnlocked('witch');
  const wolvesUnlocked = stepUnlocked('wolves');
  const seerUnlocked = stepUnlocked('seer');
  const guardUnlocked = stepUnlocked('guard');

  const hadVictimEvent = s.table.events.some(
    (e) => e.round === nightDay && e.channel === `private:${me}` && e.action?.kind === 'victim'
  );
  // Match `rules.mjs` `seatView`: once the save potion is spent (`potions.save === false`),
  // `secret.kill` clears consistently regardless of whether `dawn()` ran internally before `dawnAt`.
  const witchSaveAvailTonight = Boolean(sec.potions?.save);
  const witchVictimVisible = Boolean(
    myRole === 'witch' &&
    !isOut &&
    (holding || s.phase === 'night') &&
    witchUnlocked &&
    witchSaveAvailTonight &&
    (liveNightStep === 'witch' || hadVictimEvent)
  );

  // Collect ONLY non-public events visible to `me`, indexed by how many public events precede them.
  const privateEvents = [];
  let publicCount = 0;
  for (const e of s.table.events) {
    if (e.channel === 'public') {
      if (!holding || e.seq <= holdNight.nightStartEventSeq) publicCount += 1;
      continue;
    }
    if (e.kind === 'brief' || e.kind === 'thought') continue;
    if (holding) {
      if (e.round > nightDay) continue;
      if (e.round === nightDay && e.phase !== 'night' && e.phase !== 'deal') continue;
    }
    let show = false;
    if (e.channel === `private:${me}`) {
      if (holding && e.round === nightDay && e.phase === 'night') {
        if (e.action?.kind === 'victim') show = myRole === 'witch' && witchUnlocked;
        else if (e.action?.kind === 'check') show = myRole === 'seer' && seerUnlocked;
        else show = true;
      } else {
        show = true;
      }
    } else if (e.channel === 'wolves' && wolf) {
      if (!Array.isArray(e.audience) || e.audience.includes(me)) {
        if (holding && e.round === nightDay && e.phase === 'night') show = wolvesUnlocked;
        else show = true;
      }
    }
    if (show) {
      const ev = {
        round: e.round,
        phase: e.phase,
        channel: e.channel,
        speaker: e.speaker,
        kind: e.kind,
        text: e.text,
        target: e.target,
      };
      if (e.action !== undefined) ev.action = clone(e.action);
      privateEvents.push({ afterPublic: publicCount, event: ev });
    }
  }

  let stepOverride = null;
  if (!holding && s.step?.kind === 'choose' && s.step.why === 'shoot' && s.step.seat === me) {
    stepOverride = { kind: 'choose', why: 'shoot', seat: me };
  }

  const canActNow = isHuman(s, me);
  let myTurn = null;
  if (canActNow) {
    if (myNightActing) {
      myTurn = { kind: 'night', why: liveNightStep };
    } else if (!holding && s.phase === 'day' && s.step?.kind === 'vote' && s.step.order.includes(me) && !s.voted.includes(me)) {
      myTurn = { kind: 'vote', why: s.step.why, cands: [...s.step.cands] };
    } else if (!holding && s.phase === 'day' && s.step?.kind === 'run' && s.step.order.includes(me) && !(me in (sec.runs ?? {}))) {
      myTurn = { kind: 'run', why: s.step.why };
    } else if (!holding && s.phase === 'day' && act?.seat === me && (act.kind === 'speak' || act.kind === 'choose')) {
      myTurn = { kind: act.kind, why: act.why };
    }
  }
  if (myTurn && turnUntil !== undefined) {
    myTurn.until = turnUntil;
  }

  const myRow = s.table.seats.find((row) => row.seatId === me);

  // Witch potions while holding night before witch window opens must reflect pre-witch state.
  let witchPotions = null;
  if (myRole === 'witch' && sec.potions) {
    if (holding && !witchUnlocked && doneNight) {
      witchPotions = {
        save: Boolean(sec.potions.save || doneNight.saved),
        poison: Boolean(sec.potions.poison || doneNight.poison),
      };
    } else {
      witchPotions = { ...sec.potions };
    }
  }

  return {
    viewer: me,
    role: myRole,
    roles,
    takeover: isAiTakenOver(s, me) ? [me] : [],
    night: holding || s.phase === 'night' ? { step: myNightActing || myWolfNight ? liveNightStep : null } : null,
    stepOverride,
    myTurn,
    lastTimeout: lastTimeout ? { ...lastTimeout } : null,
    myIsHuman: myRow ? Boolean(myRow.isHuman) : isHuman(s, me),
    myChannels: myRow ? [...myRow.channels] : ['public'],
    privateEvents,
    secret: {
      pending: myNightActing ? [me] : [],
      picks: myWolfNight ? { ...sec.picks } : {},
      packRound: myWolfNight ? sec.packRound : 0,
      kill: witchVictimVisible ? (doneNight ? doneNight.kill : sec.kill) : null,
      saved: myRole === 'witch' && witchUnlocked ? (doneNight ? Boolean(doneNight.saved) : Boolean(sec.saved)) : false,
      poisoned: myRole === 'witch' && witchUnlocked ? (doneNight ? (doneNight.poison ?? null) : sec.poisoned) : null,
      guarded: myRole === 'guard' && guardUnlocked ? (doneNight ? (doneNight.guard ?? null) : sec.guarded) : null,
      lastGuard: myRole === 'guard' ? (doneNight ? holdNight.lastGuard : sec.lastGuard) : null,
      potions: witchPotions,
      checks: myRole === 'seer' && Array.isArray(sec.checks)
        ? sec.checks
          .filter((c) => c.seer === me && (!holding || seerUnlocked || c.night < nightDay))
          .map((c) => ({ ...c }))
        : [],
      votes: !holding && sec.votes?.[me] ? { [me]: { target: sec.votes[me].target } } : {},
      runs: !holding && sec.runs && me in sec.runs ? { [me]: sec.runs[me] } : {},
    },
  };
}

/**
 * Reconstructs the exact `seatView(s, seatId)` object synchronously from `<prefix>.public`
 * and `<prefix>.seat.<selfId>` (or `priv = null` for spectators).
 */
export function assembleSeatView(pub, priv = null) {
  if (!pub) return null;
  const me = priv?.viewer ?? null;
  const over = pub.phase === 'end';

  // Interleave public and private events in original order, then renumber contiguously per viewer.
  const pubEvents = pub.table.events;
  const privList = priv?.privateEvents ?? [];
  const mergedRaw = [];
  let pi = 0;
  for (let i = 0; i <= pubEvents.length; i++) {
    while (pi < privList.length && privList[pi].afterPublic === i) {
      mergedRaw.push(privList[pi].event);
      pi += 1;
    }
    if (i < pubEvents.length) mergedRaw.push(pubEvents[i]);
  }
  while (pi < privList.length) {
    mergedRaw.push(privList[pi].event);
    pi += 1;
  }
  if (over && Array.isArray(pub.thoughts)) {
    for (const th of pub.thoughts) mergedRaw.push(th);
  }

  const seqOffset = pub.table.evictedThroughSeq ? 1 : 0;
  const viewEvents = mergedRaw.map((e, idx) => stripEvent(e, seqOffset + idx + 1));

  const step = priv?.stepOverride
    ? clone(priv.stepOverride)
    : pub.step ? clone(pub.step) : null;

  const { deathSeqBySeat, badgeViewSeqs, countedOpenSeqs, voteResultSeqs, openVoteSeq } =
    deriveSeqMetadata(viewEvents, pub.seats, step);
  if (step?.kind === 'vote') step.open = openVoteSeq;

  const badges = pub.badges.map((b, i) => {
    const idx = badgeViewSeqs.length - pub.badges.length + i;
    return { ...b, seq: idx >= 0 ? badgeViewSeqs[idx] : 0 };
  });
  const votes = pub.votes.map((v, i) => {
    const rIdx = voteResultSeqs.length - pub.votes.length + i;
    const oIdx = countedOpenSeqs.length - pub.votes.length + i;
    return {
      ...v,
      open: oIdx >= 0 ? countedOpenSeqs[oIdx] : 0,
      seq: rIdx >= 0 ? voteResultSeqs[rIdx] : 0,
      ballots: v.ballots.map((b) => [...b]),
    };
  });

  const roles = over && pub.revealed
    ? { ...pub.revealed }
    : { ...(priv?.roles ?? {}) };

  const sec = priv?.secret ?? {
    pending: [],
    picks: {},
    packRound: 0,
    kill: null,
    saved: false,
    poisoned: null,
    guarded: null,
    lastGuard: null,
    potions: null,
    checks: [],
    votes: {},
    runs: {},
  };

  return {
    phase: pub.phase,
    match: pub.match,
    day: pub.day,
    lang: pub.lang,
    n: pub.n,
    level: pub.level,
    human: me,
    viewer: me,
    role: priv?.role ?? null,
    humans: [...pub.humans],
    takeover: priv ? [...priv.takeover] : [],
    seats: [...pub.seats],
    cast: { ...pub.cast },
    ...(pub.seatNames ? { seatNames: { ...pub.seatNames } } : {}),
    ...(pub.pack ? { pack: clone(pub.pack) } : {}),
    ...(pub.idle !== undefined ? { idle: projectIdlePublic(pub.idle) } : {}),
    ...(pub.ai !== undefined ? { ai: { ...pub.ai } } : {}),
    night: pub.phase === 'night' ? (priv?.night ? { ...priv.night } : { step: null }) : null,
    step,
    myTurn: priv?.myTurn ? clone(priv.myTurn) : null,
    ...(priv?.lastTimeout ? { lastTimeout: { ...priv.lastTimeout } } : {}),
    out: [...pub.out],
    voted: [...pub.voted],
    deaths: pub.deaths.map((d) => ({ ...d, seq: deathSeqBySeat.get(d.seat) ?? 0 })),
    sheriff: pub.sheriff,
    badgeLost: Boolean(pub.badgeLost),
    badges,
    campaign: pub.campaign ? { cands: [...pub.campaign.cands] } : null,
    lastNight: [...pub.lastNight],
    votes,
    winner: pub.winner,
    revealed: pub.revealed ? { ...pub.revealed } : null,
    log: pub.log ? pub.log.map((x) => ({ ...x, check: x.check ? { ...x.check } : null, died: [...x.died] })) : null,
    table: {
      runId: pub.table.runId,
      activeSeat: null,
      evictedThroughSeq: pub.table.evictedThroughSeq,
      seats: pub.table.seats.map((row) => ({
        seatId: row.seatId,
        isHuman: me && row.seatId === me ? priv.myIsHuman : row.isHuman,
        label: row.label,
        alive: row.alive,
        eliminatedAtSeq: row.alive ? null : (deathSeqBySeat.get(row.seatId) ?? 0),
        channels: me && row.seatId === me ? [...priv.myChannels] : ['public'],
      })),
      events: viewEvents,
    },
    secret: {
      roles,
      pending: [...sec.pending],
      picks: { ...sec.picks },
      packRound: sec.packRound,
      kill: sec.kill,
      saved: Boolean(sec.saved),
      poisoned: sec.poisoned,
      guarded: sec.guarded,
      lastGuard: sec.lastGuard,
      potions: sec.potions ? { ...sec.potions } : null,
      checks: sec.checks.map((c) => ({ ...c })),
      votes: clone(sec.votes),
      runs: { ...sec.runs },
      dawn: [],
      shot: null,
      log: [],
    },
  };
}

/** Deterministic legal timeout default for a human seat (identical across lead failover). */
function defaultHumanCommand(s, seat) {
  const a = current(s);
  const alive = aliveIds(s);
  const turn = s.table.nextSeq;

  if (s.phase === 'night') {
    const step = s.night?.step;
    if (step === 'wolves') {
      const prey = alive.filter((id) => !isWolf(s.secret.roles[id]));
      return { cmd: 'night_choice', args: { seat, use: 'kill', target: prey[s.day % prey.length] } };
    }
    if (step === 'seer') {
      const seen = new Set(s.secret.checks.map((c) => c.target));
      const open = alive.filter((id) => id !== seat && !seen.has(id));
      const pick = open.length ? open : alive.filter((id) => id !== seat);
      return { cmd: 'night_choice', args: { seat, use: 'check', target: pick[turn % pick.length] } };
    }
    return { cmd: 'night_choice', args: { seat, use: 'pass', target: null } };
  }

  if (s.phase === 'day' && s.step?.kind === 'run') {
    return { cmd: 'run', args: { seat, join: false } };
  }
  if (s.phase === 'day' && s.step?.kind === 'vote') {
    return { cmd: 'vote', args: { seat, target: null } };
  }
  if (a?.kind === 'speak' && a.seat === seat) {
    return { cmd: 'speak', args: { seat, text: '' } };
  }
  if (a?.kind === 'choose' && a.seat === seat) {
    if (a.why === 'direction') return { cmd: 'choose', args: { seat, target: null, dir: 1 } };
    if (a.why === 'claw') {
      const opts = chooseOptions(s, seat, 'claw');
      const prey = opts.filter((id) => !isWolf(s.secret.roles[id]));
      const list = prey.length ? prey : opts;
      return { cmd: 'choose', args: { seat, target: list[turn % list.length] ?? null } };
    }
    return { cmd: 'choose', args: { seat, target: null } };
  }
  return null;
}

/**
 * Deterministic idempotency key for an AI turn — identical across lead failover, concurrent
 * human votes/runs, wolf signals, and other seats' takeovers. Includes `g<matchSeq>` so a
 * second match in the same room never reuses an earlier match's AI answer.
 */
export function aiStepKey(s, a, matchSeq = null) {
  // Night steps are already uniquely identified by (runId, 'night', day, step, packRound, seat),
  // so omitting turnId keeps parallel prefetched night steps identical to live sequential steps
  // and stable across lead failover. Only `wolves` carries `packRound` so non-wolf roles
  // (e.g. `seer` prefetched before wolves finish) keep the exact same step key when their turn arrives.
  const isNight = s.phase === 'night' && a.kind === 'night';
  const turnPart = isNight ? 0 : (s.turnId ?? 0);
  const packRoundPart = isNight && (a.why === 'wolves' || s.night?.step === 'wolves')
    ? (s.secret?.packRound ?? 0)
    : 0;
  const parts = [
    ...(matchSeq != null ? [`g${matchSeq}`] : []),
    s.table?.runId ?? s.match,
    s.phase,
    s.day,
    turnPart,
    a.kind,
    a.why ?? '',
    s.night?.step ?? '',
    packRoundPart,
    a.seat,
  ];
  return parts.join(':');
}

function dayStepKey(s) {
  if (s.phase !== 'day' || !s.step) return null;
  return [
    s.match,
    s.day,
    s.step.kind,
    s.step.why ?? '',
    s.step.seat ?? '',
    s.step.open ?? 0,
    s.step.kind === 'speak' ? (s.step.at ?? 0) : 0,
  ].join(':');
}

/**
 * Real-model `aiDriver` factory for `createWolfRoom({ aiDriver })`.
 * Inside a room (`sdk.room`), drives each AI seat strictly via `sdk.room.ai.run` (`room-ai.md`):
 * - Uses `step: req.key` (invariant to other players' actions & lead failover).
 * - Uses `retry: 'repair-<n>'` on the SAME `step` for tool-validation repairs (never mutates `step`).
 * - Always passes `to: 'lead'` so hidden roles, night picks, and `privateNote`/`privateReason`
 *   never leak via `running()`, `room:ai`, or room messages.
 * - Uses variable mode (`channels: false`) in rooms; falls back cleanly to `autoMove` when
 *   `roomAi` is unsupported (`fallbackOnUnsupported`) or repair retries hit `LIMIT_REACHED`.
 */
export function createModelAiDriver({
  sdk,
  table,
  maxRepairs = 2,
  fallbackOnUnsupported = true,
  fallbackOnError = false,
  onError = null,
} = {}) {
  if (!table || typeof table.attachTable !== 'function') {
    throw new TypeError('createModelAiDriver requires { table } (multi-context-table module)');
  }
  const def = makeWolf(table);
  const appendChunk = table.CHANNEL_APPEND_MAX ?? 50;
  let channelSync = { runId: null, afterSeq: 0, tail: null };

  const fallbackOf = (req) => req.auto ?? autoMove(req.state);
  const isUnsupported = (errOrRes) => {
    const code = errOrRes?.code ?? errOrRes?.error;
    return code === 'NOT_SUPPORTED' || code === 'CONTEXT_UNAVAILABLE' || code === 'tool_mode_unsupported';
  };
  const makeAbortError = () => {
    const err = new Error('ABORTED');
    err.code = 'ABORTED';
    err.name = 'AbortError';
    return err;
  };

  async function syncChannel(draft) {
    if (!sdk?.channel?.append || !def.channel || !draft.table?.channel) return false;
    if (sdk.capabilities && !sdk.capabilities()?.channels) return false;
    const sameRun = channelSync.runId === draft.table.runId;
    let outbox = def.channel.outbox(draft, sameRun ? channelSync.afterSeq : 0, sameRun ? channelSync.tail : undefined);
    if (!outbox) return false;
    if (!sameRun || outbox.stale) {
      if (typeof sdk.channel.reset === 'function') await sdk.channel.reset();
      outbox = def.channel.outbox(draft, 0);
      channelSync = { runId: draft.table.runId, afterSeq: 0, tail: null };
    }
    for (let i = 0; i < outbox.events.length; i += appendChunk) {
      await sdk.channel.append(outbox.events.slice(i, i + appendChunk));
    }
    channelSync = { runId: draft.table.runId, afterSeq: outbox.through, tail: outbox.tail };
    return true;
  }

  function validateToolCall(draft, stepDef, result) {
    const tc = result?.toolCall;
    const expected = stepDef.tool;
    if (!tc || typeof tc.name !== 'string' || !tc.name.trim()) {
      return { ok: false, spec: { code: 'tool_missing', forced: result?.reasonCode === 'forced_tool_missing' } };
    }
    if (tc.name !== expected) {
      return { ok: false, spec: { code: 'wrong_tool', called: tc.name } };
    }
    if (tc.valid === false) {
      return { ok: false, spec: { code: 'invalid_tool_args', called: tc.name, detail: String(tc.error ?? '') } };
    }
    const cmd = def.commands[expected];
    if (!cmd) return { ok: false, spec: { code: 'wrong_tool', called: tc.name } };
    const reason = cmd.validate?.(clone(draft), clone(tc.args));
    if (reason) {
      return { ok: false, spec: { code: 'command_rejected', called: tc.name, detail: reason } };
    }
    return { ok: true, move: { name: expected, args: clone(tc.args), source: 'model' } };
  }

  const driver = async (req) => {
    const draft = clone(req.state);
    if (draft.table.activeSeat !== req.seat) {
      table.attachTable(draft.table).beginSeatTurn(req.seat);
    }
    const stepName = stepFor(draft, req.seat);
    const stepDef = stepName ? def.steps[stepName] : null;
    const inRoom = Boolean(sdk?.room);
    const useRoomAi = inRoom && Boolean(sdk?.room?.ai?.run && sdk.capabilities?.()?.roomAi === true);
    const useContextRun = !inRoom && Boolean(sdk?.context?.run && (!sdk.capabilities || sdk.capabilities()?.contexts !== false));

    if (!stepDef || (!useRoomAi && !useContextRun)) {
      if (fallbackOnUnsupported) return fallbackOf(req);
      const err = new Error('NOT_SUPPORTED');
      err.code = 'NOT_SUPPORTED';
      throw err;
    }

    let useChannel = false;
    if (!useRoomAi) {
      try {
        useChannel = await syncChannel(draft);
      } catch (err) {
        if (fallbackOnUnsupported && isUnsupported(err)) useChannel = false;
        else if (fallbackOnError) { onError?.(err, req); return fallbackOf(req); }
        else throw err;
      }
    }

    const baseVars = stepDef.vars(draft, {}, { channels: useChannel });
    const row = draft.table.seats.find((r) => r.seatId === req.seat);
    const instance = row?.instanceKey ?? undefined;
    const attempts = 1 + Math.max(0, Math.min(3, Math.trunc(maxRepairs)));
    const baseRetry = useRoomAi && typeof req.baseRetry === 'string' && req.baseRetry ? req.baseRetry : null;
    const startAttempt = useRoomAi && Number.isInteger(req.resumeAttempt) && req.resumeAttempt > 0 && req.resumeAttempt < attempts
      ? req.resumeAttempt
      : 0;
    let repairText = startAttempt > 0 && typeof req.resumeRepairText === 'string' ? req.resumeRepairText : null;

    for (let attempt = startAttempt; attempt < attempts; attempt++) {
      if (req.signal?.aborted) throw makeAbortError();
      const vars = repairText ? { ...baseVars, hgRepair: repairText } : baseVars;
      let res;
      try {
        if (useRoomAi) {
          const retryTag = attempt > 0
            ? (baseRetry ? `${baseRetry}-r${attempt}` : `repair-${attempt}`)
            : baseRetry;
          res = await sdk.room.ai.run(stepDef.context, clone(vars), {
            step: req.key,
            ...(retryTag ? { retry: retryTag } : {}),
            to: 'lead',
            ...(instance ? { instance } : {}),
            tool: stepDef.tool,
            ...(req.signal ? { signal: req.signal } : {}),
          });
        } else {
          const idempotencyKey = attempt === 0 ? req.key : `${req.key}:r${attempt}`;
          res = await sdk.context.run(stepDef.context, clone(vars), {
            tool: stepDef.tool,
            ...(instance ? { instance } : {}),
            idempotencyKey,
            ...(req.signal ? { signal: req.signal } : {}),
            ...(req.takeover ? { takeover: true } : {}),
          });
        }
      } catch (err) {
        if (req.signal?.aborted || err?.name === 'AbortError' || err?.code === 'ABORTED') throw err;
        if (useRoomAi && err?.code === 'LIMIT_REACHED' && (attempt > 0 || err?.data?.reason === 'retries')) {
          // Auto-retry cap reached: keep match moving with deterministic legal fallback.
          return fallbackOf(req);
        }
        if (fallbackOnUnsupported && isUnsupported(err)) return fallbackOf(req);
        onError?.(err, req);
        if (fallbackOnError) return fallbackOf(req);
        throw err;
      }

      const checkedEarly = res && typeof res === 'object' ? validateToolCall(draft, stepDef, res) : { ok: false };
      if (checkedEarly.ok) return checkedEarly.move;

      if (req.signal?.aborted) throw makeAbortError();

      if (useRoomAi) {
        if (res?.status === 'stopped') {
          const err = new Error(String(res.reason || res.reasonCode || 'AI_STOPPED'));
          err.code = res.reasonCode || 'AI_STOPPED';
          err.aiStopped = true;
          err.stoppedStep = req.key;
          onError?.(err, req);
          if (fallbackOnError) return fallbackOf(req);
          throw err;
        }
        if (res?.status === 'failed') {
          const err = new Error(String(res.reason || res.reasonCode || 'AI_FAILED'));
          err.code = res.reasonCode || 'AI_FAILED';
          err.aiStatusFailed = true;
          err.failedStep = req.key;
          err.failedAttempt = attempt;
          err.failedRepairText = attempt > 0 ? repairText : null;
          onError?.(err, req);
          if (fallbackOnError) return fallbackOf(req);
          throw err;
        }
      } else if (res && (res.status === 'admission_denied' || res.error || res.code)) {
        if (fallbackOnUnsupported && isUnsupported(res)) return fallbackOf(req);
        const err = new Error(String(res.error || res.code || 'AI call failed'));
        err.code = res.code || res.error || 'AI_ERROR';
        onError?.(err, req);
        if (fallbackOnError) return fallbackOf(req);
        throw err;
      }

      const checked = checkedEarly;
      if (useRoomAi) {
        const status = typeof res?.status === 'string' ? res.status : '';
        const noUsableContent = !res?.toolCall && !(typeof res?.text === 'string' && res.text.trim());
        if (status === 'interrupted' || noUsableContent) {
          // Interrupted or empty response: never auto-retry or silently
          // fall back — let the player press "Retry" which advances to a fresh retry tag.
          const err = new Error(String(res?.reason || res?.reasonCode || status || 'AI_INTERRUPTED'));
          err.code = res?.reasonCode || (status === 'interrupted' ? 'AI_INTERRUPTED' : 'AI_EMPTY');
          err.aiStopped = true;
          err.stoppedStep = req.key;
          onError?.(err, req);
          if (fallbackOnError) return fallbackOf(req);
          throw err;
        }
      }
      repairText = repairLine(stepDef.tool, checked.spec);
    }

    return fallbackOf(req);
  };

  driver.reset = () => {
    channelSync = { runId: null, afterSeq: 0, tail: null };
  };
  return driver;
}

/**
 * Creates a headless Wolf6 multiplayer controller bound to one participant's `sdk`.
 */
export function createWolfRoom(options = {}) {
  const {
    sdk,
    table,
    seats = null,
    turns = null,
    aiDriver = null,
    keyPrefix = DEFAULT_KEY_PREFIX,
    nightTiming = DEFAULT_NIGHT_TIMING,
    aiStepTimeoutMs = 0,
    dealMs = 0,
    dayStepMs = null,
    idlePromptMs = DEFAULT_IDLE_PROMPT_MS,
    maxAiTransientErrors = 3,
    now: nowFn,
    schedule = (fn, ms) => setTimeout(fn, ms),
    cancelSchedule = (h) => clearTimeout(h),
    onAfterStateWrite = null,
    autoDriveAi = true,
  } = options;

  if (!sdk || !sdk.room || typeof sdk.on !== 'function') {
    throw new TypeError('createWolfRoom requires { sdk: { room, on } }');
  }
  if (!table || typeof table.attachTable !== 'function') {
    throw new TypeError('createWolfRoom requires { table } (multi-context-table module)');
  }
  if (idlePromptMs !== null && idlePromptMs !== false && (!Number.isFinite(idlePromptMs) || idlePromptMs < 0)) {
    throw new TypeError('idlePromptMs must be null, false, or a non-negative finite number');
  }
  const idleEnabled = idlePromptMs !== null && idlePromptMs !== false;
  const idlePromptDurationMs = idleEnabled ? Math.round(idlePromptMs) : 0;
  const dayAiStepTimeoutMs = typeof aiStepTimeoutMs === 'number' && Number.isFinite(aiStepTimeoutMs) && aiStepTimeoutMs > 0
    ? Math.round(aiStepTimeoutMs)
    : 0;
  const nightAiStepTimeoutMs = nightTiming === DEFAULT_NIGHT_TIMING
    ? DEFAULT_NIGHT_TIMING.aiStepTimeoutMs
    : (typeof nightTiming?.aiStepTimeoutMs === 'number' && Number.isFinite(nightTiming.aiStepTimeoutMs) && nightTiming.aiStepTimeoutMs > 0
      ? Math.round(nightTiming.aiStepTimeoutMs)
      : 0);
  const nightAiBudgetMs = nightTiming === DEFAULT_NIGHT_TIMING
    ? DEFAULT_NIGHT_TIMING.nightAiBudgetMs
    : (typeof nightTiming?.nightAiBudgetMs === 'number' && Number.isFinite(nightTiming.nightAiBudgetMs) && nightTiming.nightAiBudgetMs > 0
      ? Math.round(nightTiming.nightAiBudgetMs)
      : 0);

  const prefix = assertPrefix(keyPrefix);
  const { room } = sdk;
  const def = makeWolf(table);
  const stateKey = `${prefix}.state`;
  const pubTrackerKey = `${prefix}.pub`;
  const publicKey = `${prefix}.public`;
  const seatKeyOf = (memberId) => `${prefix}.seat.${memberId}`;
  const getNow = () => (typeof nowFn === 'function' ? nowFn() : typeof room.now === 'function' ? room.now() : Date.now());

  let disposed = false;
  let ended = false;
  let running = false;
  let again = false;
  let messagesDirty = true;
  let pendingCallbacks = [];
  let timerHandle = null;
  let timerAt = null;
  let aiInFlight = null;
  let timedOutNightStepKey = null;
  const nightPrefetch = new Map();
  let pendingAiStatus = null;
  let pendingManualRetry = false;
  let pendingAiWake = false;
  let consecutiveAiErrors = 0;
  let lastLeadPaused = false;
  let pumpErrorCount = 0;
  let writingStateDepth = 0;
  const listeners = new Set();

  const safeInfo = () => { try { return room.info(); } catch { return null; } };
  const safeMembers = () => { try { return room.members(); } catch { return []; } };
  const safeLead = () => { try { return room.lead.get(); } catch { return { id: null, term: 0, self: false }; } };
  const safeGet = (k) => { try { return room.data.get(k); } catch { return undefined; } };
  const safeVer = (k) => { try { return room.data.version(k); } catch { return null; } };
  const hasRoomAi = () => Boolean(typeof room.ai?.status === 'function' && sdk.capabilities?.()?.roomAi === true);

  function clearTimer() {
    if (timerHandle !== null) {
      try { cancelSchedule(timerHandle); } catch { /* ignore */ }
      timerHandle = null;
      timerAt = null;
    }
  }

  function armTimer(at) {
    if (disposed || ended || at === null || !safeLead().self) {
      clearTimer();
      return;
    }
    if (timerAt === at && timerHandle !== null) return;
    clearTimer();
    const delay = Math.max(0, at - getNow());
    timerAt = at;
    timerHandle = schedule(() => {
      timerHandle = null;
      timerAt = null;
      if (!disposed && !ended) void pump();
    }, delay);
    timerHandle?.unref?.();
  }

  function emitView() {
    if (disposed || listeners.size === 0) return;
    const v = view();
    for (const fn of [...listeners]) {
      try { fn(v); } catch { /* listener errors never break sync */ }
    }
  }

  /** Applies a `rules.mjs` command on `doc` in-place, updating `doc.rng` deterministically. */
  function runCmd(doc, cmdName, args) {
    const command = def.commands[cmdName];
    if (!command) return { ok: false, error: `Unknown command ${cmdName}` };
    const draft = clone(doc.state);
    const reason = command.validate?.(clone(draft), clone(args));
    if (reason) return { ok: false, error: reason };
    const rng = makeRng(doc.rng);
    command.apply(draft, clone(args), { rng });
    doc.state = draft;
    doc.rng = rng.state();
    doc.rev += 1;
    return { ok: true };
  }

  function unlockedStepsAt(np, now) {
    const set = new Set();
    if (!np) return set;
    for (const st of np.steps) {
      if (now >= np.windows[st].startAt) set.add(st);
    }
    return set;
  }

  function ensureIdleState(doc) {
    if (!doc.idle || typeof doc.idle !== 'object') {
      doc.idle = {
        status: 'active',
        lastTrackedDay: 0,
        hadHumanSinceLastDay: false,
        promptDeadlineAt: null,
        pausedAt: null,
        pausedDayRemainingMs: null,
      };
    }
    return doc.idle;
  }

  function ensureAiState(doc) {
    if (!doc.ai || typeof doc.ai !== 'object') {
      doc.ai = {
        status: 'ready',
        errorCount: 0,
        errorStep: null,
        stepFailCount: 0,
        autoRetriedStep: null,
        autoRetryAttempt: 0,
        autoRetryRepairText: null,
        retrySeq: 0,
        retryStep: null,
        activeRetry: null,
        stoppedStep: null,
      };
    }
    if (!AI_STATUSES.has(doc.ai.status)) doc.ai.status = 'ready';
    if (!Number.isFinite(doc.ai.errorCount) || doc.ai.errorCount < 0) doc.ai.errorCount = 0;
    if (typeof doc.ai.errorStep !== 'string') doc.ai.errorStep = null;
    if (!Number.isInteger(doc.ai.stepFailCount) || doc.ai.stepFailCount < 0) doc.ai.stepFailCount = 0;
    if (typeof doc.ai.autoRetriedStep !== 'string') doc.ai.autoRetriedStep = null;
    if (!Number.isInteger(doc.ai.autoRetryAttempt) || doc.ai.autoRetryAttempt < 0) doc.ai.autoRetryAttempt = 0;
    if (typeof doc.ai.autoRetryRepairText !== 'string') doc.ai.autoRetryRepairText = null;
    if (!Number.isInteger(doc.ai.retrySeq) || doc.ai.retrySeq < 0) doc.ai.retrySeq = 0;
    if (typeof doc.ai.retryStep !== 'string') doc.ai.retryStep = null;
    if (typeof doc.ai.activeRetry !== 'string') doc.ai.activeRetry = null;
    if (typeof doc.ai.stoppedStep !== 'string') doc.ai.stoppedStep = null;
    return doc.ai;
  }

  function recordDaytimeAiError(doc, stepKey) {
    const aiState = ensureAiState(doc);
    if (stepKey && aiState.errorStep === stepKey) {
      aiState.stepFailCount += 1;
    } else {
      aiState.errorStep = stepKey || null;
      aiState.stepFailCount = 1;
    }
    aiState.status = 'error';
    aiState.errorCount = 0;
    consecutiveAiErrors = 0;
    return aiState;
  }

  function recordHumanTimeout(doc, seat, prevPhase, prevStep, fallback) {
    doc.timeoutSeq = (doc.timeoutSeq ?? 0) + 1;
    if (!doc.seatTimeouts || typeof doc.seatTimeouts !== 'object') doc.seatTimeouts = {};
    doc.seatTimeouts[seat] = {
      seq: doc.timeoutSeq,
      day: doc.state.day,
      phase: prevPhase,
      step: prevStep,
      use: fallback?.args?.use ?? null,
    };
  }

  function isAiBlocked(doc) {
    return AI_BLOCKING_STATUSES.has(ensureAiState(doc).status);
  }

  function isAllHumanTable(s) {
    return Boolean(s && Array.isArray(s.seats) && s.seats.length > 0 && humansOf(s).length >= s.seats.length);
  }

  function clearNightPrefetches(abortReason = null) {
    for (const entry of nightPrefetch.values()) {
      if (entry.timer !== null) {
        try { cancelSchedule(entry.timer); } catch { /* ignore */ }
        entry.timer = null;
      }
      if (abortReason && !entry.settled && !entry.controller.signal.aborted) {
        entry.reason = abortReason;
        try { entry.controller.abort(abortReason); } catch { /* ignore */ }
      }
    }
    nightPrefetch.clear();
  }

  function abortInFlightAi(reason) {
    const active = aiInFlight;
    if (!active) return false;
    if (active.nightTimer !== null) {
      try { cancelSchedule(active.nightTimer); } catch { /* ignore */ }
      active.nightTimer = null;
    }
    if (!active.reason) active.reason = reason;
    if (!active.controller.signal.aborted) {
      try { active.controller.abort(reason); } catch { /* ignore */ }
    }
    return true;
  }

  function isSeatOwnerOnline(doc, seatId) {
    const memberId = doc?.seatMembers?.[seatId];
    if (!memberId) return false;
    if (seats && typeof seats.leadState === 'function') {
      const ls = seats.leadState();
      const seat = lobbySeatOfMember(ls, memberId);
      if (seat) {
        return Boolean(seat.pendingReturn || (!seat.takeover && seat.control === 'human'));
      }
    }
    const member = safeMembers().find((m) => m.id === memberId);
    return Boolean(member && !member.spectator && member.presence === 'online');
  }

  function abortInFlightForReturningHuman() {
    const raw = safeGet(stateKey);
    if (!raw) return;
    if (aiInFlight && aiInFlight.isTakeover && isSeatOwnerOnline(raw, aiInFlight.seat)) {
      abortInFlightAi('handback');
    }
    for (const [k, entry] of [...nightPrefetch.entries()]) {
      if (entry.isTakeover && isSeatOwnerOnline(raw, entry.seat)) {
        if (entry.timer !== null) {
          try { cancelSchedule(entry.timer); } catch { /* ignore */ }
          entry.timer = null;
        }
        if (!entry.settled && !entry.controller.signal.aborted) {
          entry.reason = 'handback';
          try { entry.controller.abort('handback'); } catch { /* ignore */ }
        }
        nightPrefetch.delete(k);
      }
    }
  }

  function isIdleHeld(doc) {
    const st = doc.idle?.status;
    return st === 'prompting' || st === 'paused';
  }

  /** Evaluates day-to-day human activity once a day becomes publicly live (never during night hold). */
  function evaluateDayIdleTransition(doc, now) {
    const idle = ensureIdleState(doc);
    const s = doc.state;
    if (s.phase === 'lobby' || s.phase === 'end') {
      if (idle.status !== 'active' || idle.promptDeadlineAt !== null || idle.pausedAt !== null || idle.pausedDayRemainingMs !== null) {
        idle.status = 'active';
        idle.promptDeadlineAt = null;
        idle.pausedAt = null;
        idle.pausedDayRemainingMs = null;
        return true;
      }
      return false;
    }
    if (!idleEnabled) return false;
    if (s.phase !== 'day' || doc.nightPlan) return false;
    if (isAiBlocked(doc)) return false;

    const day = Number(s.day) || 0;
    if (day <= 0) return false;
    if (idle.lastTrackedDay === 0) {
      idle.lastTrackedDay = day;
      idle.hadHumanSinceLastDay = false;
      return true;
    }
    if (day > idle.lastTrackedDay) {
      idle.lastTrackedDay = day;
      if (idle.hadHumanSinceLastDay) {
        idle.hadHumanSinceLastDay = false;
        return true;
      }
      if (idlePromptDurationMs > 0) {
        idle.status = 'prompting';
        idle.promptDeadlineAt = now + idlePromptDurationMs;
        idle.pausedAt = null;
      } else {
        idle.status = 'paused';
        idle.promptDeadlineAt = null;
        idle.pausedAt = now;
      }
      if (doc.dayDeadlineAt !== null) {
        idle.pausedDayRemainingMs = Math.max(0, doc.dayDeadlineAt - now);
        doc.dayDeadlineAt = null;
      }
      return true;
    }
    return false;
  }

  /** Clears idle prompt/pause and optionally marks human activity for the active day->day window. */
  function applyIdleResume(doc, now, { markActivity = false } = {}) {
    const idle = ensureIdleState(doc);
    const s = doc.state;
    if (s.phase === 'lobby' || s.phase === 'end') return false;
    let changed = false;
    if (idle.status === 'prompting' || idle.status === 'paused') {
      idle.status = 'active';
      idle.promptDeadlineAt = null;
      idle.pausedAt = null;
      if (idle.pausedDayRemainingMs !== null) {
        doc.dayDeadlineAt = now + idle.pausedDayRemainingMs;
        idle.pausedDayRemainingMs = null;
      } else {
        doc.dayStepKey = null;
        maybeUpdateDayDeadline(doc, now);
      }
      changed = true;
    }
    if (markActivity && !idle.hadHumanSinceLastDay) {
      idle.hadHumanSinceLastDay = true;
      changed = true;
    }
    return changed;
  }

  /** Computes the next wall-clock timestamp when the lead must wake up for night/day/idle deadlines. */
  function nextWakeAt(doc, now) {
    const idle = ensureIdleState(doc);
    if (idle.status === 'paused') return null;
    if (idle.status === 'prompting') return idle.promptDeadlineAt;
    const s = doc.state;
    const np = doc.nightPlan;
    if (np) {
      if (now >= np.dawnAt) return now;
      if (s.phase !== 'night' || s.day !== np.day) return np.dawnAt;
      const a = current(s);
      if (!a) return np.dawnAt;
      if (a.kind === 'night') {
        const win = np.windows[s.night.step];
        if (!win) return np.dawnAt;
        if (now < win.startAt) return win.startAt;
        if (isHuman(s, a.seat) || isAiBlocked(doc)) {
          return nightStepDeadline(doc, s.night.step, a);
        }
      } else if (a.kind === 'choose' && isAiBlocked(doc)) {
        return nightStepDeadline(doc, s.night?.step, a);
      }
      return np.dawnAt;
    }
    if (doc.dayDeadlineAt !== null && s.phase === 'day' && s.step) {
      const a = current(s);
      if (a && !isHuman(s, a.seat) && isAiBlocked(doc)) return null;
      return doc.dayDeadlineAt;
    }
    return null;
  }

  /** Fixed deadline for the currently active seat in a night step (never exceeds step endAt/dawnAt). */
  function nightStepDeadline(doc, step, action = null) {
    const np = doc.nightPlan;
    if (!np) return null;
    if (action?.kind === 'choose') {
      return (step && np.windows[step]?.endAt) ?? np.dawnAt;
    }
    const win = np.windows[step];
    if (!win) return np.dawnAt;
    if (step !== 'wolves') return win.endAt;
    const s = doc.state;
    const round = s.secret.packRound || 1;
    const roundEnd = round <= 1 ? win.round1EndAt : win.endAt;
    const rem = Math.max(1, s.secret.pending.length);
    const perSlot = Math.floor(win.roundMs / Math.max(1, win.wolfCount));
    const slotDeadline = roundEnd - (rem - 1) * perSlot;
    return Math.min(roundEnd, Math.max(win.startAt, slotDeadline));
  }
  const humanNightDeadline = (doc, step) => nightStepDeadline(doc, step);

  const isSizeLimitError = (err) => err?.code === 'LIMIT_REACHED' || err?.code === 'INVALID_ARGS';
  function stripEndThoughts(doc) {
    const s = doc?.state;
    if (!s?.table?.events?.some((e) => e.kind === 'thought')) return doc;
    return {
      ...doc,
      state: {
        ...s,
        table: {
          ...s.table,
          events: s.table.events.filter((e) => e.kind !== 'thought'),
        },
      },
    };
  }

  /**
   * Write 1: commit `<prefix>.state` first (`ifVersion`).
   * Write 2: recompute all views from `doc` and write ONLY changed keys + `<prefix>.pub`.
   * At match end (`phase === 'end'` with no night hold and no pending forwards), state and
   * views are committed in ONE atomic batch (each entry keeping its own `readers` ACL) so
   * spectators still receive the ending even if the sole seated human lead disconnects right away.
   * If an extreme long match exceeds room value/frame size limits at end (`LIMIT_REACHED` /
   * `INVALID_ARGS`), AI `thought` events are stripped so the ending still publishes.
   */
  async function writeStateThenViews(doc, stateVersion) {
    writingStateDepth += 1;
    try {
      const isEndPublish = doc.state?.phase === 'end' && !doc.nightPlan;
      const atomicEnd = isEndPublish && !(doc.pendingForwards?.length);
      if (atomicEnd) {
        const writeAtomic = async (targetDoc) => {
          const viewChanges = computeViewChanges(targetDoc, getNow(), []);
          const versions = await room.data.write([
            { key: stateKey, value: targetDoc, readers: 'lead', ifVersion: stateVersion },
            ...viewChanges,
          ]);
          return versions.versions[stateKey];
        };
        let committedDoc = doc;
        let nextStateVersion;
        try {
          nextStateVersion = await writeAtomic(doc);
        } catch (err) {
          if (!isSizeLimitError(err)) throw err;
          committedDoc = stripEndThoughts(doc);
          let atomicOk = false;
          if (committedDoc !== doc) {
            try {
              nextStateVersion = await writeAtomic(committedDoc);
              atomicOk = true;
            } catch (err2) {
              if (!isSizeLimitError(err2)) throw err2;
            }
          }
          if (!atomicOk) {
            const versions = await room.data.write([
              { key: stateKey, value: committedDoc, readers: 'lead', ifVersion: stateVersion },
            ]);
            nextStateVersion = versions.versions[stateKey];
            if (!disposed && !ended && room.connection() === 'online' && safeLead().self) {
              await syncViews(committedDoc, getNow(), []);
            }
          }
        }
        if (typeof onAfterStateWrite === 'function') {
          await onAfterStateWrite({ doc: clone(committedDoc), version: nextStateVersion });
        }
        return nextStateVersion;
      }
      let committedDoc = doc;
      let versions;
      try {
        versions = await room.data.write([
          { key: stateKey, value: doc, readers: 'lead', ifVersion: stateVersion },
        ]);
      } catch (err) {
        if (!(isEndPublish && isSizeLimitError(err))) throw err;
        committedDoc = stripEndThoughts(doc);
        if (committedDoc === doc) throw err;
        versions = await room.data.write([
          { key: stateKey, value: committedDoc, readers: 'lead', ifVersion: stateVersion },
        ]);
      }
      const nextStateVersion = versions.versions[stateKey];
      if (typeof onAfterStateWrite === 'function') {
        await onAfterStateWrite({ doc: clone(committedDoc), version: nextStateVersion });
      }
      if (disposed || ended || room.connection() !== 'online' || !safeLead().self) return nextStateVersion;
      const forwarded = await drainPendingForwards(committedDoc);
      if (disposed || ended || room.connection() !== 'online' || !safeLead().self) return nextStateVersion;
      await syncViews(committedDoc, getNow(), forwarded);
      return safeVer(stateKey);
    } finally {
      writingStateDepth = Math.max(0, writingStateDepth - 1);
    }
  }

  /** Purely computes changed view entries (`public`, per-seat slices, and `<prefix>.pub`) for `doc`. */
  function computeViewChanges(doc, now, newlyForwarded = []) {
    const s = doc.state;
    const holding = Boolean(doc.nightPlan && now < doc.nightPlan.dawnAt);
    const holdNight = holding ? doc.nightPlan : null;
    const unlockedSteps = holding ? unlockedStepsAt(doc.nightPlan, now) : null;

    const desiredPublic = buildPublicSlice(s, holdNight, ensureIdleState(doc), ensureAiState(doc), doc.seatNames ?? null);
    const publicHash = jsonHash(desiredPublic);

    const prevTracker = safeGet(pubTrackerKey) ?? { publicHash: null, seatHashes: {}, forwardedSeqs: [] };
    const changes = [];
    const nextSeatHashes = { ...(prevTracker.seatHashes ?? {}) };
    const prevForwarded = Array.isArray(prevTracker.forwardedSeqs) ? prevTracker.forwardedSeqs : [];
    const mergedForwarded = newlyForwarded.length
      ? [...new Set([...prevForwarded, ...newlyForwarded])].slice(-500)
      : prevForwarded;
    const forwardedChanged = mergedForwarded.length !== prevForwarded.length;

    if (prevTracker.publicHash !== publicHash) {
      changes.push({ key: publicKey, value: desiredPublic, readers: 'everyone' });
    }

    const activeMemberIds = new Set();
    const nightTurnUntil = holding && s.phase === 'night' && s.day === doc.nightPlan.day && s.night?.step && unlockedSteps.has(s.night.step)
      ? humanNightDeadline(doc, s.night.step)
      : null;
    const dayTurnUntil = !holding && s.phase === 'day' && s.step && doc.dayDeadlineAt !== null
      ? doc.dayDeadlineAt
      : null;
    const turnUntil = holding ? nightTurnUntil : dayTurnUntil;

    for (const seatId of s.seats) {
      const memberId = doc.seatMembers[seatId];
      if (!memberId) continue;
      activeMemberIds.add(memberId);
      const lastTimeout = doc.seatTimeouts?.[seatId] ?? null;
      const slice = buildSeatSlice(s, seatId, { holdNight, unlockedSteps, turnUntil, lastTimeout });
      const hash = jsonHash(slice);
      if (prevTracker.seatHashes?.[memberId] !== hash) {
        changes.push({ key: seatKeyOf(memberId), value: slice, readers: [memberId] });
        nextSeatHashes[memberId] = hash;
      }
    }

    // Remove stale seat keys if a previous match had different members.
    for (const oldMemberId of Object.keys(nextSeatHashes)) {
      if (!activeMemberIds.has(oldMemberId)) {
        changes.push({ key: seatKeyOf(oldMemberId), remove: true });
        delete nextSeatHashes[oldMemberId];
      }
    }

    if (changes.length === 0 && !forwardedChanged) return [];

    const nextTracker = { publicHash, seatHashes: nextSeatHashes, forwardedSeqs: mergedForwarded };
    changes.push({
      key: pubTrackerKey,
      value: nextTracker,
      readers: 'lead',
      ifVersion: safeVer(pubTrackerKey),
    });
    return changes;
  }

  /** Recomputes views from `doc` and publishes ONLY keys whose content hash differs from `<prefix>.pub`. */
  async function syncViews(doc, now, newlyForwarded = []) {
    if (room.connection() !== 'online' || !safeLead().self) return false;
    const changes = computeViewChanges(doc, now, newlyForwarded);
    if (changes.length === 0) return false;
    try {
      await room.data.write(changes);
    } catch (err) {
      if (!(doc.state?.phase === 'end' && !doc.nightPlan && isSizeLimitError(err))) throw err;
      const trimmedDoc = stripEndThoughts(doc);
      if (trimmedDoc === doc) throw err;
      const trimmedChanges = computeViewChanges(trimmedDoc, now, newlyForwarded);
      if (trimmedChanges.length === 0) return false;
      await room.data.write(trimmedChanges);
    }
    return true;
  }

  /** Flushes any queued moderated text forwards (idempotent across lead failover via `<prefix>.pub` + log check). */
  async function drainPendingForwards(doc, { checkExisting = false } = {}) {
    if (!doc.pendingForwards?.length || room.connection() !== 'online' || !safeLead().self) return [];
    const tracker = safeGet(pubTrackerKey);
    const already = new Set([...(doc.forwardedSeqs ?? []), ...(tracker?.forwardedSeqs ?? [])]);
    let existingForwards = null;
    if (checkExisting) {
      const minSeq = Math.min(...doc.pendingForwards.map((x) => x.seq));
      try {
        const res = await readNewMessages(minSeq);
        existingForwards = res.items.filter((m) => m.by != null);
      } catch {
        existingForwards = null;
      }
    }
    const doneNow = [];
    for (const item of doc.pendingForwards) {
      if (already.has(item.seq)) continue;
      if (Array.isArray(item.to) && item.to.length === 0) {
        doneNow.push(item.seq);
        continue;
      }
      // If a crashed lead already forwarded this message before disconnecting, skip re-forwarding.
      if (existingForwards && existingForwards.some((m) =>
        m.from === item.from &&
        m.text === item.text &&
        m.data?.$wolf === prefix &&
        m.data?.cmd === item.cmd &&
        m.data?.seat === item.seat
      )) {
        doneNow.push(item.seq);
        continue;
      }
      try {
        await room.forward(item.seq, item.to);
        doneNow.push(item.seq);
      } catch (err) {
        if (err?.code === 'NOT_ALLOWED') {
          if (!safeLead().self) return doneNow;
          doneNow.push(item.seq);
        }
      }
    }
    return doneNow;
  }

  /** Syncs `multiplayer-seats` (or direct `room.members()`) offline/return transitions into rules state. */
  async function reconcileSeatControl(doc) {
    const s = doc.state;
    if (s.phase === 'lobby' || s.phase === 'end') return false;
    let dirty = false;

    if (seats && typeof seats.leadState === 'function') {
      const ls = seats.leadState();
      if (ls && Array.isArray(ls.seats)) {
        const returnEligible = [];
        const lobbyToMatch = new Map();
        for (const seat of ls.seats) {
          if (seat.kind !== 'human' || !seat.memberId) continue;
          const matchSeatId = matchSeatOfMember(doc, seat.memberId);
          if (!matchSeatId) continue;
          lobbyToMatch.set(seat.seatId, matchSeatId);
          if (seat.pendingReturn) {
            if (aiInFlight?.seat === matchSeatId) {
              abortInFlightAi('handback');
            } else {
              returnEligible.push(seat.seatId);
            }
          } else if (seat.takeover && !isAiTakenOver(s, matchSeatId)) {
            if (runCmd(doc, 'takeover', { seat: matchSeatId }).ok) dirty = true;
          } else if (!seat.takeover && seat.control === 'human' && isAiTakenOver(s, matchSeatId)) {
            if (aiInFlight?.seat === matchSeatId) {
              abortInFlightAi('handback');
            } else if (runCmd(doc, 'handback', { seat: matchSeatId }).ok) {
              dirty = true;
            }
          }
        }
        if (returnEligible.length > 0 && typeof seats.applyReturns === 'function') {
          const handed = await seats.applyReturns(returnEligible);
          for (const lobbySeatId of handed) {
            const matchSeatId = lobbyToMatch.get(lobbySeatId);
            if (matchSeatId && isAiTakenOver(doc.state, matchSeatId) && runCmd(doc, 'handback', { seat: matchSeatId }).ok) {
              dirty = true;
            }
          }
        }
        if (dirty && !doc.nightPlan && doc.state.seats.length === humansOf(doc.state).length && takeoverOf(doc.state).length === 0) {
          const aiState = ensureAiState(doc);
          if (AI_BLOCKING_STATUSES.has(aiState.status)) {
            aiState.status = 'ready';
            aiState.errorCount = 0;
            consecutiveAiErrors = 0;
          }
        }
        return dirty;
      }
    }

    // Fallback when `seats` component is not attached: derive takeover/handback from room.members().
    const byId = new Map(safeMembers().map((m) => [m.id, m]));
    for (const seatId of humansOf(s)) {
      const memberId = doc.seatMembers[seatId];
      if (!memberId) continue;
      const member = byId.get(memberId);
      const offline = !member || member.spectator || member.presence === 'offline';
      const online = Boolean(member && !member.spectator && member.presence === 'online');
      if (offline && !isAiTakenOver(s, seatId)) {
        if (runCmd(doc, 'takeover', { seat: seatId }).ok) dirty = true;
      } else if (online && isAiTakenOver(s, seatId)) {
        if (aiInFlight?.seat === seatId) {
          abortInFlightAi('handback');
        } else if (runCmd(doc, 'handback', { seat: seatId }).ok) {
          dirty = true;
        }
      }
    }
    if (dirty && !doc.nightPlan && doc.state.seats.length === humansOf(doc.state).length && takeoverOf(doc.state).length === 0) {
      const aiState = ensureAiState(doc);
      if (AI_BLOCKING_STATUSES.has(aiState.status)) {
        aiState.status = 'ready';
        aiState.errorCount = 0;
        consecutiveAiErrors = 0;
      }
    }
    return dirty;
  }

  /** Optionally mirrors active Day steps into an injected `multiplayer-turns` component (never during night or hidden shoot). */
  async function syncTurnsComponent(doc) {
    if (!turns || !safeLead().self) return;
    const s = doc.state;
    const ls = typeof turns.leadState === 'function' ? turns.leadState() : null;
    const isHiddenShoot = s.phase === 'day' && s.step?.kind === 'choose' && s.step.why === 'shoot';
    if (s.phase !== 'day' || !s.step || doc.nightPlan || isHiddenShoot || isIdleHeld(doc)) {
      if (ls?.step && typeof turns.reset === 'function') {
        try { await turns.reset({ clearRecaps: false, round: s.day }); } catch { /* ignore */ }
      }
      return;
    }
    const key = dayStepKey(s);
    if (ls?.step?.meta?.wolfStepKey === key) return;
    const mode = s.step.kind === 'vote' || s.step.kind === 'run' ? 'simultaneous' : 'sequential';
    let order;
    if (s.step.kind === 'run') {
      // Sort by seat number so internal human-before-AI ordering never leaks offline takeover via turns.public.
      order = [...s.step.order].sort((a, b) => num(a) - num(b));
    } else if (s.step.kind === 'speak') {
      // Slice from current speaker index so turns.public.step.activeActorId stays accurate.
      order = s.step.order.slice(s.step.at ?? 0);
    } else {
      order = s.step.order ? [...s.step.order] : [s.step.seat];
    }
    if (!order.length) return;
    const actors = order.map((seatId) => {
      const humanMemberId = doc.seatMembers[seatId] ?? null;
      const memberId = isHuman(s, seatId) ? humanMemberId : null;
      const control = memberId ? 'human' : (humanMemberId ? 'ai-takeover' : 'ai-seat');
      return { id: seatId, memberId, humanMemberId, control };
    });
    try {
      await turns.startStep({
        mode,
        actors,
        durationMs: dayStepMs,
        round: s.day,
        secretPicks: s.step.kind === 'vote' || s.step.kind === 'run',
        hideOffline: true,
        hideSubmitted: true,
        publishPicks: false,
        meta: { wolfStepKey: key, kind: s.step.kind, why: s.step.why ?? null },
      });
    } catch { /* ignore benign lead races */ }
  }

  /** Validates and applies one player action/activity message (`m.to === 'lead'`), checking `m.from`. */
  function applyPlayerMessage(doc, m, now) {
    const d = m.data;
    if (!d || typeof d !== 'object' || d.$wolf !== prefix) return false;

    if (d.t === 'resume') {
      if (typeof m.from !== 'string' || !m.from) return false;
      return applyIdleResume(doc, now, { markActivity: false });
    }
    if (d.t === 'active') {
      if (typeof m.from !== 'string' || !m.from) return false;
      return applyIdleResume(doc, now, { markActivity: true });
    }

    if (d.t !== 'act') return false;
    const { cmd, seat } = d;
    if (!PLAYER_COMMANDS.has(cmd) || typeof seat !== 'string') return false;

    // Platform-authenticated sender check: reject spoofed or wrong-owner seats.
    if (doc.seatMembers[seat] !== m.from) return false;
    const s = doc.state;
    if (!isHuman(s, seat)) return false;

    // During night, ignore actions submitted before the active night step's public window opens,
    // or after night rules have already finished and are waiting for dawnAt.
    if (doc.nightPlan) {
      if (s.phase !== 'night' || s.day !== doc.nightPlan.day) return false;
      const win = doc.nightPlan.windows[s.night?.step];
      const msgAt = typeof m.at === 'number' ? Math.min(now, m.at) : now;
      if (win && msgAt < win.startAt) return false;
    }

    const beforeNightStep = s.phase === 'night' ? s.night?.step : null;
    const args = { seat };
    const validSeatOrNull = (v) => v === null || v === undefined || (typeof v === 'string' && ALL_SEATS.includes(v));

    if (cmd === 'night_choice') {
      if (typeof d.use !== 'string' || !validSeatOrNull(d.target)) return false;
      args.use = d.use;
      args.target = d.target ?? null;
      if (typeof m.text === 'string' && m.text.length > 0) {
        if (Array.from(m.text).length > LIMITS.say) return false;
        args.say = m.text;
      }
    } else if (cmd === 'signal') {
      if (typeof d.key !== 'string' || !Object.hasOwn(SIGNALS, d.key)) return false;
      args.key = d.key;
    } else if (cmd === 'run') {
      if (typeof d.join !== 'boolean') return false;
      args.join = d.join;
    } else if (cmd === 'speak') {
      const text = typeof m.text === 'string' ? m.text : '';
      if (Array.from(text).length > LIMITS.playerSpeech) return false;
      args.text = text;
    } else if (cmd === 'vote') {
      if (!validSeatOrNull(d.target)) return false;
      args.target = d.target ?? null;
    } else if (cmd === 'choose') {
      if (!validSeatOrNull(d.target)) return false;
      if (d.dir !== undefined && d.dir !== 1 && d.dir !== -1) return false;
      args.target = d.target ?? null;
      if (d.dir !== undefined) args.dir = d.dir;
    }

    let res;
    try {
      res = runCmd(doc, cmd, args);
    } catch {
      return false;
    }
    if (!res.ok) return false;

    // Queue moderated `text` forwards only AFTER rules accepted the action.
    const trackerForwarded = safeGet(pubTrackerKey)?.forwardedSeqs ?? [];
    if (
      m.seq !== null &&
      typeof m.text === 'string' &&
      m.text.trim().length > 0 &&
      !doc.forwardedSeqs.includes(m.seq) &&
      !trackerForwarded.includes(m.seq)
    ) {
      if (cmd === 'speak') {
        doc.pendingForwards.push({ seq: m.seq, to: 'everyone', from: m.from, text: m.text, cmd, seat });
      } else if (cmd === 'night_choice' && beforeNightStep === 'wolves') {
        // Strictly targeted to living human wolf members — NEVER 'everyone' or non-wolves!
        const livingHumanWolves = aliveIds(s)
          .filter((id) => isWolf(s.secret.roles[id]) && doc.seatMembers[id])
          .map((id) => doc.seatMembers[id]);
        if (livingHumanWolves.length > 0) {
          doc.pendingForwards.push({ seq: m.seq, to: livingHumanWolves, from: m.from, text: m.text, cmd, seat });
        }
      }
    }

    // Any accepted human game action proves a human is active and clears any idle hold.
    applyIdleResume(doc, now, { markActivity: true });

    // If a day action transitioned into a new night, capture the fixed nightPlan immediately!
    maybeInitNightPlan(doc, now);
    maybeUpdateDayDeadline(doc, now);
    evaluateDayIdleTransition(doc, now);
    return true;
  }

  function maybeInitNightPlan(doc, now, delayMs = 0) {
    const s = doc.state;
    if (s.phase === 'night' && (!doc.nightPlan || doc.nightPlan.day !== s.day)) {
      const delay = Math.max(0, Math.round(Number(delayMs) || 0));
      doc.nightPlan = captureNightPlan(s, now + delay, nightTiming);
      doc.dayStepKey = null;
      doc.dayDeadlineAt = null;
    }
  }

  function maybeUpdateDayDeadline(doc, now) {
    const s = doc.state;
    if (doc.nightPlan || s.phase !== 'day' || !s.step) {
      doc.dayStepKey = null;
      doc.dayDeadlineAt = null;
      return;
    }
    const key = dayStepKey(s);
    if (doc.dayStepKey !== key) {
      doc.dayStepKey = key;
      doc.dayDeadlineAt = dayStepMs !== null ? now + dayStepMs : null;
    }
  }

  /** Shifts remaining night step windows and `dawnAt` forward so a slow AI never eats a human's night turn. */
  function shiftNightWindowsFrom(np, fromStepIdx, deltaMs, { wolvesRound2Only = false } = {}) {
    const delta = Math.round(deltaMs);
    if (!np || delta <= 0) return false;
    for (let j = fromStepIdx; j < np.steps.length; j++) {
      const st = np.steps[j];
      const w = np.windows[st];
      if (!w) continue;
      if (j === fromStepIdx && wolvesRound2Only && st === 'wolves') {
        w.endAt += delta;
      } else {
        w.startAt += delta;
        w.endAt += delta;
        if (typeof w.round1EndAt === 'number') w.round1EndAt += delta;
      }
    }
    np.dawnAt += delta;
    return true;
  }

  /**
   * Shifts remaining night step windows and `dawnAt` forward solely from how far an AI
   * completion/fallback overran its own role-blind planned slot — NEVER inspecting whether
   * subsequent roles are human, AI, or dead. Guarantees every subsequent human night turn
   * keeps its full planned duration while keeping `dawnAt` identical across all role deals
   * (including dead roles) for the same AI latency.
   */
  function shiftNightForAiCompletion(doc, prevStep, prevRound, prevSlotIdx, now) {
    const np = doc.nightPlan;
    if (!np || !prevStep) return false;
    const win = np.windows[prevStep];
    if (!win) return false;
    const idx = np.steps.indexOf(prevStep);
    if (idx < 0) return false;

    if (prevStep === 'wolves') {
      const round = prevRound || 1;
      const roundEnd = round <= 1 ? win.round1EndAt : win.endAt;
      const wolfCount = Math.max(1, win.wolfCount ?? 1);
      const perSlot = Math.floor(win.roundMs / wolfCount);
      const slotIdx = Math.max(1, Math.min(wolfCount, prevSlotIdx || 1));
      const plannedSlotEnd = roundEnd - (wolfCount - slotIdx) * perSlot;
      const delta = Math.round(now - plannedSlotEnd);
      if (delta <= 0) return false;
      if (round <= 1) {
        win.round1EndAt += delta;
        win.endAt += delta;
        for (let j = idx + 1; j < np.steps.length; j++) {
          const w = np.windows[np.steps[j]];
          if (w) { w.startAt += delta; w.endAt += delta; }
        }
        np.dawnAt += delta;
      } else {
        shiftNightWindowsFrom(np, idx, delta, { wolvesRound2Only: true });
      }
      return true;
    }

    const delta = Math.round(now - win.endAt);
    if (delta <= 0) return false;
    win.endAt += delta;
    for (let j = idx + 1; j < np.steps.length; j++) {
      const w = np.windows[np.steps[j]];
      if (w) {
        w.startAt += delta;
        w.endAt += delta;
        if (typeof w.round1EndAt === 'number') w.round1EndAt += delta;
      }
    }
    np.dawnAt += delta;
    return true;
  }

  /** Applies deterministic legal fallback silently (used for night AI errors/timeouts and all-human offline fallbacks). */
  function applySilentAiFallback(doc, now) {
    const s = doc.state;
    const a = current(s);
    if (!a || isHuman(s, a.seat)) return false;
    const auto = autoMove(s);
    if (!auto) return false;
    const prevNightStep = doc.nightPlan && s.phase === 'night' && s.day === doc.nightPlan.day ? s.night?.step : null;
    const prevPackRound = prevNightStep === 'wolves' ? (s.secret?.packRound || 1) : 0;
    const prevWolfSlotIdx = prevNightStep === 'wolves' ? Object.keys(s.secret?.picks ?? {}).length + 1 : 0;
    if (s.table.activeSeat !== a.seat && !runCmd(doc, 'begin_turn', { seatId: a.seat }).ok) return false;
    if (!runCmd(doc, auto.name, auto.args).ok) return false;
    timedOutNightStepKey = null;
    const aiState = ensureAiState(doc);
    aiState.errorCount = 0;
    aiState.errorStep = null;
    aiState.stepFailCount = 0;
    aiState.autoRetriedStep = null;
    aiState.autoRetryAttempt = 0;
    aiState.autoRetryRepairText = null;
    aiState.retryStep = null;
    aiState.activeRetry = null;
    aiState.stoppedStep = null;
    if (aiState.status === 'error') aiState.status = 'ready';
    consecutiveAiErrors = 0;
    maybeInitNightPlan(doc, now);
    if (prevNightStep) shiftNightForAiCompletion(doc, prevNightStep, prevPackRound, prevWolfSlotIdx, now);
    if (!messagesDirty && doc.nightPlan && now >= doc.nightPlan.dawnAt && (doc.state.phase !== 'night' || doc.state.day !== doc.nightPlan.day)) {
      doc.nightPlan = null;
      clearNightPrefetches();
    }
    maybeUpdateDayDeadline(doc, now);
    evaluateDayIdleTransition(doc, now);
    return true;
  }

  /**
   * Launches independent night AI steps (e.g. `seer` while `wolves`/`guard` run, or first AI `wolves`
   * while `guard` runs) in parallel right at night start so nights finish faster without exposing
   * completion order or letting later steps read earlier results.
   */
  function launchNightPrefetches(doc, now0) {
    if (!hasRoomAi() || !autoDriveAi || typeof aiDriver !== 'function') return;
    if (isIdleHeld(doc) || isAiBlocked(doc)) return;
    const aiState = ensureAiState(doc);
    if (aiState.status === 'fallback') return;
    const s = doc.state;
    const np = doc.nightPlan;
    if (!np || s.phase !== 'night' || s.day !== np.day) return;
    if (isAllHumanTable(s)) return;
    if (nightAiBudgetMs > 0 && (np.aiWaitMs ?? 0) >= nightAiBudgetMs) return;

    const curIdx = np.steps.indexOf(s.night?.step);
    if (curIdx < 0) return;

    const alive = aliveIds(s);
    const candidates = [];
    for (let j = curIdx + 1; j < np.steps.length; j++) {
      const st = np.steps[j];
      // `witch` depends on tonight's wolf kill (`sec.kill`) so it can never prefetch before `wolves`.
      if (st === 'seer') {
        const seerSeat = alive.find((id) => s.secret?.roles?.[id] === 'seer');
        if (seerSeat && !isHuman(s, seerSeat)) candidates.push({ step: 'seer', seat: seerSeat, packRound: 0 });
      } else if (st === 'wolves' && s.night?.step === 'guard') {
        const aiWolves = alive.filter((id) => isWolf(s.secret?.roles?.[id]) && !isHuman(s, id));
        if (aiWolves.length) {
          const leadNum = num(s.secret?.packLead ?? 'seat_0');
          const firstWolf = aiWolves.find((id) => num(id) > leadNum) ?? aiWolves[0];
          candidates.push({ step: 'wolves', seat: firstWolf, packRound: 1 });
        }
      }
    }

    for (const cand of candidates) {
      const draft = clone(s);
      draft.night = { step: cand.step };
      draft.secret.pending = [cand.seat];
      draft.secret.packRound = cand.packRound;
      draft.table.activeSeat = null;
      const act = { kind: 'night', why: cand.step, seat: cand.seat };
      const key = aiStepKey(draft, act, doc.matchSeq ?? 1);
      if (nightPrefetch.has(key) || timedOutNightStepKey === key) continue;
      const tool = toolFor(draft);
      const auto = autoMove(draft);
      if (!tool) continue;

      const controller = new AbortController();
      const isTakeover = isAiTakenOver(s, cand.seat);
      const entry = {
        key,
        seat: cand.seat,
        step: cand.step,
        day: s.day,
        isTakeover,
        controller,
        startedAt: now0,
        reason: null,
        timer: null,
        settled: false,
        chosen: null,
        error: null,
        promise: null,
      };

      const remainingBudget = nightAiBudgetMs > 0 ? Math.max(0, nightAiBudgetMs - (np.aiWaitMs ?? 0)) : 0;
      const effectiveBudget = Math.max(remainingBudget, DEFAULT_NIGHT_AI_STEP_GRACE_MS);
      const capMs = nightAiBudgetMs > 0
        ? (nightAiStepTimeoutMs > 0 ? Math.min(nightAiStepTimeoutMs, effectiveBudget) : effectiveBudget)
        : nightAiStepTimeoutMs;
      if (capMs > 0) {
        const abortAt = now0 + capMs;
        const armPrefetchAbort = () => {
          if (entry.settled || disposed || ended) return;
          const rem = abortAt - getNow();
          if (rem > 0) {
            entry.timer = schedule(armPrefetchAbort, rem + 1);
            entry.timer?.unref?.();
            return;
          }
          entry.reason = 'night_deadline';
          if (!entry.controller.signal.aborted) {
            try { entry.controller.abort('night_deadline'); } catch { /* ignore */ }
          }
        };
        entry.timer = schedule(armPrefetchAbort, capMs + 1);
        entry.timer?.unref?.();
      }

      entry.promise = Promise.resolve()
        .then(() => aiDriver({
          key,
          state: draft,
          seat: cand.seat,
          action: { ...act },
          tool,
          auto: auto ? clone(auto) : null,
          takeover: isTakeover,
          signal: controller.signal,
        }))
        .then((res) => {
          entry.chosen = res ?? null;
        })
        .catch((err) => {
          entry.error = err;
          // If BUSY/RATE_LIMITED hits a speculative parallel prefetch, drop it
          // silently so sequential execution retries cleanly with the same step once earlier calls settle.
          const code = String(err?.code ?? '').toUpperCase();
          if (code === 'BUSY' || code === 'RATE_LIMITED') {
            nightPrefetch.delete(key);
          }
        })
        .finally(() => {
          entry.settled = true;
          if (entry.timer !== null) {
            try { cancelSchedule(entry.timer); } catch { /* ignore */ }
            entry.timer = null;
          }
        });
      nightPrefetch.set(key, entry);
    }
  }

  /** Applies any due idle prompt timeout or human turn timeout (night/day deadlines). */
  function applyDueTimeouts(doc, now) {
    const s = doc.state;
    const idle = ensureIdleState(doc);
    let changed = false;

    if (s.phase === 'lobby' || (s.phase === 'end' && !doc.nightPlan)) {
      return evaluateDayIdleTransition(doc, now);
    }

    // Idle prompt countdown expiry -> enter paused state (no further timeouts or AI calls).
    if (idle.status === 'prompting' && idle.promptDeadlineAt !== null && now >= idle.promptDeadlineAt) {
      idle.status = 'paused';
      idle.pausedAt = now;
      idle.promptDeadlineAt = null;
      return true;
    }

    // Never auto-advance night or day timeouts while waiting for someone to respond or paused.
    if (isIdleHeld(doc)) return false;

    // Night deadlines (humans always get their full turn window via ensureHumanNightWindow when an AI finishes late).
    if (doc.nightPlan) {
      const np = doc.nightPlan;
      if (s.phase === 'night' && s.day === np.day) {
        for (let guard = 0; guard < 32; guard++) {
          if (doc.state.phase !== 'night' || doc.state.day !== np.day) break;
          const a = current(doc.state);
          if (!a || (a.kind !== 'night' && a.kind !== 'choose')) break;
          const budgetExhausted = !isHuman(doc.state, a.seat) && nightAiBudgetMs > 0 && (np.aiWaitMs ?? 0) >= nightAiBudgetMs;
          const deadline = nightStepDeadline(doc, doc.state.night?.step, a);
          if (!budgetExhausted && (deadline === null || now < deadline)) break;
          if (isHuman(doc.state, a.seat)) {
            const prevPhase = doc.state.phase;
            const prevStep = prevPhase === 'night' ? (doc.state.night?.step ?? null) : (a.why || a.kind);
            const fallback = defaultHumanCommand(doc.state, a.seat);
            if (!fallback || !runCmd(doc, fallback.cmd, fallback.args).ok) break;
            recordHumanTimeout(doc, a.seat, prevPhase, prevStep, fallback);
            changed = true;
          } else if (
            budgetExhausted ||
            isAiBlocked(doc) ||
            ensureAiState(doc).status === 'fallback' ||
            timedOutNightStepKey === aiStepKey(doc.state, a, doc.matchSeq ?? 1) ||
            (nightAiStepTimeoutMs > 0 && now >= np.dawnAt + nightAiStepTimeoutMs)
          ) {
            const auto = autoMove(doc.state);
            if (!auto) break;
            const prevNightStep = doc.state.night?.step ?? null;
            const prevPackRound = prevNightStep === 'wolves' ? (doc.state.secret?.packRound || 1) : 0;
            const prevWolfSlotIdx = prevNightStep === 'wolves' ? Object.keys(doc.state.secret?.picks ?? {}).length + 1 : 0;
            if (doc.state.table.activeSeat !== a.seat && !runCmd(doc, 'begin_turn', { seatId: a.seat }).ok) break;
            if (!runCmd(doc, auto.name, auto.args).ok) break;
            timedOutNightStepKey = null;
            if (prevNightStep) shiftNightForAiCompletion(doc, prevNightStep, prevPackRound, prevWolfSlotIdx, now);
            changed = true;
          } else {
            break;
          }
        }
      }
      // Once dawnAt arrives AND night rules have completed, release the night hold and clear any stale night error!
      if (now >= np.dawnAt && (doc.state.phase !== 'night' || doc.state.day !== np.day)) {
        doc.nightPlan = null;
        timedOutNightStepKey = null;
        clearNightPrefetches();
        const aiState = ensureAiState(doc);
        if (aiState.status === 'error') {
          aiState.status = 'ready';
          aiState.errorCount = 0;
          aiState.errorStep = null;
          aiState.stepFailCount = 0;
          aiState.stoppedStep = null;
          aiState.autoRetriedStep = null;
          aiState.autoRetryAttempt = 0;
          aiState.autoRetryRepairText = null;
        }
        maybeUpdateDayDeadline(doc, now);
        evaluateDayIdleTransition(doc, now);
        changed = true;
      }
      return changed;
    }

    // Optional day step deadline (paused for AI turns while waiting on billing/error; human turns still run).
    if (dayStepMs !== null && doc.dayDeadlineAt !== null && now >= doc.dayDeadlineAt && s.phase === 'day' && s.step) {
      if (s.step.kind === 'run' || s.step.kind === 'vote') {
        const pending = s.step.kind === 'vote'
          ? s.step.order.filter((id) => isHuman(s, id) && !s.voted.includes(id))
          : s.step.order.filter((id) => isHuman(s, id) && !(id in (s.secret?.runs ?? {})));
        for (const seat of pending) {
          const prevStep = s.step.kind;
          const fallback = defaultHumanCommand(doc.state, seat);
          if (fallback && runCmd(doc, fallback.cmd, fallback.args).ok) {
            recordHumanTimeout(doc, seat, 'day', prevStep, fallback);
            changed = true;
          }
        }
      } else {
        const a = current(doc.state);
        if (a && isHuman(doc.state, a.seat)) {
          const prevStep = a.why || a.kind;
          const fallback = defaultHumanCommand(doc.state, a.seat);
          if (fallback && runCmd(doc, fallback.cmd, fallback.args).ok) {
            recordHumanTimeout(doc, a.seat, 'day', prevStep, fallback);
            changed = true;
          }
        }
      }
      if (changed) {
        maybeInitNightPlan(doc, now);
        maybeUpdateDayDeadline(doc, now);
      }
    }
    if (evaluateDayIdleTransition(doc, now)) changed = true;
    return changed;
  }

  /** Determines whether the current AI turn may execute right now (respecting idle hold, billing status & night windows). */
  function runnableAiAction(doc, now) {
    if (!autoDriveAi) return null;
    if (isIdleHeld(doc)) return null;
    if (isAiBlocked(doc)) return null;
    const s = doc.state;
    if (s.phase === 'lobby' || s.phase === 'end') return null;

    if (doc.nightPlan) {
      const np = doc.nightPlan;
      // Night already completed internally: hold day AI turns until dawnAt!
      if (s.phase !== 'night' || s.day !== np.day) return null;
      const a = current(s);
      if (!a || isHuman(s, a.seat)) return null;
      if (timedOutNightStepKey === aiStepKey(s, a, doc.matchSeq ?? 1)) return null;
      return a;
    }

    const a = current(s);
    if (!a || isHuman(s, a.seat)) return null;
    return a;
  }

  /** Executes one idempotent AI turn (outside of state mutation lock, then commits with ifVersion). */
  async function stepOneAi(doc, stateVersion) {
    const s = doc.state;
    const now0 = getNow();
    const a = runnableAiAction(doc, now0);
    if (!a) return { ran: false };

    const aiState = ensureAiState(doc);
    const key = aiStepKey(s, a, doc.matchSeq ?? 1);
    const tool = toolFor(s);
    const auto = autoMove(s);
    const allHumanTable = isAllHumanTable(s);
    const budgetExhausted = Boolean(doc.nightPlan && nightAiBudgetMs > 0 && (doc.nightPlan.aiWaitMs ?? 0) >= nightAiBudgetMs);
    const useFallbackOnly = aiState.status === 'fallback' || allHumanTable || budgetExhausted;
    const isTakeover = isAiTakenOver(s, a.seat);
    const prefetched = !useFallbackOnly ? nightPrefetch.get(key) ?? null : null;
    if (prefetched) nightPrefetch.delete(key);

    const controller = prefetched ? prefetched.controller : new AbortController();
    const inFlight = { seat: a.seat, controller, key, isTakeover, reason: prefetched?.reason ?? null, nightTimer: null };
    aiInFlight = inFlight;

    // On lead failover attaching to an running call, anchor both the 150s single-step
    // ceiling and the 180s whole-night AI wait budget on `running().startedAt` so handovers never
    // reset the clock or extend night waiting indefinitely.
    const runningEntry = !useFallbackOnly && !prefetched && hasRoomAi() && typeof room.ai?.running === 'function'
      ? (room.ai.running() ?? []).find((r) => r && r.step === key) ?? null
      : null;
    const runningStart = typeof runningEntry?.startedAt === 'number' && runningEntry.startedAt > 0 && runningEntry.startedAt < now0
      ? runningEntry.startedAt
      : null;
    const effectiveStart = runningStart ?? now0;

    // Night AI timeout ceiling (default 150s single-step + 240s whole-night budget + 60s last-step grace):
    // - During Night, gives an in-flight step at least 60s grace (capped at nightAiStepTimeoutMs) so a
    //   late-night step is not chopped off mid-call when only a few seconds remain.
    // - During Day, dayAiStepTimeoutMs defaults to 0 (no auto-abort): never cut off a running
    //   reply behind the player's back; only an explicit lead `stopAi()` (or an opt-in custom timeout) aborts.
    if (!useFallbackOnly) {
      let abortAt = null;
      let abortReason = null;
      if (doc.nightPlan) {
        const stepDeadline = nightStepDeadline(doc, s.night?.step, a);
        const remainingBudget = nightAiBudgetMs > 0 ? Math.max(0, nightAiBudgetMs - (doc.nightPlan.aiWaitMs ?? 0)) : 0;
        if (nightAiBudgetMs > 0) {
          const effectiveBudget = Math.max(remainingBudget, DEFAULT_NIGHT_AI_STEP_GRACE_MS);
          const capMs = nightAiStepTimeoutMs > 0 ? Math.min(nightAiStepTimeoutMs, effectiveBudget) : effectiveBudget;
          abortAt = effectiveStart + capMs;
          abortReason = 'night_deadline';
        } else if (stepDeadline !== null) {
          abortAt = nightAiStepTimeoutMs > 0
            ? Math.max(stepDeadline, effectiveStart + nightAiStepTimeoutMs)
            : stepDeadline;
          abortReason = 'night_deadline';
        }
      } else if (dayAiStepTimeoutMs > 0) {
        abortAt = effectiveStart + dayAiStepTimeoutMs;
        abortReason = 'day_deadline';
      }
      if (abortAt !== null && abortReason && !(prefetched && prefetched.settled)) {
        const armAbort = () => {
          if (aiInFlight !== inFlight || disposed || ended) return;
          const rem = abortAt - getNow();
          if (rem > 0) {
            inFlight.nightTimer = schedule(armAbort, rem + 1);
            inFlight.nightTimer?.unref?.();
            return;
          }
          if (abortReason === 'night_deadline') {
            timedOutNightStepKey = inFlight.key;
          }
          abortInFlightAi(abortReason);
        };
        const delayMs = abortAt - now0;
        inFlight.nightTimer = schedule(armAbort, delayMs > 0 ? delayMs + 1 : 0);
        inFlight.nightTimer?.unref?.();
      }
    }

    let chosen;
    try {
      if (!useFallbackOnly && prefetched) {
        await prefetched.promise;
        if (prefetched.reason && !inFlight.reason) inFlight.reason = prefetched.reason;
        if (prefetched.error) throw prefetched.error;
        chosen = prefetched.chosen;
      } else if (!useFallbackOnly && typeof aiDriver === 'function') {
        const resumingRepair = aiState.autoRetriedStep === key && aiState.autoRetryAttempt > 0;
        const baseRetry = aiState.retryStep === key ? aiState.activeRetry : null;
        chosen = await aiDriver({
          key,
          state: clone(s),
          seat: a.seat,
          action: { ...a },
          tool,
          auto: auto ? clone(auto) : null,
          takeover: isTakeover,
          signal: controller.signal,
          ...(baseRetry ? { baseRetry } : {}),
          ...(resumingRepair ? { resumeAttempt: aiState.autoRetryAttempt, resumeRepairText: aiState.autoRetryRepairText } : {}),
        });
      }
    } catch (err) {
      const errWaitElapsed = !useFallbackOnly ? Math.max(0, getNow() - effectiveStart) : 0;
      if (doc.nightPlan && errWaitElapsed > 0) {
        doc.nightPlan.aiWaitMs = (doc.nightPlan.aiWaitMs ?? 0) + errWaitElapsed;
      }
      if (inFlight.reason === 'day_deadline' || inFlight.reason === 'user_stop') {
        return { ran: false, aiStopped: { step: key } };
      }
      if (inFlight.reason === 'handback' || inFlight.reason === 'night_deadline' || controller.signal.aborted) {
        if (inFlight.reason === 'night_deadline') timedOutNightStepKey = key;
        return {
          ran: false,
          aborted: inFlight.reason || 'aborted',
          ...(inFlight.reason === 'night_deadline' ? { nightWaitDelta: errWaitElapsed } : {}),
          ...(inFlight.reason === 'handback' ? { stoppedTakeoverStep: key } : {}),
        };
      }
      return { ran: false, ...classifyAiError(err, sdk), ...(doc.nightPlan ? { nightWaitDelta: errWaitElapsed } : {}) };
    } finally {
      if (inFlight.nightTimer !== null) {
        try { cancelSchedule(inFlight.nightTimer); } catch { /* ignore */ }
        inFlight.nightTimer = null;
      }
      if (aiInFlight === inFlight) aiInFlight = null;
    }

    const waitElapsed = !useFallbackOnly ? Math.max(0, getNow() - effectiveStart) : 0;
    if (doc.nightPlan && waitElapsed > 0) {
      doc.nightPlan.aiWaitMs = (doc.nightPlan.aiWaitMs ?? 0) + waitElapsed;
    }

    if (disposed || ended || !safeLead().self) return { ran: false };
    const hasValidChosen = Boolean(!useFallbackOnly && chosen && chosen.name && chosen.args);
    if (inFlight.reason === 'handback' || (isTakeover && isSeatOwnerOnline(doc, a.seat))) {
      return { ran: false, aborted: 'handback', stoppedTakeoverStep: key };
    }
    // Keep a valid reply if it arrives just as the timer expires.
    if ((inFlight.reason === 'day_deadline' || inFlight.reason === 'user_stop') && !hasValidChosen) {
      return { ran: false, aiStopped: { step: key } };
    }
    if ((inFlight.reason === 'night_deadline' || controller.signal.aborted) && !hasValidChosen) {
      if (inFlight.reason === 'night_deadline') timedOutNightStepKey = key;
      return {
        ran: false,
        aborted: inFlight.reason || 'aborted',
        ...(inFlight.reason === 'night_deadline' ? { nightWaitDelta: waitElapsed } : {}),
      };
    }
    if (hasValidChosen && timedOutNightStepKey === key) {
      timedOutNightStepKey = null;
    }
    // Ensure state has not moved concurrently while AI was thinking.
    if (safeVer(stateKey) !== stateVersion) return { ran: true, retry: true };

    const move = hasValidChosen ? chosen : auto;
    if (!move) return { ran: false };

    const prevNightStep = doc.nightPlan && doc.state.phase === 'night' && doc.state.day === doc.nightPlan.day ? doc.state.night?.step : null;
    const prevPackRound = prevNightStep === 'wolves' ? (doc.state.secret?.packRound || 1) : 0;
    const prevWolfSlotIdx = prevNightStep === 'wolves' ? Object.keys(doc.state.secret?.picks ?? {}).length + 1 : 0;

    if (doc.state.table.activeSeat !== a.seat) {
      const bound = runCmd(doc, 'begin_turn', { seatId: a.seat });
      if (!bound.ok) return { ran: false };
    }
    let applied = runCmd(doc, move.name, move.args);
    if (!applied.ok && auto && move.name !== auto.name) {
      // Fallback to legal deterministic autoMove if driver returned an invalid choice.
      applied = runCmd(doc, auto.name, auto.args);
    }
    if (!applied.ok) return { ran: false };

    const now = getNow();
    maybeInitNightPlan(doc, now);
    if (prevNightStep) shiftNightForAiCompletion(doc, prevNightStep, prevPackRound, prevWolfSlotIdx, now);
    // If night just ended AND dawnAt is already reached AND no player messages are queued,
    // release nightPlan immediately (if messagesDirty is true, let Step 3 drain touch()/act() first!).
    if (!messagesDirty && doc.nightPlan && now >= doc.nightPlan.dawnAt && (doc.state.phase !== 'night' || doc.state.day !== doc.nightPlan.day)) {
      doc.nightPlan = null;
      clearNightPrefetches();
    }
    maybeUpdateDayDeadline(doc, now);
    evaluateDayIdleTransition(doc, now);
    return { ran: true, dirty: true };
  }

  async function readNewMessages(afterSeq) {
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

  async function ensureRoomPresence(doc) {
    const info = safeInfo();
    if (!info || !safeLead().self) return;
    // Never expose presence while nightPlan is holding night (even if dawn() ended the match internally).
    const desired = !doc.nightPlan && (doc.state.phase === 'end' || doc.state.phase === 'lobby') ? 'everyone' : 'lead';
    if (seats && typeof seats.setHideOffline === 'function') {
      const wantHide = desired === 'lead';
      const ls = seats.leadState?.();
      if (ls && Boolean(ls.hideOffline) !== wantHide) {
        try { await seats.setHideOffline(wantHide); } catch { /* ignore */ }
      }
      return;
    }
    if (info.presence !== desired) {
      try { await room.update({ presence: desired }); } catch { /* ignore */ }
    }
  }

  async function pump() {
    if (disposed || ended) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      do {
        again = false;
        let drainedMessages = false;
        try {
          if (disposed || ended) break;
          const info = safeInfo();
          if (!info || room.connection() !== 'online' || !safeLead().self) {
            pumpErrorCount = 0;
            consecutiveAiErrors = 0;
            clearTimer();
            continue;
          }

          const stateVersion = safeVer(stateKey);
          const raw = safeGet(stateKey);
          if (!raw) {
            pumpErrorCount = 0;
            clearTimer();
            continue;
          }

          const doc = clone(raw);
          let dirty = false;

          // 1. Prune already-forwarded items tracked in `<prefix>.pub`, and flush any remaining forwards.
          const trackerForwarded = new Set(safeGet(pubTrackerKey)?.forwardedSeqs ?? []);
          if (doc.pendingForwards?.length) {
            doc.pendingForwards = doc.pendingForwards.filter((item) => !trackerForwarded.has(item.seq) && !doc.forwardedSeqs.includes(item.seq));
            if (doc.pendingForwards.length) {
              const doneNow = await drainPendingForwards(doc, { checkExisting: true });
              if (room.connection() !== 'online' || !safeLead().self) continue;
              if (doneNow.length) {
                await syncViews(doc, getNow(), doneNow);
                if (room.connection() !== 'online' || !safeLead().self) continue;
              }
            }
          }

          // 1b. Apply any queued lead AI status transition inside the CAS-serialized pump loop.
          const queuedAiStatus = pendingAiStatus;
          const queuedManualRetry = pendingManualRetry;
          if (queuedAiStatus !== null) {
            const aiState = ensureAiState(doc);
            consecutiveAiErrors = 0;
            let aiDirty = false;
            if (queuedAiStatus === 'ready' && queuedManualRetry && aiState.stoppedStep) {
              // Use a fresh retry tag after an explicit stop.
              aiState.retrySeq += 1;
              aiState.retryStep = aiState.stoppedStep;
              aiState.activeRetry = `again-${aiState.retrySeq}`;
              aiState.autoRetriedStep = aiState.stoppedStep;
              aiState.autoRetryAttempt = 0;
              aiState.autoRetryRepairText = null;
              aiState.stoppedStep = null;
              aiDirty = true;
            }
            if (aiState.status !== queuedAiStatus || aiState.errorCount !== 0 || aiDirty) {
              aiState.status = queuedAiStatus;
              aiState.errorCount = 0;
              dirty = true;
            } else if (pendingAiStatus === queuedAiStatus) {
              pendingAiStatus = null;
              if (queuedManualRetry) pendingManualRetry = false;
            }
          }

          // 1c. Sync live `sdk.room.ai.status()` ONLY when platform `capabilities().roomAi === true`
          //     and the table actually has AI seats (full-human tables stay quiet and never expose
          //     `needs_payer` / `off` / `error` even if a player disconnects).
          if (hasRoomAi()) {
            const aiState = ensureAiState(doc);
            if (isAllHumanTable(doc.state)) {
              pendingAiWake = false;
              if (aiState.status !== 'ready' && aiState.status !== 'fallback') {
                aiState.status = 'ready';
                aiState.errorCount = 0;
                consecutiveAiErrors = 0;
                dirty = true;
              }
            } else if (aiState.status !== 'fallback') {
              const liveStatus = room.ai.status();
              if (pendingAiWake) {
                pendingAiWake = false;
                if (liveStatus === 'ready' && (aiState.status === 'paused' || ROOM_AI_UNAVAILABLE_STATUSES.has(aiState.status))) {
                  aiState.status = 'ready';
                  aiState.errorCount = 0;
                  consecutiveAiErrors = 0;
                  dirty = true;
                }
              }
              if (ROOM_AI_UNAVAILABLE_STATUSES.has(liveStatus) && aiState.status !== liveStatus) {
                aiState.status = liveStatus;
                aiState.errorCount = 0;
                consecutiveAiErrors = 0;
                dirty = true;
              } else if (liveStatus === 'ready' && ROOM_AI_UNAVAILABLE_STATUSES.has(aiState.status)) {
                aiState.status = 'ready';
                aiState.errorCount = 0;
                consecutiveAiErrors = 0;
                dirty = true;
              }
            } else {
              pendingAiWake = false;
            }
          } else {
            pendingAiWake = false;
          }

          // 2. Reconcile offline takeover / turn-boundary handback.
          if (await reconcileSeatControl(doc)) dirty = true;

          // 3. Catch up queued player messages when new messages arrived or after a lead switch,
          //    BEFORE checking timeouts so valid pre-deadline actions are never wrongly timed out!
          if (messagesDirty) {
            messagesDirty = false;
            drainedMessages = true;
            const { items } = await readNewMessages(doc.doneSeq);
            const now = getNow();
            for (const m of items) {
              if (m.seq !== null && m.seq > doc.doneSeq) {
                doc.doneSeq = m.seq;
                dirty = true;
              }
              if (m.to === 'lead') {
                if (applyPlayerMessage(doc, m, now)) dirty = true;
              }
            }
          }

          // 4. Apply any due human timeouts & release nightPlan once dawnAt arrives.
          if (applyDueTimeouts(doc, getNow())) dirty = true;

          // 5. Commit state FIRST (Write 1), then publish changed views (Write 2).
          if (dirty) {
            await writeStateThenViews(doc, stateVersion);
            if (queuedAiStatus !== null && pendingAiStatus === queuedAiStatus) {
              pendingAiStatus = null;
              if (queuedManualRetry) pendingManualRetry = false;
            }
            pumpErrorCount = 0;
            if (room.connection() !== 'online' || !safeLead().self) continue;
            await ensureRoomPresence(doc);
            await syncTurnsComponent(doc);
            again = true;
            continue;
          }

          // 6. Backfill any missing/stale views (e.g. previous lead crashed between Write 1 and Write 2,
          //    or clock just crossed a night step window startAt!).
          if (await syncViews(doc, getNow())) {
            if (room.connection() !== 'online' || !safeLead().self) continue;
          }
          await ensureRoomPresence(doc);
          await syncTurnsComponent(doc);

          // 7. Launch independent Night AI prefetches (even while a human night turn is active),
          //    then drive one AI step if an AI seat is up and runnable right now.
          //    Guard against state advancing during Steps 1-6 awaits and always CAS against `stateVersion`.
          if (safeVer(stateKey) !== stateVersion) {
            again = true;
            continue;
          }
          launchNightPrefetches(doc, getNow());
          const inNightBeforeAi = Boolean(doc.nightPlan && doc.state.phase === 'night' && doc.state.day === doc.nightPlan.day);
          const aiRes = await stepOneAi(doc, stateVersion);
          if (aiRes.retry || aiRes.aborted) {
            if (aiRes.aborted === 'lead_lost') {
              clearNightPrefetches();
              clearTimer();
              break;
            }
            if (aiRes.aborted === 'night_deadline') {
              // Persist accumulated night AI wait time and apply silent fallback immediately so
              // the timed-out night step never stalls or leaks into public error status.
              if (applySilentAiFallback(doc, getNow())) {
                await writeStateThenViews(doc, stateVersion);
                pumpErrorCount = 0;
                if (room.connection() !== 'online' || !safeLead().self) continue;
                await ensureRoomPresence(doc);
                await syncTurnsComponent(doc);
              }
              again = true;
              continue;
            }
            if (aiRes.aborted === 'handback' && aiRes.stoppedTakeoverStep) {
              // Returning human aborted an in-flight takeover AI call.
              // Advance activeRetry for this step so if the human disconnects again on the SAME
              // step, the next AI takeover automatically calls with a fresh retry tag.
              const aiState = ensureAiState(doc);
              aiState.retrySeq += 1;
              aiState.retryStep = aiRes.stoppedTakeoverStep;
              aiState.activeRetry = `takeover-${aiState.retrySeq}`;
              aiState.stoppedStep = null;
              await writeStateThenViews(doc, stateVersion);
              pumpErrorCount = 0;
              if (room.connection() !== 'online' || !safeLead().self) continue;
            }
            again = true;
            continue;
          }
          if (typeof aiRes.retryAfterMs === 'number') {
            const wake = nextWakeAt(doc, getNow());
            const retryAt = getNow() + aiRes.retryAfterMs;
            again = false;
            armTimer(wake !== null ? Math.min(wake, retryAt) : retryAt);
            break;
          }
          if (aiRes.billingStatus) {
            if (isAllHumanTable(doc.state)) {
              if (applySilentAiFallback(doc, getNow())) {
                await writeStateThenViews(doc, stateVersion);
                pumpErrorCount = 0;
              }
              again = true;
              continue;
            }
            const aiState = ensureAiState(doc);
            aiState.status = aiRes.billingStatus;
            aiState.errorCount = 0;
            consecutiveAiErrors = 0;
            await writeStateThenViews(doc, stateVersion);
            pumpErrorCount = 0;
            if (room.connection() !== 'online' || !safeLead().self) continue;
            const wakeAt = nextWakeAt(doc, getNow());
            armTimer(wakeAt);
            if (doc.nightPlan && wakeAt !== null && getNow() >= wakeAt) {
              again = true;
              continue;
            }
            break;
          }
          if (aiRes.aiStopped) {
            // Night AI errors/interrupts and full-human offline takeovers must NEVER write public error
            // (which would leak which role is AI or who disconnected): fall back silently and keep ready.
            if (inNightBeforeAi || isAllHumanTable(doc.state)) {
              if (applySilentAiFallback(doc, getNow())) {
                await writeStateThenViews(doc, stateVersion);
                pumpErrorCount = 0;
                if (room.connection() !== 'online' || !safeLead().self) continue;
                await ensureRoomPresence(doc);
                await syncTurnsComponent(doc);
              }
              again = true;
              continue;
            }
            const aiState = recordDaytimeAiError(doc, aiRes.aiStopped.step);
            aiState.stoppedStep = aiRes.aiStopped.step;
            await writeStateThenViews(doc, stateVersion);
            pumpErrorCount = 0;
            if (room.connection() !== 'online' || !safeLead().self) continue;
            const wakeAt = nextWakeAt(doc, getNow());
            armTimer(wakeAt);
            if (doc.nightPlan && wakeAt !== null && getNow() >= wakeAt) {
              again = true;
              continue;
            }
            break;
          }
          if (aiRes.aiFailed) {
            const aiState = ensureAiState(doc);
            const failedStep = aiRes.aiFailed.step;
            if (failedStep && aiState.autoRetriedStep !== failedStep) {
              // Persist autoRetriedStep into shared wolf.state BEFORE sending the single automatic rerun
              // so reload or lead handover never starts another automatic retry round for this step.
              aiState.autoRetriedStep = failedStep;
              aiState.autoRetryAttempt = aiRes.aiFailed.attempt;
              aiState.autoRetryRepairText = aiRes.aiFailed.repairText;
              aiState.errorCount = 0;
              consecutiveAiErrors = 0;
              await writeStateThenViews(doc, stateVersion);
              pumpErrorCount = 0;
              if (room.connection() !== 'online' || !safeLead().self) continue;
              again = true;
              continue;
            }
            if (inNightBeforeAi || isAllHumanTable(doc.state)) {
              if (applySilentAiFallback(doc, getNow())) {
                await writeStateThenViews(doc, stateVersion);
                pumpErrorCount = 0;
                if (room.connection() !== 'online' || !safeLead().self) continue;
                await ensureRoomPresence(doc);
                await syncTurnsComponent(doc);
              }
              again = true;
              continue;
            }
            recordDaytimeAiError(doc, failedStep || (current(doc.state) ? aiStepKey(doc.state, current(doc.state), doc.matchSeq ?? 1) : null));
            await writeStateThenViews(doc, stateVersion);
            pumpErrorCount = 0;
            if (room.connection() !== 'online' || !safeLead().self) continue;
            const wakeAt = nextWakeAt(doc, getNow());
            armTimer(wakeAt);
            if (doc.nightPlan && wakeAt !== null && getNow() >= wakeAt) {
              again = true;
              continue;
            }
            break;
          }
          if (aiRes.transientError) {
            consecutiveAiErrors += 1;
            const aiState = ensureAiState(doc);
            aiState.errorCount = consecutiveAiErrors;
            if (maxAiTransientErrors > 0 && consecutiveAiErrors >= maxAiTransientErrors) {
              if (inNightBeforeAi || isAllHumanTable(doc.state)) {
                if (applySilentAiFallback(doc, getNow())) {
                  await writeStateThenViews(doc, stateVersion);
                  pumpErrorCount = 0;
                  if (room.connection() !== 'online' || !safeLead().self) continue;
                  await ensureRoomPresence(doc);
                  await syncTurnsComponent(doc);
                }
                again = true;
                continue;
              }
              recordDaytimeAiError(doc, current(doc.state) ? aiStepKey(doc.state, current(doc.state), doc.matchSeq ?? 1) : null);
              await writeStateThenViews(doc, stateVersion);
              pumpErrorCount = 0;
              if (room.connection() !== 'online' || !safeLead().self) continue;
              const wakeAt = nextWakeAt(doc, getNow());
              armTimer(wakeAt);
              if (doc.nightPlan && wakeAt !== null && getNow() >= wakeAt) {
                again = true;
                continue;
              }
              break;
            }
            const wake = nextWakeAt(doc, getNow());
            const retryAt = getNow() + 500;
            again = false;
            armTimer(wake !== null ? Math.min(wake, retryAt) : retryAt);
            break;
          }
          if (aiRes.dirty) {
            consecutiveAiErrors = 0;
            const aiState = ensureAiState(doc);
            aiState.errorCount = 0;
            aiState.autoRetriedStep = null;
            aiState.autoRetryAttempt = 0;
            aiState.autoRetryRepairText = null;
            aiState.retryStep = null;
            aiState.activeRetry = null;
            aiState.stoppedStep = null;
            if (aiState.status === 'error') aiState.status = 'ready';
            await writeStateThenViews(doc, stateVersion);
            pumpErrorCount = 0;
            if (room.connection() !== 'online' || !safeLead().self) continue;
            await ensureRoomPresence(doc);
            await syncTurnsComponent(doc);
            again = true;
            continue;
          }

          // 8. Schedule next wake-up for fixed night windows / dawnAt / deadlines.
          pumpErrorCount = 0;
          armTimer(nextWakeAt(doc, getNow()));
        } catch (err) {
          if (drainedMessages) messagesDirty = true;
          if (err?.code === 'RATE_LIMITED') {
            pumpErrorCount += 1;
            const delay = Math.min(2000, 250 * (2 ** Math.min(pumpErrorCount - 1, 3)));
            again = false;
            armTimer(getNow() + delay);
            break;
          }
          if (isBenignLeadError(err)) {
            if (room.connection() !== 'online' || !safeLead().self) {
              pumpErrorCount = 0;
              clearTimer();
              if (!again) break;
              continue;
            }
            pumpErrorCount += 1;
            // Allow at most 1 immediate retry on the first OUTDATED or concurrent reconnect
            // notification (`again === true`); subsequent consecutive failures back off via timer.
            if (pumpErrorCount === 1 && (err?.code === 'OUTDATED' || again)) {
              again = true;
              continue;
            }
            const baseMs = err?.code === 'OUTDATED' ? 50 : 100;
            const delay = Math.min(2000, baseMs * (2 ** Math.min(pumpErrorCount - 1, 4)));
            again = false;
            armTimer(getNow() + delay);
            break;
          }
          throw err;
        }
      } while (again && !disposed && !ended);
    } finally {
      running = false;
      const needRerun = again && !disposed && !ended;
      again = false;
      if (needRerun) {
        queueMicrotask(() => {
          if (!disposed && !ended) void pump();
        });
      }
      const cbs = pendingCallbacks;
      pendingCallbacks = [];
      for (const fn of cbs) fn();
    }
  }

  async function waitForPump() {
    await pump();
    while (running && !disposed) {
      await new Promise((resolve) => pendingCallbacks.push(resolve));
    }
  }

  function view() {
    const info = safeInfo();
    const pub = safeGet(publicKey);
    if (!pub) return null;
    const selfId = info?.self ?? null;
    const priv = selfId ? (safeGet(seatKeyOf(selfId)) ?? null) : null;
    const out = assembleSeatView(pub, priv);
    if (out && info?.leadPaused === true) {
      // Platform paused auto lead handover: freeze visible countdowns so UI does not tick down.
      if (out.myTurn) out.myTurn.until = null;
      if (out.idle?.status === 'prompting') out.idle.promptDeadlineAt = null;
    }
    return out;
  }

  function leadState() {
    if (!safeLead().self) return null;
    const raw = safeGet(stateKey);
    return raw ? clone(raw) : null;
  }

  const unsubs = [];
  const sub = (ev, handler) => {
    const u = sdk.on(ev, (payload) => {
      if (!disposed) handler(payload);
    });
    if (typeof u === 'function') unsubs.push(u);
  };

  sub('room:lead', () => {
    if (!safeLead().self) {
      pendingAiStatus = null;
      pendingManualRetry = false;
      // Do NOT abort `controller.signal` on lead loss: aborting cancels the in-flight
      // `room.ai.run` call that the new lead attaches to via the same step key.
      if (aiInFlight) aiInFlight.reason = 'lead_lost';
    }
    messagesDirty = true;
    void pump();
  });
  sub('room:change', () => {
    const pausedNow = Boolean(safeInfo()?.leadPaused);
    if (pausedNow !== lastLeadPaused) {
      lastLeadPaused = pausedNow;
      emitView();
    }
    abortInFlightForReturningHuman();
    messagesDirty = true;
    void pump();
  });
  sub('room:ai', (ev) => {
    if (!hasRoomAi()) return;
    const raw = typeof ev?.status === 'string' ? ev.status : room.ai.status();
    if (!raw || !ROOM_AI_STATUSES.has(raw)) return;
    if (raw === 'ready') pendingAiWake = true;
    if (!safeLead().self) return;
    const cur = safeGet(stateKey)?.ai?.status;
    if (cur === 'fallback') return;
    if (ROOM_AI_UNAVAILABLE_STATUSES.has(raw)) {
      pendingAiWake = false;
      if (cur !== raw) void updateAiStatus(raw).catch(() => {});
      return;
    }
    if (raw === 'ready') {
      if (cur === 'paused' || ROOM_AI_UNAVAILABLE_STATUSES.has(cur)) {
        void updateAiStatus('ready').catch(() => {});
      } else {
        void pump();
      }
    }
  });
  sub('room:message', (m) => {
    if (m.to === 'lead' && m.data?.$wolf === prefix) {
      messagesDirty = true;
      void pump();
    }
  });
  sub('room:data', (ev) => {
    const selfId = safeInfo()?.self;
    if (ev.key === publicKey || (selfId && ev.key === seatKeyOf(selfId))) {
      emitView();
    } else if (ev.key === stateKey && writingStateDepth === 0 && !running && safeLead().self) {
      void pump();
    }
  });
  sub('room:end', () => {
    ended = true;
    pumpErrorCount = 0;
    abortInFlightAi('ended');
    clearTimer();
  });

  if (seats && typeof seats.subscribe === 'function') {
    const u = seats.subscribe(() => {
      if (!disposed && safeLead().self) {
        abortInFlightForReturningHuman();
        void pump();
      }
    });
    if (typeof u === 'function') unsubs.push(u);
  }

  async function updateAiStatus(status) {
    if (!AI_STATUSES.has(status)) throw new TypeError(`Invalid AI status: ${status}`);
    if (!safeLead().self) {
      const err = new Error('NOT_ALLOWED');
      err.code = 'NOT_ALLOWED';
      throw err;
    }
    pendingAiStatus = status;
    // Let an already in-flight AI response finish when funding/pause changes;
    // only explicitly switching to free local fallback aborts in-flight work.
    if (status === 'fallback') {
      abortInFlightAi('ai_status');
    }
    await waitForPump();
    return view();
  }

  if (safeInfo() && safeLead().self && safeGet(stateKey)) {
    void pump();
  }

  return {
    keyPrefix: prefix,
    view,
    leadState,
    tick: () => waitForPump(),
    sync: () => waitForPump(),

    subscribe(fn) {
      if (typeof fn !== 'function') throw new TypeError('subscribe listener must be a function');
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },

    /**
     * Lead deals and starts a multiplayer match. Reads seat assignments from `seats` if injected
     * and `seatMembers` is omitted, or accepts explicit `seatMembers: { seat_1: memberId, ... }`.
     */
    async startMatch({
      players,
      level = 'easy',
      prefer = 'random',
      lang = 'en',
      seed = `wolf-${getNow()}`,
      seatMembers: explicitSeatMembers = null,
      seatRng = null,
      allowAiSeats = true,
      dealMs: matchDealMs,
      cast: rawCast,
      pack,
      mix,
    } = {}) {
      if (!safeLead().self) {
        const err = new Error('NOT_ALLOWED');
        err.code = 'NOT_ALLOWED';
        throw err;
      }

      let rawSeatMembers = explicitSeatMembers ? { ...explicitSeatMembers } : null;
      let n = players;
      let ls = null;

      if (!rawSeatMembers && seats) {
        if (typeof seats.sync === 'function') await seats.sync();
        ls = seats.leadState?.();
        if (ls && !ls.locked && typeof seats.lock === 'function') {
          await seats.lock({ aiFill: Boolean(allowAiSeats) });
          ls = seats.leadState?.();
        }
        if (ls && !ls.hideOffline && typeof seats.setHideOffline === 'function') {
          await seats.setHideOffline(true);
        }
        if (ls) {
          n = n ?? ls.seatIds.length;
          rawSeatMembers = {};
          for (const seat of ls.seats) {
            if (seat.kind === 'human' && seat.memberId) {
              rawSeatMembers[seat.seatId] = seat.memberId;
            }
          }
        }
      } else if (seats && typeof seats.leadState === 'function') {
        ls = seats.leadState();
      }

      if (!rawSeatMembers) {
        const nonSpecs = safeMembers()
          .filter((m) => !m.spectator)
          .sort((a, b) => a.joinedAt - b.joinedAt || (a.id < b.id ? -1 : 1));
        n = n ?? Math.max(6, nonSpecs.length);
        rawSeatMembers = {};
        nonSpecs.slice(0, n).forEach((m, i) => {
          rawSeatMembers[ALL_SEATS[i]] = m.id;
        });
      }

      n = n ?? Math.max(6, Object.keys(rawSeatMembers).length);
      if (!BOARDS[n]?.[level]) {
        throw new Error(`Invalid board: players=${n}, level=${level}`);
      }

      // Built-in cast override: validate against pre-shuffle table seats before permuting together with seatMembers.
      const tableSeats = ALL_SEATS.slice(0, n);
      let validCast = null;
      if (!pack && !mix && rawCast && typeof rawCast === 'object' && !Array.isArray(rawCast)) {
        const entries = Object.entries(rawCast);
        const used = new Set();
        let okCast = entries.length > 0;
        for (const [seatId, key] of entries) {
          if (!tableSeats.includes(seatId) || typeof key !== 'string' || !Object.hasOwn(PERSONAS, key) || used.has(key)) {
            okCast = false;
            break;
          }
          used.add(key);
        }
        if (okCast) validCast = Object.fromEntries(entries);
      }

      // Uniformly shuffle all human + AI seats at deal time with randomness independent of role `seed`.
      // Discard the permutation immediately after mapping so no seed/permutation ever enters room state.
      const perm = uniformSeatPermutation(n, seatRng);
      const seatMembers = {};
      const shuffledCast = validCast ? {} : null;
      for (let newIdx = 0; newIdx < n; newIdx++) {
        const oldSeatId = tableSeats[perm[newIdx]];
        const newSeatId = tableSeats[newIdx];
        if (rawSeatMembers[oldSeatId]) {
          seatMembers[newSeatId] = rawSeatMembers[oldSeatId];
        }
        if (shuffledCast && Object.hasOwn(validCast, oldSeatId)) {
          shuffledCast[newSeatId] = validCast[oldSeatId];
        }
      }

      const lobbyNamesByMember = new Map();
      if (ls && Array.isArray(ls.seats)) {
        for (const sRow of ls.seats) {
          if (sRow.kind === 'human' && sRow.memberId && sRow.name) {
            lobbyNamesByMember.set(sRow.memberId, sRow.name);
          }
        }
      }
      const memberNamesById = new Map();
      for (const m of safeMembers()) {
        if (m.id && m.name) memberNamesById.set(m.id, m.name);
      }
      const seatNames = {};
      for (const seatId of tableSeats) {
        const memberId = seatMembers[seatId];
        if (!memberId) continue;
        const displayName = lobbyNamesByMember.get(memberId) ?? memberNamesById.get(memberId) ?? '';
        if (displayName) seatNames[seatId] = displayName;
      }

      // Ensure platform hides online/away presence from non-lead members before night starts.
      const info = safeInfo();
      if (info && info.presence !== 'lead') {
        try { await room.update({ presence: 'lead' }); } catch { /* ignore */ }
      }

      // Preserve doneSeq from any prior messages in this room so old lobby messages are skipped.
      const existing = safeGet(stateKey);
      let doneSeq = existing?.doneSeq ?? 0;
      const { lastSeq } = await readNewMessages(doneSeq);
      doneSeq = Math.max(doneSeq, lastSeq);

      const humans = tableSeats.filter((id) => Boolean(seatMembers[id]));
      if (!allowAiSeats && humans.length < n) {
        const err = new Error('NOT_ALLOWED');
        err.code = 'NOT_ALLOWED';
        throw err;
      }
      const doc = {
        v: 1,
        rev: (existing?.rev ?? 0) + 1,
        matchSeq: (existing?.matchSeq ?? 0) + 1,
        seed: String(seed),
        rng: seedRng(seed),
        state: def.initial(String(seed)),
        seatMembers,
        seatNames,
        doneSeq,
        forwardedSeqs: [],
        pendingForwards: [],
        nightPlan: null,
        dayStepKey: null,
        dayDeadlineAt: null,
        idle: {
          status: 'active',
          lastTrackedDay: 0,
          hadHumanSinceLastDay: false,
          promptDeadlineAt: null,
          pausedAt: null,
          pausedDayRemainingMs: null,
        },
        ai: {
          status: 'ready',
          errorCount: 0,
        },
      };

      const dealArgs = {
        players: n,
        level,
        prefer,
        lang,
        humans,
        ...(shuffledCast ? { cast: shuffledCast } : {}),
        ...(pack ? { pack } : {}),
        ...(mix ? { mix } : {}),
      };
      const dealt = runCmd(doc, 'deal', dealArgs);
      if (!dealt.ok) throw new Error(dealt.error);

      const now = getNow();
      maybeInitNightPlan(doc, now, matchDealMs !== undefined ? matchDealMs : dealMs);

      await writeStateThenViews(doc, safeVer(stateKey));
      if (room.connection() !== 'online' || !safeLead().self) return view();
      await syncTurnsComponent(doc);
      await waitForPump();
      return view();
    },

    /**
     * Player sends an action to the lead. Speech and wolf night chat carry user-authored text
     * in `sdk.room.send({ text })` so platform moderation & reporting cover both day and wolf chat.
     */
    async act(cmd, payload = {}) {
      if (!PLAYER_COMMANDS.has(cmd)) {
        throw new TypeError(`Unknown player command: ${cmd}`);
      }
      const info = safeInfo();
      if (!info) {
        const err = new Error('NOT_IN_ROOM');
        err.code = 'NOT_IN_ROOM';
        throw err;
      }
      const seat = payload.seat ?? view()?.viewer;
      if (typeof seat !== 'string' || !ALL_SEATS.includes(seat)) {
        throw new TypeError('act requires a valid seat');
      }

      const data = { $wolf: prefix, t: 'act', cmd, seat };
      const msg = { to: 'lead', data, keep: true };

      if (cmd === 'speak') {
        const rawText = String(payload.text ?? '').trim();
        if (rawText.length > 0) msg.text = rawText;
      } else if (cmd === 'night_choice') {
        data.use = payload.use;
        data.target = payload.target ?? null;
        const rawSay = String(payload.say ?? '').trim();
        if (rawSay.length > 0) msg.text = rawSay;
      } else if (cmd === 'signal') {
        data.key = payload.key;
      } else if (cmd === 'run') {
        data.join = Boolean(payload.join);
      } else if (cmd === 'vote') {
        data.target = payload.target ?? null;
      } else if (cmd === 'choose') {
        data.target = payload.target ?? null;
        if (payload.dir !== undefined) data.dir = payload.dir;
      }

      const res = await room.send(msg);
      if (safeLead().self) {
        messagesDirty = true;
        await waitForPump();
      }
      return res;
    },

    /**
     * Any member currently in the room (living player, eliminated player, or spectator)
     * resumes the match from an idle prompt or pause. Safe to call repeatedly or concurrently.
     */
    async resume() {
      const info = safeInfo();
      if (!info) {
        const err = new Error('NOT_IN_ROOM');
        err.code = 'NOT_IN_ROOM';
        throw err;
      }
      const res = await room.send({ to: 'lead', data: { $wolf: prefix, t: 'resume' }, keep: true });
      if (safeLead().self) {
        messagesDirty = true;
        await waitForPump();
      }
      return res;
    },

    /**
     * Any member currently in the room reports active non-turn interaction (spectator guess,
     * reading/pressing continue) so the current day-to-day cycle does not pause. Also resumes
     * if currently prompting or paused.
     */
    async touch() {
      const info = safeInfo();
      if (!info) {
        const err = new Error('NOT_IN_ROOM');
        err.code = 'NOT_IN_ROOM';
        throw err;
      }
      const res = await room.send({ to: 'lead', data: { $wolf: prefix, t: 'active' }, keep: true });
      if (safeLead().self) {
        messagesDirty = true;
        await waitForPump();
      }
      return res;
    },

    /** Lead-only explicit takeover/handback override (delegates to `seats` when attached). */
    async setTakeover(seatId, on = true) {
      if (!safeLead().self) {
        const err = new Error('NOT_ALLOWED');
        err.code = 'NOT_ALLOWED';
        throw err;
      }
      const raw = safeGet(stateKey);
      if (seats && typeof seats.setTakeover === 'function') {
        const memberId = raw?.seatMembers?.[seatId] ?? null;
        const ls = typeof seats.leadState === 'function' ? seats.leadState() : null;
        const lobbySeatId = lobbySeatOfMember(ls, memberId)?.seatId ?? seatId;
        await seats.setTakeover(lobbySeatId, Boolean(on));
        await waitForPump();
        return;
      }
      const stateVersion = safeVer(stateKey);
      if (!raw) return;
      const doc = clone(raw);
      const cmd = on ? 'takeover' : 'handback';
      if (runCmd(doc, cmd, { seat: seatId }).ok) {
        await writeStateThenViews(doc, stateVersion);
        await waitForPump();
      }
    },

    /** Lead-only: sync room AI billing/availability status (e.g. from platform funding updates). */
    setAiStatus: (status) => updateAiStatus(status),
    /** Lead-only: retry after AI errors/stopped (no-op while a call is already in flight or status is not blocked). */
    async retryAi() {
      if (!safeLead().self) {
        const err = new Error('NOT_ALLOWED');
        err.code = 'NOT_ALLOWED';
        throw err;
      }
      const cur = safeGet(stateKey)?.ai?.status;
      if (aiInFlight || pendingAiStatus !== null || !AI_BLOCKING_STATUSES.has(cur)) {
        return view();
      }
      pendingManualRetry = true;
      return updateAiStatus('ready');
    },
    /** Lead-only: manually stop an in-flight daytime AI call (never aborts Night anti-leak flow). */
    async stopAi() {
      if (!safeLead().self) {
        const err = new Error('NOT_ALLOWED');
        err.code = 'NOT_ALLOWED';
        throw err;
      }
      const raw = safeGet(stateKey);
      if (!raw || raw.nightPlan || !aiInFlight) return view();
      abortInFlightAi('user_stop');
      await waitForPump();
      return view();
    },
    /** Lead-only: switch remaining AI turns in this match to deterministic free fallback moves. */
    useFallbackAi: () => updateAiStatus('fallback'),

    destroy() {
      disposed = true;
      // Do NOT abort controller.signal on page teardown/reload: aborting cancels the in-flight
      // room.ai.run call that the reloaded page or next lead attaches to via the same step key.
      if (aiInFlight) {
        if (aiInFlight.nightTimer !== null) {
          try { cancelSchedule(aiInFlight.nightTimer); } catch { /* ignore */ }
          aiInFlight.nightTimer = null;
        }
        aiInFlight.reason = 'destroy';
      }
      clearNightPrefetches();
      clearTimer();
      listeners.clear();
      for (const u of unsubs) {
        try { u(); } catch { /* ignore */ }
      }
      unsubs.length = 0;
    },
  };
}
