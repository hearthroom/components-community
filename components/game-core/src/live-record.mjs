// The record of a turn on its way, kept in a stage key of its own so that writing it before a
// paid call never rewrites a save slot: a page opened earlier would put its older game over the
// progress another tab has just saved.
//
// { v: 1, game, rows: { [conversation]: { page, on, task, channel, at } },
//   leave: { [conversation]: { upTo: { [seat]: seq } } } }
// - rows: one unsettled turn per conversation. `on` is the fingerprint of the slot it continues
//   (null: the conversation had no slot), `task` the turn's journal as the save layer writes it.
// - leave: the player gave up the calls up to these; finished when the page opens again.
//
// The key is one of the card's ten. It is taken with the first save and only overwritten after
// that, and it gives way when a slot needs the last key or the bytes.
import { compressValue, expandValue, readHeader, storedBytes } from './slot-codec.mjs';
import { turnError } from './errors.mjs';
import { MAX_KEYS, SLOT_KEYS } from './slot-store.mjs';
import { keySizes } from './save-limits.mjs';

export const LIVE_KEY = 'hg-live';
// Room left for the slots when a record is written.
const SLOT_ROOM = 64 * 1024;
// A turn this old was abandoned: it no longer holds the key against the player's saves.
const HELD_MS = 24 * 60 * 60 * 1000;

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

export function createLiveRecord(save, { game, limits }) {
  const stored = () => {
    const value = expandValue(save.get(LIVE_KEY));
    return value?.v === 1 && typeof value.game === 'string' && value.rows && value.leave ? value : null;
  };
  const present = () => save.get(LIVE_KEY) !== undefined;
  /** The key holds this component's record. A card may use the name for data of its own: that is
   * never read as a record, written over or given up. */
  const ours = () => present() && stored() !== null;
  const mine = () => { const value = stored(); return value?.game === game ? value : null; };
  const rows = () => mine()?.rows ?? {};
  const leaves = () => mine()?.leave ?? {};

  /** Rows a save must not push out: a capped turn of another conversation with no slot is stored
   * nowhere else. 1.6.3 gave such a turn a slot before it was sent, which no save could take. */
  function held(conversation) {
    const all = Object.entries(rows());
    if (!all.length) return {};
    const played = new Set(SLOT_KEYS.map((key) => readHeader(save.get(key))?.conversation).filter(Boolean));
    return Object.fromEntries(all.filter(([id, row]) => id !== conversation && !played.has(id) &&
      row?.task?.maxCharge != null && Date.now() - row.at < HELD_MS));
  }

  const pack = (nextRows, nextLeave) => compressValue({ v: 1, game, rows: nextRows, leave: nextLeave });

  /** Write rows and leaves. Refuses with save_over_budget when less than slotRoom would be left to the slots. */
  async function store(nextRows, nextLeave, slotRoom = 0) {
    const empty = !Object.keys(nextRows).length && !Object.keys(nextLeave).length;
    if (empty && !present()) return;
    const value = pack(nextRows, nextLeave);
    if (!empty) {
      const bytes = storedBytes(value);
      let others = 0;
      if (limits.maxTotalBytes != null) for (const [key, n] of keySizes(save)) if (key !== LIVE_KEY) others += n;
      if (bytes > limits.maxValueBytes || (limits.maxTotalBytes != null && others + bytes + slotRoom > limits.maxTotalBytes)) {
        throw turnError('save_over_budget', 'No room for the record of this turn');
      }
    }
    await save.set(LIVE_KEY, value);
  }

  /** Set (or with null, remove) this conversation's row; `continues(conversation, row)` tells
   * whether another conversation's row still belongs to its slot. */
  function setRow(conversation, row, continues) {
    const next = Object.fromEntries(Object.entries(rows()).filter(([id, other]) => id !== conversation && continues(id, other)));
    if (row) next[conversation] = row;
    return store(next, leaves(), row ? SLOT_ROOM : 0);
  }

  /** Note (or with null, forget) what the player gave up. Noting it also drops the row. */
  function setLeave(conversation, upTo) {
    const nextRows = { ...rows() };
    const nextLeave = { ...leaves() };
    if (upTo) { nextLeave[conversation] = { upTo }; delete nextRows[conversation]; } else delete nextLeave[conversation];
    return store(nextRows, nextLeave);
  }

  /** Give up the bytes, keeping the key and the rows a save must not push out. */
  const shrink = (conversation) => save.set(LIVE_KEY, pack(held(conversation), leaves()));
  const canShrink = (conversation) => Object.keys(rows()).length > Object.keys(held(conversation)).length;

  /** Take the key while there is one, so that a later record or way out finds a place. */
  async function reserve() {
    if (present() || save.keys().length >= MAX_KEYS) return;
    try { await save.set(LIVE_KEY, pack({}, {})); } catch { /* the next save tries again */ }
  }

  /** Write the stored value again, starting synchronously: another conversation's page may have
   * replaced it since this page did. */
  function putBack() {
    if (ours()) void Promise.resolve(save.set(LIVE_KEY, save.get(LIVE_KEY))).catch(() => {});
  }

  return {
    ours, rows, leaves, setRow, setLeave, shrink, canShrink, reserve, putBack,
    canWrite: () => (present() ? ours() : save.keys().length < MAX_KEYS),
    /** The key may be given to a slot, so it counts as free. */
    spare: (conversation) => ours() && !Object.keys(held(conversation)).length,
  };
}
