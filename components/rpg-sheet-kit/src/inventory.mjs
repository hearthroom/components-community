// Pure-data inventory & equipment store (zero DOM / third-party dependencies).
// Handles stacking, slot limits, consumables, equipment modifiers, action drafts, and snapshots.

import { SHEET_TEXT, sheetLocale, formatCopy } from './copy.mjs';

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function cleanId(raw) {
  if (typeof raw !== 'string') return '';
  const id = raw.trim();
  if (!id || UNSAFE_KEYS.has(id)) return '';
  return id;
}

function cleanModifiers(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const out = Object.create(null);
  for (const [k, v] of Object.entries(raw)) {
    if (UNSAFE_KEYS.has(k) || !k.trim()) continue;
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    out[k.trim()] = v;
  }
  return { ...out };
}

function sanitizeJsonValue(val) {
  if (val == null || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map(sanitizeJsonValue);
  const out = Object.create(null);
  for (const [k, v] of Object.entries(val)) {
    if (!UNSAFE_KEYS.has(k)) out[k] = sanitizeJsonValue(v);
  }
  return { ...out };
}

function cleanMeta(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  try {
    const parsed = JSON.parse(JSON.stringify(raw));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
    return sanitizeJsonValue(parsed);
  } catch {
    return undefined;
  }
}

function takeChars(str, n) {
  return Array.from(String(str || '')).slice(0, n).join('');
}

function cleanTags(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const t of raw) {
    const s = String(t ?? '').trim();
    if (s && !seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  }
  return out;
}

function cloneItem(item) {
  return {
    id: item.id,
    name: item.name,
    qty: item.qty,
    maxStack: item.maxStack,
    category: item.category,
    slot: item.slot,
    consumable: item.consumable,
    modifiers: { ...item.modifiers },
    description: item.description,
    actionDraft: item.actionDraft,
    icon: item.icon,
    tags: [...item.tags],
    ...(item.meta ? { meta: JSON.parse(JSON.stringify(item.meta)) } : {}),
  };
}

/**
 * Create a deterministic pure-data RPG inventory.
 * @param {{ items?: Array<object>, equipped?: Record<string, string> } | null} [initial]
 * @param {{ maxSlots?: number, defaultMaxStack?: number, equipmentSlots?: string[], defaultActionTemplate?: string, locale?: string }} [options]
 */
export function createInventory(initial = null, options = {}) {
  const maxSlots = Number.isInteger(options.maxSlots) && options.maxSlots > 0 ? options.maxSlots : Infinity;
  const defaultMaxStack = Number.isInteger(options.defaultMaxStack) && options.defaultMaxStack > 0 ? options.defaultMaxStack : 999;
  const allowedSlots = Array.isArray(options.equipmentSlots)
    ? new Set(options.equipmentSlots.map(cleanId).filter(Boolean))
    : null;
  const lang = sheetLocale(options.locale);
  const defaultTemplate = typeof options.defaultActionTemplate === 'string' && options.defaultActionTemplate.trim()
    ? options.defaultActionTemplate
    : SHEET_TEXT[lang].itemActionDraft;

  /** @type {Map<string, any>} */
  const items = new Map();
  /** @type {Map<string, string>} */
  const equipped = new Map();
  const listeners = new Set();

  function notify(action, detail = {}) {
    const snap = toJSON();
    for (const fn of [...listeners]) {
      try { fn({ action, ...detail, snapshot: snap }); } catch { /* isolate listener error */ }
    }
  }

  function normalizeSpec(spec, existing = null) {
    const id = cleanId(spec?.id);
    if (!id) return { ok: false, reason: 'invalid_id' };
    const qty = spec?.qty === undefined ? 1 : spec.qty;
    if (typeof qty !== 'number' || !Number.isInteger(qty) || qty <= 0) {
      return { ok: false, reason: 'invalid_qty' };
    }
    const maxStackRaw = spec?.maxStack ?? existing?.maxStack ?? defaultMaxStack;
    const maxStack = Number.isInteger(maxStackRaw) && maxStackRaw > 0 ? maxStackRaw : defaultMaxStack;
    const name = typeof spec?.name === 'string' && spec.name.trim()
      ? spec.name.trim()
      : (existing?.name || id);
    const slotRaw = spec?.slot !== undefined ? spec.slot : existing?.slot;
    const slot = slotRaw ? cleanId(String(slotRaw)) || null : null;
    return {
      ok: true,
      qty,
      record: {
        id,
        name,
        qty: existing ? existing.qty + qty : qty,
        maxStack,
        category: typeof spec?.category === 'string' ? spec.category.trim() : (existing?.category || ''),
        slot,
        consumable: typeof spec?.consumable === 'boolean' ? spec.consumable : (existing?.consumable ?? false),
        modifiers: spec?.modifiers !== undefined ? cleanModifiers(spec.modifiers) : (existing ? { ...existing.modifiers } : {}),
        description: typeof spec?.description === 'string' ? spec.description : (existing?.description || ''),
        actionDraft: typeof spec?.actionDraft === 'string' ? spec.actionDraft : (existing?.actionDraft || ''),
        icon: typeof spec?.icon === 'string' ? takeChars(spec.icon, 4) : (existing?.icon || ''),
        tags: spec?.tags !== undefined ? cleanTags(spec.tags) : (existing ? [...existing.tags] : []),
        meta: spec?.meta !== undefined ? cleanMeta(spec.meta) : (existing?.meta ? JSON.parse(JSON.stringify(existing.meta)) : undefined),
      },
    };
  }

  function add(spec) {
    const id = cleanId(spec?.id);
    if (!id) return { ok: false, reason: 'invalid_id' };
    const existing = items.get(id) || null;
    if (!existing && items.size >= maxSlots) {
      return { ok: false, reason: 'bag_full' };
    }
    const norm = normalizeSpec(spec, existing);
    if (!norm.ok) return norm;
    if (norm.record.qty > norm.record.maxStack) {
      return { ok: false, reason: 'stack_full', maxStack: norm.record.maxStack };
    }
    items.set(id, norm.record);
    const view = cloneItem(norm.record);
    notify('add', { itemId: id, qty: norm.qty });
    return { ok: true, item: view };
  }

  function unequipItemInternal(id) {
    const freed = [];
    for (const [slot, eqId] of [...equipped.entries()]) {
      if (eqId === id) {
        equipped.delete(slot);
        freed.push(slot);
      }
    }
    return freed;
  }

  function remove(idRaw, qty = 1) {
    const id = cleanId(idRaw);
    if (!id) return { ok: false, reason: 'invalid_id' };
    if (typeof qty !== 'number' || !Number.isInteger(qty) || qty <= 0) {
      return { ok: false, reason: 'invalid_qty' };
    }
    const existing = items.get(id);
    if (!existing) return { ok: false, reason: 'not_found' };
    if (existing.qty < qty) return { ok: false, reason: 'insufficient_qty', available: existing.qty };
    const remaining = existing.qty - qty;
    let unequippedSlots = [];
    if (remaining === 0) {
      items.delete(id);
      unequippedSlots = unequipItemInternal(id);
    } else {
      existing.qty = remaining;
    }
    notify('remove', { itemId: id, qty, remaining, unequippedSlots });
    return { ok: true, id, remaining, unequippedSlots };
  }

  function setQty(idRaw, qty) {
    const id = cleanId(idRaw);
    if (!id) return { ok: false, reason: 'invalid_id' };
    if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 0) {
      return { ok: false, reason: 'invalid_qty' };
    }
    const existing = items.get(id);
    if (!existing) return { ok: false, reason: 'not_found' };
    if (qty > existing.maxStack) return { ok: false, reason: 'stack_full', maxStack: existing.maxStack };
    let unequippedSlots = [];
    if (qty === 0) {
      items.delete(id);
      unequippedSlots = unequipItemInternal(id);
    } else {
      existing.qty = qty;
    }
    notify('setQty', { itemId: id, qty, unequippedSlots });
    return { ok: true, id, qty, unequippedSlots };
  }

  function formatActionDraft(idRaw, templateOverride) {
    const id = cleanId(idRaw);
    const item = id ? items.get(id) : null;
    if (!item) return '';
    const tpl = (typeof templateOverride === 'string' && templateOverride)
      || item.actionDraft
      || defaultTemplate;
    return formatCopy(tpl, { name: item.name, qty: item.qty, id: item.id });
  }

  function consume(idRaw, qty = 1, templateOverride) {
    const id = cleanId(idRaw);
    if (!id) return { ok: false, reason: 'invalid_id' };
    if (typeof qty !== 'number' || !Number.isInteger(qty) || qty <= 0) {
      return { ok: false, reason: 'invalid_qty' };
    }
    const existing = items.get(id);
    if (!existing) return { ok: false, reason: 'not_found' };
    if (!existing.consumable) return { ok: false, reason: 'not_consumable' };
    if (existing.qty < qty) return { ok: false, reason: 'insufficient_qty', available: existing.qty };
    const before = cloneItem(existing);
    const remaining = existing.qty - qty;
    const tpl = (typeof templateOverride === 'string' && templateOverride)
      || existing.actionDraft
      || defaultTemplate;
    const draft = formatCopy(tpl, { name: existing.name, qty: remaining, id: existing.id });
    let unequippedSlots = [];
    if (remaining === 0) {
      items.delete(id);
      unequippedSlots = unequipItemInternal(id);
    } else {
      existing.qty = remaining;
    }
    notify('consume', { itemId: id, qty, remaining, draft });
    return { ok: true, item: { ...before, qty: remaining }, remaining, draft, unequippedSlots };
  }

  function equip(idRaw, slotOverride) {
    const id = cleanId(idRaw);
    if (!id) return { ok: false, reason: 'invalid_id' };
    const item = items.get(id);
    if (!item) return { ok: false, reason: 'not_found' };
    const slot = cleanId(slotOverride ?? item.slot ?? '');
    if (!slot) return { ok: false, reason: 'not_equippable' };
    if (allowedSlots && !allowedSlots.has(slot)) return { ok: false, reason: 'invalid_slot', slot };
    // Prevent same item from occupying two slots at once.
    for (const [s, eqId] of [...equipped.entries()]) {
      if (eqId === id && s !== slot) equipped.delete(s);
    }
    const previousId = equipped.get(slot) ?? null;
    equipped.set(slot, id);
    notify('equip', { itemId: id, slot, previousId });
    return { ok: true, slot, equippedId: id, previousId };
  }

  function unequip(slotOrIdRaw) {
    const key = cleanId(slotOrIdRaw);
    if (!key) return { ok: false, reason: 'invalid_id' };
    if (equipped.has(key)) {
      const previousId = equipped.get(key);
      equipped.delete(key);
      notify('unequip', { slot: key, itemId: previousId });
      return { ok: true, slot: key, previousId };
    }
    for (const [slot, eqId] of [...equipped.entries()]) {
      if (eqId === key) {
        equipped.delete(slot);
        notify('unequip', { slot, itemId: eqId });
        return { ok: true, slot, previousId: eqId };
      }
    }
    return { ok: false, reason: 'not_equipped' };
  }

  function isEquipped(idRaw) {
    const id = cleanId(idRaw);
    if (!id) return false;
    for (const eqId of equipped.values()) {
      if (eqId === id) return true;
    }
    return false;
  }

  function getEquipped() {
    const out = Object.create(null);
    for (const [slot, id] of equipped.entries()) {
      const item = items.get(id);
      if (item) out[slot] = cloneItem(item);
    }
    return { ...out };
  }

  function getModifiers() {
    const sum = Object.create(null);
    for (const id of equipped.values()) {
      const item = items.get(id);
      if (!item) continue;
      for (const [stat, delta] of Object.entries(item.modifiers)) {
        if (UNSAFE_KEYS.has(stat)) continue;
        sum[stat] = (sum[stat] || 0) + delta;
      }
    }
    return { ...sum };
  }

  function get(idRaw) {
    const id = cleanId(idRaw);
    const item = id ? items.get(id) : null;
    return item ? cloneItem(item) : null;
  }

  function list(filter = null) {
    let arr = [...items.values()].map(cloneItem);
    if (filter && typeof filter === 'object') {
      if (filter.category) arr = arr.filter((i) => i.category === filter.category);
      if (filter.tag) arr = arr.filter((i) => i.tags.includes(filter.tag));
      if (filter.equippedOnly) arr = arr.filter((i) => isEquipped(i.id));
      if (typeof filter.search === 'string' && filter.search.trim()) {
        const q = filter.search.trim().toLowerCase();
        arr = arr.filter((i) => i.name.toLowerCase().includes(q)
          || i.description.toLowerCase().includes(q)
          || i.tags.some((t) => t.toLowerCase().includes(q)));
      }
    }
    return arr;
  }

  function count() { return items.size; }
  function totalQty() {
    let sum = 0;
    for (const i of items.values()) sum += i.qty;
    return sum;
  }

  function toJSON() {
    const eq = Object.create(null);
    for (const [slot, id] of equipped.entries()) eq[slot] = id;
    return {
      items: [...items.values()].map(cloneItem),
      equipped: { ...eq },
    };
  }

  function fromJSON(snapshot) {
    items.clear();
    equipped.clear();
    if (snapshot && typeof snapshot === 'object') {
      if (Array.isArray(snapshot.items)) {
        for (const raw of snapshot.items) {
          if (items.size >= maxSlots) break;
          const norm = normalizeSpec(raw, null);
          if (norm.ok && norm.record.qty <= norm.record.maxStack) {
            items.set(norm.record.id, norm.record);
          }
        }
      }
      if (snapshot.equipped && typeof snapshot.equipped === 'object') {
        for (const [slotRaw, idRaw] of Object.entries(snapshot.equipped)) {
          const slot = cleanId(slotRaw);
          const id = cleanId(idRaw);
          if (!slot || !id || !items.has(id)) continue;
          if (allowedSlots && !allowedSlots.has(slot)) continue;
          for (const [s, eqId] of [...equipped.entries()]) {
            if (eqId === id && s !== slot) equipped.delete(s);
          }
          equipped.set(slot, id);
        }
      }
    }
    notify('restore', {});
    return toJSON();
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }

  if (initial) fromJSON(initial);

  return Object.freeze({
    add,
    remove,
    consume,
    setQty,
    equip,
    unequip,
    isEquipped,
    getEquipped,
    getModifiers,
    formatActionDraft,
    get,
    list,
    count,
    totalQty,
    toJSON,
    fromJSON,
    onChange,
  });
}
