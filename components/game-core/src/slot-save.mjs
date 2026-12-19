// Slot mode for the save layer. saves.mjs keeps working on its own keys (hg-meta, hg-0..5,
// hg-pending, hg-pending-1/-2) through a virtual save object; here those keys live inside one
// compressed stage key per game (slot-store). Each conversation resumes the slot bound to it;
// a conversation with no slot starts empty and takes a free key on its first write.
// Every write sends the whole slot. The stage call starts synchronously (encoding is sync),
// so the page-hide save is on its way before the page freezes.
import { createSlotStore } from './slot-store.mjs';
import { canonical, clone } from './state.mjs';

const META = 'hg-meta';
const PENDING = 'hg-pending';
const CHUNK = /^hg-[0-5]$/;
const PARKED = ['hg-pending-1', 'hg-pending-2'];

export function createSlotSaves(save, { game, onWrite } = {}) {
  const store = createSlotStore(save, { game });
  // { key: stage key or null until the first write, keys: Map of logical key → value, conversation }
  let active = null;
  let queue = Promise.resolve();

  function rowsOf(value) {
    if (!value || typeof value !== 'object') return [];
    return Array.isArray(value.journals) ? value.journals : [value];
  }

  function header(slot) {
    const entries = slot.keys.get(META)?.entries ?? [];
    const latest = entries.at(-1);
    const label = slot.label ?? latest?.label;
    return {
      // Only the slot a conversation is playing is bound to it; a saved copy or a game set
      // aside keeps where it came from for the list (origin) and is bound to nothing.
      conversation: slot.conversation ?? null,
      ...(slot.origin ? { origin: slot.origin } : {}),
      turn: latest?.turn ?? 0,
      ...(label === undefined ? {} : { label }),
      unsettled: rowsOf(slot.keys.get(PENDING)).some((task) => task && task.completed !== true),
    };
  }

  const packed = (rows) => (rows.length === 1 ? rows[0] : { journals: rows });
  const gOf = (task) => task?.commands?.at(-1)?.g ?? task?.frame?.machine?.g ?? 0;

  // What a slot stores, smaller than the keys it stands for (64 KB holds one copy of a long
  // game's state, not two):
  // - a checkpoint is stored as its record object, not as escaped JSON text in chunks;
  // - a chunk no index entry names yet (a checkpoint still being written) is left out;
  // - a journal starting from a stored checkpoint's state points at it instead of copying it;
  // - a completed journal the newest checkpoint already covers is left out (the save layer
  //   clears it right after that checkpoint; restoring prefers the checkpoint anyway).
  function body(slot) {
    const entries = slot.keys.get(META)?.entries ?? [];
    const records = {};
    const asRecord = new Set();
    const byMachine = new Map();
    for (const entry of entries) {
      const chunks = (entry.keys ?? []).map((key) => slot.keys.get(key));
      if (!chunks.length || chunks.some((chunk) => typeof chunk !== 'string')) continue;
      const text = chunks.join('');
      let record;
      try { record = JSON.parse(text); } catch { continue; }
      if (canonical(record) !== text) continue;
      records[entry.slot] = record;
      for (const key of entry.keys) asRecord.add(key);
      if (record?.machine) byMachine.set(canonical(record.machine), entry.slot);
    }
    const newest = entries.length ? records[entries.at(-1).slot] : undefined;
    const covered = (task) => task?.completed === true && newest?.machine &&
      task.position?.conversation === entries.at(-1).conversation &&
      gOf(task) <= newest.machine.g && (task.turn ?? 0) <= newest.machine.turn;
    const shrink = (task) => {
      const id = task?.frame?.machine && byMachine.get(canonical(task.frame.machine));
      return id ? { ...task, frame: { ...task.frame, machine: { $slotRecord: id } } } : task;
    };
    const named = new Set(entries.flatMap((entry) => entry.keys ?? []));
    const keys = {};
    for (const [key, value] of slot.keys) {
      if (CHUNK.test(key)) {
        if (named.has(key) && !asRecord.has(key)) keys[key] = value;
      } else if (key === PENDING || PARKED.includes(key)) {
        const rows = rowsOf(value).filter((task) => key !== PENDING || !covered(task)).map(shrink);
        if (rows.length) keys[key] = packed(rows);
      } else {
        keys[key] = value;
      }
    }
    return { keys, records };
  }

  // The keys a stored slot stands for, exactly as the save layer wrote them.
  function unpack(stored) {
    const keys = new Map(Object.entries(stored?.keys ?? {}));
    const records = stored?.records ?? {};
    for (const entry of keys.get(META)?.entries ?? []) {
      const record = records[entry.slot];
      if (record === undefined || !entry.keys?.length) continue;
      entry.keys.forEach((key, i) => keys.set(key, i === 0 ? canonical(record) : ''));
    }
    const grow = (task) => {
      const id = task?.frame?.machine?.$slotRecord;
      return id && records[id] ? { ...task, frame: { ...task.frame, machine: clone(records[id].machine) } } : task;
    };
    for (const key of [PENDING, ...PARKED]) {
      if (keys.has(key)) keys.set(key, packed(rowsOf(keys.get(key)).map(grow)));
    }
    return keys;
  }

  const GONE = Symbol('removed');
  const unbound = () => Object.assign(new Error('No conversation is bound to a save slot yet'), { code: 'save_unavailable' });

  // On a refused write only this key goes back, so a later write already under way keeps its change.
  function persist(slot, key, value) {
    const had = slot.keys.has(key);
    const before = slot.keys.get(key);
    const undo = () => {
      if (value === GONE ? slot.keys.has(key) : slot.keys.get(key) !== value) return;
      if (had) slot.keys.set(key, before); else slot.keys.delete(key);
    };
    if (value === GONE) slot.keys.delete(key); else slot.keys.set(key, value);
    let started;
    try {
      const target = slot.key ?? store.freeKey();
      if (!target) throw Object.assign(new Error('No free save slot'), { code: 'slots_full' });
      started = store.write(target, header(slot), body(slot));
      slot.key = target;
    } catch (error) {
      undo();
      return Promise.reject(error);
    }
    const done = started.then((written) => { onWrite?.(written); }, (error) => { undo(); throw error; });
    queue = done.catch(() => {});
    return done;
  }

  const virtual = {
    get: (key) => { save.keys(); return active?.keys.get(key); },
    keys: () => { save.keys(); return active ? [...active.keys.keys()] : []; },
    set: (key, value) => (active ? persist(active, key, value) : Promise.reject(unbound())),
    remove: (key) => {
      if (!active?.keys.has(key)) return Promise.resolve();
      return persist(active, key, GONE);
    },
  };

  /** Switch to the slot this conversation plays in (or an empty one). */
  function bind(conversation) {
    if (active && active.conversation === conversation) return;
    const own = store.list().filter((row) => !row.legacy && row.conversation === conversation)
      .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0];
    if (!own) { active = { key: null, keys: new Map(), conversation }; return; }
    const { body: stored } = store.read(own.key);
    active = { key: own.key, keys: unpack(stored), conversation };
  }

  function unsettled(slot) {
    return rowsOf(slot?.keys.get(PENDING)).some((task) => task && task.completed !== true);
  }

  function slotError(code, message) {
    return Object.assign(new Error(message), { code });
  }

  function keysOf(key) {
    if (active?.key === key) return active.keys;
    return unpack(store.read(key).body);
  }

  /** The newest checkpoint record of a slot, or null. */
  function newestRecord(key) {
    const keys = keysOf(key);
    const entry = keys.get(META)?.entries?.at(-1);
    const chunks = entry?.keys?.map((k) => keys.get(k));
    if (!chunks?.length || chunks.some((chunk) => typeof chunk !== 'string')) return null;
    try { return JSON.parse(chunks.join('')); } catch { return null; }
  }

  async function writeWhole(slot) {
    await queue;
    queue = store.write(slot.key, header(slot), body(slot)).then(() => {});
    return queue;
  }

  /** Copy the game this conversation plays into another key, as a copy bound to nothing. */
  async function copyTo(key, { label, overwrite = false } = {}) {
    if (!active?.key) throw slotError('save_unavailable', 'Nothing is saved yet');
    if (key === active.key) throw slotError('invalid_plan', 'Choose another slot to save into');
    if (unsettled(active)) throw slotError('slot_busy', 'This game has a turn that has not settled');
    const exists = save.get(key) !== undefined;
    if (exists) {
      if (!overwrite) throw slotError('slot_conflict', 'This slot already holds a game');
      store.read(key);
    }
    const copy = { key, keys: new Map([...active.keys].filter(([k]) => k !== PENDING && !PARKED.includes(k))),
      conversation: null, origin: active.conversation, ...(label === undefined ? {} : { label: String(label).slice(0, 100) }) };
    await queue;
    await store.write(key, header(copy), body(copy), { overwrite: exists });
  }

  /** Mark the playing game as set aside (bound to nothing); it stays the active slot, so if
   * the switch does not happen its next write binds it again. */
  async function setAside() {
    if (!active?.key) return;
    if (unsettled(active)) throw slotError('slot_busy', 'This game has a turn that has not settled');
    await writeWhole({ ...active, keys: new Map(active.keys), conversation: null, origin: active.conversation });
  }

  /** Refuse a slot this conversation cannot play: another game's, unreadable, or waiting to
   * settle a turn in another conversation. */
  function checkPlayable(key) {
    if (save.get(key) === undefined) return;
    const { header: h } = store.read(key);
    if (h.unsettled && h.conversation && h.conversation !== active?.conversation) {
      throw slotError('slot_busy', 'That game has a turn waiting to settle in another conversation');
    }
  }

  /** From now on the game of this conversation is written to key, starting empty. Synchronous,
   * so no write of the game just adopted can land in the slot it replaced. */
  function use(key) {
    active = { key, keys: new Map(), conversation: active?.conversation };
  }

  return { save: virtual, bind, store, idle: () => queue, active: () => active, newestRecord, copyTo, setAside, checkPlayable, use, unsettled: () => unsettled(active) };
}
