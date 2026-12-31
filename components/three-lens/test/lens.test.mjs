import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createLens } from '../dist/index.mjs';

test('focus needs matching depth, bloom works alone, no stale inputs or owned source', () => {
  const lens = createLens(T);
  const camera = new T.PerspectiveCamera();
  const depth = new T.DepthTexture(64, 64);
  const color = new T.Texture({ width: 64, height: 64 });
  let disposed = 0,
    calls = 0,
    target = 'before';
  for (const input of [color, depth]) input.addEventListener('dispose', () => disposed++);
  const r = {
    getRenderTarget: () => target,
    setRenderTarget: (t) => (target = t),
    render() {
      calls++;
    },
  };
  lens.setSize(64, 64);
  assert.throws(() => lens.render(r, { color, camera, focus: 3 }));
  assert.throws(() => lens.render(r, { color, camera, focus: 3, depth: new T.DepthTexture(64, 63) }));
  lens.render(r, { color, camera, focus: 3, depth });
  const u = lens.mesh.material.uniforms;
  assert.equal(u.zBuffer.value, depth);
  assert.equal(u.strength.value, 0);
  lens.render(r, { color, camera, bloom: 1 });
  assert.equal(u.zBuffer.value, null);
  assert.equal(u.useDepth.value, false);
  lens.render(r, { color, camera });
  assert.equal(u.lens.value, null);
  assert.equal(calls, 2);
  r.render = () => {
    throw Error('lost');
  };
  assert.throws(() => lens.render(r, { color, camera, bloom: 1 }), /lost/);
  assert.equal(target, 'before');
  assert.equal(lens.mesh.visible, false);
  lens.dispose();
  lens.dispose();
  assert.equal(disposed, 0);
});
test('a texture with no image reports the input error', () => {
  const lens = createLens(T);
  lens.setSize(1, 1);
  assert.throws(() => lens.render({}, { color: new T.Texture(), camera: new T.PerspectiveCamera() }),
    /Expected sized color texture/);
  lens.dispose();
});
test('nearBand, farBand, tilt and safeZone configure uniforms cleanly and remain optional', () => {
  const lens = createLens(T);
  const camera = new T.PerspectiveCamera(45, 16 / 9, 0.5, 80);
  const ortho = new T.OrthographicCamera(-5, 5, 5, -5, 0.5, 80);
  const depth = new T.DepthTexture(64, 64);
  const color = new T.Texture({ width: 64, height: 64 });
  let calls = 0;
  let target = 'screen';
  const r = {
    getRenderTarget: () => target,
    setRenderTarget: (t) => (target = t),
    render() { calls++; },
  };
  lens.setSize(64, 64);
  const u = lens.mesh.material.uniforms;

  // 1) Backwards-compatible focus-only sets farRange=[focus+0.3, focus+3] with near/tilt/safe off
  lens.render(r, { color, camera, depth, focus: 20 });
  assert.equal(u.useDepth.value, true);
  assert.equal(u.useFar.value, true);
  assert.equal(u.useNear.value, false);
  assert.equal(u.useTilt.value, false);
  assert.equal(u.useSafe.value, false);
  assert.ok(Math.abs(u.farRange.value.x - 20.3) < 1e-6);
  assert.ok(Math.abs(u.farRange.value.y - 23) < 1e-6);
  assert.equal(calls, 1);

  // 2) Explicit nearBand + farBand + safeZone
  lens.render(r, {
    color, camera, depth,
    nearBand: [10, 14],
    farBand: [25, 29],
    safeZone: { uv: [0.5, 0.45], radius: [0.12, 0.18] },
  });
  assert.equal(u.useDepth.value, true);
  assert.equal(u.useNear.value, true);
  assert.equal(u.useFar.value, true);
  assert.equal(u.useTilt.value, false);
  assert.equal(u.useSafe.value, true);
  assert.deepEqual([u.nearRange.value.x, u.nearRange.value.y], [10, 14]);
  assert.deepEqual([u.farRange.value.x, u.farRange.value.y], [25, 29]);
  assert.deepEqual([u.safeUV.value.x, u.safeUV.value.y], [0.5, 0.45]);
  assert.deepEqual([u.safeRadius.value.x, u.safeRadius.value.y], [0.12, 0.18]);
  assert.equal(calls, 2);

  // 3) Tilt works without depth (even with orthographic camera) and clears depth uniforms
  lens.render(r, {
    color, camera: ortho,
    tilt: { center: 0.585, band: [0.105, 0.335] },
    safeZone: { uv: [0.5, 0.5], radius: [0.1, 0.1] },
  });
  assert.equal(u.useDepth.value, false);
  assert.equal(u.zBuffer.value, null);
  assert.equal(u.useTilt.value, true);
  assert.equal(u.useSafe.value, true);
  assert.ok(Math.abs(u.tiltCenter.value - 0.585) < 1e-6);
  assert.deepEqual([u.tiltBand.value.x, u.tiltBand.value.y], [0.105, 0.335]);
  assert.equal(calls, 3);

  // 4) Subsequent plain call resets all optional states
  lens.render(r, { color, camera });
  assert.equal(u.useDepth.value, false);
  assert.equal(u.useNear.value, false);
  assert.equal(u.useFar.value, false);
  assert.equal(u.useTilt.value, false);
  assert.equal(u.useSafe.value, false);
  assert.equal(calls, 3);

  // 5) Validation errors
  assert.throws(() => lens.render(r, { color, camera, nearBand: [10, 14] }), TypeError);
  assert.throws(() => lens.render(r, { color, camera, farBand: [25, 29] }), TypeError);
  assert.throws(() => lens.render(r, { color, camera, depth, nearBand: [14, 10] }), RangeError);
  assert.throws(() => lens.render(r, { color, camera, depth, farBand: [25, 25] }), RangeError);
  assert.throws(() => lens.render(r, { color, camera, tilt: { center: 0, band: [0.1, 0.2] } }), RangeError);
  assert.throws(() => lens.render(r, { color, camera, tilt: { center: 0.5, band: [0.3, 0.2] } }), RangeError);
  assert.throws(() => lens.render(r, { color, camera, safeZone: { uv: [0.5, 0.5], radius: [0, 0.1] } }), RangeError);
  lens.dispose();
});
