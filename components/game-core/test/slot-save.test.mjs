// The save layer keeps its own keys (hg-meta, hg-0..5, hg-pending); in slot mode they live
// inside one compressed stage key per game. These tests drive that virtual store directly.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSlotSaves } from '../src/slot-save.mjs';
import { decodeSlot } from '../src/slot-codec.mjs';
import { canonical } from '../src/state.mjs';

function fakeSave(initial = {}) {
  const stored = new Map(Object.entries(initial));
  const writes = [];
  return {
    stored, writes,
    get: (key) => stored.get(key),
    keys: () => [...stored.keys()],
    set(key, value) {
      if (Buffer.byteLength(JSON.stringify(value)) > 64 * 1024) return Promise.reject(Object.assign(new Error('save value is too large'), { code: 'INVALID_ARGS' }));
      if (!stored.has(key) && stored.size >= 10) return Promise.reject(Object.assign(new Error('too many save keys'), { code: 'INVALID_ARGS' }));
      writes.push(key); stored.set(key, value); return Promise.resolve();
    },
    remove(key) { stored.delete(key); return Promise.resolve(); },
  };
}

const meta = (conversation, keys = ['hg-0'], turn = 1) => ({ version: 1, entries: [{ slot: 'x', keys, conversation, turn }] });

test('nothing is stored until the game writes; then its keys land in one slot, hg-s0 first', async () => {
  const save = fakeSave();
  const slots = createSlotSaves(save, { game: 'wolf' });
  slots.bind('c1');
  assert.deepEqual(slots.save.keys(), []);
  await slots.save.set('hg-0', 'snapshot text');
  await slots.save.set('hg-meta', meta('c1'));
  assert.deepEqual([...save.stored.keys()], ['hg-s0']);
  const { header, body } = decodeSlot(save.stored.get('hg-s0'));
  assert.equal(header.conversation, 'c1');
  assert.equal(header.turn, 1);
  assert.deepEqual(body.keys, { 'hg-0': 'snapshot text', 'hg-meta': meta('c1') });
  assert.deepEqual(slots.save.keys().sort(), ['hg-0', 'hg-meta']);
  assert.equal(slots.save.get('hg-0'), 'snapshot text');
});

test('a checkpoint chunk no index entry names yet is not stored', async () => {
  const save = fakeSave();
  const slots = createSlotSaves(save, { game: 'wolf' });
  slots.bind('c1');
  await slots.save.set('hg-meta', meta('c1', ['hg-0']));
  await slots.save.set('hg-0', 'old');
  await slots.save.set('hg-1', 'new, not indexed yet');
  assert.deepEqual(Object.keys(decodeSlot(save.stored.get('hg-s0')).body.keys).sort(), ['hg-0', 'hg-meta']);
  assert.equal(slots.save.get('hg-1'), 'new, not indexed yet', 'this page still reads it');
  await slots.save.set('hg-meta', meta('c1', ['hg-1'], 2));
  assert.deepEqual(Object.keys(decodeSlot(save.stored.get('hg-s0')).body.keys).sort(), ['hg-1', 'hg-meta']);
});

test('each conversation resumes its own slot; a new one takes the next free key', async () => {
  const save = fakeSave();
  const slots = createSlotSaves(save, { game: 'wolf' });
  slots.bind('c1');
  await slots.save.set('hg-meta', meta('c1'));
  slots.bind('c2');
  assert.deepEqual(slots.save.keys(), [], 'c2 starts empty, c1 is untouched');
  await slots.save.set('hg-meta', meta('c2'));
  assert.deepEqual([...save.stored.keys()].sort(), ['hg-s0', 'hg-s1']);
  slots.bind('c1');
  assert.deepEqual(slots.save.get('hg-meta'), meta('c1'));
  const fresh = createSlotSaves(save, { game: 'wolf' });
  fresh.bind('c2');
  assert.deepEqual(fresh.save.get('hg-meta'), meta('c2'), 'a reload finds it from the headers');
});

test('a slot write that does not fit is refused, and the value is not kept', async () => {
  const save = fakeSave();
  const slots = createSlotSaves(save, { game: 'wolf' });
  slots.bind('c1');
  await slots.save.set('hg-pending', { small: true });
  const noise = Array.from({ length: 12000 }, (_, i) => ((i * 2654435761) >>> 0).toString(36)).join('');
  await assert.rejects(slots.save.set('hg-pending', { noise }), (error) => error.code === 'save_over_budget');
  assert.deepEqual(slots.save.get('hg-pending'), { small: true });
  assert.deepEqual(decodeSlot(save.stored.get('hg-s0')).body.keys['hg-pending'], { small: true });
});

test('with every key taken, the first write of a new game is refused as slots_full', async () => {
  const initial = Object.fromEntries(Array.from({ length: 10 }, (_, i) => ['k' + i, 1]));
  const slots = createSlotSaves(fakeSave(initial), { game: 'wolf' });
  slots.bind('c1');
  await assert.rejects(slots.save.set('hg-meta', meta('c1')), (error) => error.code === 'slots_full');
  assert.deepEqual(slots.save.keys(), []);
});

test('the stage write starts synchronously, so a page-hide save is on its way before the page freezes', () => {
  const save = fakeSave();
  const slots = createSlotSaves(save, { game: 'wolf' });
  slots.bind('c1');
  const pending = slots.save.set('hg-pending', { journal: 1 });
  assert.deepEqual(save.writes, ['hg-s0']);
  return pending;
});

test('writes in a row each start from the rev the previous one left', async () => {
  const save = fakeSave();
  const slots = createSlotSaves(save, { game: 'wolf' });
  slots.bind('c1');
  await Promise.all([slots.save.set('hg-pending', { a: 1 }), slots.save.set('hg-meta', meta('c1')), slots.save.remove('hg-pending')]);
  const { header, body } = decodeSlot(save.stored.get('hg-s0'));
  assert.equal(header.rev, 3);
  assert.deepEqual(Object.keys(body.keys), ['hg-meta']);
});

test('a slot with an unfinished journal says so in its header', async () => {
  const save = fakeSave();
  const slots = createSlotSaves(save, { game: 'wolf' });
  slots.bind('c1');
  await slots.save.set('hg-pending', { game: 'wolf', position: { conversation: 'c1' }, completed: false });
  assert.equal(decodeSlot(save.stored.get('hg-s0')).header.unsettled, true);
  await slots.save.set('hg-pending', { game: 'wolf', position: { conversation: 'c1' }, completed: true });
  assert.equal(decodeSlot(save.stored.get('hg-s0')).header.unsettled, false);
});

const record = (g, value) => ({ game: 'wolf', stateHash: 'h' + g, position: { conversation: 'c1' }, machine: { g, turn: g, state: { value, text: '狼人'.repeat(50) } } });
const indexed = (id, g) => ({ version: 1, entries: [{ slot: id, keys: ['hg-0'], conversation: 'c1', turn: g }] });

test('a checkpoint is stored as an object and reads back as the same text', async () => {
  const save = fakeSave();
  const slots = createSlotSaves(save, { game: 'wolf' });
  slots.bind('c1');
  const text = canonical(record(3, 1));
  await slots.save.set('hg-0', text);
  await slots.save.set('hg-meta', indexed('a', 3));
  const { body } = decodeSlot(save.stored.get('hg-s0'));
  assert.equal(body.keys['hg-0'], undefined, 'not stored as an escaped string');
  assert.deepEqual(body.records.a, record(3, 1));
  const again = createSlotSaves(save, { game: 'wolf' });
  again.bind('c1');
  assert.equal(again.save.get('hg-0'), text);
});

test('a journal starting from the checkpoint state stores that state once', async () => {
  const save = fakeSave();
  const slots = createSlotSaves(save, { game: 'wolf' });
  slots.bind('c1');
  await slots.save.set('hg-0', canonical(record(3, 1)));
  await slots.save.set('hg-meta', indexed('a', 3));
  const journal = { game: 'wolf', position: { conversation: 'c1' }, completed: false, turn: 4,
    frame: { machine: record(3, 1).machine, stateHash: 'h3' }, commands: [{ g: 4 }] };
  await slots.save.set('hg-pending', journal);
  const { body } = decodeSlot(save.stored.get('hg-s0'));
  assert.deepEqual(body.keys['hg-pending'].frame.machine, { $slotRecord: 'a' });
  const again = createSlotSaves(save, { game: 'wolf' });
  again.bind('c1');
  assert.deepEqual(again.save.get('hg-pending'), journal);
});

test('a completed journal the newest checkpoint covers is not stored beside it', async () => {
  const save = fakeSave();
  const slots = createSlotSaves(save, { game: 'wolf' });
  slots.bind('c1');
  const done = { game: 'wolf', position: { conversation: 'c1' }, completed: true, turn: 3,
    frame: { machine: record(1, 0).machine, stateHash: 'h1' }, commands: [{ g: 2 }, { g: 3 }] };
  await slots.save.set('hg-pending', done);
  await slots.save.set('hg-0', canonical(record(3, 1)));
  await slots.save.set('hg-meta', indexed('a', 3));
  const { body } = decodeSlot(save.stored.get('hg-s0'));
  assert.equal(body.keys['hg-pending'], undefined);
  assert.deepEqual(slots.save.get('hg-pending'), done, 'this page keeps it until the save layer clears it');
  const open = { ...done, completed: false };
  await slots.save.set('hg-pending', open);
  assert.ok(decodeSlot(save.stored.get('hg-s0')).body.keys['hg-pending'], 'an unfinished one is always stored');
});

test('every slot write reports its key and stored size', async () => {
  const seen = [];
  const slots = createSlotSaves(fakeSave(), { game: 'wolf', onWrite: (written) => seen.push(written) });
  slots.bind('c1');
  await slots.save.set('hg-pending', { a: 1 });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].key, 'hg-s0');
  assert.ok(seen[0].bytes > 0);
});

// When the record of a call on its way may go: only with a write that puts the call, or what came of
// it, into the slot. `made` is the number of outcomes a checkpoint holds.
const callAt = (stepAt, extra = {}) => ({ execution: 'e', turn: 2, offset: stepAt, commands: [], frame: { machine: { g: 1 } },
  position: { conversation: 'c1' }, inFlight: { channel: 'context', key: `hg:g:e:2:${stepAt}:0` }, ...extra });
const room = { maxKeys: 10, maxValueBytes: 64 * 1024, maxTotalBytes: null };
const shelf = () => { const kept = new Map(); return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); }, removeItem: (k) => { kept.delete(k); }, kept }; };
async function recorded(stepAt = 0, { save = fakeSave(), storage = shelf(), before, task } = {}) {
  const slots = createSlotSaves(save, { game: 'wolf', storage, limits: room });
  slots.bind('c1');
  await slots.save.set('hg-meta', meta('c1'));
  await before?.(slots);
  await slots.recordTurn(callAt(stepAt, task));
  const held = () => [storage.kept.size > 0, save.stored.has('hg-live')];
  assert.deepEqual(held(), [true, true]);
  return { slots, save, storage, held };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test('the record of a call stays while nothing in the slot holds the call', async () => {
  const older = callAt(0, { turn: 1, completed: true, inFlight: null });
  const writes = {
    'a part of a checkpoint': (s) => s.set('hg-0', 'part'),
    'the index of a checkpoint made before the outcome': (s) => s.set('hg-meta', meta('c1', ['hg-0'], 2), { made: 0 }),
    'the journal of the turn before': (s) => s.set('hg-pending', older),
    'the removal of the journal of the turn before': (s) => s.remove('hg-pending'),
  };
  for (const [name, write] of Object.entries(writes)) {
    const { slots, held } = await recorded(0, { before: (s) => s.save.set('hg-pending', older) });
    await write(slots.save); await settle();
    assert.deepEqual(held(), [true, true], name);
    slots.turnSettled();
    // Asked for before the outcome, written after it: it holds the game as it was before.
    await slots.save.set('hg-meta', meta('c1', ['hg-0'], 2), { made: slots.outcomes() - 1 }); await settle();
    assert.deepEqual(held(), [true, true], `${name}, then an old checkpoint`);
    await slots.save.set('hg-meta', meta('c1', ['hg-1'], 2), { made: slots.outcomes() }); await settle();
    assert.deepEqual(held(), [false, false], `${name}, then a checkpoint that holds the outcome`);
  }
});

test('the record of a later step stays when the journal of an earlier step of its turn is written', async () => {
  const { slots, held } = await recorded(1);
  await slots.save.set('hg-pending', callAt(0)); await settle();
  assert.deepEqual(held(), [true, true]);
  await slots.save.set('hg-pending', callAt(1)); await settle();
  assert.deepEqual(held(), [false, false], 'the call itself');
});

test('the record of a retry stays when the journal of the attempt before is written or removed', async () => {
  const attempt = (retryCount, extra) => callAt(0, { retryCount, completed: true, inFlight: null, ...extra });
  const { slots, held } = await recorded(0, { task: { retryCount: 1 }, before: (s) => s.save.set('hg-pending', attempt(1)) });
  await slots.save.remove('hg-pending'); await settle();
  assert.deepEqual(held(), [true, true], 'an attempt refused before it was sent has the same number');
  await slots.save.set('hg-pending', attempt(0)); await settle();
  assert.deepEqual(held(), [true, true]);
  await slots.save.set('hg-pending', attempt(1)); await settle();
  assert.deepEqual(held(), [false, false], 'its own outcome');
});

test('a refused write that would have held the call leaves its record', async () => {
  const { slots, save, held } = await recorded();
  const { set } = save;
  save.set = (key, value) => (key === 'hg-s0' ? Promise.reject(Object.assign(new Error('down'), { code: 'NETWORK' })) : set(key, value));
  await assert.rejects(slots.save.set('hg-pending', callAt(0))); await settle();
  assert.deepEqual(held(), [true, true]);
  save.set = set;
  await slots.save.set('hg-0', 'part'); await settle();
  assert.deepEqual(held(), [true, true], 'and the next write of something else does not remove it');
});

test('a page opened later: the record stays until its call is taken up, and goes when that is stored or given up', async () => {
  for (const end of ['stored', 'given up']) {
    const first = await recorded();
    const save = fakeSave(Object.fromEntries(first.save.stored));
    const slots = createSlotSaves(save, { game: 'wolf', storage: first.storage, limits: room });
    slots.bind('c1');
    const held = () => [first.storage.kept.size > 0, save.stored.has('hg-live')];
    await slots.save.set('hg-0', 'part'); // the store holds the same slot after it: a part no index names is left out
    await settle();
    assert.deepEqual(held(), [true, true], 'not taken up yet');
    slots.takeRecord();
    if (end === 'stored') await slots.save.set('hg-0', 'other part'); else await slots.save.remove('hg-pending');
    await settle();
    assert.deepEqual(held(), [false, false], end);
  }
});

test('a page opened later: a record the save has moved on from goes with the next write', async () => {
  const first = await recorded();
  const save = fakeSave(Object.fromEntries(first.save.stored));
  const played = fakeSave(); // the same chat, played on elsewhere
  const other = createSlotSaves(played, { game: 'wolf' });
  other.bind('c1');
  await other.save.set('hg-meta', meta('c1', ['hg-3'], 7));
  save.stored.set('hg-s0', played.stored.get('hg-s0'));
  const slots = createSlotSaves(save, { game: 'wolf', storage: first.storage, limits: room });
  slots.bind('c1');
  assert.equal(slots.recordedTurn(), null);
  await slots.save.set('hg-0', 'part'); await settle();
  assert.deepEqual([first.storage.kept.size > 0, save.stored.has('hg-live')], [false, false]);
});
