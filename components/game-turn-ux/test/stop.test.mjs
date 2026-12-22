// turnUx.stop(): the card's own stop button, on the real game-core turn path. Whatever the bar was
// doing, nothing is sent again until the player chooses to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTurnUxCore } from '../src/core.mjs';
import { TURN_TEXT, sentence } from '../src/copy.mjs';
import { definition } from '../../game-core/conformance/fixture.mjs';
import { offline, platform, until } from '../../game-core/test/support/tabs.mjs';

const base = definition();
const { fallback: _fallback, ...resolve } = base.steps.resolve;
const plain = { ...base, steps: { ...base.steps, resolve } };
const steps = [{ step: 'resolve' }, { step: 'resolve' }];
const settled = (status, charged = 0) => [0, { status, charged, toolCall: undefined }];

async function begin({ refuse = null, retryAfter = 30, onStatusChange } = {}) {
  const p = platform();
  const tab = p.open();
  const { run } = tab.sdk.context;
  let refused = 0;
  tab.sdk.context.run = async (context, vars, opts) => {
    if (refuse && !refused++) throw Object.assign(new Error(refuse), { code: refuse, data: { retryAfter } });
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
  const ux = createTurnUxCore({ game, sdk: tab.sdk, onStatusChange,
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

// The reply to the call on its way is lost while the call itself goes on.
async function lost(t) {
  const { run } = t.tab.sdk.context;
  t.tab.sdk.context.run = async (...args) => { void run(...args); throw offline(); };
  const turn = t.ux.execute(steps);
  await until(() => t.timers.size === 1, 'the pause before the check');
  t.tab.sdk.context.run = run;
  return turn;
}
const fire = ({ timers }) => { for (const [key, go] of [...timers]) { timers.delete(key); go(); } };

for (const by of ['the card', 'the platform\'s list']) test(`a stop from ${by} while Retry checks the first call: nothing new is sent`, async () => {
  const t = await begin();
  const { run } = t.tab.sdk.context;
  t.tab.sdk.context.run = async (...args) => { void run(...args); throw offline(); };
  const turn = t.ux.execute(steps);
  await until(() => t.timers.size === 1, 'the pause before the check');
  fire(t);
  await turn;
  assert.equal(t.ux.getState().status, 'needs_reconcile');
  t.tab.sdk.context.run = run;
  const before = t.p.sends;
  const retry = t.ux.retry();
  await until(() => t.p.sends > before, 'the check');
  if (by === 'the card') assert.equal(t.ux.stop(), true); else t.p.last.settle(...settled('stopped', 1));
  await retry;
  const { status, canRetry, error } = t.ux.getState();
  assert.deepEqual([status, canRetry, error.key, t.p.ops.size], ['failed_charged', true, 'ai_stopped', 1]);
  assert.equal(await goesOn(t), 3);
});

test('a stop in the pause before an automatic check stops the call that was lost from sight', async () => {
  const t = await begin();
  const turn = await Promise.race([lost(t).then(() => 'over'), until(() => t.timers.size === 1).then(() => new Promise((done) => setTimeout(done, 30)))]);
  assert.equal(turn, undefined);
  assert.equal(t.ux.stop(), true);
  await until(() => t.ux.getState().status !== 'running', 'the end');
  assert.deepEqual([t.ux.getState().status, t.ux.getState().error.key, t.p.ops.size], ['failed_charged', 'ai_stopped', 1]);
  assert.equal(await goesOn(t), 3);
});

test('a stop from the status callback as a turn or a retry starts: nothing is sent', async () => {
  let armed = true;
  const t = await begin({ onStatusChange: (state) => { if (armed && state.status === 'running' && !state.stopping) answers.push(t.ux.stop()); } });
  const answers = [];
  await t.ux.execute(steps);
  await t.ux.retry();
  assert.deepEqual([answers, t.p.sends, t.ux.getState().status, t.ux.getState().canRetry], [[true, true], 0, 'failed_uncharged', true]);
  armed = false;
  assert.equal(await goesOn(t), 2);
});

test('until the stopped call has settled the bar says it is stopping, not that it has stopped', async () => {
  const t = await begin();
  const { run } = t.tab.sdk.context;
  t.tab.sdk.context.run = (context, vars, opts) => run(context, vars, { ...opts, signal: undefined });
  const turn = t.ux.execute(steps);
  await until(() => t.p.sends === 1, 'the call');
  t.ux.stop();
  assert.deepEqual([t.ux.getState().status, t.ux.getState().stopping], ['running', true]);
  assert.equal(sentence(t.ux.getState(), TURN_TEXT['zh-Hant']), '停止中…');
  assert.equal(t.ux.stop(), true);
  t.p.last.settle(...settled('stopped', 1));
  await turn;
  assert.deepEqual([t.ux.getState().status, t.ux.getState().stopping], ['failed_charged', undefined]);
});

// The platform names the wait (a countdown), or does not (a fixed pause).
for (const [name, wait, nth] of [['the countdown appears', 30, 1], ['it ticks', 30, 2], ['a wait without a number appears', undefined, 1]]) test(`a stop from the status callback as ${name}: the turn is not sent when the time is up`, async () => {
  let seen = 0;
  const answers = [];
  const t = await begin({ refuse: 'RATE_LIMITED', retryAfter: wait, onStatusChange: (state) => { if (state.status === 'rate_limited' && ++seen === nth) answers.push(t.ux.stop()); } });
  await t.ux.execute(steps);
  for (let i = 0; i < 40; i++) { fire(t); await new Promise((done) => setTimeout(done, 0)); }
  assert.deepEqual([answers, t.p.sends, t.timers.size, t.ux.getState().canRetry], [[true], 0, 0, true]);
  assert.equal(await goesOn(t), 2);
});
