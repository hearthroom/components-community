// Slot mode for the save layer. saves.mjs keeps working on its own keys (hg-meta, hg-0..5,
// hg-pending, hg-pending-1/-2) through a virtual save object; here those keys live inside one
// compressed stage key per game (slot-store). Each conversation resumes the slot bound to it;
// a conversation with no slot starts empty and takes a free key on its first write.
// Every write sends the whole slot. The stage call starts synchronously (encoding is sync),
// so the page-hide save is on its way before the page freezes.
import { expandValue, readHeader } from './slot-codec.mjs';
import { SLOT_KEYS, createSlotStore } from './slot-store.mjs';
import { LIVE_KEY, createLiveRecord, fingerprint } from './live-record.mjs';
import { canonical, clone } from './state.mjs';
import { CHANNEL_MARK } from './channel.mjs';

const META = 'hg-meta';
const PENDING = 'hg-pending';
const CHUNK = /^hg-[0-5]$/;
const PARKED = ['hg-pending-1', 'hg-pending-2'];

export function createSlotSaves(save, { game, onWrite, name, limits, max, storage, guard } = {}) {
  const live = createLiveRecord(save, { game, limits, storage, continues: (conversation, row) => continuesSlot(slotKeyOf(conversation), row) });
  const store = createSlotStore(save, { game, limits, max, guard, print: fingerprint, spare: { key: LIVE_KEY, free: live.ours, giveWay: live.giveWay } });
  // { key: stage key or null until the first write, keys: Map of logical key → value, conversation,
  //   claim: the key of a first write none of which has arrived yet ({ left: how many are on their way }),
  //   lost: a key whose first write failed, which may hold it all the same,
  //   recorded: the turn that only the live record holds, settled: the number of its outcome, if it has one }
  let active = null;
  let outcomes = 0;
  // Names this page in the records it writes.
  const page = Math.random().toString(36).slice(2);
  // The call of the newest record.
  let lastRecorded = null;
  let queue = Promise.resolve();

  function rowsOf(value) {
    if (!value || typeof value !== 'object') return [];
    return Array.isArray(value.journals) ? value.journals : [value];
  }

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
      // A slot written while its turn is on its way (a move of the player's own) names the record.
      ...(slot.recorded ? { live: `${page}:${slot.recorded}` } : {}),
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

  /** Whether a value of hg-pending holds a recorded call: its journal, at that call or past it. A
   * retry is the same turn from its first step again: the journal of the attempt before is not past it. */
  const holdsCall = (value, { task }) => rowsOf(value).some((journal) => journal && idOf(journal) === idOf(task) &&
    (journal.inFlight?.key === task.inFlight?.key || (journal.retryCount ?? 0) >= (task.retryCount ?? 0) &&
      (journal.completed === true || journal.offset > task.offset)));

  /** The one place that says a sent call's record has done its work: this write puts into the slot
   * the call itself (its journal), or what came of it (a checkpoint made since: `made` is the number
   * of outcomes there were), or retires a journal that already stood for it. A write of anything else,
   * and the removal of an older turn's journal, says nothing about the call: until something above is
   * stored, the record is all there is of it. */
  function standsFor(slot, key, value, before, row, made) {
    if (key === PENDING) return holdsCall(value === GONE ? null : value, row) ||
      rowsOf(before).some((journal) => journal?.inFlight?.key === row.task.inFlight?.key);
    if (slot.recorded !== idOf(row.task)) return holdsCall(slot.keys.get(PENDING), row) || row.page !== page && !continuesSlot(slot.key, row);
    return key === META && slot.settled > 0 && made >= slot.settled;
  }

  // Build the checkpoint in isolation. Neither a refused write nor a rate-limit
  // retry may expose an index whose chunks have not reached the store yet.
  function persist(owner, key, value, { made = 0, parts, tries = 0 } = {}) {
    // The first checkpoint is on its way: which slot the game has, and what is in it, is known after it.
    if (!owner.key && owner.writingKey) return queue.then(() => persist(owner, key, value, { made, parts, tries }));
    const slot = parts ? { ...owner, keys: new Map(owner.keys) } : owner;
    const pending = owner.keys.get(PENDING);
    if (parts) {
      for (const [name, chunk] of parts.chunks) slot.keys.set(name, chunk);
      const remaining = rowsOf(pending).filter((task) =>
        task.position?.conversation !== slot.conversation || !parts.covered(task));
      if (remaining.length) slot.keys.set(PENDING, packed(remaining));
      else slot.keys.delete(PENDING);
    }
    const had = slot.keys.has(key);
    const before = slot.keys.get(key);
    const { recorded, settled: over } = slot;
    // Taken now: a call recorded after this write is not part of it.
    const row = live.rows()[slot.conversation];
    const done = row && standsFor(slot, key, value, before, row, made) ? row : null;
    if (done && recorded === idOf(done.task)) { slot.recorded = null; slot.settled = 0; }
    // On a refused write only this key goes back, so a later write already under way keeps its change.
    const undo = () => {
      if (recorded && !slot.recorded) { slot.recorded = recorded; slot.settled = over; }
      if (value === GONE ? slot.keys.has(key) : slot.keys.get(key) !== value) return;
      if (had) slot.keys.set(key, before); else slot.keys.delete(key);
    };
    if (value === GONE) slot.keys.delete(key); else slot.keys.set(key, value);
    // A write that finds no slot fails below, without costing the record its place.
    if (live.ours() && (slot.key || store.freeKey(slot.conversation)) && store.measure(header(slot), body(slot)) > store.roomNow(slot.key)) {
      undo();
      return live.giveWay().then(() => persist(owner, key, value, { made, parts, tries }));
    }
    let started;
    let claim;
    let target;
    try {
      target = slot.key ?? store.freeKey(slot.conversation);
      if (!target) throw Object.assign(new Error('No free save slot'), { code: 'slots_full' });
      started = store.write(target, header(slot), body(slot));
      if (!slot.key) {
        slot.claim = { left: 0 };
        slot.claim.over = new Promise((done) => { slot.claim.end = done; });
      }
      slot.key = target;
      claim = slot.claim;
      if (claim) claim.left += 1;
      // The next live call must recognize both possible outcomes of the
      // first write before its receipt publishes the logical checkpoint.
      if (parts) owner.writingKey = target;
    } catch (error) {
      undo();
      return Promise.reject(error);
    }
    const stored = started.then((written) => {
      if (claim && owner.claim === claim) delete owner.claim;
      claim?.end();
      delete owner.lost;
      if (parts) {
        // A later call may already have a new record or journal. Only publish
        // the fields of this checkpoint, never the entire old copy.
        owner.key = slot.key;
        delete owner.writingKey;
        for (const [name, chunk] of parts.chunks) owner.keys.set(name, chunk);
        owner.keys.set(META, value);
        if (owner.keys.get(PENDING) === pending) {
          if (slot.keys.has(PENDING)) owner.keys.set(PENDING, slot.keys.get(PENDING));
          else owner.keys.delete(PENDING);
        }
        if (recorded && owner.recorded === recorded && owner.settled === over && !slot.recorded) {
          owner.recorded = null;
          owner.settled = 0;
        }
      }
      onWrite?.(written);
      void live.drop(slot.conversation, done);
    }, (error) => {
      if (parts) delete owner.writingKey;
      undo();
      if (!claim) throw error;
      claim.left -= 1;
      owner.lost = target;
      if (!claim.left) claim.end();
      const taken = error?.code === 'slot_conflict';
      const next = () => {
        // The page that took it plays this very conversation. In a slot beside it one chat would have two
        // games, so this one stays with that key and is refused there until the page reads it again.
        if (taken && slot.conversation != null && store.takenFor(target, slot.conversation)) {
          if (parts || owner.claim === claim) owner.key = target;
          if (owner.claim === claim) delete owner.claim;
          throw error;
        }
        // Nothing of this game is there: another page may take the key, so the next write looks for one
        // again. One refused because another page took it first says so for those behind it too.
        if ((taken || !claim.left) && owner.claim === claim) { owner.key = null; delete owner.claim; }
        // This page now reads what is stored there and finds the next free one.
        if (taken && tries < SLOT_KEYS.length) return persist(owner, key, value, { made, parts, tries: tries + 1 });
        throw error;
      };
      // While others of this page are still on their way there, it reads its own and not who has the slot.
      // They go on in the order they were sent, so the last of them stays the last.
      return taken && !parts ? claim.over.then(next) : next();
    });
    queue = stored.catch(() => {});
    return stored;
  }

  /** The journals of the game a new one replaced leave its slot, which this page no longer plays. If
   * it was read again meanwhile, it is played on and stays as it is. */
  async function retire(slot) {
    for (const key of [PENDING, ...PARKED]) {
      if (!slot?.key || (active !== slot && active?.key === slot.key)) return;
      if (slot.keys.has(key)) await persist(slot, key, GONE);
    }
  }

  const idOf = (task) => `${task.execution}:${task.turn}`;
  const slotKeyOf = (conversation) => (conversation === active?.conversation ? active.key
    : store.list().filter((row) => !row.legacy && row.conversation === conversation)
      .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0]?.key ?? null);

  // Whether a record continues the slot as it is stored now: the slot is the very one it was
  // written on, or an earlier one of the same page whose successors never arrived (the record's
  // journal starts from a whole state, so it needs none of them), or it names the record. Any other
  // write since (this page's settled turn, another tab's game) wins over the record.
  function continuesSlot(key, row) {
    const h = key && readHeader(save.get(key));
    const now = h && h.game === game ? fingerprint(save.get(key)) : null;
    return row.on === now || (Array.isArray(row.before) && row.before.includes(now)) ||
      (now !== null && h.live === `${row.page}:${idOf(row.task)}`);
  }

  /** Record the turn about to be sent, leaving the slot alone. When this returns the browser holds
   * it, and the write of hg-live is on its way (after one still under way); the promise is the
   * outcome of that write and never rejects. */
  async function recordTurn(task) {
    const slot = active;
    if (!slot) return;
    const target = slot.key ?? slot.writingKey;
    const on = target && save.get(target) !== undefined ? fingerprint(save.get(target)) : null;
    slot.recorded = idOf(task);
    slot.settled = 0;
    const before = live.rows()[slot.conversation];
    const { key } = task.inFlight;
    lastRecorded = key;
    const held = target ?? slot.lost;
    const other = held ? store.mayHold(held) : [];
    const row = { page, on, ...(other.length ? { before: other } : {}), task: clone(task), channel: slot.keys.get(CHANNEL_MARK) ?? null, at: Date.now() };
    const kept = live.keep(slot.conversation, row);
    const stored = live.put(slot.conversation, row);
    if (kept) return 'local';
    if (await stored) return 'stage';
    // What hg-live holds is then an earlier step of this turn, which no longer tells where it is.
    if (lastRecorded === key) slot.recorded = null;
    await live.drop(slot.conversation, before);
  }

  /** The recorded turn was not sent after all. */
  async function forgetTurn(task) {
    if (active?.recorded === idOf(task)) active.recorded = null;
    await live.drop(task.position.conversation, { task: { inFlight: { ...task.inFlight } } });
  }

  /** The recorded turn this conversation goes on with, or null. */
  function recordedTurn() {
    const row = active && live.rows()[active.conversation];
    return row && continuesSlot(active.key, row) ? row.task : null;
  }

  /** Go on with the recorded turn: from here it is a journal of this slot like any other, and the
   * next write of the slot stores it there. */
  function takeRecord() {
    const row = live.rows()[active.conversation];
    if (!row) return;
    const others = rowsOf(active.keys.get(PENDING)).filter((task) => task?.position?.conversation !== active.conversation);
    active.keys.set(PENDING, packed([...others, row.task]));
    if (row.channel) active.keys.set(CHANNEL_MARK, row.channel);
  }

  const virtual = {
    get: (key) => { save.keys(); return active?.keys.get(key); },
    keys: () => { save.keys(); return active ? [...active.keys.keys()] : []; },
    // A journal the save layer compressed to fit one plain key is kept plain inside the slot: the
    // slot is compressed as a whole, and reading its rows (unsettled, covered, shrink) needs them plain.
    set: (key, value, options) => (active
      ? persist(active, key, key === PENDING || PARKED.includes(key) ? expandValue(value) : value, options)
      : Promise.reject(unbound())),
    remove: (key, options) => {
      if (!active?.keys.has(key)) return Promise.resolve();
      return persist(active, key, GONE, options);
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

  // The conversation has a save that cannot be taken out. The slot of the conversation before is let
  // go all the same: a new game takes a slot of its own, and neither save is written over.
  function unreadable(conversation) {
    active = { key: null, keys: new Map(), conversation, unread: true };
    return false;
  }
  const letGo = () => { if (active?.key) unreadable(active.conversation); };

  /** The chat being played is not known: no slot is its own until it is. */
  function unbind() { active = null; }

  /** Switch to the slot this conversation plays in (or an empty one). false: it has one that cannot
   * be read. */
  function bind(conversation) {
    if (active && active.conversation === conversation && !active.unread) return true;
    let own;
    try {
      own = store.list().filter((row) => !row.legacy && row.conversation === conversation)
        .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0];
    } catch {
      return unreadable(conversation);
    }
    if (!own) { active = { key: null, keys: new Map(), conversation }; return true; }
    try {
      active = { key: own.key, keys: unpack(store.read(own.key).body), conversation, savedAt: Number.isFinite(own.savedAt) ? own.savedAt : null };
      return true;
    } catch {
      return unreadable(conversation);
    }
  }

  /** Whether any chat has a game of this card here. */
  function holdsAny() {
    try { return store.list().some((row) => !row.legacy) || Object.keys(live.rows()).length > 0; } catch { return true; }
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
    const copy = { key, keys: new Map([...active.keys].filter(([k]) => k !== PENDING && !PARKED.includes(k))),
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

  return { recordTurn, forgetTurn, recordedTurn, takeRecord,
    /** The recorded turn has its outcome: the next checkpoint stands for it. */
    turnSettled() { outcomes += 1; if (active) active.settled = outcomes; },
    /** How many turns have had their outcome: what a checkpoint made now holds. */
    outcomes: () => outcomes,
    save: virtual, bind, unbind, letGo, retire, holdsAny, store, idle: () => queue, active: () => active, savedGame, channelMark, copyTo, checkPlayable, canWrite: () => Boolean(active?.key) || (() => { try { return Boolean(store.freeKey()); } catch { return false; } })(), unsettled: () => unsettled(active) };
}
