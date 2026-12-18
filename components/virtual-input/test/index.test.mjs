import test from 'node:test';
import assert from 'node:assert/strict';
import { createVirtualInput, inputLocale, VIRTUAL_INPUT_TEXT } from '../src/index.mjs';

test('the module loads without a document and refuses a missing container', () => {
  assert.throws(() => createVirtualInput({ storageKey: 'vi', actions: {} }), /container/);
});

test('locales map like the barrier and every language has every string', () => {
  assert.deepEqual(['zh-TW', 'zh-CN', 'zh-Hans-SG', 'ja-JP', 'ko', 'fr', undefined].map(inputLocale), ['zh-Hant', 'zh-Hans', 'zh-Hans', 'ja', 'ko', 'en', 'en']);
  const keys = Object.keys(VIRTUAL_INPUT_TEXT.en).sort();
  for (const [lang, table] of Object.entries(VIRTUAL_INPUT_TEXT)) assert.deepEqual(Object.keys(table).sort(), keys, lang);
  for (const table of Object.values(VIRTUAL_INPUT_TEXT)) assert.ok(table.conflict.includes('{action}'));
});
