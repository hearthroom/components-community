// definition.channel: seats that remember through the card stream (sdk.channel). game-core
// writes what the game recorded before each context call and moves the stream with slots.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { decodeSlot, encodeSlot } from '../src/slot-codec.mjs';
import { definition, fixture, model, planSteps } from '../conformance/fixture.mjs';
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
  const sdk = withChannel(f.sdk, { contexts: [{ ...seat, contextBudget: options.budget ?? 1e6 }], entries: options.entries ?? true });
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
  // Intentional change in 1.7.0: the move is written as made before the seat's call goes out,
  // so a reload cannot make it again over that call.
  assert.equal(Object.hasOwn(markIn(f), 'restore'), false, 'written as made before the call');
});

// The seat's entries are listed as on the server: a stream move drops the calls on the branch
// the head left, so the anchor the turn began with can be gone when its call comes back.
test('a load owed to the next turn moves the stream before the turn takes its position', async () => {
  const { game, host } = await start({ entries: true });
  await turn(game);
  await turn(game);
  await game.slots.saveAs('hg-s3');
  await turn(game);
  host.busyOnRestore = 1;
  await game.slots.load('hg-s3');
  const value = game.state.value;
  const result = await turn(game);
  assert.equal(result.rows[0].charged, 2);
  assert.equal(game.state.value, value + 2, 'the seat\'s move is applied');
  assert.equal(game.turn.pending(), null);
  assert.equal(host.entries('turn').length, 6, 'the replaced turn\'s call is gone; this one is listed');
  await turn(game);
});

test('a stream started over inside a turn keeps the turn on the new stream', async () => {
  const { game, host } = await start({ entries: true });
  await turn(game);
  await turn(game);
  assert.equal(game.dispatch('rematch', {}).ok, true);
  game.dispatch('note', { text: 'n1' });
  const value = game.state.value;
  await turn(game);
  assert.equal(game.state.value, value + 2);
  assert.equal(game.turn.pending(), null);
  assert.equal(host.entries('turn').length, 2, 'only this match\'s call is listed');
  await turn(game);
});

test('a paid call another page made is not dropped by this page loading a save', async () => {
  const { sdk, game, host } = await start({ entries: true });
  await turn(game);
  await game.slots.saveAs('hg-s3');
  await turn(game);
  // Another page of this conversation makes a paid seat call on the line this page plays.
  await sdk.context.run('turn', { value: 0, hg: { operation: 'hg:fixture-game:other-page:9:0', execution: 'other-page' } }, {});
  const listed = host.entries('turn').length;
  const restores = host.stats.restores;
  const loaded = await game.slots.load('hg-s3').then(() => 'loaded', (error) => error?.code ?? error?.message);
  assert.notEqual(loaded, 'loaded', 'the load is refused');
  assert.equal(host.stats.restores, restores, 'the stream is not moved');
  assert.equal(host.entries('turn').length, listed, 'the other page\'s call is still on the stream');
  const result = await (async () => game.turn.run(await game.turn.plan(planSteps)))().catch((error) => ({ error }));
  assert.equal(host.stats.restores, restores, 'nor by the next turn');
  assert.equal(result.error?.code, 'not_ready', 'this page does not play on as if the other page\'s call were gone');
});

test('a load while a seat call is out is refused; after it settles the load moves the stream', async () => {
  const f = fixture();
  let release;
  const run = f.sdk.context.run.bind(f.sdk.context);
  f.sdk.context.run = async (...args) => { if (release === null) await new Promise((r) => { release = r; }); return run(...args); };
  const sdk = withChannel(f.sdk, { contexts: [{ ...seat, contextBudget: 1e6 }], entries: true });
  const game = createGame(channelDefinition(), sdk, { seed: 'seed', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  const host = sdk.channelHost;
  await turn(game);
  await game.slots.saveAs('hg-s3');
  release = null;
  const running = game.turn.run(await game.turn.plan(planSteps));
  while (release === null) await new Promise((r) => setImmediate(r));
  const restores = host.stats.restores;
  await assert.rejects(game.slots.load('hg-s3'), (error) => error.code === 'BUSY');
  assert.equal(host.stats.restores, restores, 'nothing is moved while the call is out');
  release();
  assert.deepEqual((await running).rows.map((row) => row.status), ['applied']);
  await game.slots.load('hg-s3');
  assert.equal(host.stats.restores, restores + 1);
  await turn(game);
  assert.equal(game.turn.pending(), null);
});

test('a reload right after a load moved the stream finishes the move and plays on', async () => {
  const { sdk, game, host } = await start({ entries: true });
  await turn(game);
  await turn(game);
  await game.slots.saveAs('hg-s3');
  await turn(game);
  await game.slots.load('hg-s3');
  // The page goes away before writing anything after the move.
  const again = createGame(channelDefinition(), sdk, { seed: 'other', slots: true });
  assert.equal(await again.save.restore(), true);
  assert.equal(again.state.value, 4);
  await turn(again);
  assert.equal(again.state.value, 6);
  assert.equal(again.turn.pending(), null);
  assert.equal(host.entries('turn').length, 6);
  await turn(again);
});

test('a reload after a paid turn on the moved line does not move the stream again', async () => {
  const { f, sdk, game, host } = await start({ entries: true });
  await turn(game);
  await turn(game);
  await game.slots.saveAs('hg-s3');
  await turn(game);
  await game.slots.load('hg-s3');
  // The page goes away right after the seat's call is sent: the slot is what it was then.
  let atCall = null;
  const run = sdk.context.run;
  sdk.context.run = async function (...args) { atCall ??= f.stored.get("hg-s0"); return run.apply(this, args); };
  await turn(game);
  sdk.context.run = run;
  assert.equal(Object.hasOwn(decodeSlot(atCall).body.keys['hg-channel'], 'restore'), false, 'the move is written as made before the call');
  f.stored.set('hg-s0', atCall);
  const restores = host.stats.restores;
  const listed = host.entries('turn').length;
  const seqs = host.entries('turn').map((e) => e.seq);
  const again = createGame(channelDefinition(), sdk, { seed: 'other', slots: true });
  assert.equal(await again.save.restore(), true);
  // What the reload makes of that call is what it makes of any turn whose page went away
  // after sending it; the move is not made again over it.
  await again.turn.run(await again.turn.plan(planSteps));
  assert.equal(host.stats.restores, restores, 'the stream is not moved again');
  assert.deepEqual(host.entries('turn').slice(0, listed).map((e) => e.seq), seqs, 'the call made before the reload stays listed');
});

test('a copy saved after a direct seat call loads and plays on', async () => {
  const { game, host } = await start({ entries: true });
  await turn(game);
  await game.ai.call('resolve', null);
  await game.slots.saveAs('hg-s3');
  const listed = host.entries('turn').length;
  await turn(game);
  await game.slots.load('hg-s3');
  assert.equal(host.entries('turn').length, listed, 'the seat is back where the copy was saved');
  await turn(game);
  assert.equal(game.turn.pending(), null);
  await game.slots.load('hg-s3');
  await turn(game);
});

test('a move a 1.6 save still owes after making it plays on', async () => {
  const { f, sdk, game, host } = await start({ entries: true });
  await turn(game);
  await turn(game);
  await game.slots.saveAs('hg-s3');
  await turn(game);
  host.busyOnRestore = 1;
  await game.slots.load('hg-s3');
  // 1.6 made the move without writing the slot after it, and recorded no anchors.
  await sdk.channel.restore(markIn(f, 'hg-s3').token);
  const strip = (key, drop) => {
    const slot = decodeSlot(f.stored.get(key));
    for (const field of drop) delete slot.body.keys['hg-channel'][field];
    f.stored.set(key, encodeSlot(slot.header, slot.body));
  };
  strip('hg-s0', ['expect', 'from', 'seats', 'moved']);
  strip('hg-s3', ['seats']);
  const again = createGame(channelDefinition(), sdk, { seed: 'other', slots: true });
  assert.equal(await again.save.restore(), true);
  await turn(again);
  assert.equal(again.turn.pending(), null);
  await again.slots.load('hg-s3');
  await turn(again);
  assert.equal(again.save.startNew(), true);
});

test('loading an earlier save, then a later one, then the earlier again plays on each time', async () => {
  const { game, host } = await start({ entries: true });
  await turn(game);
  await game.slots.saveAs('hg-s3');
  await turn(game);
  await turn(game);
  await game.slots.saveAs('hg-s4');
  await game.slots.load('hg-s3');
  await turn(game);
  assert.equal(game.state.value, 4);
  await game.slots.load('hg-s4');
  assert.equal(host.entries('turn').length, 6, 'the later save\'s calls are listed again');
  await turn(game);
  assert.equal(game.state.value, 8);
  await game.slots.load('hg-s3');
  await turn(game);
  await turn(game);
  assert.equal(game.state.value, 6);
  assert.equal(game.turn.pending(), null);
});

test('a save from before seat anchors were recorded loads and plays on', async () => {
  const { f, game } = await start({ entries: true });
  await turn(game);
  await turn(game);
  await game.slots.saveAs('hg-s3');
  const { header, body } = decodeSlot(f.stored.get('hg-s3'));
  assert.ok(body.keys['hg-channel'].seats, 'a new save records them');
  delete body.keys['hg-channel'].seats;
  f.stored.set('hg-s3', encodeSlot(header, body));
  await turn(game);
  await game.slots.load('hg-s3');
  await turn(game);
  assert.equal(game.state.value, 6);
  assert.equal(game.turn.pending(), null);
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

// Without seat entries listed: import refuses a state once the seats list paid calls, so the
// stream start-over is checked here on its own.
test('importing an earlier state starts the stream over from what it holds', async () => {
  const { game, host } = await start({ entries: false });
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
test('a confirmed turn whose own quote is refused after the write says context_full', async () => {
  const { game, host } = await start({ budget: 300 });
  for (let i = 0; i < 20; i++) {
    // New lines are recorded first; the plan is quoted before they go out to the stream.
    for (let n = 0; n < 6; n++) game.dispatch('note', { text: 'x'.repeat(60) });
    const plan = await game.turn.plan(planSteps);
    if (!plan.steps[0].ok || host.stats.refused) break;
    const before = host.stats.refusedQuotes;
    const result = await game.turn.run(plan, { maxCharge: plan.maxCharge });
    if (host.stats.refusedQuotes > before) {
      assert.deepEqual(result.rows.map((row) => [row.status, row.charged, row.error, row.reason]),
        [['stopped', 0, 'LIMIT_REACHED', 'context_full']]);
      assert.equal(game.turn.retryable()?.reason, 'context_full');
      return;
    }
  }
  assert.fail('the confirmed turn was never refused at its own quote');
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

// A seat whose answers the test sets: by(n) is the move the nth call answers.
function scripted(def = channelDefinition()) {
  const f = fixture();
  const ctl = { runs: 0, by: () => 2 };
  f.sdk.context.run = async (id, vars, opts) => { ctl.runs += 1; f.calls.push(['run', id, vars, opts]); return model(ctl.by(ctl.runs)); };
  const sdk = withChannel(f.sdk, { contexts: [{ ...seat, contextBudget: 1e6 }], entries: true });
  const make = () => createGame(def, sdk, { seed: 'seed', slots: true });
  return { f, sdk, ctl, make, host: sdk.channelHost };
}
const statuses = async (game, steps = planSteps) => {
  try { return (await game.turn.run(await game.turn.plan(steps))).rows.map((row) => row.status); } catch (error) { return error.code; }
};
const owedIn = (stored) => Object.hasOwn(decodeSlot(stored).body.keys['hg-channel'] ?? {}, 'restore');
// Fails the first slot write that would store the stream move as made.
function failWriteAfterMove(f) {
  const set = f.sdk.save.set;
  const gate = { armed: false, failed: 0 };
  f.sdk.save.set = async (key, value) => {
    const mark = decodeSlot(value).body.keys['hg-channel'];
    if (gate.armed && mark?.landed && !Object.hasOwn(mark, 'restore')) {
      gate.armed = false;
      gate.failed += 1;
      throw Object.assign(new Error('save down'), { code: 'NETWORK' });
    }
    return set(key, value);
  };
  return gate;
}
// The slot as stored each time a seat call goes out.
function slotAtCalls(f, sdk) {
  const seen = [];
  const run = sdk.context.run;
  sdk.context.run = async function (...args) { seen.push(f.stored.get('hg-s0')); return run.apply(this, args); };
  return seen;
}

for (const via of ['turn', 'game.ai.call']) {
  test(`a stream started over by ${via} sends nothing while the slot still owes the move`, async () => {
    const { f, sdk, make, host } = scripted();
    const game = make();
    await game.save.restore();
    game.save.startNew();
    await turn(game);
    await turn(game);
    await game.save.checkpoint();
    game.dispatch('rematch', {});
    game.dispatch('note', { text: 'n1' });
    const gate = failWriteAfterMove(f);
    const atCalls = slotAtCalls(f, sdk);
    gate.armed = true;
    if (via === 'turn') await statuses(game); else await game.ai.call('resolve', null).catch(() => null);
    assert.equal(gate.failed, 1, 'the write after the move failed once');
    assert.deepEqual(atCalls.map(owedIn), atCalls.map(() => false), 'no call went out while the slot owed the move');
    // The page goes away right after its last call: a reload does not move the stream over it.
    const listed = host.entries('turn').map((e) => e.seq);
    if (atCalls.length) f.stored.set('hg-s0', atCalls.at(-1));
    const restores = host.stats.restores;
    const again = make();
    assert.equal(await again.save.restore(), true);
    await statuses(again);
    assert.equal(host.stats.restores, restores, 'the stream is not moved again');
    assert.deepEqual(host.entries('turn').slice(0, listed.length).map((e) => e.seq), listed);
  });
}

test('a load whose move the next turn makes keeps that turn\'s journal when its step is paid and adds no command', async () => {
  const base = channelDefinition();
  const { fallback: _none, ...resolve } = base.steps.resolve;
  const { f, ctl, make, host } = scripted({ ...base, steps: { ...base.steps, resolve } });
  const game = make();
  await game.save.restore();
  game.save.startNew();
  await turn(game);
  await turn(game);
  await game.slots.saveAs('hg-s3');
  await turn(game);
  host.busyOnRestore = 2;
  await game.slots.load('hg-s3');
  ctl.by = () => 0;
  assert.equal((await statuses(game)).every((status) => status === 'failed'), true);
  ctl.by = () => 2;
  const again = make();
  assert.equal(await again.save.restore(), true);
  assert.deepEqual(await statuses(again), ['applied'], 'the slot kept the paid turn');
  assert.deepEqual(await statuses(again), ['applied']);
  void f;
});

test('a load costs one slot write more than 1.6.x, a new match inside a turn two', async () => {
  const { f, make, host } = scripted();
  const game = make();
  await game.save.restore();
  game.save.startNew();
  await turn(game);
  await turn(game);
  await game.slots.saveAs('hg-s3');
  await turn(game);
  let writes = f.writes.length;
  let restores = host.stats.restores;
  await game.slots.load('hg-s3');
  assert.equal(host.stats.restores - restores, 1);
  // The game and its dropped journals, as in 1.6.x, then the move made.
  assert.equal(f.writes.length - writes, 3, 'a load');
  game.dispatch('rematch', {});
  game.dispatch('note', { text: 'n1' });
  writes = f.writes.length;
  restores = host.stats.restores;
  await turn(game);
  assert.equal(host.stats.restores - restores, 1);
  // The turn's journal owing the move, then with the move made (1.6.x wrote neither).
  assert.equal(f.writes.length - writes, 2, 'a new match inside a turn');
});
