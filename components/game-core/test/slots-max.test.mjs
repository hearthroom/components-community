// slots: { max }: a card uses fewer than the ten save keys the platform gives it, which leaves
// room for the record that takes a call back when its page goes away.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { definition, fixture } from '../conformance/fixture.mjs';
import { codeOf, die, platform, rows, sleep, step } from './support/tabs.mjs';

const applied = [['applied', null, 2]];
const max = 8;

/** The card's pages, all of them with a limit (or none). */
function limited(p, slots = { max }) {
  const { play } = p;
  p.play = (tab, def = definition(), options = {}) => play(tab, def, { slots, ...options });
  return p;
}
async function filled(p, count) {
  const [A, a] = await p.begin();
  for (let i = 1; i < count; i++) await a.slots.saveAs(`hg-s${i}`);
  // A fresh page: this one has used up the writes it allows itself in a minute.
  A.close();
  const B = p.open();
  return [B, await p.play(B)];
}

test('the numbers follow the limit, and a full game takes no other slot', async () => {
  const p = limited(platform());
  const [, a] = await filled(p, 7);
  assert.deepEqual(a.slots.usage(), { usedKeys: 7, totalKeys: 8, legacyKeys: 0, freeSlots: 1 });
  await a.slots.saveAs();
  assert.deepEqual(a.slots.usage(), { usedKeys: 8, totalKeys: 8, legacyKeys: 0, freeSlots: 0 });
  for (const key of [undefined, 'hg-s9']) assert.equal(await codeOf(a.slots.saveAs(key)), 'slots_full');
  await a.slots.saveAs('hg-s3', { overwrite: true });
  await a.slots.load('hg-s3');
  assert.deepEqual(rows(await a.turn.run(step)), applied);
  await a.slots.startNew();
  assert.deepEqual(rows(await a.turn.run(step)), applied);
  await a.slots.remove('hg-s7');
  assert.equal(await a.slots.saveAs(), 'hg-s7');
});

for (const [options, name] of [[undefined, 'without a cap'], [{ maxCharge: 50 }, 'with a cap']]) {
  test(`with every slot taken, a page that goes away during a call takes its answer back (${name})`, async () => {
    for (const slots of [{ max }, true]) {
      const p = limited(platform(), slots);
      const [A, a] = await filled(p, slots === true ? 10 : max);
      const { call } = await p.running(A, a, options);
      assert.equal(p.disk.has('hg-live'), slots !== true && !options);
      die(A);
      call.settle(7);
      await sleep(20);
      const b = await p.play(p.open());
      if (slots === true && !options) { assert.equal(b.turn.pending(), null, 'the ten keys of a card without a limit leave no room'); continue; }
      assert.deepEqual(rows(await b.turn.resume({ manual: true })), applied);
      assert.deepEqual([b.state.value, p.ops.size, b.locked], [10, 2, null]);
      assert.deepEqual(rows(await b.turn.run(step)), applied);
    }
  });
}

test('a chat without a slot is refused before anything is sent, and the record of another chat stays', async () => {
  const p = limited(platform());
  const [A, a] = await filled(p, max);
  await p.running(A, a);
  die(A);
  const record = structuredClone(p.disk.get('hg-live'));
  assert.ok(record);
  const q = limited(platform({ disk: p.disk, id: 'other' }));
  const b = await q.play(q.open());
  b.save.startNew();
  const refused = await b.turn.run(step).then(() => null, (error) => error);
  assert.deepEqual([refused.code, refused.sent, refused.charged], ['slots_full', false, 0]);
  assert.equal((await b.save.checkpoint()).ok, false);
  assert.equal(q.sends, 0);
  assert.deepEqual(p.disk.get('hg-live'), record);
  assert.equal(p.keys().filter((key) => key !== 'hg-live').length, max);
});

test('more saves than the limit, made before there was one: all listed, played, replaced and deleted; none added', async () => {
  const p = platform();
  await filled(p, 10);
  limited(p);
  const b = await p.play(p.open());
  assert.equal(b.slots.list().length, 10);
  assert.deepEqual(b.slots.usage(), { usedKeys: 10, totalKeys: 8, legacyKeys: 0, freeSlots: 0 });
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  await b.save.checkpoint();
  assert.equal(p.saved(), 6, 'the game being played is written to its own slot');
  await b.slots.saveAs('hg-s9', { overwrite: true });
  await b.slots.load('hg-s8');
  for (const key of ['hg-s9', 'hg-s8']) {
    await b.slots.remove(key);
    assert.equal(await codeOf(b.slots.saveAs()), 'slots_full');
  }
  await b.slots.remove('hg-s7');
  assert.equal(await b.slots.saveAs(), 'hg-s7');
});

test('every key the card uses counts: its own, other games\' and the old format\'s', async () => {
  const p = limited(platform({ own: 3 }));
  p.disk.set('hg-pending-2', { old: true });
  const [, a] = await filled(p, 4);
  assert.deepEqual(a.slots.usage(), { usedKeys: 8, totalKeys: 8, legacyKeys: 1, freeSlots: 0 });
  assert.equal(await codeOf(a.slots.saveAs()), 'slots_full');
});

test('no limit, or ten: as before', async () => {
  for (const slots of [true, {}, { max: 10 }]) {
    const p = limited(platform(), slots);
    const [, a] = await filled(p, 10);
    assert.deepEqual(a.slots.usage(), { usedKeys: 10, totalKeys: 10, legacyKeys: 0, freeSlots: 0 });
  }
});

test('a limit that makes no sense fails when the game is created', () => {
  for (const value of [0, 11, -1, 1.5, '8', null, NaN]) {
    assert.throws(() => createGame(definition(), fixture().sdk, { slots: { max: value } }), { name: 'TypeError', message: /slots\.max/ });
  }
});
