// The state and the one action of the DLC list, without a page: which of the card author's DLC
// there are, which are on, and what became of the last switch. index.mjs draws it.
//
// What is on always comes from list(). The note kept across the reload only says which switch the
// player pressed, so that the next page can tell how it ended and return to the same screen.
// It is written by one page for the page after it, so it carries the page, the card and the time.

const NOTE = 'hr-dlc-manager';
const NOTE_LIFE_MS = 60000;
const RELOAD_WAIT_MS = 15000;
// The platform's own switch can reach the page after the card has started.
const RETRY_DELAYS = [600, 2000];

const REASONS = Object.freeze({
  'UNAUTHORIZED/gesture': 'gesture', 'UNAUTHORIZED/login': 'login', 'UNAUTHORIZED/adult': 'adult',
  'HOST_DENIED/reload': 'save', 'HOST_DENIED/default': 'default', HOST_DENIED: 'unavailable',
  'BUSY/set': 'busy_set', 'BUSY/reply': 'busy_reply', 'BUSY/calls': 'busy_calls', BUSY: 'busy_set',
  NETWORK: 'network',
});
/** The key of the sentence for a refused switch. */
export function failureKey(error) {
  const code = String(error?.code ?? '');
  return REASONS[`${code}/${error?.data?.reason ?? ''}`] ?? REASONS[code] ?? 'other';
}

/** The same for every copy of this file on one page, and new after a reload. */
const thisPage = () => String(globalThis.performance?.timeOrigin ?? '');

/** This tab only, and quiet when the browser refuses it. */
function tabStore() {
  const use = (run) => { try { return run(globalThis.sessionStorage); } catch { return null; } };
  return { get: (k) => use((s) => s.getItem(k)), set: (k, v) => use((s) => s.setItem(k, v)), remove: (k) => use((s) => s.removeItem(k)) };
}

/** One row as the player sees it. */
function viewOf(row, canChange) {
  const chat = row.enabled !== null;
  const on = chat ? row.enabled : row.enabledForNew;
  const display = row.kinds.includes('display');
  let state = on ? 'on' : 'off';
  // Before a chat, a DLC added by default is not on the page yet: it arrives with the chat.
  if (display && row.loaded !== on) state = on && !chat && row.defaultAttached ? 'at_start' : 'reload';
  return {
    id: row.workshopId, name: row.name, summary: row.summary, coverUrl: row.coverUrl, rating: row.rating,
    kinds: [...row.kinds], costs: row.residentChars > 0, on, state, reloads: display, confirm: row.needsConfirmation,
    locked: !canChange ? 'login' : on && !chat && row.defaultAttached ? 'default' : null,
  };
}

/**
 * @param {object} options
 * @param {object} options.sdk  the sandbox SDK, or window.stage on an ordinary page
 * @param {(change: { id: string, on: boolean }) => unknown} options.beforeReload  saves the game;
 *   when it throws, or answers false or { ok: false }, nothing is switched
 * @param {() => unknown} [options.screen]  a small JSON value for the screen the player is on
 * @param {(screen: unknown) => void} [options.onResume]  called once on the page after the reload,
 *   with what screen() gave
 * @param {{ get, set, remove }} [options.store]  where the note waits for the next page; it answers
 *   at once, as sessionStorage does, so that only one reader can take the note
 */
export function createDlcCore({ sdk, beforeReload, screen, onResume, store = tabStore(), page = thisPage(), retryDelays = RETRY_DELAYS, reloadTimeoutMs = RELOAD_WAIT_MS } = {}) {
  if (typeof beforeReload !== 'function') throw new TypeError('dlc-manager: pass beforeReload, the function that saves the game before the page reloads');
  const api = () => { const dlc = sdk?.workshop?.dlc; return typeof dlc?.list === 'function' && typeof dlc?.set === 'function' ? dlc : null; };
  const listeners = new Set();
  let state = Object.freeze({ phase: 'loading', scope: 'chat', canChange: false, items: [], busy: null, notice: null });
  let loading = null, timer = null, disposed = false, turn = 0;
  // `epoch` moves when a switch starts or ends and when the chat changes: a list asked for before
  // that is out of date. `chat` moves with the chat alone.
  let epoch = 0, chat = 0;
  // The note this core wrote, and the switch whose answer was lost.
  let written = null, unknown = null;

  function update(patch) {
    if (disposed) return;
    state = Object.freeze({ ...state, ...patch });
    for (const listener of [...listeners]) listener(state);
  }
  const rowsOf = ({ items, canChange = state.canChange }) => ({
    phase: 'ready', canChange, items: items.map((row) => viewOf(row, canChange)),
    scope: items.some((row) => row.enabled !== null) ? 'chat' : items.length ? 'new' : state.scope,
  });
  const find = (id) => state.items.find((item) => item.id === id);
  const changed = (item, applied) => ({
    kind: 'changed', id: item.id, name: item.name, on: item.on, scope: state.scope,
    lore: applied.lore, opening: applied.opening, costs: item.on && item.costs,
  });
  const failed = (key, id, on, name = find(id)?.name ?? '') => ({ kind: 'failed', key, id, name, on });
  // After a reload or a lost answer there is no `applied` to read; the DLC's own kinds say it.
  const byKinds = (item) => ({ lore: item.kinds.includes('lore'), opening: item.kinds.includes('opening') });

  const card = () => { try { return String(sdk?.role?.get?.()?.name ?? ''); } catch { return ''; } };
  function writeNote(id, on) {
    try {
      written = JSON.stringify({ id, on, screen: screen?.() ?? null, page, card: card(), at: Date.now() });
      store.set(NOTE, written);
    } catch { /* the switch matters more */ }
  }
  /** Removes the note this core wrote, never another one's. */
  function dropNote() {
    try { if (written && store.get(NOTE) === written) store.remove(NOTE); } catch { /* nothing was kept */ }
    written = null;
  }
  /** The note of the page before this one, once. */
  function takeNote() {
    try {
      const raw = store.get(NOTE);
      if (!raw) return null;
      const note = JSON.parse(raw), old = !(Math.abs(Date.now() - note.at) < NOTE_LIFE_MS);
      if (!old && (note.page === page || note.card !== card())) return null;
      store.remove(NOTE);
      return !old && typeof note.id === 'string' && typeof note.on === 'boolean' ? note : null;
    } catch { return null; }
  }
  const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

  /** How a switch ended, by the list now shown. A DLC waiting for a reload says so in its row. */
  const outcome = (item, id, on, key) => (item?.on !== on ? failed(key, id, on) : item.state === 'reload' ? null : changed(item, byKinds(item)));
  /** The list answers for the switch whose answer was lost. */
  function conclude() {
    const { id, on } = unknown, item = find(id);
    unknown = null;
    if (item?.on !== on || item.state !== 'reload') dropNote();
    update({ busy: null, notice: outcome(item, id, on, 'other') });
  }

  async function read() {
    if (!api()) return update({ phase: 'unsupported' });
    if (state.phase !== 'ready') update({ phase: 'loading' });
    for (let refused = 0; ;) {
      const at = epoch;
      try {
        const answer = await api().list();
        if (disposed) return;
        if (at === epoch) { update(rowsOf(answer)); break; }
        // Out of date. A switch still under way brings its own list.
        if (state.busy) return;
      } catch (error) {
        if (disposed) return;
        if (error?.code !== 'HOST_DENIED') { if (state.phase !== 'ready') update({ phase: 'error' }); return; }
        if (refused >= retryDelays.length) return update({ phase: 'unsupported' });
        await wait(retryDelays[refused]);
        refused += 1;
      }
    }
    if (state.busy) return;
    if (unknown) return conclude();
    const note = takeNote();
    const item = note && find(note.id);
    if (!item) return;
    update({ notice: outcome(item, note.id, note.on, 'unchanged') });
    onResume?.(note.screen ?? null);
  }

  /** Reads the list. Call it when the page starts, and again when the list is opened. */
  function load() {
    loading ??= read().finally(() => { loading = null; });
    return loading;
  }

  async function reread() {
    const at = epoch;
    try {
      const answer = await api().list();
      if (at !== epoch) return false;
      update(rowsOf(answer));
      return true;
    } catch { return false; }
  }

  async function settle(call, id, on) {
    const here = chat;
    // The player went to another chat meanwhile: this result is not about what is on screen.
    const elsewhere = () => { if (here === chat) return false; update({ busy: null }); void load(); return true; };
    try {
      const { items, applied } = await call;
      epoch += 1;
      if (elsewhere()) return;
      const reloading = applied.display === 'reload';
      if (!reloading) dropNote();
      update({ ...rowsOf({ items }), busy: reloading ? { id, on, reloading: true } : null });
      if (reloading) {
        timer = setTimeout(() => { update({ busy: null }); dropNote(); }, reloadTimeoutMs);
        return;
      }
      const item = find(id);
      if (item) update({ notice: changed(item, { lore: applied.lore === 'next_send', opening: byKinds(item).opening }) });
    } catch (error) {
      const key = failureKey(error);
      epoch += 1;
      if (key === 'network') {
        // It may have been saved, and the page may be about to reload: the note stays.
        if (elsewhere()) return;
        unknown = { id, on };
        if (await reread()) return conclude();
        return update({ busy: null, notice: failed(key, id, on) });
      }
      turn += 1;
      dropNote();
      if (elsewhere()) return;
      if (key === 'login') update({ canChange: false, items: state.items.map((item) => ({ ...item, locked: 'login' })) });
      if (['unavailable', 'login', 'other'].includes(key)) await reread();
      update({ busy: null, notice: failed(key, id, on) });
    }
  }

  // The list belongs to the chat on screen.
  const unlisten = sdk?.on?.('conversation:switch', () => {
    epoch += 1; chat += 1;
    unknown = null;
    dropNote();
    update({ notice: null });
    if (state.phase === 'ready' && !state.busy) void load();
  });

  /**
   * Switches one DLC. Call it straight from the click: the platform checks for the player's click,
   * so nothing here waits before set(). Resolves when the switch has ended or the reload is coming.
   */
  function set(id, on) {
    const item = find(id);
    if (disposed || state.busy || !item || (item.locked && !(item.locked === 'default' && on))) return Promise.resolve();
    const mine = ++turn;
    epoch += 1;
    unknown = null;
    let call;
    try {
      call = api().set(id, on, { beforeReload: async () => {
        const saved = await beforeReload({ id, on });
        // The game core's checkpoint() does not throw: it answers { ok: false } when it could not.
        if (saved === false || saved?.ok === false) throw new Error('not saved');
        // The platform stops waiting after a few seconds; a save that ends later changes nothing.
        if (turn === mine) writeNote(id, on);
      } });
    } catch (error) { call = Promise.reject(error); }
    update({ busy: { id, on, reloading: false }, notice: null });
    return settle(call, id, on);
  }

  return Object.freeze({
    load, set,
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    dismiss() { unknown = null; if (state.notice) update({ notice: null }); },
    dispose() { disposed = true; clearTimeout(timer); listeners.clear(); if (typeof unlisten === 'function') unlisten(); },
  });
}
