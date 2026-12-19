// A channel table played through real game-core on a stand-in card stream: each seat hears
// only what it could see, nothing twice, and a load brings every seat back to the save.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGame } from '../../game-core/src/index.mjs';
import { fixture } from '../../game-core/conformance/fixture.mjs';
import { withChannel } from '../../game-core/test/support/channel-sdk.mjs';
import { attachTable, createTableState, defineTableStep, tableChannel, assertContextConfig } from '../src/index.mjs';

const AI = [['s2', 'ai_1'], ['s3', 'ai_2'], ['s4', 'ai_3']];
const decl = (id) => ({ id, assembly: 'platform', contextBudget: 1e6,
  history: { from: 'channel', select: { audience: ['public', id] }, render: '{{text}}' } });
const contexts = AI.map(([, id]) => decl(id));
const LIMITS = { value: null };

function definition() {
  const steps = {};
  for (const [seatId, context] of AI) {
    steps[`speak_${context}`] = defineTableStep({ seatId, context, tool: 'say', purpose: 'speak', input: 'channel',
      now: (state) => ({ day: state.day }) });
  }
  return {
    id: 'channel-table',
    saveVersion: 1,
    initial: () => ({ day: 1, table: null, limits: LIMITS.value }),
    commands: {
      setup: {
        description: 'Seat the table',
        schema: { type: 'object' },
        apply(state) {
          state.table = createTableState({ runId: 'm1', channel: true, ...(state.limits ? { limits: state.limits } : {}), seats: [
            { seatId: 'p1', isHuman: true, channels: ['public'] },
            { seatId: 's2', isHuman: false, contextId: 'ai_1', channels: ['public', 'wolves'] },
            { seatId: 's3', isHuman: false, contextId: 'ai_2', channels: ['public', 'wolves'] },
            { seatId: 's4', isHuman: false, contextId: 'ai_3', channels: ['public'] },
          ] });
          const t = attachTable(state.table);
          t.pushBrief('s2', { role: 'wolf' });
          t.pushBrief('s3', { role: 'wolf' });
          t.pushBrief('s4', { role: 'seer' });
          return [];
        },
      },
      night: {
        description: 'Wolves pick a target',
        schema: { type: 'object' },
        apply(state) {
          attachTable(state.table).pushEvent({ round: state.day, phase: 'night', channel: 'wolves', speaker: 's2', text: `day ${state.day}: kill p1` });
          return [];
        },
      },
      speak: {
        description: 'The player speaks',
        schema: { type: 'object', required: ['text'], properties: { text: { type: 'string' } } },
        apply(state, { text }) {
          attachTable(state.table).pushEvent({ round: state.day, phase: 'day', channel: 'public', speaker: 'p1', text });
          return [];
        },
      },
      say: {
        description: 'A seat speaks',
        schema: { type: 'object', required: ['seat', 'text'], properties: { seat: { type: 'string' }, text: { type: 'string' } } },
        apply(state, { seat, text }) {
          attachTable(state.table).pushEvent({ round: state.day, phase: 'day', channel: 'public', speaker: seat, text });
          state.day += 1;
          return [];
        },
      },
    },
    steps,
    channel: tableChannel({ row: (e) => `D${e.round} ${e.phase} ${e.speaker}: ${e.text}` }),
  };
}

async function start(limits) {
  const f = fixture();
  let speaker = null;
  f.sdk.context.run = async (id, vars) => {
    f.calls.push(['run', id, vars]);
    speaker = AI.find(([, c]) => c === id)[0];
    return { status: 'complete', text: 'ok', charged: 1, settled: true,
      toolCall: { valid: true, name: 'say', args: { seat: speaker, text: `${speaker} speaks on day ${vars.day}` } } };
  };
  const sdk = withChannel(f.sdk, { contexts });
  LIMITS.value = limits ?? null;
  const game = createGame(definition(), sdk, { seed: 'seed', slots: true });
  await game.save.restore();
  game.save.startNew();
  game.dispatch('setup', {});
  return { f, game, host: sdk.channelHost };
}

const speak = async (game, context) => {
  const result = await game.turn.run(await game.turn.plan([{ step: `speak_${context}` }]));
  assert.deepEqual(result.rows.map((row) => row.status), ['applied']);
};
// Each turn a seat was sent, without game-core's replay packet.
const heard = (host, id) => host.seen(decl(id)).filter((r) => r.role === 'user')
  .map((r) => (r.content.includes('\n\n') ? r.content.slice(0, r.content.lastIndexOf('\n\n')) : ''));

test('the declarations pass the channel check', () => {
  const def = definition();
  for (const [, id] of AI) assert.equal(assertContextConfig(decl(id), def.steps[`speak_${id}`]), true);
});

test('each seat hears its brief, public talk, and its own private channel, once each', async () => {
  const { game, host } = await start();
  game.dispatch('night', {});
  game.dispatch('speak', { text: 'I am the seer' });
  await speak(game, 'ai_1');
  await speak(game, 'ai_3');
  await speak(game, 'ai_2');
  assert.deepEqual(heard(host, 'ai_1'), ['{"role":"wolf"}\nD1 night s2: day 1: kill p1\nD1 day p1: I am the seer']);
  assert.deepEqual(heard(host, 'ai_3'), ['{"role":"seer"}\nD1 day p1: I am the seer\nD1 day s2: s2 speaks on day 1'],
    'the seer never hears the wolves');
  assert.deepEqual(heard(host, 'ai_2'), ['{"role":"wolf"}\nD1 night s2: day 1: kill p1\nD1 day p1: I am the seer\nD1 day s2: s2 speaks on day 1\nD2 day s4: s4 speaks on day 2']);
  await speak(game, 'ai_1');
  assert.deepEqual(heard(host, 'ai_1').at(-1), 'D1 day s2: s2 speaks on day 1\nD2 day s4: s4 speaks on day 2\nD3 day s3: s3 speaks on day 3',
    'a later turn carries only what came since its last call, its own recorded line included');
});

test('loading a save brings every seat back to it; a new game forgets everything', async () => {
  const { game, host } = await start();
  await speak(game, 'ai_1');
  await speak(game, 'ai_3');
  await game.slots.saveAs('hg-s5');
  game.dispatch('night', {});
  await speak(game, 'ai_1');
  await speak(game, 'ai_3');
  assert.equal(heard(host, 'ai_1').length, 2);

  await game.slots.load('hg-s5');
  assert.equal(heard(host, 'ai_1').length, 1, 'the turns after the save are gone from the seat');
  await speak(game, 'ai_1');
  const after = heard(host, 'ai_1');
  assert.equal(after.length, 2);
  assert.doesNotMatch(after[1], /kill/, 'the night played after the save never happened for the seat');
  assert.match(after[1], /s4 speaks on day 2/);

  await game.slots.startNew();
  game.dispatch('setup', {});
  await speak(game, 'ai_1');
  assert.deepEqual(heard(host, 'ai_1'), ['{"role":"wolf"}'], 'a new game starts from the brief');
});

test('events evicted from the table after they went out do not restart the stream', async () => {
  const { game, host } = await start({ maxEvents: 6 });
  await speak(game, 'ai_1');
  for (let i = 0; i < 8; i++) game.dispatch('speak', { text: `line ${i}` });
  const restores = host.stats.restores;
  await speak(game, 'ai_1');
  assert.equal(host.stats.restores, restores, 'the stream stays');
  const heard_ = heard(host, 'ai_1');
  assert.equal(heard_.length, 2, 'the seat keeps its first turn');
  assert.match(heard_[1], /line 7/);
});
