// What a card can rely on once an unsaved turn is saved: save:recovered comes when a turn may start,
// the step held back says why, and a write that waits in line is told.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createLiveRecord } from '../src/live-record.mjs';
import { browser, codeOf, platform, rows, step, until } from './support/tabs.mjs';

const full = () => Object.assign(new Error('saves are full: 10 keys or 1 MB in total'), { code: 'INVALID_ARGS' });
const applied = ['applied', null, 2];

// A game with a save to load, whose last turn (+3, now 6) the store has no room for.
async function unsaved() {
  const p = platform();
  const [tab, game] = await p.begin();
  const key = await game.slots.saveAs();
  const gate = { on: true };
  tab.fail = (k) => (gate.on && (k === 'hg-s0' || k === 'hg-live') ? full() : null);
  await game.turn.run(step);
  await until(() => game.save.failure(), 'the failed save');
  return { p, tab, game, gate, key };
}

test('a step held back until the turn before is saved says so; one stopped for another reason does not', async () => {
  const { p, game } = await unsaved();
  const error = await game.turn.run(step).catch((e) => e);
  assert.deepEqual([error.heldBySave, error.sent, error.charged, error.stepCharge], [true, false, 0, 'none']);
  assert.equal(p.sends, 2);
  const taken = platform();
  for (let i = 0; i < 10; i++) taken.disk.set(`own-${i}`, 'x');
  const other = await taken.play(taken.open());
  other.save.startNew();
  const refused = await other.turn.run(step).catch((e) => e);
  assert.deepEqual([refused.code, refused.sent, refused.heldBySave], ['slots_full', false, undefined]);
});

for (const [name, act, value] of [
  ['another game is loaded', (game, key) => game.slots.load(key), 3],
  ['a new game is started', (game) => game.slots.startNew(), 0],
  ['the game is saved as a copy', (game) => game.slots.saveAs(), 6],
]) test(`${name} and the unsaved turn is saved on the way: save:recovered comes after it, and a turn started then does not get in between`, async () => {
  const { p, game, gate, key } = await unsaved();
  const seen = [];
  let started = null;
  game.on('save:recovered', () => { seen.push(game.state.value); started = game.turn.run(step); });
  gate.on = false;
  assert.equal(await codeOf(act(game, key)), null);
  assert.deepEqual(seen, [value]);
  assert.deepEqual(rows(await started), [applied]);
  assert.deepEqual([game.state.value, p.sends], [value + 3, 3]);
});

test('two changes of the saves in a row: save:recovered comes after both', async () => {
  const { game, gate, key } = await unsaved();
  const seen = [];
  game.on('save:recovered', () => seen.push(game.state.value));
  gate.on = false;
  await Promise.all([game.slots.saveAs(), game.slots.load(key)]);
  assert.deepEqual(seen, [3]);
});

test('a save is deleted: the turn is saved, and save:recovered has come when that is over', async () => {
  const { tab, game, gate, key } = await unsaved();
  let told = 0;
  game.on('save:recovered', () => { told += 1; });
  const { remove } = tab.sdk.save;
  tab.sdk.save.remove = async (k) => { await remove(k); if (k === key) gate.on = false; };
  await game.slots.remove(key);
  assert.deepEqual([told, game.save.failure()], [1, null]);
});

test('a write that has to wait its turn is told, and told once when the line is empty', async () => {
  const p = platform();
  const [tab, game] = await p.begin();
  const seen = [];
  for (const type of ['save:waiting', 'save:caught-up']) game.on(type, () => seen.push([type, game.save.waiting()]));
  assert.equal(game.save.waiting(), false);
  let busy = 1;
  tab.fail = (key) => (key === 'hg-s0' && busy-- > 0 ? Object.assign(new Error('slow down'), { code: 'RATE_LIMITED', data: { retryAfter: 2.2 } }) : null);
  await game.turn.run(step);
  await until(() => seen.length > 1, 'the line to clear');
  assert.deepEqual(seen, [['save:waiting', true], ['save:caught-up', false]]);
  assert.equal(game.save.failure(), null);
});

test('a short pause between writes is not worth a word', async () => {
  const p = platform();
  const [tab, game] = await p.begin();
  const seen = [];
  game.on('save:waiting', () => seen.push(1));
  let busy = 1;
  tab.fail = () => (busy-- > 0 ? Object.assign(new Error('slow down'), { code: 'RATE_LIMITED', data: { retryAfter: 0.1 } }) : null);
  await game.turn.run(step);
  await game.save.checkpoint();
  assert.deepEqual(seen, []);
});

test('a row in the browser\'s record that names no call is not taken for one', () => {
  const storage = browser();
  const row = (task) => ({ at: Date.now(), page: 'p', task });
  storage.setItem('hg-live:g', JSON.stringify({ v: 1, game: 'g', rows: { a: row({ inFlight: { key: 'k' } }), b: row({ inFlight: null }), c: row(null), d: null, e: 7 } }));
  const save = { get: () => undefined, set: async () => {}, remove: async () => {}, keys: () => [] };
  const record = createLiveRecord(save, { game: 'g', limits: { maxValueBytes: 1e6 }, continues: () => true, storage });
  assert.deepEqual(Object.keys(record.rows()), ['a']);
});
