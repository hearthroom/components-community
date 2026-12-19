// definition.channel: seats that remember through the card stream (sdk.channel). game-core
// writes what the game recorded before each context call and moves the stream with slots.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { decodeSlot } from '../src/slot-codec.mjs';
import { definition, fixture, planSteps } from '../conformance/fixture.mjs';
import { withChannel } from './support/channel-sdk.mjs';
import { channelSystem } from '../src/channel.mjs';

const seat = { id: 'turn', history: { from: 'channel', select: { audience: ['public'] }, render: '{{speaker}}: {{text}}' } };

// The fixture game, recording one line per move into state.log, which the stream carries.
function channelDefinition(overrides = {}) {
  const base = definition();
  return definition({
    initial: (seed) => ({ seed, value: 0, log: [] }),
    commands: {
      ...base.commands,
      move: {
        ...base.commands.move,
        apply(state, { by }) {
          state.value += by;
          state.log.push({ seq: state.log.length + 1, text: `moved ${by}` });
          return [{ type: 'moved' }];
        },
      },
      rematch: { description: 'Next match', schema: { type: 'object' },
        apply(state) { state.match = (state.match ?? 1) + 1; state.log = []; return []; } },
      note: { description: 'Record a line', schema: { type: 'object', required: ['text'], properties: { text: { type: 'string' } } },
        apply(state, { text }) { state.log.push({ seq: state.log.length + 1, text }); return []; } },
    },
    steps: {
      ...base.steps,
      resolve: { ...base.steps.resolve, replay: 'none', vars: (state, input, env) => ({ value: state.value, stream: env?.channels ?? null }) },
    },
    channel: {
      outbox(state, after, stored) {
        const fresh = state.log.filter((e) => e.seq > after);
        // What the log holds up to seq: the match and every line so far.
        const id = (seq) => (seq > state.log.length ? `${state.match ?? 1}.${seq}-`
          : `${state.match ?? 1}:${state.log.slice(0, seq).map((e) => e.text).join('|')}`);
        return { events: fresh.map((e) => ({ kind: 'speech', audience: ['public'], speaker: 'gm', text: e.text })),
          seqs: fresh.map((e) => e.seq), ids: fresh.map((e) => id(e.seq)), through: state.log.length,
          tail: id(state.log.length), stale: stored !== undefined && id(after) !== stored };
      },
    },
    ...overrides,
  });
}

async function start(options = {}) {
  const f = fixture();
  const sdk = withChannel(f.sdk, { contexts: [{ ...seat, contextBudget: options.budget ?? 1e6 }] });
  const game = createGame(options.def ?? channelDefinition(), sdk, { seed: 'seed', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  return { f, sdk, game, host: sdk.channelHost };
}

async function turn(game, statuses = ['applied']) {
  const result = await game.turn.run(await game.turn.plan(planSteps));
  assert.deepEqual(result.rows.map((row) => row.status), statuses);
  return result;
}

const markIn = (f, key = 'hg-s0') => decodeSlot(f.stored.get(key)).body.keys['hg-channel'];
// What the seat was sent each turn, without game-core's own replay packet (vars.hg).
const inputs = (host) => host.seen(seat).filter((row) => row.role === 'user').map((row) => {
  const at = row.content.lastIndexOf('{"hg"');
  const { hg, ...vars } = JSON.parse(row.content.slice(at));
  return row.content.slice(0, at) + JSON.stringify(vars);
});

test('each call first writes what the game recorded since, once; the seat gets new events then vars', async () => {
  const { f, game, host } = await start();
  await turn(game);
  await turn(game);
  await turn(game);
  assert.deepEqual(inputs(host), [
    '{"stream":true,"value":0}',
    'gm: moved 2\n\n{"stream":true,"value":2}',
    'gm: moved 2\n\n{"stream":true,"value":4}',
  ]);
  assert.equal(host.stats.events, 2, 'every event is written once');
  await game.save.checkpoint();
  assert.equal(markIn(f).seq, 2, 'how far the stream holds the game rides in the slot');
  assert.equal(Object.hasOwn(markIn(f), 'token'), false, 'the autosave is the stream head and pins nothing');
});

test('a reload goes on from the saved mark without writing anything twice', async () => {
  const { f, sdk, game, host } = await start();
  await turn(game);
  await turn(game);
  await game.save.checkpoint();
  const again = createGame(channelDefinition(), sdk, { seed: 'other', slots: true });
  assert.equal(await again.save.restore(), true);
  await turn(again);
  assert.equal(host.stats.events, 2);
  assert.equal(inputs(host).at(-1), 'gm: moved 2\n\n{"stream":true,"value":4}');
  await again.save.checkpoint();
  assert.equal(markIn(f).seq, 2);
});

test('saveAs pins the stream; loading it brings the seat back to that moment', async () => {
  const { f, game, host } = await start();
  await turn(game);
  await turn(game);
  await game.slots.saveAs('hg-s3');
  const saved = markIn(f, 'hg-s3');
  assert.equal(typeof saved.token, 'string');
  assert.equal(saved.seq, 1);
  assert.equal(host.checkpoints(), 1);
  await turn(game);
  await turn(game);
  assert.equal(inputs(host).length, 4);

  await game.slots.load('hg-s3');
  assert.equal(host.stats.restores, 2, 'new game, then the load');
  assert.equal(game.state.value, 4);
  assert.equal(inputs(host).length, 2, 'the turns the load replaced are gone from the seat');
  await turn(game);
  assert.deepEqual(inputs(host).slice(-1), ['gm: moved 2\n\n{"stream":true,"value":4}'],
    'what the save recorded after its checkpoint goes out once, nothing from the replaced turns');
  await game.save.checkpoint();
  assert.equal(markIn(f).seq, 2, 'the move this turn made goes out before the next call');
  assert.equal(Object.hasOwn(markIn(f), 'restore'), false, 'the load is settled');
});

test('a new game starts an empty stream', async () => {
  const { f, game, host } = await start();
  await turn(game);
  await turn(game);
  assert.equal(await game.slots.startNew(), undefined);
  await turn(game);
  assert.deepEqual(inputs(host), ['{"stream":true,"value":0}']);
  await game.save.checkpoint();
  assert.equal(markIn(f).seq, 0);
});

test('a save whose checkpoint is gone loads on a fresh stream and resends the kept record', async () => {
  const { game, host } = await start();
  await turn(game);
  await turn(game);
  await game.slots.saveAs('hg-s3');
  const token = (await host.channel.checkpoint()).token; // the same position, a second pin
  await host.channel.unpin(token);
  // Another conversation's save, or one pushed past 16 checkpoints, cannot be restored here.
  const before = host.stats.restores;
  await host.channel.unpin('cp1');
  await game.slots.load('hg-s3');
  assert.equal(host.stats.restores, before + 1, 'the failed restore is not counted; the fresh one is');
  await turn(game);
  assert.deepEqual(inputs(host), ['gm: moved 2\ngm: moved 2\n\n{"stream":true,"value":4}'],
    'the seat hears the whole kept record again; the game goes on from the save');
});

test('overwriting or deleting a saved copy drops its checkpoint', async () => {
  const { game, host } = await start();
  await turn(game);
  await game.slots.saveAs('hg-s3');
  await game.slots.saveAs('hg-s4');
  assert.equal(host.checkpoints(), 2);
  await turn(game);
  await game.slots.saveAs('hg-s3', { overwrite: true });
  assert.equal(host.checkpoints(), 2, 'the replaced copy\'s checkpoint is dropped');
  await game.slots.remove('hg-s4');
  assert.equal(host.checkpoints(), 1);
  await game.slots.remove('hg-s3');
  assert.equal(host.checkpoints(), 0);
  const kept = host.live();
  await turn(game);
  assert.ok(host.live() > kept, 'only the head keeps content now');
});

test('a load that cannot move the stream yet owes it, and the next turn settles it first', async () => {
  const { f, game, host } = await start();
  await turn(game);
  await turn(game);
  await game.slots.saveAs('hg-s3');
  await turn(game);
  host.busyOnRestore = 1;
  await game.slots.load('hg-s3');
  assert.equal(markIn(f).restore, markIn(f, 'hg-s3').token, 'the owed move is written with the loaded game');
  await turn(game);
  assert.equal(inputs(host).length, 3, 'the replaced turn is not in the seat history');
  // 1.4.1: the plan writes the turn's lines and then the mark alone, so the settled move is
  // already saved (before, it waited for the next save).
  assert.equal(Object.hasOwn(markIn(f), 'restore'), false, 'the settled move is saved with the plan');
});

test('a stream write that fails stops the step unsent and uncharged; a retry writes once', async () => {
  const { game, host } = await start();
  await turn(game);
  const append = host.channel.append;
  host.channel.append = async () => { throw Object.assign(new Error('down'), { code: 'NETWORK' }); };
  const failed = await game.turn.run(await game.turn.plan(planSteps));
  assert.deepEqual(failed.rows.map((row) => [row.status, row.charged, row.error]), [['stopped', 0, 'NETWORK']]);
  host.channel.append = append;
  const retried = await game.turn.retry();
  assert.deepEqual(retried.rows.at(-1).status, 'applied');
  assert.equal(host.stats.events, 1);
});

test('a seat whose stream no longer fits is refused with reason context_full', async () => {
  const { game, host } = await start({ budget: 300 });
  let result;
  const refusals = () => host.stats.refused + host.stats.refusedQuotes;
  for (let i = 0; i < 20 && !refusals(); i++) result = await game.turn.run(await game.turn.plan(planSteps));
  assert.equal(host.stats.refused, 1, 'the new lines are written just before the call, so the run is refused');
  assert.deepEqual(result.rows.map((row) => [row.status, row.charged, row.error, row.reason]),
    [['stopped', 0, 'LIMIT_REACHED', 'context_full']]);

  // Next time the history alone is past the budget: the quote is refused already.
  const plan = await game.turn.plan(planSteps);
  assert.ok(host.stats.refusedQuotes >= 1);
  assert.deepEqual(plan.steps.map((row) => [row.ok, row.code, row.reason]), [[false, 'LIMIT_REACHED', 'context_full']]);
  result = await game.turn.run(plan);
  assert.deepEqual(result.rows.map((row) => [row.status, row.charged, row.error, row.reason]),
    [['stopped', 0, 'LIMIT_REACHED', 'context_full']]);
});

test('without the stream on the host, nothing changes', async () => {
  const f = fixture();
  const game = createGame(channelDefinition(), f.sdk, { seed: 'seed', slots: true });
  await game.save.restore();
  game.save.startNew();
  await turn(game);
  await turn(game);
  const sent = f.calls.filter(([kind]) => kind === 'run').map(([, , vars]) => vars.stream);
  assert.deepEqual(sent, [false, false]);
  await game.save.checkpoint();
  assert.equal(markIn(f)?.restore ?? null, null);
});

test('a game whose state does not record into the stream keeps its old input', async () => {
  const def = channelDefinition();
  const { f, game, host } = await start({ def: { ...def, channel: { outbox: () => null } } });
  await turn(game);
  assert.equal(host.stats.appends, 0);
  assert.equal(f.calls.filter(([kind]) => kind === 'run').at(-1)[2].stream, false);
});

// owner 2026-12-19: once the next game starts, the last one's data means nothing; what no
// save points at is deleted, so playing game after game in one conversation does not grow.
test('game after game keeps only the current game and what saved copies point at', async () => {
  const { game, host } = await start();
  const play = async (n) => { for (let i = 0; i < n; i++) await turn(game); };
  await play(3);
  await game.slots.saveAs('hg-s3');
  await play(2);
  await game.slots.startNew();
  const savedOnly = host.live();
  for (let g = 0; g < 3; g++) {
    await play(3);
    await game.slots.startNew();
    assert.equal(host.live(), savedOnly, `game ${g + 2} left nothing behind but the saved copy's part`);
  }
  await game.slots.remove('hg-s3');
  assert.equal(host.live(), 1, 'with no save left, nothing of the old games is kept');
});

test('a new match on the same game starts the stream over, even when it already has as many lines', async () => {
  const { game, host } = await start();
  await turn(game);
  await turn(game);
  await turn(game);
  assert.equal(game.dispatch('rematch', {}).ok, true);
  for (const text of ['n1', 'n2', 'n3']) assert.equal(game.dispatch('note', { text }).ok, true);
  await turn(game);
  assert.deepEqual(inputs(host), ['gm: n1\ngm: n2\ngm: n3\n\n{"stream":true,"value":6}'],
    'the seat forgets the last match and hears every line of this one');
});

test('importing an earlier state starts the stream over from what it holds', async () => {
  const { game, host } = await start();
  await turn(game);
  const earlier = game.save.export();
  await turn(game);
  await turn(game);
  assert.equal(await game.save.import(earlier), true);
  for (const text of ['i1', 'i2']) game.dispatch('note', { text });
  await turn(game);
  assert.deepEqual(inputs(host), ['gm: moved 2\ngm: i1\ngm: i2\n\n{"stream":true,"value":2}'],
    'nothing from the replaced turns, nothing skipped');
});

test('two calls flushing together write each event once', async () => {
  const keys = new Map();
  const slots = { active: () => ({ keys }) };
  const appended = [];
  const sdk = {
    capabilities: () => ({ channels: true }),
    channel: {
      async append(events) { await new Promise((r) => setTimeout(r, 5)); appended.push(...events.map((e) => e.text)); return {}; },
      async restore() { return {}; },
    },
  };
  const state = { log: [{ seq: 1, text: 'a' }, { seq: 2, text: 'b' }] };
  const ch = channelSystem(channelDefinition(), sdk, slots);
  await Promise.all([ch.flush(state), ch.flush(state)]);
  assert.deepEqual(appended, ['a', 'b']);
});

test('a saveAs whose copy is not written drops the checkpoint it took', async () => {
  const { game, host } = await start();
  await turn(game);
  await game.slots.saveAs('hg-s3');
  for (let i = 0; i < 3; i++) await assert.rejects(game.slots.saveAs('hg-s3'), (e) => e.code === 'slot_conflict');
  assert.equal(host.checkpoints(), 1);
  await game.slots.remove('hg-s3');
  assert.equal(host.checkpoints(), 0);
});

// A card's own vars may take more parameters (salvage: vars(state, input, lang = 'zh-Hant')).
// Only a game that declares definition.channel is handed the third argument.
test('a game without definition.channel calls step.vars with state and input only', async () => {
  const seen = [];
  const def = channelDefinition({ channel: undefined });
  def.steps.resolve = { ...def.steps.resolve, vars: (...args) => { seen.push(args.length); return { value: 0 }; } };
  const f = fixture();
  const game = createGame(def, f.sdk, { seed: 'seed', slots: true });
  await game.save.restore();
  game.save.startNew();
  await game.turn.run(await game.turn.plan(planSteps));
  assert.ok(seen.length > 0);
  assert.deepEqual([...new Set(seen)], [2]);
});

// QA 12-19 FAIL-A: a confirmed turn (run(plan, { maxCharge })) quotes again after writing the
// new lines; that quote refusing must say context_full like the plan and the run do.
test('a confirmed turn whose own quote is refused says context_full', async () => {
  const { sdk, game } = await start({ budget: 1e6 });
  for (let n = 0; n < 6; n++) game.dispatch('note', { text: 'x'.repeat(60) });
  const plan = await game.turn.plan(planSteps);
  assert.equal(plan.steps[0].ok, true);
  // The seat's record grew past its model between the plan and the run (another write on the
  // stream): the run's own quote is refused.
  const quote = sdk.context.quote;
  sdk.context.quote = async () => { sdk.context.quote = quote; throw Object.assign(new Error('full'), { code: 'LIMIT_REACHED' }); };
  const result = await game.turn.run(plan, { maxCharge: plan.maxCharge });
  assert.deepEqual(result.rows.map((row) => [row.status, row.charged, row.error, row.reason]),
    [['stopped', 0, 'LIMIT_REACHED', 'context_full']]);
  assert.equal(game.turn.retryable()?.reason, 'context_full');
});

// 12-20 (sub-context dev): the plan was quoted before the turn's new lines went out, so a seat's
// quote missed them: expectedCharge came out low, and a confirmed run whose limit was the plan's
// maxCharge stopped at its own quote. The plan writes the new lines first, so it quotes what the
// run will send.
test('the plan quotes after the turn\'s new lines are on the stream, so a plan that passed is not refused at the run', async () => {
  const { sdk, game, host } = await start({ budget: 300 });
  const quoteMany = sdk.context.quoteMany;
  let heldAtQuote = -1;
  sdk.context.quoteMany = async (items) => { heldAtQuote = host.stats.events; return quoteMany(items); };
  let refusedAtPlan = null;
  for (let i = 0; i < 20 && !refusedAtPlan; i++) {
    for (let n = 0; n < 6; n++) game.dispatch('note', { text: 'x'.repeat(60) });
    const plan = await game.turn.plan(planSteps);
    if (!plan.steps[0].ok) { refusedAtPlan = plan.steps[0]; break; }
    assert.equal(heldAtQuote, host.stats.events, 'the plan was quoted with every new line on the stream');
    const appends = host.stats.appends;
    const result = await game.turn.run(plan, { maxCharge: plan.maxCharge });
    assert.equal(result.rows[0].status, 'applied', JSON.stringify(result.rows));
    assert.equal(host.stats.appends, appends, 'the run had nothing left to write');
  }
  assert.deepEqual([refusedAtPlan?.code, refusedAtPlan?.reason], ['LIMIT_REACHED', 'context_full'], 'the seat that no longer fits is refused at the plan');
  assert.equal(host.stats.refused, 0, 'no run was refused');
});

// QA 12-19 FAIL-B: the reason stays with the stopped turn across a reload.
test('a turn stopped for context_full keeps the reason in retryable(), also after a reload', async () => {
  const { f, sdk, game } = await start({ budget: 300 });
  let result;
  for (let i = 0; i < 20; i++) {
    result = await game.turn.run(await game.turn.plan(planSteps));
    if (result.rows[0].status !== 'applied') break;
  }
  assert.equal(result.rows[0].reason, 'context_full');
  assert.equal(game.turn.retryable()?.reason, 'context_full');
  // No extra save: what the stopped turn wrote is what a reload finds.
  f.emit('dispose');
  const again = createGame(channelDefinition(), sdk, { seed: 'seed', slots: true });
  assert.equal(await again.save.restore(), true);
  assert.equal(again.turn.retryable()?.error, 'LIMIT_REACHED');
  assert.equal(again.turn.retryable()?.reason, 'context_full');
});

// The plan writes the turn's new lines before the player confirms. A plan the player drops,
// then a load or a new game, must leave no trace of those lines in any seat.
for (const [label, away] of [
  ['loads an earlier save', (game) => game.slots.load('hg-s3')],
  ['starts a new game', (game) => game.slots.startNew()],
]) test(`a plan the player drops before the run, then ${label}: the seat never hears the plan's lines`, async () => {
  const { game, host } = await start();
  await turn(game);
  await game.slots.saveAs('hg-s3');
  game.dispatch('note', { text: 'a line from the dropped plan' });
  const plan = await game.turn.plan(planSteps);
  assert.equal(plan.steps[0].ok, true);
  assert.ok(host.stats.events > 0, 'the plan wrote the new line');
  await away(game);
  await turn(game);
  const heard = [...host.lastRun.history.map((h) => h.content), host.lastRun.input].join('\n');
  assert.ok(!heard.includes('a line from the dropped plan'), heard);
});

test('a plan whose new lines cannot be written says so on its rows, and the next plan writes them', async () => {
  const { sdk, game, host } = await start();
  game.dispatch('note', { text: 'a line' });
  const append = sdk.channel.append;
  sdk.channel.append = async () => { sdk.channel.append = append; throw Object.assign(new Error('offline'), { code: 'NETWORK' }); };
  const failed = await game.turn.plan(planSteps);
  assert.deepEqual(failed.steps.map((row) => [row.ok, row.code]), [[false, 'NETWORK']]);
  assert.equal(host.stats.events, 0);
  const plan = await game.turn.plan(planSteps);
  assert.equal(plan.steps[0].ok, true);
  assert.ok(host.stats.events > 0);
  assert.equal((await game.turn.run(plan, { maxCharge: plan.maxCharge })).rows[0].status, 'applied');
});

test('a two-step plan: the plan writes what is recorded before it; what step 1 records goes out before step 2', async () => {
  const { game, host } = await start();
  game.dispatch('note', { text: 'before the plan' });
  const plan = await game.turn.plan([{ step: 'resolve' }, { step: 'resolve' }]);
  const written = host.stats.events;
  assert.equal(written, 1);
  const result = await game.turn.run(plan, { maxCharge: plan.maxCharge });
  assert.deepEqual(result.rows.map((row) => row.status), ['applied', 'applied']);
  assert.equal(host.stats.events, written + 1, "step 1's move, written once before step 2");
});

test('a plan the player drops, then a reload: the seat hears each recorded line once', async () => {
  const { sdk, game, host } = await start();
  await turn(game);
  await game.save.checkpoint();
  game.dispatch('note', { text: 'a line from the dropped plan' });
  await game.save.checkpoint();
  assert.equal((await game.turn.plan(planSteps)).steps[0].ok, true);
  // The page goes away before anything else is saved.
  const again = createGame(channelDefinition(), sdk, { seed: 'other', slots: true });
  assert.equal(await again.save.restore(), true);
  await turn(again);
  const heard = [...host.lastRun.history.map((h) => h.content), host.lastRun.input].join('\n');
  assert.equal(heard.split('a line from the dropped plan').length - 1, 1, heard);
});

test('a plan the player drops, then a reload of a save that never recorded the line: the seat does not hear it', async () => {
  const { sdk, game, host } = await start();
  await turn(game);
  await game.save.checkpoint();
  game.dispatch('note', { text: 'a line from the dropped plan' });
  assert.equal((await game.turn.plan(planSteps)).steps[0].ok, true);
  const again = createGame(channelDefinition(), sdk, { seed: 'other', slots: true });
  assert.equal(await again.save.restore(), true);
  await turn(again);
  const heard = [...host.lastRun.history.map((h) => h.content), host.lastRun.input].join('\n');
  assert.ok(!heard.includes('a line from the dropped plan'), heard);
  assert.equal(again.state.value, 4, 'the reload goes on from the turn before the plan');
});

test("a load while the plan's lines are being written: the load wins and the seat never hears them", async () => {
  const { f, sdk, game, host } = await start();
  await turn(game);
  await game.slots.saveAs('hg-s3');
  game.dispatch('note', { text: 'a line from the dropped plan' });
  const append = sdk.channel.append;
  let release;
  const held = new Promise((r) => { release = r; });
  let entered = false;
  sdk.channel.append = async (events) => { entered = true; await held; return append(events); };
  const planning = game.turn.plan(planSteps);
  for (let i = 0; i < 20 && !entered; i++) await new Promise((r) => setTimeout(r, 0));
  assert.equal(entered, true, "the plan's write is under way");
  const restores = host.stats.restores;
  const loading = game.slots.load('hg-s3');
  // Release the write only once the load owes its stream move (the review's race).
  for (let i = 0; i < 50 && markIn(f)?.restore === undefined; i++) await new Promise((r) => setTimeout(r, 0));
  assert.equal(typeof markIn(f)?.restore, 'string', 'the load owes its move before the write ends');
  release();
  sdk.channel.append = append;
  await planning.catch(() => {});
  await loading;
  await turn(game);
  const heard = [...host.lastRun.history.map((h) => h.content), host.lastRun.input].join('\n');
  assert.ok(!heard.includes('a line from the dropped plan'), heard);
  assert.ok(host.stats.restores > restores, 'the load moved the stream back');
  assert.equal(host.lastRun.history.length, 2, "the seat keeps the loaded game's turn");
});

// Sub-context dev 12-20: a seat's price grows with its stream. Six days of two speeches each (a
// turn writes the save three times; more would wait on the 20 writes a minute), every run
// confirmed at exactly the plan's maxCharge: none stops at budget_exceeded. Red before
// 1.4.1 on day 1.
test("a seat priced by its stream: runs confirmed at the plan's maxCharge are not stopped over budget", async () => {
  const { sdk, game, host } = await start();
  const priced = (q) => ({ ...q, expectedCharge: 2 + 10 * host.stats.events, maxCharge: 3 + 10 * host.stats.events });
  const quote = sdk.context.quote;
  const quoteMany = sdk.context.quoteMany;
  sdk.context.quote = async (...a) => priced(await quote(...a));
  sdk.context.quoteMany = async (items) => (await quoteMany(items)).map((r) => (r.ok ? { ...r, quote: priced(r.quote) } : r));
  for (let day = 1; day <= 6; day++) {
    game.dispatch('note', { text: `day ${day}: the first speech` });
    game.dispatch('note', { text: `day ${day}: the second speech` });
    const plan = await game.turn.plan(planSteps);
    const result = await game.turn.run(plan, { maxCharge: plan.maxCharge });
    assert.deepEqual(result.rows.map((row) => [row.status, row.error ?? null]), [['applied', null]], `day ${day}`);
  }
});

test('the plan adds one save write when it wrote new lines, none when it did not', async () => {
  const { f, game } = await start();
  await turn(game); // the game has its slot
  await game.save.checkpoint();
  const sets = [];
  const set = f.sdk.save.set;
  f.sdk.save.set = async (key, value) => { sets.push(key); return set(key, value); };
  game.dispatch('note', { text: 'a line' });
  await game.turn.plan(planSteps);
  assert.equal(sets.length, 1, 'the mark, once');
  await game.turn.plan(planSteps);
  assert.equal(sets.length, 1, 'nothing new: no write');
});

test('a plan whose mark write is refused says so on its rows; the run writes the mark with the turn', async () => {
  const { f, game, host } = await start();
  await turn(game); // the game has its slot
  await game.save.checkpoint();
  game.dispatch('note', { text: 'a line' });
  const set = f.sdk.save.set;
  f.sdk.save.set = async () => { f.sdk.save.set = set; throw Object.assign(new Error('save value is too large'), { code: 'INVALID_ARGS' }); };
  const failed = await game.turn.plan(planSteps);
  assert.deepEqual(failed.steps.map((row) => [row.ok, row.code]), [[false, 'INVALID_ARGS']]);
  const plan = await game.turn.plan(planSteps);
  assert.equal(plan.steps[0].ok, true);
  assert.equal((await game.turn.run(plan, { maxCharge: plan.maxCharge })).rows[0].status, 'applied');
  assert.equal(host.stats.events, 2, 'the line went out once');
  assert.equal(markIn(f).seq, 2, 'the run saved the mark with the turn');
});

// Review 12-20: the plan's mark write can wait behind other writes while a narration writes more
// lines; the write must store the mark as it is then, not as it was when the plan called it.
test("a narration while the plan's mark write waits: no line is written twice", async () => {
  const { f, game, host } = await start();
  await turn(game);
  const set = f.sdk.save.set;
  let release, entered = false;
  const held = new Promise((r) => { release = r; });
  f.sdk.save.set = async (key, value) => { entered = true; await held; f.sdk.save.set = set; return set(key, value); };
  // A save the card started is on its way; the plan's mark write queues behind it.
  const saving = game.save.checkpoint();
  for (let i = 0; i < 50 && !entered; i++) await new Promise((r) => setTimeout(r, 0));
  assert.equal(entered, true, 'the earlier save is under way');
  game.dispatch('note', { text: 'line A' });
  const planning = game.turn.plan(planSteps).catch((error) => error); // stale: line B comes after it
  for (let i = 0; i < 50 && host.stats.events < 2; i++) await new Promise((r) => setTimeout(r, 0));
  assert.equal(host.stats.events, 2, 'the plan wrote line A; its mark write waits');
  game.dispatch('note', { text: 'line B' });
  const narrating = game.ai.narrate('turn', {}).catch((error) => error);
  for (let i = 0; i < 50 && host.stats.events < 3; i++) await new Promise((r) => setTimeout(r, 0));
  assert.equal(host.stats.events, 3, 'the narration wrote line B');
  release();
  await saving;
  assert.equal((await planning).code, 'quote_stale');
  await narrating;
  await turn(game);
  assert.equal(host.stats.events, 3, 'line B is not written twice');
  await game.save.checkpoint();
  assert.equal(markIn(f).seq, 3);
});

test('a plan in a game that has no slot yet writes no mark and takes no slot', async () => {
  const { f, game, host } = await start();
  const before = game.slots.list().length;
  const sets = [];
  const set = f.sdk.save.set;
  f.sdk.save.set = async (key, value) => { sets.push(key); return set(key, value); };
  game.dispatch('note', { text: 'a line' });
  assert.equal((await game.turn.plan(planSteps)).steps[0].ok, true);
  assert.equal(host.stats.events, 1);
  assert.deepEqual(sets, []);
  assert.equal(game.slots.list().length, before);
});
