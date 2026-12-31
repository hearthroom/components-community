// Two pages open on the same card, interleaved: a first save that fails must not leave its slot
// claimed, and deleting a slot must not delete a save another page made after this page read it.
// Where the page cannot see the other's write (it reads the store once, as it opens), only a stage that
// compares versions (saveGuard) can tell it: those cases run with `guard`.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSlotSaves } from '../src/slot-save.mjs';
import { decodeSlot } from '../src/slot-codec.mjs';
import { codeOf, offline, platform, rows, sleep, step } from './support/tabs.mjs';

const applied = [['applied', null, 2]];

/** Two pages on one card: separate page snapshots and conversations over one shared store. */
function twoPages() {
  const first = platform();
  const second = platform({ disk: first.disk, revs: first.revs, id: 'other' });
  return { first, second };
}

const storedKeys = (p) => p.keys().filter((key) => key !== 'hg-live');
const savedValues = (p) => storedKeys(p).map((key) => p.saved(key)).sort((a, b) => a - b);

test('a first save refused after it arrived lets the slot go: another page may take it and this page saves elsewhere', async () => {
  const { first, second } = twoPages();
  const firstTab = first.open({ guard: false });
  const secondTab = second.open({ guard: false });
  const a = await first.play(firstTab);
  const b = await second.play(secondTab);
  a.save.startNew();
  b.save.startNew();
  // Page A's first slot write reaches its own store and the shared one, then the page is told it failed.
  const set = firstTab.sdk.save.set;
  let refused = false;
  firstTab.sdk.save.set = async (key, value, options) => {
    await set(key, value, options);
    if (!refused && key === 'hg-s0') { refused = true; throw offline(); }
  };
  assert.deepEqual(rows(await a.turn.run(step)), applied);
  assert.deepEqual(await a.save.checkpoint(), { ok: false, reason: 'denied' });
  assert.deepEqual(a.slots.list().filter((row) => row.current), [], 'a failed first write must not make the slot current');
  // Another page takes the first slot with its own first save (two turns, value 6).
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  assert.equal((await b.save.checkpoint()).ok, true);
  assert.equal(second.saved('hg-s0'), 6);
  // This page's next save must go to a slot of its own; instead it keeps trying the taken slot.
  const saved = await a.save.checkpoint();
  assert.equal(saved.ok, true, `this page's next save was refused (${JSON.stringify(saved)}); the other page's save is ${second.saved('hg-s0')}`);
  assert.equal(second.saved('hg-s0'), 6, 'the other page\'s save stays in its slot');
  assert.deepEqual(savedValues(first), [3, 6], 'both games are stored');
  assert.equal((await first.play(first.open({ guard: false }))).state.value, 3, 'reloading this chat gets its progress back');
  assert.equal((await second.play(second.open({ guard: false }))).state.value, 6, 'reloading the other chat gets its progress back');
});

test('a first save refused before it arrived lets the slot go: the next save leaves the page that took it alone', async () => {
  const { first, second } = twoPages();
  const firstTab = first.open({ guard: true });
  const secondTab = second.open({ guard: true });
  const a = await first.play(firstTab);
  const b = await second.play(secondTab);
  a.save.startNew();
  b.save.startNew();
  firstTab.fail = (key) => (key === 'hg-s0' ? offline() : null);
  assert.deepEqual(rows(await a.turn.run(step)), applied);
  assert.deepEqual(await a.save.checkpoint(), { ok: false, reason: 'denied' });
  assert.deepEqual(storedKeys(first), [], 'nothing was stored for this page');
  firstTab.fail = null;
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  assert.equal((await b.save.checkpoint()).ok, true);
  assert.equal(second.saved('hg-s0'), 6);
  // Page A's failed first save still thinks hg-s0 is its own; its next save must not replace B's game.
  assert.equal((await a.save.checkpoint()).ok, true);
  assert.equal(second.saved('hg-s0'), 6, 'the other page\'s newer save stays in hg-s0');
  assert.deepEqual(savedValues(first), [3, 6], 'this page writes to a free slot of its own');
  assert.equal((await second.play(second.open({ guard: true }))).state.value, 6, 'reloading the other chat keeps its progress');
  assert.equal((await first.play(first.open({ guard: true }))).state.value, 3, 'reloading this chat finds its own progress');
});

test('slot-save: after a first write fails, the next one looks for a free slot again', async () => {
  const stored = new Map();
  let refuse = null;
  const save = {
    get: (key) => stored.get(key),
    keys: () => [...stored.keys()],
    set(key, value) {
      if (refuse === key) { refuse = null; return Promise.reject(offline()); }
      stored.set(key, structuredClone(value));
      return Promise.resolve();
    },
    remove(key) { stored.delete(key); return Promise.resolve(); },
  };
  const meta = (conversation) => ({ version: 1, entries: [{ slot: 'x', keys: ['hg-0'], conversation, turn: 1 }] });
  const a = createSlotSaves(save, { game: 'wolf' });
  a.bind('c1');
  refuse = 'hg-s0';
  await assert.rejects(a.save.set('hg-meta', meta('c1')), (error) => error.code === 'NETWORK');
  // Another page takes hg-s0.
  const b = createSlotSaves(save, { game: 'wolf' });
  b.bind('c2');
  await b.save.set('hg-meta', meta('c2'));
  assert.deepEqual([...stored.keys()], ['hg-s0']);
  // Page A's next write should take the next free slot, not keep conflicting on the slot it never stored.
  const outcome = await a.save.set('hg-meta', meta('c1')).then(() => 'stored', (error) => error.code);
  assert.equal(outcome, 'stored', `page A's next write: ${outcome}`);
  assert.deepEqual([...stored.keys()].sort(), ['hg-s0', 'hg-s1']);
  assert.deepEqual(a.save.keys(), ['hg-meta']);
});

test('deleting a slot another page saved again after the read does not delete the newer save', async () => {
  const { first, second } = twoPages();
  // Page B plays in another conversation and saves two turns into hg-s0.
  const secondTab = second.open({ guard: true });
  const b = await second.play(secondTab);
  b.save.startNew();
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  assert.equal((await b.save.checkpoint()).ok, true);
  assert.equal(second.saved('hg-s0'), 3);
  // Page A opens now (its snapshot of hg-s0 is the value at 3) and asks to delete hg-s0.
  const reader = first.open({ guard: true });
  const a = await first.play(reader);
  let reachedDelete;
  const atDelete = new Promise((resolve) => { reachedDelete = resolve; });
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const remove = reader.sdk.save.remove;
  reader.sdk.save.remove = async (...args) => { reachedDelete(); await held; return remove(...args); };
  const removing = a.slots.remove('hg-s0');
  await atDelete;
  // While the delete is in flight, page B saves newer progress (value 6) into the same slot.
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  assert.equal((await b.save.checkpoint()).ok, true);
  assert.equal(second.saved('hg-s0'), 6);
  release();
  const outcome = await removing.then(() => 'removed', (error) => error.code);
  assert.notEqual(outcome, 'removed', 'the slot saved again after the read was removed');
  assert.equal(second.saved('hg-s0'), 6, 'the newer save is still stored');
  assert.equal((await second.play(second.open({ guard: true }))).state.value, 6, 'reloading the other chat gets the newer progress back');
});

/** A page that has played one turn and saved it, on a stage that compares versions. */
async function saved(p) {
  const tab = p.open({ guard: true });
  const game = await p.play(tab);
  game.save.startNew();
  await game.turn.run(step);
  assert.equal((await game.save.checkpoint()).ok, true);
  return { tab, game };
}

test('two pages of one chat: a first save does not become a second slot beside the one the other page took', async () => {
  const first = platform(), second = platform({ disk: first.disk, revs: first.revs });
  const mine = first.open({ guard: true }), theirs = second.open({ guard: true });
  const a = await first.play(mine), b = await second.play(theirs);
  a.save.startNew();
  b.save.startNew();
  await b.turn.run(step);
  await b.turn.run(step);
  assert.equal((await b.save.checkpoint()).ok, true);
  assert.equal(second.saved('hg-s0'), 6);
  await a.turn.run(step);
  for (let i = 0; i < 3; i++) assert.equal((await a.save.checkpoint()).ok, false, 'refused, however often it is tried');
  assert.deepEqual(storedKeys(first), ['hg-s0'], 'one chat has one slot');
  assert.equal(second.saved('hg-s0'), 6, 'and what was stored first is still there');
  assert.equal((await first.play(first.open({ guard: true }))).state.value, 6, 'opened again, it goes on from that');
});

test('two pages taking their first slot at the same time get one each', async () => {
  const { first, second } = twoPages();
  const tabs = [first.open({ guard: true }), second.open({ guard: true })];
  const games = [await first.play(tabs[0]), await second.play(tabs[1])];
  for (const [i, tab] of tabs.entries()) { games[i].save.startNew(); tab.travel = 20; }
  await Promise.all(games.map((game) => game.turn.run(step)));
  await games[1].turn.run(step);
  assert.deepEqual((await Promise.all(games.map((game) => game.save.checkpoint()))).map((r) => r.ok), [true, true]);
  assert.deepEqual(savedValues(first), [3, 6]);
  assert.equal((await first.play(first.open())).state.value, 3);
  assert.equal((await second.play(second.open())).state.value, 6);
});

test('a first save that arrived without its answer is written on, not saved twice', async () => {
  const { first } = twoPages();
  const tab = first.open({ guard: true });
  const game = await first.play(tab);
  game.save.startNew();
  tab.lose = (key) => key === 'hg-s0';
  await game.turn.run(step);
  await game.save.checkpoint();
  tab.lose = null;
  assert.equal((await game.save.checkpoint()).ok, true);
  assert.deepEqual(storedKeys(first), ['hg-s0']);
  assert.equal((await first.play(first.open())).state.value, 3);
});

test('deleting a slot nobody touched since goes through; one deleted elsewhere is gone all the same', async () => {
  const { first, second } = twoPages();
  await saved(second);
  const one = await first.play(first.open({ guard: true })), two = await first.play(first.open({ guard: true }));
  await one.slots.remove('hg-s0');
  assert.deepEqual(storedKeys(first), []);
  await two.slots.remove('hg-s0');
  assert.deepEqual(two.slots.list(), []);
});

test('after a refused delete the list shows the newer save, and deleting that one works', async () => {
  const { first, second } = twoPages();
  const other = await saved(second);
  const reader = await first.play(first.open({ guard: true }));
  await other.game.turn.run(step);
  await other.game.save.checkpoint();
  assert.equal(await codeOf(reader.slots.remove('hg-s0')), 'slot_conflict');
  assert.equal(second.saved('hg-s0'), 6);
  await reader.slots.remove('hg-s0');
  assert.deepEqual(storedKeys(first), []);
});

test('saving over another slot is refused when that slot was saved again since it was shown', async () => {
  const { first, second } = twoPages();
  const other = await saved(second);
  const mine = await saved(first);
  await other.game.turn.run(step);
  await other.game.save.checkpoint();
  assert.equal(second.saved('hg-s0'), 6);
  assert.equal(await codeOf(mine.game.slots.saveAs('hg-s0', { overwrite: true })), 'slot_conflict');
  assert.equal(second.saved('hg-s0'), 6);
  await mine.game.slots.saveAs('hg-s0', { overwrite: true });
  assert.equal(second.saved('hg-s0'), 3, 'chosen again, now that the list shows the newer save');
});

test('a stage that stops comparing versions is used as one that never did', async () => {
  const { first, second } = twoPages();
  await saved(second);
  const tab = first.open({ guard: true });
  const game = await first.play(tab);
  tab.noGuard = true;
  game.save.startNew();
  await game.turn.run(step);
  assert.equal((await game.save.checkpoint()).ok, true);
  await game.slots.remove('hg-s0');
  assert.deepEqual(storedKeys(first), ['hg-s1']);
});

test('several writes on their way to a slot another page took all go to the next one, the last of them last', async () => {
  const { first, second } = twoPages();
  const tab = first.open({ guard: true });
  await saved(second);
  tab.travel = 10;
  const meta = (turn) => ({ version: 1, entries: [{ slot: 'x', keys: ['hg-0'], conversation: 'c1', turn }] });
  const a = createSlotSaves(tab.sdk.save, { game: 'wolf', guard: () => true });
  a.bind('c1');
  const writes = [a.save.set('hg-meta', meta(1)), a.save.set('hg-mark', 'x'), a.save.set('hg-meta', meta(2))];
  assert.deepEqual((await Promise.allSettled(writes)).map((r) => r.reason?.code ?? 'stored'), ['stored', 'stored', 'stored']);
  assert.equal(a.active().key, 'hg-s1');
  const reader = createSlotSaves(first.open().sdk.save, { game: 'wolf' });
  reader.bind('c1');
  assert.deepEqual([reader.save.get('hg-meta').entries[0].turn, reader.save.get('hg-mark')], [2, 'x']);
  assert.equal(second.saved('hg-s0'), 3);
});

test('several writes on their way to the slot another page of the same chat took are all refused', async () => {
  const first = platform(), second = platform({ disk: first.disk, revs: first.revs });
  const tab = first.open({ guard: true });
  await saved(second);
  const { conversation } = decodeSlot(second.disk.get('hg-s0')).header;
  tab.travel = 10;
  const meta = (turn) => ({ version: 1, entries: [{ slot: 'x', keys: ['hg-0'], conversation, turn }] });
  const { game } = decodeSlot(second.disk.get('hg-s0')).header;
  const a = createSlotSaves(tab.sdk.save, { game, guard: () => true });
  a.bind(conversation);
  a.letGo?.();
  const writes = [a.save.set('hg-meta', meta(1)), a.save.set('hg-mark', 'x'), a.save.set('hg-meta', meta(2))];
  assert.deepEqual((await Promise.allSettled(writes)).map((r) => r.reason?.code ?? 'stored'), Array(3).fill('slot_conflict'));
  assert.deepEqual(storedKeys(first), ['hg-s0']);
  assert.equal(second.saved('hg-s0'), 3);
});

// What a stage that does not compare versions still allows. The live site is one until
// CARD_SAVE_VERSIONS is on there; these change only with the stage.
test('known limitation, without saveGuard: a first save takes over a slot another page took since this one opened', async () => {
  const { first, second } = twoPages();
  const a = await first.play(first.open({ guard: false }));
  a.save.startNew();
  const b = await second.play(second.open({ guard: false }));
  b.save.startNew();
  await b.turn.run(step);
  await b.save.checkpoint();
  assert.equal(second.saved('hg-s0'), 3);
  await a.turn.run(step);
  await a.turn.run(step);
  assert.equal((await a.save.checkpoint()).ok, true);
  assert.equal(first.saved('hg-s0'), 6, 'written over the other page\'s game');
  assert.equal((await second.play(second.open({ guard: false }))).state.value, 0, 'which is gone');
});

test('known limitation, without saveGuard: remove deletes what another page saved since this one opened', async () => {
  const { first, second } = twoPages();
  const b = await second.play(second.open({ guard: false }));
  b.save.startNew();
  await b.turn.run(step);
  await b.save.checkpoint();
  const a = await first.play(first.open({ guard: false }));
  await b.turn.run(step);
  await b.save.checkpoint();
  assert.equal(second.saved('hg-s0'), 6);
  await a.slots.remove('hg-s0');
  assert.deepEqual(storedKeys(first), []);
});

test('without saveGuard: the slot a first save left behind can be deleted, here and after reopening', async () => {
  for (const reopen of [false, true]) {
    const p = platform();
    const tab = p.open({ guard: false });
    let game = await p.play(tab);
    game.save.startNew();
    const { set } = tab.sdk.save;
    let refused = false;
    tab.sdk.save.set = async (key, ...rest) => { await set(key, ...rest); if (!refused && key === 'hg-s0') { refused = true; throw offline(); } };
    await game.turn.run(step);
    assert.equal((await game.save.checkpoint()).ok, false);
    assert.equal((await game.save.checkpoint()).ok, true);
    if (reopen) game = await p.play(p.open({ guard: false }));
    assert.equal(game.state.value, 3);
    assert.deepEqual(game.slots.list().map((row) => [row.key, row.current]), [['hg-s0', false], ['hg-s1', true]]);
    await game.slots.remove('hg-s0');
    assert.deepEqual(storedKeys(p), ['hg-s1']);
  }
});

for (const guard of [true, false]) {
  test(`a first save that arrived without its answer is not written over by the chat opened next (saveGuard: ${guard})`, async () => {
    const p = platform({ id: 'chat-1' });
    const tab = p.open({ guard });
    let lose = true;
    if (guard) tab.lose = (key) => lose && key === 'hg-s0';
    else {
      // The page goes back to what it had, an empty key; the store keeps the save.
      const { get, keys, set } = tab.sdk.save;
      const unseen = new Set();
      Object.assign(tab.sdk.save, {
        get: (key) => (unseen.has(key) ? undefined : get(key)),
        keys: () => keys().filter((key) => !unseen.has(key)),
        set: async (key, ...rest) => {
          unseen.delete(key);
          await set(key, ...rest);
          if (lose && key === 'hg-s0') { unseen.add(key); throw offline(); }
        },
      });
    }
    const game = await p.play(tab);
    game.save.startNew();
    game.dispatch('move', { by: 66 });
    assert.equal((await game.save.checkpoint()).ok, false);
    lose = false;
    const first = { ...p.transcript };
    Object.assign(p.transcript, { id: 'chat-2', messages: [], contexts: [], revision: '1' });
    tab.f.emit('conversation:switch', { conversationId: 'chat-2' });
    await sleep(200);
    game.save.startNew();
    game.dispatch('move', { by: 99 });
    assert.equal((await game.save.checkpoint()).ok, true);
    assert.deepEqual([p.saved('hg-s0'), p.saved('hg-s1')], [66, 99]);
    Object.assign(p.transcript, first);
    assert.equal((await p.play(p.open({ guard }))).state.value, 66, 'the chat before still has its game');
  });
}

test('slot-save: a write behind the first checkpoint waits for it and goes to the same slot, with the checkpoint in it', async () => {
  for (const lost of [false, true]) {
    const p = platform();
    const tab = p.open({ guard: true });
    tab.travel = 30;
    const slots = createSlotSaves(tab.sdk.save, { game: 'conformance', guard: () => true });
    slots.bind('c1');
    if (lost) tab.fail = () => { tab.fail = null; return offline(); };
    const checkpoint = slots.save.set('hg-meta', { entries: [{ slot: 'a', keys: ['hg-0'] }] },
      { parts: { chunks: [['hg-0', '{"machine":{"g":1}}']], covered: () => false } });
    const mark = slots.save.set('hg-channel', { token: 'tok-1' });
    assert.equal(await codeOf(checkpoint), lost ? 'NETWORK' : null);
    await mark;
    assert.deepEqual(storedKeys(p), ['hg-s0']);
    const { keys, records } = decodeSlot(p.disk.get('hg-s0')).body;
    assert.deepEqual(keys['hg-channel'], { token: 'tok-1' });
    assert.deepEqual(records, lost ? {} : { a: { machine: { g: 1 } } });
  }
});
