// The engines' own "Back to game" must not drift from the one game-barrier shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BARRIER_TEXT, barrierLocale } from '../src/index.mjs';
import { RETURN_TEXT, RETURN_CSS, PAD_ICON, SPIN_ICON, returnLocale } from '../src/return-entry.mjs';

test('the wording and the language choice are the barrier\'s, in five languages', () => {
  assert.deepEqual(Object.keys(RETURN_TEXT).sort(), Object.keys(BARRIER_TEXT).sort());
  for (const [lang, text] of Object.entries(RETURN_TEXT)) for (const key of Object.keys(text)) assert.equal(text[key], BARRIER_TEXT[lang][key]);
  for (const locale of ['zh-Hant', 'zh-TW', 'zh-CN', 'zh_Hans_SG', 'zh', 'ja-JP', 'ko', 'en-GB', 'fr', '', undefined]) assert.equal(returnLocale(locale), barrierLocale(locale));
});

test('the look and the icons are the barrier\'s', () => {
  const lines = new Set(readFileSync(new URL('../src/index.mjs', import.meta.url), 'utf8').split('\n').map((line) => line.replace(/`;$/, '')));
  for (const rule of RETURN_CSS.trim().split('\n')) assert.ok(lines.has(rule), rule);
  assert.ok(lines.has(`const PAD_ICON = '${PAD_ICON}';`));
  assert.ok(lines.has(`const SPIN_ICON = '${SPIN_ICON}';`));
});
