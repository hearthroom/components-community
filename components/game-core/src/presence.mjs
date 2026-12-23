// Which page of this browser is playing a turn of a game, told through the browser's Web Locks: a
// page holds the lock, shared, for as long as its turn runs, and the browser drops it with the page.
// Another device is not seen, and a frame without locks (an opaque one) sees nobody.
const browserStorage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const browserLocks = () => { try { return globalThis.navigator?.locks ?? null; } catch { return null; } };

/** The turn this browser has on its way, one for each chat: written as a call of the turn goes out,
 * gone once the turn has ended or the player stops or drops it, on whichever page. A page that finds
 * it for the turn it waits on may go on with that turn by itself. */
function createOwn(storage, name) {
  const key = () => { const id = storage && name(); return id ? `hg-own:${id.slice(3)}` : null; };
  return {
    has(turn) { try { return Boolean(turn) && storage.getItem(key()) === turn; } catch { return false; } },
    set(turn) { try { const at = key(); if (at && turn) storage.setItem(at, turn); } catch { /* none */ } },
    clear() { try { const at = key(); if (at) storage.removeItem(at); } catch { /* none */ } },
  };
}

export function createPresence({ locks = browserLocks(), storage = browserStorage(), name }) {
  const usable = typeof locks?.request === 'function';
  let held = Promise.resolve();
  return {
    own: createOwn(storage, name),
    /** A turn of this page has started, or a pause between two tries of one. Returns the function that
     * ends it. Nothing waits for it. */
    playing() {
      const id = usable ? name() : null;
      if (!id) return () => {};
      let end;
      const over = new Promise((resolve) => { end = resolve; });
      const lock = (async () => locks.request(id, { mode: 'shared' }, () => over))().catch(() => {});
      held = Promise.all([held, lock]);
      return end;
    },
    /** Runs job() while no other page of this browser plays a turn of the game, and keeps the others
     * from doing the same meanwhile. Resolves to false, with nothing run, when one does or when the
     * browser cannot tell. */
    async alone(job) {
      if (!usable) return false;
      await held;
      const id = name();
      if (!id) return false;
      let ran = false;
      // What job() throws goes to the caller; a refused lock is only "cannot tell".
      let failed = null;
      try {
        await locks.request(id, { ifAvailable: true }, async (lock) => {
          if (!lock) return;
          ran = true;
          try { await job(); } catch (error) { failed = { error }; }
        });
      } catch { return ran; }
      if (failed) throw failed.error;
      return ran;
    },
  };
}
