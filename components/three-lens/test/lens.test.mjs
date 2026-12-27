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
