import test from 'node:test';
import assert from 'node:assert/strict';
import { createRpgSheet } from '../src/sheet.mjs';
import { fillInputDraft } from '../src/input-bridge.mjs';

test('rpg sheet unifies stats, inventory, relations, quests, snapshot round-trip, and safe public summary', () => {
  const sheet = createRpgSheet({
    stats: [
      { id: 'hp', label: '體力', value: 18, min: 0, max: 20, tone: 'positive' },
      { id: 'san', label: '理智', value: 62, min: 0, max: 99, tone: 'warn' },
    ],
    inventory: {
      items: [
        { id: 'key', name: '銅鑰匙', qty: 1, category: 'key', actionDraft: '我拿出{name}試探門鎖。' },
        { id: 'coat', name: '厚大衣', qty: 1, slot: 'armor', modifiers: { def: 2 } },
      ],
    },
    relations: {
      axes: [
        { id: 'trust', label: '信任', min: 0, max: 100, display: 'band', bands: [{ min: 0, max: 49, label: '懷疑' }, { min: 50, max: 100, label: '信任' }] },
      ],
      characters: [
        { id: 'boss', name: '林掌櫃', values: { trust: 74 } },
      ],
    },
    quests: {
      quests: [
        { id: 'q1', title: '打開地窖', priority: 'main', countdown: { remaining: 2, total: 4, unit: '回合' } },
      ],
    },
  });

  const changes = [];
  const off = sheet.onChange((ev) => changes.push(ev.section));

  sheet.inventory.equip('coat');
  sheet.adjustStat('san', -8);
  assert.equal(sheet.getStats().find((s) => s.id === 'san').value, 54);
  assert.deepEqual(changes, ['inventory', 'stats']);

  const summary = sheet.getPublicSummary();
  assert.equal(summary.stats.find((s) => s.id === 'san').value, 54);
  assert.deepEqual(summary.modifiers, { def: 2 });
  assert.equal(JSON.stringify(summary).includes('74'), false, 'public summary must not leak hidden band relation value');

  const snap = sheet.getSnapshot();
  assert.equal(snap.schemaVersion, 1);

  const sheet2 = createRpgSheet();
  sheet2.loadSnapshot(snap);
  assert.deepEqual(sheet2.getSnapshot(), snap);
  assert.equal(sheet2.relations.getExactValue('boss', 'trust'), 74);

  off();
});

test('fillInputDraft uses sdk.input.set + focus, supports append/insert, and handles IME or missing SDK gracefully', () => {
  const calls = [];
  let buf = '前文：';
  const sdk = {
    input: {
      get: () => buf,
      set: (t) => { buf = t; calls.push(['set', t]); },
      add: (t) => { buf += t; calls.push(['add', t]); },
      insert: (t) => { buf += t; calls.push(['insert', t]); },
      focus: () => { calls.push(['focus']); },
    },
  };

  const r1 = fillInputDraft(sdk, '我拿出銅鑰匙試探門鎖。');
  assert.equal(r1.ok, true);
  assert.equal(buf, '我拿出銅鑰匙試探門鎖。');
  assert.deepEqual(calls, [['set', '我拿出銅鑰匙試探門鎖。'], ['focus']]);

  const r2 = fillInputDraft(sdk, '再仔細聽門後。', { mode: 'append' });
  assert.equal(r2.ok, true);
  assert.equal(buf, '我拿出銅鑰匙試探門鎖。再仔細聽門後。');

  const imeSdk = {
    input: {
      set: () => { const e = new Error('composing'); e.code = 'INVALID_ARGS'; throw e; },
      focus: () => {},
    },
  };
  const rIme = fillInputDraft(imeSdk, '測試');
  assert.equal(rIme.ok, false);
  assert.equal(rIme.reason, 'ime_composing');

  const rNone = fillInputDraft(null, '測試');
  assert.equal(rNone.ok, false);
  assert.equal(rNone.reason, 'no_input');
});

test('loadSnapshot clears omitted sections and setStat handles negative new stats safely', () => {
  const sheet = createRpgSheet({
    inventory: { items: [{ id: 'a', name: 'A' }] },
    relations: { characters: [{ id: 'c1', name: 'C1' }] },
    quests: { quests: [{ id: 'q1', title: 'Q1' }] },
  });
  sheet.loadSnapshot({ schemaVersion: 1, stats: [] });
  assert.equal(sheet.inventory.count(), 0);
  assert.equal(sheet.relations.listPublicViews().length, 0);
  assert.equal(sheet.quests.listQuests().length, 0);

  const neg = sheet.setStat('karma', -10);
  assert.equal(neg.ok, true);
  assert.equal(neg.previous, null);
  assert.equal(neg.current, -10);
  assert.equal(sheet.getStats().find((s) => s.id === 'karma').value, -10);
});
