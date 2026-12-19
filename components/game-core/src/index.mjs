import { assetApi } from './assets.mjs';
import { saveSystem } from './saves.mjs';
import { createSlotSaves } from './slot-save.mjs';
import { clone, commandEngine, executionId, initialMachine } from './state.mjs';
import { turnSystem } from './turn.mjs';

export { hashState } from './state.mjs';
export { TURN_ERROR_CODES } from './errors.mjs';

export function createGame(def, sdk, options = {}) {
  if (typeof def.id !== 'string' || !/^[a-z0-9-]{2,32}$/.test(def.id) ||
      !Number.isSafeInteger(def.saveVersion) || def.saveVersion < 1) {
    throw new TypeError('A game needs a valid id and positive save version');
  }
  if (options.seed !== undefined && typeof options.seed !== 'string') throw new TypeError('Seed must be a string');
  const mainReplyTimeoutMs = options.mainReplyTimeoutMs ?? 15_000;
  if (!Number.isSafeInteger(mainReplyTimeoutMs) || mainReplyTimeoutMs < 1) {
    throw new TypeError('Main reply timeout must be a positive number of milliseconds');
  }
  const seed = options.seed ?? executionId();
  const engine = commandEngine(def);
  const machine = initialMachine(def, seed);
  const listeners = new Map();
  const unavailable = new Set();
  let archives = false;
  let archiveCheck;
  let shared = false;
  let queuedRestore = false;

  function emit(type, fields) {
    const listenersForType = listeners.get(type);
    if (!listenersForType?.size) return;
    for (const listener of [...listenersForType]) {
      try { listener(clone({ type, ...fields })); } catch { /* presentation errors cannot interrupt a commit */ }
    }
  }

  function capabilities() {
    let canSave = false;
    if (sdk.save?.keys) {
      try { sdk.save.keys(); canSave = true; } catch { /* missing or not yet hydrated */ }
    }
    return {
      contexts: Boolean(sdk.capabilities?.().contexts && sdk.context && sdk.batch),
      cardTools: Boolean(sdk.message?.capabilities().tools),
      saves: canSave,
      archive: archives,
      shared,
    };
  }

  async function probe() {
    const jobs = [];
    if (sdk.archive?.list && !archives) {
      archiveCheck ??= sdk.archive.list().then(() => { archives = true; }, () => { archiveCheck = undefined; });
      jobs.push(archiveCheck);
    }
    if (sdk.shared?.read && options.sharedProbeKey && !shared) {
      jobs.push(sdk.shared.read(options.sharedProbeKey).then(() => { shared = true; }, () => {}));
    }
    await Promise.all(jobs);
    const observed = capabilities();
    for (const capability of def.requires ?? []) {
      if (observed[capability]) unavailable.delete(capability);
      else if (!unavailable.has(capability)) {
        unavailable.add(capability);
        emit('capability:missing', { capability });
      }
    }
  }

  // slots: true keeps each game in its own compressed save key (2.0 save slots); the save
  // layer works unchanged on a virtual save object. Off, saves use the 1.x keys as before.
  if (options.slots !== undefined && typeof options.slots !== 'boolean') throw new TypeError('slots must be a boolean');
  const slots = options.slots && sdk.save ? createSlotSaves(sdk.save, { game: def.id }) : null;
  const saveSdk = slots ? Object.assign(Object.create(sdk), { save: slots.save }) : sdk;
  const runtime = {
    def, sdk: saveSdk, engine, machine, emit, capabilities, probe, slots,
    componentSaveVersions: clone({ 'official/game-core': 1, ...options.componentSaveVersions }),
    replayBase: machine, base: { kind: 'initial', seed, g: 0 }, rows: [], carry: [], sentThrough: 0,
    execution: executionId(), revision: 0, epoch: 0, restoreEpoch: null, busy: false, broken: false, disposed: false, routeReady: true, progressLock: null, missingSave: null,
    get restoring() { return runtime.restoreEpoch !== null && runtime.restoreEpoch === runtime.epoch; },
    adopt(next, base, rows = [], original = next, execution = executionId(), sentThrough = next.g, notify = true) {
      runtime.machine = next;
      runtime.routeReady = true;
      runtime.missingSave = null;
      runtime.replayBase = original;
      runtime.base = base;
      runtime.rows = rows;
      runtime.carry = [];
      runtime.execution = execution;
      runtime.sentThrough = sentThrough;
      runtime.broken = false;
      runtime.revision++;
      if (notify) emit('state:change', { reason: 'restore', events: [] });
    },
    commit(name, args, source) {
      try {
        const row = { name, args: clone(args ?? null), source, g: runtime.machine.g + 1, turn: runtime.machine.turn };
        const result = engine.apply(runtime.machine, row);
        runtime.machine = result.machine;
        runtime.rows.push(row);
        runtime.revision++;
        runtime.clearRetryable?.();
        for (const event of result.events) emit(event.type, event);
        emit('state:change', { reason: 'command', source, events: result.events });
        if (source === 'player' && !runtime.busy && !runtime.restoring) {
          runtime.onPlayerDispatch?.();
        }
        return { ok: true, events: result.events };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'Command failed' };
      }
    },
  };

  const saves = saveSystem(runtime);
  const { turn, ai } = turnSystem(runtime, saves, mainReplyTimeoutMs);
  const assets = assetApi(options.assetManifest, emit);
  runtime.onPlayerDispatch = () => saves.onPlayerDispatch();

  function flushBeforeHideOrClose() {
    if (runtime.disposed || runtime.progressLock) return;
    if (!runtime.flushLiveTurn?.({ sync: true })) {
      void saves.flushForLifecycle({ detach: true, sync: true });
    }
  }
  const onVisibilityChange = () => {
    if (globalThis.document?.visibilityState === 'hidden') flushBeforeHideOrClose();
  };
  const cleanupLifecycle = [];
  if (typeof globalThis.addEventListener === 'function' && typeof globalThis.removeEventListener === 'function') {
    globalThis.addEventListener('pagehide', flushBeforeHideOrClose);
    globalThis.addEventListener('beforeunload', flushBeforeHideOrClose);
    cleanupLifecycle.push(() => {
      globalThis.removeEventListener('pagehide', flushBeforeHideOrClose);
      globalThis.removeEventListener('beforeunload', flushBeforeHideOrClose);
    });
  }
  if (typeof globalThis.document?.addEventListener === 'function' && typeof globalThis.document?.removeEventListener === 'function') {
    globalThis.document.addEventListener('visibilitychange', onVisibilityChange);
    cleanupLifecycle.push(() => {
      globalThis.document?.removeEventListener?.('visibilitychange', onVisibilityChange);
    });
  }

  function restoreAfterNavigation() {
    flushBeforeHideOrClose();
    saves.abortEpochWaits();
    runtime.routeReady = false;
    runtime.missingSave = null;
    runtime.epoch++;
    runtime.revision++;
    runtime.clearRetryable?.();
    runtime.abortNarration?.('conversation_changed');
    emit('route:invalidate', { reason: 'navigation' });
    if (runtime.busy) {
      queuedRestore = true;
      void turn.cancel({ discardPending: false });
    } else void saves.api.restore();
  }

  runtime.afterTurn = () => {
    if (!queuedRestore) return;
    queuedRestore = false;
    void saves.api.restore();
  };
  sdk.on?.('conversation:switch', (payload) => {
    flushBeforeHideOrClose();
    saves.conversation(payload?.conversationId);
    restoreAfterNavigation();
  });
  sdk.on?.('back', restoreAfterNavigation);
  sdk.on?.('dispose', () => {
    if (runtime.disposed) return;
    flushBeforeHideOrClose();
    for (const off of cleanupLifecycle.splice(0)) {
      try { off(); } catch { /* ignore listener teardown errors */ }
    }
    saves.abortEpochWaits();
    runtime.disposed = true;
    runtime.routeReady = false;
    runtime.epoch++;
    runtime.clearRetryable?.();
    runtime.abortNarration?.('disposed');
    void turn.cancel({ discardPending: false });
    emit('route:invalidate', { reason: 'dispose' });
    emit('dispose', {});
    listeners.clear();
  });
  sdk.on?.('ready', () => { void probe(); });
  queueMicrotask(() => { void probe(); });

  return {
    get state() { return clone(runtime.machine.state); },
    get derived() { return def.derive?.(clone(runtime.machine.state)); },
    get turnNo() { return runtime.machine.turn; },
    get capabilities() { return capabilities(); },
    get locked() { return runtime.progressLock?.rows.at(-1).error ?? null; },
    dispatch(name, args, { source = 'player' } = {}) {
      if (runtime.busy) return { ok: false, error: 'A turn is in progress' };
      if (runtime.restoring) return { ok: false, error: 'A restore is in progress' };
      if (!runtime.routeReady || saves.stateBehind()) return { ok: false, error: 'Restore or start a new game first' };
      return runtime.commit(name, args, source);
    },
    on(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      const group = listeners.get(type);
      group.add(listener);
      if (type === 'save:missing' && runtime.missingSave) {
        const missing = runtime.missingSave;
        queueMicrotask(() => {
          if (group.has(listener) && runtime.missingSave === missing) {
            try { listener(clone(missing)); } catch { /* Match live event delivery. */ }
          }
        });
      }
      if (type === 'capability:missing') {
        queueMicrotask(() => {
          if (!group.has(listener)) return;
          for (const capability of unavailable) {
            try { listener({ type, capability }); } catch { /* keep presentation isolated */ }
          }
        });
      }
      return () => group.delete(listener);
    },
    log: () => clone(runtime.rows),
    replay: (rows) => clone(engine.replay(runtime.replayBase, clone(rows)).state),
    turn, ai, save: saves.api, assets,
  };
}
