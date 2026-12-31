import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { placeCallout } from '../src/place-callout.mjs';
import * as entry from '../src/index.mjs';

const bounds = { x: 0, y: 0, width: 400, height: 300 };

test('placeCallout is standalone, DOM-free and also exported from index', () => {
  assert.equal(entry.placeCallout, placeCallout);
  const src = readFileSync(new URL('../src/place-callout.mjs', import.meta.url), 'utf8');
  assert.equal(/\bimport\b/.test(src), false, 'standalone module must have zero imports');
  for (const word of ['document', 'window', 'HTMLElement', 'createElement', 'innerText', 'textContent']) {
    assert.equal(src.includes(word), false, `standalone module must not touch ${word}`);
  }
});

test('places above when the top side fits', () => {
  const result = placeCallout({
    bounds,
    anchor: { x: 200, y: 150 },
    size: { width: 100, height: 40 },
  });
  assert.deepEqual(result, {
    ok: true,
    side: 'top',
    box: { x: 150, y: 102, width: 100, height: 40 },
    from: { x: 200, y: 150 },
    tail: { x: 200, y: 142 },
  });
});

test('falls to below when above does not fit, then to a side when both vertical sides fail', () => {
  const below = placeCallout({
    bounds,
    anchor: { x: 200, y: 30 },
    size: { width: 100, height: 40 },
  });
  assert.equal(below.ok, true);
  assert.equal(below.side, 'bottom');
  assert.deepEqual(below.box, { x: 150, y: 38, width: 100, height: 40 });
  assert.deepEqual(below.tail, { x: 200, y: 38 });

  const short = { x: 0, y: 0, width: 400, height: 70 };
  const side = placeCallout({
    bounds: short,
    anchor: { x: 200, y: 30 },
    size: { width: 80, height: 40 },
  });
  assert.equal(side.ok, true);
  assert.equal(side.side, 'left');
  assert.deepEqual(side.box, { x: 112, y: 10, width: 80, height: 40 });
  assert.deepEqual(side.tail, { x: 192, y: 30 });

  const customOrder = placeCallout({
    bounds: short,
    anchor: { x: 200, y: 30 },
    size: { width: 80, height: 40 },
    order: ['right', 'left'],
  });
  assert.equal(customOrder.side, 'right');
  assert.deepEqual(customOrder.box, { x: 208, y: 10, width: 80, height: 40 });
});

test('clamps the box inward when it touches the screen edge', () => {
  const left = placeCallout({
    bounds,
    anchor: { x: 10, y: 150 },
    size: { width: 100, height: 40 },
  });
  assert.equal(left.ok, true);
  assert.deepEqual(left.box, { x: 0, y: 102, width: 100, height: 40 });
  assert.deepEqual(left.tail, { x: 10, y: 142 });

  const right = placeCallout({
    bounds,
    anchor: { x: 395, y: 150 },
    size: { width: 100, height: 40 },
  });
  assert.equal(right.ok, true);
  assert.deepEqual(right.box, { x: 300, y: 102, width: 100, height: 40 });
  assert.deepEqual(right.tail, { x: 395, y: 142 });

  const top = placeCallout({
    bounds,
    anchor: { x: 200, y: 20 },
    size: { width: 60, height: 60 },
    order: ['left'],
  });
  assert.equal(top.ok, true);
  assert.deepEqual(top.box, { x: 132, y: 0, width: 60, height: 60 });
  assert.deepEqual(top.tail, { x: 192, y: 20 });
});

test('avoids keep-out rects, already placed boxes and tail collisions', () => {
  const face = { x: 140, y: 90, width: 120, height: 40 };
  const blockedTop = placeCallout({
    bounds,
    anchor: { x: 200, y: 150 },
    size: { width: 100, height: 40 },
    avoid: [face],
  });
  assert.equal(blockedTop.ok, true);
  assert.equal(blockedTop.side, 'bottom');
  assert.deepEqual(blockedTop.box, { x: 150, y: 158, width: 100, height: 40 });

  // Covers the lower part of the bottom candidate without touching the side candidates.
  const occupied = [{ x: 150, y: 170, width: 100, height: 28 }];
  const next = placeCallout({
    bounds,
    anchor: { x: 200, y: 150 },
    size: { width: 100, height: 40 },
    avoid: [face],
    placed: occupied,
  });
  assert.equal(next.ok, true);
  assert.equal(next.side, 'left');
  assert.deepEqual(next.box, { x: 92, y: 130, width: 100, height: 40 });
  assert.deepEqual(next.tail, { x: 192, y: 150 });

  // The keep-out sits in the 8px gap above the anchor: the top box itself clears it,
  // but the tail crosses it, so the top side is rejected.
  const tailBlocker = { x: 196, y: 142, width: 8, height: 4 };
  const tailRejected = placeCallout({
    bounds,
    anchor: { x: 200, y: 150 },
    size: { width: 100, height: 40 },
    avoid: [tailBlocker],
  });
  assert.equal(tailRejected.ok, true);
  assert.equal(tailRejected.side, 'bottom');
});

test('does not point at an off-screen or missing anchor', () => {
  for (const anchor of [
    { x: -20, y: 150 },
    { x: 500, y: 150 },
    { x: 200, y: 420 },
    null,
  ]) {
    const result = placeCallout({
      bounds,
      anchor,
      size: { width: 100, height: 40 },
    });
    assert.equal(result.ok, true);
    assert.equal(result.tail, null);
    assert.ok(result.box.x >= bounds.x && result.box.y >= bounds.y);
    assert.ok(result.box.x + result.box.width <= bounds.x + bounds.width);
    assert.ok(result.box.y + result.box.height <= bounds.y + bounds.height);
  }

  const edge = placeCallout({
    bounds,
    anchor: { x: 400, y: 150 },
    size: { width: 100, height: 40 },
  });
  assert.equal(edge.ok, true);
  assert.deepEqual(edge.tail, { x: 400, y: 142 }, 'an anchor on the boundary is still visible');
});

test('returns no solution and the usable bounds when every side collides or the box cannot fit', () => {
  const blocked = placeCallout({
    bounds,
    anchor: { x: 200, y: 150 },
    size: { width: 100, height: 40 },
    avoid: [{ ...bounds }],
  });
  assert.deepEqual(blocked, {
    ok: false,
    side: null,
    box: null,
    from: null,
    tail: null,
    bounds: { ...bounds },
  });

  const tooBig = placeCallout({
    bounds,
    anchor: { x: 200, y: 150 },
    size: { width: 500, height: 40 },
  });
  assert.equal(tooBig.ok, false);
  assert.deepEqual(tooBig.bounds, bounds);
});

test('is deterministic and never mutates its inputs', () => {
  const input = {
    bounds: { ...bounds },
    anchor: { x: 200, y: 150 },
    size: { width: 100, height: 40 },
    avoid: [{ x: 140, y: 90, width: 120, height: 40 }],
    placed: [{ x: 150, y: 158, width: 100, height: 40 }],
    order: ['top', 'bottom', 'left', 'right'],
  };
  const snapshot = structuredClone(input);
  const first = placeCallout(input);
  const second = placeCallout(input);
  assert.deepEqual(first, second);
  assert.deepEqual(input, snapshot);
});

test('rejects malformed inputs with clear errors', () => {
  assert.throws(() => placeCallout(), /placeCallout needs bounds/);
  assert.throws(() => placeCallout({ bounds, anchor: null }), /placeCallout needs size/);
  assert.throws(() => placeCallout({
    bounds, anchor: null, size: { width: 10, height: 10 }, order: ['middle'],
  }), /placeCallout needs order/);
  assert.throws(() => placeCallout({
    bounds, anchor: null, size: { width: 10, height: 10 }, avoid: {},
  }), /placeCallout needs avoid/);
});

test('a point result also says where the tail starts', () => {
  const size = { width: 100, height: 40 };
  assert.deepEqual(placeCallout({ bounds, anchor: { x: 200, y: 150 }, size }).from, { x: 200, y: 150 });
  assert.equal(placeCallout({ bounds, anchor: null, size }).from, null);
  assert.equal(placeCallout({ bounds, anchor: { x: -20, y: 150 }, size }).from, null);
  assert.equal(placeCallout({ bounds, anchor: { x: 200, y: 150 }, size, avoid: [{ ...bounds }] }).from, null);
});

test('one face can be both the anchor and a keep-out: above, below, then beside it', () => {
  const face = { x: 170, y: 100, width: 60, height: 70 };
  const size = { width: 120, height: 40 };
  const place = (area) => placeCallout({ bounds: area, anchor: face, size, avoid: [face] });

  assert.deepEqual(place({ x: 0, y: 0, width: 400, height: 300 }), {
    ok: true, side: 'top',
    box: { x: 140, y: 52, width: 120, height: 40 }, from: { x: 200, y: 100 }, tail: { x: 200, y: 92 },
  });
  assert.deepEqual(place({ x: 0, y: 80, width: 400, height: 220 }), {
    ok: true, side: 'bottom',
    box: { x: 140, y: 178, width: 120, height: 40 }, from: { x: 200, y: 170 }, tail: { x: 200, y: 178 },
  });
  assert.deepEqual(place({ x: 0, y: 80, width: 400, height: 110 }), {
    ok: true, side: 'left',
    box: { x: 42, y: 115, width: 120, height: 40 }, from: { x: 170, y: 135 }, tail: { x: 162, y: 135 },
  });
  assert.deepEqual(place({ x: 160, y: 80, width: 240, height: 110 }), {
    ok: true, side: 'right',
    box: { x: 238, y: 115, width: 120, height: 40 }, from: { x: 230, y: 135 }, tail: { x: 238, y: 135 },
  });
});

test('a face next to the anchor face is still kept clear', () => {
  const face = { x: 170, y: 100, width: 60, height: 70 };
  const above = { x: 215, y: 40, width: 60, height: 50 };
  const result = placeCallout({ bounds, anchor: face, size: { width: 120, height: 40 }, avoid: [face, above] });
  assert.equal(result.side, 'bottom');
});

test('a box pushed in from the screen edge still points at the face', () => {
  const face = { x: 4, y: 100, width: 40, height: 50 };
  const result = placeCallout({ bounds, anchor: face, size: { width: 120, height: 40 }, avoid: [face] });
  assert.deepEqual(result.box, { x: 0, y: 52, width: 120, height: 40 });
  assert.deepEqual(result.from, { x: 24, y: 100 });
  assert.deepEqual(result.tail, { x: 24, y: 92 });
});

test('a partly visible face uses the visible part; a face off screen is not pointed at', () => {
  const size = { width: 100, height: 40 };
  const half = { x: -40, y: 100, width: 80, height: 60 };
  const partly = placeCallout({ bounds, anchor: half, size, avoid: [half] });
  assert.equal(partly.side, 'top');
  assert.deepEqual(partly.from, { x: 20, y: 100 });
  assert.deepEqual(partly.tail, { x: 20, y: 92 });

  for (const anchor of [
    { x: -80, y: 100, width: 60, height: 60 },
    { x: 400, y: 100, width: 60, height: 60 },
    { x: 200, y: 320, width: 60, height: 60 },
  ]) {
    const result = placeCallout({ bounds, anchor, size });
    assert.equal(result.ok, true);
    assert.equal(result.tail, null);
    assert.equal(result.from, null);
    assert.ok(result.box.x >= 0 && result.box.x + size.width <= 400 && result.box.y >= 0 && result.box.y + size.height <= 300);
  }
});

test('a rect anchor needs a full, non-negative rect and is not changed', () => {
  const size = { width: 10, height: 10 };
  assert.throws(() => placeCallout({ bounds, size, anchor: { x: 1, y: 1, width: 5 } }), /placeCallout needs anchor\.height/);
  assert.throws(() => placeCallout({ bounds, size, anchor: { x: 1, y: 1, width: -5, height: 5 } }), /placeCallout needs/);
  const anchor = Object.freeze({ x: -5, y: 40, width: 30, height: 30 });
  assert.equal(placeCallout({ bounds, size, anchor }).ok, true);
});
