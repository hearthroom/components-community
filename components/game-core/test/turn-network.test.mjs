import { browser } from './support/tabs.mjs';
// The server stops answering in the middle of a turn: the model call may or may not have
// gone through, and the save write after it fails too. The turn must stay checkable and
// retryable on the same idempotency key, so the player can go on without paying twice.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { definition, fixture, model } from '../conformance/fixture.mjs';

const offline = () => Object.assign(new Error('服務暫時無法回應，請稍後再試'), { name: 'SdkError', code: 'NETWORK' });

// A platform that keeps one result per idempotency key and can go down.
// lose: the call is accepted and charged, but its reply never reaches the page.
// result: what a model call returns (a complete tool call, or a failed call).
function platform({ result = () => model(2) } = {}) {
  const f = fixture();
  // dropAtSend: the server goes down the moment the model call is sent (after the turn began).
  const net = { down: false, lose: false, saveDown: false, dropAtSend: false };
  const byKey = new Map();
  const runs = [];
  f.sdk.context.run = async (_id, vars, opts) => {
    runs.push(opts.idempotencyKey);
    if (net.dropAtSend) { net.dropAtSend = false; net.down = true; }
    const known = byKey.get(opts.idempotencyKey);
    if (known) {
      if (net.down) throw offline();
      return structuredClone(known);
    }
    if (net.down && !net.lose) throw offline();
    const callId = f.admit(vars);
    const out = { ...result(), callId };
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId,
      status: out.status, settled: true, charged: out.charged });
    byKey.set(opts.idempotencyKey, out);
    if (net.down) throw offline();
    return structuredClone(out);
  };
  const list = f.sdk.context.list;
  f.sdk.context.list = async (...args) => { if (net.down) throw offline(); return list(...args); };
  const history = f.sdk.history.list;
  f.sdk.history.list = async (...args) => { if (net.down) throw offline(); return history(...args); };
  const set = f.sdk.save.set;
  f.sdk.save.set = async (...args) => { if (net.down || net.saveDown) throw offline(); return set(...args); };
  const charged = () => [...byKey.values()].reduce((sum, r) => sum + (r.charged ?? 0), 0);
  return { f, net, runs, byKey, charged };
}

// No fallback: a failed model call stays failed instead of falling back to a default move.
const noFallback = () => {
  const def = definition();
  const { fallback: _f, ...resolve } = def.steps.resolve;
  return { ...def, steps: { ...def.steps, resolve } };
};

async function ready(f) {
  const game = createGame(noFallback(), f.sdk, { seed: 'seed', storage: browser() });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  return game;
}

test('a reply lost while the server is down leaves a turn to check, not a thrown error', async () => {
  const p = platform();
  const game = await ready(p.f);
  p.net.dropAtSend = true;
  p.net.lose = true;
  const result = await game.turn.run([{ step: 'resolve' }]);
  assert.equal(result.rows.at(-1).status, 'unknown', 'the outcome is not known yet');
  assert.ok(game.turn.pending(), 'the turn stays pending so it can be checked');

  // The server is back: checking adopts the call that went through, on the same key, charged once.
  p.net.down = false;
  p.net.lose = false;
  const checked = await game.turn.resume({ manual: true });
  assert.equal(checked.rows.at(-1).status, 'applied');
  assert.equal(game.state.value, 2);
  assert.equal(new Set(p.runs).size, 1, 'every send used the same idempotency key');
  assert.equal(p.charged(), 2, 'charged once');
  assert.equal(game.turn.pending(), null);
});

test('a call that never got through while the server is down can be checked and then retried', async () => {
  const p = platform();
  const game = await ready(p.f);
  p.net.dropAtSend = true;
  const result = await game.turn.run([{ step: 'resolve' }]);
  assert.equal(result.rows.at(-1).status, 'unknown');
  assert.ok(game.turn.pending());

  p.net.down = false;
  const checked = await game.turn.resume({ manual: true });
  // Nothing was admitted: the step did not run, and Retry can send it.
  assert.notEqual(checked?.rows?.at(-1)?.status, 'applied');
  assert.ok(game.turn.retryable(), 'the step can be retried');
  const again = await game.turn.retry();
  assert.equal(again.rows.at(-1).status, 'applied');
  assert.equal(game.state.value, 2);
  assert.equal(p.charged(), 2, 'charged once');
});

test('a check while the server is still down keeps the turn pending', async () => {
  const p = platform();
  const game = await ready(p.f);
  p.net.dropAtSend = true;
  p.net.lose = true;
  await game.turn.run([{ step: 'resolve' }]);
  const still = await game.turn.resume({ manual: true });
  assert.equal(still, null, 'nothing to report yet');
  assert.ok(game.turn.pending(), 'still pending, so the player can check again');
  p.net.down = false;
  p.net.lose = false;
  const checked = await game.turn.resume({ manual: true });
  assert.equal(checked.rows.at(-1).status, 'applied');
  assert.equal(p.charged(), 2);
});

test('a model call that failed while saves are failing can still be retried', async () => {
  let fail = true;
  const p = platform({ result: () => fail ? { status: 'failed', text: '', charged: 0, settled: true } : model(2) });
  const game = await ready(p.f);
  p.net.saveDown = true;
  const result = await game.turn.run([{ step: 'resolve' }]).catch((error) => error);
  assert.ok(!(result instanceof Error), `no throw (${result?.code})`);
  assert.equal(result.rows.at(-1).status, 'failed');
  assert.ok(game.turn.retryable(), 'the failed step can be retried');
  p.net.saveDown = false;
  fail = false;
  const again = await game.turn.retry();
  assert.equal(again.rows.at(-1).status, 'applied');
  assert.equal(game.state.value, 2);
});

test('an input that cannot be built before the first call says it was not sent', async () => {
  const p = platform();
  const def = noFallback();
  const vars = () => { throw offline(); };
  const game = createGame({ ...def, steps: { ...def.steps, resolve: { ...def.steps.resolve, vars } } }, p.f.sdk, { seed: 's' });
  await game.save.restore();
  game.save.startNew();
  const error = await game.turn.run([{ step: 'resolve' }]).then(() => null, (e) => e);
  assert.ok(error, 'the error reaches the caller');
  assert.deepEqual([error.code, error.sent, error.charged], ['NETWORK', false, 0]);
  assert.equal(p.runs.length, 0, 'nothing reached the model');
});

test('after a failed save the finished turn is written again once the server is back, and a reload can retry it', async () => {
  let fail = true;
  const p = platform({ result: () => fail ? { status: 'failed', text: '', charged: 0, settled: true } : model(2) });
  const game = await ready(p.f);
  p.net.saveDown = true;
  const result = await game.turn.run([{ step: 'resolve' }]);
  assert.equal(result.rows.at(-1).status, 'failed');
  p.net.saveDown = false;
  // The background write lands (coalesced, a few seconds), or the page flushes when it hides.
  await game.save.flush?.();
  for (let i = 0; i < 40 && !p.f.stored.has('hg-pending'); i++) await new Promise((r) => setTimeout(r, 250));
  assert.ok(p.f.stored.has('hg-pending'), 'the finished turn reached the save');
  const again = createGame(noFallback(), p.f.sdk, { seed: 'other' });
  assert.equal(await again.save.restore(), true);
  assert.ok(again.turn.retryable(), 'the reloaded game still offers Retry');
  fail = false;
  const retried = await again.turn.retry();
  assert.equal(retried.rows.at(-1).status, 'applied');
});

test('a turn kept in memory after a failed save is written when the page hides, once the server is back', async (t) => {
  const listeners = new Map();
  const prevAdd = globalThis.addEventListener;
  const prevRemove = globalThis.removeEventListener;
  globalThis.addEventListener = (type, fn) => { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); };
  globalThis.removeEventListener = (type, fn) => { listeners.get(type)?.delete(fn); };
  t.after(() => { globalThis.addEventListener = prevAdd; globalThis.removeEventListener = prevRemove; });
  const p = platform();
  const game = await ready(p.f);
  p.net.dropAtSend = true;
  p.net.lose = true;
  await game.turn.run([{ step: 'resolve' }]);
  assert.ok(game.turn.pending());
  p.net.down = false;
  p.net.lose = false;
  const writes = p.f.writes.length;
  for (const fn of listeners.get('pagehide') ?? []) fn();
  const end = performance.now() + 10_000;
  while (p.f.writes.length === writes && performance.now() < end) await new Promise((r) => setTimeout(r, 25));
  assert.ok(p.f.writes.length > writes, 'the pending turn was written');
  const again = createGame(noFallback(), p.f.sdk, { seed: 'other' });
  await again.save.restore();
  assert.ok(again.turn.pending(), 'the reloaded game has the turn to check');
  const checked = await again.turn.resume({ manual: true });
  assert.equal(checked.rows.at(-1).status, 'applied');
  assert.equal(p.charged(), 2, 'charged once');
});

test('another tab that retried this game\'s failed turn is not taken as this page\'s own progress', async () => {
  let failOnce = true;
  const p = platform({ result: () => {
    if (failOnce) { failOnce = false; return { status: 'failed', text: '', charged: 0, settled: true }; }
    return model(5);
  } });
  const stale = await ready(p.f);
  await stale.turn.run([{ step: 'resolve' }]);
  assert.ok(stale.turn.retryable());
  await stale.save.checkpoint();
  const other = createGame(noFallback(), p.f.sdk, { seed: 'other' });
  assert.equal(await other.save.restore(), true);
  assert.equal((await other.turn.retry()).rows[0].status, 'applied'); // same game line, sent by the other tab
  const runs = p.runs.length;
  const locked = await stale.turn.retry();
  assert.equal(locked.rows.at(-1).error, 'newer_progress', JSON.stringify(locked.rows));
  assert.equal(stale.locked, 'newer_progress');
  assert.equal(p.runs.length, runs, 'nothing sent from the stale page');
});
