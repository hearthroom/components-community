// A call that was charged and then left the record (another tab went back to an earlier save):
// the bar names the charge first, and only another press pays again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../../game-core/src/index.mjs';
import { definition, fixture, model } from '../../game-core/conformance/fixture.mjs';
import { createTurnUxCore } from '../src/core.mjs';
import { TURN_TEXT, sentence } from '../src/copy.mjs';

const until = async (ready) => {
  for (let i = 0; i < 300; i++) { if (ready()) return; await new Promise((r) => setTimeout(r, 5)); }
  throw new Error('Timed out');
};
const bar = (game) => createTurnUxCore({ game, setTimer: (fn) => setTimeout(fn, 0), clearTimer: clearTimeout });

// The first page sends a capped call and closes; the call is charged and its entry is gone.
async function reopened() {
  const first = fixture();
  let sent = 0;
  first.sdk.context.run = () => { sent++; return new Promise(() => {}); };
  void createGame(definition(), first.sdk).turn.run([{ step: 'resolve' }], { maxCharge: 12 }).catch(() => {});
  await until(() => sent);
  first.emit('dispose');
  const f = fixture({ stored: first.stored, transcript: first.transcript });
  f.sdk.batch.close = async () => ({ status: 'closed', charged: 2, settled: true });
  f.sdk.context.run = async (_id, vars) => {
    sent++;
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'complete', settled: true, charged: 2 });
    return { ...model(4), charged: 2, callId };
  };
  const game = createGame(definition(), f.sdk);
  await game.save.restore();
  return { game, sent: () => sent, sdk: f.sdk };
}

test('one press on Retry checks and names the charge; the next press sends the step again', async () => {
  const { game, sent } = await reopened();
  const ux = bar(game);
  ux.refresh();
  assert.equal(ux.getState().status, 'needs_reconcile');
  await ux.retry();
  assert.equal(sent(), 1, 'nothing is sent before the player has seen the charge');
  const state = ux.getState();
  assert.equal(state.status, 'failed_charged');
  assert.equal(state.charge, 'some');
  for (const text of Object.values(TURN_TEXT)) assert.ok(sentence(state, text).endsWith(text.charge_some));
  await ux.retry();
  assert.equal(sent(), 2);
  assert.equal(ux.getState().status, 'ready');
  ux.dispose();
});

test('the automatic check never sends such a step again on its own', async () => {
  const { game, sent } = await reopened();
  // The same step as this page sees it when its reply was dropped: unknown, then held to check.
  let ran = false;
  const turn = { ...game.turn, pending: () => (ran ? game.turn.pending() : null), run: async () => {
    ran = true;
    return { rows: [{ step: 'resolve', status: 'unknown', charged: null, settled: null, error: 'confirmation_unavailable' }], charged: null };
  } };
  const ux = bar({ ...game, get locked() { return game.locked; }, turn });
  await ux.execute([{ step: 'resolve' }]);
  assert.equal(sent(), 1);
  assert.equal(ux.getState().status, 'failed_charged');
  ux.dispose();
});

test('while the batch is still closing, Retry only checks: no press sends the step until the charge is known', async () => {
  const { game, sent, sdk } = await reopened();
  const close = sdk.batch.close;
  sdk.batch.close = async () => ({ status: 'closing', charged: 0, settled: false });
  const ux = bar(game);
  ux.refresh();
  for (let press = 0; press < 3; press++) {
    await ux.retry();
    assert.equal(sent(), 1);
    assert.equal(ux.getState().status, 'needs_reconcile');
  }
  sdk.batch.close = close;
  await ux.retry();
  assert.equal(sent(), 1);
  assert.equal(ux.getState().status, 'failed_charged');
  await ux.retry();
  assert.equal(sent(), 2);
  ux.dispose();
});
