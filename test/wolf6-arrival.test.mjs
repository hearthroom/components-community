// The chat changed under the page: what is drawn stays covered until the new chat's match is read,
// and nothing is started or asked of an AI that no save would hold.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createArrival, keptFor, createKeeper, LATE_MS } from '../cards/wolf6/arrival.mjs';
import { TEXT } from '../cards/wolf6/text.mjs';
import { statusOf, haltOf } from '../cards/wolf6/status.mjs';

test('the cover stays until the match is read; a long read says so and never lets a tap through', () => {
  const a = createArrival();
  assert.equal(a.on, false);
  a.leave(1000);
  assert.deepEqual([a.on, a.late, a.count], [true, false, 1]);
  assert.equal(a.tick(1000 + LATE_MS - 1), false);
  assert.equal(a.tick(1000 + LATE_MS), true, 'the page is drawn again');
  assert.deepEqual([a.on, a.late], [true, true]);
  assert.equal(a.tick(1000 + LATE_MS * 100), false); assert.equal(a.on, true, 'no time limit lifts it');
  a.again(5_000_000); assert.deepEqual([a.on, a.late], [true, false]);
  a.done(); assert.deepEqual([a.on, a.late, a.count], [false, false, 1]);
  a.leave(1); a.unread(); assert.deepEqual([a.on, a.late, a.count], [true, true, 2]);
  assert.equal(a.tick(2, true), true, 'a page of the platform or the barrier takes over'); assert.equal(a.on, false);
});

test('a chat whose own save is not open yet gets no new match over it', () => {
  const rows = [{ key: 'hg-s0', conversation: 'B' }, { key: 'hg-s1', conversation: 'A', current: true }, { key: 'hg-s2', conversation: null }];
  assert.equal(keptFor(rows, 'B'), true);
  assert.equal(keptFor(rows, 'A'), false, 'the match being played may be replaced');
  assert.equal(keptFor(rows, 'C'), false); assert.equal(keptFor(rows, null), false);
  assert.equal(keptFor([{ key: 'x', conversation: 'B', old: true }, { key: 'legacy', legacy: true }], 'B'), false);
});

test('a save that was read and does not fit may be left for a new match; one that was not read may not', () => {
  const a = createArrival();
  a.missed({ localSlotMismatch: false }); assert.equal(a.unfit, false, 'nothing was read');
  a.missed({ localSlotMismatch: true }); assert.equal(a.unfit, true);
  a.leave(1); assert.equal(a.unfit, false, 'that was the save of the chat left behind');
  a.missed({ localSlotMismatch: true }); a.missed(); assert.equal(a.unfit, false);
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

test('without credits every page says so, the night included', () => {
  for (const x of [{ night: true, seat: 0 }, { night: false, seat: 0, secret: true }, { night: false, seat: 3 }]) {
    const bar = statusOf({ turn: { status: 'insufficient', canRetry: true }, ...x }, (k) => k);
    assert.match(bar.title, /^status\.nocredits\./); assert.match(bar.body, /press\.pay/);
  }
});

test('the words of the cover stand under their own language', () => {
  const only = { 'zh-Hant': /[會顯牌局動]/, 'zh-Hans': /[会显牌局动]/, en: /^[\x20-\x7e’“”]+$/, ja: /[\u3040-\u30ff]/, ko: /[\uac00-\ud7af]/ };
  for (const [lang, re] of Object.entries(only)) for (const k of ['moving.title', 'moving.body', 'moving.late.title', 'moving.late.body', 'status.lost.title', 'status.lost.body']) {
    assert.match(TEXT[lang][k] ?? '', re, `${lang} ${k}`);
    if (lang === 'zh-Hant') assert.doesNotMatch(TEXT[lang][k], /[会显动这对话读个]/, k);
    if (lang === 'zh-Hans') assert.doesNotMatch(TEXT[lang][k], /[會顯動這對話讀個]/, k);
  }
});
