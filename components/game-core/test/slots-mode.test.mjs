// A game created with { slots: true } plays exactly as before, but keeps everything in one
// compressed save key per game instead of the 1.x keys.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { definition, fixture, planSteps } from '../conformance/fixture.mjs';
import { decodeSlot, encodeSlot } from '../src/slot-codec.mjs';

async function play(f, turns) {
  const game = createGame(definition(), f.sdk, { seed: 'seed', slots: true });
  await game.save.restore();
  if (!f.stored.size) assert.equal(game.save.startNew(), true);
  for (let i = 0; i < turns; i++) {
    const result = await game.turn.run(await game.turn.plan(planSteps));
    assert.deepEqual(result.rows.map((row) => row.status), ['applied']);
  }
  return game;
}

test('turns are saved into hg-s0, compressed, beside the key kept for a turn on its way, with nothing in the 1.x keys', async () => {
  const f = fixture();
  const game = await play(f, 2);
  await game.save.checkpoint();
  assert.deepEqual([...f.stored.keys()].sort(), ['hg-live', 'hg-s0']);
  const { header, body } = decodeSlot(f.stored.get('hg-s0'));
  assert.equal(header.game, definition().id);
  assert.equal(header.unsettled, false);
  assert.ok(header.turn >= 2, `turn ${header.turn}`);
  assert.ok(body.keys['hg-meta'], 'the save layer index lives inside the slot');
});

test('a reload resumes the game from its slot', async () => {
  const f = fixture();
  const first = await play(f, 2);
  await first.save.checkpoint();
  const value = first.state.value;
  const again = createGame(definition(), f.sdk, { seed: 'other', slots: true });
  assert.equal(await again.save.restore(), true);
  assert.equal(again.state.value, value);
  const result = await again.turn.run(await again.turn.plan(planSteps));
  assert.deepEqual(result.rows.map((row) => row.status), ['applied']);
  assert.deepEqual([...f.stored.keys()].sort(), ['hg-live', 'hg-s0']);
});

test('old-format keys are left alone and never read into the game', async () => {
  const f = fixture({ stored: new Map([['hg-meta', { version: 1, entries: [] }], ['hg-pending', { journals: [] }]]) });
  const game = createGame(definition(), f.sdk, { seed: 'seed', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  await game.turn.run(await game.turn.plan(planSteps));
  await game.save.checkpoint();
  assert.deepEqual([...f.stored.keys()].sort(), ['hg-live', 'hg-meta', 'hg-pending', 'hg-s0']);
  assert.deepEqual(f.stored.get('hg-pending'), { journals: [] });
});

test('slots: { label } names the autosave from the game state at every write, and copies keep it', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk, { seed: 'seed', slots: { label: (state) => `Value ${state.value}` } });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  await turn(game);
  await game.save.checkpoint();
  const first = game.state.value;
  assert.equal(game.slots.list().find((row) => row.current).label, `Value ${first}`);
  await turn(game);
  await game.save.checkpoint();
  assert.notEqual(game.state.value, first);
  assert.equal(game.slots.list().find((row) => row.current).label, `Value ${game.state.value}`);
  const atCopy = game.state.value;
  await game.slots.saveAs('hg-s3');
  await game.slots.saveAs('hg-s4', { label: 'Mine' });
  await turn(game);
  await game.save.checkpoint();
  const rows = game.slots.list();
  assert.equal(rows.find((row) => row.key === 'hg-s3').label, `Value ${atCopy}`, 'a copy keeps the name the game had when it was saved');
  assert.equal(rows.find((row) => row.current).label, `Value ${game.state.value}`);
  assert.equal(rows.find((row) => row.key === 'hg-s4').label, 'Mine', 'a name given to saveAs wins');
  assert.throws(() => createGame(definition(), f.sdk, { slots: { label: 'Day' } }), TypeError);
});

async function turn(game) {
  const result = await game.turn.run(await game.turn.plan(planSteps));
  assert.deepEqual(result.rows.map((row) => row.status), ['applied']);
}
const operations = (f) => f.calls.filter(([kind]) => kind === 'run').map(([, , vars]) => vars?.hg?.operation).filter(Boolean);

test('saveAs copies the playing game into a slot bound to nothing; the list says which one is playing', async () => {
  const f = fixture();
  const game = await play(f, 2);
  await game.slots.saveAs('hg-s3', { label: 'Day 2' });
  const rows = game.slots.list();
  const playing = rows.find((row) => row.current);
  const copy = rows.find((row) => row.key === 'hg-s3');
  assert.equal(playing.key, 'hg-s0');
  assert.equal(copy.label, 'Day 2');
  assert.equal(copy.conversation, null);
  assert.equal(copy.origin, playing.conversation);
  await assert.rejects(game.slots.saveAs('hg-s3'), (error) => error.code === 'slot_conflict', 'a slot holding a game needs overwrite');
  await game.slots.saveAs('hg-s3', { overwrite: true, label: 'Day 2 again' });
  assert.equal(game.slots.list().find((row) => row.key === 'hg-s3').label, 'Day 2 again');
});

test('loading a save replays from it in this conversation\'s slot and leaves the save as it was', async () => {
  const f = fixture();
  const game = await play(f, 2);
  const early = game.state.value;
  assert.equal(await game.slots.saveAs(undefined, { label: 'Day 2' }), 'hg-s1', 'the first free slot');
  const saved = structuredClone(f.stored.get('hg-s1'));
  await turn(game); await turn(game);
  assert.notEqual(game.state.value, early);
  const before = new Set(operations(f));
  await game.slots.load('hg-s1');
  assert.equal(game.state.value, early);
  assert.equal(game.locked, null);
  await turn(game);
  await game.save.checkpoint();
  assert.ok(operations(f).slice(-1).every((key) => !before.has(key)), 'the replayed turn is a new call, not the earlier one');
  assert.deepEqual(f.stored.get('hg-s1'), saved, 'turns after loading never touch the save');
  assert.equal(game.slots.list().find((row) => row.current).key, 'hg-s0');
  const reopened = createGame(definition(), f.sdk, { seed: 'other', slots: true });
  assert.equal(await reopened.save.restore(), true);
  assert.equal(reopened.state.value, game.state.value, 'a reload resumes the loaded game');
  await reopened.slots.load('hg-s1');
  assert.equal(reopened.state.value, early, 'and the save loads again');
});

test('a save made in one conversation plays in another, in that conversation\'s own slot', async () => {
  const a = fixture();
  const first = await play(a, 2);
  await first.slots.saveAs('hg-s5');
  const value = first.state.value;
  const b = fixture({ stored: a.stored, transcript: { id: 'second', messages: [], contexts: [], revision: '1' } });
  const second = createGame(definition(), b.sdk, { seed: 'b', slots: true });
  await second.save.restore();
  assert.equal(second.save.startNew(), true);
  await turn(second);
  await second.slots.load('hg-s5');
  assert.equal(second.state.value, value);
  await turn(second);
  await second.save.checkpoint();
  const rows = second.slots.list();
  const own = rows.find((row) => row.current);
  assert.ok(own && own.key !== 'hg-s0' && own.key !== 'hg-s5', `own slot ${own?.key}`);
  assert.equal(rows.find((row) => row.key === 'hg-s0').conversation, decodeSlot(a.stored.get('hg-s0')).header.conversation,
    'the first conversation keeps its own slot');
});

test('a load that cannot happen leaves the game being played as it was', async () => {
  const f = fixture();
  const game = await play(f, 1);
  await game.slots.saveAs('hg-s1');
  await turn(game);
  const value = game.state.value;
  f.stored.set('hg-s2', encodeSlot({ game: definition().id, rev: 1, conversation: null, turn: 1, unsettled: false }, { keys: {}, records: {} }));
  await assert.rejects(game.slots.load('hg-s2'), (error) => error.code === 'slot_unreadable');
  await assert.rejects(game.slots.load('hg-x'), (error) => error.code === 'invalid_plan');
  const running = game.turn.run(await game.turn.plan(planSteps));
  await assert.rejects(game.slots.load('hg-s1'), (error) => error.code === 'BUSY');
  assert.deepEqual((await running).rows.map((row) => row.status), ['applied'], 'the turn plays the game it started on');
  assert.ok(game.state.value > value);
  assert.equal(game.slots.list().find((row) => row.current).key, 'hg-s0');
});

test('a new game replaces the game in this conversation\'s slot; with no free slot a save cannot be made', async () => {
  const f = fixture();
  const game = await play(f, 1);
  await game.slots.startNew();
  assert.equal(game.state.value, 0);
  await turn(game);
  await game.save.checkpoint();
  assert.deepEqual(game.slots.list().map((row) => [row.key, row.current]), [['hg-s0', true]]);
  for (let i = 1; i < 10; i++) f.stored.set('other-' + i, 1);
  await assert.rejects(game.slots.saveAs(), (error) => error.code === 'slots_full');
});

test('remove deletes a slot and the old format, never the playing game', async () => {
  const f = fixture({ stored: new Map([['hg-meta', { version: 1, entries: [] }], ['hg-0', 'x']]) });
  const game = createGame(definition(), f.sdk, { seed: 'seed', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  await turn(game);
  await game.slots.saveAs('hg-s2');
  assert.deepEqual(game.slots.list().find((row) => row.legacy), { key: 'legacy', legacy: true, keys: 2 });
  await assert.rejects(game.slots.remove('hg-s0'), (error) => error.code === 'invalid_plan');
  await game.slots.remove('hg-s2');
  await game.slots.remove('legacy');
  assert.deepEqual([...f.stored.keys()].sort(), ['hg-live', 'hg-s0']);
  assert.deepEqual(game.slots.usage(), { usedKeys: 1, totalKeys: 10, legacyKeys: 0, freeSlots: 9 });
});

test('a slot waiting to settle a turn in another conversation cannot be loaded here', async () => {
  const f = fixture();
  const game = await play(f, 1);
  await game.save.checkpoint();
  f.stored.set('hg-s4', encodeSlot({ game: definition().id, rev: 1, conversation: 'elsewhere', turn: 3, unsettled: true }, { keys: {}, records: {} }));
  await assert.rejects(game.slots.load('hg-s4'), (error) => error.code === 'slot_busy');
  await assert.rejects(game.slots.remove('hg-s4'), (error) => error.code === 'slot_busy');
  assert.equal(game.slots.list().find((row) => row.current).key, 'hg-s0');
});

test('a load runs definition.branch once with a new execution, and the branched state is what gets saved', async () => {
  const f = fixture();
  const calls = [];
  const def = () => definition({ branch: (state, { execution }) => { calls.push(execution); return { ...state, branch: execution }; } });
  const game = createGame(def(), f.sdk, { seed: 'seed', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  await turn(game);
  await game.slots.saveAs('hg-s1');
  await turn(game);
  assert.equal(calls.length, 0, 'saving and playing never branch');
  await game.slots.load('hg-s1');
  assert.equal(calls.length, 1);
  assert.equal(typeof calls[0], 'string');
  assert.equal(game.state.branch, calls[0]);
  await game.slots.load('hg-s1');
  assert.notEqual(calls[1], calls[0], 'each load is its own execution');
  const reopened = createGame(def(), f.sdk, { seed: 'other', slots: true });
  assert.equal(await reopened.save.restore(), true);
  assert.equal(reopened.state.branch, calls[1], 'a reload resumes the branched state');
  assert.equal(calls.length, 2, 'and does not branch again');
});

test('a reload straight after a load resumes the loaded game, not the one it replaced', async () => {
  const f = fixture();
  const game = await play(f, 1);
  await game.slots.saveAs('hg-s1');
  const early = structuredClone(game.state);
  await turn(game); await turn(game);
  await game.slots.load('hg-s1');
  const reopened = createGame(definition(), f.sdk, { seed: 'other', slots: true });
  assert.equal(await reopened.save.restore(), true);
  assert.deepEqual(reopened.state, early);
  assert.equal(reopened.locked, null);
  await turn(reopened);
});

async function withPage(fn) {
  // A page: turns are journaled compactly and flushed on pagehide, as in a browser.
  const page = new EventTarget();
  globalThis.addEventListener = page.addEventListener.bind(page);
  globalThis.removeEventListener = page.removeEventListener.bind(page);
  try { return await fn(page); } finally { delete globalThis.addEventListener; delete globalThis.removeEventListener; }
}

test('opening a game takes no slot: game.save.startNew in a chat with no slot writes nothing until a turn', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk, { seed: 'seed', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual([...f.stored.keys()], []);
  await turn(game);
  await game.save.checkpoint();
  assert.deepEqual([...f.stored.keys()].sort(), ['hg-live', 'hg-s0']);
});

async function until(cond, label = 'the condition', ms = 10_000) {
  const end = performance.now() + ms;
  while (!cond()) {
    if (performance.now() > end) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

for (const action of ['load', 'startNew', 'save.startNew']) {
  test(`a reload after ${action} does not bring back the replaced game from its turn journal`, async () => {
    const f = fixture();
    await withPage(async (page) => {
      const game = await play(f, 1);
      await game.slots.saveAs('hg-s1');
      const early = structuredClone(game.state);
      await turn(game); await turn(game);
      page.dispatchEvent(new Event('pagehide'));
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.ok(decodeSlot(f.stored.get('hg-s0')).body.keys['hg-pending'], 'the later turns sit in a journal');
      if (action === 'load') await game.slots.load('hg-s1');
      else if (action === 'startNew') await game.slots.startNew();
      else {
        assert.equal(game.save.startNew(), true);
        // The new game replaces the old one in the background; wait for the old journal to go
        // rather than for a fixed time (the write hashes state, which can be slow under load).
        await until(() => !decodeSlot(f.stored.get('hg-s0')).body.keys['hg-pending'], 'the replaced game\'s journal to be dropped');
      }
      const expected = action === 'load' ? early : structuredClone(game.state);
      const reopened = createGame(definition(), f.sdk, { seed: 'other', slots: true });
      await reopened.save.restore();
      assert.deepEqual(reopened.state, expected);
      await turn(reopened);
    });
  });
}

test('loading another conversation\'s autosave brings every turn it played, checkpointed or not', async () => {
  const a = fixture();
  const page = new EventTarget();
  globalThis.addEventListener = page.addEventListener.bind(page);
  globalThis.removeEventListener = page.removeEventListener.bind(page);
  let first;
  try { first = await play(a, 3); } finally { delete globalThis.addEventListener; delete globalThis.removeEventListener; }
  const value = first.state.value;
  // The page closes: its turns are flushed as a journal, with no checkpoint written.
  page.dispatchEvent(new Event('pagehide'));
  await new Promise((resolve) => setTimeout(resolve, 20));
  const flushed = decodeSlot(a.stored.get('hg-s0')).body;
  assert.ok(flushed.keys['hg-pending'] && !Object.keys(flushed.records).length, 'only the journal is in the slot');
  const b = fixture({ stored: a.stored, transcript: { id: 'second', messages: [], contexts: [], revision: '1' } });
  const second = createGame(definition(), b.sdk, { seed: 'b', slots: true });
  await second.save.restore();
  assert.equal(second.save.startNew(), true);
  await turn(second);
  await second.save.checkpoint();
  const theirs = second.slots.list().find((row) => row.conversation && !row.current);
  await second.slots.load(theirs.key);
  assert.equal(second.state.value, value);
});

test('a new conversation with every key in use is refused before anything is sent or charged', async () => {
  const f = fixture({ stored: new Map(Array.from({ length: 10 }, (_, i) => ['other-' + i, 1])) });
  const game = createGame(definition(), f.sdk, { seed: 'seed', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  const runs = () => f.calls.filter(([kind]) => kind === 'run').length;
  await assert.rejects(game.turn.run(await game.turn.plan(planSteps)),
    (error) => [error.code, error.sent, error.charged].join() === 'slots_full,false,0');
  assert.equal(runs(), 0);
});
