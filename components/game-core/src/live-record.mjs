// The record of a turn on its way, kept in a stage key of its own. It holds what a page that
// simply disappears would lose: the turn whose call was sent without a charge limit, which is
// stored nowhere else until it settles. A page opened later takes the turn up from it.
//
// { v: 1, game, rows: { [conversation]: { page, on, task, channel, at } },
//   leave: { [conversation]: { page, upTo: { [seat]: seq }, message, turn, call, at } } }
// `on` is the fingerprint of the slot the turn continues (null: the conversation had none yet),
// `task` the turn's journal. `leave` (absent when empty) is a player's decision to give up the
// calls up to these and the unsettled `turn` with its `call`; the next page that opens carries it out.
//
// Best effort: nothing waits for a row to succeed and nothing counts on it. All conversations of a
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

/** `continues(conversation, row)` tells whether a row still belongs to its conversation's slot. */
export function createLiveRecord(save, { game, limits, continues }) {
  const stored = () => {
    const value = expandValue(save.get(LIVE_KEY));
    return value?.v === 1 && typeof value.game === 'string' && value.rows ? value : null;
  };
  /** The key holds this component's record. A card may use the name for data of its own: that is
   * never read as a record, written over or removed. */
  const ours = () => save.get(LIVE_KEY) !== undefined && stored() !== null;
  const rows = () => { const value = stored(); return value?.game === game ? value.rows : {}; };
  const leaves = () => {
    const value = stored();
    return Object.fromEntries(Object.entries((value?.game === game && value.leave) || {})
      .filter(([, mark]) => Date.now() - mark.at < DAY_MS));
  };
  const sent = [];

  // One at a time: the stage forgets a removed key only once the website has answered, which
  // would take a value set meanwhile with it.
  let queue = Promise.resolve();
  const inTurn = (job) => { const done = queue.then(job); queue = done.catch(() => {}); return done; };

  const others = (conversation) => Object.fromEntries(Object.entries(rows())
    .filter(([id, row]) => id !== conversation && Date.now() - row.at < DAY_MS && continues(id, row)));

  const otherLeaves = (conversation) => Object.fromEntries(Object.entries(leaves())
    .filter(([id]) => id !== conversation));
  const pack = (nextRows, leave) => compressValue({ v: 1, game, rows: nextRows, ...(Object.keys(leave).length ? { leave } : {}) });
  /** Store what is left, or remove the key with the last of it. */
  const keep = (nextRows, leave) => (Object.keys(nextRows).length || Object.keys(leave).length
    ? save.set(LIVE_KEY, pack(nextRows, leave)) : save.remove(LIVE_KEY));

  // Room is left for another save beside a row; a give-up may take the last of it, as it is gone
  // once the page has been opened again.
  function hasRoom(value, left = { keys: 1, bytes: ROOM_LEFT }) {
    if (save.get(LIVE_KEY) === undefined ? save.keys().length >= MAX_KEYS - left.keys : !ours()) return false;
    const bytes = storedBytes(value);
    if (bytes > limits.maxValueBytes) return false;
    if (limits.maxTotalBytes == null) return true;
    let used = 0;
    for (const [key, n] of keySizes(save)) if (key !== LIVE_KEY) used += n;
    return used + bytes + left.bytes <= limits.maxTotalBytes;
  }

  /** Record a conversation's turn. Resolves to whether it was written; never rejects. */
  const put = (conversation, row) => inTurn(async () => {
    const now = Date.now();
    while (sent.length && now - sent[0] >= 60_000) sent.shift();
    if (sent.length >= WRITES_A_MINUTE) return false;
    // A turn sent after a give-up shows that the game goes on without it.
    const value = pack({ ...others(conversation), [conversation]: row }, otherLeaves(conversation));
    if (!hasRoom(value)) return false;
    sent.push(now);
    await save.set(LIVE_KEY, value);
    return true;
  }).catch(() => false);

  /** Remove this very record of a conversation's turn, and the key with the last one: one written
   * meanwhile for its next call stays. Never rejects. */
  const drop = (conversation, row) => (row ? inTurn(async () => {
    if (callOf(rows()[conversation]) !== callOf(row)) return;
    const rest = others(conversation);
    // Taking the last row away costs a turn nothing of its writes a minute.
    if (Object.keys(rest).length) sent.push(Date.now());
    await keep(rest, leaves());
  }).catch(() => {}) : Promise.resolve());

  /** Note a give-up beside the conversation's row. Resolves to false without room for it; rejects
   * with the store's own error. */
  const setLeave = (conversation, mark) => inTurn(async () => {
    const value = pack(rows(), { ...otherLeaves(conversation), [conversation]: { ...mark, at: Date.now() } });
    if (!hasRoom(value, { keys: 0, bytes: 0 })) return false;
    await save.set(LIVE_KEY, value);
    return true;
  });

  /** The give-up is carried out or void: forget it, with `row` also the turn it gave up. Never rejects. */
  const clearLeave = (conversation, { row = false } = {}) => inTurn(async () => {
    if (!leaves()[conversation]) return;
    await keep(row ? others(conversation) : rows(), otherLeaves(conversation));
  }).catch(() => {});

  /** Give the key up to a save that needs its place. */
  const giveWay = () => inTurn(async () => { if (ours()) await save.remove(LIVE_KEY); });

  return { ours, rows, leaves, put, drop, setLeave, clearLeave, giveWay };
}
