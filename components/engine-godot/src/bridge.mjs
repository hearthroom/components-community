// Minimal, content-safe bridge between Godot WASM (JavaScriptBridge) and official/game-core.
//
// Security boundary (SOP §4 author content protection):
// - Never exposes raw `sdk`, `window.parent`, `postMessage`, prompts, lorebooks, or regex rules.
// - Exchanges only JSON strings across the WASM boundary and validates all command/step shapes.
// - Existing game.turn.run(steps) stays independent of optional Stage calls and quotes.

import { createPlatformBridge } from '../../../shared/stage-bridge.mjs';
import { createStageText } from '../../../shared/stage-text.mjs';

const PROTOCOL_VERSION = 1;
const EXIT_EVENTS = new Set(['stage:close', 'dispose', 'back']);
const LIFECYCLE = [...EXIT_EVENTS, 'conversation:switch'];

function safeJsonStringify(value) {
  return JSON.stringify(value === undefined ? null : value);
}

function parseJson(text, fallbackError) {
  if (typeof text !== 'string') throw new Error(fallbackError);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(fallbackError);
  }
}

function sanitizeTurnRow(row) {
  if (!row || typeof row !== 'object') return null;
  const out = {
    step: typeof row.step === 'string' ? row.step : '',
    status: typeof row.status === 'string' ? row.status : 'unknown',
    settled: typeof row.settled === 'boolean' ? row.settled : null,
  };
  if (row.channel === 'context' || row.channel === 'main') out.channel = row.channel;
  if (typeof row.error === 'string' && row.error) out.error = row.error;
  if (typeof row.retryAfter === 'number' && Number.isFinite(row.retryAfter)) out.retryAfter = row.retryAfter;
  if (row.delivery === 'not_sent' || row.delivery === 'unknown') out.delivery = row.delivery;
  return out;
}

function sanitizeTurnResult(result) {
  const rows = Array.isArray(result?.rows)
    ? result.rows.map(sanitizeTurnRow).filter(Boolean)
    : [];
  return { rows };
}

function sanitizeSteps(rawSteps) {
  if (!Array.isArray(rawSteps) || rawSteps.length < 1 || rawSteps.length > 16) {
    throw new Error('Steps must be a non-empty array of 1–16 items');
  }
  return rawSteps.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error('Each step must be an object');
    }
    if (typeof item.step !== 'string' || !item.step.trim()) {
      throw new Error('Each step requires a non-empty step id');
    }
    const clean = { step: item.step };
    if (Object.hasOwn(item, 'input') && item.input !== undefined) clean.input = item.input;
    if (typeof item.instance === 'string' && item.instance.length > 0) clean.instance = item.instance;
    return clean;
  });
}

export function createGodotBridge({ sdk, root, game, onExit, mountGen, isActive, onReady, onTransientUpdate }) {
  if (!game || typeof game.dispatch !== 'function') {
    throw new TypeError('createGodotBridge: game is required');
  }
  let closed = false;
  let leaving = false;
  const mounted = () => !closed && (typeof isActive === 'function' ? Boolean(isActive()) : true);
  const active = () => !leaving && mounted();
  let callbacks = null;
  let lastTransient = null;

  function invokeCallback(name, ...args) {
    if (!mounted() || !callbacks) return;
    const fn = callbacks[name];
    if (typeof fn !== 'function') return;
    try {
      fn(...args);
    } catch {
      // Keep the JS adapter isolated from GDScript callback errors.
    }
  }

  // Lifecycle is shared with the author subscriptions. Keep exit delivery
  // alive even when the author unsubscribes or the engine is paused.
  let text = null;
  let restorePosition = null;
  const subscribed = new Set();
  const starting = new Set();
  const platform = sdk && createPlatformBridge({
    // The shared SDK listener tracks conversation switches. Game-core also
    // invalidates on a same-conversation save load, which must not retire budgets.
    sdk, active,
    notify(packet) {
      const event = packet.op === 'event';
      // The shared bridge has already stopped. Fence the legacy command,
      // turn and save entry points before the final notification can reenter.
      const exiting = event && EXIT_EVENTS.has(packet.name);
      if (exiting) leaving = true;
      if (event && packet.name === 'conversation:switch') resetText();
      if (!event || subscribed.has(packet.name)) {
        const deliver = () => {
          if (exiting || active()) invokeCallback('onPlatformJson', safeJsonStringify(packet));
        };
        // A synchronous SDK rejection must not race assignment of the request id.
        if (packet.op === 'done' && starting.has(packet.id)) queueMicrotask(deliver);
        else deliver();
      }
      if (exiting) onExit?.();
    },
  });
  platform?.listen(LIFECYCLE);
  const offRoute = game.on?.('route:invalidate', () => {
    if (!active()) return;
    resetText();
  });

  function resetText() {
    if (!text) return;
    text.destroy();
    text = null;
    restorePosition?.();
    restorePosition = null;
    invokeCallback('onTextReset');
  }

  function textLayer() {
    if (!root?.ownerDocument || !active()) return null;
    if (text) return text;
    const style = root.ownerDocument.defaultView?.getComputedStyle?.(root);
    if (style?.position === 'static') {
      const previous = root.style.position;
      root.style.position = 'relative';
      restorePosition = () => { if (root.style.position === 'relative') root.style.position = previous; };
    }
    text = createStageText({
      root,
      onEditing: value => invokeCallback('onTextEditing', value),
      onEvent: event => invokeCallback('onTextEventJson', safeJsonStringify(event)),
    });
    return text;
  }

  function deliverEvents(events) {
    if (!Array.isArray(events) || events.length === 0) return;
    invokeCallback('onEvents', safeJsonStringify(events));
  }

  function deliverRebuild(state) {
    invokeCallback('onRebuild', safeJsonStringify(state));
  }

  function deliverTurnStep(row) {
    const clean = sanitizeTurnRow(row);
    if (clean) invokeCallback('onTurnStep', safeJsonStringify(clean));
  }

  let pauseRevision = 0;
  let replay = Promise.resolve();
  function deliverPaused(value) {
    const revision = ++pauseRevision;
    if (value || !platform) {
      if (value) platform?.pause();
      invokeCallback('onPaused', Boolean(value));
      return;
    }
    // A second resume can arrive while the interrupted room replay is ending.
    // Serialize replays and notify the scene only when calls are accepted again.
    replay = replay.then(async () => {
      if (!active() || revision !== pauseRevision) return;
      await platform.resume();
      if (revision === pauseRevision) invokeCallback('onPaused', false);
    });
  }

  function deliverMuted(muted) {
    invokeCallback('onMuted', Boolean(muted));
  }

  function deliverCapabilityMissing(info) {
    if (!info || typeof info !== 'object') return;
    invokeCallback('onCapabilityMissing', safeJsonStringify({
      capability: typeof info.capability === 'string' ? info.capability : '',
      ...(typeof info.step === 'string' ? { step: info.step } : {}),
    }));
  }

  function clear() {
    if (closed) return;
    closed = true;
    callbacks = null;
    if (typeof offRoute === 'function') offRoute();
    subscribed.clear();
    platform?.clear();
    resetText();
  }

  function getTransient() {
    return lastTransient;
  }

  function setTransient(data) {
    lastTransient = data === undefined ? null : data;
  }

  const exposed = Object.freeze(Object.assign(Object.create(null), {
    protocolVersion: () => PROTOCOL_VERSION,
    mountGen: () => mountGen,
    getStateJson: () => (active() ? safeJsonStringify(game.state) : 'null'),
    getTurnNo: () => (active() ? Number(game.turnNo || 0) : 0),
    getLocked: () => (active() && typeof game.locked === 'string' ? game.locked : ''),
    getCapabilitiesJson: () => (active() ? safeJsonStringify(game.capabilities ?? {}) : '{}'),

    dispatchJson(name, argsJson) {
      if (!active()) return safeJsonStringify({ ok: false, error: 'Adapter is not active' });
      if (typeof name !== 'string' || !name) {
        return safeJsonStringify({ ok: false, error: 'Command name is required' });
      }
      let args = {};
      if (argsJson !== undefined && argsJson !== null && argsJson !== '') {
        try {
          args = parseJson(String(argsJson), 'Invalid command arguments JSON');
        } catch (error) {
          return safeJsonStringify({ ok: false, error: error.message });
        }
      }
      try {
        return safeJsonStringify(game.dispatch(name, args, { source: 'player' }));
      } catch (error) {
        return safeJsonStringify({ ok: false, error: error instanceof Error ? error.message : 'Command failed' });
      }
    },

    runTurnJson(reqId, stepsJson) {
      const id = typeof reqId === 'string' ? reqId : String(reqId ?? '');
      if (!active()) {
        return safeJsonStringify({ accepted: false, error: 'Adapter is not active' });
      }
      if (!game.turn || typeof game.turn.run !== 'function') {
        return safeJsonStringify({ accepted: false, error: 'Turn API is unavailable' });
      }
      let steps;
      try {
        steps = sanitizeSteps(parseJson(String(stepsJson ?? ''), 'Invalid steps JSON'));
      } catch (error) {
        return safeJsonStringify({ accepted: false, error: error.message });
      }
      // Direct unquoted run per 2026-12-17 game P0 contract (no maxCharge, no quote gate).
      Promise.resolve()
        .then(() => active() && game.turn.run(steps))
        .then((result) => {
          if (!active()) return;
          invokeCallback('onTurnCompleted', id, safeJsonStringify({
            ok: true,
            ...sanitizeTurnResult(result),
            state: game.state,
            turnNo: game.turnNo,
            locked: game.locked ?? null,
          }));
        })
        .catch((error) => {
          if (!active()) return;
          invokeCallback('onTurnCompleted', id, safeJsonStringify({
            ok: false,
            error: error instanceof Error ? error.message : 'Turn failed',
            locked: game.locked ?? null,
          }));
        });
      return safeJsonStringify({ accepted: true, reqId: id });
    },

    getPendingJson() {
      if (!active() || !game.turn || typeof game.turn.pending !== 'function') return 'null';
      return safeJsonStringify(game.turn.pending());
    },

    resumePendingJson(reqId, manual) {
      const id = typeof reqId === 'string' ? reqId : String(reqId ?? '');
      if (!active() || !game.turn || typeof game.turn.resume !== 'function') {
        return safeJsonStringify({ accepted: false, error: 'Resume API is unavailable' });
      }
      Promise.resolve()
        .then(() => active() && game.turn.resume({ manual: Boolean(manual) }))
        .then((result) => {
          if (!active()) return;
          invokeCallback('onTurnCompleted', id, safeJsonStringify({
            ok: true,
            resumed: result !== null,
            ...(result ? sanitizeTurnResult(result) : { rows: [] }),
            state: game.state,
            turnNo: game.turnNo,
            locked: game.locked ?? null,
          }));
        })
        .catch((error) => {
          if (!active()) return;
          invokeCallback('onTurnCompleted', id, safeJsonStringify({
            ok: false,
            error: error instanceof Error ? error.message : 'Resume failed',
            locked: game.locked ?? null,
          }));
        });
      return safeJsonStringify({ accepted: true, reqId: id });
    },

    cancelTurn() {
      if (!active() || !game.turn || typeof game.turn.cancel !== 'function') return false;
      void Promise.resolve(game.turn.cancel()).catch(() => {});
      return true;
    },

    checkpointJson(reqId, payloadJson) {
      const id = typeof reqId === 'string' ? reqId : String(reqId ?? '');
      if (!active() || !game.save || typeof game.save.checkpoint !== 'function') {
        return safeJsonStringify({ accepted: false, error: 'Save API is unavailable' });
      }
      let label;
      if (payloadJson !== undefined && payloadJson !== null && payloadJson !== '') {
        let parsed;
        try {
          parsed = parseJson(String(payloadJson), 'Invalid checkpoint payload JSON');
        } catch (error) {
          return safeJsonStringify({ accepted: false, error: error.message });
        }
        if (typeof parsed === 'string') {
          label = parsed || undefined;
        } else if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          if (typeof parsed.label === 'string' && parsed.label) label = parsed.label;
          if (Object.hasOwn(parsed, 'transient')) {
            lastTransient = parsed.transient;
            onTransientUpdate?.(parsed.transient);
          } else if (!Object.hasOwn(parsed, 'label')) {
            lastTransient = parsed;
            onTransientUpdate?.(parsed);
          }
        }
      }
      Promise.resolve()
        .then(() => active() && game.save.checkpoint(label))
        .then((result) => {
          if (!active()) return;
          const ok = typeof result === 'boolean' ? result : result?.ok !== false;
          const err = result?.reason ?? result?.error;
          invokeCallback('onSaveResult', id, safeJsonStringify({
            ok,
            ...(err ? { error: String(err) } : {}),
          }));
        })
        .catch((error) => {
          if (!active()) return;
          invokeCallback('onSaveResult', id, safeJsonStringify({
            ok: false,
            error: error instanceof Error ? error.message : 'Checkpoint failed',
          }));
        });
      return safeJsonStringify({ accepted: true, reqId: id });
    },

    restoreJson(reqId) {
      const id = typeof reqId === 'string' ? reqId : String(reqId ?? '');
      if (!active() || !game.save || typeof game.save.restore !== 'function') {
        return safeJsonStringify({ accepted: false, error: 'Save API is unavailable' });
      }
      Promise.resolve()
        .then(() => active() && game.save.restore())
        .then((result) => {
          if (!active()) return;
          const ok = typeof result === 'boolean' ? result : result?.ok !== false;
          const err = result?.reason ?? result?.error;
          invokeCallback('onSaveResult', id, safeJsonStringify({
            ok,
            state: game.state,
            turnNo: game.turnNo,
            ...(err ? { error: String(err) } : {}),
          }));
        })
        .catch((error) => {
          if (!active()) return;
          invokeCallback('onSaveResult', id, safeJsonStringify({
            ok: false,
            error: error instanceof Error ? error.message : 'Restore failed',
          }));
        });
      return safeJsonStringify({ accepted: true, reqId: id });
    },

    bridgeVersion: () => platform?.bridgeVersion ?? 0,
    callPlatformJson(id, method, raw, stream = false, managed = false) {
      if (!active() || !platform || starting.has(id)) return false;
      starting.add(id);
      try { return platform.call(id, method, raw, stream, { managed }); }
      finally { starting.delete(id); }
    },
    cancelPlatformRequest: id => active() && !!platform?.cancel(id),
    subscribePlatform(name) {
      if (!active() || !platform) return false;
      subscribed.add(name);
      if (platform.subscribe(name)) return true;
      subscribed.delete(name);
      return false;
    },
    unsubscribePlatform(name) {
      if (!active() || !subscribed.delete(name)) return false;
      return LIFECYCLE.includes(name) || platform.unsubscribe(name);
    },
    openTextInputJson(raw) {
      if (!active() || !callbacks?.onTextEventJson) return false;
      const options = JSON.parse(raw);
      const layer = textLayer();
      if (!layer) return false;
      layer.open(options);
      return true;
    },
    closeTextInput() { if (active()) text?.close(); },
    showText(value, position) {
      const layer = textLayer();
      if (!layer) return false;
      layer.show({ text: value, position });
      return true;
    },
    hideText() { if (active()) text?.hide(); },

    registerCallbacks(cbMap) {
      if (!active() || !cbMap || typeof cbMap !== 'object') return false;
      callbacks = {
        onPlatformJson: cbMap.onPlatformJson,
        onTextEditing: cbMap.onTextEditing,
        onTextEventJson: cbMap.onTextEventJson,
        onTextReset: cbMap.onTextReset,
        onEvents: typeof cbMap.onEvents === 'function' ? cbMap.onEvents : null,
        onRebuild: typeof cbMap.onRebuild === 'function' ? cbMap.onRebuild : null,
        onTurnStep: typeof cbMap.onTurnStep === 'function' ? cbMap.onTurnStep : null,
        onTurnCompleted: typeof cbMap.onTurnCompleted === 'function' ? cbMap.onTurnCompleted : null,
        onSaveResult: typeof cbMap.onSaveResult === 'function' ? cbMap.onSaveResult : null,
        onPaused: typeof cbMap.onPaused === 'function' ? cbMap.onPaused : null,
        onMuted: typeof cbMap.onMuted === 'function' ? cbMap.onMuted : null,
        onCapabilityMissing: typeof cbMap.onCapabilityMissing === 'function' ? cbMap.onCapabilityMissing : null,
      };
      return true;
    },

    notifyReady() {
      if (!active()) return false;
      onReady?.();
      deliverRebuild(game.state);
      return true;
    },
  }));

  return {
    exposed,
    deliverEvents,
    deliverRebuild,
    deliverTurnStep,
    deliverPaused,
    deliverMuted,
    deliverCapabilityMissing,
    getTransient,
    setTransient,
    clear,
  };
}
