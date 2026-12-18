// Gallery core: a bounded set of unlocked item ids and a guarded state switch
// for settings such as themes. No DOM, no catalog, no copy: the card supplies the
// allowed entries, the storage port and whatever it renders. A store from the
// Hearthroom sandbox kit fits the store port; the kit is not part of this component.

const ID = /^[a-z][a-z0-9-]{0,63}$/;

function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function integer(value) { return typeof value === 'number' && isFinite(value) && value >= 0 && Math.floor(value) === value; }
function identity(value) { return (typeof value === 'string' && value.trim() !== '') || (typeof value === 'number' && isFinite(value)); }

/** UTF-8 byte length of a string without TextEncoder. */
export function utf8Bytes(text) {
  let size = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 128) size++;
    else if (code < 2048) size += 2;
    else if (code >= 0xD800 && code <= 0xDBFF && i + 1 < text.length && text.charCodeAt(i + 1) >= 0xDC00 && text.charCodeAt(i + 1) <= 0xDFFF) { size += 4; i++; }
    else size += 3;
  }
  return size;
}

/**
 * Bounded collection of unlocked ids, stored as one JSON value under one key.
 *
 * @param {{ get(key: string, fallback: unknown): unknown, set(key: string, value: unknown): unknown, available?: boolean }} store
 *   Key/value port with a synchronous get. `set` may return a promise; its outcome is
 *   ignored, so a successful set is never treated as a durability receipt.
 * @param {Array<{ id: string, actor: string }>} allowedEntries Ids the card may unlock and who may unlock each.
 * @param {{ key: string, field?: string, maxBytes?: number, maxItems?: number }} options
 */
export function createGallery(store, allowedEntries, options) {
  const opts = options || {};
  const key = opts.key, field = opts.field || 'items', limit = opts.maxBytes || 8192, maxItems = opts.maxItems || 64;
  if (!store || typeof store.get !== 'function' || typeof store.set !== 'function') throw new TypeError('gallery store port');
  if (typeof key !== 'string' || !key) throw new TypeError('gallery key');
  if (!Array.isArray(allowedEntries) || !allowedEntries.length || allowedEntries.length > maxItems) throw new TypeError('gallery permission catalog');
  const permitted = Object.create(null);
  allowedEntries.forEach((entry) => {
    if (!object(entry) || typeof entry.id !== 'string' || !ID.test(entry.id) || typeof entry.actor !== 'string' || !entry.actor || permitted[entry.id]) throw new TypeError('gallery permission entry');
    permitted[entry.id] = entry.actor;
  });
  function storage() { return store.available === false ? 'local-fallback' : 'unconfirmed'; }
  function result(status, ids) { return { status, ids: ids.slice(), storage: storage(), durability: 'unknown' }; }
  function load() {
    let raw, text, data;
    try { raw = store.get(key, null); } catch (e) { return { status: 'read-error', ids: [] }; }
    if (raw == null) return { status: 'empty', ids: [], data: { schemaVersion: 1, [field]: [] } };
    if (!object(raw)) return { status: 'invalid', ids: [] };
    try {
      text = JSON.stringify(raw);
      if (typeof text !== 'string') return { status: 'invalid', ids: [] };
      if (utf8Bytes(text) > limit) return { status: 'oversized', ids: [] };
      data = JSON.parse(text);
    } catch (e) { return { status: 'invalid', ids: [] }; }
    if (!object(data)) return { status: 'invalid', ids: [] };
    if (data.schemaVersion !== 1) return { status: 'unsupported', ids: [] };
    if (!Array.isArray(data[field]) || data[field].length > maxItems) return { status: 'invalid', ids: [] };
    const ids = [];
    // Ids dropped from the catalog are skipped but kept stored, so adding one back restores it.
    let invalid = false;
    data[field].forEach((id) => {
      if (typeof id !== 'string' || !ID.test(id)) invalid = true;
      else if (permitted[id] && ids.indexOf(id) < 0) ids.push(id);
    });
    if (invalid) return { status: 'invalid', ids };
    return { status: 'ok', ids, data };
  }
  // A performed event counts only for the exact finished page it was captured on.
  function eligible(event, context) {
    if (!object(event) || !object(context) || !object(context.page) || context.page.done !== true) return false;
    if (!identity(context.conversationId) || event.conversationId !== context.conversationId) return false;
    if (!integer(context.generation) || event.generation !== context.generation) return false;
    if (!integer(context.page.beatIndex) || event.beatIndex !== context.page.beatIndex) return false;
    // Both null is valid for an opening without a server id; undefined or mismatched ids are not.
    if (context.page.serverId !== null && !identity(context.page.serverId)) return false;
    if (event.serverId !== context.page.serverId) return false;
    if (typeof event.replayKey !== 'string' || !event.replayKey.trim() || event.replayKey.length > 256) return false;
    return typeof event.itemId === 'string' && !!permitted[event.itemId] && permitted[event.itemId] === event.actor;
  }
  return Object.freeze({
    read() { const state = load(); return result(state.status, state.ids); },
    recordPerformed(event, context) {
      if (!eligible(event, context)) return result('ignored', []);
      const state = load();
      if (state.status !== 'ok' && state.status !== 'empty') return result(state.status, state.ids);
      if (state.ids.indexOf(event.itemId) >= 0) return result('duplicate', state.ids);
      const next = state.data, ids = state.ids.concat(event.itemId);
      next[field] = next[field].concat(event.itemId);
      try {
        if (utf8Bytes(JSON.stringify(next)) > limit) return result('oversized', state.ids);
        const pending = store.set(key, next);
        // An async store is awaited; recordPerformed then returns a promise of the same result.
        if (pending && typeof pending.then === 'function') {
          return Promise.resolve(pending).then(() => result('recorded', ids), () => result('write-error', state.ids));
        }
      } catch (e) { return result('write-error', state.ids); }
      return result('recorded', ids);
    }
  });
}

/**
 * Guarded switch between selectable states (for example a theme). A newer select
 * always wins over a slower earlier load; selection waits while an IME composition
 * is open; hiding cancels an uncommitted load and showing again re-selects.
 *
 * @param {{
 *   has(id: string): boolean,
 *   load(id: string): unknown | Promise<unknown>,
 *   commit(id: string, value: unknown): void,
 *   clear(): void,
 *   transition?: { run(kind: string, commit: () => void): unknown, cancel(): void, state(): { phase: string, committed: boolean } }
 * }} ports `load` resolves to a falsy value or throws when the state cannot be shown.
 */
export function createSwitch(ports) {
  if (!ports || typeof ports.has !== 'function' || typeof ports.load !== 'function' || typeof ports.commit !== 'function' || typeof ports.clear !== 'function') throw new TypeError('switch ports');
  const tr = ports.transition || null;
  let live = true, current = null, wanted, hasSelection = false, request = 0, loading = false, composing = false, deferred = null, visible = true, error = '';
  function covering() { return !!tr && tr.state().phase === 'cover'; }
  function cancel() { if (tr) tr.cancel(); }
  function run(kind, fn) { if (tr) tr.run(kind, () => { if (live) fn(); }); else fn(); }
  function reset() { current = null; ports.clear(); }
  async function select(id, options) {
    const { transition: kind = 'fade', force = false } = options || {};
    if (!live) return;
    if (composing) { deferred = [id, { transition: kind, force }]; return; }
    if (hasSelection && wanted === id && !force && (loading || current === id || covering() || !!error)) return;
    wanted = id; hasSelection = true;
    const ticket = ++request, previous = current;
    loading = false; cancel();
    if (!id || !ports.has(id)) { reset(); error = ''; return; }
    loading = true;
    try {
      const value = await ports.load(id);
      if (!live || ticket !== request) return;
      if (!value) throw Error('switch:load');
      loading = false;
      run(previous ? kind : 'none', () => { if (ticket === request) { current = id; error = ''; ports.commit(id, value); } });
    } catch (e) {
      if (live && ticket === request) { loading = false; reset(); error = e && e.message || 'switch:load'; }
    }
  }
  return {
    select,
    setVisible(value) {
      if (!live) return;
      visible = !!value;
      if (!visible) {
        ++request; loading = false;
        if (tr) { const s = tr.state(); if (!s.committed && s.phase !== 'reveal') tr.cancel(); }
      } else if (wanted && current !== wanted) select(wanted, { transition: 'none', force: true });
    },
    compositionStart() {
      composing = true;
      if (loading || covering()) {
        deferred = [wanted, { transition: 'none', force: true }];
        ++request; loading = false; cancel();
      }
    },
    compositionEnd() {
      composing = false;
      if (deferred) { const args = deferred; deferred = null; select(args[0], args[1]); }
    },
    state() { return { wanted, current, loading, error, visible, composing }; },
    dispose() { if (!live) return; live = false; ++request; deferred = null; cancel(); }
  };
}
