// Deterministic atomic state operations (applyStateOps) and duck-typed adapter
// for official/rpg-sheet-kit so RPG sheet mutations participate in chat-state-sync's
// checkpoints, rewind, fork, regenerate, and idempotency guarantees.

import { cloneJson } from './hash.mjs';

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function splitPath(pathStr) {
  if (typeof pathStr !== 'string' || !pathStr.trim()) return null;
  const parts = pathStr.trim().split('.');
  for (const p of parts) {
    if (!p || UNSAFE_KEYS.has(p)) return null;
  }
  return parts;
}

function getNested(obj, parts) {
  let cur = obj;
  for (let i = 0; i < parts.length; i++) {
    if (!cur || typeof cur !== 'object') return undefined;
    cur = cur[parts[i]];
  }
  return cur;
}

function setNested(obj, parts, value) {
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const seg = parts[i];
    if (!cur[seg] || typeof cur[seg] !== 'object' || Array.isArray(cur[seg])) {
      cur[seg] = {};
    }
    cur = cur[seg];
  }
  cur[parts[parts.length - 1]] = value;
}

function deleteNested(obj, parts) {
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!cur || typeof cur !== 'object') return false;
    cur = cur[parts[i]];
  }
  if (!cur || typeof cur !== 'object') return false;
  const last = parts[parts.length - 1];
  if (Object.prototype.hasOwnProperty.call(cur, last)) {
    delete cur[last];
    return true;
  }
  return false;
}

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Apply a list of structured operations atomically against code-owned state.
 * Never mutates `currentCodeState` in place. When `atomic` is true (default),
 * any ownership violation or invalid operation rolls back the entire batch.
 *
 * Built-in ops:
 * - `{ op: 'set', path, value }`
 * - `{ op: 'add' | 'delta', path, delta }`
 * - `{ op: 'push', path, value, unique? }`
 * - `{ op: 'remove', path, value }`
 * - `{ op: 'merge', path, value }`
 * - `{ op: 'delete', path }`
 * Plus any custom `options.opHandlers[op.op](draft, op, ownership)`.
 *
 * @param {Record<string, unknown>} currentCodeState
 * @param {ReturnType<import('./ownership.mjs').defineOwnership>} ownership
 * @param {Array<Record<string, any>>} ops
 * @param {{ atomic?: boolean, opHandlers?: Record<string, Function> }} [options]
 */
export function applyStateOps(currentCodeState, ownership, ops, options = {}) {
  const atomic = options.atomic !== false;
  const opHandlers = options.opHandlers || {};
  const before = cloneJson(currentCodeState || {});
  const draft = cloneJson(before);
  const applied = [];
  const rejected = [];

  if (!Array.isArray(ops)) {
    return { ok: false, applied, rejected: [{ index: -1, reason: 'invalid_ops' }], state: before };
  }

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    if (!op || typeof op !== 'object' || typeof op.op !== 'string' || !op.op.trim()) {
      rejected.push({ index: i, reason: 'invalid_op' });
      if (atomic) return { ok: false, applied: [], rejected, state: before };
      continue;
    }

    const kind = op.op.trim();

    // Custom handler support
    if (Object.prototype.hasOwnProperty.call(opHandlers, kind) && typeof opHandlers[kind] === 'function') {
      try {
        const res = opHandlers[kind](draft, op, ownership);
        if (res && res.ok === false) {
          rejected.push({ index: i, op: kind, reason: res.reason || 'handler_rejected' });
          if (atomic) return { ok: false, applied: [], rejected, state: before };
          continue;
        }
        applied.push({ index: i, op: kind });
      } catch {
        rejected.push({ index: i, op: kind, reason: 'handler_error' });
        if (atomic) return { ok: false, applied: [], rejected, state: before };
      }
      continue;
    }

    const parts = splitPath(op.path);
    if (!parts) {
      rejected.push({ index: i, op: kind, path: op.path, reason: 'invalid_path' });
      if (atomic) return { ok: false, applied: [], rejected, state: before };
      continue;
    }

    const rootCanonical = ownership.resolveKey(parts[0]);
    if (!rootCanonical) {
      rejected.push({ index: i, op: kind, path: op.path, reason: 'undeclared' });
      if (atomic) return { ok: false, applied: [], rejected, state: before };
      continue;
    }

    const desc = ownership.getDescriptor(rootCanonical);
    if (desc.owner !== 'code') {
      rejected.push({ index: i, op: kind, path: op.path, canonicalKey: rootCanonical, reason: 'owned_by_model' });
      if (atomic) return { ok: false, applied: [], rejected, state: before };
      continue;
    }

    const resolvedParts = [rootCanonical, ...parts.slice(1)];
    const isTopLevel = resolvedParts.length === 1;

    if (kind === 'set') {
      if (isTopLevel) {
        const norm = ownership.normalizeValue(desc, op.value);
        if (!norm.ok) {
          rejected.push({ index: i, op: kind, path: op.path, reason: norm.reason });
          if (atomic) return { ok: false, applied: [], rejected, state: before };
          continue;
        }
        draft[rootCanonical] = norm.value;
      } else {
        setNested(draft, resolvedParts, cloneJson(op.value));
      }
      applied.push({ index: i, op: kind, path: resolvedParts.join('.') });
      continue;
    }

    if (kind === 'add' || kind === 'delta') {
      const delta = op.delta !== undefined ? op.delta : op.value;
      if (typeof delta !== 'number' || !Number.isFinite(delta)) {
        rejected.push({ index: i, op: kind, path: op.path, reason: 'invalid_delta' });
        if (atomic) return { ok: false, applied: [], rejected, state: before };
        continue;
      }
      const cur = getNested(draft, resolvedParts);
      const base = typeof cur === 'number' && Number.isFinite(cur) ? cur : 0;
      const next = base + delta;
      if (isTopLevel) {
        const norm = ownership.normalizeValue(desc, next);
        if (!norm.ok) {
          rejected.push({ index: i, op: kind, path: op.path, reason: norm.reason });
          if (atomic) return { ok: false, applied: [], rejected, state: before };
          continue;
        }
        draft[rootCanonical] = norm.value;
      } else {
        setNested(draft, resolvedParts, next);
      }
      applied.push({ index: i, op: kind, path: resolvedParts.join('.') });
      continue;
    }

    if (kind === 'push') {
      const cur = getNested(draft, resolvedParts);
      const arr = Array.isArray(cur) ? cur : [];
      const item = cloneJson(op.value);
      const itemJson = JSON.stringify(item);
      if (op.unique && arr.some((x) => JSON.stringify(x) === itemJson)) {
        applied.push({ index: i, op: kind, path: resolvedParts.join('.'), skipped: true });
        continue;
      }
      arr.push(item);
      setNested(draft, resolvedParts, arr);
      applied.push({ index: i, op: kind, path: resolvedParts.join('.') });
      continue;
    }

    if (kind === 'remove') {
      const cur = getNested(draft, resolvedParts);
      if (!Array.isArray(cur)) {
        rejected.push({ index: i, op: kind, path: op.path, reason: 'not_an_array' });
        if (atomic) return { ok: false, applied: [], rejected, state: before };
        continue;
      }
      const targetJson = JSON.stringify(op.value);
      const idx = cur.findIndex((x) => JSON.stringify(x) === targetJson);
      if (idx >= 0) cur.splice(idx, 1);
      applied.push({ index: i, op: kind, path: resolvedParts.join('.') });
      continue;
    }

    if (kind === 'merge') {
      if (!isPlainObject(op.value)) {
        rejected.push({ index: i, op: kind, path: op.path, reason: 'invalid_merge_value' });
        if (atomic) return { ok: false, applied: [], rejected, state: before };
        continue;
      }
      const cur = getNested(draft, resolvedParts);
      const base = isPlainObject(cur) ? cur : {};
      for (const k of Object.keys(op.value)) {
        if (UNSAFE_KEYS.has(k)) {
          rejected.push({ index: i, op: kind, path: op.path, reason: 'invalid_key' });
          if (atomic) return { ok: false, applied: [], rejected, state: before };
          continue;
        }
        base[k] = cloneJson(op.value[k]);
      }
      setNested(draft, resolvedParts, base);
      applied.push({ index: i, op: kind, path: resolvedParts.join('.') });
      continue;
    }

    if (kind === 'delete') {
      if (isTopLevel) {
        draft[rootCanonical] = null;
      } else {
        deleteNested(draft, resolvedParts);
      }
      applied.push({ index: i, op: kind, path: resolvedParts.join('.') });
      continue;
    }

    rejected.push({ index: i, op: kind, path: op.path, reason: 'unknown_op' });
    if (atomic) return { ok: false, applied: [], rejected, state: before };
  }

  return { ok: rejected.length === 0, applied, rejected, state: draft };
}

// ---------------------------------------------------------------------------
// official/rpg-sheet-kit adapter (zero direct import, duck-typed contract)
// ---------------------------------------------------------------------------

const RPG_OP_PREFIXES = ['stat.', 'item.', 'relation.', 'quest.', 'timeline.'];

/**
 * Create a zero-dependency adapter connecting an `official/rpg-sheet-kit` sheet instance
 * (from `createRpgSheet()`) to `createChatStateSync`, enabling atomic `applyOps`,
 * checkpoint snapshots, rewind/fork/regenerate restore, and spoiler-safe public summaries.
 *
 * Compatible with both `official/rpg-sheet-kit` `sheet.applyOps()` / `parseSheetOpsBlock()`
 * (`quest.advanceStep` alias, `slotOrId`, `questId ?? id`, `delta ?? step`) and lightweight
 * duck-typed sheet objects.
 *
 * @param {object} sheet An instance returned by `createRpgSheet()`
 * @param {{ field?: string, opOptions?: object }} [options]
 */
export function createRpgSheetAdapter(sheet, options = {}) {
  if (!sheet || typeof sheet.getSnapshot !== 'function' || typeof sheet.loadSnapshot !== 'function') {
    throw new TypeError('rpg-sheet-kit adapter requires a sheet with getSnapshot() and loadSnapshot()');
  }
  const field = typeof options.field === 'string' && options.field.trim() ? options.field.trim() : 'sheet';
  if (UNSAFE_KEYS.has(field)) throw new TypeError(`Invalid adapter field: ${field}`);
  const defaultOpOptions = options.opOptions && typeof options.opOptions === 'object' ? options.opOptions : undefined;

  function handlesOp(opName) {
    if (typeof opName !== 'string') return false;
    const trimmed = opName.trim();
    return RPG_OP_PREFIXES.some((p) => trimmed.startsWith(p));
  }

  function runSingleOp(op) {
    const opName = typeof op.op === 'string' ? op.op.trim() : '';
    switch (opName) {
      case 'stat.set':
        return typeof sheet.setStat === 'function' ? sheet.setStat(op.id, op.value) : { ok: false, reason: 'unsupported' };
      case 'stat.adjust':
        return typeof sheet.adjustStat === 'function' ? sheet.adjustStat(op.id, op.delta) : { ok: false, reason: 'unsupported' };
      case 'item.add':
        return sheet.inventory?.add ? sheet.inventory.add(op.item || op) : { ok: false, reason: 'unsupported' };
      case 'item.remove':
        return sheet.inventory?.remove ? sheet.inventory.remove(op.id, op.qty) : { ok: false, reason: 'unsupported' };
      case 'item.consume':
        return sheet.inventory?.consume ? sheet.inventory.consume(op.id, op.qty) : { ok: false, reason: 'unsupported' };
      case 'item.setQty':
        return sheet.inventory?.setQty ? sheet.inventory.setQty(op.id, op.qty) : { ok: false, reason: 'unsupported' };
      case 'item.equip':
        return sheet.inventory?.equip ? sheet.inventory.equip(op.id, op.slot) : { ok: false, reason: 'unsupported' };
      case 'item.unequip':
        return sheet.inventory?.unequip ? sheet.inventory.unequip(op.slotOrId ?? op.slot ?? op.id) : { ok: false, reason: 'unsupported' };
      case 'relation.set':
        return sheet.relations?.setValue ? sheet.relations.setValue(op.characterId, op.axisId, op.value) : { ok: false, reason: 'unsupported' };
      case 'relation.adjust':
        return sheet.relations?.adjust ? sheet.relations.adjust(op.characterId, op.axisId, op.delta) : { ok: false, reason: 'unsupported' };
      case 'quest.add':
        return sheet.quests?.addQuest ? sheet.quests.addQuest(op.quest || op) : { ok: false, reason: 'unsupported' };
      case 'quest.advance':
      case 'quest.advanceStep':
        return sheet.quests?.advanceStep ? sheet.quests.advanceStep(op.questId ?? op.id, op.stepId) : { ok: false, reason: 'unsupported' };
      case 'quest.complete':
        return sheet.quests?.completeQuest ? sheet.quests.completeQuest(op.questId ?? op.id) : { ok: false, reason: 'unsupported' };
      case 'quest.fail':
        return sheet.quests?.failQuest ? sheet.quests.failQuest(op.questId ?? op.id) : { ok: false, reason: 'unsupported' };
      case 'quest.tick':
        return sheet.quests?.tickCountdown ? sheet.quests.tickCountdown(op.amount ?? 1, op.questId ?? op.id) : { ok: false, reason: 'unsupported' };
      case 'timeline.advance':
        return sheet.quests?.advanceTimeline ? sheet.quests.advanceTimeline(op.delta ?? op.step ?? 1) : { ok: false, reason: 'unsupported' };
      default:
        return { ok: false, reason: 'unknown_rpg_op' };
    }
  }

  /**
   * Apply a batch of RPG sheet ops atomically; rolls back to pre-batch snapshot on failure.
   * When `sheet.applyOps` is present (e.g. `official/rpg-sheet-kit`), delegates the entire
   * batch in one call so `maxOps` caps and batched `onChange` notifications are preserved.
   * @param {Array<Record<string, any>>} ops
   * @param {{ atomic?: boolean, opOptions?: object }} [opts]
   */
  function applyOps(ops, opts = {}) {
    const atomic = opts.atomic !== false;
    const opOptions = opts.opOptions ?? defaultOpOptions;
    const before = cloneJson(sheet.getSnapshot());
    const applied = [];
    const rejected = [];

    if (!Array.isArray(ops)) {
      return { ok: false, applied, rejected: [{ index: -1, reason: 'invalid_ops' }], snapshot: before };
    }

    if (typeof sheet.applyOps === 'function') {
      if (atomic) {
        for (let i = 0; i < ops.length; i++) {
          const op = ops[i];
          if (!op || typeof op !== 'object' || !handlesOp(op.op)) {
            rejected.push({ index: i, op: op?.op, reason: 'unknown_rpg_op' });
            return { ok: false, applied: [], rejected, snapshot: before };
          }
        }
      }
      let res;
      try {
        res = sheet.applyOps(ops, opOptions ?? {});
      } catch {
        if (atomic) sheet.loadSnapshot(before);
        return { ok: false, applied: [], rejected: [{ index: 0, reason: 'op_threw' }], snapshot: atomic ? before : cloneJson(sheet.getSnapshot()) };
      }
      const resApplied = Array.isArray(res?.applied) ? res.applied : [];
      const resRejected = Array.isArray(res?.rejected) ? res.rejected : [];
      if (!res || res.ok === false || resRejected.length > 0) {
        const finalRejected = resRejected.length > 0 ? resRejected : [{ index: 0, reason: 'op_failed' }];
        if (atomic) {
          sheet.loadSnapshot(before);
          return { ok: false, applied: [], rejected: finalRejected, snapshot: before };
        }
        return { ok: false, applied: resApplied, rejected: finalRejected, snapshot: cloneJson(sheet.getSnapshot()) };
      }
      return {
        ok: true,
        applied: resApplied,
        rejected: [],
        snapshot: cloneJson(sheet.getSnapshot()),
      };
    }

    const maxOps = Number.isInteger(opOptions?.maxOps) && opOptions.maxOps > 0 ? opOptions.maxOps : null;
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      if (maxOps !== null && i >= maxOps) {
        rejected.push({ index: i, op: op?.op, reason: 'too_many_ops' });
        if (atomic) {
          sheet.loadSnapshot(before);
          return { ok: false, applied: [], rejected, snapshot: before };
        }
        continue;
      }
      if (!op || typeof op !== 'object' || !handlesOp(op.op)) {
        rejected.push({ index: i, op: op?.op, reason: 'unknown_rpg_op' });
        if (atomic) {
          sheet.loadSnapshot(before);
          return { ok: false, applied: [], rejected, snapshot: before };
        }
        continue;
      }
      let res;
      try {
        res = runSingleOp(op);
      } catch {
        res = { ok: false, reason: 'op_threw' };
      }
      if (!res || res.ok === false) {
        rejected.push({ index: i, op: op.op, reason: res?.reason || 'op_failed' });
        if (atomic) {
          sheet.loadSnapshot(before);
          return { ok: false, applied: [], rejected, snapshot: before };
        }
        continue;
      }
      applied.push({ index: i, op: op.op, result: res });
    }

    return {
      ok: rejected.length === 0,
      applied,
      rejected,
      snapshot: cloneJson(sheet.getSnapshot()),
    };
  }

  return Object.freeze({
    field,
    handlesOp,
    applyOps,
    getSnapshot: () => cloneJson(sheet.getSnapshot()),
    loadSnapshot: (snap) => {
      if (snap && typeof snap === 'object') sheet.loadSnapshot(cloneJson(snap));
    },
    getPublicSummary: () => (typeof sheet.getPublicSummary === 'function' ? cloneJson(sheet.getPublicSummary()) : cloneJson(sheet.getSnapshot())),
  });
}
