// Channel tables: the seats' memory is the platform card stream; the table only builds what
// to append and keeps its own bounded record for the screen and the rules.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createTableState,
  attachTable,
  defineTableStep,
  tableChannel,
  channelInstanceKey,
  assertContextConfig,
  makeInstanceKey,
  CHANNEL_TEXT_MAX_BYTES,
} from '../src/index.mjs';

const seats = () => [
  { seatId: 'p1', isHuman: true, channels: ['public'] },
  { seatId: 's2', isHuman: false, contextId: 'ai_1', channels: ['public', 'wolves', 'private:s2'], label: '二號' },
  { seatId: 's3', isHuman: false, contextId: 'ai_2', channels: ['public', 'wolves', 'private:s3'] },
  { seatId: 's4', isHuman: false, contextId: 'ai_3', channels: ['public', 'private:s4'] },
];

const channelTable = (limits) => createTableState({ runId: 'run1', seats: seats(), channel: true, ...(limits ? { limits } : {}) });

test('channel seats keep one instance per declaration, independent of the run', () => {
  const state = channelTable();
  const t = attachTable(state);
  assert.equal(t.getInstanceKey('s2'), channelInstanceKey('ai_1'));
  assert.equal(t.getInstanceKey('p1'), null);
  t.branchRun('run2');
  assert.equal(t.getInstanceKey('s2'), channelInstanceKey('ai_1'), 'a load keeps the seat instance on a channel table');
  t.resetRun('run3');
  assert.equal(t.getInstanceKey('s3'), channelInstanceKey('ai_2'), 'a new game keeps it too');
  assert.equal(state.channel, 2, 'a new match counts up; a load does not');

  const plain = createTableState({ runId: 'run1', seats: seats() });
  const p = attachTable(plain);
  p.branchRun('run2');
  assert.equal(p.getInstanceKey('s2'), makeInstanceKey('run2', 's2'), 'tables without a channel still rotate');
  assert.equal(plain.channel, undefined);
});

test('channel tables need one declaration per AI seat', () => {
  assert.throws(() => createTableState({ runId: 'r', channel: true, seats: [
    { seatId: 'a', isHuman: false, contextId: 'ai_1' },
    { seatId: 'b', isHuman: false, contextId: 'ai_1' },
  ] }), /used by two seats/);
  assert.throws(() => createTableState({ runId: 'r', channel: true, seats: [{ seatId: 'a', isHuman: false }] }), /needs a contextId/);
});

test('outbox tags public events "public" and private ones with the seeing seats\' context ids', () => {
  const state = channelTable();
  const t = attachTable(state);
  t.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 'p1', text: '我是預言家' });
  t.pushEvent({ round: 1, phase: 'night', channel: 'wolves', speaker: 's2', text: '殺四號' });
  t.pushThought('s4', { round: 1, phase: 'night', text: '二號可疑' });
  t.pushEvent({ round: 1, phase: 'night', channel: 'private:p1', speaker: 'system', text: '你查驗了二號' });
  const out = t.channelOutbox();
  assert.deepEqual(out.events.map((e) => e.audience), [['public'], ['ai_1', 'ai_2'], ['ai_3']],
    'an event only a human can see is not sent');
  assert.deepEqual(out.seqs, [1, 2, 3]);
  assert.equal(out.through, 4);
  assert.equal(out.events[1].speaker, '二號', 'speaker is the seat label');
  assert.equal(out.events[0].speaker, 'p1');
  assert.deepEqual(JSON.parse(out.events[0].text), { round: 1, phase: 'day', channel: 'public', from: 'p1', kind: 'speech', text: '我是預言家' });
  assert.equal(out.events[2].kind, 'thought');

  assert.deepEqual(t.channelOutbox(out.through).events, [], 'nothing after what was written');
  t.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 's3', text: '我不是狼', kind: 'speech' });
  assert.deepEqual(t.channelOutbox(out.through).seqs, [5]);
  assert.deepEqual(t.channelOutbox(2).seqs, [3, 5]);
});

test('events recorded after a seat dies no longer reach it on private channels', () => {
  const state = channelTable();
  const t = attachTable(state);
  t.eliminateSeat('s3');
  t.pushEvent({ round: 2, phase: 'night', channel: 'wolves', speaker: 's2', text: '只剩我' });
  assert.deepEqual(t.channelOutbox().events[0].audience, ['ai_1']);
});

test('kinds outside the stream alphabet go out as "event"', () => {
  const t = attachTable(channelTable());
  t.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 'system', kind: '天亮', text: '天亮了' });
  assert.equal(t.channelOutbox().events[0].kind, 'event');
});

test('a brief is sent as is to its seat only and survives eviction and resets', () => {
  const state = channelTable({ maxEvents: 3 });
  const t = attachTable(state);
  t.pushBrief('s2', { role: '狼人', persona: '冷靜' });
  assert.throws(() => t.pushBrief('p1', { role: 'x' }), /human seat/);
  assert.throws(() => t.pushBrief('s3', { systemPrompt: 'x' }), /forbidden/);
  assert.throws(() => t.pushBrief('s3', 'x'.repeat(CHANNEL_TEXT_MAX_BYTES + 1)), /exceeds/);
  const first = t.channelOutbox();
  assert.deepEqual(first.events, [{ kind: 'brief', audience: ['ai_1'], speaker: 'system', text: '{"role":"狼人","persona":"冷靜"}' }]);
  for (let i = 0; i < 6; i += 1) {
    t.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 's3', text: `發言${i}` });
  }
  assert.equal(state.events.length, 3);
  assert.equal(state.events[0].kind, 'brief', 'the brief is never evicted');
  assert.equal(t.publicView().events.some((e) => e.kind === 'brief'), false, 'briefs never reach the public view');

  const again = t.channelOutbox(0);
  assert.equal(again.events[0].kind, 'brief', 'a fresh stream gets the brief again, first');
  assert.deepEqual(again.events.slice(1).map((e) => JSON.parse(e.text).text), ['發言4', '發言5']);
});

test('long text is cut to fit one stream event, for JSON and string rows', () => {
  const state = channelTable({ maxTextChars: 4000 });
  const t = attachTable(state);
  t.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 's2', text: '長'.repeat(1500) });
  const [json] = t.channelOutbox().events;
  assert.ok(Buffer.byteLength(json.text) <= CHANNEL_TEXT_MAX_BYTES);
  assert.match(JSON.parse(json.text).text, /^長+…$/);
  const [line] = t.channelOutbox(0, { row: (e) => `D${e.round} ${e.speaker}：${e.text}` }).events;
  assert.ok(Buffer.byteLength(line.text) <= CHANNEL_TEXT_MAX_BYTES);
  assert.match(line.text, /^D1 s2：長+…$/);
});

test('snapshot and restore keep the match number; states without one still load', () => {
  const snap = attachTable(channelTable()).snapshot();
  assert.equal(snap.channel, 1);
  const plain = createTableState({ runId: 'run1', seats: seats() });
  const p = attachTable(plain);
  p.restore(snap);
  assert.equal(plain.channel, 1);
  p.restore(createTableState({ runId: 'run1', seats: seats() }));
  assert.equal(plain.channel, undefined);
  assert.throws(() => attachTable({ ...snap, channel: { on: 1 } }), /match number/);
});

test('a channel step sends only now when the stream is there, and the delta when it is not', () => {
  const state = { table: channelTable() };
  const t = attachTable(state.table);
  t.pushBrief('s2', { role: '狼人' });
  t.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 'p1', text: 'hi' });
  const step = defineTableStep({ seatId: 's2', context: 'ai_1', purpose: 'speak', input: 'channel', now: () => ({ task: 'speak', seatId: 'x' }) });
  assert.equal(step.tableInput, 'channel');
  assert.deepEqual(step.vars(state, null, { channels: true }), { task: 'speak', seatId: 's2', alive: true, aliveSeats: ['p1', 's2', 's3', 's4'] });
  const offline = step.vars(state, null, { channels: false });
  assert.equal(offline.task, 'speak');
  assert.deepEqual(offline.delta.map((e) => e.kind), ['brief', 'speech'], 'without a stream the seat gets its delta, brief first');
  const snap = defineTableStep({ seatId: 's2', context: 'ai_1', purpose: 'speak', input: 'channel', withoutChannel: 'snapshot', now: () => ({ task: 'speak' }) });
  assert.deepEqual(Object.keys(snap.vars(state, null, {})), ['brief', 'chronicle', 'now']);
  assert.throws(() => defineTableStep({ context: 'ai_1', purpose: 'x', input: 'channel', extraVars: () => ({}) }), /not extraVars/);
  assert.throws(() => defineTableStep({ context: 'ai_1', purpose: 'x', input: 'channel', withoutChannel: 'none' }), /withoutChannel/);
});

test('assertContextConfig checks a channel declaration selects public and the seat', () => {
  const step = defineTableStep({ seatId: 's2', context: 'ai_1', purpose: 'speak', input: 'channel' });
  const ok = { id: 'ai_1', assembly: 'platform', history: { from: 'channel', select: { audience: ['public', 'ai_1'] }, render: '{{text}}' } };
  assert.equal(assertContextConfig(ok, step), true);
  assert.throws(() => assertContextConfig({ ...ok, history: 'append' }, step), /from: "channel"/);
  assert.throws(() => assertContextConfig({ ...ok, history: { ...ok.history, select: { audience: ['public'] } } }, step), /\["public", "ai_1"\]/);
  assert.throws(() => assertContextConfig({ ...ok, history: { ...ok.history, render: '{{speaker}}' } }, step), /render/);
  assert.throws(() => assertContextConfig({ ...ok, history: { ...ok.history, fold: { marker: 'dawn' } } }, step), /fold/);
});

test('tableChannel adapts a channel table for game-core and ignores other tables', () => {
  const adapter = tableChannel({ row: (e) => `${e.speaker}：${e.text}` });
  const state = { table: channelTable() };
  attachTable(state.table).pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 'p1', text: 'hi' });
  const out = adapter.outbox(state, 0);
  assert.equal(out.events[0].text, 'p1：hi');
  assert.deepEqual(adapter.outbox(state, out.through).events, []);
  assert.equal(adapter.outbox({ table: createTableState({ runId: 'r', seats: seats() }) }), null);
  assert.equal(adapter.outbox({}), null);
});

test('the outbox says when the table is no longer the line the stream holds', () => {
  const state = channelTable({ maxEvents: 4 });
  const t = attachTable(state);
  t.pushBrief('s2', { role: 'wolf' });
  t.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 'p1', text: 'hello' });
  const first = t.channelOutbox(0);
  assert.equal(first.ids.length, 2);
  assert.equal(first.tail, first.ids.at(-1));
  assert.equal(first.stale, false);
  assert.equal(t.channelOutbox(first.through, { at: first.tail }).stale, false, 'the same table');

  const other = channelTable();
  attachTable(other).pushBrief('s2', { role: 'seer' });
  attachTable(other).pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 'p1', text: 'hello' });
  assert.equal(attachTable(other).channelOutbox(first.through, { at: first.tail }).stale, true,
    'the same last line after a different one is another line');
  assert.equal(attachTable(other).channelOutbox(9, { at: first.tail }).stale, true, 'a seq the table never reached');

  for (let i = 0; i < 5; i++) t.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 'p1', text: `more ${i}` });
  assert.ok(!state.events.some((e) => e.seq === first.through), 'the marked event is evicted');
  assert.equal(t.channelOutbox(first.through, { at: first.tail }).stale, false, 'an evicted event is not a mismatch');

  t.resetRun('run2');
  t.pushBrief('s2', { role: 'wolf' });
  t.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 'p1', text: 'hello' });
  assert.equal(t.channelOutbox(first.through, { at: first.tail }).stale, true, 'the next match is a new stream');
});

test('only an event every AI seat could see goes out as public', () => {
  const state = channelTable();
  const t = attachTable(state);
  t.setSeatChannels('s3', ['wolves']);
  t.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 'p1', text: 'not for s3' });
  t.eliminateSeat('s4');
  t.setSeatChannels('s3', ['public', 'wolves']);
  t.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 'p1', text: 's4 is gone' });
  const { events } = t.channelOutbox(0);
  assert.deepEqual(events.map((e) => e.audience), [['ai_1', 'ai_3'], ['ai_1', 'ai_2']]);
});

test('a channel table refuses a seat named public and more than 16 AI seats; text loses NUL', () => {
  assert.throws(() => createTableState({ runId: 'r', channel: true, seats: [
    { seatId: 's1', isHuman: false, contextId: 'public' }] }), /cannot use contextId "public"/);
  const many = Array.from({ length: 17 }, (_, i) => ({ seatId: `s${i}`, isHuman: false, contextId: `ai_${i}` }));
  assert.throws(() => createTableState({ runId: 'r', channel: true, seats: many }), /at most 16 AI seats/);
  const t = attachTable(channelTable());
  t.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 'p1', text: 'a\u0000b' });
  assert.doesNotMatch(t.channelOutbox(0, { row: (e) => e.text }).events[0].text, /\u0000/);
});
