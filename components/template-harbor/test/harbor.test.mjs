import test from 'node:test';
import assert from 'node:assert/strict';
import { harbor, SIZE, GOAL } from '../src/harbor.mjs';

// A seeded generator standing in for the core's ctx.rng. The core's own generator is
// exercised by the cross-engine replay; these tests cover the definition's rules.
function seeded(seed) {
  let a = 0;
  for (const ch of seed) a = (Math.imul(a ^ ch.charCodeAt(0), 2654435761) >>> 0);
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n) => Math.floor(next() * n) };
}

function run(seed, log) {
  const rng = seeded(seed);
  const state = harbor.initial(seed);
  const results = [];
  log.forEach(([name, args, source = 'player'], turn) => {
    const cmd = harbor.commands[name];
    assert.ok(cmd, name);
    assert.ok(!cmd.sources || cmd.sources.includes(source), `${name} from ${source}`);
    const err = cmd.validate ? cmd.validate(state, args) : null;
    results.push(err || cmd.apply(state, args, { rng, turn }));
  });
  return { state, results };
}

test('state is plain JSON and a fresh game is not started', () => {
  const s = harbor.initial('seed-a');
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
  assert.equal(s.started, false);
  assert.equal(harbor.commands.move.validate(s, { dir: 'e' }), 'not started');
});

test('same seed and command log give the same state', () => {
  const log = [['start', {}, 'system'], ['move', { dir: 'e' }], ['move', { dir: 's' }], ['weather', { kind: 'storm' }, 'model'], ['move', { dir: 'e' }]];
  assert.deepEqual(run('seed-a', log).state, run('seed-a', log).state);
  assert.notDeepEqual(run('seed-a', log).state.crates, run('seed-b', log).state.crates);
});

test('crates never land on the dock or the boat and stay within the board', () => {
  for (let i = 0; i < 50; i++) {
    const { state } = run('s' + i, [['start', {}, 'system']]);
    assert.equal(state.crates.length, 4);
    for (const k of state.crates) {
      const [x, y] = k.split(',').map(Number);
      assert.ok(x >= 0 && y >= 0 && x < SIZE && y < SIZE);
      assert.notEqual(k, '0,0');
    }
  }
});

test('moves off the board and docking away from the dock are rejected without changing state', () => {
  const { state, results } = run('seed-a', [['start', {}, 'system'], ['move', { dir: 'n' }], ['dock', {}]]);
  assert.equal(results[1], 'off the map');
  assert.equal(results[2], 'no cargo');
  assert.deepEqual(state.boat, { x: 0, y: 0 });
  assert.equal(state.fuel, 30);
});

test('storm doubles fuel use; fog limits cargo; calm doubles the sale price', () => {
  const s = harbor.initial('x');
  const rng = seeded('x');
  s.started = true;
  s.crates = ['1,0', '2,0', '3,0'];
  harbor.commands.weather.apply(s, { kind: 'storm' });
  harbor.commands.move.apply(s, { dir: 'e' }, { rng, turn: 1 });
  assert.equal(s.fuel, 28);
  harbor.commands.weather.apply(s, { kind: 'fog' });
  harbor.commands.move.apply(s, { dir: 'e' }, { rng, turn: 2 });
  harbor.commands.move.apply(s, { dir: 'e' }, { rng, turn: 3 });
  assert.equal(s.cargo, 2);
  assert.deepEqual(s.crates, ['3,0']);
  s.boat = { x: 0, y: 0 };
  harbor.commands.weather.apply(s, { kind: 'calm' });
  const ev = harbor.commands.dock.apply(s, {}, { rng, turn: 4 });
  assert.equal(s.coins, 4);
  assert.equal(ev[0].type, 'cargo:sold');
});

test('reaching the goal ends the game as won and fuel out ends it as lost', () => {
  const s = harbor.initial('y');
  const rng = seeded('y');
  s.started = true;
  s.coins = GOAL - 2;
  s.cargo = 1;
  harbor.commands.dock.apply(s, {}, { rng, turn: 1 });
  assert.equal(s.over, 'won');
  assert.equal(harbor.commands.move.validate(s, { dir: 'e' }), 'game over');
  const t = harbor.initial('z');
  t.started = true;
  t.fuel = 1;
  harbor.commands.move.apply(t, { dir: 'e' }, { rng, turn: 1 });
  assert.equal(t.over, 'lost');
});

test('the forecast fallback is a valid weather command and needs no randomness', () => {
  const s = harbor.initial('f');
  const step = harbor.steps.forecast;
  const a = step.fallback(s, null);
  assert.equal(a.name, 'weather');
  assert.equal(harbor.commands.weather.validate(s, a.args), null);
  assert.deepEqual(step.fallback(s, null), a);
  assert.deepEqual(Object.keys(step.vars(s, null)).sort(), ['cargo', 'coins', 'fuel', 'weather']);
});

test('command schemas reject unknown keys the same way the card tool schema will', () => {
  for (const [name, cmd] of Object.entries(harbor.commands)) {
    assert.equal(cmd.schema.type, 'object', name);
    assert.equal(cmd.schema.additionalProperties, false, name);
  }
});

test('the published weather tool uses the weather command schema', async () => {
  const { readFile } = await import('node:fs/promises');
  const tools = JSON.parse(await readFile(new URL('../templates/tools.json', import.meta.url), 'utf8'));
  assert.deepEqual(tools.map((t) => t.name), ['weather']);
  assert.deepEqual(tools[0].schema, harbor.commands.weather.schema);
  const context = JSON.parse(await readFile(new URL('../templates/contexts/harbormaster.json', import.meta.url), 'utf8'));
  assert.equal(context.id, harbor.steps.forecast.context);
  assert.deepEqual(context.tools, [harbor.steps.forecast.tool]);
});
