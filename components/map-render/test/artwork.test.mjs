import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LIMITS, validateManifest, selectTiles, unpackHydro, createLOD } from '../src/manifest.mjs';
import { createArtwork } from '../src/artwork.mjs';
import { fakeContext, sha256, until } from './fakes.mjs';

// Synthetic artwork over a 192x192 world: two bases, 64px tile cores, scales 1 and 2.
const reference = { projection: 'toy', revision: 1 };
const map = { reference, viewBox: [0, 0, 192, 192] };
const layout = { bases: [{ kind: 'low', width: 96, height: 96 }, { kind: 'high', width: 192, height: 192 }], scales: [1, 2] };
const limits = { ...DEFAULT_LIMITS, core: 64, gutter: 2 };

function toyArtwork(waterData = { version: 1, reference, rivers: [{ rank: 2, parts: [[[0, 0, 50, 50], [[0, 0], [50, 50]]]] }], lakes: [] }) {
  const files = new Map();
  const image = (key, w, h) => {
    const bytes = Buffer.from(JSON.stringify({ w, h, k: key }));
    files.set(key, bytes);
    return { key, bytes: bytes.length, sha256: sha256(bytes), width: w, height: h, decodedRGBABytes: w * h * 4 };
  };
  const size = limits.core + 2 * limits.gutter;
  const levels = layout.scales.map((scale) => {
    const span = limits.core / scale, n = 192 / span, tiles = [];
    for (let row = 0; row < n; row++) for (let column = 0; column < n; column++) {
      tiles.push({ ...image(`tile-${scale}-${column}-${row}`, size, size), column, row,
        sourceRect: [2, 2, span * scale, span * scale], worldRect: [column * span, row * span, span, span] });
    }
    return { scale, gridSize: [n, n], tiles };
  });
  const water = Buffer.from(JSON.stringify(waterData));
  files.set('water', water);
  const manifest = {
    version: 1, revision: 'toy-1', reference, bounds: [0, 0, 192, 192], tileCorePx: 64, gutterPx: 2,
    globalBases: layout.bases.map(({ kind, width, height }) => ({ ...image('base-' + kind, width, height), kind, worldRect: [0, 0, 192, 192] })),
    levels, hydro: { key: 'water', bytes: water.length, sha256: sha256(water) },
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest));
  files.set('manifest', manifestBytes);
  return { files, manifest, descriptor: { key: 'manifest', sha256: sha256(manifestBytes) } };
}

const clone = (v) => JSON.parse(JSON.stringify(v));

test('validateManifest accepts the toy manifest and rejects broken ones', () => {
  const { manifest } = toyArtwork();
  const ok = validateManifest(manifest, { map, layout, limits });
  assert.deepEqual(ok.levels.map((l) => l.tiles.length), [9, 36]);
  assert.equal(ok.baseDensity, 1);
  const broken = [
    ['map artwork projection', (m) => { m.reference = { projection: 'other' }; }],
    ['map artwork grid', (m) => { m.levels[0].tiles.pop(); }],
    ['map artwork digest', (m) => { m.levels[1].tiles[0].sha256 = 'x'; }],
    ['map artwork tile dimensions', (m) => { m.levels[0].tiles[1].worldRect = [0, 0, 64, 64]; }],
    ['map artwork key collision', (m) => { m.levels[0].tiles[1].key = m.levels[0].tiles[0].key; m.levels[0].tiles[1].sha256 = 'f'.repeat(64); }],
    ['map artwork base dimensions', (m) => { m.globalBases[1].width = 100; }],
  ];
  for (const [message, mutate] of broken) {
    const m = clone(manifest);
    mutate(m);
    assert.throws(() => validateManifest(m, { map, layout, limits }), { message });
  }
  assert.throws(() => validateManifest(manifest, { map, layout, limits: { ...limits, near: 100 } }), { message: 'map artwork capacity' });
});

test('selectTiles keeps the best covering tiles and falls back to coarser levels', () => {
  const manifest = validateManifest(toyArtwork().manifest, { map, layout, limits });
  assert.equal(selectTiles(manifest, [0, 0, 192, 192], 1, limits).tiles.length, 0, 'bases are sharp enough');
  const fine = selectTiles(manifest, [0, 0, 64, 64], 2, limits);
  assert.deepEqual(fine.tiles.map((t) => t.id).sort(), ['2/0/0', '2/0/1', '2/1/0', '2/1/1']);
  // The view touches 16 fine tiles; the best 6 cover under 88%, so the coarse level wins.
  const wide = selectTiles(manifest, [16, 16, 112, 112], 2, limits);
  assert.equal(wide.tiles[0].scale, 1);
  assert.ok(wide.tiles.length <= limits.tiles);
});

test('createLOD switches levels with hysteresis', () => {
  const lod = createLOD([{ enter: 2.2, leave: 1.8 }, { enter: 5.5, leave: 4.5 }]);
  assert.equal(lod(2, undefined), 1);
  assert.equal(lod(2, 0), 0);
  assert.equal(lod(2, 1), 1);
  assert.equal(lod(1.7, 1), 0);
  assert.equal(lod(5, 2), 2);
  assert.equal(lod(4.4, 2), 1);
  assert.equal(lod(6, 0), 2);
});

test('unpackHydro drops out-of-range ranks and checks the projection', () => {
  const water = unpackHydro({ version: 1, reference, lakes: [], rivers: [
    { rank: 1, parts: [[[0, 0, 1, 1], [[0, 0], [1, 1]]]] }, { rank: 9, parts: [[[0, 0, 1, 1], [[0, 0], [1, 1]]]] },
  ] }, reference);
  assert.equal(water.rivers.length, 1);
  assert.equal(water.bytes, 16);
  assert.throws(() => unpackHydro({ version: 1, reference: {}, rivers: [], lakes: [] }, reference));
});

function harness(overrides = {}) {
  const art = toyArtwork(overrides.water);
  const requests = [], closed = [], decodes = [];
  const serve = overrides.serve || ((key) => art.files.get(key));
  const env = {
    crypto: globalThis.crypto, setTimeout, clearTimeout,
    fetch: async (url, { signal }) => {
      const key = url.slice('https://assets.example/'.length);
      requests.push({ key, signal });
      if (overrides.hang?.(key)) return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
      const body = serve(key);
      return body ? new Response(body) : new Response('missing', { status: 404 });
    },
    createImageBitmap: async (blob) => {
      const { w, h, k } = JSON.parse(await blob.text());
      const bitmap = { width: w, height: h, key: k, close() { closed.push(k); } };
      if (overrides.holdDecode?.(k)) return new Promise((resolve) => decodes.push(() => resolve(bitmap)));
      return bitmap;
    },
  };
  const layer = createArtwork({ map, descriptor: art.descriptor, assetUrl: (key) => 'https://assets.example/' + key,
    layout, limits: overrides.limits ?? limits, water: overrides.style, env, settleDelay: 0 });
  return { ...art, layer, requests, closed, decodes };
}

test('artwork loads bases then the selected tiles and paints them', async () => {
  const t = harness();
  t.layer.update({ world: [0, 0, 64, 64], lod: 1 }, 2, 100);
  await until(() => t.layer.getState().cacheTiles === 4 && t.layer.getState().waterBytes > 0);
  const ctx = fakeContext();
  assert.equal(t.layer.paint(ctx), true);
  assert.equal(ctx.count('drawImage'), 5, 'one base plus four tiles');
  assert.equal(t.layer.getState().settled, true);
  assert.equal(t.layer.getState().base, 'high');
  assert.deepEqual(t.requests.slice(0, 3).map((r) => r.key), ['manifest', 'base-low', 'base-high']);
});

test('a tampered tile is rejected and the rest still load', async () => {
  const original = toyArtwork().files;
  const t = harness({ serve: (key) => (key === 'tile-2-0-0' ? Buffer.from(original.get(key).toString().replace('tile', 'tilX')) : original.get(key)) });
  t.layer.update({ world: [0, 0, 64, 64], lod: 0 }, 2, 100);
  await until(() => t.layer.getState().failedAssets === 1 && t.layer.getState().cacheTiles === 3);
  assert.equal(t.layer.getState().errorReason, 'map artwork hash');
  assert.equal(t.layer.getState().lastError, 'tile');
});

test('a tampered manifest leaves the artwork unavailable', async () => {
  const t = harness({ serve: (key) => (key === 'manifest' ? Buffer.from('{}') : undefined) });
  t.layer.update({ world: [0, 0, 64, 64], lod: 0 }, 2, 100);
  await until(() => t.layer.getState().status === 'unavailable');
  assert.equal(t.layer.getState().errorReason, 'map artwork hash');
  assert.equal(t.layer.paint(fakeContext()), false);
});

test('a decode that finishes after the plan moved on is closed', async () => {
  const t = harness({ holdDecode: (key) => key === 'tile-2-0-0' });
  t.layer.update({ world: [0, 0, 64, 64], lod: 0 }, 2, 100);
  await until(() => t.decodes.length === 1);
  t.layer.update({ world: [128, 128, 192, 192], lod: 0 }, 2, 100);
  t.decodes[0]();
  await until(() => t.layer.getState().lateDecodesClosed === 1);
  assert.ok(t.closed.includes('tile-2-0-0'));
  await until(() => t.layer.getState().cacheTiles === 4);
  assert.ok(t.layer.getState().cancelledRequests >= 1);
});

test('dispose aborts the request in flight and closes every bitmap', async () => {
  const t = harness({ hang: (key) => key.startsWith('tile-2') });
  t.layer.update({ world: [0, 0, 64, 64], lod: 0 }, 2, 100);
  await until(() => t.requests.some((r) => r.key.startsWith('tile-2')));
  t.layer.dispose();
  assert.equal(t.requests.at(-1).signal.aborted, true);
  assert.deepEqual(t.closed.sort(), ['base-high', 'base-low']);
  assert.equal(t.layer.getState().status, 'disposed');
});

test('partial limits keep the defaults for the rest', async () => {
  const t = harness({ limits: { core: 64, gutter: 2 } });
  t.layer.update({ world: [0, 0, 64, 64], lod: 0 }, 2, 100);
  await until(() => t.layer.getState().cacheTiles === 4);
});

test('water draws rank groups by level of detail', async () => {
  const river = (rank, major = false) => ({ rank, major, parts: [[[0, 0, 50, 50], [[0, 0], [50, 50]]]] });
  const water = { version: 1, reference, rivers: [river(2), river(6), river(6, true)], lakes: [] };
  const style = (promoteMajor) => ({ lake: '#000', lodRank: [-1, 4, 7], promoteMajor, rivers: [
    { maxRank: 4, stroke: '#111', width: [1, 2] }, { maxRank: 7, stroke: '#222', width: [0.5, 0.5] }] });
  const draw = async (promoteMajor, lod) => {
    const t = harness({ water, style: style(promoteMajor) });
    t.layer.update({ world: [0, 0, 192, 192], lod: 2 }, 1, 100);
    await until(() => t.layer.getState().waterBytes > 0); // bases load before water
    t.layer.update({ world: [0, 0, 192, 192], lod }, 1, 100);
    const ctx = fakeContext();
    t.layer.paintWater(ctx, 1);
    t.layer.dispose();
    return { lines: ctx.count('moveTo'), strokes: ctx.count('stroke') };
  };
  assert.deepEqual(await draw(false, 0), { lines: 0, strokes: 0 });
  assert.deepEqual(await draw(false, 1), { lines: 1, strokes: 1 });
  assert.deepEqual(await draw(false, 2), { lines: 3, strokes: 2 });
  assert.deepEqual(await draw(true, 1), { lines: 2, strokes: 1 });
});
