import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DLC_TEXT, leadLine, noticeLines, stateLine, failureKey, dlcLocale } from '../src/index.mjs';

const KEYS = ['gesture', 'login', 'adult', 'save', 'default', 'unavailable', 'busy_set', 'busy_reply', 'busy_calls', 'network', 'unchanged', 'other'];
const base = { kind: 'changed', name: 'X', on: true, scope: 'chat', lore: false, opening: false, costs: false };

for (const [locale, text] of Object.entries(DLC_TEXT)) {
  test(`${locale}: every failure has its own sentence`, () => {
    assert.deepEqual(Object.keys(text.failed).sort(), [...KEYS].sort());
    assert.equal(new Set(Object.values(text.failed)).size, KEYS.length);
  });
  test(`${locale}: the same keys and placeholders as zh-Hant`, () => {
    const shape = (o) => Object.entries(o).map(([k, v]) => (typeof v === 'string' ? `${k}:${(v.match(/\{\w+\}/g) ?? []).join()}` : k)).sort();
    assert.deepEqual(shape(text), shape(DLC_TEXT['zh-Hant']));
  });
}

const text = DLC_TEXT['zh-Hant'];
test('inside a chat: only this chat, and what waits for the next line', () => {
  assert.deepEqual(noticeLines({ ...base, lore: true, costs: true }, text), [text.chat, text.loreOn, text.costsNow]);
  assert.deepEqual(noticeLines({ ...base, on: false, lore: true }, text), [text.chat, text.loreOff]);
});
test('an opening is not promised to a new chat: the switch was for this one', () => {
  assert.deepEqual(noticeLines({ ...base, opening: true }, text), [text.chat, text.opening]);
});
test('before a chat: new chats, with nothing else to wait for', () => {
  assert.deepEqual(noticeLines({ ...base, scope: 'new', lore: true, opening: true, costs: true }, text), [text.newOn, text.costsNow]);
  assert.deepEqual(noticeLines({ ...base, scope: 'new', on: false }, text), [text.newOff]);
});
test('a name with $& in it is shown as written', () => {
  assert.match(noticeLines({ kind: 'failed', key: 'unchanged', name: '$& {name}', on: true }, text)[0], /「\$& \{name\}」/);
});
test('a row says why it cannot be switched, or what it costs', () => {
  assert.equal(stateLine({ id: 1, state: 'at_start', locked: 'default', costs: true }, null, text).more, text.byDefault);
  assert.equal(stateLine({ id: 1, on: false, state: 'off', locked: null, costs: true }, null, text).more, text.costsOff);
  assert.equal(stateLine({ id: 1, on: true, state: 'on', locked: null, costs: true }, null, text).more, text.costsOn);
  assert.equal(stateLine({ id: 1, state: 'off', locked: null }, { id: 1, reloading: true }, text).state, text.reloading);
});
test('the reload is announced exactly: all of them, some of them, none', () => {
  const list = (...reloads) => ({ canChange: true, scope: 'chat', items: reloads.map((r) => ({ reloads: r })) });
  assert.equal(leadLine(list(true, true), text, 'zh-Hant'), text.scopeChat + text.reloadsAll);
  assert.equal(leadLine(list(true, false), text, 'zh-Hant'), text.scopeChat + text.reloadsSome);
  assert.equal(leadLine(list(false), text, 'zh-Hant'), text.scopeChat);
  assert.equal(leadLine({ ...list(true), canChange: false }, text, 'zh-Hant'), text.readOnly);
  assert.match(leadLine(list(true), DLC_TEXT.en, 'en'), /only\. The/);
});
test('codes and locales', () => {
  assert.equal(failureKey(undefined), 'other');
  assert.deepEqual(['zh-TW', 'zh-CN', 'ja-JP', 'ko', 'fr', ''].map(dlcLocale), ['zh-Hant', 'zh-Hans', 'ja', 'ko', 'en', 'zh-Hant']);
});
