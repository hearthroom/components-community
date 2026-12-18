import test from 'node:test';
import assert from 'node:assert/strict';
import { createMusicBinding } from '../src/music-binding.mjs';

function rig(extra) {
  const listeners = new Map(), calls = [], bus = new Map();
  let t = 0, gen = 1, cleared = null;
  const doc = {
    addEventListener(n, f) { listeners.set(n, f); },
    removeEventListener(n, f) { if (listeners.get(n) === f) listeners.delete(n); }
  };
  const player = { unlock: () => calls.push(['unlock']), music: (s, m) => calls.push(['music', s, m]), stop: () => calls.push(['stop']) };
  const binding = createMusicBinding(Object.assign({
    doc, now: () => t, getGeneration: () => gen,
    setInterval: () => 'timer-1', clearInterval: (id) => { cleared = id; },
    scenes: { 'scene-a': 'score-a', 'scene-b': 'score-b', 'scene-quiet': null },
    on: (name, cb) => { bus.set(name, cb); }
  }, extra));
  return { binding, listeners, calls, player, bus, setTime(v) { t = v; }, setGen(v) { gen = v; }, cleared: () => cleared };
}

test('gesture unlock waits for a player, fires once and disarms', async () => {
  const r = rig();
  r.listeners.get('pointerdown')();
  assert.deepEqual(r.calls, []);
  assert.equal((await r.binding.connect(() => r.player)).status, 'ready');
  r.listeners.get('keydown')();
  assert.deepEqual(r.calls, [['unlock']]);
  assert.equal(r.listeners.size, 0);
});

test('scene changes switch the score; unmapped keys keep the current one', async () => {
  const r = rig({ mix: (d) => ({ mood: d.mood }) });
  await r.binding.connect(() => r.player);
  r.bus.get('scene')({ key: 'scene-a', mood: 'calm' });
  r.binding.scene({ key: 'scene-quiet' });
  r.binding.scene({ key: 'scene-unknown' });
  assert.deepEqual(r.calls, [['music', 'score-a', { mood: 'calm' }]]);
  r.binding.overlay('ov-1', 'score-b');
  r.binding.scene({ key: 'scene-quiet' });
  assert.deepEqual(r.calls.slice(1).map((c) => c[1]), ['score-b', 'score-a']);
});

test('a timed overlay plays over the base and expires back to it', async () => {
  const r = rig();
  await r.binding.connect(() => r.player);
  r.binding.scene({ key: 'scene-a' });
  r.binding.overlay('ov-1', 'score-b', 5);
  r.binding.overlay('ov-1', 'score-b', 5);
  r.setTime(6); r.binding.tick();
  assert.deepEqual(r.calls.map((c) => c[1]), ['score-a', 'score-b', 'score-a']);
  r.binding.overlay('ov-2', 'score-b');
  r.binding.scene({ key: 'scene-b' });
  assert.deepEqual(r.binding.state().overlays, []);
});

test('a player that loads after release or a generation change is stopped', async () => {
  const r = rig();
  let release;
  const late = r.binding.connect(() => new Promise((res) => { release = res; }));
  await new Promise((res) => setImmediate(res));
  r.setGen(2);
  release(r.player);
  assert.equal((await late).status, 'stale');
  assert.deepEqual(r.calls, [['stop']]);
  const again = r.binding.connect(() => r.player);
  r.binding.dispose();
  assert.equal((await again).status, 'stale');
});

test('release stops the timer and player and ignores later events', async () => {
  const r = rig();
  await r.binding.connect(() => r.player);
  r.binding.dispose();
  assert.equal(r.cleared(), 'timer-1');
  assert.deepEqual(r.calls, [['stop']]);
  r.bus.get('scene')({ key: 'scene-a' });
  r.binding.overlay('ov-1', 'score-b');
  assert.deepEqual(r.calls, [['stop']]);
  assert.equal(r.listeners.size, 0);
});
