// Unified pure-data RPG sheet container combining stats, inventory, relations, and quests.
// Produces a single deterministic JSON snapshot compatible with sdk.save (64 KiB budget)
// and chat-state-sync rewind/restore, plus a spoiler-safe public summary slice.

import { createInventory } from './inventory.mjs';
import { createRelations } from './relations.mjs';
import { createQuestLedger } from './quests.mjs';
import { runSheetOps } from './ops.mjs';

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function cleanId(raw) {
  if (typeof raw !== 'string') return '';
  const id = raw.trim();
  if (!id || UNSAFE_KEYS.has(id)) return '';
  return id;
}

function normalizeStat(raw) {
  const id = cleanId(raw?.id);
  if (!id) return null;
  const min = typeof raw.min === 'number' && Number.isFinite(raw.min) ? raw.min : 0;
  const maxRaw = typeof raw.max === 'number' && Number.isFinite(raw.max) ? raw.max : null;
  const max = maxRaw != null ? Math.max(min, maxRaw) : null;
  const valRaw = typeof raw.value === 'number' && Number.isFinite(raw.value) ? raw.value : min;
  const value = max != null ? Math.max(min, Math.min(max, valRaw)) : Math.max(min, valRaw);
  return {
    id,
    label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : id,
    value,
    min,
    max,
    unit: typeof raw.unit === 'string' ? raw.unit : '',
    tone: typeof raw.tone === 'string' ? raw.tone : 'accent',
  };
}

/**
 * Create a unified RPG character sheet state store.
 * @param {{ stats?: Array<object>, inventory?: object, relations?: object, quests?: object } | null} [initial]
 * @param {{ locale?: string, inventoryOptions?: object, relationsOptions?: object, questsOptions?: object }} [options]
 */
export function createRpgSheet(initial = null, options = {}) {
  const locale = options.locale;
  /** @type {Map<string, any>} */
  const stats = new Map();
  const listeners = new Set();
  let muted = false;

  const inventory = createInventory(initial?.inventory || null, { locale, ...(options.inventoryOptions || {}) });
  const relations = createRelations(initial?.relations || null, { locale, ...(options.relationsOptions || {}) });
  const quests = createQuestLedger(initial?.quests || null, { locale, ...(options.questsOptions || {}) });

  function notify(section, detail = {}) {
    if (muted) return;
    const snapshot = getSnapshot();
    for (const fn of [...listeners]) {
      try { fn({ section, ...detail, snapshot }); } catch { /* isolate */ }
    }
  }

  inventory.onChange((ev) => notify('inventory', { action: ev.action, itemId: ev.itemId, slot: ev.slot }));
  relations.onChange((ev) => notify('relations', { action: ev.action, characterId: ev.characterId, axisId: ev.axisId }));
  quests.onChange((ev) => notify('quests', { action: ev.action, questId: ev.questId }));

  function setStats(list) {
    stats.clear();
    if (Array.isArray(list)) {
      for (const s of list) {
        const norm = normalizeStat(s);
        if (norm) stats.set(norm.id, norm);
      }
    }
    notify('stats', { action: 'setStats' });
    return getStats();
  }

  function getStats() {
    return [...stats.values()].map((s) => ({ ...s }));
  }

  function setStat(idRaw, value) {
    const id = cleanId(idRaw);
    if (!id) return { ok: false, reason: 'invalid_id' };
    if (typeof value !== 'number' || !Number.isFinite(value)) return { ok: false, reason: 'invalid_value' };
    const existing = stats.get(id);
    if (!existing) {
      const created = normalizeStat({ id, value, min: Math.min(0, value) });
      stats.set(id, created);
      notify('stats', { action: 'setStat', statId: id });
      return { ok: true, previous: null, current: created.value, stat: { ...created } };
    }
    const clamped = existing.max != null
      ? Math.max(existing.min, Math.min(existing.max, value))
      : Math.max(existing.min, value);
    const previous = existing.value;
    existing.value = clamped;
    notify('stats', { action: 'setStat', statId: id });
    return { ok: true, previous, current: clamped, stat: { ...existing } };
  }

  function adjustStat(idRaw, delta) {
    const id = cleanId(idRaw);
    if (!id) return { ok: false, reason: 'invalid_id' };
    if (typeof delta !== 'number' || !Number.isFinite(delta)) return { ok: false, reason: 'invalid_value' };
    const existing = stats.get(id);
    if (!existing) return { ok: false, reason: 'not_found' };
    return setStat(id, existing.value + delta);
  }

  function getSnapshot() {
    return {
      schemaVersion: 1,
      stats: getStats(),
      inventory: inventory.toJSON(),
      relations: relations.toJSON(),
      quests: quests.toJSON(),
    };
  }

  function loadSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return getSnapshot();
    muted = true;
    try {
      stats.clear();
      if (Array.isArray(snapshot.stats)) {
        for (const s of snapshot.stats) {
          const norm = normalizeStat(s);
          if (norm) stats.set(norm.id, norm);
        }
      }
      inventory.fromJSON(snapshot.inventory ?? null);
      relations.fromJSON(snapshot.relations ?? null);
      quests.fromJSON(snapshot.quests ?? null);
    } finally {
      muted = false;
    }
    notify('sheet', { action: 'restore' });
    return getSnapshot();
  }

  /**
   * Public, non-spoiler slice safe to share with the main conversation prompt or replay payload.
   * Never includes exact numeric values of `band` or `fuzzy` relationship axes.
   */
  function getPublicSummary() {
    return {
      stats: getStats(),
      inventory: inventory.list().map((i) => ({ id: i.id, name: i.name, qty: i.qty, equipped: inventory.isEquipped(i.id) })),
      modifiers: inventory.getModifiers(),
      relations: relations.toPublicJSON(),
      quests: quests.listQuests({ status: 'active' }).map((q) => ({
        id: q.id,
        title: q.title,
        priority: q.priority,
        currentStep: q.steps.find((s) => s.status === 'now')?.label || '',
        countdown: q.countdown ? { remaining: q.countdown.remaining, unit: q.countdown.unit } : null,
      })),
      timeline: quests.getTimeline(),
    };
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }

  if (initial?.stats) {
    muted = true;
    setStats(initial.stats);
    muted = false;
  }

  const sheetApi = {
    inventory,
    relations,
    quests,
    setStats,
    getStats,
    setStat,
    adjustStat,
    getSnapshot,
    loadSnapshot,
    getPublicSummary,
    onChange,
    applyOps(ops, opOptions = {}) {
      muted = true;
      let result;
      try {
        result = runSheetOps(sheetApi, ops, opOptions);
      } finally {
        muted = false;
      }
      if (result.applied.length > 0) {
        notify('sheet', { action: 'applyOps', applied: result.applied.length, rejected: result.rejected.length });
      }
      return result;
    },
  };

  return Object.freeze(sheetApi);
}
