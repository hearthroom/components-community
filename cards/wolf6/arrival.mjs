// The chat changed under the page, and whether this match has a place among the saves.
/** Until the new chat's own match is read (seconds on a long record), what is drawn belongs to the
 * chat left behind. Only a match that was read or a new one ends that. */
export function createArrival() {
  let on = false, count = 0;
  return {
    get on() { return on; },
    /** How often the chat changed: tells whoever waited for an answer that it was for another chat. */
    get count() { return count; },
    leave() { count++; on = true; },
    done() { on = false; },
  };
}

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
