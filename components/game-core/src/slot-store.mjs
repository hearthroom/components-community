// Save slots over the stage's save store: one key per game (hg-s0 is the auto slot), no
// index key (the list reads each slot's plain header), and the old format's keys counted
// but never written. The stage allows 10 keys per card; how much a slot may hold comes from
// save-limits.mjs (64 KB on an older stage, the room left of the total on a newer one).
import { decodeSlot, encodeSlot, readHeader, readNewerHeader, storedBytes } from './slot-codec.mjs';
import { turnError } from './errors.mjs';
import { LEGACY_LIMITS, keySizes, roomFor, roomIn } from './save-limits.mjs';

export const MAX_KEYS = 10;
export const SLOT_KEYS = Object.freeze(Array.from({ length: MAX_KEYS }, (_, i) => 'hg-s' + i));
export const LEGACY_KEYS = Object.freeze(['hg-meta', ...Array.from({ length: 6 }, (_, i) => 'hg-' + i),
  'hg-pending', 'hg-pending-1', 'hg-pending-2']);

/** `spare` is the key of the record of a turn on its way ({ key, free(), giveWay() }): while free()
 * holds, it gives way to a slot, so it counts neither against the keys nor against the bytes.
 * `max`: no new slot is taken once the card uses this many keys; the slots there are stay usable.
 * `print`: identifies a stored value, for mayHold().
 * `guard`: whether the stage compares versions (capabilities().saveGuard). Taking a key, replacing
 * another slot and removing one then name the version this page read, so the stage refuses them when
 * another page wrote there since. Without it those three only know what this page read when it opened. */
export function createSlotStore(save, { game, limits = LEGACY_LIMITS, spare = null, max = MAX_KEYS, print = () => null, guard = () => false } = {}) {
  // rev last seen per key by this page: a write must start from it, so a slot another tab
  // wrote in between (or one this page never read) is never overwritten blind.
  const seen = new Map();
  // The stage shows this page a value it writes at once and only then sends it on its way: a page
  // that goes away takes with it what has not arrived. So for each key the prints of what the store
  // may hold now, oldest first: the last value known to be stored (null: none), then each sent since.
  const sent = new Map();
  const MAX_SENT = 16;
  // Keys read as empty whose first write failed, which may hold it all the same → its conversation.
  const unsure = new Map();
  // Keys with a versioned write on its way: the next one continues from its version, or it would
  // land whether or not the first was refused.
  const taking = new Map();
  let off = false; // the stage said that it no longer compares versions
  const guarded = () => !off && guard() === true && typeof save.version === 'function';
  const keys = () => (typeof save.keys === 'function' ? save.keys() : []);
  const header = (key) => readHeader(save.get(key));
  // The most this key may store now: other keys (other games, old-format keys, the card's own)
  // take their share of the stage's total first.
  const spareFree = () => Boolean(spare) && save.get(spare.key) !== undefined && spare.free();
  const withoutSpare = () => {
    const skip = spareFree();
    return { get: (key) => save.get(key), keys: () => keys().filter((key) => !skip || key !== spare.key) };
  };
  const room = (key) => roomFor(withoutSpare(), limits, key);
  // As it is right now, with the record still in place.
  const roomNow = (key) => roomFor(save, limits, key);

  function legacyKeys() {
    const present = new Set(keys());
    return LEGACY_KEYS.filter((key) => present.has(key));
  }

  function usage() {
    const all = withoutSpare().keys();
    const legacy = legacyKeys().length;
    return { usedKeys: all.length, totalKeys: max, legacyKeys: legacy, freeSlots: Math.max(0, max - all.length) };
  }

  function list() {
    const rows = [];
    // Measured once for every row: each slot's room is what the others leave.
    const sizes = limits.maxTotalBytes == null ? null : keySizes(withoutSpare());
    const roomOf = (key) => (sizes ? roomIn(sizes, limits, key) : limits.maxValueBytes);
    for (const key of SLOT_KEYS) {
      const stored = save.get(key);
      const newer = readNewerHeader(stored);
      if (newer?.game === game) {
        rows.push({ key, newer: true, turn: newer.turn, label: newer.label, savedAt: newer.savedAt, bytes: storedBytes(stored) });
        continue;
      }
      const h = readHeader(stored);
      if (!h || h.game !== game) continue;
      const bytes = storedBytes(stored);
      const { v, game: _, ...rest } = h;
      rows.push({ key, ...rest, bytes, percent: Math.min(100, Math.round((bytes / Math.max(1, roomOf(key))) * 100)) });
    }
    const legacy = legacyKeys();
    if (legacy.length) rows.push({ key: 'legacy', legacy: true, keys: legacy.length });
    return rows;
  }

  /** The key a new slot of this conversation takes. One that may hold another conversation's first save
   * comes last: without versions, writing there would replace that save unseen. */
  function freeKey(conversation) {
    if (usage().freeSlots <= 0) return null;
    const present = new Set(keys());
    const free = SLOT_KEYS.filter((key) => !present.has(key));
    return free.find((key) => !unsure.has(key) || (conversation != null && unsure.get(key) === conversation)) ?? free[0] ?? null;
  }

  function read(key) {
    const result = decodeSlot(save.get(key));
    seen.set(key, result.header.rev);
    return result;
  }

  /** Whether another page's save of that conversation is what a slot holds. */
  function takenFor(key, conversation) {
    const now = header(key);
    return now?.game === game && now.conversation === conversation && !sent.get(key)?.includes(print(save.get(key)));
  }

  const changed = () => turnError('slot_conflict', 'Another page saved this slot since it was read');

  /** Whether a refused write or removal may go again: true once this page reads the store afresh and
   * `same` says the value there is the one it meant. */
  function again(error, same) {
    if (error?.code === 'NOT_SUPPORTED') { off = true; return true; }
    if (error?.code !== 'OUTDATED') throw error;
    if (!same()) throw changed();
    return true;
  }

  async function send(key, stored, versioned) {
    if (!versioned) return save.set(key, stored);
    taking.set(key, (taking.get(key) ?? 0) + 1);
    try { await save.set(key, stored, { ifVersion: save.version(key) }); } finally {
      const left = taking.get(key) - 1;
      if (left) taking.set(key, left); else taking.delete(key);
    }
  }

  async function write(key, fields, body, { rev, overwrite = false, retried = false } = {}) {
    if (!SLOT_KEYS.includes(key)) throw turnError('invalid_plan', 'Unknown save slot');
    const current = header(key);
    const exists = save.get(key) !== undefined;
    if (exists && !current) throw turnError('slot_conflict', 'This key holds something that is not a save slot');
    if (current && current.game !== game) throw turnError('slot_conflict', 'This slot belongs to another game');
    if (!exists && usage().freeSlots <= 0) throw turnError('slots_full', 'No free save slot');
    const base = rev ?? seen.get(key);
    if (current) {
      // A slot whose turn has not settled is only written on by the game playing it.
      if (current.unsettled && overwrite) throw turnError('slot_busy', 'This slot has a turn that has not settled');
      // Writing on from the rev this page holds continues its game; anything else must be a
      // confirmed overwrite of a slot this page has read.
      if (base !== current.rev && !(overwrite && seen.get(key) === current.rev)) {
        throw changed();
      }
    }
    const versioned = guarded() && (!exists || overwrite || retried || taking.has(key));
    const read = print(save.get(key));
    const next = (current?.rev ?? 0) + 1;
    const stored = encodeSlot({ ...fields, game, rev: next, savedAt: Date.now() }, body);
    const bytes = storedBytes(stored);
    if (bytes > room(key)) throw turnError('save_over_budget', 'Save slot exceeds the storage budget', { key, bytes });
    // The next write may start before this one settles; it continues from this rev.
    const before = seen.get(key);
    seen.set(key, next);
    const mine = print(stored);
    const prints = sent.get(key) ?? [exists ? print(save.get(key)) : null];
    sent.set(key, prints);
    prints.push(mine);
    // One refused may have arrived all the same, so it stays; the last one known to be there does too.
    if (prints.length > MAX_SENT) prints.splice(1, 1);
    try {
      // The last key goes to the save, not to the record.
      if (!exists && keys().length >= MAX_KEYS && spareFree()) {
        await spare.giveWay();
      }
      await send(key, stored, versioned);
      const at = prints.lastIndexOf(mine);
      if (at > 0) prints.splice(0, at);
      unsure.delete(key);
    } catch (error) {
      if (seen.get(key) === next) seen.set(key, before);
      if (!exists) unsure.set(key, fields.conversation);
      if (!versioned || retried) throw error?.code === 'OUTDATED' ? changed() : error;
      // An earlier write of this page that arrived without its answer is its own, if it is of the same
      // conversation: the page may have gone on to another. So is the slot the player chose to replace,
      // as long as it holds what they saw.
      again(error, () => {
        const now = print(save.get(key));
        const own = () => prints.includes(now) && fields.conversation != null && header(key)?.conversation === fields.conversation;
        if (now === null || !(overwrite ? now === read : own())) return false;
        seen.set(key, header(key)?.rev);
        return true;
      });
      return write(key, fields, body, { overwrite, retried: true });
    }
    return { key, rev: next, bytes };
  }

  async function remove(key, retried = false) {
    const current = header(key);
    if (current && current.game !== game) throw turnError('slot_conflict', 'This slot belongs to another game');
    if (current?.unsettled) throw turnError('slot_busy', 'This slot has a turn that has not settled');
    const read = print(save.get(key));
    try {
      await (guarded() ? save.remove(key, { ifVersion: save.version(key) }) : save.remove(key));
    } catch (error) {
      if (retried) throw error?.code === 'OUTDATED' ? changed() : error;
      // Gone already, or the same value under a version this page did not know (it wrote it itself).
      again(error, () => save.get(key) === undefined || (read !== null && print(save.get(key)) === read));
      if (save.get(key) !== undefined) return remove(key, true);
    }
    seen.delete(key);
    sent.delete(key);
    unsure.delete(key);
  }

  async function removeLegacy() {
    for (const key of legacyKeys()) await save.remove(key);
  }

  /** What a slot with these header fields and body would store, in bytes, as write() encodes it. */
  function measure(fields, body) {
    return storedBytes(encodeSlot({ ...fields, game, rev: Number.MAX_SAFE_INTEGER, savedAt: Date.now() }, body));
  }

  /** The prints of what the store may hold of a slot in place of what this page reads there. */
  function mayHold(key) {
    const now = readHeader(save.get(key)) ? print(save.get(key)) : null;
    return (sent.get(key) ?? []).filter((other) => other !== now);
  }

  return { takenFor, mayHold, roomNow, list, usage, freeKey, read, write, remove, removeLegacy, legacyKeys, measure, room };
}
