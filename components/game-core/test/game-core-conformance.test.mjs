import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyPlayableCanvas } from '../conformance/canvas.mjs';
import { runRuntimeConformance } from '../conformance/runtime.mjs';

const before = {
  turn: 1, attached: true, pixelRatio: 2, viewport: { width: 360, height: 480 },
  display: { width: 360, height: 480 }, buffer: { width: 720, height: 960 },
};
const first = {
  turn: 2, attached: true, pixelRatio: 1.5, viewport: { width: 640, height: 360 },
  display: { width: 640, height: 360 }, buffer: { width: 960, height: 540 },
};

test('first interactive canvas proof rejects stale CSS and backing-buffer dimensions', () => {
  assert.doesNotThrow(() => verifyPlayableCanvas({ before, first }));
  assert.throws(() => verifyPlayableCanvas({ before, first: { ...first, display: before.display } }), /CSS width/);
  assert.throws(() => verifyPlayableCanvas({ before, first: { ...first, buffer: before.buffer } }), /buffer width/);
  assert.throws(() => verifyPlayableCanvas({ before, first: { ...first, attached: false } }), /attached canvas/);
  assert.throws(() => verifyPlayableCanvas({ before, first: { ...first, attached: 'false' } }), /attached canvas/);
  assert.throws(() => verifyPlayableCanvas({ before, first: { ...before, turn: 2 } }), /Resize the viewport/);
  assert.throws(() => verifyPlayableCanvas({ before, first: { ...first, turn: 1 } }), /new turn/);
  assert.throws(() => verifyPlayableCanvas({ before, first: { ...first, turn: '1' } }), /new turn/);
});


test('a card can use a fixed backing buffer when the viewport changes between turns', () => {
  const fixedBuffer = { width: 800, height: 680 };
  const fixed = sample => ({ ...sample, buffer: { ...fixedBuffer }, fixedBuffer, pixelRatio: undefined });
  const resized = fixed(first);
  assert.doesNotThrow(() => verifyPlayableCanvas({ before: fixed(before), first: resized }));
  assert.throws(() => verifyPlayableCanvas({
    before: fixed(before), first: { ...resized, buffer: first.buffer },
  }), /buffer width/);
});

test('a broken core which never finishes produces a failed check report with its ID', async () => {
  const stuck = new Promise(() => {});
  const createGame = () => ({ turn: { plan: () => stuck }, on() {} });
  const checks = await runRuntimeConformance({ createGame }, { caseTimeoutMs: 10 });
  assert.deepEqual(checks.find(check => check.id === 'batch-denial-reopen'), {
    id: 'batch-denial-reopen', status: 'failed', message: 'Check timed out after 10 ms',
  });
});
