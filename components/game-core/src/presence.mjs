// Which page of this browser is playing a turn of a game, told through the browser's Web Locks: a
// page holds the lock, shared, for as long as its turn runs, and the browser drops it with the page.
// Another device is not seen, and a frame without locks (an opaque one) sees nobody.
const browserStorage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const browserLocks = () => { try { return globalThis.navigator?.locks ?? null; } catch { return null; } };

/** The last call the player stopped, by its key, in the browser's own storage. */
function createStopped(storage, key) {
  const read = () => { try { return storage.getItem(key); } catch { return null; } };
  return {
    has: (call) => Boolean(call) && read() === call,
    add(call) { if (call) try { storage.setItem(key, call); } catch { /* none */ } },
    clear(call) { if (this.has(call)) try { storage.removeItem(key); } catch { /* none */ } },
  };
}

export function createPresence({ game, locks = browserLocks(), storage = browserStorage(), name }) {
  const usable = typeof locks?.request === 'function';
  let held = Promise.resolve();
  return {
    stopped: createStopped(storage, `hg-stop:${game}`),
    /** A turn of this page has started. Returns the function that ends it. Nothing waits for it. */
    playing() {
      const id = usable ? name() : null;
      if (!id) return () => {};
      let end;
      const over = new Promise((resolve) => { end = resolve; });
      held = (async () => locks.request(id, { mode: 'shared' }, () => over))().catch(() => {});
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
