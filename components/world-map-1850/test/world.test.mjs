import test from 'node:test';
import assert from 'node:assert/strict';
import { pickLanguage } from '../src/index.mjs';
import { createWorld } from '../src/world.mjs';
import { data } from './helpers.mjs';

const world = (options = {}) => createWorld({ map: data.map, era: data.era, names: data.names.en, language: 'en', ...options });

test('language tags fall back to one of the five', () => {
  assert.deepEqual(['zh-TW', 'zh-HK', 'zh', 'zh-CN', 'zh-Hans-SG', 'ja-JP', 'ko', 'fr', undefined].map(pickLanguage),
    ['zh-Hant', 'zh-Hant', 'zh-Hant', 'zh-Hans', 'zh-Hans', 'ja', 'ko', 'en', 'en']);
});

test('changing hands is recorded, and can be saved and restored', () => {
  const first = world();
  first.setOwner(['korea', 'ryukyu'], 'japan');
  first.setOwner({ hawaii: 'usa', labuan: null });
  assert.equal(first.owner('korea'), 'japan');
  assert.ok(first.power('japan').regions.includes('ryukyu'));
  assert.equal(first.owner('labuan'), null);
  const saved = JSON.parse(JSON.stringify(first.changes()));
  assert.deepEqual(saved, { korea: 'japan', ryukyu: 'japan', hawaii: 'usa', labuan: null });
  assert.deepEqual(world({ owners: saved }).changes(), saved);
});

test('an empty first save is fine', () => assert.deepEqual(world({ owners: null, powers: null }).changes(), {}));

test('a mistake changes nothing', () => {
  const w = world();
  assert.throws(() => w.setOwner({ korea: 'japan', atlantis: 'japan' }), RangeError);
  assert.throws(() => w.setOwner('korea', 'nobody'), RangeError);
  assert.deepEqual(w.changes(), {});
});

test('an author can add a power and change another', () => {
  const w = world({ powers: { mars: { name: 'Martians', color: '#ff0000' }, qing: { color: '#000000' }, japan: { name: { en: 'Shogunate' } } } });
  w.setOwner('hawaii', 'mars');
  assert.equal(w.power('mars').name, 'Martians');
  assert.equal(w.colorOf('hawaii'), '#ff0000');
  assert.equal(w.power('qing').name, 'Great Qing');
  assert.equal(w.power('japan').name, 'Shogunate');
  assert.equal(w.colorOf('zhili'), '#000000');
});

test('one hatching rule covers the whole map', () => {
  const w = world(), hatched = new Set(w.regionIds().filter(w.indirect));
  for (const id of w.regionIds()) {
    const power = w.power(w.owner(id));
    assert.equal(hatched.has(id), power.kind === 'group' || !!power.relation || !!data.era.dependencies[id], id);
  }
  for (const id of ['tibet', 'qing_mongolia', 'qinghai', 'korea', 'ryukyu', 'taiwan_highlands', 'egypt', 'hyderabad']) assert.ok(hatched.has(id), id);
  for (const id of ['fujian', 'xinjiang', 'france_north', 'japan_east']) assert.ok(!hatched.has(id), id);
});

test('a dependency takes its overlord\'s colour, a tributary keeps its own', () => {
  const w = world();
  assert.equal(w.colorOf('egypt'), w.power('ottoman').color);
  assert.notEqual(w.colorOf('korea'), w.power('qing').color);
});

test('land taken from its first owner is no longer hatched', () => {
  const w = world();
  w.setOwner(['tibet', 'korea'], 'russia');
  assert.ok(!w.indirect('tibet') && !w.indirect('korea'));
  w.setOwner('tibet', 'qing');
  assert.ok(w.indirect('tibet'));
});

test('neighbours can leave out sea links', () => {
  const w = world();
  assert.ok(w.neighbors('korea').includes('japan_west'));
  assert.ok(!w.neighbors('korea', { sea: false }).includes('japan_west'));
  assert.ok(w.neighbors('korea', { sea: false }).includes('manchuria'));
});
