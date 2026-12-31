import { checkpointQueue } from './checkpoint-queue.mjs';
import { WRITES_A_MINUTE as LIVE_WRITES_A_MINUTE, createLocalRecord, fingerprint } from './live-record.mjs';
import { byteLength, canonical, clone, executionId, hashState, initialMachine } from './state.mjs';
import { turnError } from './errors.mjs';
import { compressValue, expandValue } from './slot-codec.mjs';
import { LEGACY_LIMITS, shareFor } from './save-limits.mjs';

const META = 'hg-meta';
const PENDING = 'hg-pending';
// A completed journal of another conversation that no longer fits beside the turn being played
// moves to a key of its own here instead of blocking the turn. The stage allows 10 keys per
// card: hg-pending, hg-meta and six checkpoint slots leave exactly these two.
const PARKED = ['hg-pending-1', 'hg-pending-2'];
const MAX_KEYS = 10;
const KEYS = Array.from({ length: 6 }, (_, index) => 'hg-' + index);
// Every key the save layer writes without save slots.
const OWN_KEYS = Object.freeze([META, ...KEYS, PENDING, ...PARKED]);
const MAX_HG = 8 * 1024;
// The stage's refusals for room (moonstage create-sdk.ts save.set).
const STAGE_FULL = /save value is too large|save quota exceeded/i;
const PAGE_LIMIT = 100;
// Conservative pacing for hosts that do not advertise a write rate.
const LEGACY_WRITES_PER_MINUTE = 20;
const SAVE_WINDOW_MS = 60_000;
const SAVE_WINDOW_BUFFER_MS = 50;
const COALESCE_DEBOUNCE_MS = 2_000;
// A tab still playing writes its save at least every COALESCE_MAX_WAIT_MS while it has news.
const QUIET_MS = 60_000;
// How long after it opened a page may take calls it did not make for lost ones: long enough to
// reload, open the saves and choose one.
const JUST_OPENED_MS = 120_000;
const COALESCE_MAX_WAIT_MS = 10_000;
const RATE_LIMIT_BACKOFF_MS = [250, 500, 1000, 2000, 3000, 5000];
const RATE_LIMIT_MAX_WAIT_MS = SAVE_WINDOW_MS + 5_000;
const COALESCE_MAX_FAILURES = 5;

function abortError() {
  return Object.assign(new Error('Aborted'), { name: 'AbortError', code: 'ABORTED' });
}

function waitAbortable(delay, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, Math.max(1, delay));
    timer?.unref?.();
    function onAbort() {
      clearTimeout(timer);
      reject(abortError());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// The play page runs at most two history reads at a time per card and refuses
// the next with HISTORY_LIMIT; a revision change during paging gives HISTORY_STALE.
// Other components read history while the card loads, so both are retried briefly.
const HISTORY_RETRY_MS = [150, 300, 600];

// A platform read has no time limit of its own. One that is not answered for this long counts as a
// line that failed: whoever waits for it can then say so and ask again. Shorter than RESTORE_READ_MS: a
// chat is still known by its own records when only the list of chats does not answer.
const READ_ANSWER_MS = 18_000;
export function answered(read) {
  let timer;
  const over = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('The platform did not answer'), { code: 'NETWORK' })), READ_ANSWER_MS);
  });
  return Promise.race([read, over]).finally(() => clearTimeout(timer));
}

export async function readHistory(sdk, content = false) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await readHistoryOnce(sdk, content);
    } catch (error) {
      const busy = error?.code === 'HISTORY_LIMIT' || error?.code === 'HISTORY_STALE';
      if (!busy || attempt >= HISTORY_RETRY_MS.length) throw error;
      await new Promise((resolve) => setTimeout(resolve, HISTORY_RETRY_MS[attempt]));
    }
  }
}

async function readHistoryOnce(sdk, content) {
  if (!sdk.history?.capabilities().available) return null;
  const items = [];
  let revision;
  let conversationKey;
  let cursor;
  do {
    const page = await answered(sdk.history.list({ limit: PAGE_LIMIT, content, ...(cursor ? { cursor, revision } : {}) }));
    if (!Array.isArray(page?.items)) {
      throw Object.assign(new Error('Invalid history page'), { code: 'INVALID_RESPONSE' });
    }
    if (revision !== undefined && (page.revision !== revision || page.conversationKey !== conversationKey)) return null;
    ({ revision, conversationKey } = page);
    items.push(...page.items);
    cursor = page.cursor;
    if (page.complete) return { conversationKey, revision, items };
  } while (cursor);
  return null;
}

function normalizeScope(scope) {
  if (!scope || typeof scope.context !== 'string' || !scope.context) return null;
  return {
    context: scope.context,
    instance: typeof scope.instance === 'string' ? scope.instance : '',
    source: typeof scope.source === 'string' && scope.source ? scope.source : 'card',
  };
}

function parseScopeKey(key) {
  if (typeof key !== 'string') return null;
  try {
    const parsed = JSON.parse(key);
    if (Array.isArray(parsed) && parsed.length === 3 &&
        typeof parsed[0] === 'string' && parsed[0] &&
        typeof parsed[1] === 'string' &&
        typeof parsed[2] === 'string' && parsed[2]) {
      return { context: parsed[0], instance: parsed[1], source: parsed[2] };
    }
  } catch { /* ignore malformed scope key */ }
  return null;
}

// Every capture reads each seat's record, and a long game has hundreds of entries per seat: read
// in full each time, a twelve-seat game made a hundred requests and megabytes per step. A seat's
// record only grows at its end, except that an entry not yet settled (its call still running)
// changes in place, and a stream move or another device can take entries away. So each seat keeps
// what was read up to its last settled entry, and the next read starts at that entry: if the page
// still begins with it, the rest is replaced; if not, the seat is read again from the start.
// A read that fails fails the capture, as before: nothing kept is ever returned as fresh.
// The kept entry only proves itself: entries before it can still come back or go (another tab
// moving the stream, a reply rewrite the server undoes), and nothing in the listing says so.
// So a seat is read in full again once what it keeps is a minute old.
const KEPT_MAX_AGE_MS = 60_000;
const clockMs = () => globalThis.performance?.now?.() ?? Date.now();

function settledPrefix(entries) {
  const open = entries.findIndex((entry) => entry.settled !== true);
  return open < 0 ? entries.length : open;
}

// The platform limits how often a player may read records. A refused read (RATE_LIMITED) waits
// the time it names and tries again; every read of one capture waits on the same clock, so a
// refusal is not answered by a burst of retries. After READ_WAIT_MAX_MS the capture gives up as
// RATE_LIMITED, and the turn is stopped to be tried again instead of being locked.
const READ_WAIT_MAX_MS = 30_000;
const READ_WAIT_DEFAULT_MS = 1_000;

function readGate(signals) {
  return { until: 0, since: 0, signals: signals.filter(Boolean) };
}

// Waits on every signal and leaves no listener behind on the long-lived ones.
function waitUnless(delay, signals) {
  return new Promise((resolve, reject) => {
    if (signals.some((signal) => signal.aborted)) return reject(abortError());
    const timer = setTimeout(() => { off(); resolve(); }, Math.max(1, delay));
    timer?.unref?.();
    function onAbort() { clearTimeout(timer); off(); reject(abortError()); }
    function off() { for (const signal of signals) signal.removeEventListener('abort', onAbort); }
    for (const signal of signals) signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function paced(gate, read) {
  for (;;) {
    const wait = gate.until - Date.now();
    if (wait > 0) await waitUnless(wait, gate.signals);
    try {
      return await read();
    } catch (error) {
      if (error?.code !== 'RATE_LIMITED') throw error;
      const now = Date.now();
      gate.since ||= now;
      if (now - gate.since >= READ_WAIT_MAX_MS) throw error;
      const seconds = Number(error?.data?.retryAfter ?? error?.retryAfter);
      const delay = Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds * 1000) : READ_WAIT_DEFAULT_MS;
      gate.until = Math.max(gate.until, now + Math.min(delay, READ_WAIT_MAX_MS));
    }
  }
}

export async function readPages(sdk, { context, instance, source }, afterSeq, optional, first, gate = readGate([])) {
  const entries = [];
  for (;;) {
    let page;
    try {
      page = await paced(gate, () => answered(sdk.context.list(context, { instance, source, afterSeq, limit: PAGE_LIMIT })));
    } catch (error) {
      // Hidden (visible:false) contexts are omitted from sdk.context.instances(), so
      // candidate scopes are probed directly via sdk.context.list (which sends
      // includeHidden=1 on the play page). A CONTEXT_UNAVAILABLE error on the first
      // page means that scope has no records in this conversation yet; any other
      // error (e.g. NETWORK) must still fail closed.
      if (optional && afterSeq === first && error?.code === 'CONTEXT_UNAVAILABLE') return null;
      throw error;
    }
    if (!Array.isArray(page?.entries)) {
      throw Object.assign(new Error('Invalid context history page'), { code: 'INVALID_RESPONSE' });
    }
    entries.push(...page.entries);
    if (page.entries.length < PAGE_LIMIT) break;
    if (!Number.isSafeInteger(page.nextAfterSeq) || page.nextAfterSeq <= afterSeq) {
      throw Object.assign(new Error('Context history pagination stalled'), { code: 'PAGINATION_STALLED' });
    }
    afterSeq = page.nextAfterSeq;
  }
  return entries;
}

async function readContextEntries(sdk, scope, optional, kept, gate) {
  const { context, instance, source } = scope;
  const key = contextKey(scope);
  const keptRow = kept?.get(key);
  kept?.delete(key);
  const held = keptRow && clockMs() - keptRow.at < KEPT_MAX_AGE_MS ? keptRow.entries : null;
  let entries = null;
  let at = keptRow?.at;
  if (held) {
    const anchor = held[held.length - 1];
    try {
      const fresh = await readPages(sdk, scope, Math.max(0, anchor.seq - 1), false, -1, gate);
      // Kept entries are copied out so that no caller can change what the next read builds on.
      if (fresh[0]?.seq === anchor.seq && fresh[0].callId === anchor.callId) entries = [...structuredClone(held.slice(0, -1)), ...fresh];
    } catch (error) {
      // The seat is gone (a new game, another device): read it as a seat never seen.
      if (error?.code !== 'CONTEXT_UNAVAILABLE') throw error;
    }
  }
  if (!entries) {
    at = clockMs();
    entries = await readPages(sdk, scope, 0, optional, 0, gate);
    if (!entries) return null;
  }
  const settled = settledPrefix(entries);
  if (kept && settled > 0) kept.set(key, { at, entries: structuredClone(entries.slice(0, settled)) });
  if (optional && !entries.length) return null;
  return { context, instance, source, entries };
}

export async function readContexts(sdk, extraScopes = [], kept = null, signals = []) {
  if (!sdk.capabilities?.().contexts) return [];
  if (!sdk.context?.instances || !sdk.context.list) return null;
  const gate = readGate(signals);
  const visible = await paced(gate, () => answered(sdk.context.instances()));
  if (!Array.isArray(visible)) {
    throw Object.assign(new Error('Invalid context instances response'), { code: 'INVALID_RESPONSE' });
  }
  const seen = new Set();
  const targets = [];
  for (const scope of visible) {
    const normalized = normalizeScope(scope);
    if (!normalized) continue;
    const key = contextKey(normalized);
    if (seen.has(key)) continue;
    seen.add(key);
    targets.push({ scope: normalized, optional: false });
  }
  for (const scope of extraScopes) {
    const normalized = normalizeScope(scope);
    if (!normalized) continue;
    const key = contextKey(normalized);
    if (seen.has(key)) continue;
    seen.add(key);
    targets.push({ scope: normalized, optional: true });
  }
  // A seat no longer listed is not kept.
  if (kept) for (const key of [...kept.keys()]) if (!seen.has(key)) kept.delete(key);
  const results = await Promise.all(targets.map(({ scope, optional }) => readContextEntries(sdk, scope, optional, kept, gate)));
  return results.filter(Boolean);
}

export function contextKey(scope) {
  return canonical([scope.context, scope.instance ?? '', scope.source ?? 'card']);
}

// A snapshot spans at most three keys of `size` bytes each.
function splitSnapshot(text, size) {
  if (byteLength(text) > 3 * size) return null;
  const chunks = [];
  let chunk = '';
  let used = 2; // JSON string delimiters used by sdk.save.
  for (const character of text) {
    const sizeOfCharacter = byteLength(JSON.stringify(character)) - 2;
    if (used + sizeOfCharacter > size) {
      chunks.push(chunk);
      chunk = '';
      used = 2;
    }
    chunk += character;
    used += sizeOfCharacter;
  }
  if (chunk) chunks.push(chunk);
  return chunks.length <= 3 ? chunks : null;
}

function validIndex(value, gameId) {
  if (!value || value.version !== 1 || value.game !== gameId || !Array.isArray(value.entries) ||
      value.entries.length > KEYS.length) throw new Error('Invalid save index');
  const keys = new Set();
  const slots = new Set();
  for (const row of value.entries) {
    if (typeof row.slot !== 'string' || slots.has(row.slot) || !Array.isArray(row.keys) ||
        !row.keys.length || row.keys.length > 3 || row.keys.some((key) => !KEYS.includes(key) || keys.has(key)) ||
        new Set(row.keys).size !== row.keys.length) throw new Error('Invalid snapshot index entry');
    slots.add(row.slot);
    for (const key of row.keys) keys.add(key);
  }
  return value;
}

// The play page switches a conversation in steps: a history reset without a revision,
// then conversation:switch, then (about a second later, measured 2026-12-17) a reset
// that carries the new conversation's revision. On a fresh load history starts
// unavailable ('no_conversation') until a subscriber receives that reset. Until then
// history and the archive list still describe the old conversation, or nothing, so a
// restore that reads earlier reports save:missing for a conversation that has a save,
// or pairs the new archive id with the old history. Restores wait, bounded, until a
// final history event carries a revision (any kind, normally that reset), and then
// read as before. Hosts without history.onChange never wait.
const HOST_SETTLE_MS = 3000;
// While a restore goes on no new game may start, so it must end, whatever its reads do: the chat then
// counts as not read, and can be read again. The longer one is for a restore from the records, whose
// reads may each wait READ_WAIT_MAX_MS for their turn.
const RESTORE_READ_MS = 20_000;
const RESTORE_RECORDS_MS = 60_000;
// When a chat that may have a save here could not be read, it is read again by itself: no game may
// start until then, and a card that only waits for save:missing would show nothing for good.
const RESTORE_AGAIN_MS = [2_000, 4_000, 8_000, 15_000];
// The only codes that say the host keeps no such records. After any other, nothing is known about the
// chat: it may have a save. (The platform turns codes it does not know into NETWORK.)
const ABSENT = new Set(['HOST_DENIED', 'NOT_SUPPORTED']);
const absent = (error) => ABSENT.has(error?.code);
/** What work comes to, or null when it takes longer than ms. */
function within(work, ms, late) {
  let timer;
  const over = new Promise((resolve) => { timer = setTimeout(() => { late(); resolve(null); }, ms); });
  return Promise.race([work, over]).finally(() => clearTimeout(timer));
}

function hostSettle(sdk) {
  const history = sdk.history;
  const none = { wait: async () => {}, switched() {} };
  if (typeof history?.onChange !== 'function') return none;
  let settled = true;
  try {
    const caps = history.capabilities?.();
    settled = caps?.available === true || caps?.reason !== 'no_conversation';
  } catch { /* unknown capabilities: do not wait */ }
  let switching = false;
  let waiters = [];
  const release = () => {
    settled = true;
    const list = waiters;
    waiters = [];
    for (const resolve of list) resolve();
  };
  let stop;
  try {
    stop = history.onChange((event) => {
      // Before a conversation exists the play page reports unavailable first and the
      // resets follow once it does, so unavailable never ends a wait; the bounded wait
      // covers history that stays unavailable.
      if (event?.kind === 'unavailable') return;
      if (event?.final !== true) return;
      if (event.revision === null) { settled = false; switching = true; return; }
      if (typeof event.revision === 'string') { switching = false; release(); }
    });
  } catch {
    return none;
  }
  sdk.on?.('dispose', () => { release(); if (typeof stop === 'function') stop(); });
  return {
    wait() {
      if (settled) return Promise.resolve();
      return new Promise((resolve) => {
        const done = () => { clearTimeout(timer); resolve(); };
        const timer = setTimeout(() => { waiters = waiters.filter((fn) => fn !== done); resolve(); }, HOST_SETTLE_MS);
        waiters.push(done);
      });
    },
    // A switch normally follows the revision-less reset. Without one the next reset is
    // still expected; the bounded wait covers a host that sends none.
    switched() { if (!switching) settled = false; },
  };
}

export function saveSystem(runtime) {
  const { def, sdk, emit } = runtime;
  // Without slots a synchronous browser journal preserves coalescing. An
  // opaque frame instead waits for hg-pending before the call.
  const flat = !runtime.slots && createLocalRecord(runtime.storage, def.id, `hg-flat:${def.id}`);
  const anchorOf = conversation => fingerprint([
    index().entries.findLast(e => e.conversation === conversation)?.slot ?? null,
    journals().find(t => t.position?.conversation === conversation) ?? null,
  ]);
  let recovered;
  let checkpointRevision;
  function recordFlat(task) {
    const conversation = task.position.conversation;
    return flat.keep(conversation, { task: clone(task), at: Date.now(), on: anchorOf(conversation) });
  }
  function retireFlat(position, operation) {
    if (!flat || !position) return;
    const row = flat.rows()[position.conversation];
    const key = row?.task?.inFlight?.key;
    if (key && (operation?.key === key || position.paid?.some(c => c.operation === key && c.settled))) {
      flat.drop(position.conversation, row);
    }
  }
  function forgetFlat(task) {
    if (flat && task.inFlight) flat.drop(task.position.conversation, { task });
  }

  // How much the save layer may store. In a save slot every key lives in one stage key, so the
  // budget is the room that slot has; without slots each of the save layer's keys keeps to an
  // even share of what every other key leaves of the stage's total. On an older stage both are
  // 64 KB. Measuring reads every key of the store, so it is done once per synchronous stretch:
  // a turn's checks run back to back and see the same store.
  const limits = runtime.saveLimits ?? LEGACY_LIMITS;
  const inSlot = typeof sdk.save?.room === 'function';
  let measured = null;
  const budget = () => {
    if (measured === null) {
      measured = inSlot ? sdk.save.room() : shareFor(sdk.save, limits, OWN_KEYS);
      queueMicrotask(() => { measured = null; });
    }
    return measured;
  };
  // A snapshot chunk: in a slot the chunks are joined again inside it (the slot's budget is what
  // limits them); without slots each chunk is its own key.
  const chunkBytes = () => (inSlot ? limits.maxValueBytes : budget());
  const checkpoints = checkpointQueue(ordinaryDelay);
  // One full checkpoint for the transition ahead. With a small window
  // always allow a fresh window to make progress.
  function ordinaryDelay() {
    const traffic = runtime.recentWrites();
    const cost = inSlot ? 1 : 4;
    // A stage that takes more than twenty a minute has room for the records of paid calls as well. They
    // never wait, so without it a minute full of saves would have them refused.
    const spare = Math.max(0, Math.min(writeLimit, Math.max(LEGACY_WRITES_PER_MINUTE, writeLimit - LIVE_WRITES_A_MINUTE)) - 2 * cost);
    const last = traffic[traffic.length - spare - 1];
    return last ? Math.max(0, last.at + SAVE_WINDOW_MS + SAVE_WINDOW_BUFFER_MS - Date.now()) : 0;
  }
  let positionConversation;
  let previousPosition;
  let currentPosition;
  let identityBlocked = false;
  const settle = hostSettle(sdk);
  const identities = new Map();
  const writeLimit = limits.writesPerMinute ?? LEGACY_WRITES_PER_MINUTE;
  const writes = [];
  let writeQueue = Promise.resolve();
  let writeQueueActive = 0;
  let dirtyPending = null;
  // The game line (execution) of the save this page restored. Paid calls of that line made after
  // the save was written, by a page that closed or failed to save before writing them, can be
  // adopted from the platform's records; calls of any other line are another page's progress.
  let restoredExecution = null;
  // Two clocks: one can be set back, the other may stand still while the device sleeps.
  const [openedAt, openedTick] = [Date.now(), performance.now()];
  const justOpened = () => {
    const open = Date.now() - openedAt;
    return open >= 0 && Math.max(open, performance.now() - openedTick) <= JUST_OPENED_MS;
  };
  // Whether the restored save had sat unchanged for QUIET_MS: only then are the paid calls of
  // the line that wrote it taken as this game's own, and not as another tab still playing.
  let restoredQuiet = false;
  // Paid calls of this game line that could not be adopted: the player may choose to go on from
  // the save without them (game.save.continueFromSave()).
  let unadoptable = null;
  let dirtySeq = 0;
  let dirtyStreakSince = null;
  let dirtyStreakEpoch = null;
  let dirtyTimer = null;
  let dirtyPaused = false;
  let checkpointInFlight = 0;
  let coalescedFlushInFlight = null;
  let lastDetachedFlush = Promise.resolve();
  let epochWaitController = new AbortController();

  function abortEpochWaits() {
    checkpoints.reset();
    epochWaitController.abort();
    epochWaitController = new AbortController();
  }

  function combinedSignal(callerSignal, allowPostEpoch) {
    if (allowPostEpoch) return callerSignal;
    const epochSignal = epochWaitController.signal;
    if (!callerSignal) return epochSignal;
    return AbortSignal.any([callerSignal, epochSignal]);
  }

  // One monotonic paid position per context scope and conversation. A settled
  // receipt outranks its earlier admission even when the request seq is equal.
  const paidByConversation = new Map();
  const mainByConversation = new Map();
  // Replies the saves name and the chat no longer has, passed over when the player replaced the game.
  const goneReplies = new Set();
  // The same for paid calls: a platform may give their places in the record to the calls made next.
  const goneCalls = new Set();
  const observedScopesByConversation = new Map();
  let statePosition;
  let lastChecked;

  function rememberScope(conversation, scope) {
    if (!conversation) return;
    const normalized = normalizeScope(scope);
    if (!normalized) return;
    let map = observedScopesByConversation.get(conversation);
    if (!map) observedScopesByConversation.set(conversation, map = new Map());
    const key = contextKey(normalized);
    if (!map.has(key) && map.size >= 128) {
      map.delete(map.keys().next().value);
    }
    map.set(key, normalized);
  }

  function rememberPositionScopes(position) {
    if (!position?.conversation) return;
    for (const row of position.contexts ?? []) rememberScope(position.conversation, parseScopeKey(row?.key));
    for (const row of position.paid ?? []) rememberScope(position.conversation, parseScopeKey(row?.key));
  }

  function stepsScopes(steps) {
    const scopes = [];
    for (const item of steps ?? []) {
      const step = def.steps && Object.hasOwn(def.steps, item?.step) ? def.steps[item.step] : undefined;
      if (step?.channel === 'context') {
        const normalized = normalizeScope({ context: step.context, instance: item?.instance ?? '', source: 'card' });
        if (normalized) scopes.push(normalized);
      }
    }
    return scopes;
  }

  function retryableStepScopes(retryable) {
    const raw = stepsScopes(retryable?.steps);
    if (!raw.length) return [];
    const seen = new Set();
    const unique = [];
    for (const scope of raw) {
      const key = contextKey(scope);
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(scope);
    }
    return unique;
  }

  function restoreRetryableMeta(conversation, meta) {
    if (!meta) return;
    runtime.restoreRetryable?.(meta);
    for (const scope of stepsScopes(meta.steps)) rememberScope(conversation, scope);
  }

  async function collectKnownScopes(conversation, extraScopes = []) {
    const scopes = [...(observedScopesByConversation.get(conversation)?.values() ?? [])];
    for (const scope of extraScopes) {
      const normalized = normalizeScope(scope);
      if (normalized) scopes.push(normalized);
    }
    for (const pos of [currentPosition, statePosition]) {
      if (pos?.conversation !== conversation) continue;
      for (const row of pos.contexts ?? []) { const s = parseScopeKey(row?.key); if (s) scopes.push(s); }
      for (const row of pos.paid ?? []) { const s = parseScopeKey(row?.key); if (s) scopes.push(s); }
    }
    if (currentPosition?.conversation === conversation || statePosition?.conversation === conversation) {
      scopes.push(...stepsScopes(runtime.exportRetryable?.()?.steps));
    }
    for (const cursor of paidByConversation.get(conversation)?.values() ?? []) {
      const s = parseScopeKey(cursor?.key);
      if (s) scopes.push(s);
    }
    if (runtime.capabilities().saves) {
      try {
        const storedJournals = journals();
        const allJournals = dirtyPending?.task ? [...storedJournals, dirtyPending.task] : storedJournals;
        for (const task of allJournals) {
          if (task?.game !== def.id || task.position?.conversation !== conversation) continue;
          if (task.inFlight?.channel === 'context') {
            scopes.push({ context: task.inFlight.context, instance: task.inFlight.instance ?? '', source: 'card' });
          }
          scopes.push(...stepsScopes(task.steps));
          scopes.push(...stepsScopes(task.retryable?.steps));
          for (const pos of [task.position, task.frame?.position]) {
            if (pos?.conversation !== conversation) continue;
            for (const row of pos.contexts ?? []) { const s = parseScopeKey(row?.key); if (s) scopes.push(s); }
            for (const row of pos.paid ?? []) { const s = parseScopeKey(row?.key); if (s) scopes.push(s); }
          }
        }
      } catch { /* ignore unreadable pending storage while probing */ }
      try {
        for (const entry of index().entries) {
          if (entry?.conversation !== conversation) continue;
          if (Array.isArray(entry.retryScopes)) {
            for (const scope of entry.retryScopes) {
              const normalized = normalizeScope(scope);
              if (normalized) scopes.push(normalized);
            }
          }
          if (entry.position) {
            for (const row of entry.position.paid ?? []) { const s = parseScopeKey(row?.key); if (s) scopes.push(s); }
          } else {
            const snap = await readSnapshot(entry);
            const pos = snap?.record?.position;
            if (pos?.conversation === conversation) {
              for (const row of pos.contexts ?? []) { const s = parseScopeKey(row?.key); if (s) scopes.push(s); }
              for (const row of pos.paid ?? []) { const s = parseScopeKey(row?.key); if (s) scopes.push(s); }
              scopes.push(...stepsScopes(snap?.record?.retryable?.steps));
            }
          }
        }
      } catch { /* ignore unreadable index while probing */ }
    }
    for (const step of Object.values(def.steps ?? {})) {
      if (step?.channel === 'context' && typeof step.context === 'string' && step.context) {
        scopes.push({ context: step.context, instance: '', source: 'card' });
      }
    }
    return scopes;
  }

  function sameRoute(a, b) {
    return a?.conversation === b?.conversation &&
      (!a?.historyKey || !b?.historyKey || a.historyKey === b.historyKey);
  }

  const callIdentity = (cursor) => canonical([cursor.key, cursor.seq, cursor.callId]);
  /** Whether a save names what was left behind as gone from its chat. */
  const namesGone = (position) => goneReplies.has(position?.mainReceipt) || (position?.paid ?? []).some((cursor) => goneCalls.has(callIdentity(cursor)));

  function observePaid(position) {
    if (!position?.conversation || !position.paid?.length) return;
    let known = paidByConversation.get(position.conversation);
    if (!known) paidByConversation.set(position.conversation, known = new Map());
    for (const cursor of position.paid) {
      const identity = callIdentity(cursor);
      if (goneCalls.has(identity)) continue;
      const before = known.get(identity);
      if (!before || (cursor.settled && !before.settled)) known.set(identity, cursor);
    }
  }

  function observeMainReceipt(position) {
    if (!position?.conversation || !position.mainReceipt || goneReplies.has(position.mainReceipt)) return;
    const main = mainByConversation.get(position.conversation) ?? { ranks: new Map() };
    if (!main.receipt || includesMain(position, main)) {
      main.receipt = position.mainReceipt;
      main.revision = position.mainReceiptRevision ?? main.revision;
    }
    mainByConversation.set(position.conversation, main);
  }

  function observePosition(position) {
    rememberPositionScopes(position);
    observePaid(position);
    observeMainReceipt(position);
  }

  function rememberMain(position, history) {
    if (!history) return;
    const known = mainByConversation.get(position.conversation);
    const operation = runtime.capabilities().saves ? currentJournal(position)?.inFlight : null;
    if (!known && operation?.channel !== 'main') return;
    const main = known ?? { ranks: new Map() };
    for (const [rank, item] of history.items.entries()) main.ranks.set(item.id, rank);
    if (operation?.channel === 'main' && operation.conversationKey === position.historyKey) {
      const after = operation.historyTail === null ? -1 : history.items.findIndex(item => item.id === operation.historyTail);
      if (after !== -1 || operation.historyTail === null) {
        const next = history.items.slice(after + 1);
        const users = new Set(next.filter(item => item.role === 'user' && item.complete).map(item => item.id));
        const reply = next.findLast(item => item.role === 'ai' && item.complete && users.has(item.replyTo));
        if (reply) {
          mainByConversation.set(position.conversation, main);
          observeMainReceipt({ ...position, mainReceipt: reply.id, mainReceiptRevision: history.revision });
        }
      }
    }
    mainByConversation.set(position.conversation, main);
  }

  function includesMain(position, main) {
    if (!main?.receipt) return true;
    const receipt = Object.hasOwn(position, 'mainReceipt') ? position.mainReceipt : position.message;
    if (receipt === main.receipt) return true;
    if (receipt && /^\d+$/.test(position.mainReceiptRevision ?? '') && /^\d+$/.test(main.revision ?? '') &&
        BigInt(position.mainReceiptRevision) > BigInt(main.revision)) return true;
    const floor = main.ranks.get(main.receipt);
    return floor !== undefined && (main.ranks.get(receipt) ?? -1) > floor;
  }

  function latestPaid(cursors) {
    const latest = new Map();
    for (const cursor of cursors) {
      const previous = latest.get(cursor.key);
      if (!previous || cursor.seq > previous.seq) latest.set(cursor.key, cursor);
    }
    return [...latest.values()];
  }

  function paidCursors(contexts) {
    const cursors = [];
    const prefix = `hg:${def.id}:`;
    for (const scope of contexts) {
      if ((scope.source ?? 'card') !== 'card') continue;
      const key = contextKey(scope);
      const terminals = new Map(scope.entries.filter(entry => entry.role === 'assistant' && entry.settled === true)
        .map(entry => [entry.callId, entry.seq]));
      for (const request of scope.entries) {
        const operation = request.vars?.hg?.operation;
        if (request.role !== 'user' || !request.callId || typeof operation !== 'string' || !operation.startsWith(prefix)) continue;
        const terminalSeq = terminals.get(request.callId);
        cursors.push({ key, seq: request.seq, callId: request.callId, operation,
          settled: terminalSeq > request.seq,
          ...(terminalSeq > request.seq ? { terminalSeq } : {}) });
      }
    }
    return cursors;
  }

  function includesPaid(position, cursor) {
    const represented = position?.paid?.find(row => row.key === cursor.key);
    if (represented) {
      return represented.seq > cursor.seq || (represented.seq === cursor.seq &&
        represented.callId === cursor.callId && (!cursor.settled || represented.settled));
    }
    if (position?.paid) return false;
    // Older checkpoints recorded the history tail but no explicit paid cursor.
    const tail = position?.contexts?.find(row => row.key === cursor.key);
    return Boolean(tail && tail.seq >= (cursor.terminalSeq ?? cursor.seq) &&
      (tail.seq > (cursor.terminalSeq ?? cursor.seq) || tail.callId === cursor.callId));
  }

  function paidConflict(position, operation, allowSettledReceipt = false) {
    if (!position) return null;
    if (runtime.capabilities().saves) {
      observePosition(currentJournal(position)?.position);
      for (const entry of index().entries) {
        if (entry.position && sameRoute(entry.position, position)) observePosition(entry.position);
      }
    }
    let ownSettled = false;
    for (const cursor of paidByConversation.get(position.conversation)?.values() ?? []) {
      if (includesPaid(position, cursor)) continue;
      if (operation?.channel === 'context' && operation.key === cursor.operation &&
          cursor.key === contextKey({ context: operation.context, instance: operation.instance })) {
        ownSettled ||= cursor.settled && !allowSettledReceipt;
      } else {
        return 'newer_progress';
      }
    }
    return ownSettled ? 'settled_pending' : null;
  }

  function ambiguousOperation(position, operation) {
    const scope = contextKey({ context: operation.context, instance: operation.instance });
    const cursors = paidByConversation.get(position.conversation)?.values() ?? [];
    let seen = false;
    for (const cursor of cursors) {
      if (cursor.key !== scope || cursor.operation !== operation.key) continue;
      if (seen) return true;
      seen = true;
    }
    return false;
  }

  function hasVerifiedAnchors(position) {
    return !position || !lastChecked || !sameRoute(position, lastChecked.position) ||
      contextAnchorsMatch(position, lastChecked);
  }

  function guardPaid(position, operation, source = position) {
    const conflict = paidConflict(position, operation) ?? (!hasVerifiedAnchors(source) ? 'progress_unverified' : null);
    if (conflict) throw Object.assign(new Error('Paid progress could not be preserved by the write'), { code: conflict });
  }

  /** conversation: whose progress would be lost. */
  function newerBundle(conversation) {
    return Object.assign(new Error('The complete save would replace known paid progress'), { code: 'newer_progress', conversation });
  }

  /** The conversations whose progress a write must not lose. Without slots every conversation's
   * saves share one set of keys, so that is each one known. A slot holds one game: only what is
   * in it, or belongs in it, can be written over. */
  function conversationsToKeep(position, entries) {
    const known = new Set([
      ...paidByConversation.keys(),
      ...[...mainByConversation].filter(([, main]) => main.receipt).map(([id]) => id),
    ]);
    if (!runtime.slots) return known;
    const held = new Set([position.conversation, ...entries.map((entry) => entry.conversation),
      ...journals().map((task) => task.position?.conversation)]);
    return new Set([...known].filter((conversation) => held.has(conversation)));
  }

  function coversKnownProgress(position, conversation) {
    return position && includesMain(position, mainByConversation.get(conversation)) &&
      [...(paidByConversation.get(conversation)?.values() ?? [])].every(cursor => includesPaid(position, cursor));
  }

  /** The paid progress a write would lose is this page's own, made while the write waited its turn:
   * the write is out of date and is left out; the state as it is now has a save of its own coming.
   * dated: such a write, of the game as it was. Never for another page's progress, which this page's state does not hold either.
   * A chat whose first call is still out has no position of its state yet: every call must then be of this turn. */
  const overtaken = (position) => {
    const { conversation } = position ?? {};
    // The position of another chat, played on this page before, says nothing about this one.
    const own = statePosition?.conversation === conversation ? statePosition : {};
    if (!conversation || !includesMain(own, mainByConversation.get(conversation))) return false;
    const mine = runtime.callsOfTurn?.();
    return [...(paidByConversation.get(conversation)?.values() ?? [])].every((cursor) =>
      includesPaid(own, cursor) || Boolean(mine && cursor.operation?.startsWith(mine)));
  };

  async function savedProgress(entries, conversation) {
    for (const entry of entries.toReversed()) {
      if (entry.conversation !== conversation) continue;
      if (coversKnownProgress(entry.position, conversation) ||
          coversKnownProgress((await readSnapshot(entry))?.record.position, conversation)) return entry;
    }
    return null;
  }

  function observeStoredProgress(records, entries) {
    for (const task of records) if (task.game === def.id) observePosition(task.position);
    for (const entry of entries) observePosition(entry.position);
  }

  async function guardBundle(records, entries, position, checkpoint = false) {
    const previousEntries = index().entries;
    observeStoredProgress(journals(), previousEntries);

    const retainedRoutes = new Set();
    for (const task of records) {
      if (task.game !== def.id) continue;
      if (checkpoint && task.completed && sameConversation(task, position) &&
          coversKnownProgress(position, position.conversation)) {
        // A newer checkpoint for this conversation supersedes an older completed
        // hg-pending left on disk from an earlier coalesced flush; writeCheckpoint
        // removes the superseded journal after committing the checkpoint index.
        continue;
      }
      if (task.completed && await savedProgress(entries, task.position.conversation)) {
        // Already covered by a newer checkpoint in entries (e.g. crash between set(META) and clearPending).
        continue;
      }
      const conflict = paidConflict(task.position, task.inFlight);
      if (!includesMain(task.position, mainByConversation.get(task.position.conversation))) throw newerBundle(task.position.conversation);
      if (conflict) {
        if (sameRoute(task.position, position) && conflict === 'settled_pending') {
          guardPaid(task.position, task.inFlight);
        }
        throw newerBundle(task.position.conversation);
      }
      retainedRoutes.add(task.position.conversation);
    }

    for (const conversation of conversationsToKeep(position, previousEntries)) {
      if (retainedRoutes.has(conversation) || await savedProgress(entries, conversation)) continue;
      if (checkpoint && await savedProgress(previousEntries, conversation)) {
        throw turnError('save_over_budget', 'The checkpoint index cannot retain all paid saves');
      }
      throw newerBundle(conversation);
    }
  }

  async function guardStateWrite(task) {
    guardPaid(task.position, task.inFlight, statePosition ?? task.position);
    await guardBundle(journalsWith(task), index().entries, task.position);
  }

  function representedPosition(position, source = statePosition) {
    const paid = [...(paidByConversation.get(position?.conversation)?.values() ?? [])];
    const current = sameRoute(source, position) ? source : undefined;
    return { ...position, mainReceipt: current && Object.hasOwn(current, 'mainReceipt') ? current.mainReceipt : current?.message ?? null,
      mainReceiptRevision: current?.mainReceiptRevision ?? null,
      paid: latestPaid(paid.filter(cursor => current && includesPaid(current, cursor))) };
  }

  function adoptPosition(position) {
    statePosition = position;
    identityBlocked = false;
    observePosition(position);
  }

  function stateBehind() {
    return currentPosition && (!hasVerifiedAnchors(statePosition) ||
      Boolean(paidConflict(representedPosition(currentPosition))));
  }

  function settlePosition(position, operation) {
    const paid = (position.paid ?? []).map(cursor => {
      const alreadySettled = sameRoute(statePosition, position) &&
        includesPaid(statePosition, { ...cursor, settled: true });
      return cursor.operation === operation.key || alreadySettled ? { ...cursor, settled: true } : cursor;
    });
    // A seat the stream move left behind is no longer listed; the state holds its calls all the same.
    const held = sameRoute(statePosition, position) ? statePosition.paid ?? [] : [];
    const settled = { ...position, paid: latestPaid([...paid, ...held]) };
    adoptPosition(settled);
    return settled;
  }

  function pruneWrites(now = Date.now()) {
    while (writes.length && now - writes[0] >= SAVE_WINDOW_MS + SAVE_WINDOW_BUFFER_MS) writes.shift();
  }

  function canGuardBundleSync(records, entries, position, checkpoint = false) {
    const previousEntries = index().entries;
    observeStoredProgress(journals(), previousEntries);

    const retainedRoutes = new Set();
    for (const task of records) {
      if (task.game !== def.id) continue;
      if (checkpoint && task.completed && sameConversation(task, position) &&
          coversKnownProgress(position, position.conversation)) {
        continue;
      }
      if (task.completed && entries.some((entry) => entry.conversation === task.position.conversation &&
          entry.position && coversKnownProgress(entry.position, task.position.conversation))) {
        continue;
      }
      const conflict = paidConflict(task.position, task.inFlight);
      if (!includesMain(task.position, mainByConversation.get(task.position.conversation))) throw newerBundle(task.position.conversation);
      if (conflict) {
        if (sameRoute(task.position, position) && conflict === 'settled_pending') {
          guardPaid(task.position, task.inFlight);
        }
        throw newerBundle(task.position.conversation);
      }
      retainedRoutes.add(task.position.conversation);
    }

    for (const conversation of conversationsToKeep(position, previousEntries)) {
      if (retainedRoutes.has(conversation)) continue;
      const covered = entries.some((entry) => entry.conversation === conversation &&
        entry.position && coversKnownProgress(entry.position, conversation));
      if (covered) continue;
      const needsAsync = entries.some((entry) => entry.conversation === conversation && !entry.position) ||
        (checkpoint && previousEntries.some((entry) => entry.conversation === conversation && !entry.position));
      if (needsAsync) return false;
      if (checkpoint && previousEntries.some((entry) => entry.conversation === conversation &&
          entry.position && coversKnownProgress(entry.position, conversation))) {
        throw turnError('save_over_budget', 'The checkpoint index cannot retain all paid saves');
      }
      throw newerBundle(conversation);
    }
    return true;
  }

  async function saveSetWithRetry(key, materialize, { epoch, signal, allowPostEpoch, isRemoval = false, position, operation, source, entries, dated = false, made, parts, pace, initialRateLimitError = null } = {}) {
    let retryAttempt = 0;
    let firstRateLimitAt = null;
    const waitSignal = combinedSignal(signal, allowPostEpoch);

    async function sleepForRateLimit(error) {
      if (waitSignal?.aborted) throw abortError();
      if (!allowPostEpoch && epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
      if (allowPostEpoch && runtime.progressLock) return false;
      const now = Date.now();
      if (pace) {
        pace.first ??= now;
        firstRateLimitAt = pace.first;
        retryAttempt = pace.attempt++;
      }
      firstRateLimitAt ??= now;
      if (now - firstRateLimitAt >= RATE_LIMIT_MAX_WAIT_MS) throw error;
      const retryAfterSec = Number(error?.data?.retryAfter ?? error?.retryAfter);
      let delay;
      if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) {
        delay = Math.max(1, Math.ceil(retryAfterSec * 1000));
      } else {
        pruneWrites(now);
        if (writes.length >= writeLimit) {
          delay = Math.max(50, writes[0] + SAVE_WINDOW_MS + SAVE_WINDOW_BUFFER_MS - now);
        } else {
          delay = RATE_LIMIT_BACKOFF_MS[Math.min(retryAttempt, RATE_LIMIT_BACKOFF_MS.length - 1)];
        }
      }
      retryAttempt += 1;
      const remaining = Math.max(1, RATE_LIMIT_MAX_WAIT_MS - (now - firstRateLimitAt));
      if (pace) throw { retryIn: Math.min(delay, remaining) };
      await waitAbortable(Math.min(delay, remaining), waitSignal);
      return true;
    }

    if (initialRateLimitError) {
      if (!await sleepForRateLimit(initialRateLimitError)) return { skipped: true };
    }

    for (;;) {
      if (waitSignal?.aborted) throw abortError();
      if (!allowPostEpoch && epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
      if (allowPostEpoch && runtime.progressLock) return { skipped: true };

      if (!isRemoval) {
        for (;;) {
          if (waitSignal?.aborted) throw abortError();
          if (!allowPostEpoch && epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
          if (allowPostEpoch && runtime.progressLock) return { skipped: true };
          const now = Date.now();
          pruneWrites(now);
          if (writes.length < writeLimit) break;
          const delay = Math.max(1, writes[0] + SAVE_WINDOW_MS + SAVE_WINDOW_BUFFER_MS - now);
          if (pace) throw { retryIn: delay };
          await waitAbortable(delay, waitSignal);
        }
      }

      if (waitSignal?.aborted) throw abortError();
      if (!allowPostEpoch && epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
      if (allowPostEpoch && runtime.progressLock) return { skipped: true };

      const materialized = materialize();
      if (!materialized) return { skipped: true };
      const { value: payload, position: pos = position, operation: op = operation, source: src = source ?? pos, entries: ent = entries, meta } = materialized;

      try {
        guardPaid(pos, op, src);
        await guardBundle(key === PENDING ? withParked(unpackJournals(payload)) : journals(),
          ent ?? (key === META ? payload.entries : index().entries), pos, key !== PENDING);
      } catch (error) {
        if (waitSignal?.aborted) throw abortError();
        // Without slots the write holds every chat's saves: what it would lose may be another chat's.
        if (error?.code === 'newer_progress' && dated && (error.conversation ?? pos.conversation) === pos.conversation &&
            overtaken(pos)) throw abortError();
        if (error?.code === 'newer_progress' || error?.code === 'progress_unverified') {
          error.progressResult = runtime.lockProgress(error.code);
        }
        throw error;
      }

      if (waitSignal?.aborted) throw abortError();
      if (!allowPostEpoch && epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
      if (allowPostEpoch && runtime.progressLock) return { skipped: true };

      if (isRemoval) {
        await sdk.save.remove(key);
        return { skipped: false, meta };
      }

      const sentAt = Date.now();
      try {
        await sdk.save.set(key, key === PENDING ? storedJournal(payload) : payload, { made, parts });
        if (key === PENDING || key === META) retireFlat(pos, op);
        writes.push(sentAt);
        return { skipped: false, meta };
      } catch (error) {
        if (error?.code === 'RATE_LIMITED') {
          if (!await sleepForRateLimit(error)) return { skipped: true };
          continue;
        }
        writes.push(sentAt);
        throw error;
      }
    }
  }

  function set(key, valueOrFn, position, operation, { remove = false, source = position, entries, signal, allowPostEpoch = false, dated = false, made, parts, pace } = {}) {
    const epoch = runtime.epoch;
    const materialize = typeof valueOrFn === 'function'
      ? valueOrFn
      : () => ({ value: valueOrFn, position, operation, source, entries });
    writeQueueActive += 1;
    const next = writeQueue.then(async () => {
      try {
        await saveSetWithRetry(key, materialize, {
          epoch, signal, allowPostEpoch, isRemoval: remove, position, operation, source, entries, dated, made, parts, pace,
        });
      } finally {
        writeQueueActive -= 1;
      }
    });
    writeQueue = next.catch(() => {});
    return next;
  }

  function armDirtyTimer({ afterFailure = false } = {}) {
    if (!dirtyPending || dirtyPaused || checkpointInFlight > 0 || coalescedFlushInFlight) return;
    if (runtime.progressLock || runtime.disposed || dirtyPending.epoch !== runtime.epoch) {
      discardDirty();
      return;
    }
    if ((dirtyPending.failures ?? 0) >= COALESCE_MAX_FAILURES) return;
    if (dirtyTimer) { clearTimeout(dirtyTimer); dirtyTimer = null; }
    let delay;
    if (afterFailure) {
      const failures = Math.max(1, dirtyPending.failures ?? 1);
      delay = Math.min(COALESCE_MAX_WAIT_MS, COALESCE_DEBOUNCE_MS * (2 ** (failures - 1)));
    } else {
      const elapsed = Date.now() - dirtyPending.firstDirtyAt;
      const remainingMax = COALESCE_MAX_WAIT_MS - elapsed;
      if (remainingMax <= 0) {
        void flushCoalesced();
        return;
      }
      delay = Math.min(COALESCE_DEBOUNCE_MS, remainingMax);
    }
    dirtyTimer = setTimeout(() => {
      dirtyTimer = null;
      void flushCoalesced();
    }, delay);
    dirtyTimer?.unref?.();
  }

  function pauseCoalesce() {
    dirtyPaused = true;
    if (dirtyTimer) { clearTimeout(dirtyTimer); dirtyTimer = null; }
  }

  function resumeCoalesce() {
    dirtyPaused = false;
    armDirtyTimer();
  }

  function discardDirty(expectedEpoch = null, { preserveStreak = false } = {}) {
    if (expectedEpoch !== null && dirtyPending?.epoch !== expectedEpoch) {
      if (!preserveStreak && (expectedEpoch === null || dirtyStreakEpoch === expectedEpoch)) {
        dirtyStreakSince = null;
        dirtyStreakEpoch = null;
      }
      return;
    }
    if (dirtyTimer) { clearTimeout(dirtyTimer); dirtyTimer = null; }
    dirtyPending = null;
    if (!preserveStreak) {
      dirtyStreakSince = null;
      dirtyStreakEpoch = null;
    }
  }

  function refreshCompletedTask(task, epoch) {
    if (!task?.completed || epoch !== runtime.epoch) return task;
    const next = {
      ...task,
      commands: runtime.rows.filter((command) => command.g > task.startG),
      carry: [...runtime.carry, ...runtime.rows].filter((command) => command.g <= task.startG && command.g > runtime.sentThrough),
      sentThrough: runtime.sentThrough,
      replayBaseline: runtime.base,
    };
    const packed = packJournals(journalsWith(next));
    return journalBytes(packed) <= budget() ? next : task;
  }

  function isDetachedTaskSupersededLocally(task) {
    if (!task?.position?.conversation) return false;
    const conv = task.position.conversation;
    // Only skip if THIS instance's own local progress already supersedes this detached snapshot
    // (never mask cross-tab newer_progress where statePosition itself is behind).
    const conflict = paidConflict(task.position, task.inFlight);
    if (!conflict) return false;
    const localCovers = (statePosition?.conversation === conv && coversKnownProgress(statePosition, conv)) ||
      (dirtyPending?.task?.position?.conversation === conv && coversKnownProgress(dirtyPending.task.position, conv));
    return Boolean(localCovers);
  }

  function writeDetachedTask(task, { sync = false } = {}) {
    if (!task || !runtime.capabilities().saves || runtime.progressLock) return Promise.resolve();
    const materializeDetached = () => {
      if (isDetachedTaskSupersededLocally(task)) return null;
      const packed = packJournals(journalsWith(task));
      if (journalBytes(packed) > budget()) return null;
      return {
        value: packed,
        position: task.position,
        operation: task.inFlight,
        source: task.position,
      };
    };

    if (sync && writeQueueActive === 0) {
      const now = Date.now();
      pruneWrites(now);
      if (writes.length < writeLimit) {
        const mat = materializeDetached();
        if (!mat) return Promise.resolve();
        try {
          guardPaid(mat.position, mat.operation, mat.source);
          if (canGuardBundleSync(withParked(unpackJournals(mat.value)), index().entries, mat.position, false)) {
            const sentAt = Date.now();
            writeQueueActive += 1;
            const started = Promise.resolve().then(() => { /* attach after sync kickoff */ });
            let direct;
            try {
              direct = Promise.resolve(sdk.save.set(PENDING, storedJournal(mat.value)));
            } catch (syncError) {
              direct = Promise.reject(syncError);
            }
            const tracked = direct.then(
              () => { retireFlat(mat.position, mat.operation); writes.push(sentAt); },
              async (error) => {
                if (error?.code === 'RATE_LIMITED') {
                  await saveSetWithRetry(PENDING, materializeDetached, {
                    epoch: runtime.epoch, allowPostEpoch: true, initialRateLimitError: error,
                  });
                  return;
                }
                writes.push(sentAt);
                throw error;
              },
            ).finally(() => {
              writeQueueActive -= 1;
            });
            writeQueue = Promise.all([writeQueue, started, tracked]).then(() => {}, () => {});
            lastDetachedFlush = tracked.catch(() => {});
            return lastDetachedFlush;
          }
        } catch (error) {
          if (error?.code === 'newer_progress' || error?.code === 'progress_unverified') {
            runtime.lockProgress(error.code);
          }
          return Promise.resolve();
        }
      }
    }

    const queued = set(PENDING, materializeDetached, task.position, task.inFlight, { allowPostEpoch: true }).catch(() => {});
    lastDetachedFlush = queued;
    return queued;
  }

  function flushCoalesced({ detach = false, sync = false } = {}) {
    if (dirtyTimer) { clearTimeout(dirtyTimer); dirtyTimer = null; }
    if (!dirtyPending) return coalescedFlushInFlight ?? Promise.resolve();
    if (dirtyPending.epoch === runtime.epoch) {
      dirtyPending.task = clone(refreshCompletedTask(dirtyPending.task, dirtyPending.epoch));
    }
    if (detach) {
      const snap = dirtyPending;
      dirtyPending = null;
      dirtyStreakSince = null;
      dirtyStreakEpoch = null;
      return writeDetachedTask(snap.task, { sync });
    }
    if (coalescedFlushInFlight) return coalescedFlushInFlight;

    const initialEpoch = dirtyPending.epoch;
    let failed = false;
    writeQueueActive += 1;
    const job = writeQueue.then(async () => {
      try {
        const res = await saveSetWithRetry(PENDING, () => {
          if (!dirtyPending || dirtyPaused) return null;
          const current = dirtyPending;
          const latestTask = current.epoch === runtime.epoch
            ? refreshCompletedTask(current.task, current.epoch)
            : current.task;
          if (isDetachedTaskSupersededLocally(latestTask)) return null;
          const packed = packJournals(journalsWith(latestTask));
          if (journalBytes(packed) > budget()) {
            emit('save:over-budget', { bytes: journalBytes(packed) });
            throw turnError('save_over_budget', 'Pending turn exceeds the storage budget');
          }
          return {
            value: packed,
            position: latestTask.position,
            operation: latestTask.inFlight,
            source: latestTask.position,
            meta: { seq: current.seq, epoch: current.epoch },
          };
        }, { epoch: initialEpoch, allowPostEpoch: false });
        if (!res.skipped && res.meta && dirtyPending && dirtyPending.seq === res.meta.seq) {
          dirtyPending = null;
          dirtyStreakSince = null;
          dirtyStreakEpoch = null;
        } else if (!res.skipped && res.meta) {
          dirtyStreakSince = Date.now();
          dirtyStreakEpoch = runtime.epoch;
        }
      } catch (error) {
        failed = true;
        const terminal = runtime.progressLock || runtime.disposed || initialEpoch !== runtime.epoch ||
          error?.code === 'save_over_budget' || error?.code === 'ABORTED' ||
          error?.code === 'newer_progress' || error?.code === 'progress_unverified' ||
          error?.message === 'Conversation changed';
        if (terminal) {
          discardDirty(initialEpoch);
        } else if (dirtyPending && dirtyPending.epoch === initialEpoch) {
          dirtyPending.failures = (dirtyPending.failures ?? 0) + 1;
        }
      } finally {
        writeQueueActive -= 1;
        if (coalescedFlushInFlight === job) coalescedFlushInFlight = null;
        if (dirtyPending) armDirtyTimer({ afterFailure: failed });
      }
    });
    coalescedFlushInFlight = job;
    writeQueue = job.catch(() => {});
    return job.catch(() => {});
  }

  function awaitCoalescedFlush() {
    return coalescedFlushInFlight ?? Promise.resolve();
  }

  function flushForLifecycle({ detach = true, sync = true } = {}) {
    if (!dirtyPending) return Promise.resolve();
    return flushCoalesced({ detach, sync });
  }

  function onPlayerDispatch() {
    if (!dirtyPending || dirtyPending.epoch !== runtime.epoch) return;
    dirtyPending.task = clone(refreshCompletedTask(dirtyPending.task, dirtyPending.epoch));
    dirtyPending.revision = runtime.revision;
    dirtyPending.failures = 0;
    dirtyPending.seq = ++dirtySeq;
    void flushCoalesced({ detach: false });
  }

  function flushTaskNow(task, epoch, { sync = true } = {}) {
    if (dirtyPending && dirtyPending.epoch === epoch && sameConversation(dirtyPending.task, task.position)) {
      discardDirty(epoch);
    }
    return writeDetachedTask(clone(task), { sync });
  }

  async function validatePending(task, { reserve = 0 } = {}) {
    // Check completed-journal storage budget before invoking the model so over-budget
    // turns fail closed without charging, while large transient inFlight.vars on
    // multi-seat games do not cause false over-budget errors when inFlight is not persisted.
    const checkTask = task.compact && task.maxCharge == null && task.inFlight?.channel === 'context'
      ? { ...task, inFlight: null, completed: true }
      : task;
    const limit = reserve > 0 ? Math.max(0, budget() - reserve) : budget();
    await parkOthers(checkTask, limit);
    const packed = packJournals(journalsWith(checkTask, limit));
    const bytes = journalBytes(packed, limit);
    if (bytes > limit) {
      emit('save:over-budget', { bytes });
      throw turnError('save_over_budget', 'Pending turn exceeds the storage budget');
    }
    try {
      guardPaid(task.position, task.inFlight, statePosition ?? task.position);
      await guardBundle(journalsWith(task), index().entries, task.position, false);
    } catch (error) {
      if (error?.code === 'newer_progress' || error?.code === 'progress_unverified') {
        error.progressResult = runtime.lockProgress(error.code);
      }
      throw error;
    }
  }

  async function schedulePending(task, epoch) {
    if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
    await parkOthers(task, budget());
    if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
    const packed = packJournals(journalsWith(task));
    const bytes = journalBytes(packed);
    if (bytes > budget()) {
      emit('save:over-budget', { bytes });
      throw turnError('save_over_budget', 'Pending turn exceeds the storage budget');
    }
    const firstDirtyAt = dirtyStreakEpoch === epoch && dirtyStreakSince !== null ? dirtyStreakSince : Date.now();
    dirtyStreakSince = firstDirtyAt;
    dirtyStreakEpoch = epoch;
    dirtyPending = {
      task: clone(task),
      epoch,
      firstDirtyAt,
      revision: runtime.revision,
      failures: 0,
      seq: ++dirtySeq,
    };
    if (Date.now() - firstDirtyAt >= COALESCE_MAX_WAIT_MS) {
      void flushCoalesced();
    } else if (!dirtyPaused && checkpointInFlight === 0 && !coalescedFlushInFlight) {
      armDirtyTimer();
    }
  }

  function get(key) {
    const value = sdk.save?.get(key);
    return key === PENDING || PARKED.includes(key) ? expandValue(value) : value;
  }

  function unpackJournals(saved) {
    if (saved?.journals) return saved.journals;
    return saved?.position ? [saved] : [];
  }

  function pendingJournals() {
    return unpackJournals(get(PENDING));
  }

  function parkedJournals() {
    return PARKED.map((key) => get(key)).filter((task) => task?.position);
  }

  // A journal in hg-pending is newer than a parked copy of the same conversation.
  function withParked(records) {
    return [...records, ...parkedJournals().filter((parked) =>
      !records.some((task) => sameConversation(task, parked.position)))];
  }

  function journals() {
    return withParked(pendingJournals());
  }

  function hasLocalJournal(position) {
    if (parkedJournals().some((task) => task.game === def.id && task.position.conversation === position.conversation)) return true;
    const saved = get(PENDING);
    if (saved == null) return false;
    const records = Array.isArray(saved.journals) ? saved.journals : [saved];
    if (records.some(task => typeof task?.position?.conversation !== 'string')) return null;
    return records.some(task => task.game === def.id && task.position.conversation === position.conversation);
  }

  // hg-pending holds one journal per conversation. A journal another conversation left
  // unresolved (an outcome that was never confirmed) stays for that conversation's recovery,
  // but it must not crowd out the turn being played now. Once the key would pass its budget the
  // oldest unresolved journals of other conversations go first; that conversation finds the
  // platform's paid records ahead of its save when it is opened again and locks instead of
  // charging twice. A completed journal is the only copy of paid progress not yet in a
  // checkpoint, so it never gives way here; parkOthers moves it to a key of its own instead.
  function journalsWith(task, limit = budget()) {
    const records = mergeJournals(task);
    while (journalBytes(packJournals(records), limit) > limit) {
      const oldest = records.findIndex((old, i) => i < records.length - 1 && !old.completed);
      if (oldest < 0) break;
      records.splice(oldest, 1);
    }
    return records;
  }

  function mergeJournals(task) {
    let indexedEntries = [];
    try { indexedEntries = index().entries; } catch { /* ignore unreadable index */ }
    const parked = new Set(parkedJournals().map((record) => canonical(record)));
    return [
      ...pendingJournals().filter((old) => {
        if (sameConversation(old, task.position)) return false;
        if (parked.has(canonical(old))) return false;
        // Prune another conversation's stale completed journal if a newer checkpoint
        // already covers all known paid progress for that conversation.
        if (old.completed && old.game === def.id && paidConflict(old.position, old.inFlight) &&
            indexedEntries.some((entry) => entry.conversation === old.position?.conversation &&
              entry.position && coversKnownProgress(entry.position, old.position.conversation))) {
          return false;
        }
        return true;
      }),
      clone(task),
    ];
  }

  const sameConversation = (task, position) => task.game === def.id &&
    task.position?.conversation === position?.conversation &&
    (!task.position?.historyKey || !position?.historyKey || task.position.historyKey === position.historyKey);

  function currentJournal(position = currentPosition) {
    if (position && recovered?.epoch === runtime.epoch && sameConversation(recovered.task, position)) return recovered.task;
    return position ? journals().find((task) => sameConversation(task, position)) : undefined;
  }

  function index() {
    const value = get(META);
    // A card can replace its game in place; the old game's index then names another game.
    // Those saves can never be restored here, so this game starts as if storage were empty
    // and its first checkpoint takes the slots over. A damaged index of this game still throws.
    if (value == null || (value.version === 1 && typeof value.game === 'string' && value.game !== def.id)) {
      return { version: 1, game: def.id, entries: [] };
    }
    return validIndex(clone(value), def.id);
  }

  async function readArchive() {
    if (!sdk.archive?.list) return { unavailable: true, networkError: false };
    try {
      const result = await answered(sdk.archive.list());
      const current = result?.items?.filter(item => item.isCurrent) ?? [];
      return { current: current.length === 1 ? current[0] : null, ambiguous: current.length > 1, networkError: false,
        none: result?.items?.length === 0 };
    } catch (error) {
      const unavailable = absent(error);
      return { unavailable, networkError: !unavailable && (error?.code ?? 'NETWORK') === 'NETWORK' };
    }
  }

  async function storedPositions({ requireReadable = false } = {}) {
    if (!runtime.capabilities().saves) {
      if (requireReadable && sdk.save?.get) throw turnError('save_unavailable', 'Save storage is unavailable');
      return [];
    }
    const pending = get(PENDING);
    if (requireReadable) {
      const meta = get(META);
      if (sdk.save.keys().some(key => (key === PENDING && pending == null) ||
          ((key === META || KEYS.includes(key)) && meta == null))) {
        throw turnError('save_unavailable', 'Save storage is incomplete');
      }
    }
    const records = unpackJournals(pending);
    if (requireReadable && pending != null &&
        ((!pending.position && !Array.isArray(pending.journals)) || records.some(task => !task?.position))) {
      throw turnError('save_unavailable', 'Cannot identify saved journals');
    }
    const positions = withParked(records).filter(task => task.game === def.id).map(task => task.position);
    for (const entry of index().entries) {
      const snapshot = requireReadable || !entry.position ? await readSnapshot(entry) : null;
      const position = requireReadable ? snapshot?.record.position : entry.position ?? snapshot?.record.position;
      if (requireReadable && (!position || entry.position && (
          entry.position.conversation !== position.conversation ||
          entry.position.historyKey !== position.historyKey ||
          entry.position.archiveId !== position.archiveId))) {
        throw turnError('save_unavailable', 'Cannot identify a saved checkpoint');
      }
      if (position) positions.push(position);
    }
    if (requireReadable && positions.some(position => typeof position?.conversation !== 'string' ||
        !position.conversation || (position.historyKey !== null &&
          (typeof position.historyKey !== 'string' || !position.historyKey)) ||
        (Object.hasOwn(position, 'archiveId') && (typeof position.archiveId !== 'string' || !position.archiveId)))) {
      throw turnError('save_unavailable', 'Cannot identify a saved conversation');
    }
    return positions;
  }

  function archiveIdentity(position) {
    return position.archiveId ?? (position.conversation === position.historyKey ? null : position.conversation);
  }

  async function storedIdentity(historyKey) {
    const positions = (await storedPositions()).filter(position => position?.historyKey === historyKey);
    const pinned = identities.get(historyKey);
    if (pinned) positions.push(pinned);
    const conversation = new Set(positions.map(position => position.conversation));
    const archive = new Set(positions.map(archiveIdentity).filter(Boolean));
    return { conversation: [...conversation][0], archiveId: [...archive][0],
      ambiguous: conversation.size > 1 || archive.size > 1 };
  }

  async function conversationIdentity(history, archive) {
    const id = archive.current?.id;
    const archiveId = typeof id === 'string' && id ? id : null;
    if (archive.ambiguous || (positionConversation && archiveId && positionConversation !== archiveId)) {
      return { identity: null, conflict: true };
    }
    const previousArchive = previousPosition ? archiveIdentity(previousPosition) : null;
    if (!positionConversation && archiveId && archiveId === previousArchive) {
      return { identity: null, conflict: true };
    }
    const historyKey = typeof history?.conversationKey === 'string' && history.conversationKey ? history.conversationKey : null;
    if (!historyKey) {
      if (!archiveId || archive.current?.messageCount !== 0 || history) return { identity: null, conflict: false };
      // An archive without messages can still have a local game. A history-only
      // save might belong to this archive until both identities can be verified.
      const known = [...identities.values(), ...await storedPositions({ requireReadable: true })];
      if (known.some(position => {
        const knownArchive = archiveIdentity(position);
        return position.historyKey && (!knownArchive || knownArchive === archiveId);
      })) {
        return { identity: null, conflict: true };
      }
      return { identity: { conversation: archiveId, historyKey: null }, conflict: false };
    }

    const fixed = await storedIdentity(historyKey);
    if (fixed.ambiguous || (archiveId && fixed.archiveId && archiveId !== fixed.archiveId)) {
      return { identity: null, conflict: true };
    }
    // A known history-only save does not prove the UUID of a target entered during a switch.
    if (previousPosition && archiveId && fixed.conversation === historyKey && !fixed.archiveId) {
      return { identity: null, conflict: true };
    }
    const boundArchive = archiveId ?? fixed.archiveId;
    if (positionConversation && boundArchive && positionConversation !== boundArchive) {
      return { identity: null, conflict: true };
    }
    if (previousPosition?.historyKey === historyKey &&
        (!archiveId || positionConversation !== archiveId || archiveId !== previousArchive)) {
      return { identity: null, conflict: true };
    }
    // The history key is the stable identity only on hosts that do not offer archives.
    // A transient archive error must never create a second identity for the same conversation.
    const conversation = fixed.conversation ?? archiveId ?? (archive.unavailable ? historyKey : null);
    if (!conversation) return { identity: null, conflict: false };
    return {
      identity: { conversation, historyKey, ...(boundArchive && boundArchive !== conversation ? { archiveId: boundArchive } : {}) },
      conflict: false,
    };
  }

  // What each seat's record held when last read, for this conversation, this game and this
  // position of the stream only: a stream move on this page lists other entries.
  let seatReads = null;
  // The minute is counted on a clock that may stand still while the device sleeps; a page that
  // comes back into view reads every seat afresh.
  function forgetReads() {
    seatReads = null;
  }
  function keptReads(epoch, conversation) {
    const moves = runtime.channel?.moves?.() ?? 0;
    if (seatReads?.epoch !== epoch || seatReads.conversation !== conversation || seatReads.moves !== moves) {
      seatReads = { epoch, conversation, moves, kept: new Map() };
    }
    return seatReads.kept;
  }

  // overtaken: whether a turn ran while this was reading; what it read is then older than what
  // the turn has left on record, and is not kept.
  async function captureOutcome({ context = true, scopes = [], signal, overtaken = () => false } = {}) {
    const epoch = runtime.epoch;
    let historyNetworkError = false;
    let historyFailed = false;
    let contextNetworkError = false;
    const [history, archive] = await Promise.all([
      readHistory(sdk).catch((err) => {
        if ((err?.code ?? 'NETWORK') === 'NETWORK') historyNetworkError = true;
        historyFailed = !absent(err);
        return null;
      }),
      readArchive(),
    ]);
    if (epoch !== runtime.epoch) return { observed: null, transientNetwork: false };
    const { identity, conflict } = await conversationIdentity(history, archive).catch(() => ({ identity: null, conflict: true }));
    if (!identity || epoch !== runtime.epoch) {
      // unread: the chat's records did not come, so nothing is known about its save.
      const here = epoch === runtime.epoch;
      // No chat has begun: a page just opened, a preview, a guest. There is nothing to read then.
      const begun = Boolean(history) || !archive.none || sdk.history?.capabilities().available === true;
      const unread = here && (historyFailed || (!archive.unavailable && begun));
      if (here) noChat = !historyFailed && !begun;
      return { observed: null, unread, transientNetwork: here && !identityBlocked && !conflict &&
        (archive.networkError || historyNetworkError) && Boolean(currentPosition) };
    }
    const extraScopes = context ? await collectKnownScopes(identity.conversation, scopes) : [];
    if (epoch !== runtime.epoch) return { observed: null, transientNetwork: false };
    let refused = false;
    const contexts = context ? await readContexts(sdk, extraScopes, keptReads(epoch, identity.conversation), [signal, epochWaitController.signal]).catch((err) => {
      if ((err?.code ?? 'NETWORK') === 'NETWORK') contextNetworkError = true;
      if (err?.code === 'RATE_LIMITED') refused = true;
      return null;
    }) : [];
    if (!contexts || epoch !== runtime.epoch) {
      const transientNetwork = epoch === runtime.epoch && !contexts && (contextNetworkError || refused) &&
        Boolean(currentPosition) && !identityBlocked;
      return { observed: null, transientNetwork, unread: epoch === runtime.epoch && !contexts,
        ...(transientNetwork && refused ? { transientCode: 'RATE_LIMITED' } : {}) };
    }
    if (context) {
      for (const scope of scopes) rememberScope(identity.conversation, scope);
      for (const scope of contexts) rememberScope(identity.conversation, scope);
    }
    if (identity.historyKey) {
      identities.set(identity.historyKey, identity);
      previousPosition = undefined;
    }
    const position = {
      ...identity,
      message: history?.items.at(-1)?.id ?? null,
      contexts: contexts.map((scope) => {
        const last = scope.entries.at(-1);
        return { key: contextKey(scope), seq: last?.seq ?? 0, callId: last?.callId ?? null };
      }),
    };
    const observed = { position, history, contexts, contextRead: context };
    if (epoch === runtime.epoch && !overtaken()) {
      if (context) {
        const paid = paidCursors(contexts);
        position.paid = latestPaid(paid);
        observePaid({ ...position, paid });
        lastChecked = observed;
      }
      currentPosition = position;
      rememberMain(position, history);
    }
    return { observed, transientNetwork: false };
  }

  async function capture(options) {
    return (await captureOutcome(options)).observed;
  }

  function contextAnchorsMatch(old, now) {
    const own = runtime.slots?.active()?.conversation === old.conversation;
    return !now.contextRead || old.contexts.every(({ key, seq, callId }) => {
      if (seq === 0) return true;
      const listed = now.contexts.filter((scope) => contextKey(scope) === key).flatMap((scope) => scope.entries);
      return listed.some((entry) => entry.seq === seq && (!callId || entry.callId === callId)) ||
        Boolean(own && runtime.channel?.leftBehind(key, seq, listed.map((entry) => entry.seq)));
    });
  }

  /** The number of the last call this page knows of, per seat of the conversation being played.
   * saved: only what the game being played names, not what the page has read of the chat since. */
  function lastCalls({ saved = false } = {}) {
    const last = {};
    const conversation = runtime.slots?.active()?.conversation;
    for (const position of [saved ? null : currentPosition, statePosition]) {
      if (!position || position.conversation !== conversation) continue;
      for (const { key, seq } of [...(position.contexts ?? []), ...(position.paid ?? [])]) {
        if (seq > (last[key] ?? 0)) last[key] = seq;
      }
    }
    return last;
  }

  /** The calls the platform lists now, { [seat]: [seq] }. Read apart from capture: nothing of
   * the game's position follows from it. */
  async function listing(conversation) {
    // Whoever plays another game or conversation next would wait for this: it ends at once then,
    // and asks nothing more, as the page's route is the other conversation's by now.
    const { signal } = epochWaitController;
    let stop;
    const left = new Promise((_, reject) => { stop = () => reject(abortError()); });
    signal.addEventListener('abort', stop, { once: true });
    const asking = (read) => (...args) => { if (signal.aborted) throw abortError(); return read(...args); };
    const read = async () => {
      const readable = sdk.context?.instances && sdk.context.list;
      const contexts = readable ? await readContexts({ capabilities: () => sdk.capabilities?.() ?? {},
        context: { instances: asking(() => sdk.context.instances()), list: asking((...args) => sdk.context.list(...args)) },
      }, await collectKnownScopes(conversation), null, [signal]) : null;
      if (!contexts) throw Object.assign(new Error('The calls of this conversation cannot be read'), { code: 'NOT_SUPPORTED' });
      return Object.fromEntries(contexts.map((scope) => [contextKey(scope), scope.entries.map((entry) => entry.seq)]));
    };
    try { return await Promise.race([read(), left]); } finally { signal.removeEventListener('abort', stop); }
  }

  function positionMatches(old, now) {
    if (!old || !now || old.conversation !== now.position.conversation) return false;
    if (old.historyKey && old.historyKey !== now.history?.conversationKey) return false;
    if (old.message && !now.history?.items.some((item) => item.id === old.message)) return false;
    return contextAnchorsMatch(old, now);
  }

  function snapshot() {
    return {
      game: def.id,
      saveVersion: def.saveVersion,
      componentVersions: runtime.componentSaveVersions,
      execution: runtime.execution,
      machine: clone(runtime.machine),
    };
  }

  async function turnFrame(position) {
    const frame = snapshot();
    return { ...frame, position, stateHash: await hashState(frame.machine.state) };
  }

  async function readTurnFrame(frame, now) {
    if (!frame || !positionMatches(frame.position, now) || await hashState(frame.machine.state) !== frame.stateHash) return null;
    return { record: frame, machine: parseSnapshot(frame) };
  }

  function parseSnapshot(data) {
    if (data.game !== def.id || !Number.isSafeInteger(data.saveVersion) || data.saveVersion < 1 ||
        data.saveVersion > def.saveVersion || typeof data.execution !== 'string') throw new Error('Unsupported save');
    const machine = data.machine;
    if (!machine || typeof machine.seed !== 'string' || !Number.isSafeInteger(machine.rng) ||
        machine.rng < 0 || machine.rng > 0xffffffff || !Number.isSafeInteger(machine.g) ||
        machine.g < 0 || !Number.isSafeInteger(machine.turn) || machine.turn < 0) throw new Error('Invalid snapshot');
    if (data.saveVersion < def.saveVersion) {
      if (!def.migrate) throw new Error('No migration for this save');
      return { ...machine, state: clone(def.migrate(data.saveVersion, clone(machine.state))) };
    }
    return clone(machine);
  }

  async function readSnapshot(entry) {
    const chunks = entry.keys.map((key) => get(key));
    if (chunks.some((chunk) => typeof chunk !== 'string')) return null;
    try {
      const record = JSON.parse(chunks.join(''));
      if (await hashState(record) !== entry.integrity || await hashState(record.machine.state) !== record.stateHash) return null;
      return { record, machine: parseSnapshot(record) };
    } catch {
      return null;
    }
  }

  async function writeCheckpoint(label, frame, framePosition, epoch, completion, signal, retryable = null, frameRevision = runtime.revision, made = 0, directDone = [], pace) {
    if (signal?.aborted || !runtime.routeReady || !runtime.capabilities().saves) return { ok: false, reason: 'denied' };
    checkpointInFlight += 1;
    if (dirtyTimer) { clearTimeout(dirtyTimer); dirtyTimer = null; }
    try {
      const retryScopes = retryableStepScopes(retryable);
      const now = await capture({ scopes: retryScopes });
      if (signal?.aborted || !now || epoch !== runtime.epoch) return { ok: false, reason: 'denied' };
      const position = representedPosition(now.position, framePosition);
      if (paidConflict(position)) {
        if (!overtaken(position) && paidConflict(position, currentJournal(now.position)?.inFlight) === 'newer_progress') {
          runtime.lockProgress('newer_progress');
        }
        return { ok: false, reason: 'denied' };
      }
      if (!hasVerifiedAnchors(framePosition)) {
        runtime.lockProgress('progress_unverified');
        return { ok: false, reason: 'denied' };
      }
      const stateHash = await hashState(frame.machine.state);
      if (signal?.aborted || runtime.epoch !== epoch) return { ok: false, reason: 'denied' };
      const record = { ...frame, stateHash, position, ...(completion ? { completion } : {}), ...(retryable ? { retryable } : {}) };
      const text = canonical(record);
      const chunks = splitSnapshot(text, chunkBytes());
      if (!chunks) {
        emit('save:over-budget', { bytes: byteLength(text) });
        return { ok: false, reason: 'over-budget' };
      }
      try {
        const old = index();
        // Preserve every indexed chunk until the next index commits. Like the
        // seed's retained store, evict the least recent checkpoints as capacity
        // fills. Keep a full bank free for the next atomic replacement.
        const records = journals();
        observeStoredProgress(records, old.entries);
        const protectedSlots = new Set(records.filter((task) => !task.completed &&
          (!completion || !sameConversation(task, now.position))).map((task) => task.slot));
        for (const conversation of conversationsToKeep(position, old.entries)) {
          if (position.conversation === conversation && coversKnownProgress(position, conversation)) continue;
          if (records.some(task => task.position.conversation === conversation &&
              !paidConflict(task.position, task.inFlight) && includesMain(task.position, mainByConversation.get(conversation)))) continue;
          const entry = await savedProgress(old.entries, conversation);
          if (entry) protectedSlots.add(entry.slot);
        }
        const occupied = new Set(old.entries.flatMap((entry) => entry.keys));
        const keys = KEYS.filter((key) => !occupied.has(key)).slice(0, chunks.length);
        const protectedChunks = old.entries.filter((entry) => protectedSlots.has(entry.slot))
          .reduce((count, entry) => count + entry.keys.length, 0);
        // A slot holds one game, so it keeps only the newest checkpoint (and any a pending
        // journal still names); its size is checked when the whole slot is written.
        let retainBudget = runtime.slots ? 0 : 3 - chunks.length - protectedChunks;
        if (keys.length !== chunks.length || retainBudget < 0) {
          emit('save:over-budget', { bytes: byteLength(text) });
          return { ok: false, reason: 'over-budget' };
        }
        const entries = [];
        for (const row of old.entries.toReversed()) {
          if (protectedSlots.has(row.slot)) entries.unshift(row);
          else if (row.conversation === position.conversation && namesGone(row.position)) continue;
          else if (row.keys.length <= retainBudget) {
            entries.unshift(row);
            retainBudget -= row.keys.length;
          }
        }
        const entry = {
          slot: executionId(), keys, bytes: byteLength(text), conversation: position.conversation,
          position: { conversation: position.conversation, historyKey: position.historyKey, paid: position.paid,
            ...(position.archiveId ? { archiveId: position.archiveId } : {}),
            mainReceipt: position.mainReceipt, mainReceiptRevision: position.mainReceiptRevision },
          ...(retryScopes.length ? { retryScopes } : {}),
          ...(directDone.length ? { directDone } : {}),
          turn: frame.machine.turn, integrity: await hashState(record),
          ...(label === undefined ? {} : { label: String(label).slice(0, 100) }),
        };
        entries.push(entry);
        for (let i = 0; !inSlot && i < keys.length; i++) {
          if (signal?.aborted || runtime.epoch !== epoch) return { ok: false, reason: 'denied' };
          // With a tiny host window a flat save can span several windows.
          // Reuse only chunks this very frame already sent and can still read.
          if (pace?.sent.get(keys[i]) === chunks[i] && get(keys[i]) === chunks[i]) continue;
          await set(keys[i], chunks[i], position, undefined, { source: framePosition, entries, signal, dated: true, pace });
          pace?.sent.set(keys[i], chunks[i]);
        }
        if (signal?.aborted || runtime.epoch !== epoch) return { ok: false, reason: 'denied' };
        // In slot mode the index and its chunks belong to the same physical value.
        const parts = inSlot ? {
          chunks: keys.map((key, i) => [key, chunks[i]]),
          covered: heldBy(frame.machine),
        } : undefined;
        await set(META, { ...old, entries }, position, undefined, { source: framePosition, signal, dated: true, made, parts, pace });
        if (epoch === runtime.epoch) checkpointRevision = frameRevision;
        if (dirtyPending && dirtyPending.epoch === epoch && dirtyPending.revision <= frameRevision) {
          discardDirty(epoch);
        }
        if (epoch === runtime.epoch && !signal?.aborted && heldBy(frame.machine)(currentJournal(position))) {
          try { await clearPending(position, true, { heldBy: heldBy(frame.machine) }); } catch { /* checkpoint already durable in META */ }
        }
        emit('save:written', { slot: entry.slot, bytes: entry.bytes });
        return { ok: true, bytes: entry.bytes, entry, record };
      } catch (error) {
        if (signal?.aborted) return { ok: false, reason: 'denied' };
        if (pace && error?.retryIn > 0) return { retryIn: error.retryIn };
        // The stage refuses for room too when something else wrote between the check and this.
        if (error?.code === 'save_over_budget' || (error?.code === 'INVALID_ARGS' && STAGE_FULL.test(String(error?.message ?? '')))) {
          emit('save:over-budget', { bytes: byteLength(text) });
          return { ok: false, reason: 'over-budget' };
        }
        if (!error?.progressResult && (error?.code === 'newer_progress' || error?.code === 'progress_unverified')) {
          runtime.lockProgress(error.code);
        }
        return { ok: false, reason: 'denied', code: error?.code };
      }
    } finally {
      checkpointInFlight -= 1;
      if (dirtyPending) armDirtyTimer();
    }
  }

  /** Whether a checkpoint of this state holds all a journal says: one of a finished turn, none later. */
  const heldBy = (machine) => (task) => Boolean(machine && task?.completed) &&
    (task.commands?.at(-1)?.g ?? task.frame?.machine?.g ?? 0) <= machine.g && (task.turn ?? 0) <= machine.turn;

  function checkpoint(label, completion, signal, retryable = runtime.exportRetryable?.() ?? null, mode = 'internal', captured) {
    const frame = captured?.frame ?? snapshot();
    const framePosition = statePosition ?? null;
    const frameRevision = captured?.revision ?? runtime.revision;
    const epoch = runtime.epoch;
    const made = captured ? captured.made : runtime.slots?.outcomes();
    const directDone = runtime.directDone?.(currentPosition?.conversation);
    const mergeable = mode !== 'internal' && label === undefined;
    const ordinary = mergeable && mode === 'ordinary';
    const pace = ordinary ? { attempt: 0, sent: new Map() } : null;
    return checkpoints.enqueue({
      epoch, execution: frame.execution, slot: runtime.slots?.active(),
      conversation: framePosition?.conversation, history: framePosition?.historyKey,
      revision: frameRevision, turn: frame.machine.turn, ordinary, mergeable,
      current: () => !signal?.aborted && epoch === runtime.epoch && !runtime.disposed &&
        (!ordinary || frame.execution === runtime.execution && frame.machine.turn === runtime.machine.turn),
      write: async () => {
        const result = await writeCheckpoint(label, frame, framePosition, epoch, completion, signal,
          retryable, frameRevision, made, directDone, pace);
        if (mode === 'internal') return result;
        if (epoch !== runtime.epoch || signal?.aborted) return { ok: false, reason: 'denied' };
        return result.ok ? { ...result, savedRevision: frameRevision } : result;
      },
    });
  }

  async function guardedCheckpoint(label, options) {
    const requestedRevision = runtime.revision;
    const critical = options?.critical === true;
    const controller = critical && new AbortController();
    const work = saveRequested(label, critical ? 'critical' : 'ordinary', controller?.signal);
    const result = critical ? await within(work, 8000, () => controller.abort()) : await work;
    if (!result) return { ok: false, reason: 'unconfirmed', code: 'SAVE_TIMEOUT', requestedRevision };
    if (result.ok) return { ok: true, bytes: result.bytes, requestedRevision, savedRevision: result.savedRevision };
    if (!critical) return { ok: false, reason: result.reason };
    return { ok: false, reason: result.reason, requestedRevision,
      code: result.code ?? (result.reason === 'over-budget' ? 'save_over_budget' : 'save_unavailable') };
  }

  async function saveRequested(label, mode, signal) {
    if (runtime.busy || runtime.restoring || runtime.progressLock) return { ok: false, reason: 'denied' };
    const epoch = runtime.epoch;
    // Binding a newly opened game may itself wait on a host read. Capture
    // the requested state now so a named or urgent save cannot drift.
    const captured = { frame: snapshot(), revision: runtime.revision, made: runtime.slots?.outcomes() };
    const retryable = runtime.exportRetryable?.() ?? null;
    if ((unplaced || unlearned) && !await place().catch(() => false)) return { ok: false, reason: 'denied' };
    if (epoch !== runtime.epoch || signal?.aborted) return { ok: false, reason: 'denied' };
    const result = await checkpoint(label, undefined, signal, retryable, mode, captured);
    if (result.ok && epoch === runtime.epoch && heldBy(result.record?.machine)(currentJournal())) {
      try {
        await clearPending(currentPosition, true, { heldBy: heldBy(result.record.machine) });
      } catch (error) {
        // The checkpoint is stored; a journal it makes superfluous can stay.
        if (error?.progressResult) return { ok: false, reason: 'denied' };
      }
    }
    return result;
  }

  function baseline(record) {
    return { kind: 'snapshot', g: record.machine.g, hash: record.stateHash };
  }

  /** This game's calls in the records, by the page that made them (hg.execution), oldest first.
   * after: what each page's own seats show of the pages before it. */
  function recordedLines(contexts) {
    const prefix = `hg:${def.id}:`;
    const lines = new Map();
    for (const scope of contexts) {
      if ((scope.source ?? 'card') !== 'card') continue;
      const answers = new Map(scope.entries.filter((entry) => entry.role === 'assistant').map((entry) => [entry.callId, entry]));
      const before = new Set();
      for (const request of scope.entries) {
        const hg = request.vars?.hg;
        if ((request.role ?? 'user') !== 'user' || !hg) continue;
        if (typeof hg.operation === 'string' && !hg.operation.startsWith(prefix)) continue;
        const answer = answers.get(request.callId);
        let line = lines.get(hg.execution);
        if (!line) lines.set(hg.execution, line = { calls: [], after: new Set() });
        for (const other of before) if (other !== hg.execution) line.after.add(other);
        before.add(hg.execution);
        line.calls.push({ hg, context: scope.context, seq: request.seq, answer: answer?.seq > request.seq ? answer : null });
      }
    }
    return lines;
  }

  const recorded = (hg) => !hg.broken && Array.isArray(hg.commands) && Number.isSafeInteger(hg.from) &&
    Number.isSafeInteger(hg.through) && hg.through - hg.from + 1 === hg.commands.length && Boolean(hg.base);

  /** The move the model made in this answer, as the game applied it; null when it made none, and
   * undefined when the record does not say. */
  function answeredMove(context, hg, answer) {
    if (answer?.status !== 'complete' || hg.answer === 'text') return null;
    const moves = typeof hg.operation === 'string' || hg.answer === 'move';
    const steps = Object.values(def.steps ?? {}).filter((step) => step.channel === 'context' && step.context === context);
    if (!steps.length) return null;
    const tool = answer.toolCall;
    // The platform writes null for an answer that called no tool.
    if (moves && tool === undefined) return undefined;
    if (!tool?.valid || typeof tool.name !== 'string') return null;
    // A step that names no tool takes whichever move the answer makes.
    if (!steps.some((step) => typeof step.tool !== 'string' || !step.tool.trim() || step.tool.trim() === tool.name)) return null;
    // Up to 1.9.12 a narration, whose answer moves nothing, was recorded just like a single call.
    return moves ? { name: tool.name, args: clone(tool.args ?? null), source: 'model' } : undefined;
  }

  /** Work the chat's last game out again from its records: the commands each call was sent with, and
   * the moves the last answers made. Every page starts where the one before it ended, checked by the
   * state's hash. That does not tell the dice: when games of other seeds reached the same state, each
   * is tried, and they have to end alike. Resolves to the machine; null when the records do not hold
   * the whole of it (calls sent without their commands, or moves made after the last call of a page and
   * only in a save that is gone): a part of the game, or another game, is not passed off as it. */
  async function coldReplay(contexts, available) {
    const lines = recordedLines(contexts);
    const older = new Set([...lines.values()].flatMap((line) => [...line.after]));
    const last = [...lines.keys()].filter((name) => !older.has(name));
    // Two pages, neither of which is known to be the later one.
    if (last.length !== 1) return null;
    const base = (name) => lines.get(name).calls[0].hg.base;
    for (const line of lines.values()) line.calls.sort((a, b) => a.hg.through - b.hg.through || a.seq - b.seq);
    const at = (g, hash) => `${g}:${hash}`;
    const beginning = new Map(); // state -> the lines that begin with it
    const todo = [];
    for (const [name, { calls }] of lines) {
      if (!calls.every(({ hg }) => recorded(hg))) continue;
      const from = base(name);
      if (from.kind === 'initial') {
        if (from.g === 0 && typeof from.seed === 'string') todo.push([name, initialMachine(def, from.seed)]);
      } else if (from.kind === 'snapshot') {
        const key = at(from.g, from.hash);
        beginning.set(key, [...beginning.get(key) ?? [], name]);
      }
    }
    const wanted = new Set([...beginning.keys()].map((key) => Number(key.split(':')[0])));
    const reached = new Set();
    // A line is played from every state it may have begun with, each once.
    const reach = (key, machine) => {
      const seen = `${key}:${canonical(machine.rng)}`;
      if (!beginning.has(key) || reached.has(seen)) return;
      reached.add(seen);
      for (const name of beginning.get(key)) todo.push([name, clone(machine)]);
    };
    for (const { record, machine } of available) reach(at(record.machine.g, record.stateHash), machine);
    const ends = [];
    while (todo.length) {
      const [name, machine] = todo.shift();
      let states = null;
      try { states = played(lines.get(name).calls, machine); } catch { /* it did not begin with this one */ }
      if (!states) continue;
      if (name === last[0]) ends.push(states.at(-1));
      else for (const state of states) if (wanted.has(state.g)) reach(at(state.g, await hashState(state.state)), state);
    }
    const [end] = ends;
    return end && ends.every((other) => other.g === end.g && canonical(other.state) === canonical(end.state)) ? clone(end) : null;
  }

  /** Every state a page's game went through, from the one it began with; null when its calls do not
   * hold all of its moves. */
  function played(calls, machine) {
    const states = [machine];
    const known = new Map();
    const go = (row) => {
      machine = runtime.engine.apply(machine, row).machine;
      known.set(row.g, row);
      states.push(machine);
    };
    for (const [index, { hg, context, answer }] of calls.entries()) {
      for (const [offset, row] of hg.commands.entries()) {
        if (row?.g !== hg.from + offset || row.g > machine.g + 1) return null;
        if (row.g === machine.g + 1) go(row);
        else if (known.has(row.g) && canonical(known.get(row.g)) !== canonical(row)) return null;
      }
      if (hg.through !== machine.g) return null;
      const move = answeredMove(context, hg, answer);
      // The commands of the page's next call hold it, if it was made; nothing does after the last.
      if (move === undefined && index === calls.length - 1) return null;
      if (!move) continue;
      // The game refused it then too, and asked again or went on without it.
      try { go({ ...move, g: machine.g + 1, turn: operationTurn(hg) ?? machine.turn }); } catch { /* as then */ }
    }
    return states;
  }

  /** Whether this chat has a save that still fits it. */
  async function savedFor(now) {
    const journal = currentJournal(now.position);
    if (journal?.compact && positionMatches(journal.position, now)) return true;
    for (const entry of index().entries) {
      if (entry.conversation !== now.position.conversation) continue;
      const found = await readSnapshot(entry);
      if (found && positionMatches(found.record.position, now) && !paidConflict(found.record.position)) return true;
    }
    return false;
  }

  /** The saves of a chat that can be read: where a page's game may have begun. */
  async function savedStates(conversation) {
    const found = [];
    for (const entry of index().entries) if (entry.conversation === conversation) found.push(await readSnapshot(entry));
    return found.filter(Boolean);
  }

  function operationTurn({ operation, execution }) {
    const head = `hg:${def.id}:${execution}:`;
    const turn = typeof operation === 'string' && operation.startsWith(head) ? Number(operation.slice(head.length).split(':')[0]) : NaN;
    return Number.isSafeInteger(turn) && turn > 0 ? turn : null;
  }

  function mayHaveStoredData() {
    if (!sdk.save?.get) return false;
    try {
      return get(PENDING) != null || get(META) != null || PARKED.some((key) => get(key) != null) ||
        sdk.save.keys?.().some(key => key === PENDING || key === META || KEYS.includes(key) || PARKED.includes(key)) === true;
    } catch {
      return true;
    }
  }

  // The last reading of this chat did not come: whether it has a save is not known.
  let chatUnread = false;
  // It said that no chat has begun yet.
  let noChat = false;
  // The player chose a new game over waiting for that.
  let chosen = false;
  // The game being played was started while its chat was unread: it has no slot yet, and neither a
  // save nor an AI call is made for it until the chat is read.
  let unplaced = false;
  let placeTimer = null;
  let placing = null;
  function placed() {
    clearTimeout(placeTimer);
    chatUnread = chosen = unplaced = unlearned = false;
  }
  /** Give the game being played its place in the chat, now that it can be read. false: it still
   * cannot. Throws slot_busy while the chat has a call that is still running. */
  function place() {
    if (!unplaced) return learn();
    if (placing?.epoch !== runtime.epoch) placing = onceForGame(placeNow, () => { placing = null; });
    return placing.done;
  }
  /** One reading for all who ask while this game is played. One begun for the game before says nothing
   * about this one. */
  function onceForGame(work, over) {
    const mine = { epoch: runtime.epoch };
    mine.done = work().finally(() => { if (mine === placing || mine === learning) over(); });
    return mine;
  }
  async function placeNow() {
    const { epoch } = runtime;
    const here = () => unplaced && epoch === runtime.epoch && !runtime.disposed;
    let late = false;
    const seen = await within(captureOutcome({ overtaken: () => late || !here() }), RESTORE_READ_MS, () => { late = true; });
    if (!here()) return !unplaced;
    if (!seen || seen.unread) return false;
    const now = seen.observed;
    // The player left what this chat has played: its calls are not this game's to go on from.
    const pass = now && chosen ? leaveBehind(now, true) : null;
    placed();
    if (!now) return true;
    if (!pass) unlearned = unsaved();
    // A save this chat already has stays in its slot; the game being played takes another.
    runtime.slots?.bind(now.position.conversation);
    runtime.slots?.letGo();
    pass?.apply();
    runtime.placed?.();
    return learn();
  }
  // A new game was started in a chat that has no save. Calls made there before it (in a fork, or in a
  // game whose save was deleted) are not this game's to go on from: they are read once, as the game
  // starts, and passed over. Later ones are another page's, whose save this page's copy of the store
  // does not show, and still stop this game: only those there as
  // the page opened (look()) are passed over.
  let unlearned = false;
  let learning = null;
  let elsewhereAt = null;
  let passed = null; // the calls the new game passed over
  /** Another page has played in this chat since: this new game makes no call there. */
  const playedElsewhere = () => elsewhereAt === runtime.epoch;
  let looking = new Map(); // conversation -> its records, on their way
  const looked = new Map(); // conversation -> the paid calls it had as the page opened
  /** A chat without a save, on a page opened just now: see what it has before a game is played in it.
   * On an older page the save may be there, and only missing from this page's copy of the store. */
  function look() {
    const { conversation } = currentPosition ?? {};
    if (!conversation || looked.has(conversation) || !justOpened() || !unsaved() || !readsRecords()) return looking.get(conversation);
    if (!looking.has(conversation)) {
      // The platform answers for the chat on the page: once that is another, these are not its records.
      const mine = looking;
      mine.set(conversation, readRecords(conversation, () => !runtime.disposed && mine === looking).catch(() => null).then((contexts) => {
        mine.delete(conversation);
        if (contexts) looked.set(conversation, latestPaid(paidCursors(contexts)));
        return contexts;
      }));
    }
    return looking.get(conversation);
  }
  const readsRecords = () => Boolean(sdk.context?.instances && sdk.context.list && sdk.capabilities?.().contexts);
  const unsaved = () => Boolean(currentPosition) && runtime.capabilities().saves && hasLocalJournal(currentPosition) === false &&
    !index().entries.some((entry) => entry.conversation === currentPosition.conversation);
  /** false: the calls cannot be read now. Throws slot_busy while one of them is still running. */
  function learn() {
    if (!unlearned) return Promise.resolve(true);
    if (learning?.epoch !== runtime.epoch) learning = onceForGame(learnNow, () => { learning = null; });
    return learning.done;
  }
  async function learnNow() {
    const { epoch } = runtime;
    const here = () => unlearned && epoch === runtime.epoch && !runtime.disposed;
    let late = false;
    const read = async () => { await look(); return here() && !late ? captureOutcome({ overtaken: () => late || !here() }) : null; };
    const seen = await within(read(), RESTORE_READ_MS, () => { late = true; });
    if (!here()) return true;
    if (!seen || seen.unread || !seen.observed) return false;
    const { position } = seen.observed;
    const before = looked.get(position.conversation);
    if (!before && justOpened()) return false;
    // One of them may have been answered since: it is the same call.
    const known = before?.map((paid) => ({ ...paid, settled: true }));
    const earlierOnly = Boolean(before) && position.paid.every((paid) => includesPaid({ ...position, paid: known }, paid));
    // The new game may have been saved by now: that save is its own, whatever the calls before it.
    leaveBehind(seen.observed, earlierOnly)?.apply();
    if (earlierOnly) passed = { conversation: position.conversation, paid: known };
    if (!earlierOnly && position.paid.length) elsewhereAt = epoch;
    unlearned = false;
    return true;
  }
  /** Before the card stream leaves the line it was on, which deletes the calls only that line holds:
   * whether they are all still those this new game passed over. The records are read again: another
   * page may have played there since. false: they cannot be read now. */
  async function leavesNothing() {
    if (runtime.channel?.mark().restore !== null || !readsRecords()) return true;
    const { epoch } = runtime;
    let late = false;
    const seen = await within(captureOutcome({ overtaken: () => late || epoch !== runtime.epoch }), RESTORE_READ_MS, () => { late = true; });
    if (epoch !== runtime.epoch) return true;
    if (!seen?.observed) return false;
    if (paidConflict(representedPosition(seen.observed.position))) elsewhereAt = epoch;
    return true;
  }
  function placeLater(times = 0) {
    const { epoch } = runtime;
    clearTimeout(placeTimer);
    placeTimer = setTimeout(async () => {
      const here = () => unplaced && epoch === runtime.epoch && !runtime.disposed;
      if (!here()) return;
      if (!runtime.busy) await place().catch(() => {});
      if (here()) placeLater(times + 1);
      else if (epoch === runtime.epoch && runtime.machine.g > 0) void guardedCheckpoint();
    }, RESTORE_AGAIN_MS[Math.min(times, RESTORE_AGAIN_MS.length - 1)]);
    placeTimer.unref?.();
  }

  // The card asked restore() as it opened and was told false while nothing was known. If the save then
  // comes by itself, a card that still goes by that false would start a new game over it: one startNew()
  // without { replace: true } is refused. Done with once the card or the player has done anything else.
  let toldFalse = null; // null: not asked yet
  const opened = () => { toldFalse = false; };

  /** The player would rather start a new game than wait for this chat to be read: the next startNew()
   * may. The chat's save, if it has one, is not touched. false: such a game would have no slot of its
   * own, or, without slots, the device holds a save it might write over. check: only say so. */
  function stopWaiting({ check = false } = {}) {
    if (runtime.disposed || runtime.busy || runtime.turning || runtime.progressLock) return false;
    const room = () => (runtime.slots ? Boolean(runtime.slots.store.freeKey()) : !mayHaveStoredData());
    // A chat already read needs no room of its own. A read of it under way has an end to wait for.
    const known = runtime.restoring ? Boolean(currentPosition) : !identityBlocked;
    if (check) return known || room();
    if (known) return !runtime.restoring;
    if (!room()) return false;
    clearTimeout(unreadTimer);
    if (runtime.restoring) {
      // It may never come back. What it still brings is void, as after any newer read.
      runtime.epoch++;
      runtime.restoreEpoch = null;
      abortEpochWaits();
      runtime.missingSave = null;
      runtime.slots?.unbind();
      chatUnread = true;
    }
    opened();
    identityBlocked = false;
    chosen = true;
    runtime.routeReady = true;
    return true;
  }

  let unreadTimes = 0;
  let unreadTimer = null;
  /** Read the chat again after a while, unless something else happened to it by then. */
  function readAgain() {
    const { epoch } = runtime;
    clearTimeout(unreadTimer);
    unreadTimer = setTimeout(() => {
      if (epoch === runtime.epoch && identityBlocked && !runtime.disposed) void restore();
    }, RESTORE_AGAIN_MS[Math.min(unreadTimes, RESTORE_AGAIN_MS.length - 1)]);
    unreadTimer.unref?.();
    unreadTimes++;
  }

  async function restore(slot, { manual = false } = {}) {
    if (runtime.busy || runtime.progressLock) return false;
    clearTimeout(unreadTimer);
    const pendingFlush = dirtyPending && dirtyPending.epoch === runtime.epoch
      ? flushCoalesced({ detach: true, sync: true })
      : lastDetachedFlush;
    runtime.missingSave = null;
    abortEpochWaits();
    const epoch = ++runtime.epoch;
    runtime.restoreEpoch = epoch;
    const stale = () => epoch !== runtime.epoch || runtime.busy || Boolean(runtime.progressLock);
    const finishRestore = () => { if (runtime.restoreEpoch === epoch) runtime.restoreEpoch = null; };
    runtime.clearRetryable?.();
    runtime.abortNarration?.('conversation_changed');
    emit('route:invalidate', { reason: 'restore' });
    let hasLocal = false;
    let matchesLocal = false;
    let unread = false;
    let damaged = false;
    try {
      let late = false;
      const read = async () => {
        await pendingFlush;
        if (stale() || late) return null;
        await settle.wait();
        if (stale() || late) return null;
        return captureOutcome({ context: manual === true, overtaken: () => late });
      };
      const seen = await within(read(), manual === true ? RESTORE_RECORDS_MS : RESTORE_READ_MS, () => { late = true; });
      if (stale()) return false;
      const now = seen?.observed ?? null;
      unread = late || seen?.unread === true;
      // A card given no saves has none that could not be read.
      if (now && runtime.slots && !runtime.slots.bind(now.position.conversation) && runtime.capabilities().saves) hasLocal = true;
      if (!now) {
        currentPosition = undefined;
        // Not read: any game stored on this device may be this chat's own. What the slot of the chat
        // before holds is not to be written on here.
        if (unread) runtime.slots?.unbind();
        if (mayHaveStoredData() || (unread && runtime.capabilities().saves && runtime.slots?.holdsAny())) {
          identityBlocked = true;
          runtime.routeReady = false;
        }
      } else {
        identityBlocked = false;
        placed();
      }
      const entries = runtime.capabilities().saves ? index().entries.toReversed() : [];
      const journal = now && runtime.capabilities().saves ? currentJournal(now.position) : null;
      const journalMatches = Boolean(journal && positionMatches(journal.position, now));
      hasLocal ||= Boolean(now && runtime.capabilities().saves && hasLocalJournal(now.position));
      matchesLocal = journalMatches;
      const local = !slot && now && flat && flat.rows()[now.position.conversation];
      const recorded = local && local.on === anchorOf(now.position.conversation)
        ? local.task : !slot && now ? runtime.slots?.recordedTurn() : null;
      if (recorded && positionMatches(recorded.position, now) && await pendingBase(recorded, now, epoch)) {
        if (flat) recovered = { task: recorded, epoch };
        else runtime.slots.takeRecord();
        return true;
      }
      if (stale()) return false;
      if (!slot && journal?.compact && journalMatches) {
        // When both a completed compact journal and a matching checkpoint exist for this
        // conversation with equal paid progress, prefer the checkpoint if it is ahead.
        let checkpointAhead = false;
        if (journal.completed) {
          const journalG = journal.commands?.at(-1)?.g ?? journal.frame?.machine?.g ?? 0;
          for (const entry of entries) {
            if (entry.conversation !== now.position.conversation) continue;
            const found = await readSnapshot(entry);
            if (stale()) return false;
            if (!found || !positionMatches(found.record.position, now) || paidConflict(found.record.position)) continue;
            if (found.machine.g > journalG || found.machine.turn > (journal.turn ?? 0)) {
              checkpointAhead = true;
              break;
            }
          }
        }
        if (!checkpointAhead && await pendingBase(journal, now, epoch)) return true;
      }
      if (stale()) return false;
      for (const entry of entries) {
        const found = await readSnapshot(entry);
        if (stale()) return false;
        if (!found) {
          if (now && entry.conversation === now.position.conversation) hasLocal = damaged = true;
          continue;
        }
        if (now && found.record.position.conversation === now.position.conversation) hasLocal = true;
        if (!positionMatches(found.record.position, now)) continue;
        matchesLocal = true;
        if (slot && entry.slot !== slot) continue;
        if (paidConflict(found.record.position)) continue;
        finishRestore();
        adoptPosition(found.record.position);
        restoredExecution = typeof found.record.execution === 'string' ? found.record.execution : null; restoredQuiet = quietSave();
        runtime.adopt(found.machine, baseline(found.record), [], found.machine, executionId(), found.machine.g, false);
        if (found.record.retryable) restoreRetryableMeta(found.record.position.conversation, found.record.retryable);
        emit('state:change', { reason: 'restore', events: [] });
        return true;
      }
      if (!slot && manual === true && now) {
        // A call still being answered may change the game: the player asks again once it is over.
        if (now.position.paid?.some((paid) => !paid.settled)) unread = true;
        const machine = unread ? null : await coldReplay(now.contexts, await savedStates(now.position.conversation));
        const hash = machine && await hashState(machine.state);
        if (stale()) return false;
        if (machine) {
          finishRestore();
          // What a save here still names past these records (the chat was rewound) is left behind.
          const pass = leaveBehind(now, true);
          if (pass) pass.apply(); else adoptPosition(now.position);
          runtime.adopt(machine, { kind: 'snapshot', g: machine.g, hash }, [], machine);
          // The save that was left behind is replaced now: a turn alone would keep it beside its own,
          // and a page opened later would take it for newer progress.
          if (pass) await saveRequested(undefined, 'internal').catch(() => {});
          return true;
        }
      }
    } catch { /* invalid or unavailable storage has no authoritative state */ } finally {
      finishRestore();
    }
    if (!stale()) {
      // A game started now takes a slot of its own: the damaged save is not written over.
      if (damaged && !matchesLocal) runtime.slots?.letGo();
      const localSlotMismatch = hasLocal && !matchesLocal;
      // Told before the listeners are: one of them may start the new game at once.
      if (!unread && toldFalse) opened();
      if (!unread) void look();
      runtime.missingSave = { type: 'save:missing', localSlotMismatch, ...(unread ? { unread } : {}) };
      emit('save:missing', { localSlotMismatch, ...(unread ? { unread } : {}) });
      if (unread && identityBlocked) readAgain(); else unreadTimes = 0;
      chatUnread = unread;
      if (unplaced) placeLater();
    } else unreadTimes = 0;
    return false;
  }

  async function historyAvailable() {
    const found = await earlier();
    return found === 'some' ? true : found === 'none' ? false : null;
  }

  /** All the card's calls in a chat, read-only and with nothing taken from them. null: the player has
   * gone on, or the platform's answer cannot be right. Throws when it does not answer. */
  async function readRecords(conversation, current) {
    // One seat after the other: each read has its own limit, all of them together have none.
    const visible = await answered(sdk.context.instances());
    if (!current()) return null;
    const seen = new Set();
    const targets = [];
    const contexts = [];
    for (const scope of visible) {
      const normalized = normalizeScope(scope);
      if (!normalized || normalized.source !== 'card') continue;
      const key = contextKey(normalized);
      if (seen.has(key)) continue;
      seen.add(key);
      targets.push({ scope: normalized, optional: false });
    }
    for (const scope of await collectKnownScopes(conversation)) {
      const normalized = normalizeScope(scope);
      if (!normalized || normalized.source !== 'card') continue;
      const key = contextKey(normalized);
      if (seen.has(key)) continue;
      seen.add(key);
      targets.push({ scope: normalized, optional: true });
    }
    if (!current()) return null;
    for (const { scope: { context, instance, source }, optional } of targets) {
      let afterSeq = 0;
      const entries = [];
      contexts.push({ context, instance, source, entries });
      for (;;) {
        let page;
        try {
          page = await answered(sdk.context.list(context, { instance, source, afterSeq, limit: PAGE_LIMIT }));
        } catch (error) {
          if (!current()) return null;
          if (optional && afterSeq === 0 && error?.code === 'CONTEXT_UNAVAILABLE') break;
          throw error;
        }
        if (!current()) return null;
        entries.push(...page.entries);
        if (page.entries.length < PAGE_LIMIT) break;
        if (!Number.isSafeInteger(page.nextAfterSeq) || page.nextAfterSeq <= afterSeq) return null;
        afterSeq = page.nextAfterSeq;
      }
    }
    return contexts;
  }

  /** What there is of this game in the chat being played, asked read-only: 'save', a save of its own;
   * 'some', earlier progress the records alone can bring back, as in a fork; 'none', surely nothing, or
   * records no game can be worked out from; 'unread', the records did not come or a call is still being
   * answered, so nothing can be said yet; 'unknown', this card is given none to look in. */
  const earlier = () => recordsHold(false);
  /** Whether restore(undefined, { manual: true }) would bring a game back now, also where this chat has
   * a save that no longer fits it: true, false, or null when that cannot be said. */
  async function restorable() {
    const found = await recordsHold(true);
    return found === 'some' ? true : found === 'none' ? false : null;
  }
  async function recordsHold(unfit) {
    if (!runtime.capabilities().saves || !readsRecords()) return 'unknown';
    if (runtime.busy || runtime.restoring || runtime.progressLock || !currentPosition) return !currentPosition && noChat && !runtime.restoring ? 'unknown' : 'unread';
    const position = currentPosition;
    const epoch = runtime.epoch;
    const current = () => epoch === runtime.epoch && sameRoute(position, currentPosition);
    try {
      if (hasLocalJournal(position) !== false || index().entries.some(entry => entry.conversation === position.conversation)) {
        if (!unfit) return 'save';
        const { observed } = await captureOutcome({ overtaken: () => !current() });
        if (!current() || !observed) return 'unread';
        if (await savedFor(observed)) return 'some';
      }
      const contexts = await (looking.get(position.conversation) ?? readRecords(position.conversation, current));
      if (!contexts || !current()) return 'unread';
      // A call still being answered may change the game: ask again once it is over.
      if (latestPaid(paidCursors(contexts)).some((paid) => !paid.settled)) return 'unread';
      const machine = await coldReplay(contexts, await savedStates(position.conversation));
      if (!current()) return 'unread';
      return machine ? 'some' : 'none';
    } catch {
      return 'unread';
    }
  }

  async function completed(task, now, epoch) {
    for (const entry of index().entries.toReversed()) {
      const found = await readSnapshot(entry);
      if (found?.record.completion?.execution === task.execution && found.record.completion.turn === task.turn &&
          positionMatches(found.record.position, now) && epoch === runtime.epoch && !paidConflict(found.record.position)) {
        adoptPosition(found.record.position);
        restoredExecution = typeof found.record.execution === 'string' ? found.record.execution : null; restoredQuiet = quietSave();
        runtime.adopt(found.machine, baseline(found.record), [], found.machine, executionId(), found.machine.g, false);
        if (found.record.retryable) restoreRetryableMeta(found.record.position.conversation, found.record.retryable);
        emit('state:change', { reason: 'restore', events: [] });
        return true;
      }
    }
    return false;
  }

  async function pendingBase(task, now, epoch, { recovery = false } = {}) {
    const entry = task.frame ? null : index().entries.find((row) => row.slot === task.slot);
    const found = task.frame ? await readTurnFrame(task.frame, now) : entry ? await readSnapshot(entry) : null;
    if (epoch !== runtime.epoch || (!recovery && (runtime.busy || runtime.progressLock)) || !found || !positionMatches(task.position, now) ||
        !positionMatches(found.record.position, now) || paidConflict(task.position, task.inFlight, recovery)) return false;
    if (!recovery && runtime.restoreEpoch === epoch) runtime.restoreEpoch = null;
    adoptPosition(task.position);
    restoredExecution = typeof task.execution === 'string' ? task.execution : null;
    restoredQuiet = quietSave();
    const machine = runtime.engine.replay(found.machine, task.commands);
    machine.turn = Math.max(machine.turn, task.turn);
    runtime.adopt(machine, task.replayBaseline, task.commands.slice(), found.machine,
      task.completed ? executionId() : task.execution, task.sentThrough, false);
    runtime.carry = task.carry ?? [];
    if (task.completed && task.retryable && !recovery) {
      const meta = Array.isArray(task.retryable.steps)
        ? task.retryable
        : Number.isSafeInteger(task.retryable.failedOffset) && task.retryable.failedOffset >= 0 &&
            Array.isArray(task.steps) && task.retryable.failedOffset < task.steps.length
          ? { ...task.retryable, steps: task.steps.slice(task.retryable.failedOffset) }
          : null;
      if (meta) restoreRetryableMeta(task.position.conversation, meta);
    }
    emit('state:change', { reason: 'restore', events: [] });
    return true;
  }

  // Two players' cards were found with hg-pending holding only completed paid turns of earlier
  // conversations (56 KB + 7 KB, 2026-12-19): nothing could be dropped, so every new game was
  // refused before its first AI turn. Those journals are the only copy of paid progress that
  // never reached a checkpoint, so they move instead: the largest goes to a parked key (copy
  // first, hg-pending drops it on its next write), and reopening that conversation finds it there.
  async function parkOthers(task, limit) {
    let records = journalsWith(task, limit);
    while (journalBytes(packJournals(records), limit) > limit) {
      const candidates = records.slice(0, -1).filter((old) => old.completed && old.game === def.id &&
        recordBytes(old) <= budget());
      if (!candidates.length) return false;
      const size = (record) => recordBytes(record);
      const victim = candidates.reduce((a, b) => size(b) > size(a) ? b : a);
      const key = PARKED.find((name) => get(name)?.position && sameConversation(get(name), victim.position)) ??
        PARKED.find((name) => get(name) == null);
      if (!key) return false;
      if (get(key) == null && (sdk.save.keys?.().length ?? MAX_KEYS) >= MAX_KEYS) return false;
      await sdk.save.set(key, storedJournal(victim));
      writes.push(Date.now());
      records = journalsWith(task, limit);
    }
    return true;
  }

  // A parked journal whose conversation has written hg-pending again is an older copy.
  async function dropStaleParked() {
    const own = pendingJournals();
    for (const key of PARKED) {
      const parked = get(key);
      if (parked?.position && own.some((task) => sameConversation(task, parked.position))) await sdk.save.remove(key);
    }
  }

  async function writePending(task, { reserve = 0 } = {}) {
    if (dirtyPending && dirtyPending.epoch === runtime.epoch && sameConversation(dirtyPending.task, task.position)) {
      discardDirty(runtime.epoch);
    }
    const snapshotTask = clone(task);
    const limit = reserve > 0 ? Math.max(0, budget() - reserve) : budget();
    await parkOthers(snapshotTask, limit);
    const initialPacked = packJournals(journalsWith(snapshotTask, limit));
    const bytes = journalBytes(initialPacked, limit);
    if (bytes > limit) {
      emit('save:over-budget', { bytes });
      throw turnError('save_over_budget', 'Pending turn exceeds the storage budget');
    }
    await set(PENDING, () => {
      const packed = packJournals(journalsWith(snapshotTask, limit));
      const nextBytes = journalBytes(packed, limit);
      if (nextBytes > limit) {
        emit('save:over-budget', { bytes: nextBytes });
        throw turnError('save_over_budget', 'Pending turn exceeds the storage budget');
      }
      return {
        value: packed,
        position: snapshotTask.position,
        operation: snapshotTask.inFlight,
        source: snapshotTask.position,
      };
    }, snapshotTask.position, snapshotTask.inFlight);
    if (recovered?.epoch === runtime.epoch && sameConversation(recovered.task, task.position)) recovered = undefined;
    await dropStaleParked();
  }

  const packJournals = (records) => records.length === 1 ? records[0] : { journals: records };

  // What the stage stores once the pending journal is this value, which is what the budget
  // counts (never the plain size alone). In a save slot that is the whole slot, compressed with
  // everything else it holds (its checkpoint above all), measured the way it is written. Without
  // slots it is the journal's own key: plain JSON when it fits, compressed when it does not.
  function journalBytes(value, limit = budget()) {
    if (typeof sdk.save?.measure === 'function') return sdk.save.measure(PENDING, value);
    return recordBytes(value, limit);
  }

  function recordBytes(value, limit = budget()) {
    const plain = byteLength(canonical(value));
    return plain <= limit ? plain : byteLength(canonical(compressValue(value)));
  }

  // A slot is compressed as a whole, so a journal goes into it plain.
  function storedJournal(value) {
    if (typeof sdk.save?.measure === 'function') return value;
    return value === undefined || byteLength(canonical(value)) <= budget() ? value : compressValue(value);
  }

  /** heldBy: the journals a checkpoint made superfluous. By the time their removal has its turn the
   * next turn may have written its own journal, or be on its way in the live record: neither goes. */
  async function clearPending(position = currentPosition, includeCompleted = false, { heldBy } = {}) {
    for (const key of PARKED) {
      const parked = get(key);
      if (parked?.position && sameConversation(parked, position) && !(parked.completed && !includeCompleted)) {
        await sdk.save.remove(key);
      }
    }
    if (recovered?.epoch === runtime.epoch && sameConversation(recovered.task, position) && (!heldBy || heldBy(recovered.task))) {
      forgetFlat(recovered.task);
      recovered = undefined;
    }
    const records = pendingJournals();
    const remaining = records.filter((task) => !sameConversation(task, position) || task.completed && !includeCompleted);
    if (remaining.length === records.length) return;
    const represented = representedPosition(position);
    const value = remaining.length ? packJournals(remaining) : undefined;
    const still = () => {
      if (heldBy && !pendingJournals().every((task) => !sameConversation(task, position) || heldBy(task))) throw abortError();
      return { value, position: represented, source: represented };
    };
    await set(PENDING, still, represented, undefined, { remove: !remaining.length, dated: Boolean(heldBy) });
  }

  /** answer: what a call outside a turn does with its answer, 'move' or 'text' (it moves nothing). */
  async function packet(allowCheckpoint = true, operation, signal, execution = runtime.execution, answer = 'move') {
    const epoch = runtime.epoch;
    const identity = { execution, ...(operation ? { operation } : { answer }) };
    const build = () => ({
      ...identity,
      base: runtime.base,
      from: runtime.sentThrough + 1,
      through: runtime.machine.g,
      commands: [...runtime.carry, ...runtime.rows].filter((row) => row.g > runtime.sentThrough),
    });
    let hg = build();
    if (!runtime.broken && byteLength(canonical(hg)) <= MAX_HG) return hg;
    if (allowCheckpoint && !runtime.broken && !signal?.aborted) {
      const result = await checkpoint(undefined, undefined, signal);
      if (result.ok && epoch === runtime.epoch && !signal?.aborted) {
        runtime.base = baseline(result.record);
        runtime.sentThrough = result.record.machine.g;
        hg = build();
        if (byteLength(canonical(hg)) <= MAX_HG) return hg;
      }
    }
    if (allowCheckpoint && epoch === runtime.epoch && !signal?.aborted) runtime.broken = true;
    return { broken: true, ...identity };
  }

  function slots() {
    try {
      return index().entries.map(({ slot, turn, label, bytes, conversation }) => ({
        slot, turn, bytes, conversation, ...(label === undefined ? {} : { label }),
      }));
    } catch {
      return [];
    }
  }

  async function importSnapshot(text) {
    if (runtime.busy || runtime.restoring || runtime.turning || runtime.progressLock || identityBlocked || typeof text !== 'string' || byteLength(text) > 3 * chunkBytes()) return false;
    try {
      const data = JSON.parse(text);
      const machine = parseSnapshot(data);
      const hash = await hashState(machine.state);
      if (runtime.busy || runtime.restoring || runtime.turning || runtime.progressLock || identityBlocked) return false;
      // A copy holds none of this chat's calls, but may replace a new game that passed over earlier ones.
      const position = currentPosition && { ...currentPosition, paid: passed?.conversation === currentPosition.conversation ? passed.paid : [] };
      if (paidConflict(position)) return false;
      discardDirty();
      abortEpochWaits();
      runtime.epoch++;
      runtime.clearRetryable?.();
      runtime.abortNarration?.('cancelled');
      emit('route:invalidate', { reason: 'import' });
      restoredExecution = null;
      adoptPosition(position);
      runtime.adopt(machine, { kind: 'snapshot', g: machine.g, hash });
      return true;
    } catch {
      return false;
    }
  }

  /** What keeps this conversation from being played on and is no game to protect once the player
   * replaces it: paid calls no save holds (their page closed before it could write them), and
   * calls or replies a save names that were deleted or rewritten since. Null when there is none;
   * otherwise apply() counts them as spent, to be called as the game is replaced. What stops the
   * game now is passed over only on a page opened just now: on an older one it may be what another
   * tab has played and saved since, which this page's copy of the store does not show. Throws
   * slot_busy while one of the calls is still running. */
  async function passOver() {
    if (runtime.busy || runtime.progressLock) return null;
    const { epoch, turns } = runtime;
    const same = () => epoch === runtime.epoch && turns === runtime.turns;
    const now = await capture({ context: true, overtaken: () => !same() });
    if (!same()) throw turnError('BUSY', 'The game went on while the conversation was read');
    const pass = now?.contextRead ? leaveBehind(now, justOpened()) : null;
    return pass && { same, ...pass };
  }
  /** always: also when what stops the game may be another tab's. */
  function leaveBehind(now, always) {
    const { conversation } = now.position;
    const held = [statePosition, ...journals().map((task) => task.position), ...index().entries.map((entry) => entry.position)]
      .filter((position) => position?.conversation === conversation);
    const gone = now.history ? [mainByConversation.get(conversation)?.receipt, ...held.map((position) => position.mainReceipt)].filter((id) => id && !now.history.items.some((item) => item.id === id)) : [];
    const represented = representedPosition(now.position);
    const blocked = Boolean(stateBehind() || paidConflict(represented));
    if (blocked ? !always : !gone.length) return null;
    // Still being answered: another tab may be waiting for it, so nothing is replaced until it is.
    if (now.position.paid.some((paid) => !paid.settled && !includesPaid(represented, paid))) {
      throw turnError('slot_busy', 'This conversation has a call that has not settled');
    }
    return { apply() {
      for (const id of gone) goneReplies.add(id);
      // The order of the messages stays known: it tells that this position is past the replies left.
      const main = mainByConversation.get(conversation);
      if (gone.includes(main?.receipt)) main.receipt = null;
      const calls = paidByConversation.get(conversation) ?? new Map();
      for (const [identity, cursor] of calls) {
        const listed = now.position.paid.find((paid) => paid.key === cursor.key);
        // Seats the stream move left behind are not listed, and still made their calls.
        if (!listed || cursor.seq < listed.seq || (cursor.seq === listed.seq && cursor.callId === listed.callId)) continue;
        goneCalls.add(identity);
        calls.delete(identity);
      }
      adoptPosition({ ...now.position, paid: latestPaid([...now.position.paid, ...calls.values()]).map((entry) => ({ ...entry, settled: true })) });
    } };
  }

  // Play a saved game in this conversation. Like startNew, the game takes this conversation's
  // current position: paid steps already made here stay counted, so loading an earlier save
  // is the player's choice, not newer progress another page would protect. The saved game is
  // the newest of its checkpoint and the completed turns journaled after it, as on restore.
  async function adoptSlot({ record, slot, tasks = [] }, pass = null) {
    const { epoch } = runtime;
    const ready = () => epoch === runtime.epoch && canSwitch(pass);
    if (!ready()) throw turnError('not_ready', 'Restore the game first');
    opened();
    let best = null;
    const consider = (machine) => {
      if (machine && (!best || machine.g > best.g || (machine.g === best.g && machine.turn > best.turn))) best = machine;
    };
    let checkpointed = null;
    try { checkpointed = record ? parseSnapshot(record) : null; } catch { /* unreadable: try the journals */ }
    consider(checkpointed);
    for (const task of tasks) {
      try {
        let base = null;
        if (task.frame) {
          if (await hashState(task.frame.machine.state) === task.frame.stateHash) base = parseSnapshot(task.frame);
        } else if (checkpointed && task.slot === slot) base = clone(checkpointed);
        if (!base) continue;
        const machine = runtime.engine.replay(base, task.commands);
        machine.turn = Math.max(machine.turn, task.turn ?? 0);
        consider(machine);
      } catch { /* a journal that does not replay is left out */ }
    }
    if (!best) throw turnError('slot_unreadable', 'That slot has no game this version can load');
    // A load starts a new execution. definition.branch(state, { execution }) lets the game
    // re-key what lives outside the save under the old one, such as an AI seat's appended
    // history, so the replay does not inherit the turns it replaced.
    const execution = executionId();
    let machine = best;
    if (typeof def.branch === 'function') {
      // channels: whether the AI seats of this state remember through the card stream, which
      // follows the load by itself (multi-context-table keeps their instances then).
      const channels = runtime.channel?.hears(machine.state) ?? false;
      try { machine = { ...machine, state: clone(def.branch(clone(machine.state), { execution, channels })) }; } catch {
        throw turnError('invalid_plan', 'definition.branch failed');
      }
    }
    const hash = await hashState(machine.state);
    if (!ready()) throw turnError('not_ready', 'Restore the game first');
    pass?.apply();
    discardDirty();
    abortEpochWaits();
    runtime.epoch++;
    runtime.clearRetryable?.();
    runtime.abortNarration?.('conversation_changed');
    emit('route:invalidate', { reason: 'load' });
    restoredExecution = null;
    runtime.adopt(machine, { kind: 'snapshot', g: machine.g, hash }, [], machine, execution);
  }

  // Paid AI calls the save does not hold yet, made by this save's own game line: the page that
  // made them closed, or its saves failed, before writing them (2026-12-19: three votes of one
  // plan were paid and shown, then lost on reload, and every later turn locked as newer
  // progress). Each call's request carries the commands before it (vars.hg) and its settled
  // answer carries the move, so the line is replayed call by call and checked at every step:
  // the request must start where the replay stands, and a later request must carry the same
  // moves. Returns how many calls were adopted (0: nothing to adopt), 'own' when they are this
  // game's own calls but cannot be replayed (a gap, a mismatch, inputs without commands), or
  // null when they are not this game's to adopt (another page's line, an unsettled call).
  function adoptPaidContinuation(observed) {
    unadoptable = null;
    const result = adoptPaid(observed);
    if (result && typeof result === 'object') {
      unadoptable = { conversation: observed.position.conversation, epoch: runtime.epoch, cursors: result.cursors };
      return 'own';
    }
    return result;
  }

  /** The player goes on from the save: the paid calls after it that could not be adopted are
   * left behind (their moves are lost; nothing is charged again). */
  function continueFromSave() {
    const pending = unadoptable;
    if (!pending || pending.epoch !== runtime.epoch || !statePosition ||
        statePosition.conversation !== pending.conversation) return false;
    unadoptable = null;
    const paid = latestPaid([...(statePosition.paid ?? []), ...pending.cursors]);
    adoptPosition({ ...statePosition, paid });
    observePaid({ ...statePosition, paid });
    return true;
  }

  function quietSave() {
    const at = runtime.savedAt?.();
    return Number.isFinite(at) && Date.now() - at >= QUIET_MS;
  }

  function adoptPaid(observed) {
    if (!observed?.contexts || !observed.contextRead) return 0;
    // This game's own calls: ones this page sent, or (after a quiet save) ones of the line that wrote it.
    const own = (c) => runtime.sentOperations?.has(c.cursor.operation) ||
      (restoredQuiet && typeof restoredExecution === 'string' && c.hg.execution === restoredExecution);
    const represented = representedPosition(observed.position);
    const prefix = `hg:${def.id}:`;
    const candidates = [];
    for (const scope of observed.contexts) {
      if ((scope.source ?? 'card') !== 'card') continue;
      const key = contextKey(scope);
      const terminals = new Map(scope.entries.filter((entry) => entry.role === 'assistant' && entry.settled === true)
        .map((entry) => [entry.callId, entry]));
      for (const request of scope.entries) {
        const hg = request.vars?.hg;
        const operation = hg?.operation;
        if (request.role !== 'user' || !request.callId || typeof operation !== 'string' || !operation.startsWith(prefix)) continue;
        const terminal = terminals.get(request.callId);
        const settled = Boolean(terminal && terminal.seq > request.seq);
        const cursor = { key, seq: request.seq, callId: request.callId, operation, settled,
          ...(settled ? { terminalSeq: terminal.seq } : {}) };
        if (includesPaid(represented, cursor)) continue;
        candidates.push({ cursor, hg, terminal, context: scope.context });
      }
    }
    if (!candidates.length) return 0;
    // Another page's line, or a call still running: not this save's to adopt or leave behind.
    if (candidates.some((c) => !c.cursor.settled || typeof c.hg.execution !== 'string' || !own(c))) return null;
    const ownCalls = { cursors: candidates.map((c) => c.cursor) };
    for (const c of candidates) {
      const { hg } = c;
      if (hg.broken || !Array.isArray(hg.commands) || !Number.isSafeInteger(hg.from) || !Number.isSafeInteger(hg.through) ||
          hg.through - hg.from + 1 !== hg.commands.length) return ownCalls;
      const rest = c.cursor.operation.slice(prefix.length);
      if (!rest.startsWith(`${hg.execution}:`)) return ownCalls;
      c.turn = Number(rest.slice(hg.execution.length + 1).split(':')[0]);
      if (!Number.isSafeInteger(c.turn) || c.turn < 1) return ownCalls;
    }
    candidates.sort((a, b) => a.hg.through - b.hg.through || a.cursor.seq - b.cursor.seq);
    let machine = clone(runtime.machine);
    const known = new Map([...runtime.carry, ...runtime.rows].map((row) => [row.g, row]));
    const adopted = [];
    const stepTools = (context) => new Set(Object.values(def.steps ?? {})
      .filter((step) => step.channel === 'context' && step.context === context && typeof step.tool === 'string')
      .map((step) => step.tool.trim()));
    try {
      for (const c of candidates) {
        const { hg } = c;
        if (hg.from > machine.g + 1 || hg.through < machine.g) return ownCalls;
        for (const [offset, row] of hg.commands.entries()) {
          if (!row || row.g !== hg.from + offset) return ownCalls;
          if (row.g <= machine.g) {
            const mine = known.get(row.g);
            if (mine && canonical(mine) !== canonical(row)) return ownCalls;
            continue;
          }
          machine = runtime.engine.apply(machine, row).machine;
          known.set(row.g, row);
          adopted.push(row);
        }
        if (hg.through !== machine.g) return ownCalls;
        const tool = c.terminal.toolCall;
        // The step's own tool only: a reply that called something else was not applied then either.
        if (c.terminal.status !== 'complete' || !tool?.valid || typeof tool.name !== 'string' ||
            !stepTools(c.context).has(tool.name)) continue;
        const row = { name: tool.name, args: clone(tool.args ?? null), source: 'model', g: machine.g + 1,
          turn: Math.max(machine.turn, c.turn) };
        try {
          machine = runtime.engine.apply(machine, row).machine;
        } catch {
          continue; // the game refused the move then too, and asked again
        }
        known.set(row.g, row);
        adopted.push(row);
      }
    } catch {
      return ownCalls;
    }
    const paid = latestPaid([...(represented.paid ?? []), ...candidates.map((c) => c.cursor)]);
    adoptPosition({ ...represented, paid });
    observePaid({ ...represented, paid });
    runtime.machine = machine;
    runtime.rows.push(...adopted);
    runtime.revision++;
    runtime.clearRetryable?.();
    emit('state:change', { reason: 'restore', events: [] });
    return candidates.length;
  }

  async function open(slot, options) {
    const restored = await restore(slot, options);
    if (toldFalse === null) toldFalse = !restored && identityBlocked && runtime.missingSave?.unread === true;
    // The next turn waits for this; a listing that cannot be read excuses nothing.
    if (restored && !slot && runtime.channel) runtime.replacing = runtime.channel.reread().catch(() => {});
    // The card asked and was told of the save: the false of before is over. byItself: a component
    // asked on its own, and the card may not have heard.
    if (restored && !options?.byItself) opened();
    return restored;
  }

  const canSwitch = (pass = null) => !(runtime.busy || runtime.progressLock || identityBlocked ||
    (pass ? !pass.same() : stateBehind())) && Boolean(currentPosition);

  /** replace: the player asked for a new game, whatever is being played. */
  function start(seed, { replace = false } = {}) {
    const refused = toldFalse && !replace;
    opened();
    return !refused && startNew(seed);
  }
  function startNew(seed = executionId(), pass = null) {
    // Without a save of this chat's own there is no game here that a new one would replace.
    const over = !pass && unsaved();
    if (runtime.busy || runtime.restoring || runtime.turning || runtime.progressLock || identityBlocked || (!pass && !over && stateBehind()) || typeof seed !== 'string') return false;
    pass?.apply();
    discardDirty();
    abortEpochWaits();
    runtime.epoch++;
    runtime.clearRetryable?.();
    runtime.abortNarration?.('conversation_changed');
    // The turn left behind is not to be gone on with.
    runtime.presence.own.clear();
    emit('route:invalidate', { reason: 'startNew' });
    restoredExecution = null;
    runtime.newGameEpoch = runtime.epoch;
    opened();
    if (chatUnread) { unplaced = true; placeLater(); }
    unlearned = over && !chatUnread && readsRecords();
    void learn().catch(() => {});
    runtime.adopt(initialMachine(def, seed), { kind: 'initial', seed, g: 0 });
    return true;
  }

  return {
    api: { checkpoint: guardedCheckpoint, restore: open, stopWaiting, historyAvailable, earlier, restorable, slots, opened, startNew: start,
      export: () => canonical(snapshot()),
      import: importSnapshot, continueFromSave },
    storePlaying: () => saveRequested(undefined, 'internal'),
    passOver, place, leavesNothing, learning: () => unlearned, playedElsewhere, opened, adoptSlot, startNewGame: startNew, start, canSwitch,
    capture, captureOutcome, lastCalls, listing, forgetReads, adoptPaidContinuation, continueFromSave, positionMatches, pendingBase, completed, writePending, validatePending, schedulePending, clearPending, packet, checkpoint, turnFrame, baseline,
    adoptPosition, settlePosition, representedPosition, paidConflict, ambiguousOperation, guardStateWrite, stateBehind,
    pauseCoalesce, resumeCoalesce, awaitCoalescedFlush, flushForLifecycle, flushTaskNow, onPlayerDispatch, discardDirty, abortEpochWaits,
    recordFlat, forgetFlat,
    delivered(conversation) {
      return index().entries.findLast(entry => entry.conversation === conversation)?.directDone ?? [];
    },
    async directPosition() {
      const moved = runtime.rows.some(row => row.source !== 'model');
      const journal = currentJournal();
      const freshGame = runtime.newGameEpoch === runtime.epoch && !runtime.rows.length && !journal;
      const needsBase = (moved || freshGame) && checkpointRevision !== runtime.revision && !journal?.inFlight;
      if (currentPosition && (unsaved() || needsBase)) {
        const saved = await checkpoint();
        if (!saved.ok) throw turnError('save_unavailable', 'Cannot store the initial game');
      }
      const position = currentPosition ?? (await capture())?.position;
      if (!position) throw turnError('save_unavailable', 'Cannot identify the current conversation');
      const conversation = position.conversation;
      const entry = index().entries.findLast(entry => entry.conversation === conversation);
      return { conversation, anchor: entry?.slot, done: entry?.directDone ?? [] };
    },
    pending: (position) => {
      const task = currentJournal(position);
      // An opaque frame may still have the pre-send receipt if a later
      // repair or terminal save failed. This page already verified its
      // answer. Leave the receipt intact for a fresh page to recover.
      if (!runtime.slots && task?.compact && task.maxCharge == null && task.inFlight?.key &&
          sameRoute(statePosition, task.position) &&
          statePosition.paid?.some(c => c.settled && c.operation === task.inFlight.key)) return null;
      return task?.completed ? null : task;
    },
    conversation(id) {
      placed();
      looking = new Map();
      if (toldFalse !== null) opened();
      positionConversation = typeof id === 'string' && id ? id : undefined;
      settle.switched();
      if (currentPosition?.historyKey || !previousPosition) previousPosition = currentPosition;
      currentPosition = undefined;
    },
  };
}
