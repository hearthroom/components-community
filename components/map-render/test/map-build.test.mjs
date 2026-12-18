// Tests for the offline tools in tools/map-build. The mapping libraries are
// replaced with stubs; these cover the tools' own checks and control flow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { geometryContains } from '../../../tools/map-build/geometry.mjs';
import { projectTopology, projectProtected } from '../../../tools/map-build/projection.mjs';
import { buildArtBundle } from '../../../tools/map-build/art-bundle.mjs';
import { sha256 } from './fakes.mjs';
import { validateManifest } from '../src/manifest.mjs';

const square = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]];

test('geometryContains respects holes and multipolygon parts', () => {
  const donut = { type: 'Polygon', coordinates: [square(0, 0, 10), square(4, 4, 2)] };
  assert.equal(geometryContains(donut, [1, 1]), true);
  assert.equal(geometryContains(donut, [5, 5]), false);
  const pair = { type: 'MultiPolygon', coordinates: [[square(0, 0, 1)], [square(5, 5, 1)]] };
  assert.equal(geometryContains(pair, [5.5, 5.5]), true);
  assert.equal(geometryContains(null, [0, 0]), false);
});

// Toy topology of two invented regions; the stubs read geometry and area directly.
function toyTopology() {
  return JSON.stringify({ type: 'Topology', arcs: [], objects: { land: { type: 'GeometryCollection', geometries: [
    { type: 'Polygon', arcs: [[0]], properties: { code: 'north' }, geometry: { type: 'Polygon', coordinates: [square(0, 0, 10)] } },
    { type: 'MultiPolygon', arcs: [[[1]], [[2]]], properties: { code: 'south' },
      geometry: { type: 'MultiPolygon', coordinates: [[square(0, 20, 10)], [square(30, 20, 2)]] } },
  ] } } });
}
const feature = (t, object) => ({ features: object.geometries.map((g) => ({ properties: g.properties, geometry: g.geometry })) });
const geoPath = () => ({ area: (f) => (f.geometry ? 1 : 0) });

// A mapshaper stand-in: the first projection drops `south`, later ones keep everything.
function stubMapshaper({ movePointsTo = null } = {}) {
  const commands = [], inputs = [];
  return {
    commands, inputs,
    async applyCommands(command, files) {
      commands.push(command);
      const [name, body] = Object.entries(files)[0];
      inputs.push(JSON.parse(body));
      if (name === 'points.json') {
        const points = JSON.parse(body);
        if (movePointsTo) for (const f of points.features) f.geometry.coordinates = movePointsTo;
        return { 'out.json': JSON.stringify(points) };
      }
      const t = JSON.parse(toyTopology());
      if (commands.length === 1) t.objects.land.geometries[1].geometry = null;
      return { 'projected.json': JSON.stringify(t) };
    },
  };
}

test('projectTopology builds the command from validated caller options', async () => {
  const mapshaper = stubMapshaper();
  await projectTopology(toyTopology(), { mapshaper, proj: '+proj=eqearth', clip: [-10, -5, 10, 5], simplify: 0.018 });
  assert.match(mapshaper.commands[0], /-simplify 1\.8% weighted keep-shapes -clip bbox=-10,-5,10,5 -proj \+proj=eqearth -o projected\.json/);
  for (const bad of [{ proj: '+proj=x -o /tmp/out.json' }, { proj: 'eqearth' }, { proj: '+proj=x', clip: [1, 1, 0, 0] },
    { proj: '+proj=x', simplify: 2 }, { proj: '+proj=x', idField: 'a b' }]) {
    await assert.rejects(projectTopology(toyTopology(), { mapshaper, ...bad }));
  }
});

test('a region that collapses is re-projected unsimplified', async () => {
  const mapshaper = stubMapshaper();
  const result = await projectProtected(toyTopology(), { mapshaper, feature, geoPath, proj: '+proj=eqearth', idField: 'code' });
  assert.deepEqual(result.repaired, ['south']);
  assert.equal(mapshaper.commands.length, 2);
  assert.match(mapshaper.commands[1], /-dissolve code/);
  const flags = mapshaper.inputs[1].objects.land.geometries.map((g) => [g.properties.code, g.properties.map_build_keep]);
  assert.deepEqual(flags, [['north', false], ['south', true], ['south', true]]);
});

test('anchors protect exactly one component and must keep their region', async () => {
  const mapshaper = stubMapshaper();
  const anchors = [{ region: 'south', point: [31, 21], label: 'islet' }];
  const result = await projectProtected(toyTopology(), { mapshaper, feature, geoPath, proj: '+proj=eqearth', idField: 'code', anchors });
  assert.deepEqual(result.preservedComponents, ['south:1']);
  await assert.rejects(projectProtected(toyTopology(), { mapshaper: stubMapshaper(), feature, geoPath, proj: '+proj=eqearth', idField: 'code',
    anchors: [{ region: 'south', point: [50, 50], label: 'nowhere' }] }), /must hit one source component: nowhere/);
  await assert.rejects(projectProtected(toyTopology(), { mapshaper: stubMapshaper(), feature, geoPath, proj: '+proj=eqearth', idField: 'code',
    anchors: [{ region: 'east', point: [1, 1] }] }), /unknown region: east/);
  await assert.rejects(projectProtected(toyTopology(), { mapshaper: stubMapshaper({ movePointsTo: [1, 1] }), feature, geoPath,
    proj: '+proj=eqearth', idField: 'code', anchors }), /anchor changed region: islet -> north/);
});

// A toy artwork source: one base, a 1x1 tile level, attribution text.
async function toySource(dir, waterReference = { projection: 'toy' }) {
  const files = {};
  const put = async (path, data) => {
    await mkdir(join(dir, path, '..'), { recursive: true });
    await writeFile(join(dir, path), data);
    files[path] = sha256(Buffer.from(data));
    return Buffer.byteLength(data);
  };
  const bytes = await put('img/base.webp', 'base-image');
  const tileBytes = await put('img/tile.webp', 'tile-image');
  await put('ATTRIBUTION.md', 'Synthetic test art.\n');
  const waterBytes = await put('water.json', JSON.stringify({ version: 1, reference: waterReference, rivers: [], lakes: [] }));
  const manifest = {
    version: 1, revision: 'toy-1', reference: { projection: 'toy' }, bounds: [0, 0, 64, 64], tileCorePx: 64, gutterPx: 2,
    globalBases: [{ kind: 'low', path: 'img/base.webp', bytes, width: 64, height: 64, decodedRGBABytes: 64 * 64 * 4, worldRect: [0, 0, 64, 64] }],
    levels: [{ scale: 1, gridSize: [1, 1], tiles: [{ path: 'img/tile.webp', bytes: tileBytes, column: 0, row: 0, width: 68, height: 68,
      decodedRGBABytes: 68 * 68 * 4, sourceRect: [2, 2, 64, 64], worldRect: [0, 0, 64, 64] }] }],
    hydro: { path: 'water.json', bytes: waterBytes },
    attribution: 'ATTRIBUTION.md',
  };
  await put('manifest.json', JSON.stringify(manifest));
  await writeFile(join(dir, 'source-receipt.json'), JSON.stringify({ formatVersion: 1, revision: 'toy-1', files }));
  return { files, manifest };
}
const bundleOptions = (root, out) => ({ sourceRoot: root, destination: out, reference: { projection: 'toy' }, viewBox: [0, 0, 64, 64],
  layout: { bases: [{ kind: 'low' }], scales: [1] }, limits: { core: 64, gutter: 2 }, prefix: 'toy' });

test('buildArtBundle writes content-hashed files and a manifest that refers to them by key', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'map-build-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, 'src'), out = join(dir, 'out');
  await toySource(root);
  const result = await buildArtBundle(bundleOptions(root, out));
  const written = (await readdir(out)).sort();
  assert.deepEqual(written, [...result.assetNames].sort());
  assert.match(result.name, /^toy-manifest\.[a-f0-9]{16}\.json$/);
  const manifest = JSON.parse(await readFile(join(out, result.name), 'utf8'));
  assert.equal(sha256(await readFile(join(out, result.name))), result.sha256);
  const base = manifest.globalBases[0];
  assert.equal(base.path, undefined);
  assert.equal(base.key, 'toy-file.' + sha256(Buffer.from('base-image')).slice(0, 16) + '.webp');
  const note = JSON.parse(await readFile(join(out, manifest.attribution), 'utf8'));
  assert.equal(note.content, 'Synthetic test art.\n');
  assert.match(manifest.attribution, /\.json$/);
});

test('buildArtBundle refuses tampered, escaping or misdirected input', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'map-build-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, 'src'), out = join(dir, 'out');
  await toySource(root);

  await writeFile(join(root, 'img/tile.webp'), 'tile-imagX');
  await assert.rejects(buildArtBundle(bundleOptions(root, out)), /does not match the receipt: img\/tile\.webp/);
  await writeFile(join(root, 'img/tile.webp'), 'tile-image');

  const { manifest, files } = await toySource(root);
  const rewrite = async (path) => {
    manifest.levels[0].tiles[0].path = path;
    const body = JSON.stringify(manifest);
    await writeFile(join(root, 'manifest.json'), body);
    files['manifest.json'] = sha256(Buffer.from(body));
    await writeFile(join(root, 'source-receipt.json'), JSON.stringify({ formatVersion: 1, revision: 'toy-1', files }));
  };
  await rewrite('img/../../secret.webp');
  await assert.rejects(buildArtBundle(bundleOptions(root, out)), /invalid source path/);

  await writeFile(join(dir, 'outside.webp'), 'tile-image');
  await symlink(join(dir, 'outside.webp'), join(root, 'img/link.webp'));
  await rewrite('img/link.webp');
  await assert.rejects(buildArtBundle(bundleOptions(root, out)), /leaves the source folder/);

  await rewrite('img/tile.webp');
  await symlink(join(dir, 'elsewhere'), join(dir, 'out-link'));
  await mkdir(join(dir, 'elsewhere'));
  await assert.rejects(buildArtBundle(bundleOptions(root, join(dir, 'out-link'))), /not a plain directory/);

  await assert.rejects(buildArtBundle({ ...bundleOptions(root, out), viewBox: [0, 0, 128, 64] }), /does not match the map/);
});

test('a bundled manifest passes the runtime validation', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'map-build-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await toySource(join(dir, 'src'));
  const { manifest } = await buildArtBundle(bundleOptions(join(dir, 'src'), join(dir, 'out')));
  const checked = validateManifest(manifest, { map: { reference: { projection: 'toy' }, viewBox: [0, 0, 64, 64] },
    layout: { bases: [{ kind: 'low', width: 64, height: 64 }], scales: [1] }, limits: { core: 64, gutter: 2 } });
  assert.equal(checked.levels[0].tiles[0].key, manifest.levels[0].tiles[0].key);
  assert.match(checked.hydro.key, /^toy-file\.[a-f0-9]{16}\.json$/);

  await toySource(join(dir, 'other'), { projection: 'other' });
  await assert.rejects(buildArtBundle(bundleOptions(join(dir, 'other'), join(dir, 'out2'))), /water layer projection/);
});
