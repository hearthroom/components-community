import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { definition, fixture, nextGameEvent } from '../conformance/fixture.mjs';
import { noise, read } from './stored-noise.mjs';

test('unresolved journals from other conversations give way when the current turn needs the room', { timeout: 5000 }, async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk);
  const run = f.sdk.context.run;
  // Every conversation but the last leaves its turn unresolved, as a model that never called its tool does.
  f.sdk.context.run = async (...args) => {
    const result = await run(...args);
    return /^(opaque$|old-)/.test(f.transcript.id) ? { ...result, settled: false } : result;
  };
  const switchTo = async (conversationId) => {
    const missing = nextGameEvent(game, 'save:missing');
    f.transcript.id = conversationId;
    f.transcript.contexts = [];
    f.emit('conversation:switch', { conversationId });
    await missing;
    assert.equal(game.save.startNew(`${conversationId}-seed`), true);
  };
  let seed = 10;
  // Each journal carries different text, as different games would.
  const big = () => [{ step: 'resolve', input: { extra: noise(13500, seed++) } }];
  assert.equal((await game.turn.run(big())).rows[0].status, 'unknown');
  for (const id of ['old-1', 'old-2', 'old-3']) {
    await switchTo(id);
    assert.equal((await game.turn.run(big())).rows[0].status, 'unknown');
  }
  assert.equal(read(f.stored.get('hg-pending')).journals.length, 4);
  await switchTo('now');
  assert.equal((await game.turn.run(big())).rows[0].status, 'applied');
  // A paid plan writes its journal before sending: the oldest unresolved journal makes room.
  await switchTo('plan');
  const planned = await game.turn.run([...big(), ...big()].map((step) => ({ ...step, input: { extra: noise(9000, seed++) } })), { maxCharge: 9 });
  assert.equal(planned.rows.every((row) => row.status === 'applied'), true);
  const stored = f.stored.get('hg-pending');
  const saved = read(stored);
  const kept = (saved?.journals ?? (saved ? [saved] : [])).map((task) => task.position.conversation);
  assert.ok(new TextEncoder().encode(JSON.stringify(stored ?? null)).length <= 65536);
  assert.equal(kept.includes('opaque'), false, 'the oldest unresolved journal gave way');
  assert.equal(kept.includes('old-3'), true, 'newer unresolved journals stay while they fit');
});
