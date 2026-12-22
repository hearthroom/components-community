// A turn with a charge limit whose call was charged, and whose entry then left the list the page
// reads (another tab loaded an earlier save). Closing the batch reports what it was charged.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { definition, fixture } from '../conformance/fixture.mjs';

const step = [{ step: 'resolve' }];
const until = async (ready) => {
  for (let i = 0; i < 300; i++) { if (ready()) return; await new Promise((r) => setTimeout(r, 5)); }
  throw new Error('Timed out');
};
const brief = (result) => result?.rows?.map(({ status, error, charged, settled }) => ({ status, error, charged, settled }));

// One conversation with real operations: a key runs once, and a batch adds up its settled calls.
function world() {
  const stored = new Map();
  const transcript = { id: 'opaque', messages: [], contexts: [], revision: '1' };
  const ops = new Map();
  const batches = new Map();
  const w = { stored, transcript, ops, batches };
  w.open = ({ hang = false, lose = false } = {}) => {
    const f = fixture({ stored, transcript });
    f.sdk.batch.open = async ({ maxCharge }) => {
      const batchId = `batch-${batches.size + 1}`;
      batches.set(batchId, { status: 'open' });
      return { batchId, maxCharge, maxMessages: 1 };
    };
    f.sdk.batch.close = async (batchId) => {
      const mine = [...ops.values()].filter((op) => op.batch === batchId);
      const live = mine.some((op) => !op.settled);
      batches.get(batchId).status = live ? 'closing' : 'closed';
      const charged = mine.reduce((sum, op) => sum + (op.settled ? op.charged : 0), 0);
      return { batchId, status: live ? 'closing' : 'closed', charged, settled: !live };
    };
    f.sdk.context.run = (_, vars, { idempotencyKey, batch }) => {
      if (lose) { w.lost = idempotencyKey; return new Promise(() => {}); }
      let op = ops.get(idempotencyKey);
      if (!op) {
        if (batch && batches.get(batch)?.status !== 'open') return Promise.reject(Object.assign(new Error(), { code: 'BATCH_CLOSED' }));
        const callId = f.admit(vars);
        op = { batch, settled: false, charged: 0 };
        op.done = new Promise((resolve) => {
          op.settle = (by = 3) => {
            const toolCall = { valid: true, name: 'move', args: { by } };
            Object.assign(op, { settled: true, charged: 2 });
            if (transcript.contexts.some((entry) => entry.callId === callId)) {
              transcript.contexts.push({ role: 'assistant', seq: transcript.contexts.at(-1).seq + 1, callId, status: 'complete', settled: true, charged: 2, toolCall });
            }
            resolve({ status: 'complete', settled: true, charged: 2, toolCall, callId });
          };
        });
        ops.set(idempotencyKey, op);
        w.last = op;
        if (!hang) op.settle();
      }
      return op.done;
    };
    return f;
  };
  return w;
}

// The page goes away with its capped call admitted; the entry is then gone from the list.
async function chargedOffRecord(steps = step) {
  const w = world();
  const page = w.open();
  const run = page.sdk.context.run;
  const game = createGame(definition(), page.sdk);
  const hanging = w.open({ hang: true }).sdk.context.run;
  let sent = 0;
  page.sdk.context.run = (...args) => (++sent === steps.length ? hanging(...args) : run(...args));
  void game.turn.run(steps, { maxCharge: 12 }).catch(() => {});
  await until(() => sent === steps.length);
  const before = w.transcript.contexts.length - 1;
  w.last.settle();
  // The reply never reached the page: it closed first.
  page.emit('dispose');
  w.transcript.contexts.splice(before);
  return w;
}

test('a charged call that left the record is reported with its charge before anything is sent again', async () => {
  const w = await chargedOffRecord();
  const page = w.open();
  const game = createGame(definition(), page.sdk);
  const result = await game.turn.resume({ manual: true });
  assert.deepEqual(brief(result), [{ status: 'failed', error: 'discarded', charged: 2, settled: true }]);
  assert.equal(w.ops.size, 1, 'checking sends nothing');
  assert.equal(game.state.value, 0, 'an answer that is not on this record is not applied');
  assert.equal(game.turn.pending(), null);
  const { error, charge, stepCharge } = game.turn.retryable();
  assert.deepEqual({ error, charge, stepCharge }, { error: 'discarded', charge: 'some', stepCharge: 'some' });
  // The charge is still named after another reload, and the player can go on.
  const again = createGame(definition(), w.open().sdk);
  await again.save.restore();
  assert.equal(again.turn.retryable()?.charge, 'some');
  const retried = await again.turn.retry();
  assert.equal(retried.rows[0].status, 'applied');
  assert.equal(w.ops.size, 2);
});

test('a call that never arrived still asks for a new confirmation', async () => {
  const w = world();
  const lost = w.open({ lose: true });
  void createGame(definition(), lost.sdk).turn.run(step, { maxCharge: 12 }).catch(() => {});
  await until(() => w.lost);
  lost.emit('dispose');
  const game = createGame(definition(), w.open().sdk);
  const result = await game.turn.resume({ manual: true });
  assert.deepEqual(brief(result), [{ status: 'stopped', error: 'confirmation_required', charged: null, settled: null }]);
  assert.equal((await game.turn.retry()).rows[0].status, 'applied');
  assert.equal(w.ops.size, 1);
});

test('an earlier step of the same batch is not counted as the missing call', async () => {
  const w = await chargedOffRecord([...step, ...step]);
  const game = createGame(definition(), w.open().sdk);
  const result = await game.turn.resume({ manual: true });
  assert.deepEqual(brief(result).map(({ status, error, charged }) => [status, error, charged]),
    [['applied', undefined, 2], ['failed', 'discarded', 2]]);
  assert.equal(result.charged, 4);
});

test('the steps after the missing call are stopped, not charged', async () => {
  const w = world();
  const page = w.open({ hang: true });
  void createGame(definition(), page.sdk).turn.run([...step, ...step], { maxCharge: 12 }).catch(() => {});
  await until(() => w.last);
  const before = w.transcript.contexts.length - 1;
  w.last.settle();
  page.emit('dispose');
  w.transcript.contexts.splice(before);
  const game = createGame(definition(), w.open().sdk);
  assert.deepEqual(brief(await game.turn.resume({ manual: true })), [
    { status: 'failed', error: 'discarded', charged: 2, settled: true },
    { status: 'stopped', error: 'previous_step_stopped', charged: 0, settled: true },
  ]);
  assert.deepEqual((await game.turn.retry()).rows.map((row) => row.status), ['applied', 'applied']);
  assert.equal(w.ops.size, 3);
});

test('a batch that is still closing keeps the call to check: nothing is sent again until its charge is known', async () => {
  const w = world();
  const page = w.open({ hang: true });
  void createGame(definition(), page.sdk).turn.run(step, { maxCharge: 12 }).catch(() => {});
  await until(() => w.last);
  page.emit('dispose');
  // Another tab goes back to an earlier save: the running call's entry leaves the list.
  w.transcript.contexts.splice(0);
  const game = createGame(definition(), w.open().sdk);
  const early = await game.turn.resume({ manual: true });
  assert.deepEqual(brief(early).map((r) => [r.status, r.charged]), [['unknown', null]]);
  assert.equal(game.turn.pending()?.state, 'in-flight');
  assert.equal(game.turn.retryable(), null, 'the step is not offered again yet');
  assert.equal(w.ops.size, 1);
  // Checked again after a reload, the batch has settled and the charge is named.
  w.last.settle();
  const again = createGame(definition(), w.open().sdk);
  await again.save.restore();
  assert.deepEqual(brief(await again.turn.resume({ manual: true })), [{ status: 'failed', error: 'discarded', charged: 2, settled: true }]);
  assert.equal(w.ops.size, 1);
  assert.equal(again.turn.pending(), null);
  assert.equal((await again.turn.retry()).rows[0].status, 'applied');
});

test('a batch that closes without a charge after all asks for a new confirmation', async () => {
  const w = world();
  const page = w.open({ hang: true });
  void createGame(definition(), page.sdk).turn.run(step, { maxCharge: 12 }).catch(() => {});
  await until(() => w.last);
  page.emit('dispose');
  w.transcript.contexts.splice(0);
  const f = w.open();
  const game = createGame(definition(), f.sdk);
  assert.equal((await game.turn.resume({ manual: true })).rows[0].status, 'unknown');
  f.sdk.batch.close = async () => ({ status: 'closed', charged: 0, settled: true });
  assert.deepEqual(brief(await game.turn.resume({ manual: true })), [{ status: 'stopped', error: 'confirmation_required', charged: null, settled: null }]);
  assert.equal(game.turn.pending(), null);
});
