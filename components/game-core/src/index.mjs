import { createPresence } from './presence.mjs';
import { assetApi } from './assets.mjs';
import { CHANNEL_MARK, channelSystem } from './channel.mjs';
import { saveSystem, answered } from './saves.mjs';
import { createSlotSaves } from './slot-save.mjs';
import { readSaveLimits, watchWrites } from './save-limits.mjs';
import { MAX_KEYS, SLOT_KEYS } from './slot-store.mjs';
import { turnError } from './errors.mjs';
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
      archiveCheck ??= answered(sdk.archive.list()).then(() => { archives = true; }, () => { archiveCheck = undefined; });
      jobs.push(archiveCheck);
    }
    if (sdk.shared?.read && options.sharedProbeKey && !shared) {
      jobs.push(answered(sdk.shared.read(options.sharedProbeKey)).then(() => { shared = true; }, () => {}));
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

  // slots: true (or { label }) keeps each game in its own compressed save key (1.1 save
  // slots); the save layer works unchanged on a virtual save object. Off, saves use the 1.x
  // keys as before. label(state) names the game at every write, so the autosave and the
  // copies made from it read "Day 2, night" and not a turn number.
  const slotOptions = options.slots;
  if (slotOptions !== undefined && typeof slotOptions !== 'boolean' &&
    !(slotOptions && typeof slotOptions === 'object' && (slotOptions.label === undefined || typeof slotOptions.label === 'function'))) {
    throw new TypeError('slots must be a boolean or { label(state), max }');
  }
  // max: how many of the card's save keys may be used before no new slot is taken.
  const slotMax = slotOptions?.max;
  if (slotMax !== undefined && !(Number.isInteger(slotMax) && slotMax >= 1 && slotMax <= MAX_KEYS)) {
    throw new TypeError(`slots.max must be a whole number from 1 to ${MAX_KEYS}`);
  }
  const slotLabel = typeof slotOptions?.label === 'function' ? () => {
    try {
      const name = slotOptions.label(clone(runtime.machine.state));
      return typeof name === 'string' && name.trim() ? name.trim().slice(0, 100) : undefined;
    } catch {
      return undefined;
    }
  } : undefined;
  // The stage's save limits, read once: 64 KB a value on an older stage, a total shared by every
  // key on a newer one.
  const saveLimits = readSaveLimits(sdk.save);
  const traffic = watchWrites(sdk.save);
  // save:usage fires when a write leaves the playing game's slot at 80% or more of the room it has.
  const slots = slotOptions && sdk.save ? createSlotSaves(traffic.save, { game: def.id, name: slotLabel, limits: saveLimits, max: slotMax, storage: options.storage,
    guard: () => { try { return sdk.capabilities?.().saveGuard === true; } catch { return false; } }, onWrite: ({ key, bytes }) => {
    const percent = Math.round((bytes / Math.max(1, slots.store.room(key))) * 100);
    if (percent >= 80) emit('save:usage', { key, bytes, percent });
  } }) : null;
  const saveSdk = Object.create(sdk, { save: { value: slots?.save ?? traffic.save } });
  let restoreEpoch = null;
  const afterRestore = [];
  const runtime = {
    def, sdk: saveSdk, storage: options.storage, engine, machine, emit, capabilities, probe, slots, saveLimits, recentWrites: traffic.recent,
    componentSaveVersions: clone({ 'official/game-core': 1, ...options.componentSaveVersions }),
    replayBase: machine, base: { kind: 'initial', seed, g: 0 }, rows: [], carry: [], sentThrough: 0,
    execution: executionId(), revision: 0, epoch: 0, turns: 0, routes: 0, busy: false, broken: false, disposed: false, routeReady: true, progressLock: null, missingSave: null,
    get restoreEpoch() { return restoreEpoch; },
    set restoreEpoch(epoch) { restoreEpoch = epoch; if (epoch === null) for (const go of afterRestore.splice(0)) go(); },
    /** Resolves once no restore is running. */
    restored: async () => { while (runtime.restoring) await new Promise((resolve) => { afterRestore.push(resolve); }); },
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

  // When the save being played was last written (slots only): a save that sat unchanged
  // for a while is not being played in another tab right now.
  runtime.savedAt = () => slots?.active()?.savedAt ?? null;
  // definition.channel (multi-context-table tableChannel()): seats that remember through the
  // card stream. Needs save slots; off on hosts without sdk.channel.
  const channel = channelSystem(def, sdk, slots, { seats: (options) => saves.lastCalls(options), listing: (conversation) => saves.listing(conversation),
    epoch: () => runtime.epoch });
  runtime.channel = channel;
  const saves = saveSystem(runtime);
  runtime.presence = createPresence({ storage: options.storage, ...(options.locks === undefined ? {} : { locks: options.locks }), name: () => {
    const conversation = slots?.active()?.conversation;
    return conversation ? `hg:${def.id}:${conversation}` : null;
  } });
  const { turn, ai } = turnSystem(runtime, saves, mainReplyTimeoutMs);
  const assets = assetApi(options.assetManifest, emit);
  runtime.onPlayerDispatch = () => { saves.opened(); saves.onPlayerDispatch(); };

  // game.slots (slots: true), the way game saves work: each conversation plays one slot, its
  // autosave, written every turn. A save is a copy in another slot that turns never touch;
  // loading copies it back into the autosave, so it can be loaded again. Every change runs
  // between turns and writes the playing game first.
  let slotOps = Promise.resolve();
  function slotOp(run) {
    const next = slotOps.then(run);
    slotOps = next.catch(() => {});
    return next.finally(() => emit('slots:change', {}));
  }
  function checkKey(key) {
    if (!SLOT_KEYS.includes(key)) throw turnError('invalid_plan', 'Not a save slot');
  }
  function readyToSwitch(pass = null) {
    if (runtime.busy) throw turnError('BUSY', 'A turn is in progress');
    if (!saves.canSwitch(pass)) throw turnError('not_ready', 'Restore the game first');
    if (slots.unsettled()) throw turnError('slot_busy', 'This game has a turn that has not settled');
  }
  // For the conversation it was asked in: one that waited behind another while the player went
  // to another conversation does not touch the game there.
  // While the chat's save is still being read, what is on the screen is not the game that would be
  // replaced: that of the chat before, or none yet. Refused at once, not kept for when it is there.
  async function replaceOp(run) {
    if (runtime.restoring || runtime.turning) throw turnError('not_ready', 'The save of this conversation is still being read');
    const { routes } = runtime;
    return slotOp(() => {
      if (routes !== runtime.routes) throw turnError('not_ready', 'Another conversation was opened meanwhile');
      return run();
    });
  }
  // The player replaces the game: what would keep the conversation from being played on is passed
  // over with it. A turn still waiting for its result is not; the player retries that first.
  async function readyToReplace() {
    const { epoch } = runtime;
    const pass = runtime.busy || slots.unsettled() ? null : await saves.passOver().catch((error) => {
      throw epoch === runtime.epoch ? error : turnError('not_ready', 'Another game or conversation was opened meanwhile');
    });
    readyToSwitch(pass);
    return pass;
  }
  async function storePlaying() {
    const saved = await saves.storePlaying();
    if (!saved?.ok) throw turnError(saved?.reason === 'over-budget' ? 'save_over_budget' : 'save_unavailable', 'The game could not be saved');
  }
  // After a load or a new game: the new game is written, then the replaced game's turn
  // journals are dropped. A finished journal is preferred over a checkpoint that is not
  // further along, and the game just loaded or started usually is not, so a reload would
  // bring the replaced game back. Written first, so a failed write leaves the replaced game
  // whole rather than half gone.
  // The player may turn to another chat while it is written: only the replaced game's own slot is
  // tidied then, never the chat now on the screen, whose AI may be answering.
  async function replacePlaying() {
    const { routes } = runtime;
    const replaced = slots.active();
    await storePlaying();
    if (routes === runtime.routes) await saves.clearPending(undefined, true);
    else await slots.retire(replaced);
  }
  // The stream follows a load or a new game now when it can; if it cannot (a call still
  // stopping, the network), the next turn does it first.
  async function moveStream() {
    try { await channel.settle(); } catch { /* owed in the slot; the next turn settles it */ }
  }
  // A turn started while the new game is being written waits for that; the caller hears of a failure.
  function writeReplaced() {
    const written = (async () => { await replacePlaying(); await moveStream(); })();
    runtime.replacing = written.catch(() => {});
    return written;
  }
  // game.save.startNew() keeps its 1.x shape (sync, true or false). A chat that already
  // has a slot replaces its game there in the background; a chat only opening the card takes
  // no slot until its first turn. A turn started meanwhile waits for it; if the write fails,
  // that turn writes the new game.
  // The platform deletes the records no line of the stream reaches. A new game that replaces none
  // of this chat's own may stand beside earlier progress the player can still take back (a fork, a
  // save that was deleted), so it only owes the move: its first AI call makes it.
  // A game started before its chat could be read has its place now, and owes the same.
  runtime.placed = () => channel.owe(null);
  function startNewInSlot(seed, options) {
    const replacing = Boolean(slots.active()?.key) && !slots.unsettled();
    if (!saves.start(seed, options)) return false;
    channel.owe(null);
    if (!replacing) return true;
    const epoch = runtime.epoch;
    runtime.replacing = slotOp(async () => {
      if (runtime.epoch !== epoch) return;
      await replacePlaying();
      await moveStream();
    }).catch(() => {});
    return true;
  }
  const slotApi = slots && {
    list() {
      const current = slots.active()?.key;
      try { return slots.store.list().map((row) => (row.legacy ? row : { ...row, current: row.key === current })); } catch { return []; }
    },
    usage() {
      try { return slots.store.usage(); } catch { return null; }
    },
    /** Save a copy of the playing game into key, or the first free slot; resolves to the key.
     * A slot that holds a game is replaced only with { overwrite: true }. */
    saveAs: (key, { label, overwrite = false } = {}) => slotOp(async () => {
      readyToSwitch();
      await storePlaying();
      const target = key ?? slots.store.freeKey();
      if (!target) throw turnError('slots_full', 'No free save slot');
      checkKey(target);
      // The copy carries a stream checkpoint, so loading it brings the seats' memory back to
      // this moment. A checkpoint the slot replaces is dropped once the copy is written.
      const replaced = slots.channelMark(target);
      const mark = await channel.checkpoint();
      try {
        await slots.copyTo(target, { label, overwrite, keys: { [CHANNEL_MARK]: mark } });
      } catch (error) {
        // No copy holds the checkpoint: drop it so it does not push out a real save's.
        await channel.unpin(mark);
        throw error;
      }
      await channel.unpin(replaced);
      return target;
    }),
    /** Play the game saved in key: it replaces the game in this conversation's slot, and the
     * save itself stays as it is. Progress not saved elsewhere is replaced. The slot being played
     * changes nothing. */
    load: (key) => replaceOp(async () => {
      checkKey(key);
      if (slots.active()?.key === key) return;
      const pass = await readyToReplace();
      slots.checkPlayable(key);
      let saved;
      try { saved = slots.savedGame(key); } catch (error) { throw error?.code ? error : turnError('slot_unreadable', 'That slot cannot be read'); }
      await saves.adoptSlot(saved, pass);
      channel.owe(saved.channel);
      // Written now so a reload resumes the loaded game; if this write fails, the loaded game
      // is still being played and its next turn writes it.
      await writeReplaced();
    }),
    /** Start a new game in this conversation's slot, replacing the one being played. */
    startNew: ({ seed } = {}) => replaceOp(async () => {
      const pass = await readyToReplace();
      if (!slots.canWrite()) throw turnError('slots_full', 'No free save slot');
      const replacing = Boolean(slots.active()?.key);
      if (!saves.startNewGame(seed, pass)) throw turnError('not_ready', 'A new game cannot start now');
      channel.owe(null);
      // A chat with no slot yet takes one at its first turn.
      if (replacing) await writeReplaced();
    }),
    /** Delete a slot; 'legacy' deletes every 1.x save key. The playing game's slot stays. */
    remove: (key) => slotOp(async () => {
      if (key === 'legacy') return slots.store.removeLegacy();
      checkKey(key);
      if (key === slots.active()?.key) throw turnError('invalid_plan', 'This slot holds the game being played');
      const mark = slots.channelMark(key);
      await slots.store.remove(key);
      await channel.unpin(mark);
    }),
  };

  function flushBeforeHideOrClose() {
    if (runtime.disposed || runtime.progressLock) return;
    if (!runtime.flushLiveTurn?.({ sync: true })) {
      void saves.flushForLifecycle({ detach: true, sync: true });
    }
  }
  const onVisibilityChange = () => {
    if (globalThis.document?.visibilityState === 'hidden') flushBeforeHideOrClose();
    else if (globalThis.document?.visibilityState === 'visible') saves.forgetReads();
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

  // turning: from the moment the chat is left until the reading of the next one has begun (after the
  // turn on its way was stopped, if there was one).
  function restoreAfterNavigation() {
    runtime.turning = true;
    flushBeforeHideOrClose();
    saves.abortEpochWaits();
    runtime.routeReady = false;
    runtime.missingSave = null;
    runtime.epoch++;
    runtime.routes++;
    runtime.revision++;
    runtime.clearRetryable?.();
    runtime.abortNarration?.('conversation_changed');
    emit('route:invalidate', { reason: 'navigation' });
    if (runtime.busy) {
      queuedRestore = true;
      void turn.cancel({ discardPending: false });
    } else restoreNow();
  }
  function restoreNow() {
    void saves.api.restore();
    runtime.turning = false;
  }

  runtime.afterTurn = () => {
    if (!queuedRestore) return;
    queuedRestore = false;
    restoreNow();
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
      // The calls a new game is about to pass over keep only its AI waiting.
      if (!runtime.routeReady || (saves.stateBehind() && !saves.learning())) return { ok: false, error: 'Restore or start a new game first' };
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
    turn, ai, save: slotApi ? { ...saves.api, startNew: startNewInSlot } : saves.api, assets,
    ...(slotApi ? { slots: slotApi } : {}),
  };
}
