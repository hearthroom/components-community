import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { createGame } from '../src/index.mjs';
import { definition, fixture, planSteps } from '../conformance/fixture.mjs';
import { LIVE_KEY } from '../src/live-record.mjs';

// `rate` is what the stage states, `holds` what it really takes in a minute. Pages share that.
function stage(t, { rate, holds = Infinity } = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100_000 });
  const sent = [];
  let refused = 0;
  return {
    sent, get refused() { return refused; },
    async page() {
      const f = fixture();
      if (rate) f.sdk.save.limits = () => ({ writesPerMinute: rate });
      const { set } = f.sdk.save;
      f.sdk.save.set = async (...args) => {
        const now = Date.now();
        while (sent.length && sent[0] <= now - 60_000) sent.shift();
        if (sent.length >= holds) {
          refused += 1;
          throw Object.assign(new Error('Too many writes'), { code: 'RATE_LIMITED', retryAfter: Math.ceil((sent[0] + 60_000 - now) / 1000) });
        }
        sent.push(now);
        return set(...args);
      };
      const load = async () => {
        const game = createGame(definition(), f.sdk, { seed: 'one', slots: true });
        if (!await game.save.restore()) game.save.startNew();
        return game;
      };
      const game = await load();
      return { f, load, game, save(options) { assert.ok(game.dispatch('move', { by: 1 }).ok); return game.save.checkpoint(undefined, options); } };
    },
    async advance(ms = 0, step = 1000) {
      for (let at = 0; at < ms || !at; at += step) { t.mock.timers.tick(Math.min(step, ms)); for (let i = 0; i < 6; i++) await tick(); }
    },
  };
}

test('a stage that states no write rate is taken to hold twenty a minute', async (t) => {
  const s = stage(t), { f, save, load } = await s.page();
  const answers = [];
  for (let i = 0; i < 25; i++) { answers.push(save()); await s.advance(1000); }
  // One is left for what must not wait.
  assert.equal(f.writes.length, 19);
  assert.ok((await save({ critical: true })).ok);
  assert.equal(f.writes.length, 20);
  await s.advance(60_000);
  assert.ok((await Promise.all(answers)).every((one) => one.ok));
  assert.equal((await load()).state.value, 26);
});

test('a stage that states sixty is given more than twenty, with room for what must not wait', async (t) => {
  const s = stage(t, { rate: 60, holds: 60 }), { f, save, load } = await s.page();
  const answers = [];
  for (let i = 0; i < 70; i++) { answers.push(save()); await s.advance(500, 500); }
  // Twenty-eight are left for the records of paid calls, one for what must not wait.
  assert.equal(f.writes.length, 31);
  assert.ok((await save({ critical: true })).ok);
  assert.equal(s.refused, 0);
  await s.advance(60_000);
  assert.ok((await Promise.all(answers)).every((one) => one.ok));
  assert.equal((await load()).state.value, 71);
});

test('two pages share the sixty: the one refused loses nothing', async (t) => {
  const s = stage(t, { rate: 60, holds: 60 }), a = await s.page(), b = await s.page();
  const answers = [];
  for (let i = 0; i < 45; i++) { answers.push(a.save(), b.save()); await s.advance(500, 500); }
  assert.ok(s.refused > 0, 'together they asked for more than there is');
  await s.advance(70_000);
  assert.ok((await Promise.all(answers)).every((one) => one.ok));
  for (const { load } of [a, b]) assert.equal((await load()).state.value, 45);
});

test('at sixty a minute the records of paid calls find room behind a busy minute of saves', async (t) => {
  const s = stage(t, { rate: 60, holds: 60 }), { f, game, save } = await s.page();
  for (let i = 0; i < 70; i++) { void save(); await s.advance(500, 500); }
  const from = f.writes.length, { run } = f.sdk.context;
  f.sdk.context.run = async (...args) => { await new Promise((done) => setTimeout(done, 1500)); return run(...args); };
  let done;
  void game.turn.run(Array.from({ length: 4 }, () => planSteps[0])).then((result) => { done = result; }, (error) => { done = error; });
  await s.advance(15_000, 500);
  assert.equal(s.refused, 0);
  assert.ok(f.writes.slice(from).filter((key) => key === LIVE_KEY).length >= 4, 'each call has its record');
  await s.advance(120_000);
  assert.ok(done?.rows, String(done));
});
