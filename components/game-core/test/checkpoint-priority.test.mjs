import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { createGame } from '../src/index.mjs';
import { definition, fixture, planSteps } from '../conformance/fixture.mjs';

async function setup(t, limit = 12, slots = true) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100_000 });
  const f = fixture();
  f.sdk.save.limits = () => ({ writesPerMinute: limit });
  async function load() {
    const game = createGame(definition(), f.sdk, { seed: 'test', slots });
    if (!await game.save.restore()) game.save.startNew();
    return game;
  }
  const g = await load();
  function save(critical = false, label) {
    assert.ok(g.dispatch('move', { by: 1 }).ok);
    return g.save.checkpoint(label, { critical });
  }
  return { f, g, save, load, async advance(ms = 0) { t.mock.timers.tick(ms); for (let i=0;i<5;i++) await tick(); } };
}

test('only the newest waiting frame is written and every caller learns the saved revision', async t => {
  const { f, save, load } = await setup(t);
  const gate = Promise.withResolvers(), entered = Promise.withResolvers();
  const set = f.sdk.save.set;
  f.sdk.save.set = async (...args) => { entered.resolve(); await gate.promise; await set(...args); };
  const first = save();
  await entered.promise;
  const waiting = [save(), save(), save()];
  gate.resolve();
  const a = await first;
  const rest = await Promise.all(waiting);
  assert.equal(f.writes.length, 2);
  assert.equal(a.savedRevision, a.requestedRevision);
  for (const [i, r] of rest.entries()) {
    assert.ok(r.ok);
    assert.equal(r.requestedRevision, a.requestedRevision + i + 1);
    assert.equal(r.savedRevision, a.requestedRevision + 3);
  }
  assert.equal((await load()).state.value, 4);
});

for (const slots of [true, false]) test('ordinary work leaves room for an urgent save, slots=' + slots, async t => {
  const { f, save, load, advance } = await setup(t, slots ? 3 : 10, slots);
  await save();
  await save();
  const waiting = save();
  await advance();
  assert.equal(f.writes.length, slots ? 2 : 4);
  const urgent = save(true);
  const [prior, result] = await Promise.all([waiting, urgent]);
  assert.ok(result.ok && prior.ok);
  assert.equal(result.savedRevision, prior.savedRevision);
  assert.ok(result.savedRevision > prior.requestedRevision);
  assert.equal((await load()).state.value, 4);
  await advance(61000);
  assert.equal(f.writes.length, slots ? 3 : 6);
});

test('critical and named frames keep their own revision, even with ordinary saves on both sides', async t => {
  const { f, save } = await setup(t);
  const rs = await Promise.all([save(true), save(false, 'day'), save(), save()]);
  assert.equal(f.writes.length, 3);
  assert.ok(rs.every(r => r.ok));
  assert.deepEqual(rs.map(r => r.savedRevision - r.requestedRevision), [0,0,1,0]);
});

test('a rate-limited ordinary request releases the writer for a critical checkpoint', async t => {
  const { f, save, advance, load } = await setup(t);
  const set = f.sdk.save.set;
  f.sdk.save.set = async (...args) => {
    f.sdk.save.set = set;
    throw Object.assign(new Error(), { code: 'RATE_LIMITED', data: { retryAfter: 30 } });
  };
  const first = save();
  await advance();
  assert.equal(f.writes.length, 0);
  const critical = save(true);
  await advance();
  assert.equal(f.writes.length, 1);
  assert.ok((await first).ok && (await critical).ok);
  await advance(31000);
  assert.equal((await load()).state.value, 2);
  assert.equal(f.writes.length, 1);
});

test('timeout is unconfirmed, a retry can confirm the same revision without another move', async t => {
  const { f, save, advance, load, g } = await setup(t);
  const set = f.sdk.save.set;
  f.sdk.save.set = async () => { throw Object.assign(new Error(), { code: 'RATE_LIMITED', retryAfter: 40 }); };
  const first = save(true);
  await advance();
  await advance(10000);
  const failed = await first;
  assert.deepEqual([failed.ok, failed.reason, failed.code], [false, 'unconfirmed', 'SAVE_TIMEOUT']);
  assert.equal(f.writes.length, 0);
  f.sdk.save.set = set;
  const ok = await g.save.checkpoint(undefined, { critical: true });
  assert.ok(ok.ok);
  assert.equal(ok.savedRevision, failed.requestedRevision);
  await advance(60000);
  assert.equal(f.writes.length, 1);
  assert.equal((await load()).state.value, 1);
});

test('refusal gives a critical caller a code and never confirms older waiting requests', async t => {
  const { f, save } = await setup(t);
  f.sdk.save.set = async () => { throw Object.assign(new Error(), { code: 'slot_conflict' }); };
  const [prior, critical] = await Promise.all([save(), save(true)]);
  assert.equal(prior.ok, false);
  assert.equal(critical.code, 'slot_conflict');
  assert.equal(critical.savedRevision, undefined);
  assert.equal(f.writes.length, 0);
});

test('a discarded conversation cannot wake an ordinary checkpoint into the next one', async t => {
  const { f, save, advance } = await setup(t, 2);
  await save();
  const waiting = save();
  await advance();
  f.emit('dispose');
  await advance(61000);
  assert.equal((await waiting).ok, false);
  assert.equal(f.writes.length, 1);
});

test('an ordinary backlog cannot delay or combine the paid turn record', async t => {
  const { f, save, advance, g } = await setup(t, 3);
  await save();
  await save();
  const waiting = save();
  await advance();
  assert.equal(f.writes.length, 2);
  const run = g.turn.run(planSteps);
  await advance();
  assert.ok(f.writes.includes('hg-live'));
  await advance(61000);
  await advance(61000);
  await run;
  await waiting;
  assert.equal(f.calls.filter(([kind]) => kind === 'run').length, 1);
});

test('a later ordinary frame respects the host delay and writes only its newest state', async t => {
  const { f, save, advance, load } = await setup(t);
  const set = f.sdk.save.set;
  f.sdk.save.set = async () => {
    f.sdk.save.set = set;
    throw Object.assign(new Error(), { code: 'RATE_LIMITED', retryAfter: 3 });
  };
  const a = save();
  await advance();
  const b = save();
  await advance(2999);
  assert.deepEqual(f.writes, []);
  await advance(1);
  assert.equal((await a).savedRevision, (await b).requestedRevision);
  assert.equal(f.writes.length, 1);
  assert.equal((await load()).state.value, 2);
});

test('a slow receipt is unconfirmed at the deadline, a retry cannot overtake it', async t => {
  const { f, g, save, load, advance } = await setup(t);
  const set = f.sdk.save.set;
  const gate = Promise.withResolvers();
  let attempts = 0;
  f.sdk.save.set = async (...args) => { attempts++; await gate.promise; return set(...args); };
  const old = save(true);
  await advance();
  await advance(8000);
  assert.equal((await old).code, 'SAVE_TIMEOUT');
  const retry = g.save.checkpoint(undefined, { critical: true });
  await advance();
  assert.equal(attempts, 1);
  gate.resolve();
  assert.ok((await retry).ok);
  assert.equal((await load()).state.value, 1);
});

test('a tiny flat quota does not restart a partially written checkpoint forever', async t => {
  const { f, save, advance } = await setup(t, 1, false);
  const entered = Promise.withResolvers(), set = f.sdk.save.set;
  f.sdk.save.set = (...args) => { entered.resolve(); return set(...args); };
  const first = save();
  // The state is really compressed first, which takes as long as the machine is busy.
  await entered.promise;
  await advance();
  assert.deepEqual(f.writes, ['hg-0']);
  await advance(61000);
  assert.ok((await first).ok);
  assert.deepEqual(f.writes, ['hg-0', 'hg-meta']);
});
