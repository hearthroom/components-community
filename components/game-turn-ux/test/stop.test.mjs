// turnUx.stop(): the card's own stop button, on the real game-core turn path. Whatever the bar was
// doing, nothing is sent again until the player chooses to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTurnUxCore } from '../src/core.mjs';
import { definition } from '../../game-core/conformance/fixture.mjs';
import { platform, until } from '../../game-core/test/support/tabs.mjs';

const base = definition();
const { fallback: _fallback, ...resolve } = base.steps.resolve;
const plain = { ...base, steps: { ...base.steps, resolve } };
const steps = [{ step: 'resolve' }, { step: 'resolve' }];
const settled = (status, charged = 0) => [0, { status, charged, toolCall: undefined }];

async function begin({ refuse = null } = {}) {
  const p = platform();
  const tab = p.open();
  const { run } = tab.sdk.context;
  let refused = 0;
  tab.sdk.context.run = async (context, vars, opts) => {
    if (refuse && !refused++) throw Object.assign(new Error(refuse), { code: refuse, data: { retryAfter: 30 } });
    const done = run(context, vars, { ...opts, signal: undefined });
    const { last } = p;
    opts.signal?.addEventListener('abort', () => { if (!last.settled) last.settle(...settled('stopped', 1)); });
    return done;
  };
  const game = await p.play(tab, plain);
  game.save.startNew();
  tab.hang = true;
  const timers = new Map();
  let id = 0;
  const ux = createTurnUxCore({ game, sdk: tab.sdk,
    setTimer: (fn) => { timers.set(++id, fn); return id; }, clearTimer: (key) => { timers.delete(key); } });
  return { p, tab, game, ux, timers };
}
const goesOn = async ({ p, tab, game, ux }) => {
  tab.hang = false;
  await ux.retry();
  assert.deepEqual([ux.getState().status, game.state.value], ['ready', 6]);
  return p.ops.size;
};

test('a call on its way: it is settled, the bar offers to go on, and nothing is retried on its own', async () => {
  const t = await begin();
  const turn = t.ux.execute(steps);
  await until(() => t.p.sends === 1, 'the call');
  assert.equal(t.ux.stop(), true);
  await turn;
  const { status, canRetry, error } = t.ux.getState();
  assert.deepEqual([status, canRetry, error.key, t.timers.size, t.p.sends], ['failed_charged', true, 'ai_stopped', 0, 1]);
  assert.equal(t.ux.stop(), false);
  assert.equal(await goesOn(t), 3);
});

test('the pause before an automatic retry: the retry is not sent', async () => {
  const t = await begin();
  const turn = t.ux.execute(steps);
  await until(() => t.p.sends === 1, 'the call');
  t.p.last.settle(...settled('failed'));
  await until(() => t.timers.size === 1, 'the pause');
  assert.equal(t.ux.stop(), true);
  await turn;
  assert.deepEqual([t.ux.getState().status, t.ux.getState().canRetry, t.timers.size, t.p.sends], ['failed_uncharged', true, 0, 1]);
  assert.equal(await goesOn(t), 3);
});

test('a call that fails on its own right after the stop is not retried', async () => {
  const t = await begin();
  const { run } = t.tab.sdk.context;
  t.tab.sdk.context.run = (context, vars, opts) => run(context, vars, { ...opts, signal: undefined });
  const turn = t.ux.execute(steps);
  await until(() => t.p.sends === 1, 'the call');
  t.ux.stop();
  t.p.last.settle(...settled('failed'));
  await turn;
  assert.deepEqual([t.ux.getState().status, t.timers.size, t.p.sends], ['failed_uncharged', 0, 1]);
  assert.equal(await goesOn(t), 3);
});

test('the countdown after a rate limit: it ends, and the player goes on when they like', async () => {
  const t = await begin({ refuse: 'RATE_LIMITED' });
  await t.ux.execute(steps);
  assert.deepEqual([t.ux.getState().status, t.timers.size], ['rate_limited', 1]);
  assert.equal(t.ux.stop(), true);
  assert.deepEqual([t.ux.getState().canRetry, t.timers.size, t.p.sends], [true, 0, 0]);
  assert.equal(await goesOn(t), 2);
});

test('with nothing under way there is nothing to stop, and automatic retries still work afterwards', async () => {
  const t = await begin();
  assert.equal(t.ux.stop(), false);
  const turn = t.ux.execute(steps);
  await until(() => t.p.sends === 1, 'the call');
  t.tab.hang = false;
  t.p.last.settle(...settled('failed'));
  await until(() => t.timers.size === 1, 'the pause');
  for (const [key, fire] of [...t.timers]) { t.timers.delete(key); fire(); }
  await turn;
  assert.deepEqual([t.ux.getState().status, t.game.state.value], ['ready', 6]);
});
