import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { climb } from '../.author/kit/guide/code/ways.mjs';
import { walk } from '../.author/kit/guide/code/walk.mjs';

// A path cut across a hillside that leans sideways: the ground on the uphill side is higher than the treads.
const hill = (x, z) => 2 - z * .5 + x * .25, line = [[-4, hill(-4, 2) - .3, 2], [0, hill(0, 0) - .3, 0], [3, hill(3, -3) - .3, -3]];
const land = (step = .5, lift = 0) => {
  const g = new T.PlaneGeometry(16, 16, 16 / step, 16 / step).rotateX(-Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, hill(p.getX(i), p.getZ(i)) + lift);
  return new T.Mesh(g, new T.MeshBasicMaterial());
};
const points = way => { const out = []; for (let x = -5; x < 4; x += .1) for (let z = -4; z < 3; z += .1) { const y = way.height(x, z); if (y !== null) out.push([x, y, z]); } return out; };
const buried = (way, ground) => { ground.updateMatrixWorld(true); const ray = new T.Raycaster(), all = points(way); return all.filter(([x, y, z]) => { ray.set(new T.Vector3(x, y + 5, z), new T.Vector3(0, -1, 0)); const hit = ray.intersectObject(ground)[0]; return hit && hit.point.y > y + .005; }).length / all.length; };

test('the hill covers the treads when nobody moves it', () => {
  assert.ok(buried(climb(line), land()) > .5);
});

test('laying a path makes every ground under it give way, and keeps their order', () => {
  const way = climb(line), soil = land(.5), sheet = land(.5, .07);
  way.mesh(T, [soil, sheet]);
  assert.equal(buried(way, soil), 0); assert.equal(buried(way, sheet), 0);
  const a = soil.geometry.attributes.position, b = sheet.geometry.attributes.position;
  for (let i = 0; i < a.count; i++) assert.ok(b.getY(i) > a.getY(i), `vertex ${i}`);
  const far = [...Array(a.count).keys()].find(i => a.getX(i) === -8 && a.getZ(i) === -8); assert.ok(Math.abs(a.getY(far) - hill(-8, -8)) < 1e-5);
});

test('the street picture stays on top of the ground, whatever the two grids are', () => {
  for (const [fine, wide] of [[.3, .5], [.5, .3], [.25, .6]]) {
    const way = climb(line), soil = land(fine), sheet = land(wide, .07), ray = new T.Raycaster(); way.mesh(T, [soil, sheet]);
    let wrong = 0, all = 0;
    for (let x = -7; x < 7; x += .11) for (let z = -7; z < 7; z += .11) { ray.set(new T.Vector3(x, 30, z), new T.Vector3(0, -1, 0)); all++; if (ray.intersectObjects([soil, sheet])[0].object === soil) wrong++; }
    assert.equal(wrong, 0, `grids ${fine} and ${wide}: ${wrong} of ${all} places`);
  }
});

test('things standing beside the path are neither buried nor dug out', () => {
  const way = climb(line), low = (x, z) => { let d = 9; for (let i = 0; i < 2; i++) for (let t = 0; t <= 1; t += .05) d = Math.min(d, Math.hypot(...[0, 2].map(k => line[i][k] + (line[i + 1][k] - line[i][k]) * t - (k ? z : x)))); return d; };
  for (let x = -6; x < 6; x += .5) for (let z = -6; z < 6; z += .5) for (const y of [hill(x, z) - 3, hill(x, z) + 3]) if (low(x, z) > 3) assert.equal(way.land(x, z, y), y, `${x}, ${z}, ${y}`);
});

test('a second path does not bury the one laid before it', () => {
  const first = climb(line), second = climb([[-3.4, hill(-3.4, .4) + 1.2, .4], [.8, hill(.8, -1.8) + 1.2, -1.8]]), soil = land();
  first.mesh(T, soil); second.mesh(T, soil);
  assert.ok(buried(first, soil) < .01, `${buried(first, soil)}`);
});

test('the ground also gives way when its mesh stands somewhere else', () => {
  const way = climb(line), soil = land(); soil.geometry.translate(-3, -1, 2); soil.position.set(3, 1, -2);
  way.mesh(T, soil); assert.equal(buried(way, soil), 0);
});

test('a path laid without the ground says what is missing', () => {
  assert.throws(() => climb(line).mesh(T), /畫地的網格/);
  assert.throws(() => climb(line).mesh(T, land(2)), /格子太粗/);
  assert.throws(() => climb(line).mesh(T, [land().geometry]), /要給網格/);
});

const check = async ground => {
  const way = climb(line), scene = new T.Scene(), soil = land(); soil.name = '山坡'; scene.add(soil, way.mesh(T, ground === 'moved' ? soil : land()));
  const height = (x, z) => Math.max(hill(x, z), way.height(x, z) ?? -9); // the higher one wins, which is how buried treads went unnoticed
  const trip = walk(T, { from: [-6, -5], size: [11, 9], height: ground === 'moved' ? (x, z) => way.height(x, z) ?? way.land(x, z, hill(x, z)) : height, stops: [['下面', -4, 2], ['上面', 3, -3]] });
  const pen = new Proxy({}, { get: () => () => {}, set: () => true }), page = { width: 0, height: 0, getContext: () => pen, toDataURL: () => 'data:' };
  globalThis.document = { createElement: () => page };
  const log = console.log; console.log = () => {};
  try { await trip.film({ renderer: { domElement: { width: 16, height: 9 } }, scene, camera: new T.PerspectiveCamera(), draw: () => {} }); } finally { console.log = log; delete globalThis.document; }
  return trip.say.join('\n');
};
test('the walk reports treads hidden under the ground, even when the feet still find a way', async () => {
  assert.match(await check('left'), /踏面埋在地底下.*「山坡」/);
  assert.doesNotMatch(await check('moved'), /踏面埋在地底下/);
});
