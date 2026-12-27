import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createView } from '../templates/hd2d/main.mjs';

function fixture(actors = [], options = {}, domElement) {
  const calls = [],
    previous = new T.WebGLRenderTarget(3, 3);
  let target = previous;
  const renderer = {
    domElement,
    shadowMap: { enabled: false },
    extensions: { has: () => false },
    getDrawingBufferSize: (v) => v.set(960, 540),
    getRenderTarget: () => target,
    setRenderTarget: (t) => {
      target = t;
    },
    render(scene) {
      calls.push({ scene, target });
    },
  };
  const ctx = {
    THREE: T,
    scene: new T.Scene(),
    game: { state: {} },
    renderer,
    camera: new T.PerspectiveCamera(50, 16 / 9, 0.1, 100),
  };
  const root = new T.Group();
  const view = createView(ctx, root, { quality: 'high', createPixelActor, createLens, actors, ...options });
  return { view, ctx, renderer, root, previous, calls };
}
test('one world pass per update and no duplicate world on resize or final composition', () => {
  const { view, ctx, root, calls, renderer, previous } = fixture();
  view.update(0.016);
  assert.equal(calls.filter((c) => c.scene === root.parent).length, 1);
  assert.ok(calls[0].target.depthTexture);
  assert.ok(calls.length > 1);
  assert.equal(renderer.getRenderTarget(), previous);
  assert.equal(ctx.scene.getObjectById(root.id), undefined);
  const n = calls.length;
  view.resize();
  assert.equal(calls.length, n);
  assert.throws(() => view.setQuality('auto'));
  view.setQuality('low');
  view.update(0.01);
  assert.equal(calls.length, n + 1);
  assert.equal(renderer.shadowMap.enabled, false);
  view.setQuality('medium');
  view.update(0.01);
  assert.equal(renderer.shadowMap.enabled, true);
  view.dispose();
  view.dispose();
  assert.equal(ctx.scene.children.length, 0);
  assert.equal(root.parent, null);
});
test('a failed offscreen pass never captures the next frame', () => {
  const { view, renderer, previous } = fixture();
  renderer.render = () => {
    throw Error('pass');
  };
  assert.throws(() => view.update(0.01), /pass/);
  assert.equal(renderer.getRenderTarget(), previous);
  view.dispose();
});
test('shadow frustum follows the camera far from the origin', () => {
  const { view, root } = fixture([
    { id: 'runner', texture: new T.Texture({ width: 8, height: 8 }), frame: [8, 8], at: [18, 0, 0] },
  ]);
  view.update(0.016);
  const world = root.parent;
  const light = world.children.find((m) => m.isDirectionalLight);
  const caster = world.children.find((m) => m.isMesh && m.castShadow);
  world.updateMatrixWorld();
  light.shadow.updateMatrices(light);
  assert.equal(light.shadow.getFrustum().intersectsObject(caster), true);
  view.dispose();
});
test('fixed camera keeps the focal plane steady when the actor moves sideways', () => {
  const { view, calls } = fixture(
    [{ id: 'hero', texture: new T.Texture({ width: 8, height: 8 }), frame: [8, 8], at: [5, 0, 0] }],
    { camera: () => ({ eye: [0, 1, 7], look: [0, 1, 0] }) },
  );
  view.update(0.016);
  assert.equal(calls[1].scene.children[0].material.uniforms.focus.value, 7);
  view.dispose();
});
test('release stale GPU allocations on context loss while keeping the CPU scene reusable', () => {
  const canvas = new EventTarget();
  const { ctx, renderer, view, root, calls } = fixture([], { water: true, particles: true }, canvas);
  const texture = new T.Texture();
  const model = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial({ map: texture }));
  root.add(model);
  const released = [];
  view.update(0.016);
  for (const object of [texture, model.geometry, model.material, calls[0].target, calls[1].target]) {
    object.addEventListener('dispose', () => released.push(object));
  }
  canvas.dispatchEvent(new Event('webglcontextlost'));
  assert.equal(released.length, 5);
  assert.equal(root.children[0], model);
  view.reset();
  view.update(0.016);
  assert.equal(calls.length, 4);
  view.dispose();
  const n = released.length;
  canvas.dispatchEvent(new Event('webglcontextlost'));
  assert.equal(released.length, n);
});
import { createPixelActor } from '../components/three-pixel-actor/dist/index.mjs';
import { createLens } from '../components/three-lens/dist/index.mjs';

test('detach and remount the lens without losing the world, camera or sheet', () => {
  const texture = new T.Texture({ width: 16, height: 16 });
  let released = 0;
  texture.addEventListener('dispose', () => released++);
  const { view, ctx, calls, root } = fixture([{ id: 'hero', texture, frame: [16, 16] }]);
  const camera = ctx.camera;
  view.update(0);
  const sprite = ctx.scene.children.find((n) => n.material?.uniforms?.depthMap);
  const map = sprite.material.uniforms.depthMap;
  const old = map.value;
  assert.ok(old);
  view.setLens(false);
  view.update(0.1);
  assert.equal(map.value, null);
  assert.equal(root.parent, ctx.scene);
  assert.equal(calls.length, 2);
  view.setLens(true);
  view.update(0.1);
  assert.notEqual(root.parent, ctx.scene);
  assert.equal(map.value, calls[2].target.depthTexture);
  assert.notEqual(map.value, old);
  assert.equal(ctx.camera, camera);
  view.setLens(false);
  view.update(0);
  view.dispose();
  assert.equal(ctx.scene.children.length, 0);
  assert.equal(ctx.scene.background, null);
  assert.equal(released, 0);
});
test('direct world from the first update with a disabled or omitted lens', () => {
  for (const options of [{}, { createLens: null }]) {
    const { view, ctx, root, calls } = fixture([], options);
    view.setLens(false);
    view.update(0);
    assert.equal(root.parent === ctx.scene, true);
    assert.ok(ctx.scene.background);
    assert.equal(calls.length, 0);
    view.dispose();
    assert.equal(ctx.scene.children.length, 0);
    assert.equal(ctx.scene.background, null);
  }
});
