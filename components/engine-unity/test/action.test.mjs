import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../../game-core/src/index.mjs';
import { fixture } from '../../game-core/conformance/fixture.mjs';
import definition from '../templates/action/definition.mjs';

test('the beacon and checkpoint survive reload without issuing another AI turn', async () => {
  const f = fixture();
  let calls = 0;
  f.sdk.context.run = async () => {
    calls++;
    return { status:'complete', text:'ok', settled:true, charged:1,
      toolCall:{valid:true,name:'collect',args:{}} };
  };
  const game = createGame(definition, f.sdk, { seed:'beacon' });
  await game.save.restore();
  assert.equal(game.dispatch('record',{x:-1,cleared:true}).ok, false);
  assert.equal(game.dispatch('record',{x:728,cleared:true}).ok, true);
  assert.equal((await game.turn.run([{step:'aiCollect'}])).rows[0].status, 'applied');
  assert.equal((await game.save.checkpoint()).ok, true);
  assert.equal(game.dispatch('record',{x:119,cleared:true}).ok, true);
  const other = fixture({ stored:f.stored, transcript:f.transcript });
  const fresh = createGame(definition, other.sdk);
  assert.equal(await fresh.save.restore(),true);
  assert.deepEqual(fresh.state, {x:728,cleared:true,count:1});
  assert.deepEqual(fresh.replay(fresh.log()),fresh.state);
  assert.equal(calls,1);
});
