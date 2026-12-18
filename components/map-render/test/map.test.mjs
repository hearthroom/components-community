import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap, regionLayer } from '../src/map.mjs';
import { fakeCanvas, fakeEnv, pointer, toyMap } from './fakes.mjs';

function setup(options = {}) {
  const canvas = fakeCanvas();
  const env = fakeEnv();
  const picks = [];
  const map = createMap({ canvas, data: toyMap(), env, onPick: (ids) => picks.push(ids), ...options });
  map.resize({ width: 300, height: 300 });
  env.flush();
  return { canvas, env, map, picks };
}

test('the initial view fits the whole world and picks regions geometrically', () => {
  const { map } = setup();
  assert.deepEqual(map.getCamera(), { x: 0, y: 0, w: 300, h: 300 });
  assert.equal(map.getState().painted, true);
  assert.deepEqual(map.pick(150, 150), ['r4']);
  assert.deepEqual(map.pick(50, 250), ['r6']);
  assert.deepEqual(map.pick(310, 10), []);
});

test('picking follows the camera and respects device pixel rounding', () => {
  const { map, env } = setup();
  map.setCamera({ x: 100, y: 100, w: 100 });
  env.flush();
  assert.deepEqual(map.pick(10, 10), ['r4']);
  assert.deepEqual(map.pick(299, 299), ['r4']);
});

test('layer hit points win over regions, nearest first', () => {
  const marks = { draw(view) { view.hit('mark-a', 150, 150); view.hit('mark-b', 160, 150); } };
  const { map } = setup({ layers: [regionLayer({ fill: () => '#ccc' }), marks] });
  assert.deepEqual(map.pick(158, 150), ['mark-b', 'mark-a']);
  assert.deepEqual(map.pick(150, 250), ['r7']);
});

test('a layer returning false continues on the next frame without clearing', () => {
  let calls = 0;
  const slow = { draw() { calls++; return calls >= 3; } };
  const { canvas, env, map } = setup({ layers: [slow] });
  assert.equal(calls, 3);
  const clears = canvas.ctx.count('fillRect');
  calls = 0;
  map.render();
  env.flush();
  assert.equal(calls, 3);
  assert.equal(canvas.ctx.count('fillRect') - clears, 1, 'one background clear per redraw');
});

test('tap picks, drag pans without picking, pinch zooms', () => {
  const { canvas, env, map, picks } = setup();
  pointer(canvas, 'pointerdown', 1, 50, 50);
  pointer(canvas, 'pointerup', 1, 50, 50);
  assert.deepEqual(picks, [['r0']]);

  env.tick(1000);
  pointer(canvas, 'pointerdown', 1, 100, 100);
  pointer(canvas, 'pointermove', 1, 120, 100);
  pointer(canvas, 'pointerup', 1, 120, 100);
  assert.equal(picks.length, 1);
  assert.equal(map.getCamera().x, -20);

  const before = map.getCamera().w;
  pointer(canvas, 'pointerdown', 1, 100, 150);
  pointer(canvas, 'pointerdown', 2, 200, 150);
  pointer(canvas, 'pointermove', 2, 300, 150);
  pointer(canvas, 'pointerup', 2, 300, 150);
  pointer(canvas, 'pointerup', 1, 100, 150);
  assert.equal(map.getCamera().w, before / 2);
  assert.equal(picks.length, 1);
});

test('wheel zoom keeps the world point under the cursor and clamps to the range', () => {
  const { canvas, map } = setup({ zoomRange: [1, 4] });
  const wheel = (deltaY) => canvas.dispatchEvent(Object.assign(new Event('wheel', { cancelable: true }), { clientX: 60, clientY: 90, deltaY }));
  wheel(-1);
  const c = map.getCamera();
  assert.ok(c.w < 300);
  assert.ok(Math.abs(c.x + 60 * c.w / 300 - 60) < 1e-9 && Math.abs(c.y + 90 * c.h / 300 - 90) < 1e-9);
  for (let i = 0; i < 30; i++) wheel(-1);
  assert.equal(map.getCamera().w, 75);
  for (let i = 0; i < 30; i++) wheel(1);
  assert.equal(map.getCamera().w, 300);
});

test('fit frames the given regions inside the caller insets', () => {
  const { map, env } = setup({ insets: () => ({ top: 0, right: 0, bottom: 100, left: 0 }) });
  map.fit(['r8']);
  env.flush();
  const c = map.getCamera();
  // r8 spans 200..300; its centre lands in the middle of the 300x200 free area.
  assert.ok(Math.abs((250 - c.x) * (300 / c.w) - 150) < 1e-9);
  assert.ok(Math.abs((250 - c.y) * (300 / c.w) - 100) < 1e-9);
});

test('resize after user movement keeps the view centre and scale', () => {
  const { map } = setup();
  map.setCamera({ x: 50, y: 50, w: 100, h: 100 });
  map.resize({ width: 600, height: 300 });
  assert.deepEqual(map.getCamera(), { x: 0, y: 50, w: 200, h: 100 });
});

test('destroy removes listeners and pending work and aborts artwork loading', async () => {
  let signal;
  const canvas = fakeCanvas();
  const env = fakeEnv({
    fetch: (url, init) => { signal = init.signal; return new Promise(() => {}); },
    crypto: globalThis.crypto,
  });
  const map = createMap({
    canvas, data: toyMap(), env, assetUrl: (key) => 'https://assets.example/' + key,
    artwork: { descriptor: { key: 'manifest', sha256: 'a'.repeat(64) }, layout: { bases: [{ kind: 'low', width: 1, height: 1 }], scales: [1] } },
  });
  assert.ok(canvas.listeners > 0);
  map.resize({ width: 300, height: 300 });
  env.flush();
  assert.ok(signal, 'artwork manifest requested');
  map.render();
  map.destroy();
  assert.equal(canvas.listeners, 0);
  assert.equal(env.pending, 0);
  assert.equal(signal.aborted, true);
});

test('a camera set before the canvas is measured applies at the first resize', () => {
  const canvas = fakeCanvas();
  const env = fakeEnv();
  const map = createMap({ canvas, data: toyMap(), env });
  map.setCamera({ x: 100, y: 100, w: 100 });
  map.zoom(0.5);
  map.resize({ width: 300, height: 300 });
  env.flush();
  assert.deepEqual(map.getCamera(), { x: 100, y: 100, w: 100, h: 100 });
  assert.deepEqual(map.pick(150, 150), ['r4']);
});

test('boundaries: true indexes outlines during the geometry build', () => {
  const counts = [];
  const outlines = { draw(view) {
    const outline = view.boundaries.update((id) => (id === 'r4' ? 'B' : 'A'));
    for (const id of ['r4', 'r1', 'r0']) counts.push(outline.outline(id).reduce((sum, part) => sum + part.edgeCount, 0));
  } };
  setup({ boundaries: true, layers: [outlines] });
  assert.deepEqual(counts, [4, 2, 2]);
});
