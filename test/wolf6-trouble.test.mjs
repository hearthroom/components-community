import STYLE from '../cards/wolf6/style.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { statusOf } from '../cards/wolf6/status.mjs';
import { createTaking, stopHolds, stopKept } from '../cards/wolf6/taking.mjs';
import { TEXT } from '../cards/wolf6/text.mjs';

const say = (lang) => (k, v = {}) => { assert.ok(TEXT[lang][k] !== undefined, `${lang} ${k}`); return TEXT[lang][k].replace(/\{(\w+)\}/g, (_, x) => v[x]); };
const w = say('zh-Hant');
const CHARGE = /扣|charg|消費|차감/i;
const STATUSES = ['ready', 'running', 'needs_reconcile', 'rate_limited', 'failed_uncharged', 'failed_charged', 'insufficient', 'tool_unsupported'];
const SITUATIONS = [{}, { paused: true }, { saveFull: true }, { why: '原因' }, { checking: true }, { checking: true, checkedFor: 40 }, { toVote: { left: 3 } }, { toVote: { left: 0 } }, { checked: true }, { idle: 90 }, { waited: 130 }, { waited: 50 }, { line: { model: 'M' } }, { line: { model: 'M', down: true } }];

test('what is wrong and what a press does never speaks of credits being charged', () => {
  for (const lang of Object.keys(TEXT)) for (const status of STATUSES) for (const charge of ['none', 'some', 'unknown', undefined]) for (const canRetry of [true, false]) for (const x of SITUATIONS)
    for (const at of [{ seat: 3 }, { seat: 3, speech: true }, { seat: 0, night: true }, { seat: 0, secret: true }]) for (const out of [false, true]) for (const key of ['ai_failed', 'ai_bad_action', 'line_down']) {
      const b = statusOf({ turn: { status, charge, canRetry, canRecheck: !canRetry, canSwitchModel: true, failedStops: canRetry ? 0 : 2, error: { key, code: 'X' } }, waited: 0, idle: 0, out, ...at, ...x }, say(lang));
      if (b) assert.doesNotMatch([b.title, b.lead, b.body].join(' '), CHARGE, `${lang} ${status} ${JSON.stringify({ ...x, ...at })}`);
    }
});

test('the details tell what is known of the charge', () => {
  const more = (turn, x = {}) => statusOf({ turn: { canRetry: true, error: { code: 'X' }, ...turn }, seat: 3, ...x }, w).more;
  for (const status of ['failed_uncharged', 'insufficient', 'tool_unsupported']) assert.match(more({ status, charge: 'none' }), /這次沒有扣積分/, status);
  assert.match(more({ status: 'failed_charged', charge: 'some' }), /這次已扣積分/);
  assert.match(more({ status: 'failed_charged', charge: 'unknown' }), /可能已扣積分/);
  assert.match(more({ status: 'needs_reconcile' }), /可能已扣積分/);
  assert.match(more({ status: 'rate_limited' }), /沒有扣積分/);
  assert.match(more({ status: 'needs_reconcile' }, { paused: true }), /可能已扣積分/);
  assert.match(more({ status: 'ready' }, { paused: true }), /沒有扣積分/);
  assert.match(more({ status: 'failed_charged', charge: 'some' }, { why: '原因' }), /已扣積分/);
  // At night a charge would say that somebody was at work: the records tell of it after dawn.
  for (const x of [{}, { checked: true }, { paused: true }]) assert.match(more({ status: 'failed_charged', charge: 'some' }, { night: true, seat: 0, ...x }), /天亮後/);
  assert.doesNotMatch(more({ status: 'failed_uncharged', charge: 'none' }, { night: true, seat: 0, why: '原因' }), /扣/);
});

test('a check says that the seats after it go on, and promises nothing about their charge', () => {
  const b = statusOf({ turn: { status: 'running' }, seat: 3, checking: true }, w);
  assert.match(b.title, /3號/); assert.match(b.body, /接著進行/); assert.match(b.more, /照常扣積分/);
  for (const lang of Object.keys(TEXT)) assert.doesNotMatch(JSON.stringify(TEXT[lang]), /不會再扣|不会再扣|charges nothing|追加消費しません/, lang);
});

test('a line out of service names the seat by day, never at night, and offers another model first', () => {
  const at = (x) => statusOf({ turn: { status: 'failed_uncharged', charge: 'none', canRetry: true, canSwitchModel: true, error: { key: 'line_down', code: 'X' } }, why: '這條線路暫時不能用。', ...x }, w);
  const day = at({ seat: 3, speech: true }), night = at({ seat: 0, night: true });
  assert.match(day.title, /3號/); assert.match(day.body, /線路/); assert.doesNotMatch(night.title + night.body + night.more, /\d號/);
  for (const b of [day, night]) assert.deepEqual([b.main[0], b.side[0]], ['model', 'retry']);
});

test('only a line known to be out of service is called that', () => {
  const at = (line) => statusOf({ turn: { status: 'ready' }, seat: 3, paused: true, line }, w).body;
  assert.match(at({ model: 'M', down: true }), /沒有服務/);
  assert.doesNotMatch(at({ model: 'M' }), /沒有服務/);
});

test('the check is over when its answer is in, not when the seats after it are done', () => {
  const t = createTaking();
  t.see('needs_reconcile'); assert.equal(t.on, false);
  t.see('running'); assert.equal(t.on, true, 'by a press or by itself');
  t.see('running'); assert.equal(t.on, true);
  t.see('failed_uncharged'); assert.deepEqual([t.on, t.checked], [false, true]);
  t.see('running'); assert.deepEqual([t.on, t.checked], [false, false], 'the seats after it');
  t.see('failed_uncharged'); assert.equal(t.checked, false, 'a seat that failed later was not the one checked');
  t.see('ready'); t.see('running'); assert.equal(t.on, false, 'a turn of its own');
});

test('a check pressed on a kept failure counts too, also when it needs no call', () => {
  const t = createTaking();
  t.see('failed_uncharged'); t.press(); t.see('running'); assert.equal(t.on, true);
  t.see('failed_uncharged'); t.pressed('failed_uncharged'); assert.equal(t.checked, true);
  t.see('ready'); assert.equal(t.checked, false);
  t.see('failed_uncharged'); t.press(); t.pressed('failed_uncharged'); assert.equal(t.checked, true);
  t.see('running'); assert.equal(t.on, false, 'the press is spent');
});

test('stopped or failed for any cause, a switch asks about the other seats of the line', () => {
  const src = readFileSync(new URL('../cards/wolf6/app.mjs', import.meta.url), 'utf8'), body = src.slice(src.indexOf('async function switchModel()'), src.indexOf('async function goOn('));
  assert.match(body, /others = sameLine\(/);
});

test('a check that lasts offers a way out, and skipping to the vote says how many are left', () => {
  const base = { turn: { status: 'running' }, seat: 0, night: true, checking: true }, w = (k, v) => (v?.n ? `${k}:${v.n}` : k);
  const soon = statusOf({ ...base, checkedFor: 10 }, w), late = statusOf({ ...base, checkedFor: 40 }, w);
  assert.equal(soon.main, null); assert.deepEqual(late.main, ['stop', 'top.stop']);
  assert.equal(late.title, soon.title, 'at night it still names nobody'); assert.ok(late.info && late.own, 'the page keeps its own button');
  const skip = (left) => statusOf({ turn: { status: 'running' }, seat: 3, out: true, toVote: { left } }, w);
  assert.equal(skip(4).body, 'status.tovote.body:4'); assert.equal(skip(0).body, 'status.tovote.last'); assert.equal(skip(4).main[0], 'ffoff');
  assert.equal(statusOf({ turn: { status: 'failed_uncharged', canRetry: true }, seat: 3, speech: true, toVote: { left: 4 } }, w).main[0], 'retry', 'trouble comes first');
});

test('no deal while the match before is still being written', () => {
  const src = readFileSync(new URL('../cards/wolf6/app.mjs', import.meta.url), 'utf8'), body = src.slice(src.indexOf('  function deal() {'), src.indexOf('  function confirmPick('));
  assert.match(body, /if \(.*\bstarting\) return;/);
  for (const lang of Object.keys(TEXT)) assert.notEqual(TEXT[lang]['setup.saving'], TEXT[lang]['setup.deal']);
});

test('a stop pressed while a step is checked holds when the match is read back', () => {
  assert.equal(stopHolds({ paused: true, flying: true, moving: false }), true);
  assert.equal(stopHolds({ paused: false, flying: true, moving: false }), false, 'nothing was stopped');
  assert.equal(stopHolds({ paused: true, flying: false, moving: false }), false, 'another save was opened');
  assert.equal(stopHolds({ paused: true, flying: true, moving: true }), false, 'another chat was opened');
  const src = readFileSync(new URL('../cards/wolf6/app.mjs', import.meta.url), 'utf8'), body = src.slice(src.indexOf('  function resume({'), src.indexOf('  function sayWhere('));
  assert.match(body, /stopHolds\(/); assert.doesNotMatch(body, /paused = false/);
});

test('a stop the player pressed is still there when the page is opened again', () => {
  assert.equal(stopKept({ noted: true, loaded: false }), true);
  assert.equal(stopKept({ noted: undefined, loaded: false }), false, 'a call that failed is not called a stop');
  assert.equal(stopKept({ noted: true, loaded: true }), false, 'a save opened starts without it');
  const app = readFileSync(new URL('../cards/wolf6/app.mjs', import.meta.url), 'utf8');
  const sets = [...app.slice(app.indexOf('function loadNotes()')).matchAll(/(?<![\w.])paused = ([^=;][^;]*);/g)].map((m) => m[1]);
  assert.deepEqual(sets, ['stopped', 'stay', 'true'], 'only hold() and a load change it, so the note cannot be left behind');
});

test('the panel over a match that cannot be read covers the top bar too, or its own way out is half hidden', () => {
  const z = (sel) => Number(STYLE.split('\n').find((l) => l.startsWith(sel + '{'))?.match(/z-index:(\d+)/)?.[1]);
  assert.ok(z('.hr-card-wolf>.hr-game-barrier') > z('.hr-card-wolf #wf-top'));
});
