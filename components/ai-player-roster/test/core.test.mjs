import test, { mock } from 'node:test';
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
  await core.syncFromHost();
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

// A catalog with lanes: each lane is its own row with the model's name.
function laneSdk() {
  const selected = new Map(), calls = [];
  return {
    calls, selected,
    model: { get: () => ({ name: 'Card default' }) },
    context: {
      async models(id) {
        return { models: [
          { id: 'ds-1', name: 'DeepSeek Flash', series: 'DeepSeek', lane: 'L1' },
          { id: 'ds-2', name: 'DeepSeek Flash', series: 'DeepSeek', lane: 'L2' },
          { id: 'ds-pro', name: 'DeepSeek Pro', series: 'DeepSeek', lane: '' },
          { id: 'glm-1', name: 'GLM Flash', series: 'GLM', lane: 'L1' },
          { id: 'chat', name: 'Chat Only', series: 'Other', supportsTools: false },
        ], selected: selected.get(id) ?? null, selectedThinkingDepth: id === 'bot_2' ? 'high' : '', selectedThinkingDepthLabel: id === 'bot_2' ? '高' : '' };
      },
      async setModel(id, modelId) {
        calls.push([id, modelId]);
        if (modelId) selected.set(id, modelId); else selected.delete(id);
        return { selected: selected.get(id) ?? null };
      },
    },
  };
}

test('random models: one model per series first, a model counts once with its first lane, never a tool-less one', async () => {
  const sdk = laneSdk();
  const core = createRosterCore({ sdk, slots: slots(), minPlayers: 2, maxPlayers: 4, personas, requiresTools: true, defaultActiveBots: 3 });
  const r = await core.randomizeSeatModels(() => 0);
  assert.equal(r.ok, true);
  const ids = r.picks.map((p) => p.modelId);
  assert.equal(ids.length, 3);
  assert.ok(!ids.includes('chat'), 'a model that cannot call tools is never drawn');
  assert.ok(!ids.includes('ds-2'), 'a second lane of a model is never drawn on its own');
  assert.notEqual(ids[0].split('-')[0], ids[1].split('-')[0], 'the first two seats get two different series');
  assert.deepEqual(new Set(ids), new Set(['ds-1', 'ds-pro', 'glm-1']));
  const seats = core.getState().seats.filter((s) => s.kind === 'bot');
  assert.deepEqual(seats.map((s) => s.modelId), ids);
  assert.equal(seats.find((s) => s.modelId === 'ds-1').modelLane, 'L1');
});

test('follow-all puts every AI seat back on the conversation model', async () => {
  const sdk = laneSdk();
  const core = createRosterCore({ sdk, slots: slots(), minPlayers: 2, maxPlayers: 4, personas, defaultActiveBots: 2 });
  await core.setSeatModel('seat_2', 'ds-2');
  await core.setSeatModel('seat_3', 'glm-1');
  assert.deepEqual(await core.clearSeatModels(), { ok: true });
  assert.deepEqual(sdk.calls.slice(-2), [['bot_2', ''], ['bot_3', '']]);
  assert.deepEqual(core.getState().seats.filter((s) => s.kind === 'bot').map((s) => [s.modelId, s.modelName]), [[null, 'Card default'], [null, 'Card default']]);
});

test('a seat carries its lane and the reasoning depth read back from the host', async () => {
  const sdk = laneSdk();
  sdk.selected.set('bot_2', 'ds-2');
  const core = createRosterCore({ sdk, slots: slots(), minPlayers: 2, maxPlayers: 4, personas, defaultActiveBots: 1 });
  await core.syncFromHost();
  const s = core.getState().seats[1];
  assert.deepEqual([s.modelId, s.modelName, s.modelLane, s.thinkingDepth, s.thinkingDepthLabel], ['ds-2', 'DeepSeek Flash', 'L2', 'high', '高']);
  assert.equal(core.adoptSeatModel('seat_2', { model: 'glm-1', name: 'GLM Flash', lane: 'L1', thinkingDepth: '' }), true);
  const t = core.getState().seats[1];
  assert.deepEqual([t.modelId, t.modelLane, t.thinkingDepth, t.thinkingDepthLabel], ['glm-1', 'L1', null, null]);
  core.adoptSeatModel('seat_2', { model: 'glm-1', name: 'GLM Flash', lane: 'L1', thinkingDepth: 'max' });
  assert.equal(core.getState().seats[1].thinkingDepthLabel, 'max', 'without the host name the raw value is shown');
  assert.deepEqual(sdk.calls, [], 'taking in the host picker result writes nothing back');
});

test('a seat read the stage cannot answer yet is tried again until the choice shows', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { core, sdk } = make();
    sdk.selected.set('bot_2', 'm-a');
    const models = sdk.context.models;
    let ready = false, asks = 0;
    sdk.context.models = async (id) => { asks++; if (!ready) throw { code: 'context_unavailable' }; return models(id); };
    assert.deepEqual(await core.syncFromHost(), { ok: false });
    assert.equal(core.getState().seats[1].modelId, null);
    const before = asks;
    mock.timers.tick(400);
    await new Promise((r) => setImmediate(r));
    assert.ok(asks > before, 'read again after the first wait');
    ready = true;
    mock.timers.tick(800);
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    assert.equal(core.getState().seats[1].modelId, 'm-a');
    const settled = asks;
    mock.timers.tick(60000);
    await new Promise((r) => setImmediate(r));
    assert.equal(asks, settled, 'no more reads once every seat answered');
  } finally { mock.timers.reset(); }
});

test('the retries stop after a while and when the roster is disposed', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { core, sdk } = make();
    let asks = 0;
    sdk.context.models = async () => { asks++; throw { code: 'context_unavailable' }; };
    await core.syncFromHost();
    for (let i = 0; i < 10; i++) { mock.timers.tick(20000); for (let j = 0; j < 5; j++) await new Promise((r) => setImmediate(r)); }
    const bots = core.getState().seats.filter((x) => x.kind === 'bot').length;
    assert.equal(asks, bots * 7, 'the first read and six more');
    const again = make();
    again.sdk.context.models = async () => { throw { code: 'context_unavailable' }; };
    await again.core.syncFromHost();
    again.core.dispose();
    let later = 0;
    again.sdk.context.models = async () => { later++; return { models: [], selected: null }; };
    mock.timers.tick(60000);
    await new Promise((r) => setImmediate(r));
    assert.equal(later, 0);
  } finally { mock.timers.reset(); }
});

test('a seat the stage has not answered for is unknown, not following, until a read succeeds', async () => {
  const { core, sdk } = make();
  let seat = core.getState().seats[1];
  assert.deepEqual([seat.modelKnown, seat.modelId, seat.modelName], [false, null, null]);
  sdk.context.models = async () => { throw { code: 'context_unavailable' }; };
  await core.syncFromHost();
  core.dispose(); // stop the retries this test does not wait for
  assert.equal(core.getState().seats[1].modelKnown, false, 'a failed read leaves it unknown');
  const again = make();
  await again.core.syncFromHost();
  seat = again.core.getState().seats[1];
  assert.deepEqual([seat.modelKnown, seat.modelId, seat.modelName], [true, null, 'Card default']);
  // A host without per-seat models has nothing to wait for: its seats follow.
  const plain = createRosterCore({ sdk: { model: { get: () => ({ name: 'Host' }) } }, slots: slots(), minPlayers: 2, maxPlayers: 4, personas });
  assert.deepEqual([plain.getState().seats[1].modelKnown, plain.getState().seats[1].modelName], [true, 'Host']);
});

test('a conversation switch reads every seat again', async () => {
  const handlers = {};
  const sdk = fakeSdk();
  sdk.on = (name, fn) => { (handlers[name] ||= []).push(fn); };
  const { core } = make({ sdk });
  sdk.selected.set('bot_2', 'm-b');
  for (const fn of handlers['conversation:switch'] || []) fn({ conversationId: 'c2' });
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual([core.getState().seats[1].modelKnown, core.getState().seats[1].modelId], [true, 'm-b']);
});
