// A game created with { slots: true } plays exactly as before, but keeps everything in one
// compressed save key per game instead of the 1.x keys.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { definition, fixture, planSteps } from '../conformance/fixture.mjs';
import { decodeSlot } from '../src/slot-codec.mjs';

async function play(f, turns) {
  const game = createGame(definition(), f.sdk, { seed: 'seed', slots: true });
  await game.save.restore();
  if (!f.stored.size) assert.equal(game.save.startNew(), true);
  for (let i = 0; i < turns; i++) {
    const result = await game.turn.run(await game.turn.plan(planSteps));
    assert.deepEqual(result.rows.map((row) => row.status), ['applied']);
  }
  return game;
}

test('turns are saved into hg-s0 only, compressed, with nothing in the 1.x keys', async () => {
  const f = fixture();
  const game = await play(f, 2);
  await game.save.checkpoint();
  assert.deepEqual([...f.stored.keys()], ['hg-s0']);
  const { header, body } = decodeSlot(f.stored.get('hg-s0'));
  assert.equal(header.game, definition().id);
  assert.equal(header.unsettled, false);
  assert.ok(header.turn >= 2, `turn ${header.turn}`);
  assert.ok(body.keys['hg-meta'], 'the save layer index lives inside the slot');
});

test('a reload resumes the game from its slot', async () => {
  const f = fixture();
  const first = await play(f, 2);
  await first.save.checkpoint();
  const value = first.state.value;
  const again = createGame(definition(), f.sdk, { seed: 'other', slots: true });
  assert.equal(await again.save.restore(), true);
  assert.equal(again.state.value, value);
  const result = await again.turn.run(await again.turn.plan(planSteps));
  assert.deepEqual(result.rows.map((row) => row.status), ['applied']);
  assert.deepEqual([...f.stored.keys()], ['hg-s0']);
});

test('old-format keys are left alone and never read into the game', async () => {
  const f = fixture({ stored: new Map([['hg-meta', { version: 1, entries: [] }], ['hg-pending', { journals: [] }]]) });
  const game = createGame(definition(), f.sdk, { seed: 'seed', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  await game.turn.run(await game.turn.plan(planSteps));
  await game.save.checkpoint();
  assert.deepEqual([...f.stored.keys()].sort(), ['hg-meta', 'hg-pending', 'hg-s0']);
  assert.deepEqual(f.stored.get('hg-pending'), { journals: [] });
});
