// game.turn.stop(): the card's own stop button. It does what the player's stop in the platform's
// call list does, waits for the charge to settle, and leaves the turn ready to go on.
import assert from 'node:assert/strict';
import test from 'node:test';
import { definition } from '../conformance/fixture.mjs';
import { die, offline, platform, rows, sleep, step, until } from './support/tabs.mjs';

const three = [...step, ...step, ...step];
const stopped = { status: 'stopped', charged: 1, toolCall: undefined };
// No default move: a stopped call stays a stopped step.
const plain = (extra = {}) => {
  const def = definition();
  const { fallback: _fallback, ...resolve } = def.steps.resolve;
  return { ...def, steps: { ...def.steps, resolve: { ...resolve, ...extra } } };
};

/** A page that hands the call's signal to the platform, which settles a stopped call. */
async function begin(def = plain(), { settles = true } = {}) {
  const p = platform();
  const tab = p.open();
  const { run } = tab.sdk.context;
  const signals = [];
  tab.sdk.context.run = (context, vars, opts) => {
    if (opts.signal?.aborted) throw Object.assign(new Error('signal is already aborted'), { code: 'INVALID_ARGS' });
    const done = run(context, vars, { ...opts, signal: undefined });
    const { last } = p;
    signals.push(opts.signal);
    if (settles) opts.signal?.addEventListener('abort', () => { if (!last.settled) last.settle(0, stopped); });
    return done;
  };
  const game = await p.play(tab, def);
  game.save.startNew();
  return { p, tab, game, signals };
}

for (const options of [undefined, { maxCharge: 50 }]) test(`a stop ends the turn on the step it stopped, and retry goes on from there (${options ? 'with a cap' : 'no cap'})`, async () => {
  const { p, tab, game } = await begin();
  const run = game.turn.run(three, options);
  tab.hang = true;
  await until(() => p.sends === 1, 'the first call');
  if (!p.last.settled) p.last.settle(3);
  await until(() => p.sends === 2, 'the second call');
  assert.equal(game.turn.stop(), true);
  assert.deepEqual(rows(await run), [['applied', null, 2], ['failed', 'stopped', 1], ['stopped', 'previous_step_stopped', 0]]);
  assert.deepEqual([p.sends, game.state.value, game.turn.pending(), game.locked], [2, 3, null, null]);
  assert.equal(game.turn.stop(), false, 'nothing left to stop');
  assert.equal(game.turn.retryable().error, 'stopped');
  tab.hang = false;
  assert.deepEqual(rows(await game.turn.retry()), [['applied', null, 2], ['applied', null, 2]]);
  assert.deepEqual([p.ops.size, game.state.value], [4, 9]);
});

test('it leaves the game exactly as a stop in the platform\'s own list does', async () => {
  const seen = [];
  for (const own of [true, false]) {
    const { p, tab, game } = await begin();
    tab.hang = true;
    const run = game.turn.run(three);
    await until(() => p.sends === 1, 'the call');
    if (own) game.turn.stop(); else p.last.settle(0, stopped);
    const result = await run;
    await game.save.checkpoint();
    const { error, steps, channel, charge, stepCharge } = game.turn.retryable();
    seen.push({ rows: rows(result), value: game.state.value, retry: { error, steps: steps.length, channel, charge, stepCharge }, keys: p.keys() });
  }
  assert.deepEqual(seen[0], seen[1]);
});

test('an answer that arrives all the same is kept, and nothing more is sent', async () => {
  const { p, tab, game } = await begin(plain(), { settles: false });
  tab.hang = true;
  const run = game.turn.run(three);
  await until(() => p.sends === 1, 'the call');
  game.turn.stop();
  p.last.settle(3);
  assert.deepEqual(rows(await run), [['applied', null, 2], ['stopped', 'stopped', 0], ['stopped', 'previous_step_stopped', 0]]);
  assert.deepEqual([p.sends, game.state.value], [1, 3]);
  tab.hang = false;
  await game.turn.retry();
  assert.deepEqual([p.ops.size, game.state.value], [3, 9]);
});

test('a stop before anything is sent sends nothing and charges nothing', async () => {
  const { p, game } = await begin();
  const run = game.turn.run(three);
  assert.equal(game.turn.stop(), true);
  assert.deepEqual(rows(await run), [['stopped', 'stopped', 0], ['stopped', 'previous_step_stopped', 0], ['stopped', 'previous_step_stopped', 0]]);
  assert.equal(p.sends, 0);
  const retry = game.turn.retry();
  game.turn.stop();
  assert.deepEqual(rows(await retry)[0], ['stopped', 'stopped', 0]);
  assert.equal(p.sends, 0);
  await game.turn.retry();
  assert.deepEqual([p.ops.size, game.state.value], [3, 9]);
});

test('a stop while the turn is being saved before a call holds the call back', async () => {
  const { p, tab, game } = await begin();
  await game.turn.run(step);
  await game.save.checkpoint();
  const { set } = tab.sdk.save;
  tab.sdk.save.set = async (key, value) => { await sleep(20); return set(key, value); };
  const run = game.turn.run(step, { maxCharge: 50 });
  await sleep(10);
  game.turn.stop();
  assert.deepEqual(rows(await run), [['stopped', 'stopped', 0]]);
  assert.deepEqual([p.sends, game.turn.pending()], [1, null]);
  assert.deepEqual(rows(await game.turn.retry()), [['applied', null, 2]]);
});

test('a stop during a wrong answer\'s call sends no repair', async () => {
  const { p, tab, game } = await begin(plain({ repair: 1 }), { settles: false });
  tab.hang = true;
  const run = game.turn.run(step);
  await until(() => p.sends === 1, 'the call');
  game.turn.stop();
  p.last.settle(0, { toolCall: { valid: false, name: 'move' } });
  const result = await run;
  assert.equal(p.sends, 1);
  assert.equal(result.rows.at(-1).error, 'stopped');
  assert.equal(game.turn.retryable().error, 'stopped');
});

test('a step with a default move plays it, and the steps after it are not sent', async () => {
  const { p, tab, game } = await begin(definition());
  tab.hang = true;
  const run = game.turn.run(three);
  await until(() => p.sends === 1, 'the call');
  game.turn.stop();
  assert.deepEqual(rows(await run).map(([status, error]) => [status, error]), [['fallback', 'stopped'], ['stopped', 'stopped'], ['stopped', 'previous_step_stopped']]);
  assert.deepEqual([p.sends, game.state.value], [1, 1]);
});

test('the connection drops after a stop: the outcome is checked later, never sent again', async () => {
  const { p, tab, game } = await begin(plain(), { settles: false });
  const { run } = tab.sdk.context;
  tab.sdk.context.run = async (...args) => { void run(...args); await until(() => args[2].signal.aborted, 'the stop'); throw offline(); };
  tab.hang = true;
  const turn = game.turn.run(step);
  await until(() => p.sends === 1, 'the call');
  game.turn.stop();
  const result = await turn;
  assert.equal(result.rows.at(-1).status, 'unknown');
  assert.equal(p.sends, 1);
  p.last.settle(0, stopped);
  tab.sdk.context.run = run;
  assert.equal(rows(await game.turn.resume({ manual: true }))[0][1], 'stopped');
  assert.deepEqual([p.ops.size, game.turn.retryable().error], [1, 'stopped']);
});

test('after a reload the stopped turn can still go on', async () => {
  const { p, tab, game } = await begin();
  tab.hang = true;
  const run = game.turn.run(three);
  await until(() => p.sends === 1, 'the call');
  game.turn.stop();
  await run;
  await game.save.checkpoint();
  die(tab);
  const again = await p.play(p.open(), plain());
  assert.deepEqual([again.turn.pending(), again.turn.retryable().error, again.turn.retryable().steps.length], [null, 'stopped', 3]);
  await again.turn.retry();
  assert.deepEqual([p.ops.size, again.state.value], [4, 9]);
});

test('the page is closed after a stop, before the call has settled: it opens on that call, charged once', async () => {
  const { p, tab, game } = await begin(plain(), { settles: false });
  await game.turn.run(step);
  await game.save.checkpoint();
  tab.hang = true;
  void game.turn.run(step).catch(() => {});
  await until(() => p.sends === 2, 'the call');
  game.turn.stop();
  tab.close();
  await sleep(50);
  p.last.settle(0, stopped);
  const again = await p.play(p.open(), plain());
  assert.deepEqual([again.locked, again.turn.pending()?.state], [null, 'in-flight']);
  assert.deepEqual(rows(await again.turn.resume({ manual: true })), [['failed', 'stopped', 1]]);
  assert.equal(p.ops.size, 2, 'nothing was sent again');
  await again.turn.retry();
  assert.deepEqual([p.ops.size, again.state.value], [3, 6]);
});

test('with nothing on its way there is nothing to stop', async () => {
  const { game } = await begin();
  assert.equal(game.turn.stop(), false);
  await game.turn.run(step);
  assert.equal(game.turn.stop(), false);
});

test('a stopped narration gives what was written and its charge, as after a stop in the platform\'s list', async () => {
  const { p, tab, game } = await begin();
  await game.turn.run(step);
  tab.hang = true;
  const seen = [];
  for (const own of [true, false]) {
    const told = game.ai.narrate('turn', {});
    await until(() => p.sends === seen.length + 2, 'the narration');
    if (own) assert.equal(game.turn.stop(), true); else p.last.settle(0, stopped);
    seen.push(await told);
    assert.equal(game.turn.stop(), false);
  }
  assert.deepEqual(seen[0], seen[1]);
  assert.deepEqual([seen[0].charged, seen[0].settled], [1, true]);
  tab.hang = false;
  assert.deepEqual(rows(await game.turn.run(step)), [['applied', null, 2]]);
});

test('a stop just after a narration has arrived in full does not lose it', async () => {
  const { p, tab, game } = await begin(plain(), { settles: false });
  await game.turn.run(step);
  tab.hang = true;
  const told = game.ai.narrate('turn', {});
  await until(() => p.sends === 2, 'the narration');
  p.last.settle(3, { text: 'the whole story' });
  game.turn.stop();
  const { text, charged, settled } = await told;
  assert.deepEqual([text, charged, settled], ['the whole story', 2, true]);
});

test('a stop before a narration is sent holds it back', async () => {
  const { p, game } = await begin();
  await game.turn.run(step);
  const told = game.ai.narrate('turn', {}).then(() => 'told', (error) => error.name);
  assert.equal(game.turn.stop(), true);
  assert.deepEqual([await told, p.sends], ['AbortError', 1]);
});

test('a stop while a turn starts over a narration still running holds the turn back', async () => {
  const { p, tab, game } = await begin(plain(), { settles: false });
  await game.turn.run(step);
  tab.hang = true;
  const told = game.ai.narrate('turn', {}).catch(() => null);
  await until(() => p.sends === 2, 'the narration');
  const run = game.turn.run(step);
  assert.equal(game.turn.stop(), true);
  assert.deepEqual(rows(await run), [['stopped', 'stopped', 0]]);
  assert.equal(p.sends, 2);
  p.last.settle(3);
  await told;
});

const mainStep = () => { const def = plain(); return { ...def, steps: { ...def.steps, say: { channel: 'main', version: 1, text: () => 'hello' } } }; };
test('a stop at any read or save before a message in the main chat holds the message back', async () => {
  let held = 0;
  for (const kind of ['read', 'save']) for (let nth = 1; ; nth++) {
    const { p, tab, game } = await begin(mainStep());
    await game.turn.run(step);
    await game.save.checkpoint();
    const sent = [];
    tab.sdk.message.send = async (text) => { sent.push(text); throw offline(); };
    let count = 0;
    let stop;
    const slow = (target, name) => { const own = target[name]; target[name] = async (...args) => {
      if (++count === nth && !sent.length) stop = game.turn.stop();
      return own.apply(target, args);
    }; };
    if (kind === 'save') slow(tab.sdk.save, 'set'); else slow(tab.sdk.history, 'list');
    const result = await game.turn.run([{ step: 'say' }, ...step]);
    if (stop === undefined) { assert.ok(nth > 1, kind); break; }
    held++;
    assert.equal(stop, true);
    assert.deepEqual(rows(result), [['stopped', 'stopped', 0], ['stopped', 'previous_step_stopped', 0]], `${kind} ${nth}`);
    assert.deepEqual([sent, p.sends, game.turn.pending(), game.turn.retryable().channel], [[], 1, null, 'main']);
  }
  assert.ok(held >= 3);
});

test('a call taken back after a lost reply can be stopped: it settles at what it used', async () => {
  for (const early of [true, false]) {
    const { p, tab, game } = await begin();
    const { run } = tab.sdk.context;
    tab.sdk.context.run = async (...args) => { void run(...args); throw offline(); };
    tab.hang = true;
    assert.equal(rows(await game.turn.run(step))[0][0], 'unknown');
    tab.sdk.context.run = run;
    const before = p.sends;
    const check = game.turn.resume({ manual: true });
    if (!early) await until(() => p.sends > before, 'the call taken back');
    assert.equal(game.turn.stop(), true);
    assert.deepEqual(rows(await check), [['failed', 'stopped', 1]]);
    assert.deepEqual([p.ops.size, game.turn.pending()], [1, null]);
  }
});


test('a single ai.call is stopped too, and is charged what it used', async () => {
  const { p, tab, game } = await begin();
  await game.turn.run(step);
  tab.hang = true;
  const call = game.ai.call('resolve', null);
  await until(() => p.sends === 2, 'the call');
  assert.equal(game.turn.stop(), true);
  const { status, charged, settled } = await call;
  assert.deepEqual([status, charged, settled, game.state.value], ['failed', 1, true, 3]);
  assert.equal(game.turn.stop(), false);
});
