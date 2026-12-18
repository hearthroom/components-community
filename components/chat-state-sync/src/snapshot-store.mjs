// 64 KiB budgeted snapshot bucket store over a single sdk.save key, with LRU run
// eviction, periodic milestone retention, debounced coalescing, serialized write
// queue, and owner-fenced remount drain (adapted from star-sugar lifecycle.cjs +
// reader.js + adv-kit shard store). Never stores raw conversationKey or history.id.

import { cloneJson, utf8Bytes } from './hash.mjs';

export const DEFAULT_SAVE_KEY = 'chat_state_sync';
export const DEFAULT_MAX_BYTES = 58000;
const HARD_MAX_BYTES = 65000;
const MIN_MAX_BYTES = 16384;
const SAVE_KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function orderNumber(ord) {
  const n = Number(ord);
  return Number.isFinite(n) ? n : 0;
}

function emptyBucket() {
  return { v: 1, runs: {} };
}

function sanitizeBucket(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.v !== 1) return emptyBucket();
  if (!raw.runs || typeof raw.runs !== 'object' || Array.isArray(raw.runs)) return emptyBucket();
  const runs = {};
  for (const convHash of Object.keys(raw.runs)) {
    if (UNSAFE_KEYS.has(convHash) || typeof convHash !== 'string' || !convHash) continue;
    const entry = raw.runs[convHash];
    if (!entry || typeof entry !== 'object' || !Array.isArray(entry.cps)) continue;
    const cps = [];
    for (const cp of entry.cps) {
      if (!cp || typeof cp !== 'object') continue;
      if (typeof cp.mk !== 'string' || !cp.mk || typeof cp.ch !== 'string' || !cp.ch) continue;
      cps.push({
        mk: cp.mk,
        ch: cp.ch,
        ord: typeof cp.ord === 'string' ? cp.ord : String(cp.ord ?? 0),
        t: typeof cp.t === 'number' && Number.isFinite(cp.t) ? cp.t : 0,
        code: cp.code && typeof cp.code === 'object' && !Array.isArray(cp.code) ? cloneJson(cp.code) : {},
        ...(cp.model && typeof cp.model === 'object' && !Array.isArray(cp.model) && Object.keys(cp.model).length > 0 ? { model: cloneJson(cp.model) } : {}),
        ...(Array.isArray(cp.ops) && cp.ops.length > 0 ? { ops: cp.ops.filter((x) => typeof x === 'string').slice(-64) } : {}),
      });
    }
    if (cps.length > 0) {
      runs[convHash] = {
        t: typeof entry.t === 'number' && Number.isFinite(entry.t) ? entry.t : 0,
        cps,
      };
    }
  }
  return { v: 1, runs };
}

/**
 * Create a single-key, 64 KiB-budgeted checkpoint store with serialized writes and remount drain.
 *
 * @param {{
 *   save?: { get: (key: string) => unknown, set: (key: string, value: unknown) => Promise<unknown> } | null,
 *   cache?: { get: (key: string) => unknown, set: (key: string, value: unknown) => void } | null,
 *   saveKey?: string,
 *   maxBytes?: number,
 *   keepRecent?: number,
 *   milestoneEvery?: number,
 *   maxMilestones?: number,
 *   debounceMs?: number,
 *   setTimeout?: typeof setTimeout,
 *   clearTimeout?: typeof clearTimeout,
 *   onWarn?: (info: { code: string, bytes?: number, maxBytes?: number }) => void,
 * }} [options]
 */
export function createSnapshotStore(options = {}) {
  const save = options.save || null;
  const cache = options.cache || null;
  const saveKey = options.saveKey || DEFAULT_SAVE_KEY;
  if (typeof saveKey !== 'string' || !SAVE_KEY_RE.test(saveKey)) {
    throw new TypeError(`Invalid saveKey "${String(saveKey)}": must match ${SAVE_KEY_RE}`);
  }

  let maxBytes = Number.isSafeInteger(options.maxBytes) && options.maxBytes > 0
    ? Math.min(options.maxBytes, HARD_MAX_BYTES)
    : DEFAULT_MAX_BYTES;
  const keepRecent = Number.isSafeInteger(options.keepRecent) && options.keepRecent >= 1 ? options.keepRecent : 12;
  const milestoneEvery = Number.isSafeInteger(options.milestoneEvery) && options.milestoneEvery >= 1 ? options.milestoneEvery : 10;
  const maxMilestones = Number.isSafeInteger(options.maxMilestones) && options.maxMilestones >= 0 ? options.maxMilestones : 6;
  const debounceMs = Number.isSafeInteger(options.debounceMs) && options.debounceMs >= 0 ? options.debounceMs : 300;
  const later = options.setTimeout || setTimeout;
  const stop = options.clearTimeout || clearTimeout;

  let activeOwner = Symbol('default-owner');
  let saveUnavailable = !save || typeof save.set !== 'function';
  let warnedHostDenied = false;
  let dirty = false;
  let dirtyVersion = 0;
  let persistedVersion = 0;
  let activeRunHint = null;
  let activeMkHint = null;
  let debounceTimer = null;
  let retryTimer = null;
  let retryReason = null;
  let inFlight = null;
  const queue = [];

  function warn(info) {
    if (typeof options.onWarn === 'function') {
      try { options.onWarn(info); } catch { /* isolate reporter */ }
    }
  }

  function loadInitialBucket() {
    let raw = null;
    if (save && typeof save.get === 'function') {
      try {
        raw = save.get(saveKey);
      } catch (err) {
        const code = err?.code || 'HOST_DENIED';
        if (code === 'HOST_DENIED') {
          saveUnavailable = true;
          if (!warnedHostDenied) {
            warnedHostDenied = true;
            warn({ code: 'HOST_DENIED' });
          }
        }
      }
    }
    if (raw == null && cache && typeof cache.get === 'function') {
      try { raw = cache.get(saveKey); } catch { raw = null; }
    }
    return sanitizeBucket(raw);
  }

  let bucket = loadInitialBucket();

  function trimRun(runEntry, keepMsgKey = null) {
    if (!runEntry || !Array.isArray(runEntry.cps) || runEntry.cps.length <= keepRecent) return;
    const cps = runEntry.cps;
    const recentStart = Math.max(0, cps.length - keepRecent);
    const recent = cps.slice(recentStart);
    const older = cps.slice(0, recentStart);
    const milestones = [];
    for (let i = 0; i < older.length; i++) {
      if (orderNumber(older[i].ord) % milestoneEvery === 0) milestones.push(older[i]);
    }
    const keptMilestones = maxMilestones > 0 ? milestones.slice(-maxMilestones) : [];
    const next = [...keptMilestones, ...recent];
    if (keepMsgKey && !next.some((c) => c.mk === keepMsgKey)) {
      const live = cps.find((c) => c.mk === keepMsgKey);
      if (live) {
        next.push(live);
        next.sort((a, b) => orderNumber(a.ord) - orderNumber(b.ord));
      }
    }
    runEntry.cps = next;
  }

  function fitBudget(sourceBucket, keepConvHash, keepMsgKey = null) {
    const targetBucket = cloneJson(sourceBucket);
    let bytes = utf8Bytes(JSON.stringify(targetBucket));
    if (bytes <= maxBytes) return { ok: true, bytes, bucket: targetBucket };

    let totalItems = Object.keys(targetBucket.runs).length;
    for (const ck of Object.keys(targetBucket.runs)) totalItems += targetBucket.runs[ck].cps.length;
    let guard = totalItems + 10;

    while (bytes > maxBytes && guard-- > 0) {
      const convKeys = Object.keys(targetBucket.runs).sort(
        (a, b) => (targetBucket.runs[a].t || 0) - (targetBucket.runs[b].t || 0),
      );
      let evicted = false;

      // Pass 1: drop oldest checkpoint from LRU non-current run that has >1 checkpoints
      for (const ck of convKeys) {
        if (ck === keepConvHash) continue;
        const entry = targetBucket.runs[ck];
        if (entry.cps.length > 1) {
          entry.cps.shift();
          evicted = true;
          break;
        }
      }

      // Pass 2: drop entire LRU non-current run
      if (!evicted) {
        for (const ck of convKeys) {
          if (ck === keepConvHash) continue;
          delete targetBucket.runs[ck];
          evicted = true;
          break;
        }
      }

      // Pass 3: trim oldest non-active checkpoint from current run, NEVER evicting keepMsgKey
      if (!evicted && keepConvHash && targetBucket.runs[keepConvHash]) {
        const cur = targetBucket.runs[keepConvHash];
        if (cur.cps.length > 1) {
          const dropIdx = keepMsgKey ? cur.cps.findIndex((c) => c.mk !== keepMsgKey) : 0;
          if (dropIdx >= 0) {
            cur.cps.splice(dropIdx, 1);
            evicted = true;
          }
        }
      }

      if (!evicted) break;
      bytes = utf8Bytes(JSON.stringify(targetBucket));
    }

    if (bytes > maxBytes) {
      return { ok: false, code: 'SNAPSHOT_TOO_LARGE', bytes, maxBytes };
    }
    return { ok: true, bytes, bucket: targetBucket };
  }

  function isOwnerValid(owner) {
    return owner === undefined || owner === activeOwner;
  }

  function clearTimers() {
    if (debounceTimer !== null) {
      stop(debounceTimer);
      debounceTimer = null;
    }
    if (retryTimer !== null) {
      stop(retryTimer);
      retryTimer = null;
      retryReason = null;
    }
  }

  function attach(owner) {
    if (owner == null) throw new TypeError('owner token required');
    if (activeOwner && activeOwner !== owner) {
      detach(activeOwner);
    }
    activeOwner = owner;
    return owner;
  }

  function detach(owner) {
    if (owner === activeOwner) {
      activeOwner = null;
      clearTimers();
    }
    for (let i = queue.length - 1; i >= 0; i--) {
      if (queue[i].owner === owner) {
        const job = queue.splice(i, 1)[0];
        for (const r of job.waiters) r({ ok: false, skipped: true, reason: 'detached' });
      }
    }
    // An issued SDK write cannot be cancelled; release the detached owner's waiters now
    // while keeping serialization until the host settles the in-flight write.
    if (inFlight && inFlight.owner === owner) {
      const oldWaiters = inFlight.waiters.splice(0);
      for (const r of oldWaiters) r({ ok: false, skipped: true, reason: 'detached' });
    }
  }

  function settleJob(job, result) {
    const waiters = job.waiters.splice(0);
    for (const r of waiters) r(result);
  }

  async function drain() {
    if (inFlight || queue.length === 0) return;
    const job = queue.shift();
    if (!isOwnerValid(job.owner)) {
      settleJob(job, { ok: false, skipped: true, reason: 'detached' });
      drain();
      return;
    }

    inFlight = job;
    const writingVersion = dirtyVersion;
    job.writingVersion = writingVersion;
    try {
      const fit = fitBudget(bucket, job.keepRun || activeRunHint, job.keepMk || activeMkHint);
      if (!fit.ok) {
        warn({ code: 'SNAPSHOT_TOO_LARGE', bytes: fit.bytes, maxBytes: fit.maxBytes });
        settleJob(job, fit);
        return;
      }

      bucket = fit.bucket;
      const payload = cloneJson(bucket);
      if (cache && typeof cache.set === 'function') {
        try { cache.set(saveKey, payload); } catch { /* local cache full */ }
      }

      if (saveUnavailable || !save || typeof save.set !== 'function') {
        persistedVersion = writingVersion;
        if (dirtyVersion === writingVersion) dirty = false;
        settleJob(job, { ok: true, persisted: false, cached: !!(cache && typeof cache.set === 'function'), bytes: fit.bytes });
        return;
      }

      await save.set(saveKey, payload);
      persistedVersion = writingVersion;
      if (dirtyVersion === writingVersion) dirty = false;
      settleJob(job, { ok: true, persisted: true, bytes: fit.bytes });
    } catch (err) {
      const code = typeof err?.code === 'string' ? err.code : 'SAVE_ERROR';
      if (code === 'HOST_DENIED') {
        saveUnavailable = true;
        if (!warnedHostDenied) {
          warnedHostDenied = true;
          warn({ code: 'HOST_DENIED' });
        }
        settleJob(job, { ok: false, code: 'HOST_DENIED' });
        return;
      }
      if (code === 'RATE_LIMITED') {
        dirty = true;
        const delayMs = Number.isFinite(err?.retryAfterMs)
          ? Math.max(50, err.retryAfterMs)
          : (Number.isFinite(err?.data?.retryAfter) ? Math.max(50, err.data.retryAfter * 1000) : 4000);
        if (retryTimer === null && isOwnerValid(job.owner)) {
          const retryOwner = job.owner;
          const retryKeep = job.keepRun;
          const retryKeepMk = job.keepMk;
          retryReason = 'RATE_LIMITED';
          retryTimer = later(() => {
            retryTimer = null;
            retryReason = null;
            if (dirty && isOwnerValid(retryOwner)) {
              enqueueFlush(retryOwner, retryKeep, retryKeepMk);
            }
          }, delayMs);
        }
        settleJob(job, { ok: false, code: 'RATE_LIMITED', retryScheduled: true });
        return;
      }
      if (code === 'INVALID_ARGS' && maxBytes > MIN_MAX_BYTES) {
        maxBytes = Math.max(MIN_MAX_BYTES, maxBytes - 8192);
        dirty = true;
        warn({ code: 'INVALID_ARGS', maxBytes });
        if (retryTimer === null && isOwnerValid(job.owner)) {
          const retryOwner = job.owner;
          const retryKeep = job.keepRun;
          const retryKeepMk = job.keepMk;
          retryReason = 'INVALID_ARGS';
          retryTimer = later(() => {
            retryTimer = null;
            retryReason = null;
            if (dirty && isOwnerValid(retryOwner)) {
              enqueueFlush(retryOwner, retryKeep, retryKeepMk);
            }
          }, 250);
        }
        settleJob(job, { ok: false, code: 'INVALID_ARGS', tightenedTo: maxBytes });
        return;
      }
      warn({ code });
      settleJob(job, { ok: false, code });
    } finally {
      inFlight = null;
      drain();
    }
  }

  function enqueueFlush(owner, keepRun, keepMk = activeMkHint) {
    if (!isOwnerValid(owner)) return Promise.resolve({ ok: false, skipped: true, reason: 'detached' });
    // Coalesce if an in-flight write for this owner is already saving the latest version
    if (inFlight && inFlight.owner === owner && inFlight.writingVersion >= dirtyVersion) {
      return new Promise((resolve) => {
        inFlight.waiters.push(resolve);
      });
    }
    // Coalesce with an already-queued write for this owner
    const existing = queue.find((j) => j.owner === owner);
    if (existing) {
      existing.keepRun = keepRun || existing.keepRun;
      existing.keepMk = keepMk || existing.keepMk;
      existing.writingVersion = dirtyVersion;
      return new Promise((resolve) => {
        existing.waiters.push(resolve);
      });
    }
    return new Promise((resolve) => {
      queue.push({ owner, keepRun, keepMk, writingVersion: dirtyVersion, waiters: [resolve] });
      drain();
    });
  }

  function scheduleFlush(owner = activeOwner) {
    if (!isOwnerValid(owner)) return;
    // Respect active rate-limit / backoff timer
    if (retryTimer !== null) return;
    if (debounceTimer !== null) {
      stop(debounceTimer);
      debounceTimer = null;
    }
    if (debounceMs <= 0) {
      enqueueFlush(owner, activeRunHint, activeMkHint);
      return;
    }
    debounceTimer = later(() => {
      debounceTimer = null;
      if (dirty && retryTimer === null && isOwnerValid(owner)) {
        enqueueFlush(owner, activeRunHint, activeMkHint);
      }
    }, debounceMs);
  }

  /**
   * Insert or update a checkpoint for a hashed conversation key (`convHash`).
   * Automatically trims per-run checkpoints and enforces byte budget on flush.
   */
  function putCheckpoint(convHash, checkpoint, owner = activeOwner) {
    if (!isOwnerValid(owner)) return { ok: false, skipped: true, reason: 'detached' };
    if (typeof convHash !== 'string' || !convHash || UNSAFE_KEYS.has(convHash)) {
      return { ok: false, reason: 'invalid_conv_hash' };
    }
    if (!checkpoint || typeof checkpoint !== 'object' || !checkpoint.mk || !checkpoint.ch) {
      return { ok: false, reason: 'invalid_checkpoint' };
    }

    const now = typeof checkpoint.t === 'number' && Number.isFinite(checkpoint.t) ? checkpoint.t : Date.now();
    const record = {
      mk: String(checkpoint.mk),
      ch: String(checkpoint.ch),
      ord: String(checkpoint.ord ?? '0'),
      t: now,
      code: cloneJson(checkpoint.code || {}),
      ...(checkpoint.model && typeof checkpoint.model === 'object' && !Array.isArray(checkpoint.model) && Object.keys(checkpoint.model).length > 0
        ? { model: cloneJson(checkpoint.model) }
        : {}),
      ...(Array.isArray(checkpoint.ops) && checkpoint.ops.length > 0
        ? { ops: checkpoint.ops.filter((x) => typeof x === 'string').slice(-64) }
        : {}),
    };

    if (!bucket.runs[convHash]) {
      bucket.runs[convHash] = { t: now, cps: [] };
    }
    const run = bucket.runs[convHash];
    run.t = now;

    const existingIdx = run.cps.findIndex((c) => c.mk === record.mk);
    if (existingIdx >= 0) {
      run.cps[existingIdx] = record;
    } else {
      run.cps.push(record);
      run.cps.sort((a, b) => orderNumber(a.ord) - orderNumber(b.ord));
    }

    trimRun(run, record.mk);
    activeRunHint = convHash;
    activeMkHint = record.mk;
    dirty = true;
    dirtyVersion += 1;
    scheduleFlush(owner);
    return { ok: true, checkpoint: cloneJson(record) };
  }

  /**
   * Prune dead checkpoints strictly after `maxOrder` (and superseded checkpoints at `maxOrder`
   * whose `mk !== keepMk`) inside `convHash`, preventing post-rewind/regenerate zombies from
   * occupying recent slots or evicting the live head.
   */
  function pruneAfter(convHash, maxOrder, keepMk = null, owner = activeOwner) {
    if (!isOwnerValid(owner)) return 0;
    if (!convHash || UNSAFE_KEYS.has(convHash) || !bucket.runs[convHash]) return 0;
    const run = bucket.runs[convHash];
    const cutoff = orderNumber(maxOrder);
    const before = run.cps.length;
    run.cps = run.cps.filter((cp) => {
      const ord = orderNumber(cp.ord);
      if (ord > cutoff) return false;
      if (ord === cutoff && keepMk && cp.mk !== keepMk) return false;
      return true;
    });
    const removed = before - run.cps.length;
    if (removed > 0) {
      dirty = true;
      dirtyVersion += 1;
    }
    return removed;
  }

  /**
   * Find an exact checkpoint within a specific hashed conversation by `msgKey`.
   */
  function findByMsgKey(convHash, msgKey) {
    if (!convHash || !msgKey || UNSAFE_KEYS.has(convHash)) return null;
    const run = bucket.runs[convHash];
    if (!run || !Array.isArray(run.cps)) return null;
    for (let i = run.cps.length - 1; i >= 0; i--) {
      if (run.cps[i].mk === msgKey) return cloneJson(run.cps[i]);
    }
    return null;
  }

  /**
   * Find a checkpoint by prefix lineage `chainHash` (supports archive.fork() across conversations).
   * Prefers `preferredConvHash`, then most recently played run.
   */
  function findByChainHash(chainHash, preferredConvHash = null) {
    if (!chainHash) return null;
    if (preferredConvHash && !UNSAFE_KEYS.has(preferredConvHash) && bucket.runs[preferredConvHash]) {
      const cps = bucket.runs[preferredConvHash].cps;
      for (let i = cps.length - 1; i >= 0; i--) {
        if (cps[i].ch === chainHash) {
          return { convHash: preferredConvHash, checkpoint: cloneJson(cps[i]) };
        }
      }
    }
    const convKeys = Object.keys(bucket.runs).sort(
      (a, b) => (bucket.runs[b].t || 0) - (bucket.runs[a].t || 0),
    );
    for (const ck of convKeys) {
      if (ck === preferredConvHash) continue;
      const cps = bucket.runs[ck].cps;
      for (let i = cps.length - 1; i >= 0; i--) {
        if (cps[i].ch === chainHash) {
          return { convHash: ck, checkpoint: cloneJson(cps[i]) };
        }
      }
    }
    return null;
  }

  function flush(owner = activeOwner) {
    if (!isOwnerValid(owner)) return Promise.resolve({ ok: false, skipped: true, reason: 'detached' });
    if (debounceTimer !== null) {
      stop(debounceTimer);
      debounceTimer = null;
    }
    // If a backoff timer is already scheduled from RATE_LIMITED / INVALID_ARGS and nothing is in flight,
    // wait for backoff instead of immediately hammering save.set again.
    if (retryTimer !== null && !inFlight) {
      return Promise.resolve({ ok: false, code: retryReason || 'RATE_LIMITED', retryScheduled: true });
    }
    if (!dirty && !inFlight && queue.length === 0 && persistedVersion >= dirtyVersion) {
      return Promise.resolve({ ok: true, persisted: !saveUnavailable, noop: true, bytes: utf8Bytes(JSON.stringify(bucket)) });
    }
    return enqueueFlush(owner, activeRunHint, activeMkHint);
  }

  function stats() {
    const convKeys = Object.keys(bucket.runs);
    let checkpointCount = 0;
    for (const ck of convKeys) checkpointCount += bucket.runs[ck].cps.length;
    return {
      runCount: convKeys.length,
      checkpointCount,
      bytes: utf8Bytes(JSON.stringify(bucket)),
      maxBytes,
      dirty,
      inFlight: !!inFlight,
      queued: queue.length,
      saveUnavailable,
    };
  }

  function dispose() {
    clearTimers();
    if (activeOwner !== null) detach(activeOwner);
  }

  return Object.freeze({
    attach,
    detach,
    putCheckpoint,
    pruneAfter,
    findByMsgKey,
    findByChainHash,
    flush,
    stats,
    dispose,
  });
}
