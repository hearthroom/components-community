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
  return { seq, token, ...at, ...restore };
}

export function channelSystem(def, sdk, slots) {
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
    const { seq, token, at, ...rest } = next;
    active.keys.set(CHANNEL_MARK, { seq, ...(seq > 0 && at ? { at } : {}), ...(token ? { token } : {}), ...rest });
  }

  // One stream move at a time: two calls flushing together would both write the same events,
  // and a restore racing an append could put them on the wrong line.
  let queue = Promise.resolve();
  // A load or a new game can come while a stream write is waiting on the network (a plan does
  // not hold the turn lock). The write then stops before it marks anything: the move it owes
  // takes the stream back past what it wrote.
  let moves = 0;
  // The slot is told by its keys: a switch to another slot (a load, another conversation)
  // brings another set.
  const slotKeys = () => slots?.active()?.keys;
  function guard(slot, start) {
    if (moves !== start || slotKeys() !== slot) {
      throw Object.assign(new Error('The game changed while its lines were written'), { code: 'conversation_changed' });
    }
  }
  function serial(run) {
    const next = queue.then(run);
    queue = next.catch(() => {});
    return next;
  }

  /** Make the stream owe a move: a load restores the save's checkpoint, a new game starts empty. */
  function owe(saved) {
    if (!slots?.active()) return;
    moves += 1;
    const from = readMark(saved);
    // Without a checkpoint (a save from before the stream, or none) the stream starts over and
    // the game's kept record goes again from the start.
    setMark(from.token ? { seq: from.seq, at: from.at, restore: from.token } : { seq: 0, restore: null });
  }

  async function settleNow() {
    if (!enabled()) return;
    const current = mark();
    if (!Object.hasOwn(current, 'restore')) return;
    let { seq, at } = current;
    const slot = slotKeys(), start = moves;
    try {
      await sdk.channel.restore(current.restore);
    } catch (error) {
      // A checkpoint this conversation cannot reach (another conversation's save, or one
      // pushed out by newer checkpoints): start a new stream and send the kept record again.
      if (code(error) !== 'CONTEXT_UNAVAILABLE' || current.restore === null) throw error;
      await sdk.channel.restore(null);
      seq = 0;
    }
    guard(slot, start);
    setMark({ seq, at });
  }

  /** Make the stream move a load or a new game owes. */
  function settle() {
    return enabled() ? serial(settleNow) : Promise.resolve();
  }

  /** Write the game's events the stream does not hold yet. Before every context call. */
  function flush(state) {
    if (!enabled()) return Promise.resolve();
    return serial(async () => {
      await settleNow();
      let { seq, at } = mark();
      let out = def.channel.outbox(state, seq, at);
      if (!out) return;
      if (out.through < seq || out.stale === true) {
        // The stream holds another line than the game now has (a new match, a replaced
        // state): start the stream over from the game's kept record.
        setMark({ seq: 0, restore: null });
        await settleNow();
        seq = 0;
        out = def.channel.outbox(state, 0);
      }
      const slot = slotKeys(), start = moves;
      for (let i = 0; i < out.events.length; i += APPEND_MAX) {
        const end = Math.min(i + APPEND_MAX, out.events.length);
        await sdk.channel.append(out.events.slice(i, end));
        guard(slot, start);
        setMark({ seq: out.seqs[end - 1], at: out.ids?.[end - 1] });
      }
      setMark({ seq: out.through, at: out.tail });
    });
  }

  /** The checkpoint a saved copy carries; null when the stream is off. */
  function checkpoint() {
    if (!enabled()) return Promise.resolve(null);
    return serial(async () => {
      await settleNow();
      const { token } = await sdk.channel.checkpoint();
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

  /** The mark as the slot holds it now, to write alone after a move. undefined when the stream
   * is off or the game has no slot yet (a chat takes one with its first turn). */
  function stored() {
    const active = enabled() ? slots?.active() : null;
    return active?.key ? active.keys.get(CHANNEL_MARK) : undefined;
  }

  return { enabled, hears, mark, stored, owe, settle, flush, checkpoint, unpin, full };
}
