// The card's HUD sits over the top of the stage and wraps to two rows on a phone, so
// the board must fit below whatever height the card reports, centred in what is left.
import assert from 'node:assert/strict';
import test from 'node:test';
import { boardLayout } from '../templates/harbor/scene.mjs';

test('the board stays below the reported HUD height on a phone', () => {
  const { cell, origin } = boardLayout({ width: 390, height: 780, top: 120, bottom: 8 }, 6);
  assert.ok(origin.y >= 120, 'board starts below the HUD');
  assert.ok(origin.y + cell * 6 <= 780 - 8, 'board ends above the bottom inset');
  assert.ok(origin.x >= 0 && origin.x + cell * 6 <= 390, 'board fits the width');
  // Centred vertically in the space under the HUD rather than pinned to it.
  const below = 780 - 8 - (origin.y + cell * 6);
  assert.ok(Math.abs(below - (origin.y - 120)) <= 1, 'equal space above and below');
});

test('a short wide stage sizes the board by height', () => {
  const { cell, origin } = boardLayout({ width: 1200, height: 600, top: 60, bottom: 8 }, 6);
  assert.equal(cell, Math.floor((600 - 60 - 8) / 6));
  assert.equal(origin.x, Math.floor((1200 - cell * 6) / 2));
});
