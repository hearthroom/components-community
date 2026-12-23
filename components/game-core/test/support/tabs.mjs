// Several pages (tabs, reloads) of one card over one store and one transcript. Each page reads
// the store once when it opens, as the stage does; writes reach the shared store at once, or after
// tab.travel ms.
import { createGame } from '../../src/index.mjs';
import { decodeSlot } from '../../src/slot-codec.mjs';
import { definition, fixture } from '../../conformance/fixture.mjs';

export const step = [{ step: 'resolve' }];
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export async function until(done, what = 'condition') {
  for (let i = 0; i < 500; i++) { if (done()) return; await sleep(10); }
  throw new Error(`Timed out waiting for ${what}`);
}
export const rows = (result) => result.rows.map((row) => [row.status, row.error ?? null, row.charged]);
export const codeOf = (promise) => promise.then(() => null, (error) => error.code);
const bytes = (value) => new TextEncoder().encode(JSON.stringify(value)).length;
const refused = (code, message) => Object.assign(new Error(message), { code });

/** The storage of one browser: what a page writes there is kept at once, whatever happens to it. */
export function browser() {
  const kept = new Map();
  return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => { kept.set(key, String(value)); },
    removeItem: (key) => { kept.delete(key); }, kept,
    /** The records of calls on their way it holds. */
    records: () => [...kept.keys()].filter((key) => key.startsWith('hg-live')).length };
}

/** own: keys the card uses for itself. total: a byte limit over the whole store. */
export function platform({ own = 0, total = null, disk = new Map(), id = 'opaque', revs = new Map() } = {}) {
  for (let i = 0; i < own; i++) disk.set(`own-${i}`, 'x');
  const p = {
    disk, revs, sends: 0, last: null, ops: new Map(), closed: new Set(),
    transcript: { id, messages: [], contexts: [], revision: '1' },
    keys: () => [...disk.keys()].filter((key) => key.startsWith('hg')).sort(),
    free: () => total - [...disk.values()].reduce((sum, value) => sum + bytes(value), 0),
    /** The value of the last checkpoint in a slot. */
    saved(key = 'hg-s0') {
      if (!disk.has(key)) return null;
      const { keys, records } = decodeSlot(disk.get(key)).body;
      const entry = keys['hg-meta']?.entries?.at(-1);
      return entry ? records[entry.slot]?.machine?.state?.value ?? null : null;
    },
    open(options = {}) {
      const f = fixture({ stored: new Map(), transcript: p.transcript });
      const snapshot = new Map(structuredClone([...disk]));
      // fail(key): the error a write gets, if any. hang: calls stay open until settled by hand.
      // travel: ms a write needs to arrive. As in the stage, the page itself reads the new value at once;
      // a page that is gone by then takes the write with it.
      const tab = { f, sdk: f.sdk, fail: null, travel: 0, hang: false, afterList: null, close: () => f.emit('dispose') };
      f.sdk.save = {
        get: (key) => structuredClone(snapshot.get(key)),
        keys: () => [...snapshot.keys()],
        ...(total ? { limits: () => ({ maxKeys: 10, maxValueBytes: total, maxTotalBytes: total }) } : {}),
        async set(key, value) {
          const error = tab.fail?.(key);
          if (error) throw error;
          if ((!snapshot.has(key) && snapshot.size >= 10) || (!disk.has(key) && disk.size >= 10)) throw refused('INVALID_ARGS', 'too many save keys');
          if (total && bytes(value) + total - p.free() - (disk.has(key) ? bytes(disk.get(key)) : 0) > total) throw refused('INVALID_ARGS', 'save quota exceeded');
          const had = snapshot.has(key);
          const before = snapshot.get(key);
          snapshot.set(key, structuredClone(value));
          if (tab.travel) {
            await sleep(tab.travel);
            const lost = tab.fail?.(key);
            if (lost) { if (had) snapshot.set(key, before); else snapshot.delete(key); throw lost; }
          }
          disk.set(key, structuredClone(value));
        },
        async remove(key) {
          const error = tab.fail?.(key);
          if (error) throw error;
          // The page reads the value until the store has answered.
          if (tab.travel) {
            await sleep(tab.travel);
            const lost = tab.fail?.(key);
            if (lost) throw lost;
          }
          snapshot.delete(key);
          disk.delete(key);
        },
      };
      const { list } = f.sdk.context;
      f.sdk.context.list = async (...args) => { const out = await list(...args); await tab.afterList?.(); return out; };
      f.sdk.batch.close = async (batch) => { p.closed.add(batch); return { charged: 0, settled: true }; };
      f.sdk.context.run = (_context, vars, opts) => {
        p.sends++;
        const key = opts.idempotencyKey;
        const isNew = !p.ops.has(key);
        if (isNew) p.ops.set(key, call(f, vars, opts));
        p.last = p.ops.get(key);
        if (isNew && !tab.hang) p.last.settle(3);
        return p.last.done;
      };
      if (options.guard) guardSaves(p, tab, snapshot);
      if (options.wrap) tab.sdk = options.wrap(f.sdk);
      return tab;
    },
    /** storage: the browser the page is open in; none by default, as in an opaque frame. */
    async play(tab, def = definition(), { slots = true, storage = null, locks = null } = {}) {
      const own = locks?.page?.() ?? null;
      const { close } = tab;
      if (own) tab.close = () => { close(); own.gone(); };
      const game = createGame(def, tab.sdk, { seed: 'seed', storage, locks: own, ...(slots ? { slots } : {}) });
      await game.save.restore();
      return game;
    },
    /** A page that has started a game, played one turn (+3) and saved. */
    async begin(def, options) {
      const tab = p.open();
      const game = await p.play(tab, def, options);
      game.save.startNew();
      await game.turn.run(step);
      await game.save.checkpoint();
      return [tab, game];
    },
    /** Send a turn from this page and leave its call running. */
    async running(tab, game, options, plan = step) {
      tab.hang = true;
      const before = p.sends;
      const result = game.turn.run(plan, options).catch((error) => ({ threw: error }));
      await until(() => p.sends > before, 'the call to be sent');
      await sleep(20);
      return { call: p.last, result };
    },
  };
  function call(f, vars, opts) {
    const op = { vars: structuredClone(vars), opts: structuredClone(opts), callId: f.admit(vars), settled: false };
    op.done = new Promise((resolve) => {
      op.settle = (by, answer = {}) => {
        op.settled = true;
        const out = { status: 'complete', charged: 2, settled: true, callId: op.callId, toolCall: { valid: true, name: 'move', args: { by } }, ...answer };
        p.transcript.contexts.push({ role: 'assistant', seq: p.transcript.contexts.at(-1).seq + 1, content: 'ok', ...out });
        resolve({ text: 'ok', ...out });
      };
    });
    return op;
  }
  return p;
}

/** The Web Locks of one browser: shared or exclusive, and ifAvailable as the only way not to wait.
 * page(): the locks as one page has them; gone() drops what it holds, as closing the page does. */
export function webLocks() {
  const held = new Map(), waiting = new Map();
  const free = (name, mode) => { const now = held.get(name) ?? []; return !now.length || (mode === 'shared' && now.every((m) => m === 'shared')); };
  const locks = {
    page() {
      let gone;
      const over = new Promise((resolve) => { gone = resolve; });
      return { gone, request: (name, options, job) => locks.request(name, options, (lock) => Promise.race([Promise.resolve(job(lock)), over])) };
    },
    held: (name) => [...(name ? held.get(name) ?? [] : [...held.values()].flat())],
    async request(name, options, job) {
      const mode = options.mode ?? 'exclusive';
      while (!free(name, mode)) {
        if (options.ifAvailable) return job(null);
        await new Promise((resolve) => { waiting.set(name, [...(waiting.get(name) ?? []), resolve]); });
      }
      held.set(name, [...(held.get(name) ?? []), mode]);
      try { return await job({ name, mode }); } finally {
        const now = held.get(name);
        now.splice(now.indexOf(mode), 1);
        for (const go of (waiting.get(name) ?? []).splice(0)) go();
      }
    },
  };
  return locks;
}
export const offline = () => refused('NETWORK', 'down');
export const storeError = (code, message) => refused(code, message);
/** The page dies: nothing it writes from here on arrives. */
export const die = (tab) => { tab.fail = offline; };

/** Saves that carry a version (saveGuard): a write that names the version it knows is refused with
 * OUTDATED when the store has another one, and the page then reads the newest saves. */
function guardSaves(p, tab, snapshot) {
  const { sdk } = tab, { save } = sdk, { set, remove } = save;
  const known = new Map(p.revs);
  let n = 0;
  const now = (key) => p.revs.get(key) ?? null;
  const stamp = (key) => { const rev = `${tab.name ?? 'page'}-${Math.random().toString(36).slice(2, 8)}-${++n}`; p.revs.set(key, rev); known.set(key, rev); };
  const fresh = () => {
    snapshot.clear(); known.clear();
    for (const [key, value] of p.disk) snapshot.set(key, structuredClone(value));
    for (const [key, rev] of p.revs) known.set(key, rev);
  };
  tab.guarded = 0; tab.reads = 0;
  const { capabilities } = sdk;
  sdk.capabilities = () => ({ ...capabilities(), saveGuard: true });
  save.version = (key) => known.get(key) ?? null;
  save.refresh = async () => { tab.reads++; const error = tab.fail?.('refresh'); if (error) throw error; fresh(); };
  const checked = (run) => async (key, ...rest) => {
    const opts = rest.at(-1);
    if (opts && typeof opts === 'object' && 'ifVersion' in opts) {
      tab.guarded++;
      const error = tab.fail?.(key);
      if (error) throw error;
      if (tab.travel) await sleep(tab.travel);
      if (now(key) !== opts.ifVersion) { fresh(); throw refused('OUTDATED', 'This save was written elsewhere since'); }
    }
    const { travel } = tab;
    if (opts && typeof opts === 'object' && 'ifVersion' in opts) tab.travel = 0;
    try { await run(key, ...rest); } finally { tab.travel = travel; }
    if (run === remove) { p.revs.delete(key); known.delete(key); } else stamp(key);
  };
  save.set = checked(set);
  save.remove = checked(remove);
}
