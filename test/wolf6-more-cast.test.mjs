// "More characters": the way from the setup page to the author's DLC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../components/game-core/src/index.mjs';
import * as T from '../components/multi-context-table/src/index.mjs';
import { makeWolf } from '../cards/wolf6/rules.mjs';
import { readPack, packJustOn, dlcWords } from '../cards/wolf6/packs.mjs';
import { startPages } from '../cards/wolf6/pages.mjs';
import { panelOf } from '../cards/wolf6/view.mjs';
import { parts } from '../cards/wolf6/view-parts.mjs';
import STYLE from '../cards/wolf6/style.mjs';
import { fakePack } from './support/wolf6-fake-packs.mjs';
import { draw, sound, LANGS, LAYOUTS } from './support/wolf6-pages-drawn.mjs';

const A = readPack(fakePack('test_a')).pack, B = readPack(fakePack('test_b')).pack;
const lobby = createGame(makeWolf(T), { capabilities: () => ({}) }, { seed: 'l' }).state;

test('the button is there when the author has DLC, with a pack on or without', () => {
  for (const lang of LANGS) for (const layout of LAYOUTS) for (const packs of [[], [A, B]]) {
    const { m, html } = draw(lobby, startPages(), { lang, layout, ui: { packs, more: true } });
    assert.match(html, /data-a="more"/);
    assert.match(html, /data-a="cast" data-k="" aria-pressed="true"/);
    // Nobody to mix with while only the game's own cast is there.
    assert.equal(html.includes('data-k="*"'), packs.length > 0);
    sound(panelOf(m, { k: 'dlc' }), `${lang} list`);
  }
});

test('the list names a pack by its work alone, and says once what a pack is', () => {
  assert.deepEqual(dlcWords({ name: '狼人殺大亂鬥：明日方舟', summary: 'x' }), { name: '明日方舟', summary: '' });
  // Anything else the author publishes keeps the words it was published with.
  for (const name of ['狼人殺大亂鬥', '狼人殺大亂鬥：', '原神', '']) assert.deepEqual(dlcWords({ name, summary: 'x' }), {});
  const lines = LANGS.map((lang) => panelOf(draw(lobby, startPages(), { lang, ui: { packs: [A], more: true } }).m, { k: 'dlc' }).match(/<p class="sub">([^<]+)<\/p>/)[1]);
  // The two Chinese lines happen to be written the same.
  assert.equal(new Set(lines).size, LANGS.length - 1); for (const x of lines) assert.match(x, /12/);
});

test('without DLC, or where the platform does not offer it, the setup page is as it was', () => {
  const page = (ui) => draw(lobby, startPages(), { ui }).html;
  assert.equal(page({ packs: [], more: false }), page({}));
  assert.ok(!page({}).includes('data-a="cast"'));
  assert.ok(!page({ packs: [A], more: false }).includes('data-a="more"'));
});

// The caption over a scene's picture once took this row's layout.
test('the row of the button has a look of its own, which the scenes do not wear', () => {
  const { m, html } = draw(lobby, startPages(), { ui: { packs: [A], more: true } }), P = parts({ ...m, person: () => ({ name: 'x', color: '#000' }) });
  const row = html.match(/<div class="([^" ]+)"><div class="capw">.*?<\/div><button data-a="more">/)[1];
  assert.ok(STYLE.includes(`.${row}{`), row);
  assert.ok(!P.place('bg-day', 'a', 'b').h.includes(`"${row}"`), row);
});

test('the pack picked after the reload is the one that was not there before it', () => {
  assert.equal(packJustOn([A, B], { on: true, packs: ['test_a'] }).id, 'test_b');
  assert.equal(packJustOn([A], { on: true, packs: [] }).id, 'test_a');
  // Unchanged, a DLC that is no character pack, or a note that cannot be read.
  for (const was of [{ on: true, packs: ['test_a', 'test_b'] }, { on: true }, { on: true, packs: 'test_a' }, undefined, null, 'x']) assert.equal(packJustOn([A, B], was), null);
  // Turned off, while another came on by itself; or two at once: which one was meant is not known.
  assert.equal(packJustOn([B], { on: false, packs: ['test_a'] }), null);
  assert.equal(packJustOn([A, B], { on: true, packs: [] }), null);
});
