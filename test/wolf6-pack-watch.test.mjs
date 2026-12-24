// The packs on the page are those the chat had when the page was made. Switched since, in the
// platform's own window, they only change with the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { packWatch } from '../cards/wolf6/pack-watch.mjs';
import { startPages } from '../cards/wolf6/pages.mjs';
import { createGame } from '../components/game-core/src/index.mjs';
import * as T from '../components/multi-context-table/src/index.mjs';
import { makeWolf } from '../cards/wolf6/rules.mjs';
import { draw, LANGS } from './support/wolf6-pages-drawn.mjs';

const dlc = (...ids) => ids.map((workshopId, order) => ({ workshopId, order, kind: 'dlc', version: 1 }));
const chat = () => { const c = { id: 'a', items: dlc('x', 'y'), fail: false }; c.watch = packWatch({ chat: async () => c.id, list: async () => { if (c.fail) throw new Error('NETWORK'); return { items: c.items }; } }); return c; };

test('one switched off or on since is told, and no longer once it is back', async () => {
  const c = chat();
  assert.equal(await c.watch.moved(), false);
  c.items = dlc('x'); assert.equal(await c.watch.moved(), true);
  c.items = dlc('y', 'x'); assert.equal(await c.watch.moved(), false, 'the order is not a change');
  c.items = dlc('x', 'y', 'z'); assert.equal(await c.watch.moved(), true);
});

test('a player\'s own lorebook, or a new version, changes nothing on this page', async () => {
  const c = chat(); await c.watch.moved();
  c.items = [...dlc('x', 'y').map((i) => ({ ...i, version: 2 })), { workshopId: 'l', kind: 'lorebook', order: 2, version: 1 }];
  assert.equal(await c.watch.moved(), false);
});

test('without a chat, or when it cannot be read, nothing is claimed', async () => {
  const c = chat(); c.id = null; c.items = [];
  assert.equal(await c.watch.moved(), false);
  // The chat is made with the author's own already in it: that is no change by the player.
  c.id = 'a'; c.items = dlc('x'); assert.equal(await c.watch.moved(), false);
  c.items = []; assert.equal(await c.watch.moved(), true);
  c.fail = true; assert.equal(await c.watch.moved(), true, 'what was seen last still holds');
  assert.equal(await packWatch({ chat: async () => 'a', list: undefined }).moved(), false);
});

test('where the platform tells what is on and what the page has, that is what counts', async () => {
  let items = [{ kinds: ['display'], enabled: true, loaded: true }, { kinds: ['lore'], enabled: true, loaded: true }], ids = 'x'; const w = packWatch({ chat: async () => 'a', list: async () => ({ items: dlc(ids) }), dlc: async () => { if (!items) throw new Error('NETWORK'); return { items }; } });
  assert.equal(await w.moved(), false);
  // Turned on or off in the game itself, and the page made again: what is on is what the page has.
  ids = 'y'; assert.equal(await w.moved(), false);
  items = [{ kinds: ['display', 'lore'], enabled: false, loaded: true }]; assert.equal(await w.moved(), true);
  items = [{ kinds: ['lore'], enabled: true, loaded: false }, { kinds: ['opening'], enabled: true, loaded: false }, { kinds: ['display'], enabled: null, loaded: false }]; assert.equal(await w.moved(), false, 'a lorebook needs no new page, and before the chat nothing is on or off');
  items = null; assert.equal(await w.moved(), false);
});

test('another chat starts over: the platform gives it its own page', async () => {
  const c = chat(); await c.watch.moved(); c.items = dlc('x'); assert.equal(await c.watch.moved(), true);
  c.id = 'b'; assert.equal(await c.watch.moved(), false);
});

test('the setup page says it in every language, with packs on or none, and not otherwise', () => {
  const s = createGame(makeWolf(T), { capabilities: () => ({}) }, { seed: 'l' }).state, seen = new Set();
  for (const lang of LANGS) {
    const cue = (packsMoved) => draw(s, startPages(), { lang, ui: { packs: [], packsMoved } }).html;
    assert.equal(cue(false), draw(s, startPages(), { lang, ui: { packs: [] } }).html);
    seen.add(cue(true).match(/<p class="cue tell">([^<]+)<\/p>/)?.[1]);
  }
  assert.equal(seen.size, LANGS.length); assert.ok(!seen.has(undefined));
});
