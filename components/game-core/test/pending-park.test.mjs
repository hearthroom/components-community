// Ported from the official game-core 1.0.11 tests (hearthroom/components 875c2b1).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { definition, fixture, nextGameEvent, planSteps } from '../conformance/fixture.mjs';
import { noise, read } from './stored-noise.mjs';

// The shape found on a player's card on 2026-12-19: two earlier conversations each left a
// completed paid turn that never reached a checkpoint (56 KB and 7 KB), and every new
// conversation was refused before its first turn was sent.
test('completed games from other conversations that fill the pending key make room for a new one and both still continue', { timeout: 5000 }, async () => {
  const f = fixture();
  const big = definition({ initial: seed => ({ seed, value: 0, data: noise(55000, 1) }) });
  const small = definition({ initial: seed => ({ seed, value: 0, data: noise(5500, 2) }) });
  const bytes = (value) => Buffer.byteLength(JSON.stringify(value));
  const first = createGame(big, f.sdk);
  await first.turn.run(await first.turn.plan(planSteps), { maxCharge: 3 });
  let missing = nextGameEvent(first, 'save:missing');
  f.transcript.id = 'other';
  f.emit('conversation:switch', { conversationId: 'other' });
  await missing;
  const second = createGame(small, f.sdk);
  await second.save.restore().catch(() => {});
  assert.equal(second.save.startNew(), true);
  await second.turn.run(await second.turn.plan(planSteps), { maxCharge: 3 });
  assert.deepEqual(read(f.sdk.save.get('hg-pending')).journals.map((j) => [j.position.conversation, j.completed]),
    [['opaque', true], ['other', true]]);
  assert.ok(bytes(f.sdk.save.get('hg-pending')) > 63000);

  missing = nextGameEvent(second, 'save:missing');
  f.transcript.id = 'third';
  f.emit('conversation:switch', { conversationId: 'third' });
  await missing;
  assert.equal(second.save.startNew(), true);
  const result = await second.turn.run(await second.turn.plan(planSteps), { maxCharge: 3 });
  assert.ok(result.rows.length > 0 && result.rows.every((row) => row.status === 'applied'), JSON.stringify(result.rows));
  assert.ok(f.sdk.save.keys().length <= 10);
  for (const key of f.sdk.save.keys()) assert.ok(bytes(f.sdk.save.get(key)) <= 64 * 1024, key);

  for (const [id, def] of [['opaque', big], ['other', small], ['third', small]]) {
    f.transcript.id = id;
    const reopened = createGame(def, f.sdk);
    assert.equal(await reopened.save.restore(), true, id);
    assert.equal(reopened.state.value, 2, id);
  }

  // Back in the parked game: the next turn plays on from it and the parked copy goes away.
  assert.equal(read(f.sdk.save.get('hg-pending-1')).position.conversation, 'opaque');
  f.transcript.id = 'opaque';
  const back = createGame(big, f.sdk);
  assert.equal(await back.save.restore(), true);
  await back.turn.run(await back.turn.plan(planSteps), { maxCharge: 3 });
  const reread = createGame(big, f.sdk);
  assert.equal(await reread.save.restore(), true);
  assert.equal(reread.state.value, 4);
  const copies = ['hg-pending', 'hg-pending-1', 'hg-pending-2'].flatMap((key) => {
    const value = read(f.sdk.save.get(key));
    return (value?.journals ?? (value ? [value] : [])).filter((j) => j.position.conversation === 'opaque');
  });
  assert.equal(copies.length, 1);
  for (const [id, def] of [['other', small], ['third', small]]) {
    f.transcript.id = id;
    const reopened = createGame(def, f.sdk);
    assert.equal(await reopened.save.restore(), true, id);
    assert.equal(reopened.state.value, 2, id);
  }
});

test('a full journal never evicts a paid checkpoint from a different conversation', { timeout: 5000 }, async () => {
  const f = fixture();
  const def = definition({ initial: seed => ({ seed, value: 0, data: noise(36000, 3) }) });
  const game = createGame(def, f.sdk);
  await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
  const missing = nextGameEvent(game, 'save:missing');
  f.transcript.id = 'other';
  f.emit('conversation:switch', { conversationId: 'other' });
  await missing;
  assert.equal(game.save.startNew(), true);
  // The earlier paid turn moves to a key of its own; the new game is not refused.
  await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 2);
  assert.equal(read(f.sdk.save.get('hg-pending-1')).position.conversation, 'opaque');
  for (const id of ['opaque', 'other']) {
    f.transcript.id = id;
    const reopened = createGame(def, f.sdk);
    assert.equal(await reopened.save.restore(), true, id);
    assert.equal(reopened.state.value, 2, id);
  }
});

test('with no free key left, a full journal still refuses the new game instead of evicting paid progress', { timeout: 5000 }, async () => {
  const f = fixture();
  for (let i = 0; i < 9; i++) f.stored.set('other-' + i, { filler: true });
  const def = definition({ initial: seed => ({ seed, value: 0, data: noise(36000, 3) }) });
  const game = createGame(def, f.sdk);
  await game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 });
  const missing = nextGameEvent(game, 'save:missing');
  f.transcript.id = 'other';
  f.emit('conversation:switch', { conversationId: 'other' });
  await missing;
  assert.equal(game.save.startNew(), true);
  await assert.rejects(game.turn.run(await game.turn.plan(planSteps), { maxCharge: 3 }), /storage budget/);
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 1);
  f.transcript.id = 'opaque';
  const reopened = createGame(def, f.sdk);
  assert.equal(await reopened.save.restore(), true);
  assert.equal(reopened.state.value, 2);
});
