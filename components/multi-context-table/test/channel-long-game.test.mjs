// A long twelve-seat match on the stand-in card stream: one player and eleven AI seats, nobody
// eliminated (the longest history), the player saying 500 characters and each seat 90 every
// day, a night channel for three wolves, a speech and a vote call per AI seat per day. The
// stream history is never compacted, so the question is whether the fullest seat still fits
// its contextBudget on day 12. Peaks are printed as test diagnostics.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGame } from '../../game-core/src/index.mjs';
import { fixture } from '../../game-core/conformance/fixture.mjs';
import { withChannel } from '../../game-core/test/support/channel-sdk.mjs';
import { attachTable, createTableState, defineTableStep, tableChannel } from '../src/index.mjs';

const DAYS = Number(process.env.DAYS ?? 12);
const BUDGET = 128000;
const OVERHEAD = 9000; // preset, rules and both tools, generously
const AI = Array.from({ length: 11 }, (_, i) => [`s${i + 2}`, `ai_${i + 1}`]);
const WOLVES = new Set(['s2', 's3', 's4']);
const contexts = AI.map(([, id]) => ({ id, assembly: 'platform', contextBudget: BUDGET,
  history: { from: 'channel', select: { audience: ['public', id] }, render: '{{text}}' } }));

const zh = (n, seed) => {
  const base = '今天白天我仔細聽了每個人的發言，覺得昨晚的刀口很奇怪，預言家的查驗也還沒完全對上，我們應該先把票投給發言最飄的人再看狼隊怎麼反應';
  let out = '';
  for (let i = 0; out.length < n; i++) out += base[(i * 7 + seed) % base.length];
  return out;
};

function definition() {
  const steps = {};
  for (const [seatId, context] of AI) {
    steps[`speak_${context}`] = defineTableStep({ seatId, context, tool: 'say', purpose: 'speak', input: 'channel',
      now: (state) => ({ task: 'speak', day: state.day }) });
    steps[`vote_${context}`] = defineTableStep({ seatId, context, tool: 'vote', purpose: 'vote', input: 'channel',
      now: (state) => ({ task: 'vote', day: state.day }) });
  }
  const seat = { type: 'object', required: ['seat', 'text'], properties: { seat: { type: 'string' }, text: { type: 'string' } } };
  return {
    id: 'long-table',
    saveVersion: 1,
    initial: () => ({ day: 1, table: null }),
    commands: {
      setup: {
        description: 'Seat the table', schema: { type: 'object' },
        apply(state) {
          state.table = createTableState({ runId: 'm1', channel: true, limits: { maxTextChars: 600, maxStateBytes: 48000 }, seats: [
            { seatId: 'p1', isHuman: true, channels: ['public'] },
            ...AI.map(([seatId, contextId]) => ({ seatId, isHuman: false, contextId,
              channels: WOLVES.has(seatId) ? ['public', 'wolves'] : ['public'] })),
          ] });
          const t = attachTable(state.table);
          for (const [seatId] of AI) {
            t.pushBrief(seatId, { role: WOLVES.has(seatId) ? 'wolf' : 'villager', persona: zh(120, seatId.length), rules: zh(200, 3) });
          }
          return [];
        },
      },
      night: {
        description: 'Night', schema: { type: 'object' },
        apply(state) {
          const t = attachTable(state.table);
          for (const w of WOLVES) t.pushEvent({ round: state.day, phase: 'night', channel: 'wolves', speaker: w, text: zh(40, state.day) });
          t.pushEvent({ round: state.day, phase: 'dawn', channel: 'public', speaker: 'system', text: '天亮了，昨晚是平安夜。' });
          return [];
        },
      },
      speak: {
        description: 'Player speaks', schema: { type: 'object', required: ['text'], properties: { text: { type: 'string' } } },
        apply(state, { text }) {
          attachTable(state.table).pushEvent({ round: state.day, phase: 'day', channel: 'public', speaker: 'p1', text });
          return [];
        },
      },
      say: {
        description: 'A seat speaks', schema: seat,
        apply(state, { seat: s, text }) {
          attachTable(state.table).pushEvent({ round: state.day, phase: 'day', channel: 'public', speaker: s, text });
          return [];
        },
      },
      vote: {
        description: 'A seat votes', schema: seat,
        apply(state, { seat: s }) {
          attachTable(state.table).recordVote({ round: state.day, voter: s, target: 'p1' });
          return [];
        },
      },
      dusk: { description: 'Next day', schema: { type: 'object' }, apply(state) { state.day += 1; return []; } },
    },
    steps,
    channel: tableChannel({ row: (e) => `D${e.round}${e.phase === 'night' ? '夜' : ''} ${e.from}${e.kind === 'vote' ? `→${e.target}` : ''}：${e.text}` }),
  };
}

test(`twelve seats, ${DAYS} days, nobody out: the fullest seat stays inside ${BUDGET} tokens`, async (t) => {
  // Real calls take seconds; a clock that moves keeps the save writes inside their rate window.
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => (clock += 2_000);
  t.after(() => { Date.now = realNow; });
  const f = fixture();
  f.sdk.context.run = async (id, vars) => {
    const [seat] = AI.find(([, c]) => c === id);
    const vote = vars.task === 'vote';
    return { status: 'complete', text: '', charged: 1, settled: true,
      toolCall: { valid: true, name: vote ? 'vote' : 'say', args: { seat, text: vote ? 'p1' : zh(90, vars.day + seat.length) } } };
  };
  const sdk = withChannel(f.sdk, { contexts, overhead: OVERHEAD });
  const host = sdk.channelHost;
  const game = createGame(definition(), sdk, { seed: 'long', slots: true });
  await game.save.restore();
  game.save.startNew();
  game.dispatch('setup', {});

  const peak = new Map();
  const perDay = [];
  const call = async (step) => {
    const result = await game.turn.run(await game.turn.plan([{ step }]));
    assert.deepEqual(result.rows.map((row) => row.status), ['applied'], `${step} on day ${game.state.day}`);
    const { id, used } = host.lastRun;
    peak.set(id, Math.max(peak.get(id) ?? 0, used));
  };
  for (let day = 1; day <= DAYS; day++) {
    game.dispatch('night', {});
    game.dispatch('speak', { text: zh(500, day) });
    for (const [, id] of AI) await call(`speak_${id}`);
    for (const [, id] of AI) await call(`vote_${id}`);
    game.dispatch('dusk', {});
    if (day === 6) await game.slots.saveAs('hg-s4');
    perDay.push(Math.max(...peak.values()));
  }
  const wolf = peak.get('ai_1');
  const villager = peak.get('ai_11');
  t.diagnostic(`peak tokens by day: ${perDay.join(', ')}`);
  t.diagnostic(`day ${DAYS}: wolf seat ${wolf}, villager seat ${villager}, budget ${BUDGET}, refused ${host.stats.refused}`);
  t.diagnostic(`stream: ${host.stats.events} events in ${host.stats.appends} appends, ${host.live()} nodes kept`);
  assert.equal(host.stats.refused, 0);
  assert.ok(wolf < BUDGET && villager < BUDGET);
  assert.ok(wolf > villager, 'the wolves also hear the night');
  assert.ok(Buffer.byteLength(JSON.stringify(game.state)) < 64 * 1024, 'the save never holds the seats\' memory');
});
