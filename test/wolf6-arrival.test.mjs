// The chat changed under the page: no tap counts until the new chat's match is read,
// and nothing is started or asked of an AI that no save would hold.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createArrival, createKeeper } from '../cards/wolf6/arrival.mjs';
import { TEXT } from '../cards/wolf6/text.mjs';
import { statusOf, haltOf } from '../cards/wolf6/status.mjs';

test('no tap counts from the change of the chat until its match is there', () => {
  const a = createArrival();
  assert.deepEqual([a.on, a.count], [false, 0]);
  a.leave(); a.leave();
  assert.deepEqual([a.on, a.count], [true, 2]);
  a.done(); assert.deepEqual([a.on, a.count], [false, 2]);
});

test('no AI is asked for a match that has no place among the saves', async () => {
  let own = false, writes = 0, gives = false;
  const k = createKeeper({ own: () => own, store: async () => { writes++; if (gives) own = true; else throw Object.assign(new Error('no slot'), { code: 'save_unavailable' }); } });
  assert.equal(await k.ready(), false); assert.equal(k.lost, true);
  assert.equal(await k.ready(), false); assert.equal(writes, 1, 'not tried again by itself');
  gives = true; k.retry(); assert.equal(await k.ready(), true); assert.equal(k.lost, false); assert.equal(writes, 2);
  assert.equal(await k.ready(), true); assert.equal(writes, 2, 'a stored match is not written again');
});

test('a match that cannot be stored says so, with a way on, and nobody seems at work', () => {
  for (const night of [true, false]) {
    const bar = statusOf({ turn: { status: 'idle' }, night, seat: 3, lost: true }, (k) => k);
    assert.deepEqual([bar.title, bar.main, bar.own, haltOf(bar)], ['status.lost.title', ['resave', 'error.retry'], false, 'next.halted']);
    assert.equal(statusOf({ turn: { status: 'running' }, night, seat: 3, lost: true, flying: true }, (k) => k), null);
  }
});

test('without an account the bar asks to sign in and offers no retry', () => {
  for (const night of [true, false]) {
    const bar = statusOf({ turn: { status: 'idle' }, night, seat: 3, lost: true, guest: true }, (k) => k);
    assert.deepEqual([bar.title, bar.body, bar.main, bar.side, haltOf(bar)], ['status.signin.title', 'status.signin.body', null, null, 'next.halted']);
  }
  assert.equal(statusOf({ turn: { status: 'idle' }, seat: 3, guest: true }, (k) => k), null, 'only once the match could not be stored');
});

test('without credits every page says so, the night included', () => {
  for (const x of [{ night: true, seat: 0 }, { night: false, seat: 0, secret: true }, { night: false, seat: 3 }]) {
    const bar = statusOf({ turn: { status: 'insufficient', canRetry: true }, ...x }, (k) => k);
    assert.match(bar.title, /^status\.nocredits\./); assert.match(bar.body, /press\.pay/);
  }
});

test('the words of a match without a place stand under their own language', () => {
  const only = { 'zh-Hant': /[會顯牌局動後]/, 'zh-Hans': /[会显牌局动后]/, en: /^[\x20-\x7e’“”]+$/, ja: /[\u3040-\u30ff]/, ko: /[\uac00-\ud7af]/ };
  for (const [lang, re] of Object.entries(only)) for (const k of ['status.lost.title', 'status.lost.body', 'status.signin.title', 'status.signin.body']) {
    assert.match(TEXT[lang][k] ?? '', re, `${lang} ${k}`);
    if (lang === 'zh-Hant') assert.doesNotMatch(TEXT[lang][k], /[会显动这对话读个后录请带发]/, k);
    if (lang === 'zh-Hans') assert.doesNotMatch(TEXT[lang][k], /[會顯動這對話讀個後錄請帶發]/, k);
  }
});
