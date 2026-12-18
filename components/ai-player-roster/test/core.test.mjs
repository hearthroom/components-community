import test from 'node:test';
import assert from 'node:assert/strict';
import { createRosterCore, groupModels } from '../src/core.mjs';

const slots = () => [
  { seatId: 'seat_1', contextId: 'bot_1', allowHuman: true },
  { seatId: 'seat_2', contextId: 'bot_2' },
  { seatId: 'seat_3', contextId: 'bot_3' },
  { seatId: 'seat_4', contextId: 'bot_4' },
];
const personas = [{ id: 'counter', label: 'Card counter', promptVars: { style: 'cautious' } }, { id: 'gambler', label: 'Gambler' }];
const err = (code) => Object.assign(Error(code), { code });
function fakeSdk(models = [{ id: 'm-a', name: 'Model A', series: 'A', lane: 'fast' }, { id: 'm-b', name: 'Model B', series: 'B' }]) {
  const selected = new Map(), calls = [];
  return {
    selected, calls, hostName: 'Card default',
    model: { get() { return { name: this.owner.hostName }; } },
    context: {
      async models(id) { calls.push(['models', id]); return { models, selected: selected.get(id) ?? null }; },
      async setModel(id, modelId) {
        calls.push(['setModel', id, modelId]);
        if (modelId === 'm-bad') throw err('MODEL_UNSUPPORTED');
        if (modelId) selected.set(id, modelId); else selected.delete(id);
        return { selected: selected.get(id) ?? null };
      },
    },
  };
}
function make(extra = {}) {
  const sdk = extra.sdk ?? fakeSdk();
  sdk.model.owner = sdk;
  const states = [];
  const core = createRosterCore({ sdk, slots: slots(), minPlayers: 2, maxPlayers: 4, personas, onChange: (s) => states.push(s), ...extra });
  return { core, sdk, states };
}
const kinds = (core) => core.getState().seats.map((s) => s.kind).join(',');

test('the lobby starts with the player and the default bots', () => {
  const { core } = make();
  assert.equal(kinds(core), 'human,bot,empty,empty');
  assert.equal(core.getState().seats[1].personaId, 'counter');
});

test('bots cannot go past maxPlayers or below minPlayers', () => {
  const { core } = make();
  assert.equal(core.addBot(), true);
  assert.equal(core.addBot(), true);
  assert.equal(core.addBot(), false, 'four seats, four players');
  assert.equal(core.removeBot('seat_4'), true);
  assert.equal(core.removeBot('seat_3'), true);
  assert.equal(core.removeBot('seat_2'), false, 'two players is the minimum');
  assert.equal(core.removeBot('seat_1'), false, 'the player is not a bot');
  assert.equal(core.addBot('seat_1'), false, 'an occupied seat takes no bot');
});

test('spectating hands the player seat to a bot and keeps at least two bots', () => {
  const { core } = make();
  assert.equal(core.setSpectating(true), true);
  const st = core.getState();
  assert.equal(st.spectating, true);
  assert.equal(kinds(core), 'bot,bot,empty,empty');
  assert.equal(core.removeBot('seat_2'), false, 'an all-AI game keeps two bots');
  assert.equal(core.setSpectating(false), true);
  assert.equal(kinds(core), 'human,bot,empty,empty');
});

test('spectating without a context on the player seat fills other seats up to the minimum', () => {
  const s = slots(); delete s[0].contextId;
  const { core } = make({ slots: s, defaultActiveBots: 0, minPlayers: 3 });
  assert.equal(core.setSpectating(true), true);
  assert.equal(kinds(core), 'empty,bot,bot,bot');
  const { core: full } = make({ slots: s, minPlayers: 2, maxPlayers: 4, defaultActiveBots: 3 });
  assert.equal(full.setSpectating(true), true);
  assert.equal(full.setSpectating(false), true, 'the player sits back down when there is room');
  const tight = make({ slots: s, minPlayers: 4, maxPlayers: 4, defaultActiveBots: 0 });
  assert.equal(tight.core.setSpectating(true), false, 'three seats with contexts cannot seat four bots');
});

test('a seat follows the card model until the player picks one, and the label says which', async () => {
  const { core, sdk } = make();
  assert.equal(core.getState().seats[1].modelName, 'Card default');
  assert.deepEqual(await core.setSeatModel('seat_2', 'm-b'), { ok: true });
  assert.equal(core.getState().seats[1].modelName, 'Model B');
  assert.deepEqual(sdk.calls.filter((c) => c[0] === 'setModel'), [['setModel', 'bot_2', 'm-b']]);
  await core.setSeatModel('seat_2', null);
  assert.deepEqual(sdk.calls.filter((c) => c[0] === 'setModel').at(-1), ['setModel', 'bot_2', '']);
  assert.equal(core.getState().seats[1].modelId, null);
});

test('two seats can run two different models', async () => {
  const { core, sdk } = make();
  core.addBot();
  await core.setSeatModel('seat_2', 'm-a');
  await core.setSeatModel('seat_3', 'm-b');
  assert.equal(sdk.selected.get('bot_2'), 'm-a');
  assert.equal(sdk.selected.get('bot_3'), 'm-b');
});

test('a host model change is read back so seat labels stay true', async () => {
  const { core, sdk } = make();
  await core.setSeatModel('seat_2', 'm-a');
  sdk.selected.clear();          // the host picker cleared per-context choices
  sdk.hostName = 'New default';
  await core.syncFromHost();
  const seat = core.getState().seats[1];
  assert.equal(seat.modelId, null);
  assert.equal(seat.modelName, 'New default');
});

test('MODEL_UNSUPPORTED marks the seat instead of throwing', async () => {
  const { core } = make();
  const r = await core.setSeatModel('seat_2', 'm-bad');
  assert.deepEqual(r, { ok: false, error: 'MODEL_UNSUPPORTED' });
  assert.equal(core.getState().seats[1].error, 'MODEL_UNSUPPORTED');
  await core.setSeatModel('seat_2', 'm-a');
  assert.equal(core.getState().seats[1].error, null);
  assert.equal(core.markSeatError('seat_2', 'MODEL_UNSUPPORTED'), true);
  assert.equal(core.getState().seats[1].error, 'MODEL_UNSUPPORTED');
});

test('model lists group by series, carry no prices and sink tool-less models when tools are needed', () => {
  const groups = groupModels([
    { id: 'a1', name: 'A one', series: 'A', lane: 'fast', cost: 3 },
    { id: 'a2', name: 'A two', series: 'A', supportsTools: false },
    { id: 'b1', name: 'B one', series: 'B' },
    { nope: true },
  ], { requiresTools: true });
  assert.deepEqual(groups.map((g) => g.series), ['A', 'B']);
  assert.deepEqual(groups[0].models.map((m) => [m.id, m.disabled]), [['a1', false], ['a2', true]]);
  assert.equal(groups[0].models[1].reason, 'tools');
  assert.ok(!('cost' in groups[0].models[0]));
  assert.equal(groupModels([{ id: 'x', name: 'X', supportsTools: false }])[0].models[0].disabled, false);
});

test('personas feed the seat vars; unknown personas are refused', () => {
  const { core } = make();
  assert.deepEqual(core.seatVars('seat_2'), { style: 'cautious', seatId: 'seat_2', persona: 'Card counter' });
  assert.equal(core.setSeatPersona('seat_2', 'gambler'), true);
  assert.equal(core.seatVars('seat_2').persona, 'Gambler');
  assert.equal(core.setSeatPersona('seat_2', 'nobody'), false);
  assert.equal(core.seatVars('seat_1'), null);
});

test('without the context api the seat model calls report NOT_SUPPORTED', async () => {
  const { core } = make({ sdk: { model: {} } });
  assert.deepEqual(await core.setSeatModel('seat_2', 'm-a'), { ok: false, error: 'NOT_SUPPORTED' });
  assert.equal((await core.listModels('seat_2')).error, 'NOT_SUPPORTED');
});

test('listModels distinguishes load failures and invalid payloads from a truly empty catalog', async () => {
  const failing = make({
    sdk: {
      model: { get: () => ({ name: 'Default' }) },
      context: { models: async () => { throw err('NETWORK'); }, setModel: async () => ({ selected: null }) },
    },
  });
  assert.deepEqual(await failing.core.listModels('seat_2'), { ok: false, error: 'NETWORK', groups: [] });

  const malformed = make({
    sdk: {
      model: { get: () => ({ name: 'Default' }) },
      context: { models: async () => ({ error: 'SERVER_ERROR' }), setModel: async () => ({ selected: null }) },
    },
  });
  assert.deepEqual(await malformed.core.listModels('seat_2'), { ok: false, error: 'SERVER_ERROR', groups: [] });

  const empty = make({
    sdk: {
      model: { get: () => ({ name: 'Default' }) },
      context: { models: async () => ({ models: [], selected: null }), setModel: async () => ({ selected: null }) },
    },
  });
  assert.deepEqual(await empty.core.listModels('seat_2'), { ok: true, selected: null, groups: [] });
});

test('bad configs are refused', () => {
  assert.throws(() => createRosterCore({ slots: [], minPlayers: 1, maxPlayers: 1, personas }), /slots/);
  assert.throws(() => createRosterCore({ slots: slots(), minPlayers: 3, maxPlayers: 2, personas }), /minPlayers/);
  assert.throws(() => createRosterCore({ slots: slots(), minPlayers: 2, maxPlayers: 5, personas }), /minPlayers/);
  assert.throws(() => createRosterCore({ slots: [{ seatId: 'a' }, { seatId: 'a' }], minPlayers: 1, maxPlayers: 2, personas }), /unique/);
});

test('a model:change event from the host re-reads every seat', async () => {
  const sdk = fakeSdk();
  let fire;
  sdk.on = (event, cb) => { if (event === 'model:change') fire = cb; };
  const { core } = make({ sdk });
  await core.setSeatModel('seat_2', 'm-a');
  sdk.selected.clear();
  fire({ name: 'Other', cost: 1 });
  await new Promise((r) => setImmediate(r));
  assert.equal(core.getState().seats[1].modelId, null);
  core.dispose();
});
