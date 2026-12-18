import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createGame } from '../../game-core/dist/index.mjs';
import { harbor, harborScene, SIZE } from '../templates/harbor/index.mjs';
import { SEED } from '../../../test/replay/harbor-log.mjs';

async function start() {
  const game = createGame(harbor, { on() {} }, { seed: SEED });
  const scene = harborScene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
  const ctx = { THREE, camera, scene: new THREE.Scene(), game,
    dispatch: (name, args) => game.dispatch(name, args, { source: 'player' }) };
  await scene.create(ctx);
  game.on('state:change', e => scene.onEvents(ctx, e.events));
  return { game, scene, ctx, camera };
}

test('the entire grid clears the HUD in portrait and landscape after resize', async () => {
  const { scene, ctx, camera } = await start();
  for (const [w,h] of [[390, 844], [1440, 900], [390, 640], [844, 390]]) {
    camera.aspect = w / h;
    scene.resize?.(ctx, w, h);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    for (const x of [-SIZE/2, SIZE/2]) for (const z of [-SIZE/2, SIZE/2]) {
      const p = new THREE.Vector3(x, 0, z).project(camera);
      assert.ok(Math.abs(p.x) <= 0.98 && p.z < 1 && p.z > -1, 'board width ' + w);
      const y = (1 - p.y) * h / 2;
      assert.ok(y >= (w < 600 ? 88 : 52) && y <= h - 96, 'board height ' + h);
    }
  }
});

test('real ray hits, keyboard and returning to port all use the same game commands', async () => {
  const { scene, ctx, game, camera } = await start();
  camera.aspect = 390 / 844;
  scene.resize?.(ctx, 390, 844);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  function tap(x, y) {
    ctx.scene.updateMatrixWorld();
    const p = new THREE.Vector3(x - 2.5, 0, y - 2.5).project(camera);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(p, camera);
    scene.pick(ctx, ray.intersectObjects(ctx.scene.children, true));
    scene.update(ctx, 0.4);
  }
  tap(5, 5);
  assert.equal(game.state.fuel, 30);
  for (let y = 1; y <= 3; y++) tap(0, y);
  assert.equal(game.state.cargo, 1);
  for (let i = 0; i < 3; i++) scene.key(ctx, { key: 'ArrowUp', preventDefault() {} });
  tap(0, 0);
  assert.equal(game.state.coins, 2);
  assert.equal(game.state.fuel, 28);
});

test('worst case scene fits budget and reuses all meshes across turns and restores', async () => {
  const { scene, ctx } = await start();
  ctx.game = { state: { ...ctx.game.state, cargo: 1, boat: { x: 2, y: 3 },
    crates: ['0,1','0,2','1,3','3,3','2,4','5,5'] } };
  scene.rebuild(ctx);
  function meshes() {
    const result = [];
    ctx.scene.traverseVisible(o => { if (o.isMesh) result.push(o); });
    return result;
  }
  const before = meshes();
  const triangles = before.reduce((sum, { geometry: g }) => sum + (g.index?.count ?? g.attributes.position.count) / 3, 0);
  assert.ok(before.length + 1 <= 24, 'draw calls including the loaded water texture: ' + (before.length + 1));
  assert.ok(triangles + 2 <= 20000, 'triangles: ' + (triangles + 2));
  scene.onEvents(ctx, [{ type: 'weather:changed' }]);
  scene.rebuild(ctx);
  assert.deepEqual(meshes().map(m => m.uuid), before.map(m => m.uuid));
});

test('a failed art preload leaves geometry playable without another round of asset requests', async () => {
  const { ctx, game } = await start();
  const attempts = [];
  const fallback = harborScene();
  const art = { group: 'art' };
  ctx.game = { state: game.state, assets: {
    manifest: () => ({ assets: { water: art, crate: art, 'sfx-pick': art } }),
    async preload(group) { attempts.push(group); throw new Error('missing'); },
  } };
  ctx.active = () => true;
  ctx.texture = ctx.audio = async k => { attempts.push(k); throw new Error('unexpected retry'); };
  fallback.create(ctx);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(attempts, ['art']);
  fallback.key(ctx, { key: 'ArrowDown', preventDefault() {} });
  assert.equal(game.state.fuel, 29);
});

test('water and crate maps render while optional sound is pending and survive its failure', async () => {
  const { ctx, game } = await start();
  const stage = harborScene();
  const textures = { water: new THREE.Texture(), crate: new THREE.Texture() };
  let failSound;
  const sound = new Promise(resolve => { failSound = resolve; });
  const attempts = [];
  ctx.scene = new THREE.Scene();
  ctx.active = () => true;
  ctx.game = { state: game.state, assets: {
    manifest: () => ({ assets: { water: { group: 'sea' }, crate: { group: 'cargo' }, 'sfx-pick': { group: 'audio' } } }),
    async preload(group) { attempts.push(group); if (group === 'audio') { await sound; throw new Error('audio unavailable'); } },
  } };
  ctx.texture = async key => textures[key];
  ctx.audio = async () => { attempts.push('extra audio request'); throw new Error('unexpected retry'); };
  stage.create(ctx);
  const maps = () => new Set(ctx.scene.children.filter(m => m.visible).map(m => m.material?.map).filter(Boolean));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(maps(), new Set(Object.values(textures)));
  failSound();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(attempts.sort(), ['audio', 'cargo', 'sea']);
  assert.deepEqual(maps(), new Set(Object.values(textures)));
});
