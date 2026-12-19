// Snapshot seat input: one call carries the seat's whole chronicle, laid out so a provider's
// prefix cache reuses everything up to the seat's previous request.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMultiContextTable, attachTable, createTableState, defineTableStep, assertContextConfig,
  DEFAULT_CHRONICLE_STEP, defaultChronicleRow,
} from '../src/index.mjs';

const seats = () => [
  { seatId: 'seat_1', isHuman: true, channels: ['public'] },
  { seatId: 'seat_2', isHuman: false, contextId: 'ai_1', channels: ['public', 'private:seat_2'] },
  { seatId: 'seat_3', isHuman: false, contextId: 'ai_2', channels: ['public', 'wolves', 'private:seat_3'] },
  { seatId: 'seat_4', isHuman: false, contextId: 'ai_3', channels: ['public', 'wolves', 'private:seat_4'] },
];
// The platform's encoding of card context input: JSON with keys sorted at every level.
function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  return JSON.stringify(v ?? null);
}
const say = (t, speaker, text, extra = {}) => t.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker, kind: 'speech', text, ...extra });
// game-core adds these after vars() returns.
const sent = (vars, n) => ({ ...vars, hg: { execution: 'e', base: { g: n }, operation: `op${n}` } });

test('the top level is brief, chronicle, now: author keys cannot sort ahead of the stable part', () => {
  const t = createMultiContextTable({ runId: 'r1', seats: seats() });
  say(t, 'seat_1', 'hello');
  const v = sent(t.buildSeatInput('seat_2', { brief: { role: 'seer', zz: 1 }, now: { aaa: 'turn 1', task: 'speak' } }), 1);
  assert.deepEqual(Object.keys(v).sort(), ['brief', 'chronicle', 'hg', 'now']);
  const text = canonical({ ...v, hgRepair: 'x' });
  assert.ok(text.indexOf('"brief"') < text.indexOf('"chronicle"'));
  assert.ok(text.indexOf('"chronicle"') < text.indexOf('"hg"'));
  assert.ok(text.indexOf('"hgRepair"') < text.indexOf('"now"'));
  assert.ok(text.indexOf('"aaa"') > text.indexOf('"now"'), 'a volatile author key stays in now');
  assert.equal(v.brief.seatId, 'seat_2');
  assert.equal(v.now.alive, true);
});

test('a seat\'s next request starts with its previous one, up to the end of the chronicle', () => {
  const t = createMultiContextTable({ runId: 'r1', seats: seats() });
  const brief = { role: 'seer', persona: 'calm' };
  say(t, 'seat_1', 'I am a villager');
  t.pushEvent({ round: 1, phase: 'night', channel: 'private:seat_2', speaker: 'system', kind: 'intel', text: 'seat_3 is a wolf', target: 'seat_3' });
  const first = canonical(sent(t.buildSeatInput('seat_2', { brief, now: { task: 'speak', day: 1 } }), 1));
  say(t, 'seat_3', 'seat_2 is lying');
  say(t, 'seat_4', 'agree with 3');
  const second = canonical(sent(t.buildSeatInput('seat_2', { brief, now: { task: 'vote', day: 2 } }), 2));
  const reusable = first.slice(0, first.indexOf(']', first.indexOf('"chronicle"')));
  assert.ok(second.startsWith(reusable), 'brief and the earlier chronicle are an exact prefix');
  assert.ok(reusable.length > first.length / 2);
});

test('only what the seat could see, up to its elimination; private thoughts stay with their author', () => {
  const t = createMultiContextTable({ runId: 'r1', seats: seats() });
  t.pushEvent({ round: 1, phase: 'night', channel: 'wolves', speaker: 'seat_3', kind: 'speech', text: 'WOLF_PLAN' });
  t.pushThought('seat_3', { round: 1, phase: 'night', text: 'MY_THOUGHT' });
  t.pushEvent({ round: 1, phase: 'night', channel: 'private:seat_2', speaker: 'system', kind: 'intel', text: 'SEER_INTEL' });
  const seer = JSON.stringify(t.buildSeatInput('seat_2', {}));
  const wolf = JSON.stringify(t.buildSeatInput('seat_4', {}));
  assert.ok(seer.includes('SEER_INTEL') && !seer.includes('WOLF_PLAN') && !seer.includes('MY_THOUGHT'));
  assert.ok(wolf.includes('WOLF_PLAN') && !wolf.includes('MY_THOUGHT') && !wolf.includes('SEER_INTEL'));
  assert.ok(JSON.stringify(t.buildSeatInput('seat_3', {})).includes('MY_THOUGHT'));
  t.eliminateSeat('seat_2');
  say(t, 'seat_1', 'AFTER_DEATH');
  const gone = t.buildSeatInput('seat_2', {});
  assert.ok(!JSON.stringify(gone).includes('AFTER_DEATH'));
  assert.equal(gone.now.alive, false);
});

test('unseen counts the chronicle lines after the seat\'s cursor', () => {
  const t = createMultiContextTable({ runId: 'r1', seats: seats() });
  say(t, 'seat_1', 'a');
  say(t, 'seat_3', 'b');
  assert.equal(t.buildSeatInput('seat_2', {}).now.unseen, 2);
  t.beginSeatTurn('seat_2');
  t.endSeatTurn({ advanceCursor: true });
  assert.equal(t.buildSeatInput('seat_2', {}).now.unseen, 0);
  say(t, 'seat_4', 'c');
  assert.equal(t.buildSeatInput('seat_2', {}).now.unseen, 1);
  t.beginSeatTurn('seat_2');
  t.endSeatTurn({ advanceCursor: false });
  assert.equal(t.buildSeatInput('seat_2', {}).now.unseen, 1, 'a failed turn keeps its unseen lines');
});

test('eviction moves the chronicle\'s first line in steps, so the cached prefix survives most new events', () => {
  const state = createTableState({ runId: 'r1', seats: seats(), limits: { maxEvents: 30 } });
  const t = attachTable(state);
  const heads = [];
  for (let i = 0; i < 90; i++) {
    say(t, 'seat_1', `line ${i}`);
    const v = t.buildSeatInput('seat_2', { chronicleStep: 10 });
    heads.push(v.chronicle[0].text);
    if (state.evictedThroughSeq > 0) assert.equal(v.now.olderOmitted, true);
    else assert.equal(v.now.olderOmitted, undefined);
  }
  const changes = heads.filter((h, i) => i > 0 && h !== heads[i - 1]).length;
  assert.ok(changes <= 7, `the first line changed ${changes} times in 90 events`);
  assert.equal(DEFAULT_CHRONICLE_STEP, 24);
});

test('author keys that could carry card secrets are refused in brief, now and rows', () => {
  const t = createMultiContextTable({ runId: 'r1', seats: seats() });
  say(t, 'seat_1', 'a');
  assert.throws(() => t.buildSeatInput('seat_2', { brief: { systemPrompt: 'x' } }), /forbidden/);
  assert.throws(() => t.buildSeatInput('seat_2', { now: { worldbook: [] } }), /forbidden/);
  assert.throws(() => t.buildSeatInput('seat_2', { row: (e) => ({ ...e, preset: 'x' }) }), /forbidden/);
  const v = t.buildSeatInput('seat_2', { brief: { seatId: 'seat_4' }, now: { alive: false, unseen: 99 } });
  assert.equal(v.brief.seatId, 'seat_2', 'the table owns seatId');
  assert.equal(v.now.alive, true);
  assert.equal(v.now.unseen, 1);
});

test('the default row keeps who, what and to whom, never seq or audience', () => {
  const t = createMultiContextTable({ runId: 'r1', seats: seats() });
  say(t, 'seat_3', 'vote 4', { target: 'seat_4' });
  const [line] = t.buildSeatInput('seat_2', {}).chronicle;
  assert.deepEqual(line, { round: 1, phase: 'day', channel: 'public', from: 'seat_3', kind: 'speech', text: 'vote 4', target: 'seat_4' });
  assert.equal(typeof defaultChronicleRow, 'function');
});

test('defineTableStep snapshot: vars is the seat input; wrong mixes and history settings are refused', () => {
  const state = { table: createTableState({ runId: 'r1', seats: seats() }) };
  attachTable(state.table).beginSeatTurn('seat_2');
  const step = defineTableStep({
    context: 'ai_1', tool: 'act', purpose: 'seat acts', input: 'snapshot',
    brief: (_s, _i, { seatId }) => ({ role: seatId === 'seat_2' ? 'seer' : 'x' }),
    now: () => ({ task: 'speak' }),
  });
  const v = step.vars(state, undefined);
  assert.deepEqual(Object.keys(v), ['brief', 'chronicle', 'now']);
  assert.equal(v.brief.role, 'seer');
  assert.equal(step.replay, 'none');
  assert.equal(step.tableInput, 'snapshot');
  assert.ok(assertContextConfig({ id: 'ai_1', history: 'none' }, step));
  assert.throws(() => assertContextConfig({ id: 'ai_1', history: 'append' }, step), /history: "none"/);
  const delta = defineTableStep({ context: 'ai_1', purpose: 'p' });
  assert.ok(assertContextConfig({ id: 'ai_1', history: 'append' }, delta));
  assert.throws(() => assertContextConfig({ id: 'ai_1', history: 'none' }, delta), /history: "append"/);
  assert.throws(() => defineTableStep({ context: 'ai_1', purpose: 'p', input: 'snapshot', extraVars: () => ({}) }), /brief and now/);
  assert.throws(() => defineTableStep({ context: 'ai_1', purpose: 'p', brief: () => ({}) }), /snapshot/);
  assert.throws(() => defineTableStep({ context: 'ai_1', purpose: 'p', input: 'full' }), /delta" or "snapshot/);
});
