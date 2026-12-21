// Card channel (sdk.channel, the conversation's shared event stream): AI seats whose history
// comes from the stream remember through the platform, not through the save. The game keeps
// recording events in its own state; this layer writes the ones not yet in the stream before
// each context call, and moves the stream with save slots so a seat's memory matches the save.
//
// How far the stream holds the game's events lives in the slot under MARK, beside the game
// rather than in its state: state changes only through commands, and the replay checks hash it.
// MARK = { seq, at?, token?, restore? }:
// - seq: the game's events up to this table seq are in the stream;
// - at: what the game held at seq when it was written (the outbox's id for it), handed back
//   to the outbox; when it says the state no longer holds that line (a new match, an
//   imported or otherwise replaced state) the stream starts over from the kept record;
// - token: in a saved copy, the stream checkpoint taken when it was saved;
// - restore: a stream move a load or a new game still owes (a token, or null for a new
//   stream), done before the next write so a reload in between still makes it.
// - expect: with restore, what the seats' lists end with once the move is made: 'empty' for a
//   new stream, or the seat anchors the saved copy recorded with its checkpoint (seats);
// - from: with restore, the game's seat anchors on the line the move leaves; a save written
//   between the move and the next write still names them, and is the game's own;
// - seats: in a saved copy, the seat anchors (the last entry of each seat) at its checkpoint;
// - moved: { conversation, seats: { [seat key]: [[from, to], ...] } }, the paid calls this
//   page's own moves left behind (request seqs from..to), so the paid-progress guard does
//   not take a save that still names one for progress the game would lose. A move that
//   brings a call back lists it again, and a listed call is never left behind.
// - landed: { expect, from }, the last move this page made: where it put the seats and the
//   game's anchors it left. The slot's saved game may still name those anchors until its
//   next write; they stand for where the move put the seats.
// MARK changes in memory and goes out with the slot's next write. The stream has no
// idempotency key: if the page dies after an append and before that write, the next call
// sends those events again (a seat reads a few lines twice); nothing is skipped.

export const CHANNEL_MARK = 'hg-channel';
const APPEND_MAX = 64;
const code = (error) => error?.code ?? error?.error;
const gOf = (row) => row?.commands?.at(-1)?.g ?? row?.machine?.g ?? row?.frame?.machine?.g ?? 0;

const anchorOf = (row) => (row && typeof row.key === 'string' && Number.isSafeInteger(row.seq) && row.seq >= 0
  ? { key: row.key, seq: row.seq, callId: typeof row.callId === 'string' ? row.callId : null } : null);
const anchorsOf = (rows) => (Array.isArray(rows) ? rows.map(anchorOf).filter(Boolean) : null);

function readMoved(value) {
  if (!value || typeof value.conversation !== 'string' || !value.seats || typeof value.seats !== 'object') return null;
  const seats = {};
  for (const [key, ranges] of Object.entries(value.seats)) {
    if (!Array.isArray(ranges)) continue;
    const kept = ranges.filter((r) => Array.isArray(r) && Number.isSafeInteger(r[0]) && Number.isSafeInteger(r[1]) && r[0] <= r[1]);
    if (kept.length) seats[key] = kept.map(([a, b]) => [a, b]);
  }
  return { conversation: value.conversation, seats };
}

function readMark(value) {
  const seq = Number.isSafeInteger(value?.seq) && value.seq >= 0 ? value.seq : 0;
  const token = typeof value?.token === 'string' ? value.token : null;
  const at = seq > 0 && typeof value?.at === 'string' ? { at: value.at } : {};
  const restore = value && Object.hasOwn(value, 'restore') && (value.restore === null || typeof value.restore === 'string')
    ? { restore: value.restore } : {};
  const expect = restore.restore === null || value?.expect === 'empty' ? 'empty' : anchorsOf(value?.expect);
  const seats = anchorsOf(value?.seats);
  const from = anchorsOf(value?.from);
  const moved = readMoved(value?.moved);
  const landed = readLanded(value?.landed);
  const owed = Object.hasOwn(restore, 'restore');
  return { seq, token, ...at, ...restore, ...(owed && expect ? { expect } : {}), ...(owed && from ? { from } : {}),
    ...(seats ? { seats } : {}), ...(moved ? { moved } : {}), ...(landed ? { landed } : {}) };
}

function readLanded(value) {
  const expect = value?.expect === 'empty' ? 'empty' : anchorsOf(value?.expect);
  const from = anchorsOf(value?.from);
  return expect && from ? { expect, from } : null;
}

// Request seqs as sorted, merged [from, to] ranges per seat.
function addSeqs(ranges = [], seqs) {
  const all = [...ranges.map((r) => [...r]), ...seqs.map((n) => [n, n])].sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const r of all) {
    const last = out.at(-1);
    if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]); else out.push(r);
  }
  return out;
}
function dropSeqs(ranges = [], seqs) {
  let out = ranges.map((r) => [...r]);
  for (const n of seqs) {
    out = out.flatMap(([a, b]) => (n < a || n > b ? [[a, b]] : [...(a < n ? [[a, n - 1]] : []), ...(n < b ? [[n + 1, b]] : [])]));
  }
  return out;
}

export function channelSystem(def, sdk, slots) {
  // { begin, finish } from the save layer: begin checks the game may move the stream and reads
  // the seats; finish reads them again and moves the game's seat anchors to the new line, or
  // refuses when the seats are not where the move puts them (the move then stays owed).
  let moveHooks = null;
  /** On only with a channel definition, save slots, and a host that has the stream. */
  function enabled() {
    if (!def.channel || typeof def.channel.outbox !== 'function' || !slots) return false;
    try {
      return Boolean(sdk.capabilities?.().channels && sdk.channel?.append && sdk.channel.restore);
    } catch {
      return false;
    }
  }

  function mark() {
    return readMark(slots?.active()?.keys.get(CHANNEL_MARK));
  }

  function setMark(next) {
    const active = def.channel ? slots?.active() : null;
    if (!active) return;
    const { seq, token, at, moved: _moved, landed: _landed, ...rest } = next;
    // What this conversation's moves left behind stays with its slot, whatever game it plays.
    const moved = Object.hasOwn(next, 'moved') ? next.moved : mark().moved;
    const landed = Object.hasOwn(next, 'landed') ? next.landed : mark().landed;
    const value = { seq, ...(seq > 0 && at ? { at } : {}), ...(token ? { token } : {}), ...rest,
      ...(moved ? { moved } : {}), ...(landed ? { landed } : {}) };
    if (landing) sinceLanding.add(value);
    active.keys.set(CHANNEL_MARK, value);
  }

  function leaving() {
    const anchors = anchorsOf(moveHooks?.seats?.() ?? null);
    return anchors ? { from: anchors } : {};
  }

  /** Whether a paid call (seat key, request seq) of this conversation was left behind by a move. */
  function leftBehind(conversation, key, seq) {
    const moved = mark().moved;
    if (!moved || moved.conversation !== conversation) return false;
    return (moved.seats[key] ?? []).some(([a, b]) => seq >= a && seq <= b);
  }

  /** Record the paid calls a move left behind, and the ones it lists again. */
  function recordMoved(conversation, left, listed) {
    const current = mark().moved;
    const seats = current?.conversation === conversation ? structuredClone(current.seats) : {};
    for (const [key, seqs] of Object.entries(listed)) if (seats[key]) seats[key] = dropSeqs(seats[key], seqs);
    for (const [key, seqs] of Object.entries(left)) seats[key] = addSeqs(seats[key], seqs);
    for (const key of Object.keys(seats)) if (!seats[key].length) delete seats[key];
    setMark({ ...mark(), moved: { conversation, seats } });
  }

  // One stream move at a time: two calls flushing together would both write the same events,
  // and a restore racing an append could put them on the wrong line.
  let queue = Promise.resolve();
  function serial(run) {
    const next = queue.then(run);
    queue = next.catch(() => {});
    return next;
  }

  /** Make the stream owe a move: a load restores the save's checkpoint, a new game starts empty.
   * seats: the saved game's seat anchors when its mark does not carry them (a save from
   * before they were recorded). */
  function owe(saved, seats = null) {
    if (!slots?.active()) return;
    const from = readMark(saved);
    // Without a checkpoint (a save from before the stream, or none) the stream starts over and
    // the game's kept record goes again from the start.
    const expect = from.seats ?? anchorsOf(seats);
    const left = leaving();
    setMark(from.token ? { seq: from.seq, at: from.at, restore: from.token, ...(expect ? { expect } : {}), ...left }
      : { seq: 0, restore: null, expect: 'empty', ...left });
  }

  // Counts this page's stream moves: a move changes which context entries are listed, so a
  // reader that kept entries from before must read them again (saves.mjs readContexts).
  let moved = 0;

  async function settleNow() {
    if (!enabled()) return;
    const current = mark();
    if (!Object.hasOwn(current, 'restore')) return;
    let { seq, at } = current;
    let expect = expectOf(current);
    // The game's anchors the move leaves (a 1.6.x mark does not name them: the game's own).
    const from = current.from ?? anchorsOf(moveHooks?.seats?.() ?? null) ?? [];
    // The move leaves the calls on the line the head is on: the game's own paid progress must
    // be all there is on it (begin refuses otherwise, and the move stays owed).
    const before = moveHooks ? await moveHooks.begin() : null;
    // The slot says the move is owed before it is made, so a reload in between makes it again
    // (a load or a new game already wrote it with the game it starts).
    if (stored !== slots.active()?.keys.get(CHANNEL_MARK)) await saveMark();
    moved += 1;
    try {
      await sdk.channel.restore(current.restore);
    } catch (error) {
      // A checkpoint this conversation cannot reach (another conversation's save, or one
      // pushed out by newer checkpoints): start a new stream and send the kept record again.
      if (code(error) !== 'CONTEXT_UNAVAILABLE' || current.restore === null) throw error;
      await sdk.channel.restore(null);
      seq = 0;
      expect = 'empty';
    } finally {
      moved += 1;
    }
    // Until the seats are read on the new line the move stays owed: a reload in between makes
    // it again, which ends on the same line.
    if (moveHooks) await moveHooks.finish(before, expect);
    landing = true;
    sinceLanding = new WeakSet();
    setMark({ seq, at, landed: { expect, from } });
    // No call goes out on the new line until the slot no longer owes the move: a reload that
    // still found it owed would make it again and drop that call. ready() writes it first.
    try { await saveMark(); } catch { /* ready() writes it before the next call */ }
  }

  // The mark the slot's last write stored (by identity: setMark always makes a new one).
  let stored = null;
  // A move this page made that no slot write has stored yet: the marks set since it.
  let landing = false;
  let sinceLanding = new WeakSet();
  // Writes the slot with the stream mark in it. Throws when it is not stored. Inside a turn the
  // turn writes its journal (flush's persist); otherwise the save layer writes what it must.
  let writer = null;
  async function saveMark() {
    if (!slots?.active()?.key) return;
    if (writer) await writer();
    else if (moveHooks?.persist) await moveHooks.persist();
  }

  // Settles an owed move, and stores the mark when a move this page made is not stored yet:
  // nothing is sent on the stream (append, or a seat call after) before that.
  async function ready() {
    await settleNow();
    if (landing) await saveMark();
  }

  const expectOf = (current) => current.expect ?? legacyExpect(current.restore);
  const legacyMemo = new Map();

  // A move owed by a save written before 1.7.0 names its checkpoint only: where the seats end
  // is read from the saved copy that holds that checkpoint (its newest position).
  function legacyExpect(token) {
    if (token === null) return 'empty';
    if (typeof token !== 'string' || !slots?.store?.list) return null;
    if (!legacyMemo.has(token)) legacyMemo.set(token, readLegacyExpect(token));
    return legacyMemo.get(token);
  }
  function readLegacyExpect(token) {
    try {
      for (const row of slots.store.list()) {
        if (row.key === slots.active()?.key || row.legacy || row.newer) continue;
        const copy = readMark(slots.channelMark(row.key));
        if (copy.token !== token) continue;
        if (copy.seats) return copy.seats;
        const saved = slots.savedGame(row.key);
        const newest = [saved.record, ...saved.tasks].filter((r) => Array.isArray(r?.position?.contexts))
          .sort((a, b) => gOf(b) - gOf(a))[0];
        return anchorsOf(newest?.position.contexts ?? null);
      }
    } catch { /* unreadable: the move is refused, as before */ }
    return null;
  }

  /** Make the stream move a load or a new game owes. */
  function settle() {
    return enabled() ? serial(settleNow) : Promise.resolve();
  }

  /** Write the game's events the stream does not hold yet. Before every context call.
   * persist: how a running turn writes the slot (its journal), for a move made here. */
  function flush(state, { persist } = {}) {
    if (!enabled()) return Promise.resolve();
    return serial(async () => {
      writer = persist ?? null;
      try { await flushNow(state); } finally { writer = null; }
    });
  }

  async function flushNow(state) {
    {
      await ready();
      let { seq, at } = mark();
      let out = def.channel.outbox(state, seq, at);
      if (!out) return;
      if (out.through < seq || out.stale === true) {
        // The stream holds another line than the game now has (a new match, a replaced
        // state): start the stream over from the game's kept record.
        setMark({ seq: 0, restore: null, expect: 'empty', ...leaving() });
        await ready();
        seq = 0;
        out = def.channel.outbox(state, 0);
      }
      for (let i = 0; i < out.events.length; i += APPEND_MAX) {
        const end = Math.min(i + APPEND_MAX, out.events.length);
        await sdk.channel.append(out.events.slice(i, end));
        setMark({ seq: out.seqs[end - 1], at: out.ids?.[end - 1] });
      }
      setMark({ seq: out.through, at: out.tail });
    }
  }

  /** The checkpoint a saved copy carries; null when the stream is off. */
  function checkpoint() {
    if (!enabled()) return Promise.resolve(null);
    return serial(async () => {
      await ready();
      const { token } = await sdk.channel.checkpoint();
      if (typeof token !== 'string') return null;
      const { seq, at } = mark();
      // Read from the seats' lists after the pin, so calls the game made outside its turns
      // (game.ai.call, narration) are counted: loading the copy brings the seats back here.
      const seats = anchorsOf(moveHooks?.seatsNow ? await moveHooks.seatsNow() : null);
      return { seq, ...(at ? { at } : {}), token, ...(seats ? { seats } : {}) };
    });
  }

  /** Drop a checkpoint no save points at any more. Best effort: a token of another
   * conversation, or one already gone, is left for the platform's own cleanup. */
  async function unpin(value) {
    const { token } = readMark(value);
    if (!token || !enabled() || !sdk.channel.unpin) return;
    try { await sdk.channel.unpin(token); } catch { /* not ours to drop, or already gone */ }
  }

  /** Whether a refusal of this run means the seat's stream no longer fits the model: the
   * platform refuses a stream seat whose history is past its budget with LIMIT_REACHED. */
  function full(error, state) {
    return error === 'LIMIT_REACHED' && hears(state);
  }

  /** Whether this state's seats hear the stream: the host has it and the game records into it
   * (a game saved before it did, such as an older table, keeps its old input). */
  function hears(state) {
    if (!enabled()) return false;
    try { return def.channel.outbox(state, 0) !== null; } catch { return false; }
  }

  return { enabled, hears, mark, owe, settle, flush, checkpoint, unpin, full, moves: () => moved,
    bindMoves(hooks) { moveHooks = hooks; }, leftBehind, recordMoved,
    written(value) {
      if (value === undefined) return;
      stored = value;
      if (landing && sinceLanding.has(value)) landing = false;
    },
    /** The last move this page made: where it put the seats and the anchors it left. */
    landed() { return enabled() ? mark().landed ?? null : null; },
    /** The move the stream still owes and where it puts the seats, or null. */
    owed() {
      if (!enabled()) return null;
      const current = mark();
      return Object.hasOwn(current, 'restore')
        ? { restore: current.restore, expect: expectOf(current), from: current.from ?? null } : null;
    } };
}
