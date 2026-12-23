// The state and the one action of the DLC list, without a page: which of the card author's DLC
// there are, which are on, and what became of the last switch. index.mjs draws it.
//
// What is on always comes from list(). The note kept across the reload only says which switch the
// player pressed, so that the next page can tell how it ended and return to the same screen.

const NOTE = 'hr-dlc-manager';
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
 * @param {{ get, set, remove }} [options.store]  where the note waits for the next page
 */
export function createDlcCore({ sdk, beforeReload, screen, store = tabStore(), retryDelays = RETRY_DELAYS, reloadTimeoutMs = RELOAD_WAIT_MS } = {}) {
  if (typeof beforeReload !== 'function') throw new TypeError('dlc-manager: pass beforeReload, the function that saves the game before the page reloads');
  const api = () => { const dlc = sdk?.workshop?.dlc; return typeof dlc?.list === 'function' && typeof dlc?.set === 'function' ? dlc : null; };
  const listeners = new Set();
  let state = Object.freeze({ phase: 'loading', scope: 'chat', canChange: false, items: [], busy: null, notice: null, resumed: null });
  let loading = null, timer = null, disposed = false, turn = 0;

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

  async function takeNote() {
    try {
      const raw = await store.get(NOTE);
      if (!raw) return null;
      await store.remove(NOTE);
      const note = JSON.parse(raw);
      return typeof note?.id === 'string' && typeof note.on === 'boolean' ? note : null;
    } catch { return null; }
  }
  const dropNote = async () => { try { await store.remove(NOTE); } catch { /* nothing was kept */ } };
  const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

  async function read() {
    if (!api()) return update({ phase: 'unsupported' });
    if (state.phase !== 'ready') update({ phase: 'loading' });
    for (let attempt = 0; ; attempt += 1) {
      try {
        update(rowsOf(await api().list()));
        break;
      } catch (error) {
        if (disposed) return;
        if (error?.code !== 'HOST_DENIED') { if (state.phase !== 'ready') update({ phase: 'error' }); return; }
        if (attempt >= retryDelays.length) return update({ phase: 'unsupported' });
        await wait(retryDelays[attempt]);
      }
    }
    if (state.busy) return;
    const note = await takeNote();
    const item = note && find(note.id);
    if (!item) return;
    update({
      resumed: { screen: note.screen ?? null },
      notice: item.on === note.on ? (item.state === 'reload' ? null : changed(item, byKinds(item))) : failed('unchanged', note.id, note.on),
    });
  }

  /** Reads the list. Call it when the page starts, and again when the list is opened. */
  function load() {
    loading ??= read().finally(() => { loading = null; });
    return loading;
  }

  async function reread() {
    try { update(rowsOf(await api().list())); return true; } catch { return false; }
  }

  async function settle(call, id, on) {
    try {
      const { items, applied } = await call;
      const reloading = applied.display === 'reload';
      if (!reloading) await dropNote();
      update({ ...rowsOf({ items }), busy: reloading ? { id, on, reloading: true } : null });
      if (reloading) {
        timer = setTimeout(() => { update({ busy: null }); void dropNote(); }, reloadTimeoutMs);
        return;
      }
      const item = find(id);
      if (item) update({ notice: changed(item, { lore: applied.lore === 'next_send', opening: byKinds(item).opening }) });
    } catch (error) {
      const key = failureKey(error);
      turn += 1;
      await dropNote();
      const known = ['network', 'unavailable', 'login', 'other'].includes(key) && await reread();
      const item = find(id);
      if (key === 'network' && known && item?.on === on) return update({ busy: null, notice: item.state === 'reload' ? null : changed(item, byKinds(item)) });
      // The list was read after the lost answer and still says otherwise: it did not switch.
      update({ busy: null, notice: failed(key === 'network' && known ? 'other' : key, id, on) });
    }
  }

  /**
   * Switches one DLC. Call it straight from the click: the platform checks for the player's click,
   * so nothing here waits before set(). Resolves when the switch has ended or the reload is coming.
   */
  function set(id, on) {
    const item = find(id);
    if (disposed || state.busy || !item || (item.locked && !(item.locked === 'default' && on))) return Promise.resolve();
    const mine = ++turn;
    let call;
    try {
      call = api().set(id, on, { beforeReload: async () => {
        const saved = await beforeReload({ id, on });
        // The game core's checkpoint() does not throw: it answers { ok: false } when it could not.
        if (saved === false || saved?.ok === false) throw new Error('not saved');
        // The platform stops waiting after a few seconds; a save that ends later changes nothing.
        if (turn !== mine) return;
        try { await store.set(NOTE, JSON.stringify({ id, on, screen: screen?.() ?? null })); } catch { /* the switch matters more */ }
      } });
    } catch (error) { call = Promise.reject(error); }
    update({ busy: { id, on, reloading: false }, notice: null });
    return settle(call, id, on);
  }

  return Object.freeze({
    load, set,
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    dismiss() { if (state.notice) update({ notice: null }); },
    dispose() { disposed = true; clearTimeout(timer); listeners.clear(); },
  });
}
