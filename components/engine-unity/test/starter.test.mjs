import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../../game-core/src/index.mjs';
import { fixture } from '../../game-core/conformance/fixture.mjs';
import definition from '../templates/definition.mjs';

test('collect a star, ask the model once, save, reload and finish the constellation', async () => {
  const f = fixture();
  let calls = 0;
  f.sdk.context.run = async () => {
    calls++;
    return { status: 'complete', text: 'ok', settled: true, charged: 1,
      toolCall: { valid: true, name: 'collect', args: {} } };
  };
  const game = createGame(definition, f.sdk, { seed: 'star' });
  await game.save.restore();
  assert.equal(game.dispatch('collect', {}).ok, true);
  assert.equal((await game.turn.run([{ step: 'aiCollect' }])).rows[0].status, 'applied');
  assert.equal(calls, 1);
  assert.equal(game.state.count, 2);
  assert.equal((await game.save.checkpoint()).ok, true);
  const other = fixture({ stored: f.stored, transcript: f.transcript });
  const fresh = createGame(definition, other.sdk);
  assert.equal(await fresh.save.restore(), true);
  assert.equal(fresh.state.count, 2);
  for (let i = 0; i < 3; i++) assert.equal(fresh.dispatch('collect', {}).ok, true);
  assert.equal(fresh.dispatch('collect', {}).ok, false);
  assert.equal(fresh.state.count, 5);
  assert.deepEqual(fresh.replay(fresh.log()), fresh.state);
});
