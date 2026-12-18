import test from 'node:test';
import assert from 'node:assert/strict';
import { regionContains, ringsOf, crossesBox } from '../src/geometry.mjs';
import { createLabelLayout, createTextMeasure } from '../src/labels.mjs';
import { createBoundaries } from '../src/boundaries.mjs';
import { FakePath, toyMap } from './fakes.mjs';

const ring = (x, y, w, h, reverse = false) => {
  const pts = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  if (reverse) pts.reverse();
  return 'M' + pts.map((p) => p.join(',')).join('L') + 'Z';
};

test('a hole wound against the outer ring is excluded from the region', () => {
  const donut = { id: 'donut', path: ring(0, 0, 100, 100) + ring(40, 40, 20, 20, true) };
  assert.deepEqual(ringsOf(donut).map((r) => r.sign), [1, -1]);
  assert.equal(regionContains(donut, 10, 10), true);
  assert.equal(regionContains(donut, 50, 50), false);
  assert.equal(regionContains(donut, 150, 50), false);
});

test('crossesBox reserves the halo margin around a box', () => {
  const box = { x: 10, y: 10, right: 20, bottom: 20 };
  assert.equal(crossesBox({ x: 0, y: 0, right: 30, bottom: 30 }, box), true);
  assert.equal(crossesBox({ x: 0, y: 9, right: 30, bottom: 9 }, box), true); // within 1.5px
  assert.equal(crossesBox({ x: 0, y: 5, right: 30, bottom: 5 }, box), false);
});

const measure = (size) => ({ size, left: size * 1.5, right: size * 1.5, ascent: size / 2, descent: size / 2, width: size * 3, height: size });
const frame = { x: 0, y: 0, right: 300, bottom: 300 };
const identity = (p) => p;

test('groups are prepared focus first, then by visible area', () => {
  const { regions } = toyMap();
  const layout = createLabelLayout();
  const groupOf = (id) => (['r0', 'r3', 'r6'].includes(id) ? 'west' : 'east');
  const groups = layout.prepare(regions, groupOf, 'west', identity, frame);
  assert.deepEqual(groups.map((g) => [g.id, g.area]), [['west', 30000], ['east', 60000]]);
  const plain = layout.prepare(regions, groupOf, null, identity, frame);
  assert.deepEqual(plain.map((g) => g.id), ['east', 'west']);
});

test('a label sits inside its own land and avoids obstacles', () => {
  const { regions } = toyMap();
  const layout = createLabelLayout();
  const groups = layout.prepare(regions, (id) => (['r0', 'r3', 'r6'].includes(id) ? 'west' : 'east'), null, identity, frame);
  const west = groups.find((g) => g.id === 'west');
  const free = layout.place(west, [16, 12], { measure, frame, others: groups });
  assert.equal(free.kind, 'inside');
  assert.ok(free.box.x >= 0 && free.box.right <= 100, 'stays on the west column');

  // Block the middle of the column; the label moves but stays on land.
  const blocker = { x: 0, y: 100, right: 100, bottom: 200 };
  const moved = layout.place(west, [16, 12], { measure, frame, others: groups, boxes: [blocker] });
  assert.equal(moved.kind, 'inside');
  assert.ok(moved.box.bottom <= 100 || moved.box.y >= 200);
});

test('preferred regions are tried before the whole group', () => {
  const { regions } = toyMap();
  const layout = createLabelLayout();
  const [all] = layout.prepare(regions, () => 'all', null, identity, frame);
  all.preferred = [new Set(['r8'])];
  const result = layout.place(all, [16], { measure, frame, others: [all] });
  assert.equal(result.preferred, true);
  assert.ok(result.x > 200 && result.y > 200);
});

test('a group too small for a label is skipped unless it has focus', () => {
  const tiny = [{ id: 't', path: ring(10, 10, 6, 6) }];
  const layout = createLabelLayout();
  const [group] = layout.prepare(tiny, () => 'tiny', null, identity, frame);
  assert.equal(layout.place(group, [12], { measure, frame }).reason, 'visible-land-too-small');
  const focused = layout.place(group, [12], { measure, frame, focus: true });
  assert.notEqual(focused.reason, 'visible-land-too-small');
});

test('leader lines that cross or nearly touch overlap', () => {
  const { leadersOverlap } = createLabelLayout();
  assert.equal(leadersOverlap({ x: 0, y: 0, right: 10, bottom: 10 }, { x: 0, y: 10, right: 10, bottom: 0 }), true);
  assert.equal(leadersOverlap({ x: 0, y: 0, right: 10, bottom: 0 }, { x: 0, y: 3, right: 10, bottom: 3 }), true);
  assert.equal(leadersOverlap({ x: 0, y: 0, right: 10, bottom: 0 }, { x: 0, y: 20, right: 10, bottom: 20 }), false);
});

function boundaryIndex(map = toyMap(), adjacency = map.adjacency) {
  const index = createBoundaries({ adjacency, Path: FakePath });
  for (const region of map.regions) index.add(region);
  index.seal();
  return index;
}
const edges = (outline, id) => outline.outline(id).reduce((sum, part) => sum + part.edgeCount, 0);

test('shared edges flip between internal and external as grouping changes', () => {
  const index = boundaryIndex();
  const one = index.update(() => 'A');
  assert.equal(edges(one, 'r4'), 0, 'centre is fully internal');
  assert.equal(edges(one, 'r0'), 2, 'corner keeps its two outer edges');

  const split = index.update((id) => (id === 'r4' ? 'B' : 'A'));
  assert.equal(edges(split, 'r4'), 4);
  assert.deepEqual(split.outline('r4')[0].path.ops.at(-1), ['Z'], 'a fully external ring closes');
  assert.equal(edges(split, 'r1'), 2, 'top edge plus the edge facing the centre');
  assert.equal(index.update((id) => (id === 'r4' ? 'B' : 'A')), split, 'same grouping reuses the cache');
});

test('edges on the crop frame are not outlined', () => {
  const index = boundaryIndex();
  assert.equal(edges(index.update(() => 'A', [0, 0, 300, 300]), 'r0'), 0);
});

test('sealing pairs slightly misaligned edges only between declared neighbours', () => {
  const regions = [
    { id: 'p', path: 'M0,0L100,0L100,100L0,100Z' },
    { id: 'q', path: 'M100.01,0L200,0L200,100L100.01,100Z' },
  ];
  const sealed = boundaryIndex({ regions }, { p: ['q'], q: ['p'] }).update(() => 'A');
  assert.equal(edges(sealed, 'p'), 3);
  const loose = boundaryIndex({ regions }, {}).update(() => 'A');
  assert.equal(edges(loose, 'p'), 4);
});

test('text measurement pads the ink box and caches per font and text', () => {
  let calls = 0;
  const ctx = { font: '', measureText(text) {
    calls++;
    return { actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * 5, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 3 };
  } };
  const measure = createTextMeasure(ctx, (size) => `700 ${size}px serif`);
  assert.deepEqual(measure('Alpha', 12), { size: 12, left: 2, right: 27, ascent: 9, descent: 5, width: 29, height: 14 });
  measure('Alpha', 12);
  measure('Alpha', 14);
  assert.equal(calls, 2);
  assert.equal(ctx.font, '700 14px serif');
});
