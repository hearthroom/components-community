import test from 'node:test';
import assert from 'node:assert/strict';
import { createResolver } from '../src/index.mjs';
import { data, open, tap } from './helpers.mjs';

const centre = (map, id) => { const { camera, scale } = map.map.getState(), [x, y] = data.map.regions.find((region) => region.id === id).label; return [(x - camera.x) * scale, (y - camera.y) * scale]; };
const FRANCE = ['france_north', 'france_south']; // fit('france') would include its colonies
const inView = (map, id) => { const { width, height } = map.map.getState(), [x, y] = centre(map, id); return x > 0 && y > 0 && x < width && y < height; };

test('the map appears with terrain, in the player\'s language', async () => {
  const { map, written, settled } = await open({ sdk: { user: { get: () => ({ locale: 'zh-TW' }) } } });
  await settled();
  assert.equal(map.map.getState().artwork.status, 'ready');
  assert.ok(written().includes('大清'));
  assert.equal(map.region('korea').name, '朝鮮');
});

test('rivers and cities come in when zoomed', async () => {
  const { map, settled, written, requests } = await open();
  await settled();
  assert.ok(!requests.includes('terrain/water.json'));
  map.fit(FRANCE); await settled();
  assert.ok(map.map.getState().artwork.drawnTiles > 0);
  assert.ok(map.map.getState().artwork.drawnWater > 0);
  assert.ok(written().includes('Paris'));
});

test('without its terrain files the map still draws and answers taps', async () => {
  const picks = [], { map, canvas, written, settled } = await open({ broken: ['terrain/'], onPick: (region, power) => picks.push([region?.id, power?.id]) });
  await settled();
  assert.equal(map.map.getState().artwork.status, 'unavailable');
  assert.ok(canvas.calls.filter(([name]) => name === 'fill').length > 250);
  assert.ok(written().includes('Great Qing'));
  tap(canvas, ...centre(map, 'xinjiang'));
  assert.deepEqual(picks, [['xinjiang', 'qing']]);
});

test('a tap returns the region, its owner and the city under it', async () => {
  const picks = [], { map, canvas, painted } = await open({ onPick: (...args) => picks.push(args) });
  map.fit(FRANCE); await painted();
  const paris = data.map.cities.find((city) => city.id === 'paris'), { camera, scale } = map.map.getState();
  tap(canvas, (paris.x - camera.x) * scale, (paris.y - camera.y) * scale);
  assert.deepEqual([picks[0][0].id, picks[0][1].id, picks[0][2].city.id], ['france_north', 'france', 'paris']);
  map.fit(); await painted();
  await new Promise((r) => setTimeout(r, 320)); // two quick taps zoom in
  tap(canvas, 1, 514);
  assert.deepEqual([picks[1][0], picks[1][1]], [null, null]);
});

test('a place too small to see can still be tapped', async () => {
  const picks = [], { map, canvas, painted } = await open({ onPick: (region) => picks.push(region?.id) });
  map.fit(['italian_duchies', 'naples', 'sicily']); await painted();
  const [x, y] = centre(map, 'malta');
  tap(canvas, x + 7, y);
  assert.deepEqual(picks, ['malta']);
});

test('a new owner recolours the map', async () => {
  const { map, canvas, painted } = await open();
  const colour = (id) => data.era.powers.find((power) => power.id === id).color;
  const fills = async (id, owner) => { // one redraw, counting the fills in Spain's and France's colours
    canvas.calls.length = 0; map.setOwner(id, owner); await painted();
    return ['spain', 'france'].map((power) => canvas.calls.filter(([name, , style]) => name === 'fill' && style === colour(power)).length);
  };
  const regions = map.power('spain').regions, before = await fills(regions, 'spain'), after = await fills(regions, 'france');
  assert.ok(after[0] < before[0] && after[1] > before[1], `${before} -> ${after}`);
  assert.equal(map.owner('spain_north'), 'france');
});

test('a tall screen opens filled; a wide one shows the whole world', async () => {
  const tall = await open({ width: 390, height: 700 });
  assert.ok(tall.map.map.getState().scale > 1.3);
  for (const [width, height] of [[1200, 515], [1280, 720], [1600, 515]]) {
    const { map, painted } = await open({ width, height }), whole = () => {
      const { camera } = map.map.getState(), [x, y, w, h] = data.map.viewBox;
      return camera.x <= x + 0.01 && camera.y <= y + 0.01 && camera.x + camera.w >= x + w - 0.01 && camera.y + camera.h >= y + h - 0.01;
    };
    assert.ok(whole(), `${width}x${height} opening`);
    map.fit(FRANCE); map.fit('fill'); await painted();
    assert.ok(whole(), `${width}x${height} fit('fill')`);
  }
});

test('a marker drawn by the card is reported with the land under it', async () => {
  const picks = [], at = [0, 0];
  const { map, canvas, painted } = await open({ draw: (view) => { at.splice(0, 2, ...view.toScreen(data.map.regions.find(({ id }) => id === 'xinjiang').label)); view.hit('army1', ...at); }, onPick: (...args) => picks.push(args) });
  tap(canvas, ...at);
  assert.deepEqual([picks[0][0]?.id, picks[0][1]?.id, picks[0][2].hits], ['xinjiang', 'qing', ['army1']]);
  await new Promise((r) => setTimeout(r, 320)); map.render(); await painted();
  tap(canvas, ...centre(map, 'brazil_north'));
  assert.deepEqual(picks[1][2].hits, []);
});

test('taps wait until the map has been returned', async () => {
  const picks = [], { map, canvas } = await open({ onPick: (...args) => picks.push(args), early: (early) => tap(early, 600, 200) });
  assert.equal(picks.length, 0);
  await new Promise((r) => setTimeout(r, 320));
  tap(canvas, ...centre(map, 'xinjiang'));
  assert.equal(picks.length, 1);
});

test('fit still finds a region whose power of the same name lost its land', async () => {
  const { map, painted } = await open();
  map.setOwner(map.power('belgium').regions, 'france'); map.fit('belgium'); await painted();
  assert.ok(map.map.getState().scale > 5);
});

test('a fit straight after opening is kept', async () => {
  const { map, painted } = await open({ width: 390, height: 700, then: (opened) => opened.fit('qing') });
  await painted();
  assert.ok(map.power('qing').regions.every((id) => inView(map, id)));
});

test('a canvas that was hidden opens the same way once it has a size', async () => {
  const { map, canvas, painted } = await open({ width: 390, height: 700, measured: false });
  Object.assign(canvas, { offsetWidth: 390, offsetHeight: 700 });
  map.map.resize({ width: 390, height: 700 });
  await new Promise((r) => setTimeout(r, 30)); await painted();
  assert.ok(map.map.getState().scale > 1.3);
});

test('filling a hidden canvas waits for its size', async () => {
  const { map, canvas, painted } = await open({ width: 390, height: 700, view: 'all', measured: false });
  map.fit('fill');
  Object.assign(canvas, { offsetWidth: 390, offsetHeight: 700 });
  map.map.resize({ width: 390, height: 700 });
  await new Promise((r) => setTimeout(r, 30)); await painted();
  const { scale } = map.map.getState();
  assert.ok(scale > 1.3 && Number.isFinite(scale));
});

test('layers that start switched off can be switched on', async () => {
  const { map, canvas, painted, settled } = await open({ layers: { terrain: false, water: false, cities: false } });
  const art = () => map.map.getState().artwork, dots = () => canvas.calls.filter(([name]) => name === 'arc').length;
  map.fit(FRANCE); await painted();
  assert.deepEqual([art().drawnTiles, art().drawnWater], [0, 0]);
  map.show({ terrain: true, water: true }); await settled();
  assert.ok(art().drawnTiles > 0 && art().drawnWater > 0);
  canvas.calls.length = 0; map.render(); await painted(); const before = dots();
  canvas.calls.length = 0; map.show({ cities: true }); await painted();
  assert.ok(dots() > before);
});

test('each layer can be switched off and on', async () => {
  const { map, canvas, settled, pictures } = await open();
  await settled();
  const count = async (changes, name) => { map.show(changes); canvas.calls.length = 0; await settled(); return canvas.calls.filter((call) => call[0] === name).length; };
  const names = await count({ names: true }, 'drawImage');
  assert.ok(await count({ names: false }, 'drawImage') < names);
  assert.equal(await count({ terrain: false }, 'drawImage'), 0);
  assert.ok(map.map.getState().artwork);
  const fills = await count({ powers: true }, 'fill');
  assert.ok(await count({ powers: false }, 'fill') < fills, 'no hatching without power colours');
  assert.equal(await count({ powers: true, names: true, terrain: true }, 'drawImage'), names);
  assert.ok(pictures.length < 200);
});

test('dragging reuses the names it has already drawn', async () => {
  const { map, pictures, painted } = await open();
  const before = pictures.length, { x, y, w } = map.map.getCamera();
  for (let i = 1; i < 5; i++) { map.map.setCamera({ x: x + i, y, w }); await painted(); }
  assert.equal(pictures.length, before);
});

test('names never cover each other', async () => {
  for (const target of ['all', FRANCE, 'qing', 'ottoman']) {
    const { map, canvas, pictures, painted } = await open({ language: 'en' });
    canvas.calls.length = 0; map.fit(target); await painted();
    const boxes = canvas.calls.filter(([name, args]) => name === 'drawImage' && pictures.includes(args[0])).map(([, [, x, y, w, h]]) => [x + 3, y + 3, x + w - 3, y + h - 3]);
    assert.ok(boxes.length > 10, target);
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) assert.ok(a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1], `${target}: ${a} / ${b}`);
  }
});

test('the language can change while the map is open', async () => {
  const { map, painted, written } = await open({ language: 'en' });
  await map.setLanguage('ko'); await painted();
  assert.equal(map.region('korea').name, '조선');
  assert.ok(written().includes('대청'));
});

test('the last language asked for wins, whichever arrives first', async () => {
  const { map, env } = await open({ language: 'en' }), fetch = env.fetch;
  env.fetch = async (address) => { if (String(address).includes('names.ja')) await new Promise((r) => setTimeout(r, 40)); return fetch(address); };
  await Promise.all([map.setLanguage('ja'), map.setLanguage('ko')]);
  assert.equal(map.region('korea').name, '조선');
});

test('a year file from the card replaces 1850', async () => {
  const era = { version: 1, year: 1900, powers: [{ id: 'one', name: { en: 'One Power' }, color: '#123456', kind: 'state' }], owners: Object.fromEntries(data.map.regions.map(({ id }) => [id, 'one'])), dependencies: {} };
  const { map, requests } = await open({ era });
  assert.equal(map.region('korea').owner, 'one');
  assert.ok(!requests.includes('data/powers-1850.json'));
});

test('missing files are named in the error', async () => {
  assert.throws(() => createResolver({ manifest: { assets: {} }, url: String })('data/map.json'), /data\/map\.json.*media manifest/);
  await assert.rejects(open({ broken: ['data/map.json'] }), /data\/map\.json.*404/);
  assert.throws(() => createResolver({}), TypeError);
});
