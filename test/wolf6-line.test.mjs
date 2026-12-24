import test from 'node:test';
import assert from 'node:assert/strict';
import { sameLine, heldLabels } from '../cards/wolf6/line.mjs';
import { statusOf, holds } from '../cards/wolf6/status.mjs';
import { TEXT } from '../cards/wolf6/text.mjs';

const seat = (ctx, modelId, x = {}) => ({ ctx, modelId, label: modelId ?? '', dead: false, ...x });
const w = (k, v = {}) => TEXT['zh-Hant'][k].replace(/\{(\w+)\}/g, (_, x) => v[x]);

test('a dead line offers the other seats on it, and leaves other models alone', () => {
  const seats = [seat('ai_1', 'a'), seat('ai_2', 'a'), seat('ai_3', 'b'), seat('ai_4', null)];
  assert.deepEqual(sameLine(seats, 'ai_1', 'a', 'c'), ['ai_2']);
  assert.deepEqual(sameLine(seats, 'ai_4', null, 'c'), null, 'nobody else follows the chat');
  assert.deepEqual(sameLine([...seats, seat('ai_5', null)], 'ai_4', null, 'c'), ['ai_5'], 'seats that follow the chat are one line');
  assert.equal(sameLine(seats, 'ai_3', 'b', 'c'), null, 'nobody else on it');
  assert.equal(sameLine(seats, 'ai_1', 'a', 'a'), null, 'the same model was picked again');
});

test('seats already out go along but are no reason to ask', () => {
  const seats = [seat('ai_1', 'a'), seat('ai_2', 'a', { dead: true })];
  assert.equal(sameLine(seats, 'ai_1', 'a', 'c'), null);
  assert.deepEqual(sameLine([...seats, seat('ai_3', 'a')], 'ai_1', 'a', 'c'), ['ai_2', 'ai_3']);
});

test('a seat switched in secret still counts as what its label says', () => {
  const seats = [seat('ai_1', 'a'), seat('ai_2', 'c', { label: 'a', kept: true })];
  assert.deepEqual(sameLine(seats, 'ai_1', 'a', 'c'), [], 'asked, though nothing is left to switch: not asking would tell');
});

test('by day a label held from the night moves with the line it names', () => {
  const seats = [seat('ai_1', 'a'), seat('ai_2', 'c', { label: 'a', kept: true }), seat('ai_3', 'c', { label: 'b', kept: true }), seat('ai_4', 'a')];
  assert.deepEqual(heldLabels(seats, 'ai_1'), ['ai_2']);
});

test('the question takes the place of the error and names no seat or number', () => {
  const turn = { status: 'failed_uncharged', charge: 'none', canRetry: true, canSwitchModel: true, error: { code: 'HR-AI-FAILED' } };
  for (const night of [false, true]) {
    const b = statusOf({ turn, seat: 3, night, line: { model: '曙光' } }, w);
    assert.deepEqual([b.main[0], b.side[0]], ['lineall', 'lineone']);
    assert.equal(holds(b), true);
    assert.match(b.title, /曙光/);
    assert.doesNotMatch(b.title + b.body, /\d/);
  }
  assert.match(statusOf({ turn, seat: 3, line: { model: '' } }, w).title, /跟隨聊天模型/);
  assert.equal(statusOf({ turn, seat: 3 }, w).main[0], 'retry');
});

test('every language has the question', () => {
  for (const [lang, t] of Object.entries(TEXT)) for (const k of ['line.title', 'line.titleFollow', 'line.body', 'line.all', 'line.one', 'line.some']) assert.ok(t[k], `${lang} ${k}`);
});

test('the switched notice goes once another seat is answering', () => {
  const at = (seat, x = {}) => statusOf({ turn: { status: 'running' }, seat, switched: 1, waited: 3, ...x }, w)?.title ?? '';
  assert.match(at(1), /1號已換模型/);
  assert.doesNotMatch(at(2), /已換模型/);
  assert.match(at(0, { night: true }), /^已換模型/);
});

test('a step with no seat left to answer is not put on the player or on the night', () => {
  const turn = { status: 'needs_reconcile', charge: 'unknown', canRecheck: true, error: { code: 'X' } };
  assert.equal(statusOf({ turn, seat: 0 }, w).title, '還不確定這一步完成了沒有');
  assert.equal(statusOf({ turn, seat: 0, checking: true }, w).title, '正在確認這一步');
  assert.equal(statusOf({ turn, seat: 5 }, w).title, '還不確定5號答完了沒有');
  assert.equal(statusOf({ turn, seat: 0, night: true, checking: true }, w).title, '正在確認夜晚的這一步');
});
