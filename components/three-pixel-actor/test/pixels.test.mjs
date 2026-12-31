import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createPixelActor as makeActor } from '../dist/index.mjs';
import * as api from '../dist/index.mjs';

test('the only entry is the actor factory', () => {
  assert.deepEqual(Object.keys(api), ['createPixelActor']);
});

test('integer zoom hysteresis keeps a moving camera off the switching boundary', () => {
  const texture = new T.Texture({ width: 16, height: 16 });
  const actor = makeActor(T, { texture, frame: [16, 16], height: 1 });
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  const size = new T.Vector2(320, 320);
  function zoom(scale) {
    camera.zoom = scale / 10;
    camera.updateProjectionMatrix();
    actor.update([0, 0, 0], camera, size, 0);
    return actor.mesh.material.uniforms.rect.value.w * size.y / 16;
  }
  assert.equal(zoom(0.2), 1);
  assert.equal(zoom(2), 2);
  assert.equal(zoom(2.51), 2);
  assert.equal(zoom(2.9), 3);
  assert.equal(zoom(2.49), 3);
  actor.dispose();
});
test('two actors share a sheet without sharing frames or disposing the source', () => {
  const tex = new T.Texture({ width: 32, height: 16 });
  let released = 0;
  tex.addEventListener('dispose', () => released++);
  const spec = { id: 'one', texture: tex, frame: [16, 16], walk: [0, 1] };
  assert.throws(() => makeActor(T, { ...spec, walk: [2] }));
  const a = makeActor(T, spec),
    b = makeActor(T, { ...spec, id: 'two' });
  assert.notEqual(a.texture, b.texture);
  assert.equal(a.texture.magFilter, T.NearestFilter);
  assert.equal(a.texture.generateMipmaps, false);
  assert.equal(tex.magFilter, T.LinearFilter);
  const camera = new T.PerspectiveCamera(50, 16 / 9, 0.1, 100);
  camera.position.z = 6;
  camera.updateMatrixWorld();
  const size = new T.Vector2(960, 540);
  a.update([0.01, 0, 0], camera, size, 0);
  a.update([0.02, 0, 0], camera, size, 0.14);
  b.update([0.02, 0, 0], camera, size, 0.14);
  assert.notEqual(a.texture.offset.x, b.texture.offset.x);
  a.dispose();
  b.dispose();
  assert.equal(released, 0);
});
test('a nameplate follows the snapped sprite and samples the same world depth', () => {
  const texture = new T.Texture({ width: 16, height: 16 });
  const labelTexture = new T.Texture({ width: 60, height: 18 });
  const actor = makeActor(T, { id: 'a', frame: [16, 16], texture, label: 'A' }, () => labelTexture);
  const camera = new T.PerspectiveCamera(50, 16 / 9, 0.1, 100);
  camera.position.z = 6;
  camera.updateMatrixWorld();
  const depth = new T.DepthTexture(960, 540);
  actor.update([0, 0, 0], camera, new T.Vector2(960, 540), 0, depth);
  const label = actor.mesh.children[0];
  assert.equal(label.material.uniforms.depthMap.value, depth);
  assert.equal(label.material.uniforms.rect.value.z * 960, 60);
  assert.equal(label.material.uniforms.rect.value.x * 960, 450);
  actor.dispose();
});
test('manual frame and hardware depth after an external depth pass', () => {
  const texture = new T.Texture({ width: 32, height: 16 });
  const a = makeActor(
    T,
    { frame: [16, 16], texture, label: 'A' },
    () => new T.Texture({ width: 16, height: 8 }),
  );
  const camera = new T.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  const size = new T.Vector2(64, 64);
  const step = (depth, frame) => a.update(new T.Vector3(), camera, size, 0.1, depth, frame);
  step(new T.DepthTexture(64, 64), 1);
  assert.equal(a.texture.offset.x, 0.5);
  assert.ok(a.mesh.material.uniforms.hasDepth.value);
  step();
  for (const n of [a.mesh, ...a.mesh.children]) {
    assert.equal(n.material.uniforms.hasDepth.value, false);
    assert.equal(n.material.uniforms.depthMap.value, null);
    assert.ok(n.material.depthTest);
  }
  assert.equal(a.texture.offset.x, 0);
  assert.throws(() => step(null, 2), RangeError);
  assert.throws(() => step(new T.DepthTexture(64, 80)));
  a.dispose();
});
test('invalid sprite dimensions without a name still have a clear error', () => {
  assert.throws(() => makeActor(T, { texture: new T.Texture({ width: 8, height: 8 }), frame: [9, 9] }),
    { name: 'RangeError', message: 'Invalid sprite sheet' });
});
test('world sizing scales smoothly with camera distance and aspect ratio without integer jumps', () => {
  const texture = new T.Texture({ width: 32, height: 48 });
  assert.throws(() => makeActor(T, { texture, frame: [32, 48], sizing: 'stretch' }), RangeError);
  const actor = makeActor(T, { texture, frame: [32, 48], height: 1.5, sizing: 'world' });
  const camera = new T.PerspectiveCamera(45, 16 / 9, 0.1, 100);
  camera.position.set(0, 2, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const size = new T.Vector2(960, 540);
  actor.update([0, 0, 0], camera, size, 0);
  const r1 = actor.mesh.material.uniforms.rect.value.clone();
  assert.ok(actor.mesh.visible);
  // World projection matches Three.Sprite height and preserves w/h aspect ratio
  const clip = new T.Vector4(0, 0, 0, 1).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
  const expectedH = (1.5 * camera.projectionMatrix.elements[5]) / (2 * clip.w);
  const expectedW = (1.5 * (32 / 48) * camera.projectionMatrix.elements[0]) / (2 * clip.w);
  assert.ok(Math.abs(r1.w - expectedH) < 1e-6);
  assert.ok(Math.abs(r1.z - expectedW) < 1e-6);
  // Small zoom change produces smooth proportional change (no snap hysteresis)
  camera.zoom = 1.05;
  camera.updateProjectionMatrix();
  actor.update([0, 0, 0], camera, size, 0);
  const r2 = actor.mesh.material.uniforms.rect.value;
  assert.ok(Math.abs(r2.w / r1.w - 1.05) < 1e-6);
  assert.ok(Math.abs(r2.z / r1.z - 1.05) < 1e-6);
  // Orthographic camera also scales smoothly in world mode
  const ortho = new T.OrthographicCamera(-4, 4, 2, -2, 0.1, 100);
  ortho.position.z = 5;
  ortho.updateMatrixWorld();
  actor.update([0, 0, 0], ortho, size, 0);
  assert.ok(Math.abs(actor.mesh.material.uniforms.rect.value.w - 1.5 / 4) < 1e-6);
  // Behind perspective camera hides mesh cleanly
  actor.update([0, 0, 20], camera, size, 0);
  assert.equal(actor.mesh.visible, false);
  actor.dispose();
});
test('setHeight updates both sprite projection and shadow caster without recreating the actor', () => {
  const texture = new T.Texture({ width: 16, height: 32 });
  const actor = makeActor(T, { texture, frame: [16, 32], height: 1, sizing: 'world' });
  const camera = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 100);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  const size = new T.Vector2(400, 400);
  actor.update([0, 0, 0], camera, size, 0);
  const h1 = actor.mesh.material.uniforms.rect.value.w;
  assert.equal(actor.caster.scale.y, 1);
  assert.equal(actor.caster.scale.x, 0.5);
  assert.throws(() => actor.setHeight(0), RangeError);
  assert.throws(() => actor.setHeight(-1), RangeError);
  assert.throws(() => actor.setHeight(NaN), RangeError);
  actor.setHeight(2);
  assert.equal(actor.caster.scale.y, 2);
  assert.equal(actor.caster.scale.x, 1);
  actor.update([0, 0, 0], camera, size, 0);
  assert.ok(Math.abs(actor.mesh.material.uniforms.rect.value.w - h1 * 2) < 1e-6);
  actor.dispose();
  assert.throws(() => actor.setHeight(1), /disposed/);
});
