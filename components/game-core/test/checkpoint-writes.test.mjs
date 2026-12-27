import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { createGame } from '../src/index.mjs';
import { definition, fixture } from '../conformance/fixture.mjs';
import { decodeSlot } from '../src/slot-codec.mjs';

async function start(f, slots = true) {
  const game = createGame(definition(), f.sdk, { seed: 'one', slots });
  if (!await game.save.restore()) assert.equal(game.save.startNew(), true);
  return game;
}

function move(game) {
  assert.ok(game.dispatch('move', { by: 1 }).ok);
  return game.save.checkpoint();
}

test('one slot write per snapshot, including the eleventh action four seconds apart', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100_000 });
  const f = fixture();
  const game = await start(f);
  for (let i = 1; i <= 15; ++i) {
    t.mock.timers.tick(4000);
    assert.ok((await move(game)).ok);
    assert.deepEqual(f.writes, Array(i).fill('hg-s0'));
    assert.equal(decodeSlot(f.stored.get('hg-s0')).header.rev, i);
  }
  assert.equal((await start(f)).state.value, 15);
});

test('refusing the complete slot does not advance the old save or its revision', async () => {
  const f = fixture();
  const game = await start(f);
  await move(game);
  const before = f.stored.get('hg-s0');
  const set = f.sdk.save.set;
  f.sdk.save.set = async () => { throw new Error('refused'); };
  assert.equal((await move(game)).ok, false);
  assert.deepEqual(f.stored.get('hg-s0'), before);
  const copy = fixture({ stored: structuredClone(f.stored) });
  assert.equal((await start(copy)).state.value, 1);
  f.sdk.save.set = set;
  assert.ok((await game.save.checkpoint()).ok);
  assert.equal(decodeSlot(f.stored.get('hg-s0')).header.rev, 2);
  assert.equal((await start(f)).state.value, 2);
});

test('flat saves still publish the index last', async () => {
  const f = fixture();
  const game = await start(f, false);
  assert.ok((await move(game)).ok);
  assert.deepEqual(f.writes, ['hg-0', 'hg-meta']);
  assert.equal((await start(f, false)).state.value, 1);
});

test('a host declaring a smaller write window is respected before sending', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100_000 });
  const f = fixture();
  f.sdk.save.limits = () => ({ writesPerMinute: 2 });
  const game = await start(f);
  assert.ok((await game.save.checkpoint(undefined, { critical: true })).ok);
  assert.ok((await game.save.checkpoint(undefined, { critical: true })).ok);
  const last = move(game);
  await tick();
  assert.equal(f.writes.length, 2);
  t.mock.timers.tick(60_051);
  assert.ok((await last).ok);
  assert.equal(f.writes.length, 3);
});
