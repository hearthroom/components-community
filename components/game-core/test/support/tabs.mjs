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
      // HG_GUARD=1 plays every test on a platform whose saves carry versions.
      if (options.guard ?? process.env.HG_GUARD) guardSaves(p, tab, snapshot);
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
    // A browser, unlike Node, refuses to clone the signal.
    const op = { vars: structuredClone(vars), opts: structuredClone({ ...opts, signal: undefined }), callId: f.admit(vars), settled: false };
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

/** Saves that carry a version (saveGuard), as the stage's SDK and host do them (moonstage
 * sandbox/sdk/save-versions, host/versioned-saves): the new value and version show at once and go back
 * when nothing was stored; writes go one at a time, one that builds on a failed write fails with it; a
 * write is refused with OUTDATED when the store has another version, and every key the page is not
 * writing then reads as the store has it. A write that names no version leaves save.version() alone.
 * tab.lose(key): the write arrived, its answer did not. tab.noGuard: the platform stopped comparing. */
function guardSaves(p, tab, snapshot) {
  const { sdk } = tab, { save } = sdk, { set, remove } = save;
  // A test may change the disk by hand: what it put there is a version of its own.
  const at = p.versioned ??= new Map();
  const rev = (key) => {
    if (!p.disk.has(key)) { p.revs.delete(key); at.delete(key); return null; }
    if (!p.revs.has(key) || (at.has(key) && at.get(key) !== p.disk.get(key))) p.revs.set(key, `disk-${Math.random().toString(36).slice(2, 8)}`);
    at.set(key, p.disk.get(key));
    return p.revs.get(key);
  };
  const known = new Map([...p.disk.keys()].map((key) => [key, rev(key)])), stored = new Map(), pending = new Map(), failed = new Map(), own = new Map();
  let n = 0, waiting = 0, tail = Promise.resolve();
  const next = () => `${tab.name ?? 'page'}-${Math.random().toString(36).slice(2, 8)}-${++n}`;
  const cell = (key) => (snapshot.has(key) ? { value: snapshot.get(key), version: known.get(key) } : null);
  const show = (key, now) => { if (now) { snapshot.set(key, structuredClone(now.value)); known.set(key, now.version); } else { snapshot.delete(key); known.delete(key); } };
  tab.guarded = 0; tab.overlapped = 0;
  const { capabilities } = sdk;
  sdk.capabilities = () => ({ ...capabilities(), saveGuard: true });
  save.version = (key) => known.get(key) ?? null;
  const send = async (key, now, wanted) => {
    if (failed.has(wanted)) throw failed.get(wanted);
    if (tab.noGuard) throw refused('NOT_SUPPORTED', 'no versions');
    const error = tab.fail?.(key);
    if (error) throw error;
    if (tab.travel) await sleep(tab.travel);
    const lost = tab.travel ? tab.fail?.(key) : null;
    if (lost) throw lost;
    const there = rev(key);
    // An earlier try of this very save that arrived late is this page's own.
    const late = now && there !== wanted && own.has(there) && own.get(there) === `${key} ${wanted}`;
    if (there !== wanted && !late) throw refused('OUTDATED', 'This save was written elsewhere since');
    if (now && !p.disk.has(key) && p.disk.size >= 10) throw refused('INVALID_ARGS', 'saves are full: 10 keys or 1 MB in total');
    if (now) { p.disk.set(key, structuredClone(now.value)); p.revs.set(key, now.version); at.set(key, p.disk.get(key)); } else { p.disk.delete(key); p.revs.delete(key); }
    if (tab.lose?.(key)) throw offline();
  };
  const checked = async (key, now, wanted) => {
    tab.guarded++;
    if (pending.get(key)) tab.overlapped++; else stored.set(key, cell(key));
    pending.set(key, (pending.get(key) ?? 0) + 1);
    if (now) { show(key, now); own.set(now.version, `${key} ${wanted}`); }
    // At once when nothing is on its way: a page opened next finds it (the host waits for it).
    const job = waiting++ ? tail.then(() => send(key, now, wanted)) : send(key, now, wanted);
    tail = job.catch(() => {}).finally(() => { waiting--; });
    let error = null;
    try { await job; } catch (caught) { error = caught; }
    const left = pending.get(key) - 1;
    if (left) pending.set(key, left); else pending.delete(key);
    if (!error) {
      stored.set(key, now);
      if (!now && !left) show(key, null);
      return;
    }
    if (now) failed.set(now.version, error);
    if (error.code === 'OUTDATED') {
      for (const k of new Set([...snapshot.keys(), ...p.disk.keys()])) {
        if (!pending.has(k)) show(k, p.disk.has(k) ? { value: p.disk.get(k), version: rev(k) } : null);
      }
    } else if (!left) show(key, stored.get(key));
    throw error;
  };
  const condition = (options) => (options && typeof options === 'object' && 'ifVersion' in options ? options : null);
  // As quick as without versions: the same number of turns of the event loop.
  save.set = (key, value, options) => {
    const on = condition(options);
    if (on) return checked(key, { value, version: next() }, on.ifVersion);
    return set(key, value);
  };
  save.remove = async (key, options) => {
    const on = condition(options);
    if (on) return checked(key, null, on.ifVersion);
    await remove(key);
    p.revs.delete(key); known.delete(key);
  };
}
