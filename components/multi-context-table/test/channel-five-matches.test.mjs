// Five games in one conversation on a channel table. Each AI seat keeps one context instance
// for good, so what the save carries about the platform's calls (paid entries, contexts in the
// checkpoint position) stays the same size game after game instead of growing with every match.
// The stand-in platform lists every instance the conversation ever used, each with its own
// record, as the server does.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGame } from '../../game-core/src/index.mjs';
import { decodeSlot } from '../../game-core/src/slot-codec.mjs';
import { fixture } from '../../game-core/conformance/fixture.mjs';
import { withChannel } from '../../game-core/test/support/channel-sdk.mjs';
import { attachTable, channelInstanceKey, createTableState, defineTableStep, tableChannel } from '../src/index.mjs';

const MATCHES = 5;
const AI = Array.from({ length: 11 }, (_, i) => [`s${i + 2}`, `ai_${i + 1}`]);
const contexts = AI.map(([, id]) => ({ id, assembly: 'platform', contextBudget: 1e6,
  history: { from: 'channel', select: { audience: ['public', id] }, render: '{{text}}' } }));
const bytes = (v) => Buffer.byteLength(JSON.stringify(v ?? null));

function definition() {
  const steps = {};
  for (const [seatId, context] of AI) {
    steps[`speak_${context}`] = defineTableStep({ seatId, context, tool: 'say', purpose: 'speak', input: 'channel',
      now: (state) => ({ day: state.day }) });
  }
  return {
    id: 'five-matches',
    saveVersion: 1,
    initial: () => ({ day: 1, table: null }),
    commands: {
      setup: {
        description: 'Seat the table', schema: { type: 'object', properties: { run: { type: 'string' } } },
        apply(state, { run = 'm1' }) {
          state.table = createTableState({ runId: run, channel: true, seats: [
            { seatId: 'p1', isHuman: true, channels: ['public'] },
            ...AI.map(([seatId, contextId]) => ({ seatId, isHuman: false, contextId, channels: ['public'] })),
          ] });
          const t = attachTable(state.table);
          for (const [seatId] of AI) t.pushBrief(seatId, { role: 'villager' });
          return [];
        },
      },
      say: {
        description: 'A seat speaks',
        schema: { type: 'object', required: ['seat', 'text'], properties: { seat: { type: 'string' }, text: { type: 'string' } } },
        apply(state, { seat, text }) {
          attachTable(state.table).pushEvent({ round: state.day, phase: 'day', channel: 'public', speaker: seat, text });
          return [];
        },
      },
    },
    steps,
    channel: tableChannel(),
  };
}

for (const again of ['a new game', 'the next match of the same game', 'the first save again']) test(`${MATCHES} games in one conversation (${again}): the save does not grow with the number of games`, async (t) => {
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => (clock += 2_000);
  t.after(() => { Date.now = realNow; });

  const f = fixture();
  const scopes = new Map(); // `${context}/${instance}` -> entries, as the platform lists them
  let seq = 0;
  f.sdk.context.instances = async () => [...scopes.keys()].map((key) => {
    const [context, instance] = key.split('/');
    return { context, instance, source: 'card' };
  });
  f.sdk.context.list = async (context, { instance = '' } = {}) => {
    const key = `${context}/${instance}`;
    if (!scopes.has(key)) throw Object.assign(new Error('none'), { code: 'CONTEXT_UNAVAILABLE' });
    return { entries: structuredClone(scopes.get(key)), nextAfterSeq: 0 };
  };
  f.sdk.context.run = async (id, vars, opts = {}) => {
    const key = `${id}/${opts.instance ?? ''}`;
    if (!scopes.has(key)) scopes.set(key, []);
    const callId = `c${seq + 1}`;
    scopes.get(key).push({ role: 'user', seq: ++seq, callId, vars: structuredClone(vars) });
    scopes.get(key).push({ role: 'assistant', seq: ++seq, callId, settled: true, status: 'complete', charged: 2 });
    const [seat] = AI.find(([, c]) => c === id);
    return { status: 'complete', text: '', charged: 2, settled: true, callId,
      toolCall: { valid: true, name: 'say', args: { seat, text: `${seat} on day ${vars.day}` } } };
  };
  const sdk = withChannel(f.sdk, { contexts });
  const open = async (resumes = true) => {
    const game = createGame(definition(), sdk, { seed: 's', slots: { label: () => 'w' } });
    assert.equal(await game.save.restore(), resumes);
    return game;
  };

  let game = await open(false);
  game.save.startNew('s');
  const rows = [];
  for (let match = 1; match <= MATCHES; match++) {
    if (match > 1 && again === 'a new game') await game.slots.startNew();
    if (match > 1 && again === 'the first save again') await game.slots.load('hg-s5');
    assert.equal(game.dispatch('setup', { run: again === 'a new game' ? 'm1' : `m${match}` }).ok, true);
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < AI.length; i += 4) {
        const items = AI.slice(i, i + 4).map(([, ctx]) => ({ step: `speak_${ctx}`, instance: channelInstanceKey(ctx) }));
        const result = await game.turn.run(await game.turn.plan(items));
        assert.ok(result.rows.every((row) => row.status === 'applied'), JSON.stringify(result.rows));
      }
    }
    await game.save.checkpoint();
    if (match === 1 && again === 'the first save again') await game.slots.saveAs('hg-s5');
    f.emit('dispose');
    game = await open();
    assert.equal(game.locked, null, `match ${match}`);
    const key = [...f.stored.keys()].find((k) => /^hg-s\d$/.test(k));
    const body = decodeSlot(f.stored.get(key)).body;
    const rec = Object.values(body.records).at(-1);
    rows.push({ match, slot: bytes(f.stored.get(key)), paid: rec?.position?.paid?.length ?? 0,
      contexts: rec?.position?.contexts?.length ?? 0, position: bytes(rec?.position), nodes: sdk.channelHost.live() });
  }
  t.diagnostic(JSON.stringify(rows));
  assert.equal(scopes.size, AI.length, 'one instance per seat for every game');
  const [first, last] = [rows[0], rows.at(-1)];
  for (const row of rows.slice(1)) {
    assert.equal(row.paid, first.paid, `paid entries in game ${row.match}`);
    assert.equal(row.contexts, first.contexts, `contexts in game ${row.match}`);
  }
  assert.ok(last.position <= first.position + 256, `position ${last.position} bytes after ${MATCHES} games, ${first.position} after one`);
  assert.ok(last.slot <= first.slot + 512, `slot ${last.slot} bytes after ${MATCHES} games, ${first.slot} after one`);
  const kept = again === 'the first save again' ? 2 : 1;
  assert.ok(last.nodes <= first.nodes * kept, 'the stream keeps only the game being played, and the one saved');
});
