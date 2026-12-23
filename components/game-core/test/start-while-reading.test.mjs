// A new game is asked for before the chat's own save has been read: after a switch to another chat, or
// on opening the page. Until it is read, no save may be replaced: neither that of the chat before,
// which the page still holds, nor that of this chat, which the player has not seen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { definition } from '../conformance/fixture.mjs';
import { platform, sleep, step, storeError } from './support/tabs.mjs';

const saves = (p) => JSON.stringify([...p.disk].filter(([key]) => /^hg-s/.test(key)));
/** Two chats of one card with a save each. paid: whether an AI was called in them. */
async function twoChats({ paid = [true, true] } = {}) {
  const p = platform();
  const tab = p.open();
  const game = createGame(definition(), tab.sdk, { seed: 'seed', slots: true });
  await game.save.restore();
  const net = { slow: 0 };
  for (const group of ['history', 'archive']) {
    const { list } = tab.sdk[group];
    tab.sdk[group].list = async (...args) => { if (net.slow) await sleep(net.slow); return list(...args); };
  }
  const go = async (chat, wait = 60) => { Object.assign(p.transcript, chat); tab.f.emit('conversation:switch', { conversationId: chat.id }); if (wait) await sleep(wait); };
  const play = async (call, by) => {
    assert.equal(game.save.startNew(), true);
    if (call) await game.turn.run(step);
    game.dispatch('move', { by });
    assert.equal((await game.save.checkpoint()).ok, true);
    return [{ ...p.transcript }, game.state.value];
  };
  const [first, a] = await play(paid[0], 10);
  await go({ id: 'second', messages: [], contexts: [], revision: '1' });
  const [second, b] = await play(paid[1], 100);
  await go(first);
  assert.equal(game.state.value, a);
  return { p, tab, game, net, go, first, second, a, b };
}
const all = [[true, true], [true, false], [false, true], [false, false]];
const called = (paid) => paid.map((yes) => (yes ? 'AI called' : 'free moves only')).join(', ');
const refused = { code: 'not_ready' };

for (const paid of all) {
  test(`${called(paid)}: a new game while the chat is still being read is refused, and right after it starts`, async () => {
    const { p, game, net, go, second, b } = await twoChats({ paid });
    const kept = saves(p);
    net.slow = 120;
    await go(second, 0);
    for (const at of [0, 40]) {
      await sleep(at);
      assert.equal(game.save.startNew(), false);
      await assert.rejects(game.slots.startNew(), refused);
      await assert.rejects(game.slots.load('hg-s0'), refused);
    }
    while (game.state.value !== b) await sleep(1);
    assert.equal(saves(p), kept);
    await game.slots.startNew();
    assert.equal(game.state.value, 0);
    const now = JSON.parse(saves(p));
    assert.deepEqual(now[0], JSON.parse(kept)[0], 'the chat before keeps its save');
  });

  test(`${called(paid)}: back to the first chat while the second is being read: nothing is replaced`, async () => {
    const { p, game, net, go, first, second, a, b } = await twoChats({ paid });
    const kept = saves(p);
    net.slow = 120;
    await go(second, 40);
    await go(first, 20);
    assert.equal(game.save.startNew(), false);
    await assert.rejects(game.slots.startNew(), refused);
    await sleep(300);
    assert.deepEqual([game.state.value, saves(p)], [a, kept]);
    net.slow = 0;
    await go(second);
    assert.equal(game.state.value, b);
  });

  test(`${called(paid)}: the save of the chat cannot be taken out: said to be there, and no save is written over`, async () => {
    const { p, tab, game, go, second, b } = await twoChats({ paid });
    const kept = JSON.parse(saves(p));
    const { get } = tab.sdk.save;
    let broken = true;
    tab.sdk.save.get = (key) => { if (broken && key === 'hg-s1') { broken = 'was'; throw storeError('HOST_DENIED', 'saves are not available'); } return get(key); };
    const told = [];
    game.on('save:missing', ({ localSlotMismatch }) => told.push(localSlotMismatch));
    await go(second);
    assert.deepEqual([broken, told.at(-1)], ['was', true]);
    broken = false;
    // Read again, it is there.
    assert.equal(await game.save.restore(), true);
    assert.deepEqual([game.state.value, JSON.parse(saves(p))], [b, kept]);
  });
}

test('a save that stays damaged: the player can start over, in a place of its own', async () => {
  const { p, tab, game, go, second } = await twoChats({ paid: [false, false] });
  const kept = JSON.parse(saves(p));
  const { get } = tab.sdk.save;
  tab.sdk.save.get = (key) => { const value = get(key); return key === 'hg-s1' && value ? { ...value, body: 'x', data: 'x', z: 'x' } : value; };
  await go(second);
  assert.equal(game.save.startNew(), true);
  game.dispatch('move', { by: 7 });
  assert.equal((await game.save.checkpoint()).ok, true);
  assert.deepEqual(JSON.parse(saves(p)).slice(0, 2), kept);
});

test('opening the page: a new game before the save is read is refused, and the save comes', async () => {
  const { p, tab, second, b } = await twoChats();
  Object.assign(p.transcript, second);
  tab.close();
  const kept = saves(p);
  const next = p.open();
  const { list } = next.sdk.history;
  next.sdk.history.list = async (...args) => { await sleep(80); return list(...args); };
  const game = createGame(definition(), next.sdk, { seed: 'n', slots: true });
  const restored = game.save.restore();
  assert.equal(game.save.startNew(), false);
  await assert.rejects(game.slots.startNew(), refused);
  assert.equal(await restored, true);
  assert.deepEqual([game.state.value, saves(p)], [b, kept]);
});

test('a chat with no save whose reading failed holds nothing back for good', async () => {
  const p = platform();
  const tab = p.open();
  const { list } = tab.sdk.history;
  tab.sdk.history.list = async () => { throw storeError('NETWORK', 'offline'); };
  const game = createGame(definition(), tab.sdk, { seed: 's', slots: true });
  tab.f.emit('conversation:switch', { conversationId: p.transcript.id });
  await sleep(60);
  assert.equal(game.save.startNew(), true);
  tab.sdk.history.list = list;
  assert.equal(await game.save.restore(), false);
  assert.equal(game.save.startNew(), true);
});
