// The save panel's rows, notices and failure sentences, without a page.
import assert from 'node:assert/strict';
import test from 'node:test';
import { slotRows, slotsNotice, slotsLow, slotFailure, slotName, savedTime } from '../src/slots.mjs';
import { SLOT_TEXT } from '../src/slots-copy.mjs';
import { FORBIDDEN } from '../src/copy.mjs';
import { TURN_ERRORS } from '../src/errors.mjs';

const text = SLOT_TEXT['zh-Hant'];
const time = (ms) => `t${ms}`;

const list = [
  { key: 'hg-s3', conversation: null, origin: 'here', turn: 6, label: '第 2 天晚上', savedAt: 30, unsettled: false },
  { key: 'hg-s0', conversation: 'here', turn: 12, label: '第 3 天白天', savedAt: 50, unsettled: false, current: true },
  { key: 'hg-s1', conversation: 'there', turn: 3, savedAt: 10, unsettled: false },
  { key: 'hg-s2', conversation: 'far', turn: 9, savedAt: 40, unsettled: true },
  { key: 'hg-s4', conversation: null, origin: 'there', turn: 4, savedAt: 35, unsettled: false },
  { key: 'hg-s5', newer: true, turn: 2, savedAt: 20 },
  { key: 'legacy', legacy: true, keys: 3 },
];

test('rows: the game being played, saves newest first, other autosaves, then old-format saves', () => {
  const rows = slotRows(list, { text, time });
  assert.deepEqual(rows.map((row) => [row.key, row.kind]), [
    ['hg-s0', 'playing'], ['hg-s4', 'save'], ['hg-s3', 'save'], ['hg-s2', 'auto'], ['hg-s5', 'newer'], ['hg-s1', 'auto'], ['legacy', 'legacy']]);
  const by = Object.fromEntries(rows.map((row) => [row.key, row]));
  assert.equal(by['hg-s0'].title, '自動存檔・正在玩');
  assert.equal(by['hg-s0'].meta, '第 3 天白天・這段對話・t50', 'an autosave is named by the card\'s label when it has one');
  assert.deepEqual(by['hg-s0'].actions, [], 'the game being played cannot be loaded or deleted');
  assert.equal(by['hg-s3'].title, '第 2 天晚上');
  assert.equal(by['hg-s3'].meta, '這段對話存的・t30', 'a named save\'s line says where and when, not the turn');
  assert.equal(by['hg-s4'].title, '第 4 回合', 'a save without a name is named by its turn');
  assert.equal(by['hg-s4'].meta, '另一段對話存的・t35', 'and its line leaves the turn out');
  assert.equal(by['hg-s1'].meta, '第 3 回合・另一段對話・t10');
  assert.equal(by['hg-s2'].meta, '這局還有一步在另一段對話等結算');
  assert.equal(by['hg-s2'].disabled, true);
  assert.deepEqual(by['hg-s5'].actions, ['remove'], 'a newer save can only be deleted');
  assert.equal(by.legacy.meta, '3 格・新版不能接著玩，刪除後無法復原');
});

test('with nothing saved there are no rows; a save is "saved in another chat" when nothing is playing here', () => {
  assert.deepEqual(slotRows([], { text, time }), []);
  const rows = slotRows([{ key: 'hg-s3', conversation: null, origin: 'here', turn: 6, label: 'A', savedAt: 1 }], { text, time });
  assert.equal(rows[0].meta, '另一段對話存的・t1');
});

test('notices: old-format saves filling every slot, or slots running out', () => {
  assert.equal(slotsNotice([{ key: 'legacy', legacy: true, keys: 10 }], { usedKeys: 10, totalKeys: 10, legacyKeys: 10, freeSlots: 0 }, text),
    '舊版存檔佔了全部空間，刪除後才能開新局。');
  assert.equal(slotsNotice(list, { usedKeys: 9, totalKeys: 10, legacyKeys: 3, freeSlots: 1 }, text), text.low);
  assert.equal(slotsNotice(list, { usedKeys: 10, totalKeys: 10, legacyKeys: 3, freeSlots: 0 }, text), '存檔格都滿了，刪掉一格才能另存。');
  assert.equal(slotsNotice([], { usedKeys: 10, totalKeys: 10, legacyKeys: 3, freeSlots: 0 }, text), '存檔格都滿了，刪掉一格才能開新局。');
  assert.equal(slotsNotice(list, { usedKeys: 8, totalKeys: 10, legacyKeys: 3, freeSlots: 2 }, text), '');
  assert.equal(slotsLow({ freeSlots: 1 }), true);
  assert.equal(slotsLow({ freeSlots: 2 }), false);
  assert.equal(slotsLow(null), false);
});

test('a failed panel action gets a save sentence and a known error code', () => {
  const cases = { BUSY: 'failBusy', not_ready: 'failNotReady', slot_busy: 'failUnsettled', slots_full: 'failFull',
    slot_unreadable: 'failUnreadable', slot_invalid: 'failUnreadable', slot_conflict: 'failChanged', save_over_budget: 'failTooLarge',
    invalid_plan: 'failCard', NETWORK: 'failSave', save_unavailable: 'failSave' };
  for (const [code, sentence] of Object.entries(cases)) {
    const failure = slotFailure(Object.assign(new Error('x'), { code }));
    assert.equal(failure.sentence, sentence, code);
    assert.ok(TURN_ERRORS[failure.key], `${code} → ${failure.key}`);
  }
  assert.equal(slotFailure(Object.assign(new Error('save value is too large'), { code: 'INVALID_ARGS' })).sentence, 'failTooLarge');
  assert.equal(slotFailure(Object.assign(new Error('save quota exceeded'), { code: 'INVALID_ARGS' })).sentence, 'failTooLarge');
  assert.deepEqual(slotFailure(Object.assign(new Error('too many save keys'), { code: 'INVALID_ARGS' })), { key: 'slots_full', sentence: 'failFull' });
  assert.deepEqual(slotFailure(Object.assign(new Error('saves are full: 10 keys or 1 MB in total'), { code: 'INVALID_ARGS' })), { key: 'slots_full', sentence: 'failFull' });
  assert.equal(slotFailure(new Error('no code')).sentence, 'failSave');
});

test('five languages carry the same keys, placeholders and no money words', () => {
  const locales = Object.keys(SLOT_TEXT);
  assert.deepEqual(locales, ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko']);
  const holes = (value) => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
  for (const lang of locales) {
    assert.deepEqual(Object.keys(SLOT_TEXT[lang]).sort(), Object.keys(SLOT_TEXT['zh-Hant']).sort(), lang);
    for (const [key, value] of Object.entries(SLOT_TEXT[lang])) {
      assert.equal(holes(value), holes(SLOT_TEXT['zh-Hant'][key]), `${lang}.${key}`);
      for (const word of FORBIDDEN) assert.ok(!value.includes(word), `${lang}.${key}: ${word}`);
      assert.ok(!/[!！]/.test(value), `${lang}.${key} has no exclamation mark`);
    }
  }
  // Korean particles that depend on the last sound never follow a placeholder.
  for (const value of Object.values(SLOT_TEXT.ko)) assert.ok(!/\}["”]?(은|는|이|가|을|를)/.test(value), value);
  assert.equal(slotName({ turn: 3 }, SLOT_TEXT.en), 'Turn 3');
});

test('save times: the clock today, the day this year, the date before that', () => {
  const now = () => new Date(2026, 11, 19, 15, 0);
  const at = savedTime('en', now);
  assert.equal(at(new Date(2026, 11, 19, 9, 5).getTime()), '9:05 AM');
  assert.match(at(new Date(2026, 10, 2, 9, 5).getTime()), /^11\/2, 9:05 AM$/);
  assert.match(at(new Date(2025, 10, 2).getTime()), /2025/);
});
