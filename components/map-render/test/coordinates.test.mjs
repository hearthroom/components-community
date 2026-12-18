import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoordinateTransform } from '../src/coordinates.mjs';

// Stand-in for the mproj API: a plate carree projection with K metres per
// degree, transforming the point array in place as the real engine does.
const K = 1000;
const proj = {
  pj_init: (def) => ({ geographic: def.includes('+proj=longlat') }),
  pj_transform_point(src, dst, xy) {
    const f = src.geographic && !dst.geographic ? K : !src.geographic && dst.geographic ? 1 / K : 1;
    xy[0] *= f;
    xy[1] *= f;
  },
};
const metadata = { proj4: '+proj=eqc +datum=WGS84', scale: 0.01, translate: [500, 300], flipY: true };

test('project applies the recorded affine with a flipped Y axis', () => {
  const t = createCoordinateTransform(metadata, { proj });
  assert.deepEqual(t.project([0, 0]), [500, 300]);
  assert.deepEqual(t.project([10, 20]), [600, 100]);
  assert.deepEqual(t.project([-10, -20]), [400, 500]);
});

test('unproject inverts project', () => {
  const t = createCoordinateTransform(metadata, { proj });
  for (const p of [[0, 0], [12.5, -33.25], [-179, 89]]) {
    const back = t.unproject(t.project(p));
    assert.ok(Math.abs(back[0] - p[0]) < 1e-9 && Math.abs(back[1] - p[1]) < 1e-9, String(back));
  }
});

test('inputs are copied, not mutated', () => {
  const t = createCoordinateTransform(metadata, { proj });
  const input = [10, 20];
  t.project(input);
  assert.deepEqual(input, [10, 20]);
});

test('invalid metadata, missing engine and bad coordinates throw', () => {
  for (const bad of [{ ...metadata, scale: 0 }, { ...metadata, proj4: null }, { ...metadata, translate: [1] }, { ...metadata, flipY: false }, null]) {
    assert.throws(() => createCoordinateTransform(bad, { proj }), /metadata/);
  }
  assert.throws(() => createCoordinateTransform(metadata), /engine/);
  const t = createCoordinateTransform(metadata, { proj });
  assert.throws(() => t.project([181, 0]), /geographic/);
  assert.throws(() => t.project([0, 91]), /geographic/);
  assert.throws(() => t.project([0]), /coordinate/);
  assert.throws(() => t.unproject([0, NaN]), /coordinate/);
});
