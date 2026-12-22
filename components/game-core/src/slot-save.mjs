// Slot mode for the save layer. saves.mjs keeps working on its own keys (hg-meta, hg-0..5,
// hg-pending, hg-pending-1/-2) through a virtual save object; here those keys live inside one
// compressed stage key per game (slot-store). Each conversation resumes the slot bound to it;
// a conversation with no slot starts empty and takes a free key on its first write.
// Every write sends the whole slot. The stage call starts synchronously (encoding is sync),
// so the page-hide save is on its way before the page freezes.
import { expandValue, readHeader } from './slot-codec.mjs';
import { createSlotStore } from './slot-store.mjs';
import { LIVE_KEY, createLiveRecord, fingerprint } from './live-record.mjs';
import { turnError } from './errors.mjs';
import { canonical, clone } from './state.mjs';
import { CHANNEL_MARK } from './channel.mjs';

const META = 'hg-meta';
const PENDING = 'hg-pending';
const CHUNK = /^hg-[0-5]$/;
const PARKED = ['hg-pending-1', 'hg-pending-2'];
// Inside a slot: what the player gave up, when no key was free to note it in.
const LEAVE = 'hg-leave';

export function createSlotSaves(save, { game, onWrite, name, limits } = {}) {
  const live = createLiveRecord(save, { game, limits });
  const store = createSlotStore(save, { game, limits, spare: { key: LIVE_KEY, free: live.spare } });
  // { key: stage key or null until the first write, keys: Map of logical key → value, conversation,
  //   recorded: the turn whose journal is in the live record rather than in the slot,
  //   lastDone: when that turn was taken from the record after a reload, the completed journal it
  //   stands before here, still written until a checkpoint covers it }
  let active = null;
  // Names this page in the records it writes.
  const page = Math.random().toString(36).slice(2);
  let hiddenSinceOpen = false;
  let queue = Promise.resolve();

  function rowsOf(value) {
    if (!value || typeof value !== 'object') return [];
    return Array.isArray(value.journals) ? value.journals : [value];
  }

  const isLive = (task) => Boolean(task) && task.completed !== true;
  const idOf = (task) => `${task?.execution}:${task?.turn}`;
  const isRecorded = (slot, task) => isLive(task) && slot.recorded === idOf(task);
  const ownTurn = (slot, task) => task?.position?.conversation === slot.conversation;

  function header(slot) {
    const entries = slot.keys.get(META)?.entries ?? [];
    const latest = entries.at(-1);
    // A copy keeps the name it was saved with; the game being played is named now.
    const label = slot.label ?? name?.() ?? latest?.label;
    return {
      // Only the slot a conversation is playing is bound to it; a saved copy keeps where it
      // came from for the list (origin) and is bound to nothing.
      conversation: slot.conversation ?? null,
      ...(slot.origin ? { origin: slot.origin } : {}),
      turn: latest?.turn ?? 0,
      ...(label === undefined ? {} : { label }),
      // The record this slot belongs with, for a slot written while its turn is on its way.
      ...(slot.recorded ? { live: `${page}:${slot.recorded}` } : {}),
      unsettled: rowsOf(slot.keys.get(PENDING)).some((task) => isLive(task) && !isRecorded(slot, task)),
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
        let rows = rowsOf(value);
        if (key === PENDING) {
          // The turn on its way is in the record; the settled turn before it stays in the slot.
          if (slot.recorded && slot.lastDone && !rows.some((task) => task?.completed === true && ownTurn(slot, task))) rows = [...rows, slot.lastDone];
          rows = rows.filter((task) => !covered(task) && !isRecorded(slot, task));
        }
        rows = rows.map(shrink);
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
    // The checkpoint index written after the recorded turn has settled holds that turn.
    const { recorded, lastDone } = slot;
    const covers = key === META && value !== GONE && Boolean(recorded) && slot.settled === recorded;
    if (covers) Object.assign(slot, { recorded: null, lastDone: null });
    const undo = () => {
      if (covers && slot.recorded === null) Object.assign(slot, { recorded, lastDone });
      if (value === GONE ? slot.keys.has(key) : slot.keys.get(key) !== value) return;
      if (had) slot.keys.set(key, before); else slot.keys.delete(key);
    };
    if (value === GONE) slot.keys.delete(key); else slot.keys.set(key, value);
    // A slot that does not fit beside the record takes the record's bytes, not its key.
    if (live.canShrink() && store.measure(header(slot), body(slot)) > store.roomNow(slot.key)) {
      undo();
      return Promise.resolve(live.shrink()).then(() => persist(slot, key, value));
    }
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
    const done = started.then((written) => {
      onWrite?.(written);
      return covers ? dropRow(slot) : live.reserve();
    }, (error) => { undo(); throw error; });
    queue = done.catch(() => {});
    return done;
  }

  // Whether a record continues the slot as it is stored now: the slot is the very one it was
  // written on, or names it. Any other write since (this page's settled turn, another tab's
  // game) wins over the record.
  function continuesSlot(key, row) {
    const h = key && readHeader(save.get(key));
    if (!h || h.game !== game) return row.on === null;
    return row.on === fingerprint(save.get(key)) || h.live === `${row.page}:${idOf(row.task)}`;
  }
  const slotKeyOf = (conversation) => (conversation === active?.conversation ? active.key
    : store.list().filter((row) => !row.legacy && row.conversation === conversation)
      .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0]?.key ?? null);

  /** The slot holds the recorded turn now; until it was written, the record was all there is. */
  async function dropRow(slot) {
    if (live.rows()[slot.conversation]) await live.setRow(slot.conversation, null, () => true).catch(() => {});
  }

  const doneOf = (slot) => rowsOf(slot.keys.get(PENDING)).find((row) => row?.completed === true && ownTurn(slot, row)) ?? null;

  /** Record the turn about to be sent, leaving the slot alone. Rejects with 'no_record'. */
  async function recordTurn(slot, task) {
    const before = slot.recorded;
    const on = slot.key && save.get(slot.key) !== undefined ? fingerprint(save.get(slot.key)) : null;
    try {
      if (!live.canWrite()) throw turnError('save_unavailable', 'No key for the record');
      await live.setRow(slot.conversation, { page, on, task, channel: slot.keys.get(CHANNEL_MARK) ?? null, at: Date.now() },
        (conversation, row) => continuesSlot(slotKeyOf(conversation), row));
    } catch (error) {
      slot.recorded = before;
      throw Object.assign(new Error('The record of this turn was not written'), { code: 'no_record', cause: error });
    }
    // This page's copy of the slot keeps the journals it had: it stands for what is stored there.
    slot.recorded = idOf(task);
  }

  /** The journal of the turn being played goes to the slot; before a call without a cap
   * (recordOnly) it goes to the record instead, and the slot is left alone. */
  async function setPending(slot, value) {
    const task = slot.strict ? rowsOf(value).find((row) => isLive(row) && ownTurn(slot, row)) : null;
    if (task) return recordTurn(slot, task);
    const { recorded, lastDone } = slot;
    slot.recorded = null;
    slot.lastDone = null;
    try {
      if (value !== undefined) await persist(slot, PENDING, value);
      else if (slot.keys.has(PENDING)) await persist(slot, PENDING, GONE);
    } catch (error) {
      if (slot.recorded === null) Object.assign(slot, { recorded, lastDone });
      throw error;
    }
    await dropRow(slot);
    return undefined;
  }

  const virtual = {
    get: (key) => { save.keys(); return active?.keys.get(key); },
    keys: () => { save.keys(); return active ? [...active.keys.keys()] : []; },
    // A journal the save layer compressed to fit one plain key is kept plain inside the slot: the
    // slot is compressed as a whole, and reading its rows (unsettled, covered, shrink) needs them plain.
    set: (key, value) => {
      if (!active) return Promise.reject(unbound());
      if (key === PENDING) return setPending(active, expandValue(value));
      return persist(active, key, PARKED.includes(key) ? expandValue(value) : value);
    },
    remove: (key) => {
      if (key === PENDING && active) return setPending(active, undefined);
      if (!active?.keys.has(key)) return Promise.resolve();
      return persist(active, key, GONE);
    },
    // What the slot would store with key set to value (undefined: removed), encoded as written:
    // the save layer's budget, so a turn is refused before it is sent rather than after.
    measure: (key, value) => {
      const keys = new Map(active?.keys ?? []);
      const plain = key === PENDING || PARKED.includes(key) ? expandValue(value) : value;
      if (plain === undefined) keys.delete(key); else keys.set(key, plain);
      const slot = { ...(active ?? { key: null, conversation: null }), keys };
      return store.measure(header(slot), body(slot));
    },
    // The most the slot may store, measured as measure() measures: the save layer's budget.
    room: () => store.room(active?.key ?? null),
  };

  /** Switch to the slot this conversation plays in (or an empty one). */
  function bind(conversation) {
    if (active && active.conversation === conversation) return;
    const own = store.list().filter((row) => !row.legacy && row.conversation === conversation)
      .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0];
    if (!own) { active = { key: null, keys: new Map(), conversation }; return; }
    const { body: stored } = store.read(own.key);
    active = { key: own.key, keys: unpack(stored), conversation, savedAt: Number.isFinite(own.savedAt) ? own.savedAt : null };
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

  /** What a slot holds of its game: the newest checkpoint record (or null), that checkpoint's
   * id, and the completed journals of turns played since, which may not be checkpointed yet. */
  function savedGame(key) {
    const keys = keysOf(key);
    const entry = keys.get(META)?.entries?.at(-1);
    const chunks = entry?.keys?.map((k) => keys.get(k));
    let record = null;
    if (chunks?.length && chunks.every((chunk) => typeof chunk === 'string')) {
      try { record = JSON.parse(chunks.join('')); } catch { record = null; }
    }
    const tasks = rowsOf(keys.get(PENDING)).filter((task) => task && task.completed === true && Array.isArray(task.commands));
    return { record, slot: entry?.slot ?? null, tasks, channel: clone(keys.get(CHANNEL_MARK) ?? null) };
  }

  /** The card-stream mark a slot holds (its checkpoint, for a saved copy), or null. */
  function channelMark(key) {
    try {
      if (save.get(key) === undefined) return null;
      return clone(keysOf(key).get(CHANNEL_MARK) ?? null);
    } catch {
      return null;
    }
  }

  /** Copy the game this conversation plays into another key, as a copy bound to nothing. */
  async function copyTo(key, { label, overwrite = false, keys: replace = {} } = {}) {
    if (!active?.key) throw slotError('save_unavailable', 'Nothing is saved yet');
    if (key === active.key) throw slotError('invalid_plan', 'Choose another slot to save into');
    if (unsettled(active)) throw slotError('slot_busy', 'This game has a turn that has not settled');
    const exists = save.get(key) !== undefined;
    if (exists) {
      if (!overwrite) throw slotError('slot_conflict', 'This slot already holds a game');
      store.read(key);
    }
    const copy = { key, keys: new Map([...active.keys].filter(([k]) => k !== PENDING && k !== LEAVE && !PARKED.includes(k))),
      conversation: null, origin: active.conversation };
    // Keys the copy holds differently from the game being played; null leaves one out.
    for (const [k, value] of Object.entries(replace)) {
      if (value === null || value === undefined) copy.keys.delete(k); else copy.keys.set(k, clone(value));
    }
    const named = label ?? name?.();
    if (named !== undefined) copy.label = String(named).slice(0, 100);
    await queue;
    await store.write(key, header(copy), body(copy), { overwrite: exists });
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

  /** The recorded turn this conversation goes on with, or null. */
  function recordedTurn() {
    const row = active && live.rows()[active.conversation];
    return row && continuesSlot(active.key, row) ? row.task : null;
  }

  /** Go on with the recorded turn: from here it is this page's journal. */
  function takeRecord() {
    const row = live.rows()[active.conversation];
    if (!row) return;
    const others = rowsOf(active.keys.get(PENDING)).filter((task) => !ownTurn(active, task));
    active.lastDone = doneOf(active);
    active.keys.set(PENDING, packed([...others, row.task]));
    active.recorded = idOf(row.task);
    if (row.channel) active.keys.set(CHANNEL_MARK, row.channel);
  }

  /** The calls the player gave up in this conversation ({ upTo }), or null. */
  const leaveMark = () => (active ? live.leaves()[active.conversation] ?? active.keys.get(LEAVE) ?? null : null);

  const callOf = (task) => task?.inFlight?.key ?? task?.inFlight?.userId ?? idOf(task);
  const liveTask = () => rowsOf(active.keys.get(PENDING)).find((task) => isLive(task) && ownTurn(active, task)) ?? null;

  /** Drop the unsettled turn from this page's copy of the slot; the next write stores that.
   * Returns { task, undo }, or null when there is none. */
  function dropUnsettled() {
    const task = liveTask();
    if (!task) return null;
    const { recorded, lastDone } = active;
    const before = active.keys.get(PENDING);
    const rest = rowsOf(before).filter((row) => row !== task);
    if (lastDone) rest.push(lastDone);
    if (rest.length) active.keys.set(PENDING, packed(rest)); else active.keys.delete(PENDING);
    active.recorded = null;
    active.lastDone = null;
    const slot = active;
    return { task: clone(task), undo() { slot.keys.set(PENDING, before); Object.assign(slot, { recorded, lastDone }); } };
  }

  /** Note what the player gives up; the page is reloaded after this. `call` names the unsettled
   * turn given up with it, if any. */
  async function noteLeave(upTo) {
    const task = liveTask();
    const mark = { upTo, ...(task ? { call: callOf(task) } : {}) };
    if (live.canWrite()) {
      await live.setLeave(active.conversation, mark);
      dropUnsettled();
      return;
    }
    // No key to note it in: the game's own slot carries the mark. That writes the slot as this
    // page read it, so only a page in front of the player ever since may do it.
    if (hiddenSinceOpen) throw turnError('reload_first', 'Reload the page, then give the turn up again');
    const dropped = dropUnsettled();
    try {
      await persist(active, LEAVE, mark);
    } catch (error) {
      dropped?.undo();
      throw error;
    }
  }

  /** Forget the mark. With `write: false` the slot's own copy goes with the next write of it. */
  async function clearLeave({ write = true } = {}) {
    if (active.keys.has(LEAVE)) {
      if (write) await persist(active, LEAVE, GONE); else active.keys.delete(LEAVE);
    }
    if (write && live.leaves()[active.conversation]) await live.setLeave(active.conversation, null);
  }

  /** The page is being hidden or closed. Starts synchronously. */
  function pageHidden({ putBack }) {
    hiddenSinceOpen = true;
    if (putBack && active?.recorded) live.putBack();
  }

  return { save: virtual, bind, store, idle: () => queue, active: () => active, savedGame, channelMark, copyTo, checkPlayable,
    recordedTurn, takeRecord, leaveMark, noteLeave, clearLeave, pageHidden, dropUnsettled,
    /** The recorded turn has its outcome: the next checkpoint or journal stands for it. */
    turnSettled() { if (active) active.settled = active.recorded; },
    /** The unsettled turn of this conversation, as a give-up names it, or null. */
    unsettledCall: () => { const task = active && liveTask(); return task ? callOf(task) : null; },
    canRecord: () => Boolean(active) && live.canWrite(),
    /** Run fn with the journal of a turn on its way going to the record or nowhere. */
    async recordOnly(fn) {
      const slot = active;
      slot.strict = true;
      try { return await fn(); } finally { slot.strict = false; }
    },
    canWrite: () => Boolean(active?.key) || (() => { try { return Boolean(store.freeKey()); } catch { return false; } })(), unsettled: () => unsettled(active) };
}
