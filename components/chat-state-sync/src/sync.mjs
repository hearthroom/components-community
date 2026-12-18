// Main bidirectional state synchronizer bridging Hearthroom chat stream state
// (variables.json / sdk.state / [status] / sdk.history) and deterministic code-owned
// rule ledgers (including official/rpg-sheet-kit via applyOps).

import { canonicalJson, cloneJson, digestIdentity, utf8Bytes } from './hash.mjs';
import { isCompleteItem, readHistorySnapshot } from './history-snapshot.mjs';
import { applyStateOps } from './ops.mjs';
import { defineOwnership, extractVariablesData, parseStatusBlock } from './ownership.mjs';
import { createSnapshotStore, DEFAULT_MAX_BYTES, DEFAULT_SAVE_KEY } from './snapshot-store.mjs';

const MAX_STATE_SET_BYTES = 16000;
const MAX_OP_KEYS = 64;

function isOwnershipObj(obj) {
  return !!(obj && typeof obj.filterCodePatch === 'function' && typeof obj.filterModelPatch === 'function' && obj.fields instanceof Map);
}

/**
 * Create a bidirectional chat-to-rules state synchronizer.
 *
 * Guarantees:
 * - One owner per value (`owner: 'code' | 'model'`); undeclared & private card keys rejected.
 * - Rewind, fork (`archive.fork`), regenerate (`replace`), and conversation switch stay aligned.
 * - Revision-pinned paginated `sdk.history.list` with commit-boundary revalidation & scope fence.
 * - 64 KiB rolling-eviction snapshot bucket over a single `sdk.save` key with remount drain.
 * - Atomic, idempotent `applyOps` (native declarative ops + `rpg-sheet-kit` adapter + custom ops).
 * - Zero AI calls, zero billing UI, zero raw history IDs persisted or logged.
 *
 * @param {{
 *   sdk?: any,
 *   schema: Record<string, any> | ReturnType<typeof defineOwnership>,
 *   adapter?: ReturnType<typeof import('./ops.mjs').createRpgSheetAdapter> | null,
 *   opHandlers?: Record<string, Function>,
 *   saveKey?: string,
 *   maxBytes?: number,
 *   keepRecent?: number,
 *   milestoneEvery?: number,
 *   maxMilestones?: number,
 *   debounceMs?: number,
 *   statusBlock?: string | false,
 *   stateConvention?: 'auto' | 'plain' | 'mvu',
 *   modelSourcePriority?: 'state-first' | 'status-first',
 *   extractModelState?: (item: any, currentModelState: Record<string, unknown>) => Record<string, unknown> | null,
 *   pushCodeToState?: boolean,
 *   onWarn?: (info: Record<string, unknown>) => void,
 * }} options
 */
export function createChatStateSync(options) {
  if (!options || typeof options !== 'object') {
    throw new TypeError('createChatStateSync requires an options object');
  }

  const sdk = options.sdk || null;
  const ownership = isOwnershipObj(options.schema) ? options.schema : defineOwnership(options.schema);
  const adapter = options.adapter || null;
  if (adapter) {
    const desc = ownership.getDescriptor(adapter.field);
    if (!desc || desc.owner !== 'code') {
      throw new TypeError(`Adapter field "${adapter.field}" must be declared with owner: "code" in schema`);
    }
  }

  const opHandlers = options.opHandlers || {};
  const statusBlock = options.statusBlock === false ? false : (options.statusBlock || 'status');
  const stateConvention = options.stateConvention || 'auto';
  const modelSourcePriority = options.modelSourcePriority === 'status-first' ? 'status-first' : 'state-first';
  const extractModelState = typeof options.extractModelState === 'function' ? options.extractModelState : null;
  const pushCodeToState = options.pushCodeToState !== false;

  const store = createSnapshotStore({
    save: sdk?.save || null,
    cache: sdk?.cache || null,
    saveKey: options.saveKey || DEFAULT_SAVE_KEY,
    maxBytes: options.maxBytes ?? DEFAULT_MAX_BYTES,
    keepRecent: options.keepRecent,
    milestoneEvery: options.milestoneEvery,
    maxMilestones: options.maxMilestones,
    debounceMs: options.debounceMs,
    onWarn: (info) => emitWarn(info),
  });

  const ownerToken = Symbol('chat-state-sync-owner');
  store.attach(ownerToken);

  const initialAdapterSnapshot = adapter ? cloneJson(adapter.getSnapshot()) : null;

  let codeState = buildInitialCodeState();
  let modelState = ownership.createInitialModel();
  let appliedOpKeys = [];

  let disposed = false;
  let started = false;
  let syncEpoch = 0;
  let readSerial = 0;
  let historyAvailable = false;
  let status = 'idle';
  let transition = 'init';
  let revision = null;
  let streaming = false;
  let violationsCount = 0;

  // Runtime-only anchor identifiers (never exported verbatim)
  let activeConvHash = null;
  let activeMsgKey = null;
  let activeChainHash = null;
  let activeAnchorOrder = 0;

  let partOpen = false;
  const reportedViolationKeys = new Set();
  let unsubHistory = null;
  const unsubSdk = [];
  const listeners = new Set();

  function buildInitialCodeState() {
    const base = ownership.createInitialCode();
    if (adapter && initialAdapterSnapshot != null) {
      base[adapter.field] = cloneJson(initialAdapterSnapshot);
    }
    return base;
  }

  function emitWarn(info) {
    if (typeof options.onWarn === 'function') {
      try { options.onWarn(info); } catch { /* isolate */ }
    }
  }

  function syncAdapterFromCodeState() {
    if (!adapter) return;
    const snap = codeState[adapter.field];
    if (snap && typeof snap === 'object') {
      adapter.loadSnapshot(snap);
    }
  }

  function getMergedState() {
    return cloneJson({ ...codeState, ...modelState });
  }

  function getPublicState() {
    const out = {};
    for (const [key, desc] of ownership.fields.entries()) {
      if (desc.private) continue;
      if (adapter && key === adapter.field) {
        out[key] = adapter.getPublicSummary();
      } else if (desc.owner === 'code') {
        out[key] = cloneJson(codeState[key]);
      } else {
        out[key] = cloneJson(modelState[key]);
      }
    }
    return out;
  }

  function getMeta() {
    const s = store.stats();
    return {
      status,
      transition,
      historyAvailable,
      streaming,
      revision,
      anchorOrder: activeAnchorOrder,
      checkpointCount: s.checkpointCount,
      runCount: s.runCount,
      bucketBytes: s.bytes,
      maxBytes: s.maxBytes,
      violationsCount,
      disposed,
    };
  }

  function notify(extra = {}) {
    if (disposed) return;
    const payload = {
      state: getMergedState(),
      codeState: cloneJson(codeState),
      modelState: cloneJson(modelState),
      meta: getMeta(),
      transition,
      ...extra,
    };
    for (const fn of [...listeners]) {
      try { fn(payload); } catch { /* isolate listener */ }
    }
  }

  function recordViolations(rejected, source) {
    if (!Array.isArray(rejected) || rejected.length === 0) return;
    const ownershipViolations = rejected.filter(
      (r) => r.reason === 'owned_by_code' || r.reason === 'owned_by_model' || r.reason === 'forbidden_key',
    );
    if (ownershipViolations.length > 0) {
      violationsCount += ownershipViolations.length;
      emitWarn({ code: 'OWNERSHIP_VIOLATION', source, violations: cloneJson(ownershipViolations) });
    }
  }

  function pushCodeFieldsToHostState() {
    if (!pushCodeToState || disposed || !sdk?.state || typeof sdk.state.set !== 'function') return;
    try {
      if (typeof sdk.capabilities === 'function' && sdk.capabilities()?.contexts !== true) return;
    } catch {
      return;
    }
    const patch = ownership.toStatePatch(codeState, stateConvention === 'mvu' ? 'mvu' : 'plain');
    if (Object.keys(patch).length === 0) return;
    const bytes = utf8Bytes(JSON.stringify(patch));
    if (bytes > MAX_STATE_SET_BYTES) {
      emitWarn({ code: 'STATE_PATCH_TOO_LARGE', bytes, maxBytes: MAX_STATE_SET_BYTES });
      return;
    }
    try {
      const maybePromise = sdk.state.set(patch);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(null, (err) => {
          const code = err?.code || 'STATE_SET_ERROR';
          if (code === 'NOT_SUPPORTED' || code === 'BUSY') return;
          emitWarn({ code });
        });
      }
    } catch {
      /* ignore synchronous NOT_SUPPORTED / BUSY */
    }
  }

  function persistCurrentCheckpoint() {
    if (disposed || !historyAvailable || status !== 'ready' || !activeConvHash || !activeMsgKey || !activeChainHash) return null;
    return store.putCheckpoint(
      activeConvHash,
      {
        mk: activeMsgKey,
        ch: activeChainHash,
        ord: String(activeAnchorOrder),
        t: Date.now(),
        code: codeState,
        ops: appliedOpKeys,
      },
      ownerToken,
    );
  }

  function extractModelPatchFromRaw(rawObject, source, suppressViolations = false) {
    const extracted = extractVariablesData(rawObject, { convention: stateConvention });
    const filtered = ownership.filterModelPatch(extracted);
    // Suppress false-positive violations for syncToState:true code fields echoed back unchanged by sdk.state
    const realRejected = filtered.rejected.filter((r) => {
      if (r.reason !== 'owned_by_code' || !r.canonicalKey) return true;
      const desc = ownership.getDescriptor(r.canonicalKey);
      if (!desc?.syncToState) return true;
      const echoed = extracted[r.key];
      const expected = codeState[r.canonicalKey];
      return canonicalJson(echoed) !== canonicalJson(expected);
    });
    if (!suppressViolations) {
      recordViolations(realRejected, source);
    }
    return { accepted: filtered.accepted, rejected: realRejected };
  }

  function extractModelPatchFromMessage(item, runningModelState, msgKey = null, suppressViolations = false) {
    const mergedAccepted = {};
    const mergedRejected = [];
    if (item && typeof item.content === 'string' && statusBlock) {
      const parsed = parseStatusBlock(item.content, statusBlock);
      if (parsed.found) {
        const res = ownership.filterModelPatch(parsed.values);
        Object.assign(mergedAccepted, res.accepted);
        mergedRejected.push(...res.rejected);
      }
    }
    if (extractModelState && item) {
      let custom = null;
      try { custom = extractModelState(cloneJson(item), cloneJson({ ...runningModelState, ...mergedAccepted })); } catch { custom = null; }
      if (custom && typeof custom === 'object' && !Array.isArray(custom)) {
        const res = ownership.filterModelPatch(custom);
        Object.assign(mergedAccepted, res.accepted);
        mergedRejected.push(...res.rejected);
      }
    }
    if (mergedRejected.length > 0) {
      if (msgKey) {
        const alreadyReported = reportedViolationKeys.has(msgKey);
        reportedViolationKeys.add(msgKey);
        if (reportedViolationKeys.size > 256) {
          const first = reportedViolationKeys.values().next().value;
          reportedViolationKeys.delete(first);
        }
        if (!alreadyReported && !suppressViolations) {
          recordViolations(mergedRejected, 'reply');
        }
      } else if (!suppressViolations) {
        recordViolations(mergedRejected, 'reply');
      }
    }
    return { accepted: mergedAccepted, rejected: mergedRejected };
  }

  function reconcileModelState(items, annotated, anchorIdx, suppressViolationsUpToIdx = -1) {
    let nextModel = ownership.createInitialModel();
    const stateData = readAuthoritativeStateForAnchor(anchorIdx >= 0 ? items[anchorIdx] : null);
    const suppressAnchorState = anchorIdx >= 0 && anchorIdx <= suppressViolationsUpToIdx;
    const statePatch = stateData ? extractModelPatchFromRaw(stateData, 'sdk.state', suppressAnchorState).accepted : {};

    // Fold [status] blocks from oldest complete AI reply up to anchorIdx, passing the
    // running model accumulator to extractModelState instead of stale pre-reconcile state.
    const statusPatch = {};
    for (let i = 0; i <= anchorIdx; i++) {
      const row = items[i];
      if (!row || row.role !== 'ai' || !isCompleteItem(row)) continue;
      const running = { ...nextModel, ...statePatch, ...statusPatch };
      const msgKey = annotated?.[i]?.msgKey || null;
      const suppress = i <= suppressViolationsUpToIdx;
      const msgRes = extractModelPatchFromMessage(row, running, msgKey, suppress);
      Object.assign(statusPatch, msgRes.accepted);
    }

    if (modelSourcePriority === 'status-first') {
      nextModel = { ...nextModel, ...statePatch, ...statusPatch };
    } else {
      const anchorItem = anchorIdx >= 0 ? items[anchorIdx] : null;
      const hasExactAnchorState = !!(anchorItem && sdk?.state && typeof sdk.state.of === 'function' && sdk.state.of(anchorItem.id) != null);
      if (hasExactAnchorState) {
        nextModel = { ...nextModel, ...statusPatch, ...statePatch };
      } else {
        nextModel = { ...nextModel, ...statePatch, ...statusPatch };
      }
    }

    return nextModel;
  }

  function readAuthoritativeStateForAnchor(anchorItem) {
    if (!sdk?.state) return null;
    try {
      if (anchorItem && typeof sdk.state.of === 'function') {
        const atMsg = sdk.state.of(anchorItem.id);
        if (atMsg && typeof atMsg === 'object') return atMsg;
      }
      if (typeof sdk.state.get === 'function') {
        const cur = sdk.state.get();
        if (cur && typeof cur === 'object') return cur;
      }
    } catch {
      return null;
    }
    return null;
  }

  function findLatestCompleteIndex(items) {
    for (let i = items.length - 1; i >= 0; i--) {
      if (isCompleteItem(items[i])) return i;
    }
    return -1;
  }

  function reconcile(snapshot) {
    const { convHash, items, annotated } = snapshot;
    const prevConvHash = activeConvHash;
    const prevMsgKey = activeMsgKey;
    const prevAnchorOrder = activeAnchorOrder;
    const switchedConv = prevConvHash !== null && prevConvHash !== convHash;

    const anchorIdx = findLatestCompleteIndex(items);
    const tailIncomplete = items.length > 0 && !isCompleteItem(items[items.length - 1]);
    streaming = tailIncomplete;
    revision = snapshot.revision;
    historyAvailable = true;
    status = 'ready';

    // Handle empty conversation (no complete messages yet)
    if (anchorIdx < 0) {
      const emptyMk = digestIdentity(`${convHash}\u0000empty`, 'm');
      const emptyCh = 'ch_empty';
      const existing = store.findByMsgKey(convHash, emptyMk);
      if (existing) {
        codeState = { ...buildInitialCodeState(), ...cloneJson(existing.code) };
        appliedOpKeys = Array.isArray(existing.ops) ? [...existing.ops] : [];
      } else {
        codeState = buildInitialCodeState();
        appliedOpKeys = [];
      }
      syncAdapterFromCodeState();
      modelState = reconcileModelState(items, annotated, -1);
      activeConvHash = convHash;
      activeMsgKey = emptyMk;
      activeChainHash = emptyCh;
      activeAnchorOrder = 0;
      transition = switchedConv ? 'switch' : (prevConvHash === null ? 'init' : (prevAnchorOrder > 0 ? 'rewind' : 'noop'));
      if (transition === 'rewind') {
        store.pruneAfter(convHash, 0, emptyMk, ownerToken);
      }
      persistCurrentCheckpoint();
      notify();
      return getMergedState();
    }

    const headAnn = annotated[anchorIdx];
    const headOrder = Number(headAnn.order) || (anchorIdx + 1);

    // Walk backward from anchorIdx in two strict passes to find the nearest matching checkpoint:
    // Pass 1: exact (convHash, msgKey) match in THIS conversation.
    //   Always takes precedence over cross-conversation chainHash so an established fresh run
    //   advancing along identical scripted text is never hijacked by another run's checkpoint.
    // Pass 2: cross-fork lineage match by chainHash across any conversation, only if Pass 1
    //   found no checkpoint in this conversation (intentionally skipped for bare opening-only
    //   prefix i===0 && kind==='opening', because every archive.start() shares the opening text).
    let matchIdx = -1;
    let matchedCp = null;
    let matchedViaFork = false;

    for (let i = anchorIdx; i >= 0; i--) {
      const exact = store.findByMsgKey(convHash, annotated[i].msgKey);
      if (exact) {
        matchIdx = i;
        matchedCp = exact;
        matchedViaFork = false;
        break;
      }
    }

    if (matchIdx < 0) {
      for (let i = anchorIdx; i >= 0; i--) {
        const allowCrossConvChain = i > 0 || items[i]?.kind !== 'opening';
        if (!allowCrossConvChain) continue;
        const byChain = store.findByChainHash(annotated[i].chainHash, convHash);
        if (byChain) {
          matchIdx = i;
          matchedCp = byChain.checkpoint;
          matchedViaFork = byChain.convHash !== convHash;
          break;
        }
      }
    }

    const prevAnchorStillInHistory = prevMsgKey !== null && !switchedConv && annotated.slice(0, anchorIdx + 1).some((a) => a.msgKey === prevMsgKey);

    if (matchIdx === anchorIdx && matchedCp) {
      // Exact match at current head!
      if (matchedViaFork) {
        // Forked conversation landed on parent's checkpoint via chainHash (or rewound past its fork point)
        codeState = { ...buildInitialCodeState(), ...cloneJson(matchedCp.code) };
        appliedOpKeys = Array.isArray(matchedCp.ops) ? [...matchedCp.ops] : [];
        transition = (!switchedConv && prevConvHash === convHash && headOrder < prevAnchorOrder) ? 'rewind' : 'fork';
      } else if (switchedConv) {
        codeState = { ...buildInitialCodeState(), ...cloneJson(matchedCp.code) };
        appliedOpKeys = Array.isArray(matchedCp.ops) ? [...matchedCp.ops] : [];
        transition = 'switch';
      } else if (prevConvHash === null) {
        // Reload / cold start restoring persisted checkpoint
        codeState = { ...buildInitialCodeState(), ...cloneJson(matchedCp.code) };
        appliedOpKeys = Array.isArray(matchedCp.ops) ? [...matchedCp.ops] : [];
        transition = 'init';
      } else if (headOrder < prevAnchorOrder || (prevMsgKey !== null && prevMsgKey !== headAnn.msgKey)) {
        // Rewound back to an earlier checkpoint!
        codeState = { ...buildInitialCodeState(), ...cloneJson(matchedCp.code) };
        appliedOpKeys = Array.isArray(matchedCp.ops) ? [...matchedCp.ops] : [];
        transition = 'rewind';
      } else {
        // Same anchor, nothing rewound
        transition = 'noop';
      }
      syncAdapterFromCodeState();
    } else if (matchIdx >= 0 && matchIdx < anchorIdx && matchedCp) {
      // Matched an earlier turn in history
      if (matchedViaFork) {
        codeState = { ...buildInitialCodeState(), ...cloneJson(matchedCp.code) };
        appliedOpKeys = Array.isArray(matchedCp.ops) ? [...matchedCp.ops] : [];
        syncAdapterFromCodeState();
        if (!switchedConv && prevConvHash === convHash) {
          transition = headOrder < prevAnchorOrder ? 'rewind' : (!prevAnchorStillInHistory ? 'regenerate' : 'fork');
        } else {
          transition = 'fork';
        }
      } else if (!switchedConv && prevConvHash !== null && !prevAnchorStillInHistory) {
        // Previous head disappeared (rewritten / regenerated / replaced):
        // roll code state cleanly back to matchIdx so discarded reply's ops are undone!
        codeState = { ...buildInitialCodeState(), ...cloneJson(matchedCp.code) };
        appliedOpKeys = Array.isArray(matchedCp.ops) ? [...matchedCp.ops] : [];
        syncAdapterFromCodeState();
        transition = 'regenerate';
      } else if (switchedConv || prevConvHash === null) {
        codeState = { ...buildInitialCodeState(), ...cloneJson(matchedCp.code) };
        appliedOpKeys = Array.isArray(matchedCp.ops) ? [...matchedCp.ops] : [];
        syncAdapterFromCodeState();
        transition = switchedConv ? 'switch' : 'init';
      } else {
        // Normal forward advance from prevMsgKey -> headAnn.msgKey
        transition = 'advance';
      }
    } else if (!switchedConv && prevConvHash !== null && prevAnchorOrder === 0) {
      // Advancing from an empty conversation (order 0) to its first message:
      // preserve pre-message codeState / appliedOpKeys instead of resetting.
      transition = 'advance';
    } else {
      // No matching checkpoint found anywhere in history: brand new conversation or rewound past oldest retained checkpoint
      codeState = buildInitialCodeState();
      appliedOpKeys = [];
      syncAdapterFromCodeState();
      transition = switchedConv ? 'switch' : (prevConvHash === null ? 'init' : 'rewind');
    }

    // Suppress re-counting historical violations already seen on inherited/restored prefix
    // (fork, switch onto existing checkpoint, rewind, or regenerate's unchanged prefix <= matchIdx),
    // while keeping violations active for any new turn (i > matchIdx) or fresh conversation.
    const suppressUpTo = (transition === 'fork' || transition === 'switch' || transition === 'rewind' || transition === 'regenerate') && matchIdx >= 0
      ? matchIdx
      : -1;
    modelState = reconcileModelState(items, annotated, anchorIdx, suppressUpTo);

    activeConvHash = convHash;
    activeMsgKey = headAnn.msgKey;
    activeChainHash = headAnn.chainHash;
    activeAnchorOrder = headOrder;

    // On rewind or regenerate, prune dead future/superseded checkpoints in this run
    // so they cannot linger at the tail or cause budget eviction to drop the live head.
    if (transition === 'rewind' || transition === 'regenerate') {
      store.pruneAfter(convHash, headOrder, headAnn.msgKey, ownerToken);
    }

    // Persist checkpoint at current head (and for forks, anchor it under the new convHash)
    persistCurrentCheckpoint();
    notify();
    return getMergedState();
  }

  /**
   * Read the authoritative pinned-revision history snapshot and reconcile state.
   */
  async function syncNow() {
    if (disposed) return getMergedState();
    const myEpoch = syncEpoch;
    const mySerial = ++readSerial;
    const isCurrent = () => !disposed && myEpoch === syncEpoch && mySerial === readSerial;

    const res = await readHistorySnapshot(sdk?.history, { isCurrent });
    if (!isCurrent()) return getMergedState();

    if (!res.ok) {
      if (res.code === 'HISTORY_UNAVAILABLE') {
        historyAvailable = false;
        status = 'waiting_history';
        notify();
      } else if (res.code !== 'SCOPE_CHANGED') {
        status = 'error';
        emitWarn({ code: res.code });
        notify({ errorCode: res.code });
      }
      return getMergedState();
    }

    return reconcile(res.snapshot);
  }

  function handleHistoryChange(event) {
    if (disposed) return;
    const kind = event?.kind;
    if (kind === 'unavailable') {
      syncEpoch += 1;
      partOpen = false;
      historyAvailable = false;
      status = 'waiting_history';
      activeMsgKey = null;
      activeChainHash = null;
      notify();
      return;
    }
    if (kind === 'reset' && event?.revision == null) {
      // Revision-less reset marks conversation switch in progress; wait for revision-bearing reset.
      syncEpoch += 1;
      partOpen = false;
      historyAvailable = false;
      status = 'waiting_history';
      activeMsgKey = null;
      activeChainHash = null;
      notify();
      return;
    }
    if (event && event.final !== true) {
      if (!partOpen) {
        syncEpoch += 1;
        status = 'changing';
        notify();
      }
      partOpen = true;
      return;
    }
    partOpen = false;
    syncEpoch += 1;
    syncNow();
  }

  function handleConversationSwitch() {
    if (disposed) return;
    syncEpoch += 1;
    partOpen = false;
    // Flush any pending save of the outgoing conversation BEFORE clearing its anchor.
    store.flush(ownerToken);
    historyAvailable = false;
    status = 'waiting_history';
    activeMsgKey = null;
    activeChainHash = null;
    notify();
  }

  function handleStateChange(payload) {
    if (disposed || !payload || typeof payload !== 'object') return;
    if (!payload.data || typeof payload.data !== 'object') return;
    const res = extractModelPatchFromRaw(payload.data, 'state:change');
    if (Object.keys(res.accepted).length === 0) return;
    modelState = { ...modelState, ...res.accepted };
    persistCurrentCheckpoint();
    notify({ source: 'state:change' });
  }

  /**
   * Subscribe to platform SDK events (before checking history availability) and run initial sync.
   */
  async function start() {
    if (disposed || started) return getMergedState();
    started = true;

    if (sdk?.history && typeof sdk.history.onChange === 'function') {
      try {
        const unsub = sdk.history.onChange(handleHistoryChange);
        if (typeof unsub === 'function') unsubHistory = unsub;
      } catch {
        historyAvailable = false;
        status = 'waiting_history';
      }
    }

    if (sdk && typeof sdk.on === 'function') {
      const bind = (event, fn) => {
        try {
          const off = sdk.on(event, fn);
          if (typeof off === 'function') unsubSdk.push(off);
        } catch { /* ignore unsupported event */ }
      };
      bind('conversation:switch', handleConversationSwitch);
      bind('state:change', handleStateChange);
      bind('back', () => { if (!disposed) store.flush(ownerToken); });
      bind('dispose', () => { dispose(); });
    }

    // Check history availability AFTER subscribing so cold-start resets are never missed.
    let avail = false;
    try {
      avail = sdk?.history?.capabilities?.()?.available === true;
    } catch {
      avail = false;
    }

    if (!avail) {
      historyAvailable = false;
      status = 'waiting_history';
      // Still ingest initial sdk.state model values if available while waiting for history.
      const initState = readAuthoritativeStateForAnchor(null);
      if (initState) {
        const res = extractModelPatchFromRaw(initState, 'init.state');
        modelState = { ...modelState, ...res.accepted };
      }
      notify();
      return getMergedState();
    }

    return syncNow();
  }

  /**
   * Apply a direct patch to `owner: 'code'` fields only. Model-owned and undeclared keys are rejected.
   */
  function applyCodePatch(patch, opts = {}) {
    if (disposed) return { ok: false, applied: {}, rejected: [{ reason: 'disposed' }], state: getMergedState() };
    const { accepted, rejected } = ownership.filterCodePatch(patch);
    recordViolations(rejected, 'applyCodePatch');
    if (Object.keys(accepted).length > 0) {
      codeState = { ...codeState, ...accepted };
      if (adapter && Object.prototype.hasOwnProperty.call(accepted, adapter.field)) {
        syncAdapterFromCodeState();
      }
      if (opts.checkpoint !== false) persistCurrentCheckpoint();
      pushCodeFieldsToHostState();
      notify({ source: 'applyCodePatch' });
    }
    return {
      ok: rejected.length === 0,
      applied: accepted,
      rejected,
      state: getMergedState(),
    };
  }

  /**
   * Apply a batch of structured ops atomically against code-owned fields and/or the attached
   * `rpg-sheet-kit` adapter. Supports `idempotencyKey` to prevent duplicate application on remount.
   */
  function applyOps(ops, opts = {}) {
    if (disposed) {
      return { ok: false, applied: [], rejected: [{ index: -1, reason: 'disposed' }], skippedDuplicate: false, state: getMergedState() };
    }
    const idempotencyKey = typeof opts.idempotencyKey === 'string' && opts.idempotencyKey.trim()
      ? opts.idempotencyKey.trim()
      : null;
    if (idempotencyKey && appliedOpKeys.includes(idempotencyKey)) {
      return { ok: true, applied: [], rejected: [], skippedDuplicate: true, state: getMergedState() };
    }
    if (!Array.isArray(ops)) {
      return { ok: false, applied: [], rejected: [{ index: -1, reason: 'invalid_ops' }], skippedDuplicate: false, state: getMergedState() };
    }

    const atomic = opts.atomic !== false;
    const prevCode = cloneJson(codeState);
    const prevAdapterSnap = adapter ? cloneJson(adapter.getSnapshot()) : null;

    let draftCode = cloneJson(codeState);
    const applied = [];
    const rejected = [];

    let rpgOpsSeen = 0;
    const explicitMaxOps = Number.isInteger(opts.opOptions?.maxOps) && opts.opOptions.maxOps > 0
      ? opts.opOptions.maxOps
      : null;

    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      if (!op || typeof op !== 'object' || typeof op.op !== 'string') {
        rejected.push({ index: i, reason: 'invalid_op' });
        if (atomic) {
          if (adapter && prevAdapterSnap) adapter.loadSnapshot(prevAdapterSnap);
          return { ok: false, applied: [], rejected, skippedDuplicate: false, state: getMergedState() };
        }
        continue;
      }

      if (adapter && adapter.handlesOp(op.op)) {
        // Batch contiguous RPG ops so sheet.applyOps() enforces maxOps and emits one batched onChange.
        let end = i + 1;
        while (end < ops.length && ops[end] && typeof ops[end] === 'object' && typeof ops[end].op === 'string' && adapter.handlesOp(ops[end].op)) {
          end += 1;
        }
        const slice = ops.slice(i, end);
        let batchOpOptions = opts.opOptions;
        if (explicitMaxOps !== null) {
          const remaining = explicitMaxOps - rpgOpsSeen;
          if (remaining <= 0) {
            for (let k = i; k < end; k++) {
              rejected.push({ index: k, op: ops[k].op, reason: 'too_many_ops' });
              if (atomic) {
                adapter.loadSnapshot(prevAdapterSnap);
                return { ok: false, applied: [], rejected, skippedDuplicate: false, state: getMergedState() };
              }
            }
            i = end - 1;
            continue;
          }
          batchOpOptions = { ...opts.opOptions, maxOps: remaining };
        }
        const r = adapter.applyOps(slice, { atomic, opOptions: batchOpOptions });
        rpgOpsSeen += slice.length;
        if (r.rejected.length > 0) {
          rejected.push(...r.rejected.map((x) => ({ ...x, index: i + (Number.isInteger(x.index) && x.index >= 0 ? x.index : 0) })));
          if (atomic) {
            adapter.loadSnapshot(prevAdapterSnap);
            return { ok: false, applied: [], rejected, skippedDuplicate: false, state: getMergedState() };
          }
        }
        if (r.applied.length > 0) {
          draftCode[adapter.field] = r.snapshot;
          for (const a of r.applied) {
            applied.push({ index: i + (Number.isInteger(a.index) && a.index >= 0 ? a.index : 0), op: a.op, adapter: true });
          }
        } else if (r.ok) {
          draftCode[adapter.field] = r.snapshot;
        }
        i = end - 1;
        continue;
      }

      const r = applyStateOps(draftCode, ownership, [op], { atomic: true, opHandlers });
      if (!r.ok) {
        const mapped = r.rejected.map((x) => ({ ...x, index: i }));
        recordViolations(mapped, 'applyOps');
        rejected.push(...mapped);
        if (atomic) {
          if (adapter && prevAdapterSnap) adapter.loadSnapshot(prevAdapterSnap);
          return { ok: false, applied: [], rejected, skippedDuplicate: false, state: getMergedState() };
        }
        continue;
      }
      draftCode = r.state;
      applied.push({ index: i, op: op.op, path: r.applied[0]?.path });
    }

    if (rejected.length > 0 && atomic) {
      codeState = prevCode;
      if (adapter && prevAdapterSnap) adapter.loadSnapshot(prevAdapterSnap);
      return { ok: false, applied: [], rejected, skippedDuplicate: false, state: getMergedState() };
    }

    codeState = draftCode;
    if (idempotencyKey) {
      appliedOpKeys.push(idempotencyKey);
      if (appliedOpKeys.length > MAX_OP_KEYS) appliedOpKeys = appliedOpKeys.slice(-MAX_OP_KEYS);
    }
    if (opts.checkpoint !== false) persistCurrentCheckpoint();
    pushCodeFieldsToHostState();
    notify({ source: 'applyOps' });

    return {
      ok: rejected.length === 0,
      applied,
      rejected,
      skippedDuplicate: false,
      state: getMergedState(),
    };
  }

  /**
   * Manually ingest model-owned state from either a plain/MVU object or an AI reply string
   * containing a `[status]` block. Strictly rejects any attempt to overwrite `owner: 'code'` fields.
   */
  function ingestModelState(input) {
    if (disposed) return { ok: false, accepted: {}, rejected: [{ reason: 'disposed' }], state: getMergedState() };
    let res;
    if (typeof input === 'string') {
      const parsed = statusBlock ? parseStatusBlock(input, statusBlock) : { found: false, values: {} };
      res = ownership.filterModelPatch(parsed.values);
      recordViolations(res.rejected, 'ingestModelState');
    } else if (input && typeof input === 'object' && !Array.isArray(input)) {
      res = extractModelPatchFromRaw(input, 'ingestModelState');
    } else {
      return { ok: false, accepted: {}, rejected: [{ reason: 'invalid_input' }], state: getMergedState() };
    }
    if (Object.keys(res.accepted).length > 0) {
      modelState = { ...modelState, ...res.accepted };
      persistCurrentCheckpoint();
      notify({ source: 'ingestModelState' });
    }
    return {
      ok: res.rejected.length === 0,
      accepted: res.accepted,
      rejected: res.rejected,
      state: getMergedState(),
    };
  }

  function checkpoint() {
    if (disposed) return { ok: false, reason: 'disposed' };
    return persistCurrentCheckpoint() || { ok: false, reason: 'no_anchor' };
  }

  function flush() {
    if (disposed) return Promise.resolve({ ok: false, skipped: true, reason: 'disposed' });
    return store.flush(ownerToken);
  }

  function onChange(fn) {
    if (typeof fn !== 'function' || disposed) return () => {};
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    syncEpoch += 1;
    if (typeof unsubHistory === 'function') {
      try { unsubHistory(); } catch { /* ignore */ }
      unsubHistory = null;
    }
    while (unsubSdk.length > 0) {
      const off = unsubSdk.pop();
      try { off(); } catch { /* ignore */ }
    }
    store.detach(ownerToken);
    store.dispose();
    listeners.clear();
  }

  return Object.freeze({
    ownership,
    start,
    syncNow,
    getState: getMergedState,
    getCodeState: () => cloneJson(codeState),
    getModelState: () => cloneJson(modelState),
    getPublicState,
    getMeta,
    applyCodePatch,
    applyOps,
    ingestModelState,
    checkpoint,
    flush,
    onChange,
    dispose,
  });
}
