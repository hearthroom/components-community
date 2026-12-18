import test from 'node:test';
import assert from 'node:assert/strict';
import { createInventory } from '../src/inventory.mjs';

test('inventory adds, stacks, enforces maxStack and maxSlots, and rejects invalid inputs', () => {
  const bag = createInventory(null, { maxSlots: 2, defaultMaxStack: 5 });
  assert.equal(bag.count(), 0);
  assert.equal(bag.totalQty(), 0);

  const r1 = bag.add({ id: 'potion', name: '回復藥水', qty: 3, consumable: true, category: 'consumable', actionDraft: '我飲下{name}。' });
  assert.equal(r1.ok, true);
  assert.equal(r1.item.qty, 3);

  const r2 = bag.add({ id: 'potion', name: '回復藥水', qty: 4 });
  assert.equal(r2.ok, false);
  assert.equal(r2.reason, 'stack_full');
  assert.equal(bag.get('potion').qty, 3, 'failed stack add leaves quantity unchanged');

  const r3 = bag.add({ id: 'potion', qty: 2 });
  assert.equal(r3.ok, true);
  assert.equal(r3.item.qty, 5);
  assert.equal(bag.totalQty(), 5);

  assert.equal(bag.add({ id: 'key', name: '銅鑰匙', qty: 1, category: 'key' }).ok, true);
  const full = bag.add({ id: 'sword', name: '鐵劍', qty: 1 });
  assert.equal(full.ok, false);
  assert.equal(full.reason, 'bag_full');

  assert.equal(bag.add({ id: '', name: 'bad' }).ok, false);
  assert.equal(bag.add({ id: 'x', name: 'bad', qty: -1 }).ok, false);
  assert.equal(bag.add({ id: 'x', name: 'bad', qty: Number.NaN }).ok, false);
  assert.equal(bag.add({ id: 'x', name: 'bad', qty: 1.5 }).ok, false);
});

test('inventory consumes, removes, sets quantity, and auto-unequips when depleted', () => {
  const bag = createInventory({
    items: [
      { id: 'tonic', name: '鎮靜劑', qty: 2, consumable: true, actionDraft: '我服下一瓶{name}（剩{qty}）' },
      { id: 'dagger', name: '銀匕首', qty: 1, slot: 'weapon', consumable: false, modifiers: { atk: 5, san: 2 } },
    ],
  });

  const badConsume = bag.consume('dagger');
  assert.equal(badConsume.ok, false);
  assert.equal(badConsume.reason, 'not_consumable');

  const c1 = bag.consume('tonic');
  assert.equal(c1.ok, true);
  assert.equal(c1.remaining, 1);
  assert.equal(c1.draft, '我服下一瓶鎮靜劑（剩1）');

  const c2 = bag.consume('tonic', 2);
  assert.equal(c2.ok, false);
  assert.equal(c2.reason, 'insufficient_qty');

  assert.equal(bag.equip('dagger').ok, true);
  assert.deepEqual(bag.getModifiers(), { atk: 5, san: 2 });

  const rem = bag.remove('dagger', 1);
  assert.equal(rem.ok, true);
  assert.equal(bag.get('dagger'), null);
  assert.deepEqual(bag.getEquipped(), {});
  assert.deepEqual(bag.getModifiers(), {});

  assert.equal(bag.setQty('tonic', 0).ok, true);
  assert.equal(bag.get('tonic'), null);
  assert.equal(bag.setQty('tonic', -3).ok, false);
});

test('inventory equips, swaps slots, aggregates modifiers safely, and blocks prototype keys', () => {
  const bag = createInventory(null, { equipmentSlots: ['weapon', 'accessory'] });
  bag.add({ id: 'sword', name: '古劍', slot: 'weapon', modifiers: { atk: 6, def: -1, __proto__: 99 } });
  bag.add({ id: 'blade', name: '短刀', slot: 'weapon', modifiers: { atk: 3, spd: 2 } });
  bag.add({ id: 'charm', name: '護符', slot: 'accessory', modifiers: { def: 3, san: 5 } });
  bag.add({ id: 'helm', name: '頭盔', slot: 'head', modifiers: { def: 4 } });

  const eq1 = bag.equip('sword');
  assert.equal(eq1.ok, true);
  assert.equal(eq1.slot, 'weapon');
  assert.equal(eq1.previousId, null);

  assert.equal(bag.equip('charm').ok, true);
  assert.deepEqual(bag.getModifiers(), { atk: 6, def: 2, san: 5 });
  assert.equal(Object.prototype.hasOwnProperty.call(bag.getModifiers(), '__proto__'), false);

  const swap = bag.equip('blade');
  assert.equal(swap.ok, true);
  assert.equal(swap.previousId, 'sword');
  assert.deepEqual(bag.getModifiers(), { atk: 3, spd: 2, def: 3, san: 5 });

  const badSlot = bag.equip('helm');
  assert.equal(badSlot.ok, false);
  assert.equal(badSlot.reason, 'invalid_slot');

  assert.equal(bag.unequip('weapon').ok, true);
  assert.equal(bag.unequip('charm').ok, true);
  assert.deepEqual(bag.getEquipped(), {});
  assert.deepEqual(bag.getModifiers(), {});
});

test('inventory formats action drafts, filters list, notifies listeners, and round-trips JSON snapshots', () => {
  const bag = createInventory(null, { locale: 'en' });
  const events = [];
  const off = bag.onChange((ev) => events.push(ev.action));

  bag.add({ id: 'lamp', name: 'Brass Lamp', qty: 1, category: 'tool', tags: ['light', 'brass'] });
  bag.add({ id: 'key', name: 'Silver Key', qty: 2, category: 'key', actionDraft: 'I try the {name} on the lock.' });

  assert.equal(bag.formatActionDraft('key'), 'I try the Silver Key on the lock.');
  assert.equal(bag.formatActionDraft('lamp'), 'I use Brass Lamp.');
  assert.equal(bag.formatActionDraft('lamp', 'Inspect {name} (x{qty})'), 'Inspect Brass Lamp (x1)');
  assert.equal(bag.formatActionDraft('missing'), '');

  assert.deepEqual(bag.list({ category: 'key' }).map((i) => i.id), ['key']);
  assert.deepEqual(bag.list({ tag: 'light' }).map((i) => i.id), ['lamp']);
  assert.deepEqual(bag.list({ search: 'brass' }).map((i) => i.id), ['lamp']);

  // Mutating returned objects must not corrupt internal state
  const view = bag.get('lamp');
  view.qty = 999;
  assert.equal(bag.get('lamp').qty, 1);

  const snap = bag.toJSON();
  const bag2 = createInventory();
  bag2.fromJSON(snap);
  assert.deepEqual(bag2.toJSON(), snap);

  off();
  bag.remove('lamp', 1);
  assert.deepEqual(events, ['add', 'add']);
});

test('inventory fromJSON deduplicates one item across slots and sanitizes nested meta prototype keys', () => {
  const bag = createInventory();
  bag.fromJSON({
    items: [
      { id: 'sword', name: '古劍', slot: 'main', modifiers: { atk: 5 }, meta: JSON.parse('{"nested":{"__proto__":{"polluted":true},"ok":1}}') },
    ],
    equipped: { main: 'sword', offhand: 'sword' },
  });
  assert.equal(Object.keys(bag.getEquipped()).length, 1, 'same item cannot occupy two slots via fromJSON');
  assert.deepEqual(bag.getModifiers(), { atk: 5 }, 'modifiers are not double-counted');
  assert.equal(Object.prototype.hasOwnProperty.call(bag.get('sword').meta.nested, '__proto__'), false);
  assert.equal(bag.get('sword').meta.nested.ok, 1);
});
