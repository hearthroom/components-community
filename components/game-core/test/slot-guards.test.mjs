// Two pages open on the same card, interleaved: a first save that fails must not leave its slot
// claimed, and deleting a slot must not delete a save another page made after this page read it.
// These reproduce the two holes on 1.9.16 / 1.9.17 (main); they stay red until the repair is decided.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSlotSaves } from '../src/slot-save.mjs';
import { offline, platform, rows, step } from './support/tabs.mjs';

const applied = [['applied', null, 2]];

/** Two pages on one card: separate page snapshots and conversations over one shared store. */
function twoPages() {
  const first = platform();
  const second = platform({ disk: first.disk, id: 'other' });
  return { first, second };
}

const storedKeys = (p) => p.keys().filter((key) => key !== 'hg-live');
const savedValues = (p) => storedKeys(p).map((key) => p.saved(key)).sort((a, b) => a - b);

test('a first save refused after it arrived still claims the slot: another page takes it and this page cannot save again', async () => {
  const { first, second } = twoPages();
  const firstTab = first.open();
  const secondTab = second.open();
  const a = await first.play(firstTab);
  const b = await second.play(secondTab);
  a.save.startNew();
  b.save.startNew();
  // Page A's first slot write reaches its own store and the shared one, then the page is told it failed.
  const set = firstTab.sdk.save.set;
  let refused = false;
  firstTab.sdk.save.set = async (key, value, options) => {
    await set(key, value, options);
    if (!refused && key === 'hg-s0') { refused = true; throw offline(); }
  };
  assert.deepEqual(rows(await a.turn.run(step)), applied);
  assert.deepEqual(await a.save.checkpoint(), { ok: false, reason: 'denied' });
  assert.deepEqual(a.slots.list().map(({ key, current }) => [key, current]), [['hg-s0', true]], 'the failed slot is still this page\'s current one');
  // Another page takes the first slot with its own first save (two turns, value 6).
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  assert.equal((await b.save.checkpoint()).ok, true);
  assert.equal(second.saved('hg-s0'), 6);
  // This page's next save must go to a slot of its own; instead it keeps trying the taken slot.
  const saved = await a.save.checkpoint();
  assert.equal(saved.ok, true, `this page's next save was refused (${JSON.stringify(saved)}); the other page's save is ${second.saved('hg-s0')}`);
  assert.equal(second.saved('hg-s0'), 6, 'the other page\'s save stays in its slot');
  assert.deepEqual(savedValues(first), [3, 6], 'both games are stored');
  assert.equal((await first.play(first.open())).state.value, 3, 'reloading this chat gets its progress back');
  assert.equal((await second.play(second.open())).state.value, 6, 'reloading the other chat gets its progress back');
});

test('a first save refused before it arrived claims the slot anyway: the next save overwrites the page that took it', async () => {
  const { first, second } = twoPages();
  const firstTab = first.open();
  const secondTab = second.open();
  const a = await first.play(firstTab);
  const b = await second.play(secondTab);
  a.save.startNew();
  b.save.startNew();
  firstTab.fail = (key) => (key === 'hg-s0' ? offline() : null);
  assert.deepEqual(rows(await a.turn.run(step)), applied);
  assert.deepEqual(await a.save.checkpoint(), { ok: false, reason: 'denied' });
  assert.deepEqual(storedKeys(first), [], 'nothing was stored for this page');
  firstTab.fail = null;
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  assert.equal((await b.save.checkpoint()).ok, true);
  assert.equal(second.saved('hg-s0'), 6);
  // Page A's failed first save still thinks hg-s0 is its own; its next save must not replace B's game.
  assert.equal((await a.save.checkpoint()).ok, true);
  assert.equal(second.saved('hg-s0'), 6, 'the other page\'s newer save stays in hg-s0');
  assert.deepEqual(savedValues(first), [3, 6], 'this page writes to a free slot of its own');
  assert.equal((await second.play(second.open())).state.value, 6, 'reloading the other chat keeps its progress');
  assert.equal((await first.play(first.open())).state.value, 3, 'reloading this chat finds its own progress');
});

test('slot-save: after a first write fails, the page still tries the same slot and meets slot_conflict', async () => {
  const stored = new Map();
  let refuse = null;
  const save = {
    get: (key) => stored.get(key),
    keys: () => [...stored.keys()],
    set(key, value) {
      if (refuse === key) { refuse = null; return Promise.reject(offline()); }
      stored.set(key, structuredClone(value));
      return Promise.resolve();
    },
    remove(key) { stored.delete(key); return Promise.resolve(); },
  };
  const meta = (conversation) => ({ version: 1, entries: [{ slot: 'x', keys: ['hg-0'], conversation, turn: 1 }] });
  const a = createSlotSaves(save, { game: 'wolf' });
  a.bind('c1');
  refuse = 'hg-s0';
  await assert.rejects(a.save.set('hg-meta', meta('c1')), (error) => error.code === 'NETWORK');
  // Another page takes hg-s0.
  const b = createSlotSaves(save, { game: 'wolf' });
  b.bind('c2');
  await b.save.set('hg-meta', meta('c2'));
  assert.deepEqual([...stored.keys()], ['hg-s0']);
  // Page A's next write should take the next free slot, not keep conflicting on the slot it never stored.
  const outcome = await a.save.set('hg-meta', meta('c1')).then(() => 'stored', (error) => error.code);
  assert.equal(outcome, 'stored', `page A's next write: ${outcome}`);
  assert.deepEqual([...stored.keys()].sort(), ['hg-s0', 'hg-s1']);
  assert.deepEqual(a.save.keys(), ['hg-meta']);
});

test('deleting a slot another page saved again after the read does not delete the newer save', async () => {
  const { first, second } = twoPages();
  // Page B plays in another conversation and saves two turns into hg-s0.
  const secondTab = second.open();
  const b = await second.play(secondTab);
  b.save.startNew();
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  assert.equal((await b.save.checkpoint()).ok, true);
  assert.equal(second.saved('hg-s0'), 3);
  // Page A opens now (its snapshot of hg-s0 is the value at 3) and asks to delete hg-s0.
  const reader = first.open();
  const a = await first.play(reader);
  let reachedDelete;
  const atDelete = new Promise((resolve) => { reachedDelete = resolve; });
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const remove = reader.sdk.save.remove;
  reader.sdk.save.remove = async (key) => { reachedDelete(); await held; return remove(key); };
  const removing = a.slots.remove('hg-s0');
  await atDelete;
  // While the delete is in flight, page B saves newer progress (value 6) into the same slot.
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  assert.equal((await b.save.checkpoint()).ok, true);
  assert.equal(second.saved('hg-s0'), 6);
  release();
  const outcome = await removing.then(() => 'removed', (error) => error.code);
  assert.notEqual(outcome, 'removed', 'the slot saved again after the read was removed');
  assert.equal(second.saved('hg-s0'), 6, 'the newer save is still stored');
  assert.equal((await second.play(second.open())).state.value, 6, 'reloading the other chat gets the newer progress back');
});
