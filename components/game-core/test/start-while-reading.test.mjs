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

test('the card is told of the switch: a new game or a load asked for right there is refused', async () => {
  for (const ask of ['load', 'startNew', 'save.startNew']) {
    const { p, game, go, first, second, a, b } = await twoChats({ paid: [false, false] });
    const copy = await game.slots.saveAs();
    game.dispatch('move', { by: 1 });
    await game.save.checkpoint();
    const kept = saves(p);
    let answer;
    const off = game.on('route:invalidate', ({ reason }) => {
      if (reason !== 'navigation') return;
      answer = ask === 'save.startNew' ? Promise.resolve(game.save.startNew()) : game.slots[ask](ask === 'load' ? copy : undefined).then(() => 'done', (error) => error.code);
    });
    await go(second);
    off?.();
    assert.equal(await answer, ask === 'save.startNew' ? false : 'not_ready', ask);
    assert.deepEqual([game.state.value, saves(p)], [b, kept], ask);
    await go(first);
    assert.equal(game.state.value, a + 1, ask);
  }
});

for (const how of ['slots.startNew', 'save.startNew', 'slots.load']) {
  test(`${how} is still being written when the player turns to a chat whose AI is answering: that answer is not lost`, async () => {
    const p = platform();
    const [tab, game] = await p.begin();
    const copy = await game.slots.saveAs();
    assert.deepEqual((await game.turn.run(step)).rows.map((row) => row.status), ['applied']);
    assert.equal((await game.save.checkpoint()).ok, true);
    const first = { ...p.transcript };
    const go = async (chat) => { Object.assign(p.transcript, chat); tab.f.emit('conversation:switch', { conversationId: chat.id }); await sleep(60); };
    // Another page of this browser: the second chat has a call on its way.
    const other = platform({ disk: p.disk, id: 'second' });
    const [answering, theirs] = await other.begin();
    const { call } = await other.running(answering, theirs);
    const second = { ...other.transcript };
    assert.ok(theirs.turn.pending());

    // The write of the replaced game has arrived; the page hears of it after the switch.
    const mine = p.open();
    const page = await p.play(mine);
    const { set } = mine.sdk.save;
    const arrived = Promise.withResolvers(), heard = Promise.withResolvers();
    const before = JSON.stringify(p.disk.get('hg-s0'));
    mine.sdk.save.set = async (key, value) => {
      await set(key, value);
      if (key === 'hg-s0' && JSON.stringify(p.disk.get('hg-s0')) !== before && p.saved() !== 6) { arrived.resolve(); await heard.promise; }
    };
    const replaced = how === 'save.startNew' ? Promise.resolve(page.save.startNew()) : page.slots[how.slice(6)](how === 'slots.load' ? copy : undefined);
    await Promise.race([arrived.promise, sleep(1000)]);
    Object.assign(p.transcript, second);
    mine.f.emit('conversation:switch', { conversationId: 'second' });
    await sleep(60);
    assert.ok(page.turn.pending(), 'the call on its way is known');
    heard.resolve();
    await replaced;
    await sleep(80);
    assert.ok(page.turn.pending(), 'and still is');
    const again = await p.play(p.open());
    assert.ok(again.turn.pending(), 'and to a page opened later');
    call.settle(3);

    // The first chat has the game the player asked for, not the one it replaced.
    Object.assign(p.transcript, first);
    const back = await p.play(p.open());
    assert.deepEqual([back.locked, back.state.value], [null, how === 'slots.load' ? 3 : 0]);
  });
}

test('turning to another chat in the middle of a turn: once that chat is read, a new game starts', async () => {
  const { p, tab, game, go, second, b } = await twoChats();
  const { call, result } = await p.running(tab, game);
  await go(second, 0);
  assert.equal(game.save.startNew(), false);
  await assert.rejects(game.slots.startNew());
  call.settle(3);
  await result;
  while (game.state.value !== b) await sleep(5);
  await game.slots.startNew();
  assert.equal(game.state.value, 0);
});

test('a card the platform gives no saves: a chat is not said to have one', async () => {
  const p = platform();
  const tab = p.open();
  const deny = () => { throw storeError('HOST_DENIED', 'saves are not available'); };
  tab.sdk.save = { get: deny, keys: deny, async set() { deny(); }, async remove() { deny(); } };
  const game = createGame(definition(), tab.sdk, { seed: 's', slots: true });
  const told = [];
  game.on('save:missing', ({ localSlotMismatch }) => told.push(localSlotMismatch));
  assert.equal(await game.save.restore(), false);
  tab.f.emit('conversation:switch', { conversationId: p.transcript.id });
  await sleep(60);
  assert.deepEqual(told, [false, false]);
});

for (const [what, stall] of [
  ['the list of messages', (sdk) => { const { list } = sdk.history; sdk.history.list = () => new Promise(() => {}); return () => { sdk.history.list = list; }; }],
  ['the list of archives', (sdk) => { const { list } = sdk.archive; sdk.archive.list = () => new Promise(() => {}); return () => { sdk.archive.list = list; }; }],
]) {
  test(`${what} never comes: after a while the chat counts as not read, and it can be read again`, async (t) => {
    const { p, tab, game, go, second, b } = await twoChats({ paid: [false, false] });
    const kept = saves(p);
    const told = [];
    game.on('save:missing', ({ localSlotMismatch }) => told.push(localSlotMismatch));
    const turns = async () => { for (let i = 0; i < 30; i++) await new Promise(setImmediate); };
    const mend = stall(tab.sdk);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    await go(second, 0);
    await turns();
    t.mock.timers.tick(15_000);
    await turns();
    assert.deepEqual([told, game.save.startNew()], [[], false], 'a slow read is waited for');
    t.mock.timers.tick(10_000);
    await turns();
    t.mock.timers.reset();
    assert.equal(told.length, 1);
    mend();
    assert.equal(await game.save.restore(), true);
    assert.deepEqual([game.state.value, saves(p)], [b, kept]);
  });
}

test('an empty chat whose messages never come: a new game starts after a while', async (t) => {
  const p = platform();
  const tab = p.open();
  tab.sdk.history.list = () => new Promise(() => {});
  const game = createGame(definition(), tab.sdk, { seed: 's', slots: true });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  void game.save.restore();
  for (let i = 0; i < 30; i++) await new Promise(setImmediate);
  assert.equal(game.save.startNew(), false);
  t.mock.timers.tick(25_000);
  for (let i = 0; i < 30; i++) await new Promise(setImmediate);
  assert.equal(game.save.startNew(), true);
});

test('a game is imported while the chat is still being read: refused, and no save is written over', async () => {
  for (const paid of all) {
    const { p, game, net, go, second, b } = await twoChats({ paid });
    const text = game.save.export().replace(/"value":\d+/, '"value":500');
    const kept = saves(p);
    net.slow = 80;
    await go(second, 20);
    assert.equal(await game.save.import(text), false, called(paid));
    game.dispatch('move', { by: 1 });
    await game.save.checkpoint();
    await sleep(200);
    assert.deepEqual([game.state.value, saves(p)], [b, kept], called(paid));
    // Once it has been read, a game can be imported; as before, not over AI calls that were paid for.
    assert.equal(await game.save.import(text), !paid[1], called(paid));
    assert.equal(game.state.value, paid[1] ? b : 500, called(paid));
  }
});
