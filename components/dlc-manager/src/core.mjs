// The state and the one action of the DLC list, without a page: which of the card author's DLC
// there are, which are on, and what became of the last switch. index.mjs draws it.
//
// What is on always comes from list(). The note kept across the reload only says which switch the
// player pressed, so that the next page can tell how it ended and return to the same screen.
// It is written by one page for the page after it, so it carries the page and the time.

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

/** The card's own words for a DLC. A DLC always has a name; a summary may be left out on purpose. */
function wordsOf(item, words) {
  if (!words || item.confirm) return item;
  try {
    const own = words(item) ?? {};
    return { ...item, ...(typeof own.name === 'string' && own.name.trim() ? { name: own.name } : {}), ...(typeof own.summary === 'string' ? { summary: own.summary } : {}) };
  } catch (error) { console.warn('dlc-manager: words() failed', error); return item; }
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
 * @param {(item: object) => { name?: string, summary?: string }} [options.words]  the card's own name
 *   and summary for a DLC, where the platform's are too long for the page; '' leaves the summary out
 * @param {{ get, set, remove }} [options.store]  where the note waits for the next page; it answers
 *   at once, as sessionStorage does, so that only one reader can take the note
 */
export function createDlcCore({ sdk, beforeReload, screen, onResume, words, store = tabStore(), page = thisPage(), retryDelays = RETRY_DELAYS, reloadTimeoutMs = RELOAD_WAIT_MS } = {}) {
  if (typeof beforeReload !== 'function') throw new TypeError('dlc-manager: pass beforeReload, the function that saves the game before the page reloads');
  const api = () => { const dlc = sdk?.workshop?.dlc; return typeof dlc?.list === 'function' && typeof dlc?.set === 'function' ? dlc : null; };
  const listeners = new Set();
  const NOTHING = { phase: 'loading', scope: 'chat', canChange: false, items: [], busy: null, notice: null };
  let state = Object.freeze({ ...NOTHING });

  // Everything under way belongs to one visit to one chat. Going to another chat starts a new
  // visit, and so does the first chat of a player who had none; dispose() leaves none. Work that
  // finds its visit gone does not touch the list.
  //   epoch    moves when a switch starts or ends: a list asked for before that is out of date
  //   loading  the reading under way
  //   scope    what the last list was about: 'chat', 'new' for future chats, null before the first
  //   unknown  the switch whose answer was lost, until a list tells
  const newVisit = () => ({ epoch: 0, loading: null, scope: null, unknown: null });
  let visit = newVisit(), wanted = false;
  // Switches that may still save the game or have left a note. They outlive the visit when the first
  // chat starts, since the game is the same; another chat or dispose() ends them.
  const attempts = new Set();

  function update(patch) {
    state = Object.freeze({ ...state, ...patch });
    for (const listener of [...listeners]) listener(state);
  }
  /** Updates for `mine` and tells whether it is still the visit: a listener may have left it. */
  const show = (mine, patch) => { if (mine === visit) update(patch); return mine === visit; };
  const rowsOf = ({ items, canChange = state.canChange }) => ({
    phase: 'ready', canChange, items: items.map((row) => wordsOf(viewOf(row, canChange), words)),
    scope: items.some((row) => row.enabled !== null) ? 'chat' : items.length ? 'new' : state.scope,
  });
  const find = (id) => state.items.find((item) => item.id === id);
  const changed = (item, applied) => ({
    kind: 'changed', id: item.id, name: item.name, on: item.on, scope: state.scope,
    lore: applied.lore, opening: applied.opening, costs: item.on && item.costs,
  });
  const failed = (key, id, on) => ({ kind: 'failed', key, id, name: find(id)?.name ?? '', on });
  // After a reload or a lost answer there is no `applied` to read; the DLC's own kinds say it.
  const byKinds = (item) => ({ lore: item.kinds.includes('lore'), opening: item.kinds.includes('opening') });
  /** How a switch ended, by the list now shown. A DLC waiting for a reload says so in its row. */
  const outcome = (item, id, on, key) => (item?.on !== on ? failed(key, id, on) : item.state === 'reload' ? null : changed(item, byKinds(item)));

  function writeNote(attempt, id, on) {
    try {
      const note = JSON.stringify({ id, on, scope: attempt.scope, screen: screen?.() ?? null, page, at: Date.now() });
      store.set(NOTE, note);
      attempt.note = note;
    } catch { /* the switch matters more */ }
  }
  /** No reload comes of this switch: it leaves no note, and only its own is removed. */
  function close(attempt) {
    attempts.delete(attempt);
    clearTimeout(attempt.timer);
    attempt.open = false;
    try { if (attempt.note && store.get(NOTE) === attempt.note) store.remove(NOTE); } catch { /* nothing was kept */ }
    attempt.note = null;
  }
  /** The note the page before this one left about a DLC of this card, once. */
  function takeNote() {
    try {
      const note = JSON.parse(store.get(NOTE) || 'null');
      if (!note || note.page === page || !find(note.id) || typeof note.on !== 'boolean') return null;
      store.remove(NOTE);
      return Math.abs(Date.now() - note.at) < NOTE_LIFE_MS ? note : null;
    } catch { return null; }
  }

  function leave(rows) {
    visit = newVisit();
    if (rows) visit.scope = rows.scope;
    update({ ...NOTHING, ...rows });
  }
  /** Shows a list, and tells whether `mine` is still the visit. */
  function list(mine, rows, more) {
    mine.scope = rows.scope;
    return show(mine, { ...rows, ...more });
  }
  /** The list was about future chats and this one is about a chat: one has started. */
  const started = (rows) => visit.scope === 'new' && rows.scope === 'chat';

  /** The list told what became of the switch whose answer was lost. */
  function conclude(mine, { attempt, id, on }) {
    const item = find(id);
    if (item?.on !== on || item.state !== 'reload') close(attempt);
    mine.unknown = null;
    show(mine, { busy: null, notice: outcome(item, id, on, 'other') });
  }

  async function read(mine) {
    if (!api()) return update({ phase: 'unsupported' });
    if (state.phase !== 'ready' && !show(mine, { phase: 'loading' })) return;
    for (let refused = 0; ;) {
      const at = mine.epoch;
      let answer, error = null;
      try { answer = await api().list(); } catch (e) { error = e ?? {}; }
      if (mine !== visit) return;
      if (at !== mine.epoch) {
        // Out of date. A switch still under way brings its own list.
        if (state.busy) return;
        continue;
      }
      if (!error) {
        const rows = rowsOf(answer);
        if (started(rows)) return leave(rows);
        if (!list(mine, rows)) return;
        break;
      }
      if (error.code !== 'HOST_DENIED') { if (state.phase !== 'ready') update({ phase: 'error' }); return; }
      if (refused >= retryDelays.length) return update({ phase: 'unsupported' });
      await new Promise((resolve) => { setTimeout(resolve, retryDelays[refused]); });
      if (mine !== visit) return;
      refused += 1;
    }
    if (state.busy) return;
    if (mine.unknown) return conclude(mine, mine.unknown);
    const note = takeNote();
    if (!note) return;
    // A switch for future chats cannot be judged by the chat on screen.
    const notice = (note.scope ?? state.scope) === state.scope ? outcome(find(note.id), note.id, note.on, 'unchanged') : null;
    if (show(mine, { notice })) onResume?.(note.screen ?? null);
  }

  /** Reads the list. Call it when the page starts, and again when the list is opened. */
  function load() {
    const mine = visit;
    if (!mine) return Promise.resolve();
    wanted = true;
    mine.loading ??= read(mine).finally(() => { mine.loading = null; })
      // The chat changed on the way: whoever waits is waiting for the list of the chat on screen.
      .then(() => (mine === visit ? undefined : visit?.loading));
    return mine.loading;
  }

  async function settle(mine, attempt, call, id, on) {
    let answer, error = null;
    try { answer = await call; } catch (e) { error = e ?? {}; }
    const key = error && failureKey(error);
    // After a lost answer the page may still be about to reload, so that note stays.
    if (error ? key !== 'network' : answer.applied.display !== 'reload') close(attempt);
    attempt.lost = key === 'network';
    // Whatever becomes of the panel, a reload is waited for only so long.
    if (attempt.open) attempt.timer = setTimeout(() => {
      close(attempt);
      if (!error) show(mine, { busy: null });
    }, reloadTimeoutMs);
    if (mine !== visit) {
      // The list read since may be older than this switch.
      if (!visit || state.busy) return;
      visit.epoch += 1;
      return load();
    }
    mine.epoch += 1;

    if (!error) {
      const { items, applied } = answer, reloading = applied.display === 'reload';
      if (!list(mine, rowsOf({ items }), { busy: reloading ? { id, on, reloading: true } : null }) || reloading) return;
      const item = find(id);
      if (item) show(mine, { notice: changed(item, { lore: applied.lore === 'next_send', opening: byKinds(item).opening }) });
      return;
    }

    if (key !== 'network') {
      // Told at once; the list follows.
      const locked = key === 'login' ? { canChange: false, items: state.items.map((item) => ({ ...item, locked: 'login' })) } : {};
      return show(mine, { busy: null, notice: failed(key, id, on), ...locked }) ? load() : undefined;
    }
    let fresh = null;
    try { fresh = await api().list(); } catch { /* the list on screen stays */ }
    if (mine !== visit) return;
    const rows = fresh && rowsOf(fresh);
    if (rows && started(rows)) return leave(rows);
    if (rows && !list(mine, rows)) return;
    if (fresh) conclude(mine, { attempt, id, on });
    else { mine.unknown = { attempt, id, on }; show(mine, { busy: null, notice: failed(key, id, on) }); }
  }

  /**
   * Switches one DLC. Call it straight from the click: the platform checks for the player's click,
   * so nothing here waits before set(). Resolves when the switch has ended or the reload is coming.
   */
  function set(id, on) {
    const mine = visit, item = find(id);
    if (!mine || state.busy || !item || (item.locked && !(item.locked === 'default' && on))) return Promise.resolve();
    for (const earlier of [...attempts]) if (earlier.lost) close(earlier);
    const attempt = { open: true, lost: false, note: null, timer: null, scope: state.scope };
    attempts.add(attempt);
    mine.epoch += 1;
    mine.unknown = null;
    let call;
    try {
      call = api().set(id, on, { beforeReload: async () => {
        // Refused once the player has left the chat, or the platform has stopped waiting.
        const still = () => { if (!attempt.open) throw new Error('no longer wanted'); };
        still();
        const saved = await beforeReload({ id, on });
        // The game core's checkpoint() does not throw: it answers { ok: false } when it could not.
        if (saved === false || saved?.ok === false) throw new Error('not saved');
        still();
        writeNote(attempt, id, on);
      } });
    } catch (error) { call = Promise.reject(error); }
    update({ busy: { id, on, reloading: false }, notice: null });
    return settle(mine, attempt, call, id, on);
  }

  // The list belongs to the chat on screen.
  const unlisten = [sdk?.on?.('conversation:switch', () => {
    if (!visit) return;
    for (const attempt of [...attempts]) close(attempt);
    leave();
    if (wanted) void load();
  }),
  // A chat that has just been made is not announced: a new one is told while it is still without a
  // chat, and the first one not at all. Its messages arriving is the sign.
  sdk?.on?.('message:mount', () => {
    if (!visit) return;
    // No list yet: the reading under way asks once more.
    if (visit.scope === null) visit.epoch += 1;
    if (visit.scope !== 'new') return;
    leave();
    void load();
  })];

  return Object.freeze({
    load, set,
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    dismiss() { if (visit) visit.unknown = null; if (state.notice) update({ notice: null }); },
    dispose() {
      if (!visit) return;
      for (const attempt of attempts) {
        // A note already written is for the reload that is coming; a save still under way comes too late.
        if (!attempt.note) attempt.open = false;
      }
      visit = null;
      listeners.clear();
      for (const stop of unlisten) if (typeof stop === 'function') stop();
    },
  });
}
