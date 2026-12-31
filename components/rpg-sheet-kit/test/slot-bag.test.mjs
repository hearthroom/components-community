import test from 'node:test';
import assert from 'node:assert/strict';
import { createSlotBag } from '../src/slot-bag.mjs';
import * as entry from '../src/index.mjs';

test('createSlotBag is exported from package index without changing createInventory', () => {
  assert.equal(typeof entry.createSlotBag, 'function');
  assert.equal(typeof entry.createInventory, 'function');
});

test('slot bag fills half-full stacks first, overflows into empty slots, and enforces bag_full', () => {
  const bag = createSlotBag({ size: 3, defaultMaxStack: 5, stackLimits: { arrow: 10 } });
  assert.equal(bag.size, 3);
  assert.equal(bag.usedSlots(), 0);
  assert.equal(bag.emptySlots(), 3);
  assert.equal(bag.isFull(), false);
  assert.equal(bag.maxStackOf('potion'), 5);
  assert.equal(bag.maxStackOf('arrow'), 10);

  // Overflow across two slots instead of failing with stack_full
  const r1 = bag.add('potion', 7);
  assert.equal(r1.ok, true);
  assert.equal(r1.added, 7);
  assert.equal(r1.overflow, 0);
  assert.deepEqual(r1.touchedSlots, [0, 1]);
  assert.deepEqual(bag.getSlots(), [
    { id: 'potion', qty: 5 },
    { id: 'potion', qty: 2 },
    null,
  ]);
  assert.equal(bag.totalOf('potion'), 7);
  assert.equal(bag.freeSpaceFor('potion'), 8); // 3 left in slot 1 + 5 in slot 2
  assert.equal(bag.freeSpaceFor('arrow'), 10); // 1 empty slot * 10

  // Adding more potion fills half-full slot 1 before occupying empty slot 2
  const r2 = bag.add('potion', 4);
  assert.equal(r2.ok, true);
  assert.deepEqual(r2.touchedSlots, [1, 2]);
  assert.deepEqual(bag.getSlots(), [
    { id: 'potion', qty: 5 },
    { id: 'potion', qty: 5 },
    { id: 'potion', qty: 1 },
  ]);
  assert.equal(bag.isFull(), true);
  assert.equal(bag.usedSlots(), 3);
  assert.equal(bag.emptySlots(), 0);

  // Full slots still accept same item into half-full slot 2, but reject a new item
  assert.equal(bag.freeSpaceFor('potion'), 4);
  assert.equal(bag.freeSpaceFor('torch'), 0);
  assert.equal(bag.canAdd('potion', 4), true);
  assert.equal(bag.canAdd('potion', 5), false);
  assert.equal(bag.canAdd('torch', 1), false);

  const newItemFail = bag.add('torch', 1);
  assert.equal(newItemFail.ok, false);
  assert.equal(newItemFail.reason, 'bag_full');
  assert.equal(newItemFail.added, 0);
  assert.equal(newItemFail.overflow, 1);
  assert.equal(newItemFail.capacity, 0);

  // Atomic add rejects when qty exceeds remaining capacity and leaves bag unchanged
  const atomicFail = bag.add('potion', 5);
  assert.equal(atomicFail.ok, false);
  assert.equal(atomicFail.reason, 'bag_full');
  assert.equal(atomicFail.capacity, 4);
  assert.equal(bag.getSlot(2).qty, 1);

  // Partial mode fills remaining space and reports overflow
  const partialRes = bag.add('potion', 6, { partial: true });
  assert.equal(partialRes.ok, true);
  assert.equal(partialRes.partial, true);
  assert.equal(partialRes.added, 4);
  assert.equal(partialRes.overflow, 2);
  assert.deepEqual(partialRes.touchedSlots, [2]);
  assert.equal(bag.totalOf('potion'), 15);
  assert.equal(bag.freeSpaceFor('potion'), 0);

  // Completely full bag fails even with partial: true
  const zeroRoom = bag.add('potion', 1, { partial: true });
  assert.equal(zeroRoom.ok, false);
  assert.equal(zeroRoom.reason, 'bag_full');
});

test('slot bag swaps different items or empty slots and merges partial stacks accurately', () => {
  const bag = createSlotBag({ size: 4, defaultMaxStack: 9 });
  bag.add('herb', 4);
  bag.add('torch', 2);
  // Put a second half-full stack of herb in slot 2 by loading or swapping + adding
  bag.fromJSON({
    size: 4,
    slots: [
      { id: 'herb', qty: 4 },
      { id: 'torch', qty: 2 },
      { id: 'herb', qty: 7 },
      null,
    ],
  });

  // Swap different items
  const s1 = bag.swap(0, 1);
  assert.equal(s1.ok, true);
  assert.equal(s1.action, 'swap');
  assert.deepEqual(bag.getSlot(0), { id: 'torch', qty: 2 });
  assert.deepEqual(bag.getSlot(1), { id: 'herb', qty: 4 });

  // Move occupied slot into empty slot via swapOrMerge
  const mEmpty = bag.swapOrMerge(0, 3);
  assert.equal(mEmpty.ok, true);
  assert.equal(mEmpty.action, 'swap');
  assert.equal(bag.getSlot(0), null);
  assert.deepEqual(bag.getSlot(3), { id: 'torch', qty: 2 });

  // Merge two half-full stacks whose sum exceeds maxStack (7 + 4 = 11 -> 9 + 2)
  const partialMerge = bag.merge(2, 1);
  assert.equal(partialMerge.ok, true);
  assert.equal(partialMerge.action, 'merge');
  assert.equal(partialMerge.moved, 5);
  assert.equal(partialMerge.remainingFrom, 2);
  assert.equal(partialMerge.totalTo, 9);
  assert.deepEqual(bag.getSlot(1), { id: 'herb', qty: 9 });
  assert.deepEqual(bag.getSlot(2), { id: 'herb', qty: 2 });

  // Attempting to merge into an already-full stack returns stack_full without mutating
  const fullMerge = bag.swapOrMerge(2, 1);
  assert.equal(fullMerge.ok, false);
  assert.equal(fullMerge.reason, 'stack_full');
  assert.equal(fullMerge.maxStack, 9);
  assert.deepEqual(bag.getSlot(1), { id: 'herb', qty: 9 });
  assert.deepEqual(bag.getSlot(2), { id: 'herb', qty: 2 });

  // Explicit swap still exchanges two stacks of the same item
  const explicitSwap = bag.swap(2, 1);
  assert.equal(explicitSwap.ok, true);
  assert.deepEqual(bag.getSlot(1), { id: 'herb', qty: 2 });
  assert.deepEqual(bag.getSlot(2), { id: 'herb', qty: 9 });

  // Full merge clears source slot completely
  assert.equal(bag.takeAt(2, 5).ok, true); // slot 2 now qty 4
  const fullClear = bag.swapOrMerge(1, 2); // 2 + 4 -> 6 in slot 2, slot 1 becomes null
  assert.equal(fullClear.ok, true);
  assert.equal(fullClear.action, 'merge');
  assert.equal(fullClear.moved, 2);
  assert.equal(fullClear.remainingFrom, 0);
  assert.equal(fullClear.totalTo, 6);
  assert.equal(bag.getSlot(1), null);
  assert.deepEqual(bag.getSlot(2), { id: 'herb', qty: 6 });

  // Invalid swap / merge checks
  assert.equal(bag.merge(2, 3).reason, 'different_item');
  assert.equal(bag.merge(0, 2).reason, 'empty_slot');
  assert.equal(bag.swap(0, 1).reason, 'empty_slot');
  assert.equal(bag.swap(2, 2).reason, 'same_slot');
  assert.equal(bag.swap(-1, 2).reason, 'invalid_slot');
  assert.equal(bag.swapOrMerge(2, 99).reason, 'invalid_slot');
});

test('slot bag supports takeAt, discardAt, remove across stacks, and invalid input rejection', () => {
  const bag = createSlotBag({ size: 4, defaultMaxStack: 5 });
  bag.add('iron_ore', 12); // [5, 5, 2, null]

  // remove drains tail stack first so earlier slots remain full
  const rem1 = bag.remove('iron_ore', 4);
  assert.equal(rem1.ok, true);
  assert.equal(rem1.removed, 4);
  assert.equal(rem1.remaining, 8);
  assert.deepEqual(bag.getSlots(), [
    { id: 'iron_ore', qty: 5 },
    { id: 'iron_ore', qty: 3 },
    null,
    null,
  ]);

  // remove fails atomically on insufficient quantity
  const remFail = bag.remove('iron_ore', 9);
  assert.equal(remFail.ok, false);
  assert.equal(remFail.reason, 'insufficient_qty');
  assert.equal(remFail.available, 8);
  assert.equal(bag.totalOf('iron_ore'), 8);

  // takeAt removes partial or whole stack from specific slot
  const t1 = bag.takeAt(0, 2);
  assert.equal(t1.ok, true);
  assert.equal(t1.remaining, 3);
  assert.equal(bag.getSlot(0).qty, 3);
  assert.equal(bag.takeAt(0, 4).reason, 'insufficient_qty');

  // discardAt with no qty discards the entire slot
  const dAll = bag.discardAt(1);
  assert.equal(dAll.ok, true);
  assert.equal(dAll.discarded, 3);
  assert.equal(dAll.remaining, 0);
  assert.equal(bag.getSlot(1), null);

  // discardAt with explicit qty discards only that amount
  const dPart = bag.discardAt(0, 1);
  assert.equal(dPart.ok, true);
  assert.equal(dPart.discarded, 1);
  assert.equal(dPart.remaining, 2);

  // Invalid inputs
  assert.equal(bag.add('', 1).reason, 'invalid_id');
  assert.equal(bag.add('__proto__', 1).reason, 'invalid_id');
  assert.equal(bag.add('iron_ore', 0).reason, 'invalid_qty');
  assert.equal(bag.add('iron_ore', 1.5).reason, 'invalid_qty');
  assert.equal(bag.takeAt(9, 1).reason, 'invalid_slot');
  assert.equal(bag.discardAt(1).reason, 'empty_slot');
  assert.throws(() => createSlotBag({ size: 0 }), TypeError);
  assert.throws(() => createSlotBag({ size: 4, defaultMaxStack: -1 }), TypeError);
});

test('slot bag round-trips JSON snapshots safely, isolates mutations, and fires onChange', () => {
  const bag = createSlotBag({ size: 4, defaultMaxStack: 6, stackLimits: { arrow: 20 } });
  const actions = [];
  const off = bag.onChange((ev) => actions.push(ev.action));

  bag.add('arrow', 23); // slot 0: 20, slot 1: 3
  bag.add('potion', 4); // slot 2: 4
  bag.swapOrMerge(2, 3); // move potion to slot 3

  // Mutating returned view does not corrupt state
  const view = bag.getSlot(0);
  view.qty = 999;
  assert.equal(bag.getSlot(0).qty, 20);

  const jsonText = JSON.stringify(bag.toJSON());
  const restored = createSlotBag({ size: 4, defaultMaxStack: 6, stackLimits: { arrow: 20 } });
  const loadRes = restored.fromJSON(JSON.parse(jsonText));
  assert.equal(loadRes.ok, true);
  assert.equal(loadRes.repacked, false);
  assert.deepEqual(loadRes.overflow, []);
  assert.deepEqual(restored.toJSON(), bag.toJSON());
  assert.equal(restored.totalOf('arrow'), 23);
  assert.equal(restored.totalOf('potion'), 4);

  // Initial snapshot passed on construction does not need separate fromJSON
  const fromInit = createSlotBag({ size: 4, defaultMaxStack: 6, stackLimits: { arrow: 20 } }, JSON.parse(jsonText));
  assert.deepEqual(fromInit.toJSON(), bag.toJSON());

  // Tuple form is accepted as a valid save slot representation
  const tupleRes = restored.fromJSON({ slots: [['torch', 2], null, { id: 'potion', qty: 3 }, null] });
  assert.equal(tupleRes.ok, true);
  assert.deepEqual(restored.getSlots(), [
    { id: 'torch', qty: 2 },
    null,
    { id: 'potion', qty: 3 },
    null,
  ]);

  // Explicit clear() empties all slots cleanly
  restored.clear();
  assert.deepEqual(restored.getSlots(), [null, null, null, null]);

  off();
  bag.add('torch', 1);
  assert.deepEqual(actions, ['add', 'add', 'swap']);
});

test('slot bag reflows items on smaller limits or size, returns true overflow, and never silently loses items', () => {
  // 1. Stack limit shrank (20 -> 10), empty slot available: reflows with zero loss
  const shrunkLimitBag = createSlotBag({ size: 3, defaultMaxStack: 10 });
  const r1 = shrunkLimitBag.fromJSON({
    size: 3,
    slots: [{ id: 'arrow', qty: 18 }, null, { id: 'potion', qty: 4 }],
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.repacked, true);
  assert.deepEqual(r1.overflow, []);
  assert.deepEqual(shrunkLimitBag.getSlots(), [
    { id: 'arrow', qty: 10 },
    { id: 'arrow', qty: 8 },
    { id: 'potion', qty: 4 },
  ]);
  assert.equal(shrunkLimitBag.totalOf('arrow'), 18);

  // 2. Bag size shrank (4 -> 2), empty slot absorbs trailing item with zero loss
  const shrunkSizeFit = createSlotBag({ size: 2, defaultMaxStack: 10 });
  const r2 = shrunkSizeFit.fromJSON({
    size: 4,
    slots: [{ id: 'arrow', qty: 5 }, null, { id: 'potion', qty: 3 }, null],
  });
  assert.equal(r2.ok, true);
  assert.equal(r2.repacked, true);
  assert.deepEqual(r2.overflow, []);
  assert.deepEqual(shrunkSizeFit.getSlots(), [
    { id: 'arrow', qty: 5 },
    { id: 'potion', qty: 3 },
  ]);

  // 3. Truly exceeds capacity after reflow: keeps what fits and hands exact overflow back to caller
  const tightBag = createSlotBag({ size: 2, defaultMaxStack: 5 });
  const r3 = tightBag.fromJSON({
    size: 4,
    slots: [
      { id: 'arrow', qty: 8 },   // 5 in slot 0, 3 excess -> slot 1
      { id: 'potion', qty: 4 },  // 4 in slot 1 (so arrow 3 cannot take slot 1!)
      { id: 'arrow', qty: 2 },   // 2 more arrow -> total 5 overflow arrow
      { id: 'herb', qty: 3 },    // 3 overflow herb
    ],
  });
  assert.equal(r3.ok, true);
  assert.equal(r3.repacked, true);
  assert.deepEqual(tightBag.getSlots(), [
    { id: 'arrow', qty: 5 },
    { id: 'potion', qty: 4 },
  ]);
  assert.deepEqual(r3.overflow, [
    { id: 'arrow', qty: 5 },
    { id: 'herb', qty: 3 },
  ]);
  // Conservation invariant: bag + overflow === original save
  assert.equal(tightBag.totalOf('arrow') + r3.overflow.find((x) => x.id === 'arrow').qty, 10);
  assert.equal(tightBag.totalOf('potion'), 4);
  assert.equal(r3.overflow.find((x) => x.id === 'herb').qty, 3);

  // 4. Constructor initial reflows cleanly when items fit
  const ctorReflow = createSlotBag(
    { size: 2, defaultMaxStack: 6 },
    { slots: [{ id: 'arrow', qty: 10 }, null] },
  );
  assert.deepEqual(ctorReflow.getSlots(), [
    { id: 'arrow', qty: 6 },
    { id: 'arrow', qty: 4 },
  ]);

  // 5. Constructor initial with overflow passes leftovers to onOverflow callback
  let receivedOverflow = null;
  const ctorWithHandler = createSlotBag(
    { size: 2, defaultMaxStack: 5, onOverflow: (items) => { receivedOverflow = items; } },
    { slots: [{ id: 'arrow', qty: 8 }, { id: 'potion', qty: 4 }, { id: 'herb', qty: 2 }] },
  );
  assert.deepEqual(ctorWithHandler.getSlots(), [
    { id: 'arrow', qty: 5 },
    { id: 'potion', qty: 4 },
  ]);
  assert.deepEqual(receivedOverflow, [
    { id: 'arrow', qty: 3 },
    { id: 'herb', qty: 2 },
  ]);

  // 6. Constructor initial with overflow and NO onOverflow refuses to silently drop items (throws RangeError with err.overflow)
  assert.throws(
    () => createSlotBag(
      { size: 1, defaultMaxStack: 5 },
      { slots: [{ id: 'arrow', qty: 7 }] },
    ),
    (err) => err instanceof RangeError && Array.isArray(err.overflow) && err.overflow[0].id === 'arrow' && err.overflow[0].qty === 2,
  );
});

test('slot bag rejects corrupted saves without clearing existing contents or firing onChange', () => {
  const bag = createSlotBag({ size: 3, defaultMaxStack: 6 });
  bag.add('potion', 4);
  bag.add('torch', 2);
  const before = bag.toJSON();

  const events = [];
  bag.onChange((ev) => events.push(ev.action));

  for (const bad of [
    null,
    'corrupted',
    {},
    { slots: 'not-an-array' },
    { slots: [{ id: '__proto__', qty: 3 }] },
    { slots: [{ id: 'arrow', qty: -2 }] },
    { slots: [{ id: 'arrow', qty: 1.5 }] },
    { slots: [{ id: '', qty: 2 }] },
    { slots: [42] },
  ]) {
    const res = bag.fromJSON(bad);
    assert.equal(res.ok, false, `must reject ${JSON.stringify(bad)}`);
    assert.equal(res.reason, 'invalid_snapshot');
    assert.ok(Array.isArray(res.errors) && res.errors.length > 0);
    assert.deepEqual(res.overflow, []);
    assert.deepEqual(bag.toJSON(), before, 'existing bag contents must stay untouched on corrupted save');
  }
  assert.deepEqual(events, [], 'failed fromJSON must not emit change events');

  // Constructor also rejects corrupted initial / options.slots instead of silently dropping entries
  assert.throws(() => createSlotBag({ size: 3 }, { slots: [{ id: '__proto__', qty: 1 }] }), TypeError);
  assert.throws(() => createSlotBag({ size: 3 }, { slots: [{ id: 'arrow', qty: -1 }] }), TypeError);
  assert.throws(() => createSlotBag({ size: 3 }, 'corrupted'), TypeError);
  assert.throws(() => createSlotBag({ size: 3, slots: [{ id: '', qty: 1 }] }), TypeError);
});
