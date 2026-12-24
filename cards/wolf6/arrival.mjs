// The chat changed under the page, and whether this match has a place among the saves.
/** After this the cover says that the match cannot be read for now and offers to try again. */
export const LATE_MS = 20_000;

/** Until the new chat's own match is read (seconds on a long record), what is drawn belongs to the
 * chat left behind. Only a match that was read, a new one, or a page that takes over ends that: a
 * tap let through after a while could start a match over the one still being read. */
export function createArrival() {
  let since = null, late = false, count = 0, unfit = false;
  return {
    get on() { return since !== null; },
    get late() { return late; },
    /** How often the chat changed: tells whoever waited for an answer that it was for another chat. */
    get count() { return count; },
    /** The save of this chat was read and no longer fits its record: the barrier asks the player, who
     * may choose a new match. A save that could not be read (no such word from the core) stays. */
    get unfit() { return unfit; },
    missed(e) { unfit = Boolean(e?.localSlotMismatch); },
    leave(now) { count++; since = now; late = false; unfit = false; },
    again(now) { since = now; late = false; },
    unread() { since ??= 0; late = true; },
    done() { since = null; late = false; },
    /** covered: another page lies over this one. @returns whether the page is to be drawn again */
    tick(now, covered = false) {
      if (since === null) return false;
      if (covered) { since = null; late = false; return true; }
      if (late || now - since < LATE_MS) return false;
      late = true;
      return true;
    },
  };
}

/** Whether this chat has a save that is not the match being played: one that was not opened yet. */
export const keptFor = (rows, here) => Boolean(here) && rows.some((x) => !x.legacy && !x.old && !x.current && x.conversation === here);

/** Sees to it that a match has its place among the saves before an AI is asked: what is played
 * without one costs credits and is gone with the page.
 * @param own whether the match has its place, @param store writes it there */
export function createKeeper({ own, store }) {
  let lost = false;
  return {
    get lost() { return lost; },
    retry() { lost = false; },
    async ready() {
      if (own()) { lost = false; return true; }
      if (lost) return false;
      try { await store(); } catch (e) { console.warn('The match was not stored', e?.code || e?.message || e); }
      lost = !own();
      return !lost;
    },
  };
}
