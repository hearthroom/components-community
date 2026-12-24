// Card channel (sdk.channel, the conversation's shared event stream): AI seats whose history
// comes from the stream remember through the platform, not through the save. The game keeps
// recording events in its own state; this layer writes the ones not yet in the stream before
// each context call, and moves the stream with save slots so a seat's memory matches the save.
//
// How far the stream holds the game's events lives in the slot under MARK, beside the game
// rather than in its state: state changes only through commands, and the replay checks hash it.
// MARK = { seq, at?, token?, restore?, left?, gaps? }:
// - seq: the game's events up to this table seq are in the stream;
// - at: what the game held at seq when it was written (the outbox's id for it), handed back
//   to the outbox; when it says the state no longer holds that line (a new match, an
//   imported or otherwise replaced state) the stream starts over from the kept record;
// - token: in a saved copy, the stream checkpoint taken when it was saved;
// - restore: a stream move a load or a new game still owes (a token, or null for a new
//   stream), done before the next write so a reload in between still makes it;
// - left: { [seat]: [kept, last] }, the calls this game's own move left behind: the platform
//   lists only the calls on the line it moved to, and the listing read right after the move
//   went no further than `kept` of the `last` calls the seat had made. One of these that is
//   not listed is as the game made it; any other is checked as ever, and one that goes means
//   another page has moved the stream. Only that reading says so: without it nothing is
//   excused, and a page opened on a mark that still owes its move, or on one written before
//   1.9.1 (no `left`), reads the listing first, as its game may have moved the stream already;
// - gaps: { [seat]: [[from, to], ...] }, the calls left behind that are older than `kept`: the
//   line moved to may hold newer calls than the one left. Apart from `left`, whose two numbers
//   1.9.1 to 1.9.15 read; they drop this field when they write the mark. A mark that has `left`
//   and no `gaps` is one of theirs: the listing is read once for its gaps, and only for calls
//   older than one that is listed and known to the save. Calls missing after that stay noticed.
// MARK changes in memory and goes out with the slot's next write. The stream has no
// idempotency key: if the page dies after an append and before that write, the next call
// sends those events again (a seat reads a few lines twice); nothing is skipped.

export const CHANNEL_MARK = 'hg-channel';
const APPEND_MAX = 64;
const code = (error) => error?.code ?? error?.error;

function readMark(value) {
  const seq = Number.isSafeInteger(value?.seq) && value.seq >= 0 ? value.seq : 0;
  const token = typeof value?.token === 'string' ? value.token : null;
  const at = seq > 0 && typeof value?.at === 'string' ? { at: value.at } : {};
  const restore = value && Object.hasOwn(value, 'restore') && (value.restore === null || typeof value.restore === 'string')
    ? { restore: value.restore } : {};
  const left = value?.left && typeof value.left === 'object' ? { left: value.left } : {};
  const gaps = value?.gaps && typeof value.gaps === 'object' ? { gaps: value.gaps } : {};
  return { seq, token, ...at, ...restore, ...left, ...gaps };
}

/** The runs of calls before `kept` that are not in the listing. */
function gapsBefore(kept, listed) {
  const runs = [];
  let next = 1;
  for (const seq of [...new Set(listed)].sort((a, b) => a - b)) {
    if (seq > kept) break;
    if (seq > next) runs.push([next, seq - 1]);
    next = seq + 1;
  }
  return runs;
}

/** seats({ saved }): the number of each seat's last call this page knows of, { [seat]: seq }; saved:
 * only the calls the game being played names itself.
 * listing(): the calls the platform lists now, { [seat]: [seq] }; rejects if they cannot be read.
 * epoch(): changes when another game or conversation is played. */
export function channelSystem(def, sdk, slots, { seats = () => ({}), listing = async () => ({}), epoch = () => 0 } = {}) {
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

  const written = () => slots?.active()?.keys.get(CHANNEL_MARK);

  function setMark(next) {
    const active = def.channel ? slots?.active() : null;
    if (!active) return;
    // What a move left behind stays on record until the next one. A mark from before `left`
    // stays without it until the listing has been read, and so does one from before `gaps`.
    const { seq, token, at, left = written() ? mark().left : {}, gaps = written() ? mark().gaps : {}, ...rest } = next;
    active.keys.set(CHANNEL_MARK, { seq, ...(seq > 0 && at ? { at } : {}), ...(token ? { token } : {}), ...rest, ...(left ? { left } : {}), ...(gaps ? { gaps } : {}) });
  }

  // One stream move at a time: two calls flushing together would both write the same events,
  // and a restore racing an append could put them on the wrong line.
  let queue = Promise.resolve();
  /** Work belongs to the game that asked for it. Stop does not wait for the stream, so a save can
   * be loaded, a new game started or another conversation opened while it answers: mine() throws
   * from then on, and neither that game's stream nor its mark is touched. Call it after each wait. */
  function serial(run) {
    const [asked, conversation] = [epoch(), slots.active()?.conversation];
    const mine = () => {
      if (epoch() !== asked || slots.active()?.conversation !== conversation) {
        throw Object.assign(new Error('Conversation changed'), { code: 'conversation_changed' });
      }
    };
    const next = queue.then(() => { mine(); return run(mine); });
    queue = next.catch(() => {});
    return next;
  }

  // While the listing is being read around a move, which calls it leaves behind is not known yet.
  let reading = null;
  /** Make a move, if any, and put on record what the listing no longer has right after it.
   * gapsOnly: the move was made and noted by a version that did not look for gaps. */
  async function readAround(mine, move = null, tries = 1, gapsOnly = false) {
    const { conversation } = slots.active();
    const last = seats({ saved: gapsOnly });
    for (const [seat, [, seq]] of Object.entries(mark().left ?? {})) if (seq > (last[seat] ?? 0)) last[seat] = seq;
    reading = { conversation, last, gapsOnly };
    try {
      let failure = null;
      if (move) {
        moved += 1;
        try { await move(); } catch (error) { failure = error; } finally { moved += 1; }
        // Refused, the stream is where it was. Lost on the way, it may have moved.
        if (code(failure) === 'BUSY') throw failure;
        mine();
      }
      let listed = null;
      for (let i = 1; !listed; i++) {
        try { listed = await listing(conversation); } catch (error) {
          mine();
          if (i >= tries) throw failure ?? error;
          await new Promise((resolve) => setTimeout(resolve, 1000 * i));
          mine();
        }
      }
      mine();
      const left = {};
      const gaps = {};
      for (const [seat, seq] of Object.entries(last)) {
        const kept = Math.max(0, ...(listed[seat] ?? []).filter((n) => n <= seq));
        if (kept < seq) left[seat] = [kept, seq];
        const runs = gapsBefore(kept, listed[seat] ?? []);
        if (runs.length) gaps[seat] = runs;
      }
      setMark({ ...mark(), ...(gapsOnly ? {} : { left }), gaps });
      if (failure) throw failure;
    } finally {
      reading = null;
    }
  }

  /** Make the stream owe a move: a load restores the save's checkpoint, a new game starts empty. */
  function owe(saved) {
    if (!slots?.active()) return;
    const from = readMark(saved);
    // Without a checkpoint (a save from before the stream, or none) the stream starts over and
    // the game's kept record goes again from the start.
    setMark({ ...(from.token ? { seq: from.seq, at: from.at, restore: from.token } : { seq: 0, restore: null }) });
  }

  // Counts this page's stream moves: a move changes which context entries are listed, so a
  // reader that kept entries from before must read them again (saves.mjs readContexts).
  let moved = 0;

  async function settleNow(mine, tries) {
    if (!enabled() || !Object.hasOwn(mark(), 'restore')) return;
    const { restore } = mark();
    let { seq, at } = mark();
    await readAround(mine, async () => {
      try {
        await sdk.channel.restore(restore);
      } catch (error) {
        // A checkpoint this conversation cannot reach (another conversation's save, or one
        // pushed out by newer checkpoints): start a new stream and send the kept record again.
        if (code(error) !== 'CONTEXT_UNAVAILABLE' || restore === null) throw error;
        mine();
        await sdk.channel.restore(null);
        seq = 0;
      }
    }, tries);
    setMark({ seq, at });
  }

  /** Whether the game may have moved its stream without the listing having been read since. */
  const unread = () => enabled() && Boolean(written()) && (Object.hasOwn(mark(), 'restore') || !mark().left || !mark().gaps);

  /** A page that has just been opened reads the listing if its game may have moved the stream. */
  function reread() {
    return unread() ? serial(async (mine) => {
      if (!unread()) return;
      const { left, restore } = mark();
      await readAround(mine, null, 1, Boolean(left) && restore === undefined);
    }) : Promise.resolve();
  }

  /** Whether a move of this game left this seat's call behind. listed: the seat's calls now. */
  function leftBehind(seat, seq, listed = []) {
    if (!enabled()) return false;
    const { left, gaps } = mark();
    const [kept, last] = left?.[seat] ?? [0, 0];
    if (seq > kept && seq <= last) return true;
    if (gaps?.[seat]?.some(([from, to]) => seq >= from && seq <= to)) return true;
    if (!reading || reading.conversation !== slots.active()?.conversation) return false;
    const known = reading.last[seat] ?? 0;
    return seq <= known && (!reading.gapsOnly || listed.some((n) => n > seq && n <= known));
  }

  /** Make the stream move a load or a new game owes. */
  function settle() {
    return enabled() ? serial((mine) => settleNow(mine)) : Promise.resolve();
  }

  /** Write the game's events the stream does not hold yet. Before every context call. */
  function flush(state) {
    if (!enabled()) return Promise.resolve();
    // The turn has just checked the record: a listing that cannot be read is asked for again.
    return serial(async (mine) => {
      await settleNow(mine, 3);
      let { seq, at } = mark();
      let out = def.channel.outbox(state, seq, at);
      if (!out) return;
      if (out.through < seq || out.stale === true) {
        // The stream holds another line than the game now has (a new match, a replaced
        // state): start the stream over from the game's kept record.
        setMark({ seq: 0, restore: null });
        await settleNow(mine, 3);
        seq = 0;
        out = def.channel.outbox(state, 0);
      }
      for (let i = 0; i < out.events.length; i += APPEND_MAX) {
        const end = Math.min(i + APPEND_MAX, out.events.length);
        await sdk.channel.append(out.events.slice(i, end));
        mine();
        setMark({ seq: out.seqs[end - 1], at: out.ids?.[end - 1] });
      }
      setMark({ seq: out.through, at: out.tail });
    });
  }

  /** The checkpoint a saved copy carries; null when the stream is off. */
  function checkpoint() {
    if (!enabled()) return Promise.resolve(null);
    return serial(async (mine) => {
      // A new game that has not written to the stream: its copy has nothing there to come back to,
      // and the line before it is left only by its first AI call.
      if (mark().restore === null) return null;
      await settleNow(mine);
      const { token } = await sdk.channel.checkpoint();
      mine();
      if (typeof token !== 'string') return null;
      const { seq, at } = mark();
      return { seq, ...(at ? { at } : {}), token };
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

  return { enabled, hears, mark, leftBehind, owe, settle, reread, idle: () => queue, flush, checkpoint, unpin, full, moves: () => moved };
}
