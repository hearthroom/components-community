// The record of a turn on its way, kept in a stage key of its own. It holds what a page that
// simply disappears would lose: the turn whose call was sent without a charge limit, which is
// stored nowhere else until it settles. A page opened later takes the turn up from it.
//
// { v: 1, game, rows: { [conversation]: { page, on, before?, task, channel, at } } }
// `on` is the fingerprint of the slot the turn continues (null: the conversation had none yet),
// `before` those the store may still hold in its place, when writes of the slot were on their way,
// `task` the turn's journal.
//
// Best effort: nothing waits for it to succeed and nothing counts on it. All conversations of a
// card share the key and every write replaces it whole, so a record can be lost to another page.
// The turn is then where it would be without records.
//
// The key exists only while there is a turn to keep. It is one of the card's ten and counts
// towards the total size, so it is written only when room for another save is left beside it, and
// it is removed when a save needs its place.
import { compressValue, expandValue, storedBytes } from './slot-codec.mjs';
import { MAX_KEYS } from './slot-store.mjs';
import { keySizes } from './save-limits.mjs';

export const LIVE_KEY = 'hg-live';
const ROOM_LEFT = 64 * 1024;
const DAY_MS = 24 * 60 * 60_000;
// The stage takes 60 writes a minute and the saves pace themselves at 20: records stay well
// inside what is left, so they never make a save wait.
const WRITES_A_MINUTE = 28;

/** Identifies a stored value by its content (cyrb53, two 32-bit halves, with the length). */
export function fingerprint(value) {
  const text = JSON.stringify(value ?? null);
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${text.length}.${(b >>> 0).toString(36)}.${(a >>> 0).toString(36)}`;
}

// One record is one call on its way.
const callOf = (row) => row?.task?.inFlight?.key ?? null;
// Whether a kept row is that very record. The key alone does not say: two attempts refused before they
// were sent have the same one. Without a time any record of the call is meant.
const same = (kept, row) => callOf(kept) === callOf(row) && (row.at === undefined || kept?.at === row.at);
const fresh = (row) => Date.now() - row.at < DAY_MS;
/** Whether one record is of a later call than another: the later one of the same page, whatever game
 * it was playing. Devices do not share a clock, so the times of two pages' records do not say; within
 * a game line the call's key does: …:turn:step:attempt[:rN]. */
function further(row, than) {
  if (row.page && row.page === than.page && row.at !== than.at) return row.at > than.at;
  if (!row.task?.execution || row.task.execution !== than.task?.execution) return false;
  const [a, b] = [row, than].map((one) => {
    const [, turn, step, attempt, again = 0] = /:(\d+):(\d+):(\d+)(?::r(\d+))?$/.exec(callOf(one)) ?? [];
    return [turn, again, step, attempt].map(Number);
  });
  const at = a.findIndex((n, i) => n !== b[i]);
  return at >= 0 && a[at] > b[at];
}

// The same rows in the browser's own storage. A page that is reloaded in the moment a call goes out
// takes the write of hg-live down with it (it needs about half a second to arrive), while this one is
// there as soon as it is made. It serves this browser only, and an opaque frame has none: then, and
// on another device, hg-live is what there is.
function createLocalRecord(storage, game) {
  const key = `${LIVE_KEY}:${game}`;
  function read() {
    try {
      const value = expandValue(JSON.parse(storage.getItem(key)));
      if (value?.v !== 1 || value.game !== game || !value.rows) return {};
      // A record of a call on its way names it.
      return Object.fromEntries(Object.entries(value.rows).filter(([, row]) => callOf(row)));
    } catch { return {}; }
  }
  function write(next) {
    try {
      if (Object.keys(next).length) storage.setItem(key, JSON.stringify(compressValue({ v: 1, game, rows: next })));
      else storage.removeItem(key);
      return true;
    } catch { return false; }
  }
  // As with hg-live, a page knows the records it found when it opened and its own: what another tab
  // of this browser has on its way is not this page's to take up or remove.
  const known = { ...read() };
  // Whether another chat's record still belongs to its save is for that chat's page to say: this
  // one may know that save only as it was when it opened.
  const others = (conversation) => Object.fromEntries(Object.entries(read()).filter(([id, row]) => id !== conversation && fresh(row)));
  return {
    rows: () => known,
    keep(conversation, row) {
      const rest = others(conversation);
      delete known[conversation];
      if (!write({ ...rest, [conversation]: row })) { write(rest); return false; }
      known[conversation] = row;
      return true;
    },
    drop(conversation, row) {
      if (same(known[conversation], row)) delete known[conversation];
      if (same(read()[conversation], row)) write(others(conversation));
    },
  };
}

const browserStorage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** `continues(conversation, row)` tells whether a row still belongs to its conversation's slot.
 * storage: the browser's own (null: none). */
export function createLiveRecord(save, { game, limits, continues, storage = browserStorage() }) {
  const local = createLocalRecord(storage, game);
  const stored = () => {
    const value = expandValue(save.get(LIVE_KEY));
    return value?.v === 1 && typeof value.game === 'string' && value.rows ? value : null;
  };
  /** The key holds this component's record. A card may use the name for data of its own: that is
   * never read as a record, written over or removed. */
  const ours = () => save.get(LIVE_KEY) !== undefined && stored() !== null;
  const saved = () => { const value = stored(); return value?.game === game ? value.rows : {}; };
  /** Each conversation's record: hg-live's, unless only the browser's belongs to the save as it is
   * now, or both do and the browser's is of a later call. A chat played on elsewhere leaves this
   * browser with a record that is over, whatever its time says. */
  function rows() {
    const all = { ...saved() };
    for (const [id, row] of Object.entries(local.rows())) {
      if (fresh(row) && (!all[id] || (continues(id, row) && (!continues(id, all[id]) || further(row, all[id]))))) all[id] = row;
    }
    return all;
  }
  const sent = [];

  // One at a time: the stage forgets a removed key only once the website has answered, which
  // would take a value set meanwhile with it.
  let queue = Promise.resolve();
  const inTurn = (job) => { const done = queue.then(job); queue = done.catch(() => {}); return done; };

  const others = (conversation) => Object.fromEntries(Object.entries(saved())
    .filter(([id, row]) => id !== conversation && fresh(row) && continues(id, row)));

  function hasRoom(value) {
    if (save.get(LIVE_KEY) === undefined ? save.keys().length > MAX_KEYS - 2 : !ours()) return false;
    const bytes = storedBytes(value);
    if (bytes > limits.maxValueBytes) return false;
    if (limits.maxTotalBytes == null) return true;
    let used = 0;
    for (const [key, n] of keySizes(save)) if (key !== LIVE_KEY) used += n;
    return used + bytes + ROOM_LEFT <= limits.maxTotalBytes;
  }

  /** Record a conversation's turn in the browser: done when this returns. False: it was not kept. */
  const keep = (conversation, row) => local.keep(conversation, row);

  /** Record a conversation's turn in hg-live. Resolves to whether it was written; never rejects. */
  const put = (conversation, row) => inTurn(async () => {
    const now = Date.now();
    while (sent.length && now - sent[0] >= 60_000) sent.shift();
    if (sent.length >= WRITES_A_MINUTE) return false;
    const value = compressValue({ v: 1, game, rows: { ...others(conversation), [conversation]: row } });
    if (!hasRoom(value)) return false;
    sent.push(now);
    await save.set(LIVE_KEY, value);
    return true;
  }).catch(() => false);

  /** Remove this very record of a conversation's turn, and the key with the last one: one written
   * meanwhile, for its next call or the same one again, stays. Never rejects. */
  const drop = (conversation, row) => {
    if (!row) return Promise.resolve();
    local.drop(conversation, row);
    return inTurn(async () => {
      if (!same(saved()[conversation], row)) return;
      const rest = others(conversation);
      if (Object.keys(rest).length) {
        sent.push(Date.now());
        await save.set(LIVE_KEY, compressValue({ v: 1, game, rows: rest }));
      } else await save.remove(LIVE_KEY);
    }).catch(() => {});
  };

  /** Give the key up to a save that needs its place. */
  const giveWay = () => inTurn(async () => { if (ours()) await save.remove(LIVE_KEY); });

  return { ours, rows, keep, put, drop, giveWay };
}
