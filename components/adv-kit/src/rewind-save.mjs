// Rewind and save protocol for story cards: track which messages are complete,
// identify the page on screen so effects and forks bind to it, read the full
// conversation history at one revision, reserve and settle sends, run archive
// operations, and keep small save-side tables within the platform's size limits.
// No DOM and no story format: parsers, reducers, snapshots and copy come from the card.
// Store ports take a synchronous `get(key, fallback)` and a `set(key, value)` that may
// return a promise. The Hearthroom sandbox kit's store fits, but the kit is a separate
// dependency and is not included here.

import { utf8Bytes } from './gallery.mjs';

function identity(value) { return typeof value === 'string' && value.trim().length > 0; }
// Store setters may be async; their failures are not receipts and must not go unhandled.
function quiet(result) { if (result && typeof result.then === 'function') result.then(null, () => {}); }
function integer(value) { return Number.isSafeInteger(value) && value >= 0; }
function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
function copy(x) { return x === undefined ? x : JSON.parse(JSON.stringify(x)); }
function freeze(value) {
  if (value && typeof value === 'object') { Object.keys(value).forEach((key) => { freeze(value[key]); }); Object.freeze(value); }
  return value;
}
function equal(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => own(b, k) && equal(a[k], b[k]));
}

const UNKNOWN_SOURCE = Object.freeze({ mode: 'unknown', replyKey: null, serverId: null });

/**
 * Message and page identity for one card instance.
 *
 * Listens to `message:new|mount|stream|done`, `conversation:switch` and `dispose`
 * through `on`. `on` may return an unsubscribe function or nothing (the platform has
 * no off), so every handler ignores events after dispose.
 *
 * The card reports what it shows through `producer.setView({ current, content, ... })`,
 * where `current` is a JSON string of `{ id, replyKey, step, steps, serverId?, busy?, paused? }`:
 * `id` is the message row, `replyKey` the card's key for that reply, `step` the beat
 * on screen and `paused` true while a title or menu screen covers the story.
 *
 * @param {{
 *   on: (name: string, cb: (payload: any) => void) => unknown,
 *   isAllowed: (itemId: string, actor: string) => boolean,
 *   archive?: Record<string, Function> | null,
 *   copySnapshot?: (snapshot: unknown) => unknown,
 *   snapshotModes?: string[],
 *   onError?: (error: unknown) => void
 * }} options
 *   `copySnapshot` validates the card's state snapshot and returns a plain copy, or
 *   null to treat it as unknown. Without it snapshots are always unknown. `archive`
 *   (for example `sdk.archive`) is exposed as `host.archive` for createArchiveSession.
 */
export function createRewindHost(options) {
  if (!options || typeof options.on !== 'function' || typeof options.isAllowed !== 'function') throw new TypeError('rewind host ports');
  const copySnapshot = options.copySnapshot || (() => null);
  const modes = options.snapshotModes || ['verified-mounted', 'degraded-last-reply'];
  let disposed = false, generation = 0, conversationId = null, renderEpoch = 0;
  let conversationSource = 'unknown', identityEventSeen = false, identityToken = null, identitySequence = 0;
  let pauseVisits = 0, lastPaused = null, view = null, overlay = null;
  const records = new Map(), effects = new Set(), beatTokens = new WeakSet(), listeners = new Map(), off = [];
  function report(error) { if (typeof options.onError === 'function') { try { options.onError(error); } catch (ignored) { /* reporter failed */ } } }
  function publish(name, payload) { Array.from(listeners.get(name) || []).forEach((fn) => { try { fn(payload); } catch (error) { report(error); } }); }
  function parseCurrent(text) { try { const row = JSON.parse(text); return row && typeof row === 'object' && !Array.isArray(row) ? row : null; } catch (error) { return null; } }
  // The page is done only when the same AI row finished with exactly this content.
  function exactDone(raw) {
    const row = raw && records.get(raw.id);
    return !!(row && row.done && row.role === 'ai' && row.content === view.content && row.serverId === (identity(raw.serverId) ? raw.serverId : null));
  }
  function snapshotFor(raw, page) {
    const source = view && view.stateSource, state = view && view.snapshot;
    const unknown = { snapshot: null, stateSource: UNKNOWN_SOURCE };
    if (!page || !source || modes.indexOf(source.mode) < 0 || source.replyKey !== raw.replyKey || source.serverId !== page.serverId || state == null) return unknown;
    return { snapshot: state, stateSource: { mode: source.mode, replyKey: source.replyKey, serverId: source.serverId } };
  }
  function context() {
    const raw = view && view.current;
    let page = null;
    if (raw && identity(raw.id) && identity(raw.replyKey) && integer(raw.step) && Number.isSafeInteger(raw.steps) && raw.step < raw.steps)
      page = { shellId: raw.id, serverId: identity(raw.serverId) ? raw.serverId : null, replyKey: raw.replyKey, beatIndex: raw.step, done: exactDone(raw) };
    const state = snapshotFor(raw, page);
    return freeze({
      conversationId, conversationSource, generation, busy: !!(raw && raw.busy === true), legacy: view ? view.legacy === true : false,
      page, snapshot: copy(state.snapshot), stateSource: Object.assign({}, state.stateSource), paused: !!(raw && raw.paused === true), pauseVisits,
      overlay: overlay ? overlay.id : null
    });
  }
  function cancelEffect(effect) {
    effect.image.removeEventListener('load', effect.loadedHandler); effect.image.removeEventListener('error', effect.failedHandler); effects.delete(effect);
  }
  function cancelEffects() { Array.from(effects).forEach(cancelEffect); }
  function beatValid(beat) {
    return !!(beat && beatTokens.has(beat) && !disposed && beat.generation === generation && beat.conversationId === conversationId && beat.renderEpoch === renderEpoch && view && view.current &&
      beat.replyKey === view.current.replyKey && beat.shellId === view.current.id && beat.beatIndex === view.current.step && view.current.paused !== true);
  }
  // An effect counts as performed once its image loaded, is visible and the page is done.
  function flushEffects() {
    Array.from(effects).forEach((effect) => {
      if (!beatValid(effect.beat) || overlay || effect.image.isConnected !== true) { cancelEffect(effect); return; }
      if (!effect.loaded) return;
      let visible = false;
      try { visible = effect.isVisible() === true; } catch (error) { report(error); }
      if (!visible) { cancelEffect(effect); return; }
      const current = context();
      if (!current.page || !current.page.done) return;
      cancelEffect(effect);
      publish('performed', freeze({
        conversationId: effect.beat.conversationId, generation: effect.beat.generation, serverId: effect.beat.serverId,
        replyKey: effect.beat.replyKey, replayKey: effect.beat.replayBase + ':' + effect.beat.beatIndex + ':' + effect.actor + ':' + effect.itemId,
        beatIndex: effect.beat.beatIndex, actor: effect.actor, itemId: effect.itemId
      }));
    });
  }
  function changed() { if (!disposed) { publish('context', context()); flushEffects(); } }
  function receive(name, payload) {
    if (disposed || !payload || !identity(payload.id) || ['ai', 'user'].indexOf(payload.role) < 0 || typeof payload.content !== 'string') return;
    const previous = records.get(payload.id), serverId = identity(payload.serverId) ? payload.serverId : null;
    const same = previous && previous.content === payload.content && previous.serverId === serverId && previous.role === payload.role;
    // A remount of identical content keeps its done flag; any change reopens it.
    records.set(payload.id, { role: payload.role, content: payload.content, serverId, done: name === 'message:done' || (name === 'message:mount' && same && previous.done === true) });
    changed();
  }
  function subscribe(name, fn) {
    const unsubscribe = options.on(name, (payload) => { if (!disposed) fn(payload); });
    if (typeof unsubscribe === 'function') off.push(unsubscribe);
  }
  ['message:new', 'message:mount', 'message:stream', 'message:done'].forEach((name) => subscribe(name, (payload) => receive(name, payload)));
  subscribe('conversation:switch', (payload) => {
    identityEventSeen = true; identityToken = null;
    generation++; renderEpoch++; cancelEffects(); overlay = null;
    conversationId = payload && identity(payload.conversationId) ? payload.conversationId : null;
    conversationSource = conversationId ? 'event' : 'unknown';
    records.clear(); view = null; lastPaused = null; pauseVisits = 0; changed();
  });
  function dispose() {
    if (disposed) return;
    disposed = true; identityToken = null; generation++; renderEpoch++; cancelEffects(); overlay = null;
    off.splice(0).forEach((unsubscribe) => { try { unsubscribe(); } catch (error) { report(error); } });
    records.clear(); view = null; publish('dispose'); listeners.clear();
  }
  subscribe('dispose', dispose);
  const host = Object.freeze({
    version: 1, getContext: context, archive: options.archive || null,
    on(name, fn) {
      if (disposed || ['context', 'performed', 'dispose'].indexOf(name) < 0 || typeof fn !== 'function') return () => {};
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
      return () => { const set = listeners.get(name); if (set) set.delete(fn); };
    }
  });
  const producer = Object.freeze({
    /** Token for seeding the conversation id before any switch event arrives. */
    captureInitialIdentity() {
      if (disposed || identityEventSeen || conversationId !== null || overlay) return null;
      identityToken = Object.freeze({ generation, sequence: ++identitySequence });
      return identityToken;
    },
    invalidateInitialIdentity(token) { if (identityToken === token) identityToken = null; },
    seedInitialIdentity(token, id) {
      if (disposed || !token || identityToken !== token || token.generation !== generation || identityEventSeen || conversationId !== null || overlay || !identity(id)) return false;
      identityToken = null; conversationId = id; conversationSource = 'archive-current-seed'; generation++; renderEpoch++; cancelEffects(); changed();
      return true;
    },
    /** `{ current, content, snapshot?, stateSource?, stableReplyKey?, legacy? }`; null clears. */
    setView(input) {
      if (disposed) return;
      const raw = input && parseCurrent(input.current), old = view && view.current;
      if (!raw || !old || raw.replyKey !== old.replyKey || raw.id !== old.id || raw.serverId !== old.serverId || raw.step !== old.step || input.content !== view.content) { renderEpoch++; cancelEffects(); }
      if (raw && typeof raw.paused === 'boolean') { if (raw.paused && lastPaused !== true) pauseVisits++; lastPaused = raw.paused; }
      const source = input && input.stateSource;
      let snap = null;
      if (input && input.snapshot != null) { try { snap = copySnapshot(copy(input.snapshot)); } catch (error) { snap = null; } }
      view = raw ? {
        current: raw, content: input.content, snapshot: snap == null ? null : snap,
        stateSource: source ? { mode: source.mode, replyKey: source.replyKey, serverId: source.serverId } : null,
        stableReplyKey: input.stableReplyKey, legacy: input.legacy === true
      } : null;
      if (!raw || raw.paused === true) cancelEffects();
      changed();
    },
    /** Freeze the page on screen. Null unless the page and its stable key are known. */
    captureBeat() {
      const current = context();
      if (disposed || !identity(conversationId) || !current.page || current.paused || overlay || !identity(view.stableReplyKey) || view.stableReplyKey.length > 160) return null;
      const beat = Object.freeze({
        conversationId, generation, renderEpoch, shellId: current.page.shellId, serverId: current.page.serverId,
        replyKey: current.page.replyKey, replayBase: view.stableReplyKey, beatIndex: current.page.beatIndex
      });
      beatTokens.add(beat);
      return beat;
    },
    /**
     * Report `performed` once `spec.image` loads and is visible on the still-current,
     * finished page. `spec`: `{ image, actor, itemId, isVisible }`.
     */
    watch(beat, spec) {
      if (!beatValid(beat) || overlay || !spec || !spec.image || !identity(spec.actor) || !identity(spec.itemId) || typeof spec.isVisible !== 'function' || !options.isAllowed(spec.itemId, spec.actor)) return false;
      if ((beat.replayBase + ':' + beat.beatIndex + ':' + spec.actor + ':' + spec.itemId).length > 256) return false;
      const effect = { beat, image: spec.image, actor: spec.actor, itemId: spec.itemId, isVisible: spec.isVisible, loaded: false };
      effect.loadedHandler = () => { effect.loaded = true; flushEffects(); };
      effect.failedHandler = () => { cancelEffect(effect); };
      effects.add(effect);
      effect.image.addEventListener('load', effect.loadedHandler); effect.image.addEventListener('error', effect.failedHandler);
      return true;
    },
    /** A panel covering the story opens (`id`) or closes (null). Pending effects drop. */
    setOverlay(id) {
      if (disposed) return;
      identityToken = null;
      overlay = identity(id) ? { id } : null;
      if (overlay) cancelEffects();
      changed();
    },
    invalidateRender() { renderEpoch++; cancelEffects(); },
    hide() { identityToken = null; renderEpoch++; cancelEffects(); view = null; lastPaused = false; overlay = null; changed(); }
  });
  return Object.freeze({ host, producer, dispose });
}

/**
 * Seed the conversation id from the archive list when exactly one entry is current.
 * The flag is a server hint, not proof of which conversation this frame shows.
 *
 * @param {{ archive?: { list(): Promise<{ items: Array<{ id: string, isCurrent?: boolean }> }> },
 *   producer: ReturnType<typeof createRewindHost>['producer'], host: ReturnType<typeof createRewindHost>['host'] }} options
 */
export function startIdentitySeed(options) {
  if (!options || !options.producer || !options.host || typeof options.host.on !== 'function') throw new TypeError('identity seed ports');
  const p = options.producer, token = p.captureInitialIdentity();
  let disposed = false, off = () => {}, request, settled;
  function result(status, reason) { return Object.freeze({ status, source: 'archive.list', reason }); }
  function dispose() { if (disposed) return; disposed = true; p.invalidateInitialIdentity(token); off(); }
  off = options.host.on('dispose', dispose);
  if (!token) settled = Promise.resolve(result('ignored', 'identity-or-generation-already-observed'));
  else {
    try {
      const native = options.archive;
      if (!native || typeof native.list !== 'function') settled = Promise.resolve(result('unavailable', 'no-native-list'));
      else request = native.list();
    } catch (error) { settled = Promise.resolve(result('unavailable', 'native-list-threw')); }
    if (!settled) settled = Promise.resolve(request).then((value) => {
      if (disposed) return result('ignored', 'disposed');
      if (!value || !Array.isArray(value.items)) return result('unavailable', 'invalid-list');
      const current = value.items.filter((row) => row && row.isCurrent === true);
      if (current.length !== 1 || !identity(current[0].id)) return result('unavailable', 'current-not-unique-or-invalid');
      return p.seedInitialIdentity(token, current[0].id) ? result('seeded', 'unique-native-current') : result('ignored', 'expired-token-or-existing-identity');
    }, () => result(disposed ? 'ignored' : 'unavailable', disposed ? 'disposed' : 'native-list-rejected'));
  }
  // There is no request cancellation; release the local listener once settled.
  settled = settled.then((value) => { off(); return value; });
  return Object.freeze({ settled, dispose });
}

/** SHA-256 hex of a string using Web Crypto. */
export async function sha256Hex(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash)).map((x) => x.toString(16).padStart(2, '0')).join('');
}

/**
 * Feeds what the card shows into the rewind host and derives a stable reply key:
 * `reply-sha256:` of server id and content, or `opening-sha256:` of an opening
 * without a server id that matches the expected opening digest.
 *
 * @param {{
 *   read: () => ({ current: string, content: string, visible: boolean, legacy?: boolean, authorityBasis?: string,
 *     epoch?: unknown, snapshot?: unknown, stateSource?: object } | null),
 *   producer: ReturnType<typeof createRewindHost>['producer'],
 *   getContext: () => { conversationId: unknown, generation: number, overlay: unknown },
 *   digest?: (text: string) => Promise<string>,
 *   openingSHA256?: string
 * }} o
 *   `authorityBasis: 'opening-candidate'` marks a snapshot that is only trusted once
 *   the opening digest matches.
 */
export function createViewSync(o) {
  if (!o || typeof o.read !== 'function' || !o.producer || typeof o.getContext !== 'function') throw new TypeError('view sync ports');
  const digest = o.digest || sha256Hex;
  let cache = null, disposed = false, hidden = false;
  function read() {
    const raw = o.read();
    if (!raw || typeof raw.current !== 'string' || typeof raw.content !== 'string') return null;
    return {
      current: raw.current, content: raw.content, legacy: raw.legacy === true, authorityBasis: raw.authorityBasis, epoch: raw.epoch, visible: raw.visible === true,
      snapshot: raw.snapshot ? copy(raw.snapshot) : null, stateSource: raw.stateSource ? copy(raw.stateSource) : null
    };
  }
  function parsed(v) { try { const p = JSON.parse(v.current); return p && typeof p === 'object' && !Array.isArray(p) ? p : null; } catch (error) { return null; } }
  function keyOf(v) {
    const p = parsed(v), server = p && identity(p.serverId) ? p.serverId : null;
    const content = server ? v.content : v.content.replace(/\r\n/g, '\n').trim();
    return { p, server, content, key: JSON.stringify([server, content]) };
  }
  function stamp(v) { const c = o.getContext(); return JSON.stringify([c.conversationId, c.generation, c.overlay, v.epoch, v.current, v.content, v.snapshot, v.stateSource, v.legacy, v.authorityBasis]); }
  function identify(v) {
    const { p, server, content, key } = keyOf(v);
    if (!p || v.legacy) return Promise.resolve(null);
    if (!server && p.serverId !== null) return Promise.resolve(null);
    if (cache && cache.key === key) return cache.promise;
    const entry = { key, stable: null, promise: null };
    cache = entry;
    entry.promise = Promise.resolve().then(() => digest(server ? server + '\u0000' + content : content)).then((hex) => {
      if (typeof hex !== 'string' || !/^[a-f0-9]{64}$/.test(hex)) return null;
      if (!server && hex !== o.openingSHA256) return null;
      entry.stable = (server ? 'reply-sha256:' : 'opening-sha256:') + hex;
      return entry.stable;
    }, () => null);
    return entry.promise;
  }
  function viewInput(v, stable) {
    let source = v.stateSource, snapshot = v.snapshot;
    if (v.authorityBasis === 'opening-candidate' && !(stable && stable.indexOf('opening-sha256:') === 0)) { snapshot = null; source = UNKNOWN_SOURCE; }
    return { current: v.current, content: v.content, legacy: v.legacy, snapshot, stateSource: source, stableReplyKey: stable };
  }
  return Object.freeze({
    /** Push the current view; uses a cached stable key when one is ready. */
    sync() {
      if (disposed) return;
      const v = read();
      if (!v) return;
      if (!v.visible) { hidden = true; o.producer.hide(); return; }
      hidden = false;
      const { key } = keyOf(v);
      o.producer.setView(viewInput(v, cache && cache.key === key ? cache.stable : null));
    },
    /** Resolve the stable key, then capture the beat only if nothing changed meanwhile. */
    captureBeat() {
      if (disposed || hidden) return Promise.resolve(null);
      const v = read();
      if (!v || !v.visible) return Promise.resolve(null);
      const original = stamp(v);
      return identify(v).then((stable) => {
        if (disposed || hidden || !stable) return null;
        const current = read();
        if (!current || !current.visible || stamp(current) !== original) return null;
        o.producer.setView(viewInput(v, stable));
        return o.producer.captureBeat();
      });
    },
    hide() { if (!disposed) { hidden = true; o.producer.hide(); } },
    dispose() { disposed = true; hidden = true; cache = null; }
  });
}

function opResult(status, operation, issued, code) {
  const value = { status, operation, issued };
  if (code) value.code = code;
  return value;
}
function opFailure(error, operation) {
  const known = ['LIMIT_REACHED', 'BUSY', 'UNAUTHORIZED', 'HOST_DENIED', 'RATE_LIMITED', 'INVALID_ARGS'];
  const out = opResult('error', operation, true, error && known.indexOf(error.code) >= 0 ? error.code : 'ERROR');
  if (out.code === 'LIMIT_REACHED' && error.data) {
    out.data = {};
    ['count', 'limit'].forEach((key) => { if (integer(error.data[key])) out.data[key] = error.data[key]; });
  }
  return out;
}
// Settled after the page or conversation went away: keep the real outcome so the
// caller can tell "succeeded, then switched" from "rejected after close".
function opGone(operation, settled, payload) {
  const out = opResult('stale', operation, true);
  out.settled = settled;
  if (settled === 'resolved') out.value = payload; else out.settledCode = opFailure(payload, operation).code;
  return out;
}
function title(value) { return typeof value === 'string' && Array.from(value.trim()).length <= 100 ? value.trim() : null; }

/**
 * Two-step archive operations bound to one conversation generation and one open
 * panel. `prepare` validates and returns a ticket; `confirm(ticket)` calls the archive
 * synchronously, before any await, so it can run inside the user's click.
 * No retries, no automatic deletion, no invented success.
 *
 * @param {{ getContext(): object, archive?: Record<string, Function> | null }} host
 *   `archive` offers list, save, open, start, fork, rename and remove.
 * @param {{ isActive(): boolean }} scope The panel that owns the session. With
 *   createRewindHost: `{ isActive: () => host.getContext().overlay === panelId }` after
 *   `producer.setOverlay(panelId)`.
 * @param {{ forkTarget?: (serverId: string) => boolean }} [ports]
 *   `forkTarget` confirms a server id is an AI message of this conversation, for forks
 *   from a history row instead of the page on screen.
 */
export function createArchiveSession(host, scope, ports) {
  if (!host || typeof host.getContext !== 'function' || !scope || typeof scope.isActive !== 'function') throw new TypeError('archive session ports');
  const forkTarget = ports && typeof ports.forkTarget === 'function' ? ports.forkTarget : null;
  function owned(serverId) { if (!forkTarget || !identity(serverId)) return false; try { return forkTarget(serverId) === true; } catch (error) { return false; } }
  let disposed = false, serial = 0, listSerial = 0, active = null, pending = null, knownIds = new Set();
  const archive = host.archive;
  function readContext() { try { return host.getContext(); } catch (error) { return null; } }
  const initial = readContext(), conversationId = initial && initial.conversationId, generation = initial && initial.generation;
  function live() {
    if (disposed) return null;
    try { if (scope.isActive() !== true) return null; } catch (error) { return null; }
    const c = readContext();
    return c && integer(c.generation) && c.conversationId === conversationId && c.generation === generation ? c : null;
  }
  function available(operation) { return !!archive && typeof archive[operation] === 'function'; }
  function blocked(operation, code) { return opResult('blocked', operation, false, code); }
  function gate(operation) {
    const c = live();
    if (!c) return { error: opResult('stale', operation, false) };
    if (!identity(c.conversationId)) return { error: blocked(operation, 'CONTEXT_UNAVAILABLE') };
    if (c.busy !== false || pending) return { error: blocked(operation, 'BUSY') };
    if (!available(operation)) return { error: blocked(operation, 'UNSUPPORTED') };
    return { context: c };
  }
  function pageKey(c) {
    const p = c && c.page;
    return p && p.done === true && identity(p.serverId) && identity(p.replyKey) && integer(p.beatIndex) ? { serverId: p.serverId, replyKey: p.replyKey, beatIndex: p.beatIndex } : null;
  }
  function targetValid(record, c) {
    if (['open', 'rename', 'remove'].indexOf(record.operation) >= 0) return knownIds.has(record.args[0]);
    if (record.operation !== 'fork') return true;
    if (record.page.history === true) return owned(record.page.serverId);
    const p = pageKey(c);
    return !!p && p.serverId === record.page.serverId && p.replyKey === record.page.replyKey && p.beatIndex === record.page.beatIndex;
  }
  return Object.freeze({
    list() {
      if (!live()) return Promise.resolve(opResult('stale', 'list', false));
      if (!available('list')) return Promise.resolve(blocked('list', 'UNSUPPORTED'));
      const mine = ++listSerial;
      let request;
      try { request = archive.list(); } catch (error) { return Promise.resolve(live() ? opFailure(error, 'list') : opResult('stale', 'list', true)); }
      return Promise.resolve(request).then((value) => {
        if (!live() || mine !== listSerial) return opResult('stale', 'list', true);
        if (!value || !Array.isArray(value.items) || !value.items.every((item) => item && identity(item.id))) return opResult('error', 'list', true, 'INVALID_RESPONSE');
        knownIds = new Set(value.items.map((item) => item.id));
        const out = opResult('ok', 'list', true);
        out.value = value;
        return out;
      }, (error) => (!live() || mine !== listSerial ? opResult('stale', 'list', true) : opFailure(error, 'list')));
    },
    /** `save` [title], `start` 0, `fork` [serverId | { serverId }], `open`/`remove` id, `rename` { id, title }. */
    prepare(operation, target) {
      if (['save', 'open', 'start', 'fork', 'rename', 'remove'].indexOf(operation) < 0) return blocked(operation, 'INVALID_ARGS');
      const check = gate(operation);
      if (check.error) return check.error;
      let args, page = null, name;
      if (operation === 'save') {
        name = target === undefined ? undefined : title(target);
        if (name === null) return blocked(operation, 'INVALID_ARGS');
        args = name === undefined ? [] : [name];
      } else if (operation === 'start') {
        if (target !== 0) return blocked(operation, 'INVALID_ARGS');
        args = [0];
      } else if (operation === 'fork' && target !== null && typeof target === 'object') {
        if (!owned(target.serverId)) return blocked(operation, 'INVALID_TARGET');
        page = { serverId: target.serverId, history: true };
        args = [target.serverId];
      } else if (operation === 'fork') {
        page = pageKey(check.context);
        if (!page || (target !== undefined && target !== page.serverId)) return blocked(operation, 'INVALID_TARGET');
        args = [page.serverId];
      } else if (operation === 'rename') {
        if (!target || !identity(target.id) || !knownIds.has(target.id) || (name = title(target.title)) === null) return blocked(operation, 'INVALID_TARGET');
        args = [target.id, name];
      } else {
        if (!identity(target) || !knownIds.has(target)) return blocked(operation, 'INVALID_TARGET');
        args = [target];
      }
      const ticket = Object.freeze({ operation, sequence: ++serial });
      active = { ticket, operation, args, page };
      return { status: 'ready', ticket };
    },
    confirm(ticket) {
      // An obsolete confirmation must not observe or alter the current request.
      if (disposed || !active || active.ticket !== ticket) return Promise.resolve(blocked(ticket && ticket.operation, 'INVALID_TICKET'));
      const record = active, check = gate(record.operation);
      if (check.error) return Promise.resolve(check.error);
      if (!targetValid(record, check.context)) return Promise.resolve(blocked(record.operation, 'INVALID_TARGET'));
      active = null;
      const mine = {};
      let request;
      pending = mine;
      try {
        // Deliberately no await, promise callback or timer before the archive call.
        request = archive[record.operation].apply(archive, record.args);
      } catch (error) {
        if (pending === mine) pending = null;
        return Promise.resolve(live() ? opFailure(error, record.operation) : opGone(record.operation, 'rejected', error));
      }
      return Promise.resolve(request).then((value) => {
        if (pending === mine) pending = null;
        if (!live()) return opGone(record.operation, 'resolved', value);
        const out = opResult('ok', record.operation, true);
        out.value = value;
        return out;
      }, (error) => {
        if (pending === mine) pending = null;
        return live() ? opFailure(error, record.operation) : opGone(record.operation, 'rejected', error);
      });
    },
    cancel(ticket) {
      if (disposed || !active || active.ticket !== ticket) return false;
      active = null;
      return true;
    },
    dispose() { disposed = true; active = null; listSerial++; }
  });
}

function unknownState(reason) { return { mode: 'unknown', reason, ready: false }; }

/**
 * Reads the whole conversation history at one revision and reduces it with the
 * card's reducer. Also reserves a send against the state it was based on and later
 * settles whether that send was stored.
 *
 * @param {{
 *   history: { capabilities(): { available: boolean },
 *     list(o: { cursor?: string, revision?: string, limit?: number, content?: boolean }): Promise<any>,
 *     onChange?: (cb: (event: { kind?: string, final?: boolean }) => void) => unknown },
 *   reduce: (snapshot: { conversationKey: string, revision: string, items: any[], complete: true },
 *     extra: { hashes: Record<string, string>, openingHash: string | null }) => { mode: string },
 *   digest?: (text: string) => Promise<string>,
 *   opening?: () => string | null,
 *   change?: (state: object) => void,
 *   invalidate?: () => void,
 *   maxItems?: number
 * }} config
 *   `reduce` returns a state whose `mode` is 'ready' when sends may be reserved.
 *   Opening rows (`kind: 'opening'`) are digested into `hashes` by row id.
 */
export function createHistoryReader(config) {
  if (!config || !config.history || typeof config.reduce !== 'function') throw new TypeError('history reader ports');
  const history = config.history, digest = config.digest || sha256Hex, maxItems = config.maxItems || 100000;
  let epoch = 0, readGeneration = 0, scope = 0, disposed = false, off = null, current = unknownState('history');
  let key = null, revision = null, reserved = null, rows = [], readComplete = false, partOpen = false, lastResult = null;
  function changed() { if (config.change) config.change(current); }
  function invalidate(reason) {
    epoch++; readGeneration++; readComplete = false;
    if (reason === 'switch') { partOpen = false; scope++; reserved = null; key = null; revision = null; rows = []; }
    current = unknownState(reason || 'history');
    if (config.invalidate) config.invalidate();
    changed();
  }
  function available() { try { return !!history && history.capabilities().available === true; } catch (e) { return false; } }
  // A send counts as stored once a new user row carries exactly its payload.
  function stored(ticket) { return rows.some((r) => r.role === 'user' && !own(ticket.before, r.id) && r.content === ticket.payload); }
  function overlay(ticket) { return Object.assign({}, ticket.prior, { mode: 'pending', reason: 'pending', ready: false }); }
  async function refresh(keepEpoch) {
    if (disposed) return;
    if (!keepEpoch) invalidate('loading');
    const token = ++readGeneration;
    readComplete = false;
    if (!available()) { current = unknownState('history'); changed(); return current; }
    let limit = 200;
    for (let retry = 0; retry < 2; retry++) {
      try {
        let collected = [], cursor, rev, conv, page;
        const visited = {};
        for (;;) {
          page = await history.list({ cursor, revision: rev, limit, content: true });
          if (disposed || token !== readGeneration) return;
          if (!page || !page.conversationKey || !/^\d+$/.test(page.revision) || !Array.isArray(page.items)) throw Error('HISTORY_INVALID');
          if (!rev) { rev = page.revision; conv = page.conversationKey; }
          if (rev !== page.revision || conv !== page.conversationKey) throw { code: 'HISTORY_STALE' };
          collected = collected.concat(page.items);
          if (collected.length > maxItems) throw { code: 'HISTORY_LIMIT' };
          if (page.complete) { if (page.cursor != null) throw Error('HISTORY_INVALID'); break; }
          if (!page.cursor || visited[page.cursor]) throw Error('HISTORY_CURSOR_INVALID');
          visited[page.cursor] = true; cursor = page.cursor;
        }
        const hashes = {};
        for (let i = 0; i < collected.length; i++) if (collected[i].kind === 'opening' && typeof collected[i].content === 'string') hashes[collected[i].id] = await digest(collected[i].content);
        const openingText = config.opening ? config.opening() : null, openingHash = openingText ? await digest(openingText) : null;
        const result = config.reduce({ conversationKey: conv, revision: rev, items: collected, complete: true }, { hashes, openingHash });
        if (disposed || token !== readGeneration) return;
        if (key && key !== conv) { scope++; reserved = null; epoch++; if (config.invalidate) config.invalidate(); }
        key = conv; revision = rev; rows = collected; readComplete = true; current = result; lastResult = result;
        if (reserved) { if (stored(reserved)) { reserved.observed = true; reserved = null; } else current = overlay(reserved); }
        changed();
        return current;
      } catch (e) {
        if (disposed || token !== readGeneration) return;
        // One retry when the revision moved mid-read, or with smaller pages when too long.
        if (e && e.code === 'HISTORY_STALE' && retry === 0) continue;
        if (e && e.code === 'HISTORY_LIMIT' && retry === 0) { limit = 50; continue; }
        current = unknownState('history'); changed();
        return current;
      }
    }
  }
  function bind() { return { epoch, conversationKey: key, revision }; }
  function matches(binding) { return !!binding && equal(binding, bind()); }
  /** Reserve a send of `payload` against `binding`. Throws when the state moved on. */
  function reserve(binding, payload) {
    if (disposed || reserved || current.mode !== 'ready' || !matches(binding)) throw Error('PAGE_NOT_READY');
    if (typeof payload !== 'string') throw Error('INVALID_PAYLOAD');
    const before = {};
    rows.forEach((r) => { before[r.id] = true; });
    reserved = { epoch, scope, prior: current, bind: binding, payload, before };
    return reserved;
  }
  /**
   * After the send call settles (`result` true, false or unknown), re-read and report
   * `stored`, `failed` (state restored), `unknown` or `pending`.
   */
  async function settle(ticket, result) {
    if (!ticket || ticket.scope !== scope || disposed) return false;
    await refresh();
    if (disposed || ticket.scope !== scope) return false;
    if (ticket.observed || stored(ticket)) { if (reserved === ticket) reserved = null; return { kind: 'stored' }; }
    if (!readComplete) { if (reserved === ticket) reserved = null; return { kind: 'unknown' }; }
    if (result === false) { if (reserved === ticket) reserved = null; current = lastResult; changed(); return { kind: 'failed' }; }
    if (result !== true) { if (reserved === ticket) reserved = null; current = unknownState('history'); changed(); return { kind: 'unknown' }; }
    return { kind: 'pending' };
  }
  // While a reply is streaming the state is "changing"; a final event re-reads.
  // Subscribe before checking availability: a page opened before its conversation
  // exists reports unavailable first, and only the later reset brings history.
  function start() {
    if (!off && history.onChange) {
      try {
        off = history.onChange((event) => {
          if (disposed) return;
          const unavailable = event && event.kind === 'unavailable';
          if (!partOpen || unavailable) invalidate(unavailable ? 'history' : 'changing');
          partOpen = !!event && event.final !== true && !unavailable;
          if (event && event.final === true && !unavailable) refresh(true);
        }) || true;
      } catch (e) { invalidate('history'); return Promise.resolve(); }
    }
    if (!available()) { invalidate('history'); return Promise.resolve(); }
    return refresh();
  }
  return {
    start, refresh, invalidate, bind, matches, reserve, settle,
    state() { return current; },
    pending() { return !!reserved; },
    dispose() { disposed = true; epoch++; scope++; readGeneration++; reserved = null; if (typeof off === 'function') off(); off = null; }
  };
}

/** Text of the user message right before `entry` in `rows`, or '' when an AI row intervenes. */
export function precedingUserText(rows, entry) {
  const at = rows.indexOf(entry);
  for (let n = at - 1; n >= 0; n--) {
    if (rows[n].role === 'user') return rows[n].content;
    if (rows[n].role === 'ai') break;
  }
  return '';
}

function str(v) { return typeof v === 'string' ? v : ''; }
function cut(v, n) { return Array.from(str(v)).slice(0, n).join(''); }

/**
 * Backlog rows from messages. AI messages go through the card's `parse`, which
 * returns `{ beats: [{ t: 'head', head: { day, place, time } } | { t: 'say'|'narr'|'sys', text, who?, name? }], state? }`.
 * A header row is inserted only when day or place changes. The first row of an AI
 * message with a server id carries `fork` for rewinding to it.
 *
 * @param {Array<{ id: unknown, role: string, content: string, serverId?: unknown }>} list
 * @param {(text: string) => any} parse
 * @param {{ decodeUser: (text: string) => string, unitOf?: (state: any) => string }} options
 *   `decodeUser` strips the card's control tags from a player message.
 */
export function logRows(list, parse, options) {
  if (!options || typeof options.decodeUser !== 'function') throw new TypeError('logRows decodeUser');
  const unitOf = options.unitOf || (() => '');
  const rows = [], chips = [], seen = { day: null, place: null, unit: null, chipDay: null };
  (list || []).forEach((m) => {
    if (!m) return;
    if (m.role === 'user') { const u = options.decodeUser(str(m.content)); if (u) rows.push({ k: 'you', text: u, mid: m.id }); return; }
    let p = null;
    try { p = parse(str(m.content)); } catch (e) { p = null; }
    if (!p || !Array.isArray(p.beats)) p = { beats: [{ t: 'narr', text: str(m.content).trim() }] };
    const unit = unitOf(p.state), fork = m.serverId ? String(m.serverId) : null;
    let given = false;
    p.beats.forEach((b) => {
      if (!b) return;
      if (b.t === 'head' && b.head) {
        const h = b.head;
        if (h.day === seen.day && h.place === seen.place) return;
        const at = rows.length;
        rows.push({ k: 'sep', day: h.day, place: h.place, time: h.time, mid: m.id });
        if (unit && unit !== seen.unit) { chips.push({ kind: 'unit', unit, row: at }); seen.unit = unit; }
        if (h.day !== seen.chipDay) { chips.push({ kind: 'day', day: h.day, row: at }); seen.chipDay = h.day; }
        chips.push({ kind: 'place', day: h.day, place: h.place, row: at });
        seen.day = h.day; seen.place = h.place;
        return;
      }
      if ((b.t !== 'say' && b.t !== 'narr' && b.t !== 'sys') || !b.text) return;
      const r = { k: b.t, text: b.text, mid: m.id };
      if (b.t === 'say') { r.who = b.who; r.name = b.name; }
      if (fork && !given) { r.fork = fork; given = true; }
      rows.push(r);
    });
  });
  return { rows, chips };
}

/** Latest header and last spoken or narrated line, for describing a save slot. */
export function latestOf(list, parse, maxChars) {
  const max = maxChars || 40;
  let head = null, last = '';
  for (let i = (list || []).length - 1; i >= 0 && (!head || !last); i--) {
    if (!list[i] || list[i].role !== 'ai') continue;
    let p;
    try { p = parse(str(list[i].content)); } catch (e) { p = null; }
    if (!p) continue;
    if (!head && p.lastHead) head = p.lastHead;
    for (let j = (p.beats || []).length - 1; j >= 0 && !last; j--) { const b = p.beats[j]; if (b && (b.t === 'say' || b.t === 'narr') && b.text) last = b.text; }
  }
  return { day: head ? head.day : null, loc: head ? head.place : '', time: head ? head.time : '', last: cut(last, max) };
}

/**
 * Side table describing archive slots (`{ v: 1, items: { [slotId]: meta } }` under one
 * key). Read and write errors never throw: the archive itself stays the authority.
 *
 * @param {{ get(key: string, fallback: unknown): unknown, set(key: string, value: unknown): void }} store
 * @param {{ key: string, max?: number, lastChars?: number, isFile?: (file: string) => boolean }} options
 *   `isFile` accepts a thumbnail reference; without it thumbnails are dropped.
 */
export function createSlotMeta(store, options) {
  const o = options || {};
  if (!store || typeof store.get !== 'function' || typeof store.set !== 'function' || !identity(o.key)) throw new TypeError('slot meta ports');
  const KEY = o.key, MAX = o.max || 20, LAST = o.lastChars || 40, isFile = o.isFile || (() => false);
  function read() {
    let v;
    try { v = store.get(KEY, null); } catch (e) { return {}; }
    return v && typeof v === 'object' && v.v === 1 && v.items && typeof v.items === 'object' && !Array.isArray(v.items) ? v.items : {};
  }
  function write(items) { try { quiet(store.set(KEY, { v: 1, items })); return true; } catch (e) { return false; } }
  function clean(x) {
    x = x || {};
    return {
      day: Number.isSafeInteger(x.day) ? x.day : null, loc: cut(x.loc, 16), time: cut(x.time, 16),
      file: typeof x.file === 'string' && isFile(x.file) ? x.file : '', last: cut(x.last, LAST), ts: typeof x.ts === 'number' && isFinite(x.ts) ? x.ts : 0
    };
  }
  function snapshot() { const out = {}, cur = read(); for (const k in cur) if (own(cur, k)) out[k] = cur[k]; return out; }
  return Object.freeze({
    read,
    /** Store meta for a slot; keeps the newest `max` by timestamp. */
    put(id, x) {
      if (typeof id !== 'string' || !id) return false;
      const items = snapshot();
      items[id] = clean(x);
      const keep = Object.keys(items).sort((a, b) => (items[b].ts || 0) - (items[a].ts || 0)).slice(0, MAX), out = {};
      keep.forEach((k) => { out[k] = items[k]; });
      return write(out);
    },
    remove(id) { const items = snapshot(); if (!own(items, id)) return true; delete items[id]; return write(items); },
    /** Drop meta for slots the archive no longer lists. */
    prune(ids) {
      const items = snapshot(), keep = {};
      let changed = false;
      (ids || []).forEach((id) => { keep[id] = 1; });
      for (const k in items) if (own(items, k) && !keep[k]) { delete items[k]; changed = true; }
      return changed ? write(items) : true;
    }
  });
}

/**
 * Snapshots per run, sharded over a few save keys so no key passes the platform's
 * per-key size limit. Each run keeps its latest turns plus periodic checkpoints; when
 * a shard is too large the least recently played run loses checkpoints first, then
 * whole, and the current run is trimmed last.
 *
 * @param {{
 *   save: { get(key: string): unknown, set(key: string, value: unknown): Promise<unknown> },
 *   cache?: { get(key: string): unknown, set(key: string, value: unknown): void },
 *   prefix: string,
 *   hash: (text: string) => number,
 *   runOf: (snapshotKey: string) => string,
 *   turnOf: (snapshotKey: string) => number,
 *   newMeta?: (run: string) => object,
 *   shards?: number, maxBytes?: number, keep?: number, every?: number, marks?: number,
 *   debounceMs?: number,
 *   setTimeout?: (fn: () => void, ms: number) => unknown, clearTimeout?: (id: unknown) => void,
 *   onWarn?: (code: string) => void
 * }} o
 *   `save` is the card's cross-device store (for example `sdk.save`); `cache` is an
 *   optional same-device fallback used when the save cannot be read. `onWarn` is
 *   called once when progress could not be saved.
 */
export function createShardStore(o) {
  if (!o || !o.save || typeof o.save.get !== 'function' || typeof o.save.set !== 'function' || !identity(o.prefix) || typeof o.hash !== 'function' || typeof o.runOf !== 'function' || typeof o.turnOf !== 'function') throw new TypeError('shard store ports');
  const KEYS = o.shards || 6, KEEP = o.keep || 8, EVERY = o.every || 10, MARKS = o.marks || 6;
  const later = o.setTimeout || setTimeout, stop = o.clearTimeout || clearTimeout, newMeta = o.newMeta || ((run) => ({ run }));
  let MAX = o.maxBytes || 60000, ok = null, warned = false, timer = null;
  const mem = {}, dirty = {}, loose = {};
  function keyOf(run) { return o.prefix + (Math.abs(o.hash(String(run))) % KEYS); }
  function byTurn(a, b) { return o.turnOf(a) - o.turnOf(b); }
  function shard(k) {
    if (mem[k]) return mem[k];
    let v = null;
    try { v = o.save.get(k); ok = true; } catch (e) { ok = false; }
    if (v == null && o.cache) { try { v = o.cache.get(k); } catch (e) { v = null; } }
    return (mem[k] = v && typeof v === 'object' && v.r ? v : { v: 1, r: {} });
  }
  function entry(run, make) { const sh = shard(keyOf(run)); let e = sh.r[run]; if (!e && make) e = sh.r[run] = { t: 0, s: {} }; return e || null; }
  function trim(e) {
    const ks = Object.keys(e.s).sort(byTurn), recent = ks.slice(-KEEP);
    const marks = ks.filter((k) => o.turnOf(k) % EVERY === 0 && recent.indexOf(k) < 0).slice(-MARKS);
    ks.forEach((k) => { if (recent.indexOf(k) < 0 && marks.indexOf(k) < 0) delete e.s[k]; });
  }
  function fit(sh, keepRun) {
    let guard = 200;
    while (utf8Bytes(JSON.stringify(sh)) > MAX && guard-- > 0) {
      const runs = Object.keys(sh.r).sort((a, b) => (sh.r[a].t || 0) - (sh.r[b].t || 0));
      let done = false;
      for (let i = 0; i < runs.length && !done; i++) {
        const r = runs[i], e = sh.r[r], ks = Object.keys(e.s).sort(byTurn);
        if (r === keepRun && runs.length > 1) continue;
        if (ks.length > 1) { delete e.s[ks[0]]; done = true; }
        else if (r !== keepRun) { delete sh.r[r]; done = true; }
      }
      if (!done) {
        const ek = sh.r[keepRun] && Object.keys(sh.r[keepRun].s);
        if (ek && ek.length > 1) delete sh.r[keepRun].s[ek.sort(byTurn)[0]]; else break;
      }
    }
  }
  function warnOnce(code) { if (warned) return; warned = true; if (o.onWarn) { try { o.onWarn(code); } catch (e) { /* notice only */ } } }
  function schedule(ms) { if (timer != null) stop(timer); timer = later(flush, ms); }
  function flush() {
    if (timer != null) stop(timer);
    timer = null;
    Object.keys(dirty).forEach((k) => {
      const run = dirty[k];
      delete dirty[k];
      const sh = mem[k];
      if (!sh) return;
      fit(sh, run);
      if (o.cache) { try { o.cache.set(k, sh); } catch (e) { /* local cache full */ } }
      if (ok === false) return;
      let request;
      try { request = o.save.set(k, sh); } catch (e) { request = Promise.reject(e); }
      Promise.resolve(request).then(null, (e) => {
        const code = e && e.code;
        if (code === 'RATE_LIMITED') { dirty[k] = run; if (timer == null) timer = later(flush, 5000); return; }
        // Our size estimate disagreed with the platform: tighten and retry.
        if (code === 'INVALID_ARGS') { MAX = Math.max(20000, MAX - 8000); dirty[k] = run; if (timer == null) timer = later(flush, 1000); return; }
        if (code === 'HOST_DENIED') ok = false;
        warnOnce(code || 'ERROR');
      });
    });
  }
  function touch(run, now) { dirty[keyOf(run)] = run; schedule(now ? 0 : o.debounceMs || 1500); }
  return {
    get(k) { const r = o.runOf(k), e = r && entry(r, false); return e && e.s[k] ? copy(e.s[k]) : null; },
    put(k, state) {
      const r = o.runOf(k);
      if (!r || !state) return;
      const e = entry(r, true);
      e.s[k] = copy(state); e.t = Date.now(); trim(e); touch(r, true);
    },
    /** Per-run side record; the same run returns the same object until saved. */
    meta(run) {
      const r = run || '';
      const e = r && entry(r, false);
      if (e && e.m) return e.m;
      return loose[r] || (loose[r] = newMeta(r));
    },
    metaSave(m) { if (!m || !m.run) return; const e = entry(m.run, true); e.m = m; delete loose[m.run]; e.t = Date.now(); touch(m.run, false); },
    /** Every run in every shard. */
    scan() { const out = []; for (let i = 0; i < KEYS; i++) { const sh = shard(o.prefix + i); Object.keys(sh.r).forEach((r) => out.push(sh.r[r])); } return out; },
    flush,
    limit() { return MAX; }
  };
}

/**
 * Remembers how far the player read each reply (content hash -> beat count), keeps
 * the newest `max`, and writes after a quiet period. Beats marked `extra` were
 * inserted at playback and do not count.
 *
 * @param {{ store: { get(key: string, fallback: unknown): unknown, set(key: string, value: unknown): void },
 *   hash: (text: string) => number, key?: string, max?: number, waitMs?: number,
 *   setTimeout?: Function, clearTimeout?: Function }} o
 */
export function createReadPosition(o) {
  if (!o || !o.store || typeof o.hash !== 'function') throw new TypeError('read position ports');
  const KEY = o.key || 'pos', MAX = o.max || 20, WAIT = o.waitMs || 6000;
  const later = o.setTimeout || setTimeout, stop = o.clearTimeout || clearTimeout;
  let pos = null, timer = null;
  function map() { if (!pos) { const p = o.store.get(KEY, null); pos = p && typeof p === 'object' && !Array.isArray(p) ? p : {}; } return pos; }
  function keyOf(text) { return 'p' + o.hash(text); }
  function write() { timer = null; try { quiet(o.store.set(KEY, map())); } catch (e) { /* retried on the next set */ } }
  function counted(play, beat) { let n = 0; for (let i = 0; i < beat && i < play.length; i++) if (!play[i].extra) n++; return n; }
  return {
    get(text) { const n = map()[keyOf(text)]; return typeof n === 'number' && n > 0 ? n : 0; },
    /** `n` is a beat index into `play` when given, otherwise a count. 0 forgets. */
    set(text, n, play) {
      const m = map(), k = keyOf(text);
      if (play) n = counted(play, n);
      if (n > 0) {
        if (m[k] === n) return;
        delete m[k]; m[k] = n;
        const ks = Object.keys(m);
        while (ks.length > MAX) delete m[ks.shift()];
      } else {
        if (!(k in m)) return;
        delete m[k];
      }
      if (timer == null) timer = later(write, WAIT);
    },
    flush() { if (timer != null) { stop(timer); write(); } }
  };
}

/**
 * Call `fn` when the page is hidden or unloaded, so pending writes land.
 * Returns a function that removes the listeners.
 */
export function onLeave(doc, win, fn) {
  const hidden = () => { if (doc.visibilityState === 'hidden') fn(); };
  doc.addEventListener('visibilitychange', hidden);
  win.addEventListener('pagehide', fn);
  return () => { doc.removeEventListener('visibilitychange', hidden); win.removeEventListener('pagehide', fn); };
}
