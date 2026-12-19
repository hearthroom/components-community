// How big a save slot gets in a long 12-seat game. The state mimics a werewolf table at its
// 44 KB cap: every speech is distinct Chinese text (drawn at random, which compresses worse
// than real speech), each event carries its 12-seat audience. Every write of the slot is
// measured as stored; the largest must stay under 48 KB (75% of the 64 KB limit).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { fixture } from '../conformance/fixture.mjs';
import { decodeSlot, storedBytes } from '../src/slot-codec.mjs';
import { canonical } from '../src/state.mjs';

const SEATS = Array.from({ length: 12 }, (_, i) => 'seat' + (i + 1));
const TABLE_CAP = 44 * 1024;
const GATE = 48 * 1024;
const size = (value) => Buffer.byteLength(canonical(value));

function prng(seed) {
  let x = seed >>> 0;
  return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 2 ** 32; };
}
const pick = prng(7);
const speech = () => Array.from({ length: 60 + Math.floor(pick() * 90) }, () => String.fromCharCode(0x4e00 + Math.floor(pick() * 0x51a5))).join('');

function definition() {
  return {
    id: 'size-wolf',
    saveVersion: 1,
    initial: (seed) => ({
      seed, day: 1, phase: 'day',
      seats: SEATS.map((id, i) => ({ id, alive: true, role: ['wolf', 'seer', 'witch', 'villager'][i % 4], persona: speech() + speech() })),
      secret: { log: [] },
      table: { runId: 'run-' + seed, nextSeq: 1, evictedThroughSeq: 0, events: [], cursors: Object.fromEntries(SEATS.map((id) => [id, 0])) },
    }),
    commands: {
      speak: {
        description: 'Say something at the table',
        schema: { type: 'object', required: ['seat', 'text'], additionalProperties: false,
          properties: { seat: { type: 'string' }, text: { type: 'string', maxLength: 400 } } },
        apply(state, { seat, text }) {
          const t = state.table;
          const push = (event) => t.events.push({ seq: t.nextSeq++, round: state.day, phase: state.phase, audience: SEATS.slice(), ...event });
          push({ speaker: seat, kind: 'speech', channel: 'public', text });
          if (t.nextSeq % 5 === 0) {
            push({ speaker: 'system', kind: 'intel', channel: 'public', text: `第 ${state.day} 天投票結果：${seat} 出局。`, action: { kind: 'exile', target: seat } });
            state.secret.log.push({ day: state.day, by: seat, check: SEATS[t.nextSeq % 12] });
            state.day += 1;
          }
          while (Buffer.byteLength(JSON.stringify(t)) > TABLE_CAP) t.evictedThroughSeq = t.events.shift().seq;
          t.cursors[seat] = t.nextSeq - 1;
          return [{ type: 'spoke' }];
        },
      },
    },
    project: (state) => ({ day: state.day }),
    steps: {
      speak: { version: 1, channel: 'context', context: 'turn', tool: 'speak', purpose: 'speak',
        fallback: () => ({ name: 'speak', args: { seat: 'seat1', text: '……' } }) },
    },
  };
}

for (const mode of ['compact', 'batch']) test(`a 12-seat game at its table cap stays under 48 KB a slot on every write (${mode} turns)`, async () => {
  const f = fixture();
  let n = 0;
  f.sdk.context.run = async (id, vars) => ({
    status: 'complete', text: 'ok', charged: 2, settled: true,
    toolCall: { valid: true, name: 'speak', args: { seat: SEATS[n++ % 12], text: speech() } },
  });
  const sizes = [];
  const set = f.sdk.save.set;
  f.sdk.save.set = async (key, value) => {
    if (key.startsWith('hg-s')) sizes.push({ bytes: storedBytes(value), value });
    return set(key, value);
  };
  // Each save is ten seconds apart on the clock, so the 20-writes-a-minute limit never makes
  // this test wait; what is measured is unchanged.
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => (clock += 10_000);
  test.after?.(() => { Date.now = realNow; });
  const game = createGame(definition(), f.sdk, { seed: 'size', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  for (let turn = 0; turn < 50; turn++) {
    const plan = await game.turn.plan([{ step: 'speak' }, { step: 'speak' }, { step: 'speak' }, { step: 'speak' }]);
    const result = await game.turn.run(plan, mode === 'batch' ? { maxCharge: 20 } : undefined);
    assert.ok(result.rows.every((row) => row.status === 'applied'), `turn ${turn}`);
  }
  const saved = await game.save.checkpoint();
  assert.equal(saved.ok, true, `the end-of-game checkpoint fits: ${JSON.stringify(saved).slice(0, 80)}`);
  Date.now = realNow;

  const state = game.state;
  assert.ok(size(state.table) > TABLE_CAP - 1024, `the table reached its cap (${size(state.table)} B)`);
  const largest = sizes.reduce((a, b) => (b.bytes > a.bytes ? b : a));
  const { body } = decodeSlot(largest.value);
  const fields = Object.fromEntries(Object.entries(body.keys).map(([key, value]) => [key, size(value)]));
  console.log(`${mode}: slot writes ${sizes.length}; largest ${largest.bytes} B stored (${(largest.bytes / 655.36).toFixed(1)}% of 64 KB);` +
    ` state ${size(state)} B, table ${size(state.table)} B (${state.table.events.length} events);` +
    ` inside the largest slot, uncompressed: ${JSON.stringify(fields)}`);
  assert.ok(largest.bytes <= GATE, `largest slot ${largest.bytes} B exceeds ${GATE} B`);
});

// Loading an earlier save is a replay from that point: a seat built from the table state sees
// the days before the save and nothing of what came after it in the replaced game.
test('after loading an earlier save, every seat input has the days before it and none after', async () => {
  const f = fixture();
  let n = 0;
  const said = [];
  const inputs = [];
  f.sdk.context.run = async (id, vars) => {
    inputs.push(vars);
    const text = `第${n}句` + speech();
    said.push(text);
    return { status: 'complete', text: 'ok', charged: 2, settled: true,
      toolCall: { valid: true, name: 'speak', args: { seat: SEATS[n++ % 12], text } } };
  };
  const def = definition();
  def.steps.speak.vars = (state) => ({ chronicle: state.table.events.map((event) => event.text) });
  const game = createGame(def, f.sdk, { seed: 'amnesia', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  const speakTurn = async () => game.turn.run(await game.turn.plan([{ step: 'speak' }]));
  for (let i = 0; i < 4; i++) await speakTurn();
  await game.slots.saveAs('hg-s1');
  const before = said.slice();
  for (let i = 0; i < 4; i++) await speakTurn();
  const replaced = said.slice(before.length);
  await game.slots.load('hg-s1');
  const sent = inputs.length;
  await speakTurn();
  const input = inputs[sent];
  for (const line of before) assert.ok(input.chronicle.includes(line), 'remembers what came before the save');
  for (const line of replaced) assert.ok(!input.chronicle.includes(line), 'knows nothing of the replaced game');
});
