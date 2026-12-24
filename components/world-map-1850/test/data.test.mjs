import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { LANGUAGES } from '../src/index.mjs';
import { TERRAIN_SHA256 } from '../src/terrain-hash.mjs';
import { data, files, json, root } from './helpers.mjs';

const { map, era, names } = data;
const ids = new Set(map.regions.map((region) => region.id)), powers = new Map(era.powers.map((power) => [power.id, power]));

test('every region has an owner, and every owner is a listed power', () => {
  assert.equal(ids.size, 255);
  assert.deepEqual(new Set(Object.keys(era.owners)), ids);
  for (const [region, owner] of Object.entries(era.owners)) assert.ok(powers.has(owner), `${region}: ${owner}`);
  for (const [region, owner] of Object.entries(era.dependencies)) assert.equal(era.owners[region], owner);
});

test('neighbours are mutual, and no pair is both a land and a sea link', () => {
  for (const kind of ['land', 'sea']) for (const [id, near] of Object.entries(map[kind])) for (const other of near) {
    assert.ok(ids.has(id) && ids.has(other), `${id} ${other}`);
    assert.ok(map[kind][other].includes(id), `${kind}: ${id} -> ${other} has no way back`);
    if (kind === 'sea') assert.ok(!map.land[id]?.includes(other), `${id} ${other}`);
  }
});

test('capitals, cities and overlords all exist', () => {
  const cities = new Set(map.cities.map((city) => city.id));
  assert.equal(cities.size, 363);
  for (const city of map.cities) assert.ok(ids.has(city.region), city.id);
  for (const power of era.powers) {
    if (power.capital) assert.ok(cities.has(power.capital), power.id);
    assert.equal(!!power.relation, !!power.suzerain, power.id);
    if (power.suzerain) assert.ok(powers.has(power.suzerain), power.id);
    assert.match(power.color, /^#[0-9a-f]{6}$/i);
  }
});

test('powers that share a border can be told apart', () => {
  // Distance between the colours as painted over the terrain (CIE94).
  const lab = (hex) => {
    const rgb = [1, 3, 5].map((i, n) => [233, 223, 200][n] / 255 * (0.38 + 0.62 * parseInt(hex.slice(i, i + 2), 16) / 255)).map((v) => v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92);
    const [x, y, z] = [[0.4124, 0.3576, 0.1805, 0.9505], [0.2126, 0.7152, 0.0722, 1], [0.0193, 0.1192, 0.9505, 1.089]].map(([r, g, b, white]) => Math.cbrt((r * rgb[0] + g * rgb[1] + b * rgb[2]) / white));
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const apart = (one, two) => {
    const [a, b] = [lab(one), lab(two)], c = Math.hypot(a[1], a[2]), dc = c - Math.hypot(b[1], b[2]);
    return Math.hypot(a[0] - b[0], dc / (1 + 0.045 * c), Math.sqrt(Math.max(0, (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 - dc ** 2)) / (1 + 0.015 * c));
  };
  const painted = (region) => { const power = powers.get(era.owners[region]); return power.relation === 'dependency' ? powers.get(power.suzerain) : power; };
  for (const [id, near] of Object.entries(map.land)) for (const other of near) {
    const [a, b] = [painted(id), painted(other)];
    if (a !== b) assert.ok(apart(a.color, b.color) >= 10, `${a.id} ${a.color} / ${b.id} ${b.color}`);
  }
  assert.ok(apart(powers.get('qing').color, powers.get('spain').color) >= 10, 'China and the Philippines share the screen');
});

test('every name exists in all five languages', () => {
  for (const lang of LANGUAGES) {
    for (const id of ids) assert.ok(names[lang].regions[id]?.trim(), `${lang} region ${id}`);
    for (const city of map.cities) assert.ok(names[lang].cities[city.id]?.trim(), `${lang} city ${city.id}`);
    for (const power of era.powers) assert.ok(power.name[lang]?.trim(), `${lang} power ${power.id}`);
  }
});

test('only the powers file knows the year', () => {
  assert.equal(era.year, 1850);
  assert.ok(!('year' in map) && !('owners' in map) && !('powers' in map));
});

test('the terrain list matches the files that ship', () => {
  const bytes = fs.readFileSync(path.join(root, 'terrain/terrain.json')), terrain = JSON.parse(bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), TERRAIN_SHA256);
  assert.deepEqual(terrain.reference, map.reference);
  const listed = [];
  (function walk(node) { if (node && typeof node === 'object') { if (typeof node.key === 'string') listed.push(node); Object.values(node).forEach(walk); } })(terrain);
  assert.ok(listed.length > 200);
  for (const { key, sha256 } of listed) assert.equal(createHash('sha256').update(fs.readFileSync(path.join(root, key))).digest('hex'), sha256, key);
  assert.deepEqual(json('terrain/water.json').reference, map.reference);
});

test('nothing that ships mentions where the data was prepared', () => {
  for (const file of files().filter((name) => !name.startsWith('test/') && /\.(mjs|json|md)$/.test(name))) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    assert.doesNotMatch(text, /_tmp|\/Users\/|docs\/|"(evidence|audit|receipt|bake\w*)"/, file);
  }
});
