// The slot store: which keys are slots, what the old format occupies, and the rules a write
// must pass (size, another tab's newer write, a slot whose turn has not settled).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSlotStore, LEGACY_KEYS, MAX_KEYS } from '../src/slot-store.mjs';

function fakeSave(initial = {}) {
  const stored = new Map(Object.entries(initial));
  const writes = [];
  return {
    stored, writes,
    get: (key) => (stored.has(key) ? structuredClone(stored.get(key)) : undefined),
    keys: () => [...stored.keys()],
    async set(key, value) {
      if (new TextEncoder().encode(JSON.stringify(value)).length > 64 * 1024) throw Object.assign(new Error('save value is too large'), { code: 'INVALID_ARGS' });
      if (!stored.has(key) && stored.size >= MAX_KEYS) throw Object.assign(new Error('too many save keys'), { code: 'INVALID_ARGS' });
      writes.push(key); stored.set(key, structuredClone(value));
    },
    async remove(key) { stored.delete(key); },
  };
}

const state = (n) => ({ machine: { g: n, turn: n, state: { day: n } } });

test('an empty card has every key free, the auto slot first', () => {
  const store = createSlotStore(fakeSave(), { game: 'wolf' });
  assert.deepEqual(store.usage(), { usedKeys: 0, totalKeys: 10, legacyKeys: 0, freeSlots: 10 });
  assert.deepEqual(store.list(), []);
  assert.equal(store.freeKey(), 'hg-s0');
});

test('a slot is written, listed from its header and read back', async () => {
  const save = fakeSave();
  const store = createSlotStore(save, { game: 'wolf' });
  const written = await store.write('hg-s0', { label: 'Day 1', turn: 1, conversation: 'c1' }, state(1));
  assert.equal(written.rev, 1);
  const [row] = store.list();
  assert.equal(row.key, 'hg-s0');
  assert.equal(row.label, 'Day 1');
  assert.equal(row.rev, 1);
  assert.ok(row.bytes > 0 && row.percent >= 0 && row.percent <= 100);
  assert.deepEqual(store.read('hg-s0').body, state(1));
});

test('the old format is counted, listed as one row and removed in one go', async () => {
  const legacy = { 'hg-meta': { version: 1 }, 'hg-0': 'a', 'hg-1': 'b', 'hg-2': 'c', 'hg-3': 'd', 'hg-pending': { journals: [] }, 'hg-pending-1': {}, 'hg-pending-2': {} };
  const save = fakeSave(legacy);
  const store = createSlotStore(save, { game: 'wolf' });
  assert.deepEqual(store.usage(), { usedKeys: 8, totalKeys: 10, legacyKeys: 8, freeSlots: 2 });
  assert.equal(store.list().find((row) => row.legacy).keys, 8);
  await store.write('hg-s0', { turn: 0, conversation: 'c1' }, state(0));
  await store.write('hg-s1', { turn: 0, conversation: 'c1' }, state(0));
  await assert.rejects(store.write(store.freeKey() ?? 'hg-s2', { turn: 0 }, state(0)), (error) => error.code === 'slots_full');
  await store.removeLegacy();
  for (const key of LEGACY_KEYS) assert.equal(save.stored.has(key), false, key);
  assert.equal(store.usage().freeSlots, 8);
  assert.equal(store.list().filter((row) => !row.legacy).length, 2, 'slots are untouched');
});

test('a write that would not fit is refused before it reaches the stage', async () => {
  const save = fakeSave();
  const store = createSlotStore(save, { game: 'wolf' });
  const noise = Array.from({ length: 12000 }, (_, i) => ((i * 2654435761) >>> 0).toString(36)).join('');
  await assert.rejects(store.write('hg-s0', { turn: 1 }, { noise }), (error) => error.code === 'save_over_budget' && error.data.bytes > 64 * 1024);
  assert.deepEqual(save.writes, []);
});

test('another tab that wrote the slot since it was read wins; this write is refused', async () => {
  const save = fakeSave();
  const store = createSlotStore(save, { game: 'wolf' });
  await store.write('hg-s0', { turn: 1 }, state(1));
  const other = createSlotStore(save, { game: 'wolf' });
  await other.write('hg-s0', { turn: 2 }, state(2), { rev: 1 });
  await assert.rejects(store.write('hg-s0', { turn: 2 }, state(2), { rev: 1 }), (error) => error.code === 'slot_conflict');
  assert.equal(store.list()[0].turn, 2);
});

test('a slot whose turn has not settled cannot be overwritten or removed', async () => {
  const store = createSlotStore(fakeSave(), { game: 'wolf' });
  await store.write('hg-s0', { turn: 1, unsettled: true }, state(1));
  await assert.rejects(store.write('hg-s0', { turn: 0 }, state(0), { overwrite: true }), (error) => error.code === 'slot_busy');
  await assert.rejects(store.remove('hg-s0'), (error) => error.code === 'slot_busy');
  // The game that owns the slot keeps writing it (same rev chain).
  await store.write('hg-s0', { turn: 1 }, state(1), { rev: 1 });
  await store.remove('hg-s0');
  assert.deepEqual(store.list(), []);
});

test('slots of another game on the same card are not listed and their keys are not reused', async () => {
  const save = fakeSave();
  await createSlotStore(save, { game: 'other' }).write('hg-s0', { turn: 3 }, state(3));
  const store = createSlotStore(save, { game: 'wolf' });
  assert.deepEqual(store.list(), []);
  assert.equal(store.freeKey(), 'hg-s1');
  assert.equal(store.usage().freeSlots, 9);
});

test('a slot this device cannot read stays listed as locked', async () => {
  const save = fakeSave({ 'hg-s0': { h: { v: 2, game: 'wolf', rev: 4, turn: 9 }, z: 'z1:AAAA' } });
  const store = createSlotStore(save, { game: 'wolf' });
  assert.equal(store.list()[0].turn, 9);
  assert.throws(() => store.read('hg-s0'), (error) => error.code === 'slot_unreadable');
  await assert.rejects(store.write('hg-s0', { turn: 0 }, state(0)), (error) => error.code === 'slot_conflict', 'an unread slot is never overwritten blind');
});

test('a slot written by a newer version is listed as one this version cannot play, and is never overwritten', async () => {
  const save = fakeSave({ 'hg-s0': { h: { v: 3, game: 'wolf', rev: 2, turn: 5, label: 'Day 3' }, y: 'future body' } });
  const store = createSlotStore(save, { game: 'wolf' });
  assert.deepEqual(store.list().map(({ key, newer, turn }) => [key, newer, turn]), [['hg-s0', true, 5]]);
  assert.throws(() => store.read('hg-s0'), (error) => error.code === 'slot_invalid');
  await assert.rejects(store.write('hg-s0', { turn: 1 }, state(1)), (error) => error.code === 'slot_conflict');
  assert.equal(store.freeKey(), 'hg-s1');
});
