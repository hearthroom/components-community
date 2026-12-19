// Slot mode for the save layer. saves.mjs keeps working on its own keys (hg-meta, hg-0..5,
// hg-pending, hg-pending-1/-2) through a virtual save object; here those keys live inside one
// compressed stage key per game (slot-store). Each conversation resumes the slot bound to it;
// a conversation with no slot starts empty and takes a free key on its first write.
// Every write sends the whole slot. The stage call starts synchronously (encoding is sync),
// so the page-hide save is on its way before the page freezes.
import { createSlotStore } from './slot-store.mjs';

const META = 'hg-meta';
const PENDING = 'hg-pending';
const CHUNK = /^hg-[0-5]$/;

export function createSlotSaves(save, { game }) {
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
    return {
      conversation: slot.conversation,
      turn: latest?.turn ?? 0,
      ...(latest?.label === undefined ? {} : { label: latest.label }),
      unsettled: rowsOf(slot.keys.get(PENDING)).some((task) => task && task.completed !== true),
    };
  }

  // A chunk no index entry names is a checkpoint still being written: this page reads it,
  // the stored slot leaves it out until the index that names it is written.
  function body(slot) {
    const named = new Set((slot.keys.get(META)?.entries ?? []).flatMap((entry) => entry.keys ?? []));
    const keys = {};
    for (const [key, value] of slot.keys) if (!CHUNK.test(key) || named.has(key)) keys[key] = value;
    return { keys };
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
    const done = started.then(() => {}, (error) => { undo(); throw error; });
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
    active = { key: own.key, keys: new Map(Object.entries(stored?.keys ?? {})), conversation };
  }

  return { save: virtual, bind, store, idle: () => queue, active: () => active };
}
