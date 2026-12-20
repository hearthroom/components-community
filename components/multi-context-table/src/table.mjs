// Headless core of official/multi-context-table.
// Pure JSON TableState suitable for direct storage inside game-core state and
// deterministic mutations inside command.apply(draft, args, ctx). No DOM, no network,
// zero wall-clock or nondeterministic randomness.

import {
  assertBoundedString,
  assertChannel,
  assertId,
  assertInstanceKey,
  assertRunId,
  cloneJson,
  deepFreeze,
  fnv1a64Hex,
  fail,
  isPlainObject,
  makeInstanceKey,
  sanitizeExtraVars,
  truncateText,
  utf8Bytes,
} from './guard.mjs';
import { validateSeatTarget } from './target.mjs';

export const TABLE_STATE_VERSION = 1;

export const DEFAULT_LIMITS = Object.freeze({
  maxEvents: 120,
  maxStateBytes: 32768,
  maxTextChars: 240,
  maxThoughtChars: 160,
  maxMetaBytes: 512,
});

const MAX_PHASE_CHARS = 48;
// The chronicle's first entry only moves in steps of this many evicted events, so the prompt
// prefix a provider caches survives eviction instead of changing on every new event.
export const DEFAULT_CHRONICLE_STEP = 24;

/** A visible event as one chronicle line: who said or did what, never seq or audience. */
export function defaultChronicleRow(e) {
  const target = e.target ?? e.action?.target ?? null;
  return {
    round: e.round, phase: e.phase, channel: e.channel, from: e.speaker, kind: e.kind,
    ...(e.text ? { text: e.text } : {}), ...(target ? { target } : {}),
  };
}
const MAX_KIND_CHARS = 48;
const MAX_LABEL_CHARS = 64;

// Card channel (platform event stream) limits, matching the server's append validation.
export const CHANNEL_TEXT_MAX_BYTES = 2048;
export const CHANNEL_APPEND_MAX = 64;
const CHANNEL_KIND_RE = /^[A-Za-z0-9_-]{1,48}$/;
const CHANNEL_MAX_TAGS = 16;
/** The audience tag every public event carries; each AI seat's declaration selects it. */
export const CHANNEL_PUBLIC_TAG = 'public';
const BRIEF_KIND = 'brief';

/** The stable instance key of an AI seat on a channel table: one instance per declaration. */
export function channelInstanceKey(contextId) {
  return makeInstanceKey('channel', assertId(contextId, 'contextId'));
}

const RESERVED_VAR_KEYS = new Set([
  'seatId',
  'runId',
  'instanceKey',
  'alive',
  'aliveSeats',
  'cursor',
  'lastSeenSeq',
  'evictedThroughSeq',
  'deltaTruncated',
  'delta',
]);

function normalizeLimits(raw) {
  if (raw === undefined || raw === null) return { ...DEFAULT_LIMITS };
  if (!isPlainObject(raw)) fail('limits must be an object');
  const out = { ...DEFAULT_LIMITS };
  for (const key of Object.keys(DEFAULT_LIMITS)) {
    if (raw[key] === undefined) continue;
    if (!Number.isInteger(raw[key]) || raw[key] < 1) fail(`limits.${key} must be a positive integer`);
    out[key] = raw[key];
  }
  return out;
}

function normalizeChannels(seatId, channels) {
  if (!Array.isArray(channels)) fail(`seat ${seatId} channels must be an array`);
  const seen = new Set();
  const out = [];
  for (const ch of channels) {
    assertChannel(ch, `seat ${seatId} channel`);
    if (ch.startsWith('private:')) {
      const owner = ch.slice('private:'.length);
      if (owner !== seatId) {
        fail(`seat ${seatId} cannot subscribe to private channel "${ch}"`);
      }
    }
    if (!seen.has(ch)) {
      seen.add(ch);
      out.push(ch);
    }
  }
  return out;
}

function normalizeSeats(runId, seats, channel = false) {
  if (!Array.isArray(seats) || !seats.length) fail('seats must list at least one seat');
  const seenIds = new Set();
  const seenInstances = new Set();
  return seats.map((raw, i) => {
    if (!isPlainObject(raw)) fail(`seat ${i} must be an object`);
    const seatId = assertId(raw.seatId, `seat[${i}].seatId`);
    if (seenIds.has(seatId)) fail(`duplicate seatId "${seatId}"`);
    seenIds.add(seatId);
    if (typeof raw.isHuman !== 'boolean') fail(`seat ${seatId} needs boolean isHuman`);
    const isHuman = raw.isHuman;
    const contextId = isHuman
      ? null
      : (raw.contextId === undefined || raw.contextId === null ? null : assertId(raw.contextId, `seat ${seatId}.contextId`));
    if (channel && !isHuman && contextId === null) fail(`seat ${seatId} needs a contextId on a channel table`);
    if (channel && contextId === CHANNEL_PUBLIC_TAG) fail(`seat ${seatId} cannot use contextId "${CHANNEL_PUBLIC_TAG}" on a channel table`);
    // On a channel table the platform keeps each seat's memory per timeline, so a seat keeps
    // one instance across loads and new games instead of a key per run.
    const instanceKey = isHuman
      ? null
      : (channel
          ? channelInstanceKey(contextId)
          : (raw.instanceKey === undefined || raw.instanceKey === null
              ? makeInstanceKey(runId, seatId)
              : assertInstanceKey(raw.instanceKey)));
    if (instanceKey !== null) {
      if (seenInstances.has(instanceKey)) {
        fail(channel
          ? `contextId "${contextId}" is used by two seats; a channel table needs one declaration per AI seat`
          : `duplicate instanceKey "${instanceKey}"`);
      }
      seenInstances.add(instanceKey);
    }
    const channels = normalizeChannels(seatId, raw.channels ?? ['public']);
    let label = null;
    if (raw.label !== undefined && raw.label !== null && raw.label !== '') {
      label = assertBoundedString(raw.label, `seat ${seatId}.label`, MAX_LABEL_CHARS);
    }
    const alive = raw.alive === undefined ? true : Boolean(raw.alive);
    const eliminatedAtSeq = alive
      ? null
      : (Number.isInteger(raw.eliminatedAtSeq) && raw.eliminatedAtSeq >= 0 ? raw.eliminatedAtSeq : 0);
    return { seatId, isHuman, contextId, instanceKey, channels, label, alive, eliminatedAtSeq };
  });
}

function isTableState(value) {
  return isPlainObject(value) &&
    value.version === TABLE_STATE_VERSION &&
    typeof value.runId === 'string' &&
    Array.isArray(value.seats) &&
    Array.isArray(value.events) &&
    isPlainObject(value.cursors);
}

function validateTableState(state) {
  if (!isTableState(state)) fail('invalid TableState snapshot');
  assertRunId(state.runId);
  if (!Number.isInteger(state.nextSeq) || state.nextSeq < 1) fail('state.nextSeq must be an integer >= 1');
  if (state.evictedThroughSeq === undefined) state.evictedThroughSeq = 0;
  if (!Number.isInteger(state.evictedThroughSeq) || state.evictedThroughSeq < 0 || state.evictedThroughSeq >= state.nextSeq) {
    fail('state.evictedThroughSeq is out of range');
  }
  if (state.activeSeat === undefined) state.activeSeat = null;
  normalizeLimits(state.limits);
  if (state.channel !== undefined && (!Number.isSafeInteger(state.channel) || state.channel < 1)) {
    fail('state.channel must be a match number >= 1 when present');
  }
  const seatIds = new Set();
  const instanceKeys = new Set();
  for (const s of state.seats) {
    if (!isPlainObject(s)) fail('invalid seat in state');
    assertId(s.seatId, 'state seatId');
    if (seatIds.has(s.seatId)) fail(`duplicate seatId "${s.seatId}" in state`);
    seatIds.add(s.seatId);
    if (typeof s.isHuman !== 'boolean') fail(`state seat "${s.seatId}" needs boolean isHuman`);
    if (s.contextId !== null && s.contextId !== undefined) assertId(s.contextId, `state seat "${s.seatId}".contextId`);
    if (s.instanceKey !== null && s.instanceKey !== undefined) {
      assertInstanceKey(s.instanceKey);
      if (instanceKeys.has(s.instanceKey)) fail(`duplicate instanceKey "${s.instanceKey}" in state`);
      instanceKeys.add(s.instanceKey);
    }
    if (typeof s.alive !== 'boolean') fail(`state seat "${s.seatId}" needs boolean alive`);
    if (s.eliminatedAtSeq !== null && (!Number.isInteger(s.eliminatedAtSeq) || s.eliminatedAtSeq < 0)) {
      fail(`state seat "${s.seatId}" has invalid eliminatedAtSeq`);
    }
    normalizeChannels(s.seatId, s.channels);
  }
  if (state.activeSeat !== null && !seatIds.has(state.activeSeat)) {
    fail(`state.activeSeat "${state.activeSeat}" references unknown seat`);
  }
  for (const [seatId, cursor] of Object.entries(state.cursors)) {
    if (!seatIds.has(seatId)) fail(`cursor references unknown seat "${seatId}"`);
    if (!Number.isInteger(cursor) || cursor < 0 || cursor >= state.nextSeq) {
      fail(`cursor for "${seatId}" is out of range`);
    }
  }
  for (const e of state.events) {
    if (!isPlainObject(e) || !Number.isInteger(e.seq) || e.seq < 1 || !Array.isArray(e.audience)) {
      fail('invalid event in state');
    }
    if (typeof e.channel !== 'string' || !e.channel) fail('invalid event channel in state');
    for (const id of e.audience) {
      if (!seatIds.has(id)) fail(`event ${e.seq} audience references unknown seat "${id}"`);
      if (e.channel.startsWith('private:') && id !== e.channel.slice('private:'.length)) {
        fail(`event ${e.seq} private channel "${e.channel}" audience cannot include "${id}"`);
      }
      if (e.kind === 'thought' && id !== e.speaker) {
        fail(`event ${e.seq} thought audience cannot include "${id}"`);
      }
    }
  }
  return state;
}

/** Creates a fresh plain-JSON TableState for storage inside game-core state. */
export function createTableState(config) {
  if (!isPlainObject(config)) fail('config must be an object');
  const runId = assertRunId(config.runId);
  const limits = normalizeLimits(config.limits);
  if (config.channel !== undefined && typeof config.channel !== 'boolean') fail('config.channel must be a boolean');
  const channel = config.channel === true;
  const seats = normalizeSeats(runId, config.seats, channel);
  // A stream event names at most 16 audiences; a table event some but not all AI seats see
  // names each of them.
  if (channel && seats.filter((s) => !s.isHuman).length > CHANNEL_MAX_TAGS) {
    fail(`a channel table seats at most ${CHANNEL_MAX_TAGS} AI seats`);
  }
  const cursors = {};
  for (const s of seats) cursors[s.seatId] = 0;
  return {
    version: TABLE_STATE_VERSION,
    runId,
    nextSeq: 1,
    evictedThroughSeq: 0,
    activeSeat: null,
    limits,
    seats,
    events: [],
    cursors,
    // The match number: resetRun starts the next match, so the stream starts over with it.
    ...(channel ? { channel: 1 } : {}),
  };
}

function publicEventView(record) {
  const out = {
    seq: record.seq,
    round: record.round,
    phase: record.phase,
    channel: record.channel,
    speaker: record.speaker,
    kind: record.kind,
    text: record.text,
    target: record.target,
  };
  if (record.action !== undefined) {
    out.action = cloneJson(record.action, 'action');
  }
  return deepFreeze(out);
}

/**
 * Attaches table operations to an existing plain-JSON TableState (including a mutable
 * game-core command draft). Read methods never mutate state; write methods update the
 * JSON state deterministically in place.
 */
export function attachTable(state) {
  validateTableState(state);

  const findSeat = (seatId) => {
    const s = state.seats.find((x) => x.seatId === seatId);
    if (!s) fail(`unknown seatId "${seatId}"`);
    return s;
  };
  const hasSeat = (seatId) => state.seats.some((x) => x.seatId === seatId);

  function resolveAudience({ channel, speaker, kind, visibleTo }) {
    if (kind === 'thought') {
      const seat = findSeat(speaker);
      const expected = `private:${speaker}`;
      if (channel !== expected) {
        fail(`thought events must use channel "${expected}" (got "${channel}")`);
      }
      if (visibleTo !== undefined) {
        if (!Array.isArray(visibleTo) || visibleTo.some((id) => id !== speaker)) {
          fail(`thought events may only be visible to speaker "${speaker}"`);
        }
      }
      return seat.alive ? [speaker] : [];
    }

    if (channel.startsWith('private:')) {
      const owner = channel.slice('private:'.length);
      const seat = findSeat(owner);
      if (visibleTo !== undefined) {
        if (!Array.isArray(visibleTo) || visibleTo.some((id) => id !== owner)) {
          fail(`channel "${channel}" may only be visible to "${owner}"`);
        }
      }
      return seat.alive ? [owner] : [];
    }

    if (channel === 'public' && visibleTo !== undefined) {
      fail('channel "public" cannot be scoped with visibleTo; use a group or private:<seatId> channel');
    }

    if (visibleTo !== undefined) {
      if (!Array.isArray(visibleTo)) fail('visibleTo must be an array of seatIds');
      const set = new Set();
      for (const id of visibleTo) {
        const seat = findSeat(id);
        if (seat.alive) set.add(seat.seatId);
      }
      return [...set].sort();
    }

    return state.seats
      .filter((s) => s.alive && s.channels.includes(channel))
      .map((s) => s.seatId)
      .sort();
  }

  function normalizeAction(rawAction) {
    if (rawAction === undefined || rawAction === null) return undefined;
    if (!isPlainObject(rawAction)) fail('action must be an object');
    const kind = assertBoundedString(rawAction.kind, 'action.kind', MAX_KIND_CHARS);
    const out = { kind };
    if (rawAction.target !== undefined) {
      if (rawAction.target !== null) {
        if (typeof rawAction.target !== 'string' || !hasSeat(rawAction.target)) {
          fail(`action.target "${String(rawAction.target)}" must be a known seatId or null`);
        }
      }
      out.target = rawAction.target;
    }
    if (rawAction.meta !== undefined) {
      const meta = cloneJson(rawAction.meta, 'action.meta');
      if (!isPlainObject(meta)) fail('action.meta must be a plain object');
      const size = utf8Bytes(JSON.stringify(meta));
      if (size > state.limits.maxMetaBytes) {
        fail(`action.meta exceeds maxMetaBytes (${size} > ${state.limits.maxMetaBytes})`);
      }
      out.meta = meta;
    }
    return out;
  }

  // On a channel table the events kept here are the game's own record (screen, votes); the
  // seats' memory is the platform stream. Eviction there skips seat briefs, which a fresh
  // stream needs again.
  const evictable = (e) => !e.keep;

  function evictOne() {
    const i = state.events.findIndex(evictable);
    if (i < 0) return false;
    const [dropped] = state.events.splice(i, 1);
    if (dropped.seq > state.evictedThroughSeq) state.evictedThroughSeq = dropped.seq;
    return true;
  }

  function evictIfOverLimits() {
    while (state.events.length > state.limits.maxEvents) {
      if (!evictOne()) return;
    }
    const maxBytes = state.limits.maxStateBytes ?? DEFAULT_LIMITS.maxStateBytes;
    while (state.events.length > 1 && utf8Bytes(JSON.stringify(state)) > maxBytes) {
      if (!evictOne()) return;
    }
  }

  function pushEvent(event) {
    if (!isPlainObject(event)) fail('event must be an object');
    if (!Number.isInteger(event.round) || event.round < 0) fail('event.round must be a non-negative integer');
    const phase = assertBoundedString(event.phase, 'event.phase', MAX_PHASE_CHARS);
    const channel = assertChannel(event.channel, 'event.channel');
    if (typeof event.speaker !== 'string' || !event.speaker) fail('event.speaker must be a seatId or "system"');
    if (event.speaker !== 'system' && !hasSeat(event.speaker)) fail(`unknown speaker "${event.speaker}"`);
    const action = normalizeAction(event.action);
    const kind = event.kind !== undefined && event.kind !== null
      ? assertBoundedString(event.kind, 'event.kind', MAX_KIND_CHARS)
      : (action?.kind || (channel === 'public' ? 'speech' : 'intel'));
    let target = null;
    if (event.target !== undefined) {
      if (event.target !== null) {
        if (typeof event.target !== 'string' || !hasSeat(event.target)) {
          fail(`event.target "${String(event.target)}" must be a known seatId or null`);
        }
        target = event.target;
      }
    } else if (action?.target !== undefined) {
      target = action.target;
    }
    const maxChars = kind === 'thought' ? state.limits.maxThoughtChars : state.limits.maxTextChars;
    const text = truncateText(event.text ?? '', maxChars);
    const audience = resolveAudience({ channel, speaker: event.speaker, kind, visibleTo: event.visibleTo });

    const seq = state.nextSeq;
    state.nextSeq += 1;
    const record = {
      seq,
      round: event.round,
      phase,
      channel,
      speaker: event.speaker,
      kind,
      text,
      target,
      audience,
      ...(action !== undefined ? { action } : {}),
    };
    chain(record);
    state.events.push(record);
    evictIfOverLimits();
    return publicEventView(record);
  }

  /**
   * A channel table's per-seat brief (role, persona, rules for this match): one private event
   * only that AI seat sees, sent as is. It is never evicted, so a fresh stream gets it again.
   */
  function pushBrief(seatId, brief) {
    if (!state.channel) fail('pushBrief needs a channel table (createTableState({ channel: true }))');
    const seat = findSeat(seatId);
    if (seat.isHuman) fail(`human seat "${seatId}" has no brief`);
    const text = typeof brief === 'string' ? brief : JSON.stringify(sanitizeExtraVars(brief));
    if (!text) fail('brief must not be empty');
    const bytes = utf8Bytes(text);
    if (bytes > CHANNEL_TEXT_MAX_BYTES) fail(`brief exceeds ${CHANNEL_TEXT_MAX_BYTES} bytes (${bytes})`);
    const seq = state.nextSeq;
    state.nextSeq += 1;
    const record = {
      seq, round: 0, phase: BRIEF_KIND, channel: `private:${seat.seatId}`, speaker: 'system',
      kind: BRIEF_KIND, text, target: null, audience: [seat.seatId], keep: true,
    };
    chain(record);
    state.events.push(record);
    evictIfOverLimits();
    return publicEventView(record);
  }

  // Every AI seat reads the public tag, so only an event every AI seat could see goes out
  // under it; any other names the AI seats that could see it when it was recorded.
  function channelTags(e) {
    const tags = [];
    for (const id of e.audience) {
      const seat = findSeat(id);
      if (!seat.isHuman && seat.contextId && !tags.includes(seat.contextId)) tags.push(seat.contextId);
    }
    const ai = state.seats.filter((s) => !s.isHuman).length;
    return e.channel === 'public' && tags.length && tags.length === ai ? [CHANNEL_PUBLIC_TAG] : tags;
  }

  // On a channel table each event carries h, a hash of the event and the one before it, so
  // it names the whole line of the match up to there.
  function chain(record) {
    if (!state.channel) return;
    const before = state.events.at(-1)?.h ?? `${state.channel}`;
    record.h = fnv1a64Hex(`${before}\u0001${JSON.stringify([record.seq, record.round, record.phase, record.channel,
      record.speaker, record.kind, record.text, record.audience])}`);
  }

  function channelStale(seq, at) {
    if (typeof at !== 'string' || seq === 0) return false;
    if (seq >= state.nextSeq) return true;
    const [match, , h] = at.split('.');
    if (match !== `${state.channel}`) return true;
    const e = state.events.find((x) => x.seq === seq);
    return Boolean(e && h && h !== '-' && e.h !== h);
  }

  // What the table holds at seq, as a short string: the match and the line up to seq (or '-'
  // once that event is gone). A stream position stays valid while this is unchanged.
  function channelId(seq) {
    if (seq === 0) return `${state.channel}`;
    const e = state.events.find((x) => x.seq === seq);
    return `${state.channel}.${seq}.${e?.h ?? '-'}`;
  }

  function channelText(e, row) {
    if (e.kind === BRIEF_KIND && e.keep) return e.text.replaceAll('\u0000', '');
    const shaped = row(publicEventView(e));
    if (typeof shaped === 'string') {
      // A row may render its own one-line text; cut it to fit one stream event.
      let text = shaped.replaceAll('\u0000', '');
      while (utf8Bytes(text) > CHANNEL_TEXT_MAX_BYTES && text.length > 1) {
        text = truncateText(text, Math.max(1, text.length - Math.ceil((utf8Bytes(text) - CHANNEL_TEXT_MAX_BYTES) / 3) - 1));
      }
      if (!text) fail(`row returned empty text for event ${e.seq}`);
      return text;
    }
    const line = sanitizeExtraVars(shaped);
    let text = JSON.stringify(line);
    let over = utf8Bytes(text) - CHANNEL_TEXT_MAX_BYTES;
    while (over > 0 && typeof line.text === 'string' && line.text.length > 1) {
      line.text = truncateText(line.text, Math.max(1, line.text.length - Math.ceil(over / 3) - 1));
      text = JSON.stringify(line);
      over = utf8Bytes(text) - CHANNEL_TEXT_MAX_BYTES;
    }
    if (over > 0) fail(`event ${e.seq} does not fit one channel event (${CHANNEL_TEXT_MAX_BYTES} bytes)`);
    return text;
  }

  /**
   * The events after table seq `afterSeq` (what the caller already wrote to the platform
   * stream) as sdk.channel.append events: audience is the public tag or the context ids of
   * the AI seats that could see the event when it was recorded. `seqs` gives each event's
   * table seq and `through` the last table seq considered, the caller's next `afterSeq`.
   * `ids` and `tail` name what the table holds at each seq and at `through`; pass the one
   * stored after the last write as `at`, and `stale` says the table is no longer the line the
   * stream holds (another match, or another event at that seq: a replaced state), so the
   * stream starts over. An event evicted since is not a mismatch.
   * After a fresh stream, pass 0: the kept record goes again, briefs included.
   */
  function channelOutbox(afterSeq = 0, { row = defaultChronicleRow, at } = {}) {
    if (!state.channel) fail('channelOutbox needs a channel table');
    if (!Number.isInteger(afterSeq) || afterSeq < 0) fail('afterSeq must be a non-negative integer');
    if (typeof row !== 'function') fail('row must be a function');
    const events = [];
    const seqs = [];
    const ids = [];
    for (const e of state.events) {
      if (e.seq <= afterSeq) continue;
      const audience = channelTags(e);
      if (!audience.length) continue;
      if (audience.length > CHANNEL_MAX_TAGS) fail(`event ${e.seq} reaches more than ${CHANNEL_MAX_TAGS} seats outside "public"`);
      const speaker = (e.speaker === 'system' ? 'system' : (findSeat(e.speaker).label || e.speaker)).replaceAll('\u0000', '');
      events.push({
        kind: CHANNEL_KIND_RE.test(e.kind) ? e.kind : 'event',
        audience,
        speaker,
        text: channelText(e, row),
      });
      seqs.push(e.seq);
      ids.push(`${state.channel}.${e.seq}.${e.h ?? "-"}`);
    }
    const through = state.nextSeq - 1;
    return { events, seqs, ids, through, tail: channelId(through), stale: channelStale(afterSeq, at) };
  }

  function pushThought(seatId, { round, phase, text, target = null, action } = {}) {
    assertId(seatId, 'seatId');
    const seat = findSeat(seatId);
    if (!seat.alive) fail(`eliminated seat "${seatId}" cannot record a private thought`);
    return pushEvent({
      round,
      phase,
      channel: `private:${seatId}`,
      speaker: seatId,
      kind: 'thought',
      text,
      target,
      visibleTo: [seatId],
      ...(action !== undefined ? { action } : {}),
    });
  }

  function recordVote({ round, phase = 'vote', voter, target = null, text = '', privateReason } = {}) {
    assertId(voter, 'voter');
    const voterSeat = findSeat(voter);
    if (!voterSeat.alive) fail(`eliminated seat "${voter}" cannot cast a vote`);
    if (target !== null && target !== undefined && !hasSeat(target)) fail(`unknown vote target "${target}"`);
    const normalizedTarget = target ?? null;
    const voteEvent = pushEvent({
      round,
      phase,
      channel: 'public',
      speaker: voter,
      kind: 'vote',
      text,
      target: normalizedTarget,
      action: { kind: 'vote', target: normalizedTarget, meta: { voter } },
    });
    let thoughtEvent = null;
    if (typeof privateReason === 'string' && privateReason.trim()) {
      thoughtEvent = pushThought(voter, {
        round,
        phase,
        text: privateReason,
        target: normalizedTarget,
      });
    }
    return Object.freeze({ voteEvent, thoughtEvent });
  }

  function getVotes(round) {
    if (round !== undefined && (!Number.isInteger(round) || round < 0)) fail('round must be a non-negative integer');
    const out = [];
    for (const e of state.events) {
      if (e.channel !== 'public' || e.kind !== 'vote') continue;
      if (round !== undefined && e.round !== round) continue;
      out.push(Object.freeze({
        seq: e.seq,
        round: e.round,
        phase: e.phase,
        voter: e.speaker,
        target: e.target,
        text: e.text,
      }));
    }
    return Object.freeze(out);
  }

  function getCursor(seatId) {
    findSeat(seatId);
    const c = state.cursors[seatId];
    return Number.isInteger(c) && c >= 0 ? c : 0;
  }

  function maxVisibleSeq(seatId) {
    const seat = findSeat(seatId);
    const cutoff = seat.alive ? Infinity : (seat.eliminatedAtSeq ?? 0);
    let maxSeq = getCursor(seatId);
    for (const e of state.events) {
      if (e.seq <= cutoff && e.audience.includes(seatId) && e.seq > maxSeq) {
        maxSeq = e.seq;
      }
    }
    return maxSeq;
  }

  function getVisibleDelta(seatId) {
    const seat = findSeat(seatId);
    if (!seat.alive) return Object.freeze([]);
    const cursor = getCursor(seatId);
    const out = [];
    for (const e of state.events) {
      if (e.seq > cursor && e.audience.includes(seatId)) {
        out.push(publicEventView(e));
      }
    }
    return Object.freeze(out);
  }

  /**
   * Advances a seat's cursor monotonically, clamped to events actually visible to seatId.
   * Requires explicit `{ source }` (`'model' | 'system' | 'player'`); only `'model'` advances
   * the cursor so fallback / system recoveries never skip unseen events.
   */
  function recordTurnCursor(seatId, lastSeenSeq, options) {
    findSeat(seatId);
    if (!Number.isInteger(lastSeenSeq) || lastSeenSeq < 0) {
      fail('lastSeenSeq must be a non-negative integer');
    }
    if (lastSeenSeq >= state.nextSeq) {
      fail(`lastSeenSeq (${lastSeenSeq}) cannot exceed latest event seq (${state.nextSeq - 1})`);
    }
    if (!isPlainObject(options) || typeof options.source !== 'string' || !options.source.trim()) {
      fail('recordTurnCursor requires { source: "model" | "system" | "player" }');
    }
    const prev = getCursor(seatId);
    if (options.source !== 'model') {
      return prev;
    }
    const ceiling = maxVisibleSeq(seatId);
    const next = Math.max(prev, Math.min(lastSeenSeq, ceiling));
    state.cursors[seatId] = next;
    return next;
  }

  /** Advances seatId's cursor directly to its latest visible event without external input. */
  function advanceCursor(seatId) {
    const ceiling = maxVisibleSeq(seatId);
    state.cursors[seatId] = ceiling;
    return ceiling;
  }

  /** Binds the currently acting AI seat in TableState so model tools cannot impersonate other seats. */
  function beginSeatTurn(seatId) {
    const seat = findSeat(seatId);
    if (seat.isHuman) throw new Error(`multi-context-table: human seat "${seatId}" does not run an AI turn`);
    if (!seat.alive) throw new Error(`multi-context-table: eliminated seat "${seatId}" cannot begin an AI turn`);
    state.activeSeat = seat.seatId;
    return deepFreeze(cloneJson(seat, 'seat'));
  }

  function getActiveSeat() {
    return state.activeSeat;
  }

  function requireActiveSeat() {
    if (!state.activeSeat) {
      throw new Error('multi-context-table: no active seat turn in progress — call beginSeatTurn(seatId) for single-step turns, or set explicit seatId on defineTableStep for multi-step plans');
    }
    const seat = findSeat(state.activeSeat);
    if (seat.isHuman || !seat.alive) {
      throw new Error(`multi-context-table: active seat "${state.activeSeat}" is no longer eligible`);
    }
    return seat.seatId;
  }

  /**
   * Closes the active AI seat turn. Pass `{ advanceCursor: true }` on model commit and
   * `{ advanceCursor: false }` on fallback so failed turns keep their unseen delta.
   * Quietly finalizes if the active seat eliminated itself during its turn or if no
   * active seat was bound (so fallback paths never throw and stall the match).
   */
  function endSeatTurn({ advanceCursor: shouldAdvance = true } = {}) {
    if (!state.activeSeat) {
      return Object.freeze({ seatId: null, cursor: 0, skipped: true });
    }
    const seatId = state.activeSeat;
    const seat = findSeat(seatId);
    state.activeSeat = null;
    if (!seat.alive) {
      const cursor = shouldAdvance ? advanceCursor(seatId) : getCursor(seatId);
      return Object.freeze({ seatId, cursor, eliminated: true });
    }
    const cursor = shouldAdvance ? advanceCursor(seatId) : getCursor(seatId);
    return Object.freeze({ seatId, cursor });
  }

  function buildVars(seatId, extra) {
    const seat = findSeat(seatId);
    const sanitized = sanitizeExtraVars(extra);
    for (const key of RESERVED_VAR_KEYS) delete sanitized[key];
    const cursor = getCursor(seatId);
    const delta = getVisibleDelta(seatId);
    const lastSeenSeq = delta.length ? delta[delta.length - 1].seq : cursor;
    return {
      ...sanitized,
      seatId: seat.seatId,
      runId: state.runId,
      instanceKey: seat.instanceKey,
      alive: seat.alive,
      aliveSeats: state.seats.filter((s) => s.alive).map((s) => s.seatId),
      cursor,
      lastSeenSeq,
      evictedThroughSeq: state.evictedThroughSeq,
      deltaTruncated: state.evictedThroughSeq > cursor,
      delta: delta.map((e) => cloneJson(e, 'delta')),
    };
  }

  /**
   * The whole input of a snapshot seat (context history "none"), laid out for prompt caching.
   * The platform encodes input as JSON with sorted keys, so the top level is exactly
   * brief < chronicle < now (game-core adds hg / hgRepair, which sort between chronicle and now):
   * - brief: what stays the same for this seat all match (role, persona, rules); seatId added.
   * - chronicle: every event the seat could see, oldest first, only ever appended to.
   * - now: what changes every turn (task, living seats), plus unseen = how many of the last
   *   chronicle lines are new to the seat and olderOmitted when eviction dropped the oldest.
   * Prefix caches then reuse the brief and the chronicle up to the seat's previous request.
   */
  function buildSeatInput(seatId, { brief, now, row = defaultChronicleRow, chronicleStep = DEFAULT_CHRONICLE_STEP } = {}) {
    const seat = findSeat(seatId);
    if (typeof row !== 'function') fail('row must be a function');
    if (!Number.isInteger(chronicleStep) || chronicleStep < 1) fail('chronicleStep must be a positive integer');
    const stableBrief = sanitizeExtraVars(brief);
    const turnNow = sanitizeExtraVars(now);
    delete stableBrief.seatId;
    for (const key of ['alive', 'aliveSeats', 'unseen', 'olderOmitted']) delete turnNow[key];
    const from = Math.ceil(state.evictedThroughSeq / chronicleStep) * chronicleStep;
    const cutoff = seat.alive ? Infinity : (seat.eliminatedAtSeq ?? 0);
    const cursor = getCursor(seatId);
    const chronicle = [];
    let unseen = 0;
    for (const e of state.events) {
      if (e.seq <= from || e.seq > cutoff || !e.audience.includes(seatId)) continue;
      chronicle.push(sanitizeExtraVars(row(publicEventView(e))));
      if (e.seq > cursor) unseen += 1;
    }
    return {
      brief: { ...stableBrief, seatId: seat.seatId },
      chronicle,
      now: {
        ...turnNow,
        alive: seat.alive,
        aliveSeats: state.seats.filter((s) => s.alive).map((s) => s.seatId),
        unseen,
        ...(from > 0 ? { olderOmitted: true } : {}),
      },
    };
  }

  function buildTurnStep(seatId, { step, input, actorLabel } = {}) {
    const seat = findSeat(seatId);
    if (seat.isHuman) throw new Error(`multi-context-table: human seat "${seatId}" does not run an AI context step`);
    if (!seat.alive) throw new Error(`multi-context-table: eliminated seat "${seatId}" cannot run a turn step`);
    if (!seat.instanceKey) throw new Error(`multi-context-table: seat "${seatId}" has no instanceKey`);
    if (typeof step !== 'string' || !step.trim()) fail('step name must be a non-empty string');
    const resolvedLabel = typeof actorLabel === 'string' && actorLabel.trim()
      ? actorLabel.trim()
      : (seat.label || seat.seatId);
    return Object.freeze({
      step: step.trim(),
      ...(input !== undefined ? { input } : {}),
      instance: seat.instanceKey,
      actorLabel: resolvedLabel,
    });
  }

  function getPrivateTranscript(seatId, options = {}) {
    const seat = findSeat(seatId);
    if (options !== null && options !== undefined && !isPlainObject(options)) fail('options must be an object');
    const { privateOnly = false, kinds = null, round, phase } = options || {};
    const kindSet = Array.isArray(kinds) ? new Set(kinds) : null;
    const cutoff = seat.alive ? Infinity : (seat.eliminatedAtSeq ?? 0);
    const out = [];
    for (const e of state.events) {
      if (e.seq > cutoff) continue;
      if (!e.audience.includes(seatId)) continue;
      if (privateOnly && e.channel === 'public' && e.speaker !== seatId) continue;
      if (kindSet && !kindSet.has(e.kind)) continue;
      if (round !== undefined && e.round !== round) continue;
      if (phase !== undefined && e.phase !== phase) continue;
      out.push(publicEventView(e));
    }
    return Object.freeze(out);
  }

  /**
   * Public-only projection safe for UI rendering and game-core `project(state)`.
   * Omits all non-public channels, private thoughts, seat channel lists, and context ids.
   */
  function publicView() {
    return deepFreeze({
      runId: state.runId,
      activeSeat: state.activeSeat,
      evictedThroughSeq: state.evictedThroughSeq,
      seats: state.seats.map((s) => ({
        seatId: s.seatId,
        isHuman: s.isHuman,
        label: s.label,
        alive: s.alive,
        eliminatedAtSeq: s.eliminatedAtSeq,
      })),
      events: state.events.filter((e) => e.channel === 'public').map((e) => publicEventView(e)),
      votes: [...getVotes()],
    });
  }

  function eliminateSeat(seatId) {
    const seat = findSeat(seatId);
    if (!seat.alive) return false;
    seat.alive = false;
    seat.eliminatedAtSeq = state.nextSeq - 1;
    // Keep state.activeSeat until endSeatTurn() closes the turn, so self-elimination
    // inside an active seat's model command finishes cleanly without falling back.
    return true;
  }

  function setSeatChannels(seatId, channels) {
    const seat = findSeat(seatId);
    seat.channels = normalizeChannels(seatId, channels);
    return Object.freeze([...seat.channels]);
  }

  function resetRun(newRunId, newSeats) {
    assertRunId(newRunId);
    if (newRunId === state.runId) {
      fail(`resetRun requires a new runId different from "${state.runId}" to isolate context memory`);
    }
    const baseSeats = newSeats ?? state.seats.map((s) => ({
      seatId: s.seatId,
      isHuman: s.isHuman,
      contextId: s.contextId,
      channels: [...s.channels],
      label: s.label,
      alive: true,
    }));
    const fresh = createTableState({ runId: newRunId, seats: baseSeats, limits: state.limits, channel: Boolean(state.channel) });
    if (state.channel) fresh.channel = state.channel + 1;
    state.runId = fresh.runId;
    state.nextSeq = fresh.nextSeq;
    state.evictedThroughSeq = fresh.evictedThroughSeq;
    state.activeSeat = fresh.activeSeat;
    state.seats = fresh.seats;
    state.events = fresh.events;
    state.cursors = fresh.cursors;
    if (fresh.channel) state.channel = fresh.channel;
    return snapshot();
  }

  /**
   * Continues the same match under a new runId, for a game loaded from an earlier save: every
   * AI seat gets a fresh instanceKey and its cursor goes back to the start, so its next delta
   * re-sends every event it can see (the table's history is kept) and the turns the load
   * replaced, still in the old instances' appended history, are never seen again.
   */
  function branchRun(newRunId, { rotate = !state.channel } = {}) {
    assertRunId(newRunId);
    if (newRunId === state.runId) {
      fail(`branchRun requires a new runId different from "${state.runId}" to isolate context memory`);
    }
    state.runId = newRunId;
    // A channel table's seat memory follows the stream, which game-core moves to the save;
    // the seats keep their instances. rotate: true is for hosts without the stream.
    if (!rotate) return snapshot();
    for (const seat of state.seats) {
      if (!seat.isHuman) seat.instanceKey = makeInstanceKey(newRunId, seat.seatId);
      state.cursors[seat.seatId] = 0;
    }
    return snapshot();
  }

  function snapshot() {
    return cloneJson(state, 'snapshot');
  }

  function restore(nextSnapshot) {
    const copy = cloneJson(nextSnapshot, 'snapshot');
    validateTableState(copy);
    state.version = copy.version;
    state.runId = copy.runId;
    state.nextSeq = copy.nextSeq;
    state.evictedThroughSeq = copy.evictedThroughSeq;
    state.activeSeat = copy.activeSeat;
    state.limits = copy.limits;
    state.seats = copy.seats;
    state.events = copy.events;
    state.cursors = copy.cursors;
    if (copy.channel) state.channel = copy.channel;
    else delete state.channel;
    return snapshot();
  }

  function getSeat(seatId) {
    return deepFreeze(cloneJson(findSeat(seatId), 'seat'));
  }

  function getSeats() {
    return deepFreeze(cloneJson(state.seats, 'seats'));
  }

  function getAliveSeats() {
    return deepFreeze(cloneJson(state.seats.filter((s) => s.alive), 'aliveSeats'));
  }

  function getInstanceKey(seatId) {
    return findSeat(seatId).instanceKey;
  }

  function getRunId() {
    return state.runId;
  }

  function getEvictedThroughSeq() {
    return state.evictedThroughSeq;
  }

  function validateTarget(seatId, targetSeatId, allowedSeatIds, options = {}) {
    findSeat(seatId);
    const aliveSeatIds = state.seats.filter((s) => s.alive).map((s) => s.seatId);
    return validateSeatTarget(targetSeatId, allowedSeatIds, {
      selfSeatId: seatId,
      aliveSeatIds,
      ...options,
    });
  }

  return Object.freeze({
    pushEvent,
    pushBrief,
    pushThought,
    channelOutbox,
    recordVote,
    getVotes,
    getVisibleDelta,
    recordTurnCursor,
    advanceCursor,
    beginSeatTurn,
    getActiveSeat,
    requireActiveSeat,
    endSeatTurn,
    buildVars,
    buildSeatInput,
    buildTurnStep,
    getPrivateTranscript,
    publicView,
    eliminateSeat,
    setSeatChannels,
    resetRun,
    branchRun,
    snapshot,
    restore,
    getSeat,
    getSeats,
    getAliveSeats,
    getInstanceKey,
    getCursor,
    getRunId,
    getEvictedThroughSeq,
    validateSeatTarget: validateTarget,
  });
}

/**
 * Creates a MultiContextTable from either a fresh config ({ runId, seats, limits? })
 * or an existing plain-JSON TableState (attaching directly to it).
 */
export function createMultiContextTable(configOrState) {
  if (isTableState(configOrState)) return attachTable(configOrState);
  return attachTable(createTableState(configOrState));
}

/** Restores a deep-cloned, validated TableSnapshot into a new MultiContextTable instance. */
export function restoreMultiContextTable(snapshot) {
  const copy = cloneJson(snapshot, 'snapshot');
  validateTableState(copy);
  return attachTable(copy);
}

/** Returns the public-only view of a TableState (safe for UI and game-core project()). */
export function redactTableState(tableState) {
  return attachTable(tableState).publicView();
}

/**
 * Converts official/ai-player-roster getState() into TableSeatConfig[] for a match.
 * Skips empty seats; never copies persona promptVars into seat configs.
 */
export function seatsFromRoster(rosterState, { runId, channelsForSeat } = {}) {
  if (!isPlainObject(rosterState) || !Array.isArray(rosterState.seats)) {
    fail('rosterState must be the object returned by roster.getState()');
  }
  const hasRunId = runId !== undefined && runId !== null;
  if (hasRunId) assertRunId(runId);
  return rosterState.seats
    .filter((s) => isPlainObject(s) && (s.kind === 'human' || s.kind === 'bot'))
    .map((s) => {
      const isHuman = s.kind === 'human';
      const channels = typeof channelsForSeat === 'function'
        ? channelsForSeat(s)
        : (isHuman ? ['public'] : ['public', `private:${s.seatId}`]);
      return {
        seatId: s.seatId,
        isHuman,
        ...(isHuman ? {} : { contextId: s.contextId ?? undefined }),
        ...(!isHuman && hasRunId ? { instanceKey: makeInstanceKey(runId, s.seatId) } : {}),
        channels,
        ...(typeof s.name === 'string' && s.name ? { label: s.name } : {}),
      };
    });
}

/**
 * Builds a game-core StepDef<S> wired to a seat in TableState.
 * Always locks channel: 'context' and replay: 'none' so private deltas never enter
 * game-core's replay envelope. When seatId is omitted, reads table.requireActiveSeat().
 */
export function defineTableStep(options) {
  if (!isPlainObject(options)) fail('defineTableStep options must be an object');
  const {
    seatId,
    context,
    tool,
    purpose,
    version = 1,
    repair,
    repairHint,
    selectTable = (s) => s?.table,
    extraVars,
    fallback,
    input: inputMode = 'delta',
    brief,
    now,
    row,
    chronicleStep,
    withoutChannel = 'delta',
  } = options;
  if (!['delta', 'snapshot', 'channel'].includes(inputMode)) fail('defineTableStep input must be "channel", "delta" or "snapshot"');
  if (inputMode !== 'delta' && extraVars !== undefined) fail(`${inputMode} steps take brief and now, not extraVars`);
  if (inputMode === 'delta' && (brief !== undefined || now !== undefined)) fail('brief and now need input: "snapshot" or "channel"');
  if (withoutChannel !== 'delta' && withoutChannel !== 'snapshot') fail('withoutChannel must be "delta" or "snapshot"');
  for (const [name, fn] of [['brief', brief], ['now', now], ['row', row]]) {
    if (fn !== undefined && typeof fn !== 'function') fail(`defineTableStep ${name} must be a function`);
  }
  if (seatId !== undefined && typeof seatId !== 'string' && typeof seatId !== 'function') {
    fail('defineTableStep seatId must be a string, (state, input) => seatId, or omitted to use activeSeat');
  }
  assertId(context, 'defineTableStep.context');
  if (typeof purpose !== 'string' || !purpose.trim()) fail('defineTableStep needs a non-empty purpose');
  if (repairHint !== undefined && typeof repairHint !== 'function') fail('defineTableStep repairHint must be a function');
  if (fallback !== undefined && fallback !== null && typeof fallback !== 'function') {
    fail('defineTableStep fallback must be a function when provided');
  }

  const resolveSeatForVars = (state, input, table) => {
    if (seatId === undefined) return table.requireActiveSeat();
    return typeof seatId === 'function' ? seatId(state, input) : seatId;
  };
  const resolveSeatForFallback = (state, input, table) => {
    if (seatId === undefined) return table.getActiveSeat();
    return typeof seatId === 'function' ? seatId(state, input) : seatId;
  };
  const tableOf = (state) => attachTable(selectTable(state));

  const stepDef = {
    version,
    channel: 'context',
    context,
    ...(tool ? { tool } : {}),
    purpose: purpose.trim(),
    replay: 'none',
    tableInput: inputMode,
    ...(repair !== undefined ? { repair } : {}),
    ...(repairHint ? { repairHint } : {}),
    vars(state, input, env) {
      const table = tableOf(state);
      const id = resolveSeatForVars(state, input, table);
      if (inputMode === 'channel') {
        const ctx = { table, seatId: id };
        if (env?.channels) {
          // The platform sends the seat's new stream events before these vars.
          const seat = table.getSeat(id);
          const turnNow = sanitizeExtraVars(now ? now(state, input, ctx) : undefined);
          for (const key of ['seatId', 'alive', 'aliveSeats']) delete turnNow[key];
          return {
            ...turnNow,
            seatId: seat.seatId,
            alive: seat.alive,
            aliveSeats: table.getAliveSeats().map((s) => s.seatId),
          };
        }
        if (withoutChannel === 'snapshot') {
          return table.buildSeatInput(id, {
            brief: brief ? brief(state, input, ctx) : undefined,
            now: now ? now(state, input, ctx) : undefined,
            ...(chronicleStep !== undefined ? { chronicleStep } : {}),
          });
        }
        return table.buildVars(id, now ? now(state, input, ctx) : undefined);
      }
      if (inputMode === 'snapshot') {
        const ctx = { table, seatId: id };
        return table.buildSeatInput(id, {
          brief: brief ? brief(state, input, ctx) : undefined,
          now: now ? now(state, input, ctx) : undefined,
          ...(row ? { row } : {}),
          ...(chronicleStep !== undefined ? { chronicleStep } : {}),
        });
      }
      const extra = typeof extraVars === 'function' ? extraVars(state, input, { table, seatId: id }) : undefined;
      return table.buildVars(id, extra);
    },
    ...(typeof fallback === 'function'
      ? {
          fallback(state, input) {
            const table = tableOf(state);
            const id = resolveSeatForFallback(state, input, table);
            return fallback(state, input, { table, seatId: id, validateSeatTarget });
          },
        }
      : {}),
  };
  return Object.freeze(stepDef);
}

/**
 * The game-core `definition.channel` adapter for a channel table. game-core keeps how far
 * it wrote (outside the game state), appends `outbox(state, afterSeq)` to sdk.channel
 * before each context call, and moves the stream with save slots. `row` shapes each event's
 * text: an object becomes one JSON line, a string is sent as is.
 */
export function tableChannel({ selectTable = (s) => s?.table, row } = {}) {
  if (typeof selectTable !== 'function') fail('tableChannel selectTable must be a function');
  if (row !== undefined && typeof row !== 'function') fail('tableChannel row must be a function');
  return Object.freeze({
    outbox(state, afterSeq = 0, at) {
      const t = selectTable(state);
      if (!isPlainObject(t) || !Number.isSafeInteger(t.channel)) return null;
      return attachTable(t).channelOutbox(afterSeq, { ...(row ? { row } : {}), at });
    },
  });
}
