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
// One value is over what a single key may hold: deleting other saves does not help.
const TOO_LARGE = /save value is too large/i;
// Every way the platform says that a save has no room.
const NO_ROOM = /save value is too large|too many save keys|save quota exceeded|saves are full/i;
const PAGE_LIMIT = 100;
const SAVE_RATE_LIMIT = 20;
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
const WORTH_TELLING_MS = 2000;
const RATE_LIMIT_MAX_WAIT_MS = SAVE_WINDOW_MS + 5_000;
const COALESCE_MAX_FAILURES = 5;
// After those, a turn the store refuses is tried again this often for as long as the page is open.
const SLOW_RETRY_MS = 60_000;
// How long a refused save waits to hear whether the game was played on elsewhere.
const RECHECK_MS = 5_000;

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
    const page = await sdk.history.list({ limit: PAGE_LIMIT, content, ...(cursor ? { cursor, revision } : {}) });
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

async function readPages(sdk, { context, instance, source }, afterSeq, optional, first, gate = readGate()) {
  const entries = [];
  for (;;) {
    let page;
    try {
      page = await paced(gate, () => sdk.context.list(context, { instance, source, afterSeq, limit: PAGE_LIMIT }));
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
  const visible = await paced(gate, () => sdk.context.instances());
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
  let writer = Promise.resolve();
  let positionConversation;
  let previousPosition;
  let currentPosition;
  let identityBlocked = false;
  const settle = hostSettle(sdk);
  const identities = new Map();
  const writes = [];
  let writeQueue = Promise.resolve();
  let writeQueueActive = 0;
  // A write waits for the platform's limit, others behind it: what they hold is on this page only.
  let waitingInLine = false;
  // before: how long the same write has waited already.
  const waitInLine = (delay, signal, before = 0) => {
    if (before + delay >= WORTH_TELLING_MS && !waitingInLine) { waitingInLine = true; emit('save:waiting', {}); }
    return waitAbortable(delay, signal);
  };
  function leaveLine() {
    writeQueueActive -= 1;
    if (writeQueueActive || !waitingInLine) return;
    waitingInLine = false;
    if (!runtime.disposed) emit('save:caught-up', {});
  }
  let dirtyPending = null;
  // The last turn that ended without reaching the store, until a save holds it: { error, epoch,
  // held, room, moves }. held: the store still has this very turn as one on its way, so a page opened later
  // takes its answer back; writing over that copy without saving the turn would lose it. room: the
  // store has said since the last save that it has no room; an error of another kind does not undo it.
  // moves: the turn itself is stored, the player's moves since are too many to go with it.
  let failure = null;
  // Errors of a write itself, told apart from anything else a turn may throw.
  const refusedWrites = new WeakSet();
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

  function observePaid(position) {
    if (!position?.conversation || !position.paid?.length) return;
    let known = paidByConversation.get(position.conversation);
    if (!known) paidByConversation.set(position.conversation, known = new Map());
    for (const cursor of position.paid) {
      const identity = canonical([cursor.key, cursor.seq, cursor.callId]);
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

  async function saveSetWithRetry(key, materialize, { epoch, signal, allowPostEpoch, isRemoval = false, position, operation, source, entries, dated = false, made, initialRateLimitError = null } = {}) {
    let retryAttempt = 0;
    let firstRateLimitAt = null;
    // Since when this write has waited, for the window here or at the platform's word.
    let waitingSince = null;
    const waitLine = (delay) => {
      waitingSince ??= Date.now();
      return waitInLine(delay, waitSignal, Date.now() - waitingSince);
    };
    const waitSignal = combinedSignal(signal, allowPostEpoch);

    async function sleepForRateLimit(error) {
      if (waitSignal?.aborted) throw abortError();
      if (!allowPostEpoch && epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
      if (allowPostEpoch && runtime.progressLock) return false;
      const now = Date.now();
      firstRateLimitAt ??= now;
      if (now - firstRateLimitAt >= RATE_LIMIT_MAX_WAIT_MS) {
        // The write is given up: refused like any other.
        if (error && typeof error === 'object') refusedWrites.add(error);
        throw error;
      }
      const retryAfterSec = Number(error?.data?.retryAfter ?? error?.retryAfter);
      let delay;
      if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) {
        delay = Math.max(1, Math.ceil(retryAfterSec * 1000));
      } else {
        pruneWrites(now);
        if (writes.length >= SAVE_RATE_LIMIT) {
          delay = Math.max(50, writes[0] + SAVE_WINDOW_MS + SAVE_WINDOW_BUFFER_MS - now);
        } else {
          delay = RATE_LIMIT_BACKOFF_MS[Math.min(retryAttempt, RATE_LIMIT_BACKOFF_MS.length - 1)];
        }
      }
      retryAttempt += 1;
      const remaining = Math.max(1, RATE_LIMIT_MAX_WAIT_MS - (now - firstRateLimitAt));
      await waitLine(Math.min(delay, remaining));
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
          if (writes.length < SAVE_RATE_LIMIT) break;
          const delay = Math.max(1, writes[0] + SAVE_WINDOW_MS + SAVE_WINDOW_BUFFER_MS - now);
          await waitLine(delay);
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
        await sdk.save.set(key, key === PENDING ? storedJournal(payload) : payload, { made });
        writes.push(sentAt);
        return { skipped: false, meta };
      } catch (error) {
        if (error?.code === 'RATE_LIMITED') {
          if (!await sleepForRateLimit(error)) return { skipped: true };
          continue;
        }
        writes.push(sentAt);
        if (error && typeof error === 'object') refusedWrites.add(error);
        throw error;
      }
    }
  }

  function set(key, valueOrFn, position, operation, { remove = false, source = position, entries, signal, allowPostEpoch = false, dated = false, made } = {}) {
    const epoch = runtime.epoch;
    const materialize = typeof valueOrFn === 'function'
      ? valueOrFn
      : () => ({ value: valueOrFn, position, operation, source, entries });
    writeQueueActive += 1;
    const next = writeQueue.then(async () => {
      try {
        await saveSetWithRetry(key, materialize, {
          epoch, signal, allowPostEpoch, isRemoval: remove, position, operation, source, entries, dated, made,
        });
      } finally {
        leaveLine();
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
    if (!failure && (dirtyPending.failures ?? 0) >= COALESCE_MAX_FAILURES) return;
    if (dirtyTimer) { clearTimeout(dirtyTimer); dirtyTimer = null; }
    let delay;
    if (afterFailure) {
      const failures = Math.max(1, dirtyPending.failures ?? 1);
      delay = Math.min(failures > COALESCE_MAX_FAILURES ? SLOW_RETRY_MS : COALESCE_MAX_WAIT_MS,
        COALESCE_DEBOUNCE_MS * (2 ** (failures - 1)));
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
      const again = failing();
      void (again?.moves ? saveRefused() : again ? playedOnElsewhere().then(() => flushCoalesced()) : flushCoalesced());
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

  const withLatest = (task) => ({
    ...task,
    commands: runtime.rows.filter((command) => command.g > task.startG),
    carry: [...runtime.carry, ...runtime.rows].filter((command) => command.g <= task.startG && command.g > runtime.sentThrough),
    sentThrough: runtime.sentThrough,
    replayBaseline: runtime.base,
  });
  const newestMove = () => runtime.rows.at(-1)?.g;
  const latestBytes = (task) => journalBytes(packJournals(journalsWith(withLatest(task))));

  /** The finished turn with what the player has done since, or the same task when that does not fit. */
  function refreshCompletedTask(task, epoch) {
    if (!task?.completed || epoch !== runtime.epoch) return task;
    const next = withLatest(task);
    return latestBytes(next) <= budget() ? next : task;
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

  /** Resolves to true once written, to the store's error, or to nothing when it was not tried. */
  function writeDetachedTask(task, { sync = false } = {}) {
    if (!task || !runtime.capabilities().saves || runtime.progressLock) return Promise.resolve();
    let tried = false;
    const materializeDetached = () => {
      if (isDetachedTaskSupersededLocally(task)) return null;
      const packed = packJournals(journalsWith(task));
      if (journalBytes(packed) > budget()) return null;
      tried = true;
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
      if (writes.length < SAVE_RATE_LIMIT) {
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
              () => { writes.push(sentAt); },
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
              leaveLine();
            });
            writeQueue = Promise.all([writeQueue, started, tracked]).then(() => {}, () => {});
            lastDetachedFlush = tracked.then(() => true, (error) => error);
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

    const queued = set(PENDING, materializeDetached, task.position, task.inFlight, { allowPostEpoch: true })
      .then(() => tried || undefined, (error) => error);
    lastDetachedFlush = queued;
    return queued;
  }

  function flushCoalesced({ detach = false, sync = false, hidden = false } = {}) {
    if (dirtyTimer) { clearTimeout(dirtyTimer); dirtyTimer = null; }
    if (!dirtyPending) return coalescedFlushInFlight ?? Promise.resolve();
    let partial = false;
    if (dirtyPending.epoch === runtime.epoch) {
      const latest = refreshCompletedTask(dirtyPending.task, dirtyPending.epoch);
      partial = latest === dirtyPending.task;
      dirtyPending.task = clone(latest);
    }
    if (detach && dirtyPending.epoch === runtime.epoch && failing() && failure.error?.code !== 'RATE_LIMITED') {
      // A page only hidden can still ask first; one that goes cannot. Then the store keeps what it
      // has, and the paid turn is taken back from the platform's record of it.
      armDirtyTimer({ afterFailure: true });
      return hidden ? playedOnElsewhere().then((newer) => (newer ? undefined : flushCoalesced())) : Promise.resolve();
    }
    if (detach) {
      const snap = dirtyPending;
      const { seq } = snap;
      const g = newestMove();
      // The page may only be hidden: a turn the store refused stays here to be saved later.
      if (snap.epoch === runtime.epoch && failing()) armDirtyTimer({ afterFailure: true });
      else {
        dirtyPending = null;
        dirtyStreakSince = null;
        dirtyStreakEpoch = null;
      }
      return writeDetachedTask(snap.task, { sync }).then((written) => {
        if (!written || snap.epoch !== runtime.epoch || runtime.progressLock || runtime.disposed) return;
        if (written === true) {
          if (dirtyPending === snap && snap.seq === seq && g === newestMove() && !partial) { discardDirty(snap.epoch); recovered(); }
        } else if (dirtyPending || !isDetachedTaskSupersededLocally(snap.task)) {
          // The next turn may have ended meanwhile: what was refused is then part of what it saves.
          dirtyPending ??= snap;
          dirtyPending.failures = (dirtyPending.failures ?? 0) + 1;
          refuse(written, dirtyPending.task);
          armDirtyTimer({ afterFailure: true });
        }
      });
    }
    if (coalescedFlushInFlight) return coalescedFlushInFlight;

    const initialEpoch = dirtyPending.epoch;
    let written;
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
          const bytes = journalBytes(packed);
          if (bytes > budget()) {
            emit('save:over-budget', { bytes });
            throw overBudget(bytes);
          }
          written = newestMove();
          return {
            value: packed,
            position: latestTask.position,
            operation: latestTask.inFlight,
            source: latestTask.position,
            // The turn fits, what the player has done since does not.
            meta: { seq: current.seq, epoch: current.epoch, partial: current.epoch === runtime.epoch && latestTask === current.task },
          };
        }, { epoch: initialEpoch, allowPostEpoch: false });
        if (!res.skipped && res.meta?.partial && dirtyPending?.seq === res.meta.seq && initialEpoch === runtime.epoch) {
          failed = true;
          dirtyPending.failures = (dirtyPending.failures ?? 0) + 1;
          refuse(overBudget(latestBytes(dirtyPending.task)), dirtyPending.task, { moves: true });
        } else if (!res.skipped && res.meta && dirtyPending && dirtyPending.seq === res.meta.seq &&
            !(failing() && written !== newestMove())) {
          dirtyPending = null;
          dirtyStreakSince = null;
          dirtyStreakEpoch = null;
          recovered();
        } else if (!res.skipped && res.meta) {
          dirtyStreakSince = Date.now();
          dirtyStreakEpoch = runtime.epoch;
        }
      } catch (error) {
        failed = true;
        const terminal = runtime.progressLock || runtime.disposed || initialEpoch !== runtime.epoch ||
          error?.code === 'ABORTED' || error?.code === 'newer_progress' || error?.code === 'progress_unverified' ||
          error?.message === 'Conversation changed';
        if (terminal) {
          discardDirty(initialEpoch);
        } else if (dirtyPending && dirtyPending.epoch === initialEpoch) {
          dirtyPending.failures = (dirtyPending.failures ?? 0) + 1;
          refuse(error, dirtyPending.task);
        }
      } finally {
        leaveLine();
        if (coalescedFlushInFlight === job) coalescedFlushInFlight = null;
        if (dirtyPending) armDirtyTimer({ afterFailure: failed });
      }
    });
    coalescedFlushInFlight = job;
    writeQueue = job.catch(() => {});
    return job.catch(() => {});
  }

  const roomRefusal = (error) => error?.code === 'save_over_budget' ||
    (error?.code === 'INVALID_ARGS' && NO_ROOM.test(String(error?.message ?? '')));
  const failing = () => (failure?.epoch === runtime.epoch ? failure : null);

  function refuse(error, task, { moves = false } = {}) {
    const stored = currentJournal(task.position);
    const held = Boolean(stored && !stored.completed);
    const first = !failing();
    failure = { error, epoch: runtime.epoch, held, moves, task: clone(task),
      room: !moves && (roomRefusal(error) || (!first && failure.room)),
      tries: first ? 1 : failure.tries + 1 };
    emit('save:failed', reportOf(failure));
  }

  function recovered() {
    if (!failure) return;
    const told = failing();
    failure = null;
    if (!told) return;
    // A card may start a turn when it hears this. Not in the middle of loading another game: that
    // turn would be sent for the game about to be replaced.
    runtime.betweenSlotOps(() => { if (!runtime.disposed && !failing()) emit('save:recovered', {}); });
  }

  const tooLarge = (error) => error?.tooLarge === true || TOO_LARGE.test(String(error?.message ?? ''));
  const reportOf = ({ error, tries }) => ({ code: error?.code ?? 'failed', full: roomRefusal(error) && !tooLarge(error),
    message: String(error?.message ?? ''), tries });

  /** The turn is over and the store refused it: it counts, and is saved as soon as the store takes
   * it. False when the error says something else than that the write failed. */
  function keepRefused(task, epoch, error) {
    if (epoch !== runtime.epoch || error?.progressResult || !refusedWrites.has(error)) return false;
    dirtyPending = { task: clone(task), epoch, firstDirtyAt: Date.now(), revision: runtime.revision, failures: 1, seq: ++dirtySeq };
    refuse(error, task);
    armDirtyTimer({ afterFailure: true });
    return true;
  }

  /** Save the refused turn now, with what the player has done since. */
  /** Before a refused turn is saved again: the store shows this page its saves as they were when it
   * opened, but the chat's calls can be read again. Whoever played on elsewhere meanwhile has the
   * newer game, and this page must not write over it. When nothing can be read it is saved as is. */
  async function playedOnElsewhere() {
    const { task } = dirtyPending ?? failure;
    const now = failing();
    // A later call of this very page is no one else's; what is known already is dealt with where it is written.
    if (runtime.hasUnsavedTurn?.() || paidConflict(task.position, task.inFlight) === 'newer_progress') return false;
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(resolve, RECHECK_MS); });
    try { await Promise.race([capture(), late]); } catch { /* unread */ } finally { clearTimeout(timer); }
    if (!now || failing()?.epoch !== now.epoch || runtime.progressLock) return false;
    // Played on here while it asked: that newer call is this page's own.
    if ((dirtyPending ?? failure).task.turn !== task.turn || runtime.liveCall?.()) return false;
    if (runtime.hasUnsavedTurn?.() || paidConflict(task.position, task.inFlight) !== 'newer_progress') return false;
    discardDirty(runtime.epoch);
    failure = null;
    runtime.lockProgress('newer_progress');
    return true;
  }

  async function saveRefused() {
    if (!failing()) return true;
    if (coalescedFlushInFlight) await coalescedFlushInFlight;
    if (!failing()) return true;
    if (runtime.progressLock || await playedOnElsewhere()) return false;
    if (!failing()) return true;
    // A later turn whose outcome is still unknown stands for this one: it is checked first.
    if (runtime.hasUnsavedTurn?.()) return false;
    // One the player gave up was answered all the same: the platform holds more than this turn, and
    // the next step takes both from there. Written now, the turn would count as older progress.
    const { position, inFlight } = (dirtyPending ?? failure).task;
    if (paidConflict(position, inFlight) === 'newer_progress') {
      discardDirty(runtime.epoch);
      recovered();
      return false;
    }
    dirtyPending ??= { task: clone(failure.task), epoch: runtime.epoch, firstDirtyAt: Date.now(),
      revision: runtime.revision, failures: failure.tries, seq: ++dirtySeq };
    const paused = dirtyPaused;
    dirtyPaused = false;
    try { await flushCoalesced(); } finally { if (paused) pauseCoalesce(); }
    // A checkpoint holds where the game is, not every move that led there.
    if (failing()?.moves && !runtime.busy && !runtime.restoring) await checkpoint();
    return !failing();
  }

  /** A later turn went out and could not be saved either: it takes the refused one's place. */
  function supersedeRefused() {
    if (failing()) discardDirty(runtime.epoch);
  }

  /** The store's error while its copy of the last turn, as one on its way, is the only one there
   * is; otherwise null. Nothing is sent or replaced until that is written. */
  const holdSending = () => {
    const now = failing();
    if (!now?.held) return null;
    const { message, code } = now.error;
    return Object.assign(new Error(message), { code });
  };

  /** The code a step stopped by this refusal carries. */
  const refusalCode = (error) => (roomRefusal(error) ? 'save_over_budget' : error?.code);

  // The store still has the turn as on its way; this page has its result, or a later one.
  const settledSince = (stored) => stored.execution === failure.task.execution &&
    stored.turn <= failure.task.turn && sameConversation(stored, failure.task.position);

  function awaitCoalescedFlush() {
    return coalescedFlushInFlight ?? Promise.resolve();
  }

  function flushForLifecycle({ detach = true, sync = true, hidden = false } = {}) {
    if (!dirtyPending) return Promise.resolve();
    return flushCoalesced({ detach, sync, hidden });
  }

  function onPlayerDispatch() {
    if (!dirtyPending || dirtyPending.epoch !== runtime.epoch) return;
    dirtyPending.task = clone(refreshCompletedTask(dirtyPending.task, dirtyPending.epoch));
    dirtyPending.revision = runtime.revision;
    dirtyPending.failures = 0;
    dirtyPending.seq = ++dirtySeq;
    void (failing() ? playedOnElsewhere().then(() => flushCoalesced()) : flushCoalesced());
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
      throw overBudget(bytes);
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
      const result = await sdk.archive.list();
      const current = result?.items?.filter(item => item.isCurrent) ?? [];
      return { current: current.length === 1 ? current[0] : null, ambiguous: current.length > 1, networkError: false };
    } catch (error) {
      const unavailable = error?.code === 'HOST_DENIED' || error?.code === 'NOT_SUPPORTED';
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
    let contextNetworkError = false;
    const [history, archive] = await Promise.all([
      readHistory(sdk).catch((err) => {
        if ((err?.code ?? 'NETWORK') === 'NETWORK') historyNetworkError = true;
        return null;
      }),
      readArchive(),
    ]);
    if (epoch !== runtime.epoch) return { observed: null, transientNetwork: false };
    const { identity, conflict } = await conversationIdentity(history, archive).catch(() => ({ identity: null, conflict: true }));
    if (!identity || epoch !== runtime.epoch) {
      const transientNetwork = epoch === runtime.epoch && Boolean(currentPosition) && !identityBlocked &&
        !conflict && (archive.networkError || historyNetworkError);
      return { observed: null, transientNetwork };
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
      return { observed: null, transientNetwork, ...(transientNetwork && refused ? { transientCode: 'RATE_LIMITED' } : {}) };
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
    return !now.contextRead || old.contexts.every(({ key, seq, callId }) => seq === 0 || now.contexts.some((scope) => (
      contextKey(scope) === key && scope.entries.some((entry) => entry.seq === seq && (!callId || entry.callId === callId))
    )) || Boolean(own && runtime.channel?.leftBehind(key, seq)));
  }

  /** The number of the last call this page knows of, per seat of the conversation being played. */
  function lastCalls() {
    const last = {};
    const conversation = runtime.slots?.active()?.conversation;
    for (const position of [currentPosition, statePosition]) {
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

  async function writeCheckpoint(label, frame, framePosition, epoch, completion, signal, retryable = null, frameRevision = runtime.revision, made = 0) {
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
          turn: frame.machine.turn, integrity: await hashState(record),
          ...(label === undefined ? {} : { label: String(label).slice(0, 100) }),
        };
        entries.push(entry);
        for (let i = 0; i < keys.length; i++) {
          if (signal?.aborted || runtime.epoch !== epoch) return { ok: false, reason: 'denied' };
          await set(keys[i], chunks[i], position, undefined, { source: framePosition, entries, signal, dated: true });
        }
        if (signal?.aborted || runtime.epoch !== epoch) return { ok: false, reason: 'denied' };
        await set(META, { ...old, entries }, position, undefined, { source: framePosition, signal, dated: true, made });
        // A move the game made while this was written is not in it: an unsaved turn stays unsaved
        // until that is stored too.
        if (dirtyPending && dirtyPending.epoch === epoch && dirtyPending.revision <= frameRevision &&
            !(failing() && newestMove() > frame.machine.g)) {
          discardDirty(epoch);
          recovered();
        }
        if (epoch === runtime.epoch && !signal?.aborted && heldBy(frame.machine)(currentJournal(position))) {
          try { await clearPending(position, true, { heldBy: heldBy(frame.machine) }); } catch { /* checkpoint already durable in META */ }
        }
        emit('save:written', { slot: entry.slot, bytes: entry.bytes });
        return { ok: true, bytes: entry.bytes, entry, record };
      } catch (error) {
        if (signal?.aborted) return { ok: false, reason: 'denied' };
        // The stage refuses for room too when something else wrote between the check and this.
        if (error?.code === 'save_over_budget' || (error?.code === 'INVALID_ARGS' && STAGE_FULL.test(String(error?.message ?? '')))) {
          emit('save:over-budget', { bytes: byteLength(text) });
          return { ok: false, reason: 'over-budget' };
        }
        if (!error?.progressResult && (error?.code === 'newer_progress' || error?.code === 'progress_unverified')) {
          runtime.lockProgress(error.code);
        }
        return { ok: false, reason: 'denied' };
      }
    } finally {
      checkpointInFlight -= 1;
      if (dirtyPending) armDirtyTimer();
    }
  }

  /** Whether a checkpoint of this state holds all a journal says: one of a finished turn, none later. */
  const heldBy = (machine) => (task) => Boolean(machine && task?.completed) &&
    (task.commands?.at(-1)?.g ?? task.frame?.machine?.g ?? 0) <= machine.g && (task.turn ?? 0) <= machine.turn;

  function checkpoint(label, completion, signal, retryable = runtime.exportRetryable?.() ?? null) {
    const frame = snapshot();
    const framePosition = statePosition ?? null;
    const frameRevision = runtime.revision;
    const epoch = runtime.epoch;
    const made = runtime.slots?.outcomes();
    const started = writer.then(() => writeCheckpoint(label, frame, framePosition, epoch, completion, signal, retryable, frameRevision, made));
    writer = started.catch(() => {});
    return started;
  }

  async function guardedCheckpoint(label) {
    if (runtime.busy || runtime.restoring || runtime.progressLock) return { ok: false, reason: 'denied' };
    const epoch = runtime.epoch;
    // A checkpoint beside a turn still stored as on its way would be taken for an older save.
    if (failing() && !await saveRefused() && failing()?.held) return { ok: false, reason: failure.room ? 'over-budget' : 'denied' };
    if (epoch !== runtime.epoch) return { ok: false, reason: 'denied' };
    const result = await checkpoint(label);
    if (result.ok && epoch === runtime.epoch && heldBy(result.record?.machine)(currentJournal())) {
      try {
        await clearPending(currentPosition, true, { heldBy: heldBy(result.record.machine) });
      } catch (error) {
        // The checkpoint is stored; a journal it makes superfluous can stay.
        if (error?.progressResult) return { ok: false, reason: 'denied' };
      }
    }
    return result.ok ? { ok: true, bytes: result.bytes } : result;
  }

  function baseline(record) {
    return { kind: 'snapshot', g: record.machine.g, hash: record.stateHash };
  }

  async function coldReplay(now, available) {
    const segments = now?.contexts.filter((scope) => (scope.source ?? 'card') === 'card').flatMap((scope) => scope.entries
      .filter((entry) => entry.role === undefined || entry.role === 'user')
      .map((entry) => entry.vars?.hg).filter(Boolean).map((segment) =>
        segment.base?.kind === 'snapshot' && segment.commands === undefined && segment.through === undefined
          ? { ...segment, from: segment.base.g + 1, through: segment.base.g, commands: [] } : segment)) ?? [];
    if (!segments.length || segments.some((segment) => segment.broken)) return null;

    const latest = segments.reduce((left, right) => left.through >= right.through ? left : right);
    const base = latest.base;
    if (!base || !Number.isSafeInteger(base.g) || !Number.isSafeInteger(latest.through) || base.g > latest.through) return null;
    let machine;
    let position = { ...now.position, paid: [] };
    if (base.kind === 'initial' && base.g === 0 && typeof base.seed === 'string') {
      machine = initialMachine(def, base.seed);
    } else if (base.kind === 'snapshot') {
      const match = available.find((item) => item.record.stateHash === base.hash && item.record.machine.g === base.g);
      if (!match) return null;
      machine = match.machine;
      position = match.record.position;
    } else {
      return null;
    }

    const bySequence = new Map();
    for (const segment of segments) {
      if (!Array.isArray(segment.commands) || !Number.isSafeInteger(segment.from) ||
          !Number.isSafeInteger(segment.through) || segment.through - segment.from + 1 !== segment.commands.length) return null;
      if (canonical(segment.base) !== canonical(base)) {
        if (segment.through <= base.g) continue;
        return null;
      }
      for (const [offset, row] of segment.commands.entries()) {
        if (row.g !== segment.from + offset) return null;
        if (row.g <= machine.g) continue;
        if (bySequence.has(row.g) && canonical(row) !== canonical(bySequence.get(row.g))) return null;
        bySequence.set(row.g, row);
      }
    }
    const rows = [...bySequence.values()].sort((a, b) => a.g - b.g);
    if (rows.length !== latest.through - machine.g) return null;
    try {
      return { machine: runtime.engine.replay(machine, rows), replayBase: machine, rows, base, position };
    } catch {
      return null;
    }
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

  async function restore(slot, { manual = false } = {}) {
    if (runtime.busy || runtime.progressLock) return false;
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
    try {
      await pendingFlush;
      if (stale()) return false;
      await settle.wait();
      if (stale()) return false;
      const now = await capture({ context: manual === true });
      if (stale()) return false;
      if (now && runtime.slots) runtime.slots.bind(now.position.conversation);
      if (!now) {
        currentPosition = undefined;
        if (mayHaveStoredData()) {
          identityBlocked = true;
          runtime.routeReady = false;
        }
      } else {
        identityBlocked = false;
      }
      const entries = runtime.capabilities().saves ? index().entries.toReversed() : [];
      const available = [];
      const journal = now && runtime.capabilities().saves ? currentJournal(now.position) : null;
      const journalMatches = Boolean(journal && positionMatches(journal.position, now));
      hasLocal = Boolean(now && runtime.capabilities().saves && hasLocalJournal(now.position));
      matchesLocal = journalMatches;
      const recorded = !slot && now ? runtime.slots?.recordedTurn() : null;
      if (recorded && positionMatches(recorded.position, now) && await pendingBase(recorded, now, epoch)) {
        runtime.slots.takeRecord();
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
        if (!found) continue;
        if (now && found.record.position.conversation === now.position.conversation) hasLocal = true;
        if (!positionMatches(found.record.position, now)) continue;
        matchesLocal = true;
        available.push(found);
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
        const result = await coldReplay(now, available);
        if (stale()) return false;
        // Without a replay baseline nothing in the observed paid history has been restored.
        const represented = result?.position ?? { ...now.position, paid: [], mainReceipt: null, mainReceiptRevision: null };
        if (paidConflict(represented)) {
          finishRestore();
          runtime.lockProgress('progress_unverified');
          return false;
        }
        if (result) {
          finishRestore();
          adoptPosition(result.position);
          runtime.adopt(result.machine, result.base, result.rows, result.replayBase);
          return true;
        }
      }
    } catch { /* invalid or unavailable storage has no authoritative state */ } finally {
      finishRestore();
    }
    if (!stale()) {
      const localSlotMismatch = hasLocal && !matchesLocal;
      runtime.missingSave = { type: 'save:missing', localSlotMismatch };
      emit('save:missing', { localSlotMismatch });
    }
    return false;
  }

  async function historyAvailable() {
    if (runtime.busy || runtime.restoring || runtime.progressLock || !currentPosition || !runtime.capabilities().saves ||
        !sdk.context?.instances || !sdk.context.list || !sdk.capabilities?.().contexts) return null;
    const position = currentPosition;
    const epoch = runtime.epoch;
    const current = () => epoch === runtime.epoch && sameRoute(position, currentPosition);
    const prefix = `hg:${def.id}:`;
    try {
      if (hasLocalJournal(position) !== false ||
          index().entries.some(entry => entry.conversation === position.conversation)) return null;
      const visible = await sdk.context.instances();
      if (!current()) return null;
      const seen = new Set();
      const targets = [];
      for (const scope of visible) {
        const normalized = normalizeScope(scope);
        if (!normalized || normalized.source !== 'card') continue;
        const key = contextKey(normalized);
        if (seen.has(key)) continue;
        seen.add(key);
        targets.push({ scope: normalized, optional: false });
      }
      for (const scope of await collectKnownScopes(position.conversation)) {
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
        for (;;) {
          let page;
          try {
            page = await sdk.context.list(context, { instance, source, afterSeq, limit: PAGE_LIMIT });
          } catch (error) {
            if (!current()) return null;
            if (optional && afterSeq === 0 && error?.code === 'CONTEXT_UNAVAILABLE') break;
            throw error;
          }
          if (!current()) return null;
          if (page.entries.some(entry => entry.role === 'user' &&
              typeof entry.vars?.hg?.operation === 'string' && entry.vars.hg.operation.startsWith(prefix))) return true;
          if (page.entries.length < PAGE_LIMIT) break;
          if (!Number.isSafeInteger(page.nextAfterSeq) || page.nextAfterSeq <= afterSeq) return null;
          afterSeq = page.nextAfterSeq;
        }
      }
      return current() ? false : null;
    } catch {
      return null;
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

  async function writePending(task, options) {
    const kept = failing() && dirtyPending;
    try {
      await writeJournal(task, options);
    } catch (error) {
      // The turn the store refused before is still not saved.
      if (kept && !dirtyPending && failing()) dirtyPending = kept;
      throw error;
    }
    recovered();
  }

  function overBudget(bytes) {
    const error = turnError('save_over_budget', 'Pending turn exceeds the storage budget');
    if (limits.maxTotalBytes == null || bytes > limits.maxValueBytes) error.tooLarge = true;
    refusedWrites.add(error);
    return error;
  }

  async function writeJournal(task, { reserve = 0 } = {}) {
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
      throw overBudget(bytes);
    }
    await set(PENDING, () => {
      const packed = packJournals(journalsWith(snapshotTask, limit));
      const nextBytes = journalBytes(packed, limit);
      if (nextBytes > limit) {
        emit('save:over-budget', { bytes: nextBytes });
        throw overBudget(nextBytes);
      }
      return {
        value: packed,
        position: snapshotTask.position,
        operation: snapshotTask.inFlight,
        source: snapshotTask.position,
      };
    }, snapshotTask.position, snapshotTask.inFlight);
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

  async function packet(allowCheckpoint = true, operation, signal, execution = runtime.execution) {
    const epoch = runtime.epoch;
    const identity = { execution, ...(operation ? { operation } : {}) };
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
    if (runtime.busy || runtime.progressLock || identityBlocked || typeof text !== 'string' || byteLength(text) > 3 * chunkBytes()) return false;
    try {
      const data = JSON.parse(text);
      const machine = parseSnapshot(data);
      const { epoch } = runtime;
      const hash = await hashState(machine.state);
      if (epoch !== runtime.epoch || runtime.busy || runtime.progressLock || identityBlocked) return false;
      const position = currentPosition && { ...currentPosition, paid: [] };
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
    if (!now?.contextRead) return null;
    const { conversation } = now.position;
    const held = [statePosition, ...journals().map((task) => task.position), ...index().entries.map((entry) => entry.position)]
      .filter((position) => position?.conversation === conversation);
    const gone = now.history ? [mainByConversation.get(conversation)?.receipt, ...held.map((position) => position.mainReceipt)].filter((id) => id && !now.history.items.some((item) => item.id === id)) : [];
    const represented = representedPosition(now.position);
    const blocked = Boolean(stateBehind() || paidConflict(represented));
    if (blocked ? !justOpened() : !gone.length) return null;
    // Still being answered: another tab may be waiting for it, so nothing is replaced until it is.
    if (now.position.paid.some((paid) => !paid.settled && !includesPaid(represented, paid))) {
      throw turnError('slot_busy', 'This conversation has a call that has not settled');
    }
    return { same, apply() {
      for (const id of gone) goneReplies.add(id);
      // The order of the messages stays known: it tells that this position is past the replies left.
      const main = mainByConversation.get(conversation);
      if (gone.includes(main?.receipt)) main.receipt = null;
      const known = [...now.position.paid, ...paidByConversation.get(conversation)?.values() ?? []];
      adoptPosition({ ...now.position, paid: latestPaid(known).map((entry) => ({ ...entry, settled: true })) });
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
    // The next turn waits for this; a listing that cannot be read excuses nothing.
    if (restored && !slot && runtime.channel) runtime.replacing = runtime.channel.reread().catch(() => {});
    return restored;
  }

  const canSwitch = (pass = null) => !(runtime.busy || runtime.progressLock || identityBlocked ||
    (pass ? !pass.same() : stateBehind())) && Boolean(currentPosition);

  function startNew(seed = executionId(), pass = null) {
    if (runtime.busy || runtime.progressLock || identityBlocked || failing()?.held || (!pass && stateBehind()) || typeof seed !== 'string') return false;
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
    runtime.adopt(initialMachine(def, seed), { kind: 'initial', seed, g: 0 });
    return true;
  }

  return {
    api: {
      /** Why the last turn is not saved yet ({ code, full, message, tries }), or null. */
      failure() { const now = failing(); return now ? reportOf(now) : null; },
      /** Try to save it now; the game also does so by itself. Resolves to { ok }. While a turn is
       * running nothing is tried: that turn's own save carries it. */
      retry: async () => ({ ok: runtime.busy ? !failing() : await saveRefused() }),
      /** Whether writes are waiting for the platform's limit (20 a minute). */
      waiting: () => waitingInLine,
      checkpoint: guardedCheckpoint, restore: open, historyAvailable, slots, startNew: (seed) => startNew(seed),
      export: () => canonical(snapshot()),
      import: importSnapshot, continueFromSave },
    passOver, adoptSlot, startNewGame: startNew, canSwitch,
    capture, captureOutcome, lastCalls, listing, forgetReads, adoptPaidContinuation, continueFromSave, positionMatches, pendingBase, completed, writePending, validatePending, schedulePending, clearPending, packet, checkpoint, turnFrame, baseline,
    adoptPosition, settlePosition, representedPosition, paidConflict, ambiguousOperation, guardStateWrite, stateBehind,
    pauseCoalesce, resumeCoalesce, awaitCoalescedFlush, flushForLifecycle, flushTaskNow, keepRefused, saveRefused, supersedeRefused, holdSending, refusalCode, isRefused: (error) => refusedWrites.has(error), isFailing: () => Boolean(failing()),
    onPlayerDispatch, discardDirty, abortEpochWaits,
    pending: (position) => {
      const task = currentJournal(position);
      if (task && failing() && settledSince(task)) return null;
      return task?.completed ? null : task;
    },
    conversation(id) {
      positionConversation = typeof id === 'string' && id ? id : undefined;
      settle.switched();
      if (currentPosition?.historyKey || !previousPosition) previousPosition = currentPosition;
      currentPosition = undefined;
    },
  };
}
