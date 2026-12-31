// Pure-data fixed-slot inventory bag (zero DOM / third-party dependencies).
// Supports multi-slot overflow stacking, per-item stack limits, swap/merge,
// slot-indexed take/discard, total aggregation, and lossless JSON snapshots.

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function cleanId(raw) {
  if (typeof raw !== 'string') return '';
  const id = raw.trim();
  if (!id || UNSAFE_KEYS.has(id)) return '';
  return id;
}

function isPositiveInt(n) {
  return typeof n === 'number' && Number.isInteger(n) && n > 0;
}

function cloneSlot(slot) {
  return slot ? { id: slot.id, qty: slot.qty } : null;
}

function cloneOverflow(list) {
  return list.map((item) => ({ id: item.id, qty: item.qty }));
}

/**
 * Create a pure-data fixed-slot inventory bag with multi-slot overflow stacking.
 * @param {{ size?: number, defaultMaxStack?: number, stackLimits?: Record<string, number>, slots?: Array<any>, onOverflow?: (items: Array<{ id: string, qty: number }>) => void }} [options]
 * @param {{ slots?: Array<any> } | Array<any> | null} [initial]
 */
export function createSlotBag(options = {}, initial = null) {
  const opts = options && typeof options === 'object' ? options : {};
  const size = opts.size === undefined ? 8 : opts.size;
  if (!isPositiveInt(size)) {
    throw new TypeError('createSlotBag size must be a positive integer');
  }
  const defaultMaxStack = opts.defaultMaxStack === undefined ? 99 : opts.defaultMaxStack;
  if (!isPositiveInt(defaultMaxStack)) {
    throw new TypeError('createSlotBag defaultMaxStack must be a positive integer');
  }
  const onOverflow = typeof opts.onOverflow === 'function' ? opts.onOverflow : null;

  const limits = Object.create(null);
  if (opts.stackLimits && typeof opts.stackLimits === 'object') {
    for (const [rawId, limit] of Object.entries(opts.stackLimits)) {
      const id = cleanId(rawId);
      if (id && isPositiveInt(limit)) limits[id] = limit;
    }
  }

  /** @type {Array<{ id: string, qty: number } | null>} */
  const slots = new Array(size).fill(null);
  const listeners = new Set();

  function maxStackOf(itemId) {
    const id = cleanId(itemId);
    return id && limits[id] ? limits[id] : defaultMaxStack;
  }

  function validIndex(index) {
    return typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < size;
  }

  function toJSON() {
    return {
      size,
      slots: slots.map(cloneSlot),
    };
  }

  function notify(action, detail = {}) {
    if (listeners.size === 0) return;
    const snapshot = toJSON();
    for (const fn of [...listeners]) {
      try { fn({ action, ...detail, snapshot }); } catch { /* isolate listener error */ }
    }
  }

  function freeSpaceFor(rawId) {
    const id = cleanId(rawId);
    if (!id) return 0;
    const limit = maxStackOf(id);
    let space = 0;
    for (let i = 0; i < size; i++) {
      const s = slots[i];
      if (!s) space += limit;
      else if (s.id === id && s.qty < limit) space += limit - s.qty;
    }
    return space;
  }

  function canAdd(rawId, qty = 1) {
    const id = cleanId(rawId);
    if (!id || !isPositiveInt(qty)) return false;
    return freeSpaceFor(id) >= qty;
  }

  function add(rawId, qty = 1, addOptions = {}) {
    const id = cleanId(rawId);
    if (!id) return { ok: false, reason: 'invalid_id' };
    if (!isPositiveInt(qty)) return { ok: false, reason: 'invalid_qty' };

    const partial = addOptions?.partial === true;
    const capacity = freeSpaceFor(id);
    if (capacity === 0 || (!partial && capacity < qty)) {
      return { ok: false, reason: 'bag_full', added: 0, overflow: qty, capacity };
    }

    const limit = maxStackOf(id);
    let remaining = Math.min(qty, capacity);
    const toAdd = remaining;
    const touchedSlots = [];

    // Fill existing half-full stacks first so slots stay compact.
    for (let i = 0; i < size && remaining > 0; i++) {
      const s = slots[i];
      if (s && s.id === id && s.qty < limit) {
        const move = Math.min(remaining, limit - s.qty);
        s.qty += move;
        remaining -= move;
        touchedSlots.push(i);
      }
    }

    // Spill any remaining units into empty slots.
    for (let i = 0; i < size && remaining > 0; i++) {
      if (!slots[i]) {
        const move = Math.min(remaining, limit);
        slots[i] = { id, qty: move };
        remaining -= move;
        touchedSlots.push(i);
      }
    }

    const overflow = qty - toAdd;
    notify('add', { itemId: id, added: toAdd, overflow, touchedSlots });
    return {
      ok: true,
      id,
      added: toAdd,
      overflow,
      ...(overflow > 0 ? { partial: true } : {}),
      touchedSlots,
    };
  }

  function totalOf(rawId) {
    const id = cleanId(rawId);
    if (!id) return 0;
    let total = 0;
    for (let i = 0; i < size; i++) {
      if (slots[i]?.id === id) total += slots[i].qty;
    }
    return total;
  }

  function remove(rawId, qty = 1) {
    const id = cleanId(rawId);
    if (!id) return { ok: false, reason: 'invalid_id' };
    if (!isPositiveInt(qty)) return { ok: false, reason: 'invalid_qty' };

    const available = totalOf(id);
    if (available < qty) {
      return { ok: false, reason: 'insufficient_qty', available };
    }

    let left = qty;
    const touchedSlots = [];
    // Drain from the tail slot first so earlier full stacks stay intact.
    for (let i = size - 1; i >= 0 && left > 0; i--) {
      const s = slots[i];
      if (!s || s.id !== id) continue;
      const take = Math.min(left, s.qty);
      s.qty -= take;
      left -= take;
      if (s.qty === 0) slots[i] = null;
      touchedSlots.push(i);
    }

    const remaining = available - qty;
    notify('remove', { itemId: id, removed: qty, remaining, touchedSlots });
    return { ok: true, id, removed: qty, remaining, touchedSlots };
  }

  function takeAt(index, qty = 1) {
    if (!validIndex(index)) return { ok: false, reason: 'invalid_slot' };
    if (!isPositiveInt(qty)) return { ok: false, reason: 'invalid_qty' };
    const s = slots[index];
    if (!s) return { ok: false, reason: 'empty_slot' };
    if (s.qty < qty) return { ok: false, reason: 'insufficient_qty', available: s.qty };
    const id = s.id;
    const remaining = s.qty - qty;
    slots[index] = remaining === 0 ? null : { id, qty: remaining };
    notify('takeAt', { slot: index, itemId: id, taken: qty, remaining });
    return { ok: true, slot: index, id, taken: qty, remaining };
  }

  function discardAt(index, qty) {
    if (!validIndex(index)) return { ok: false, reason: 'invalid_slot' };
    const s = slots[index];
    if (!s) return { ok: false, reason: 'empty_slot' };
    const amount = qty === undefined ? s.qty : qty;
    if (!isPositiveInt(amount)) return { ok: false, reason: 'invalid_qty' };
    if (s.qty < amount) return { ok: false, reason: 'insufficient_qty', available: s.qty };
    const id = s.id;
    const remaining = s.qty - amount;
    slots[index] = remaining === 0 ? null : { id, qty: remaining };
    notify('discardAt', { slot: index, itemId: id, discarded: amount, remaining });
    return { ok: true, slot: index, id, discarded: amount, remaining };
  }

  function swap(fromIndex, toIndex) {
    if (!validIndex(fromIndex) || !validIndex(toIndex)) return { ok: false, reason: 'invalid_slot' };
    if (fromIndex === toIndex) return { ok: false, reason: 'same_slot' };
    if (!slots[fromIndex] && !slots[toIndex]) return { ok: false, reason: 'empty_slot' };
    const tmp = slots[fromIndex];
    slots[fromIndex] = slots[toIndex];
    slots[toIndex] = tmp;
    notify('swap', { from: fromIndex, to: toIndex });
    return { ok: true, action: 'swap', from: fromIndex, to: toIndex };
  }

  function merge(fromIndex, toIndex) {
    if (!validIndex(fromIndex) || !validIndex(toIndex)) return { ok: false, reason: 'invalid_slot' };
    if (fromIndex === toIndex) return { ok: false, reason: 'same_slot' };
    const from = slots[fromIndex];
    const to = slots[toIndex];
    if (!from) return { ok: false, reason: 'empty_slot' };
    if (!to || to.id !== from.id) return { ok: false, reason: 'different_item' };
    const limit = maxStackOf(from.id);
    const moved = Math.min(from.qty, limit - to.qty);
    if (moved <= 0) return { ok: false, reason: 'stack_full', maxStack: limit };
    const remainingFrom = from.qty - moved;
    const totalTo = to.qty + moved;
    slots[fromIndex] = remainingFrom === 0 ? null : { id: from.id, qty: remainingFrom };
    slots[toIndex] = { id: to.id, qty: totalTo };
    notify('merge', { itemId: from.id, from: fromIndex, to: toIndex, moved, remainingFrom, totalTo });
    return { ok: true, action: 'merge', id: from.id, from: fromIndex, to: toIndex, moved, remainingFrom, totalTo };
  }

  function swapOrMerge(fromIndex, toIndex) {
    if (!validIndex(fromIndex) || !validIndex(toIndex)) return { ok: false, reason: 'invalid_slot' };
    if (fromIndex === toIndex) return { ok: false, reason: 'same_slot' };
    const from = slots[fromIndex];
    const to = slots[toIndex];
    if (!from && !to) return { ok: false, reason: 'empty_slot' };
    if (from && to && from.id === to.id) return merge(fromIndex, toIndex);
    return swap(fromIndex, toIndex);
  }

  function clear() {
    for (let i = 0; i < size; i++) slots[i] = null;
    notify('clear', {});
    return toJSON();
  }

  function getSlot(index) {
    return validIndex(index) ? cloneSlot(slots[index]) : null;
  }

  function getSlots() {
    return slots.map(cloneSlot);
  }

  function usedSlots() {
    let used = 0;
    for (let i = 0; i < size; i++) if (slots[i]) used++;
    return used;
  }

  function emptySlots() {
    return size - usedSlots();
  }

  function isFull() {
    return emptySlots() === 0;
  }

  function parseSnapshot(snapshot) {
    let rawList = null;
    if (Array.isArray(snapshot)) {
      rawList = snapshot;
    } else if (snapshot && typeof snapshot === 'object' && Array.isArray(snapshot.slots)) {
      rawList = snapshot.slots;
    } else {
      return { ok: false, errors: [{ index: -1, reason: 'missing_slots' }] };
    }

    const parsed = [];
    const errors = [];
    for (let i = 0; i < rawList.length; i++) {
      const entry = rawList[i];
      if (entry === null || entry === undefined) {
        parsed.push(null);
        continue;
      }
      let rawId;
      let rawQty;
      if (Array.isArray(entry)) {
        if (entry.length < 2) {
          errors.push({ index: i, reason: 'invalid_entry' });
          continue;
        }
        rawId = entry[0];
        rawQty = entry[1];
      } else if (typeof entry === 'object') {
        rawId = entry.id;
        rawQty = entry.qty;
      } else {
        errors.push({ index: i, reason: 'invalid_entry' });
        continue;
      }
      const id = cleanId(rawId);
      if (!id) {
        errors.push({ index: i, reason: 'invalid_id' });
        continue;
      }
      if (!isPositiveInt(rawQty)) {
        errors.push({ index: i, reason: 'invalid_qty' });
        continue;
      }
      parsed.push({ id, qty: rawQty });
    }

    if (errors.length > 0) return { ok: false, errors };
    return { ok: true, entries: parsed };
  }

  function packEntries(entries) {
    const nextSlots = new Array(size).fill(null);
    const extras = [];
    let repacked = false;

    // 1. Keep in-range slot indices intact up to each item's stack limit.
    const inRange = Math.min(entries.length, size);
    for (let i = 0; i < inRange; i++) {
      const item = entries[i];
      if (!item) continue;
      const limit = maxStackOf(item.id);
      const keep = Math.min(item.qty, limit);
      nextSlots[i] = { id: item.id, qty: keep };
      if (item.qty > limit) {
        extras.push({ id: item.id, qty: item.qty - limit });
        repacked = true;
      }
    }

    // 2. Collect items from slots beyond the current bag size for reflow.
    for (let i = size; i < entries.length; i++) {
      const item = entries[i];
      if (!item) continue;
      extras.push({ id: item.id, qty: item.qty });
      repacked = true;
    }

    // 3. Reflow extras into half-full stacks first, then empty slots; record true overflow.
    const overflowById = new Map();
    for (const item of extras) {
      const limit = maxStackOf(item.id);
      let left = item.qty;

      for (let i = 0; i < size && left > 0; i++) {
        const s = nextSlots[i];
        if (s && s.id === item.id && s.qty < limit) {
          const move = Math.min(left, limit - s.qty);
          s.qty += move;
          left -= move;
        }
      }
      for (let i = 0; i < size && left > 0; i++) {
        if (!nextSlots[i]) {
          const move = Math.min(left, limit);
          nextSlots[i] = { id: item.id, qty: move };
          left -= move;
        }
      }
      if (left > 0) {
        overflowById.set(item.id, (overflowById.get(item.id) || 0) + left);
      }
    }

    const overflow = [...overflowById.entries()].map(([id, qty]) => ({ id, qty }));
    return { nextSlots, repacked, overflow };
  }

  function applyParsed(entries) {
    const { nextSlots, repacked, overflow } = packEntries(entries);
    for (let i = 0; i < size; i++) slots[i] = nextSlots[i];
    return { repacked, overflow };
  }

  function fromJSON(snapshot) {
    const parsed = parseSnapshot(snapshot);
    if (!parsed.ok) {
      return {
        ok: false,
        reason: 'invalid_snapshot',
        errors: parsed.errors,
        overflow: [],
        snapshot: toJSON(),
      };
    }
    const { repacked, overflow } = applyParsed(parsed.entries);
    const outOverflow = cloneOverflow(overflow);
    notify('restore', { repacked, overflow: outOverflow });
    return {
      ok: true,
      repacked,
      overflow: outOverflow,
      snapshot: toJSON(),
    };
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }

  // Constructor initial load: never silently drop corrupted or overflowing items.
  const hasInitial = initial !== null && initial !== undefined;
  const hasOptSlots = opts.slots !== undefined;
  if (hasInitial || hasOptSlots) {
    const source = hasInitial ? initial : opts.slots;
    const parsed = parseSnapshot(source);
    if (!parsed.ok) {
      throw new TypeError(`createSlotBag initial snapshot is invalid (${parsed.errors[0].reason})`);
    }
    const { nextSlots, overflow } = packEntries(parsed.entries);
    if (overflow.length > 0 && !onOverflow) {
      const err = new RangeError('createSlotBag initial snapshot overflows bag capacity; pass onOverflow or use fromJSON()');
      err.overflow = cloneOverflow(overflow);
      throw err;
    }
    for (let i = 0; i < size; i++) slots[i] = nextSlots[i];
    if (overflow.length > 0 && onOverflow) {
      onOverflow(cloneOverflow(overflow));
    }
  }

  return Object.freeze({
    get size() { return size; },
    add,
    remove,
    takeAt,
    discardAt,
    swap,
    merge,
    swapOrMerge,
    clear,
    getSlot,
    getSlots,
    totalOf,
    usedSlots,
    emptySlots,
    isFull,
    maxStackOf,
    freeSpaceFor,
    canAdd,
    toJSON,
    fromJSON,
    onChange,
  });
}
