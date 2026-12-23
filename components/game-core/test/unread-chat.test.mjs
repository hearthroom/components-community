// The player turns to another chat and its records cannot be read: that is not a chat without a save.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { definition } from '../conformance/fixture.mjs';
import { offline, platform, sleep, step } from './support/tabs.mjs';

async function twoChats() {
  const p = platform();
  const [tab, game] = await p.begin();
  const first = { ...p.transcript };
  const go = async (chat) => { Object.assign(p.transcript, chat); tab.f.emit('conversation:switch', { conversationId: chat.id }); await sleep(60); };
  await go({ id: 'second', messages: [], contexts: [], revision: '1' });
  await game.slots.startNew();
  await game.turn.run(step);
  game.dispatch('move', { by: 100 });
  await game.save.checkpoint();
  const second = { ...p.transcript };
  await go(first);
  assert.equal(game.state.value, 3);
  const told = [];
  game.on('save:missing', ({ type: _type, ...rest }) => told.push(rest));
  // which: the reads that fail while net.down is set.
  const net = { down: false };
  const cut = (group, name) => { const read = tab.sdk[group][name]; tab.sdk[group][name] = async (...args) => { if (net.down) throw offline(); return read(...args); }; };
  return { p, tab, game, first, second, go, told, net, cut };
}
const reads = { history: [['history', 'list']], archive: [['archive', 'list']], everything: [['history', 'list'], ['archive', 'list'], ['context', 'instances'], ['context', 'list']] };

for (const what of ['history', 'everything']) test(`${what} cannot be read: said to be unread, not missing, and the save is there once it can`, async () => {
  const { p, game, second, go, told, net, cut } = await twoChats();
  for (const read of reads[what]) cut(...read);
  const kept = new Map(p.disk);
  net.down = true;
  await go(second);
  assert.deepEqual(told, [{ localSlotMismatch: false, unread: true }]);
  assert.equal(await game.save.earlier(), 'unread');
  assert.equal(await game.save.restore(), false);
  assert.equal(told.length, 2);
  net.down = false;
  assert.equal(await game.save.restore(), true);
  assert.equal(game.state.value, 103);
  assert.deepEqual([...p.disk], [...kept]);
});

for (const what of ['history', 'archive', 'everything']) test(`a chat never played, ${what} cannot be read: unread until it can, then surely without a save`, async () => {
  const { game, go, told, net, cut } = await twoChats();
  for (const read of reads[what]) cut(...read);
  net.down = true;
  await go({ id: 'third', messages: [], contexts: [], revision: '1' });
  assert.deepEqual(told.at(-1), { localSlotMismatch: false, unread: true });
  net.down = false;
  assert.equal(await game.save.restore(), false);
  assert.deepEqual(told.at(-1), { localSlotMismatch: false });
  assert.equal(await game.save.earlier(), 'none');
});

for (const name of ['instances', 'list']) test(`a chat never played, its seats' records cannot be read (${name}): whether it has earlier progress is unread, not none`, async () => {
  const { game, go, told, net, cut } = await twoChats();
  cut('context', name);
  net.down = true;
  await go({ id: 'third', messages: [], contexts: [], revision: '1' });
  assert.deepEqual(told.at(-1), { localSlotMismatch: false });
  assert.equal(await game.save.earlier(), 'unread');
  net.down = false;
  assert.equal(await game.save.earlier(), 'none');
});

test('earlier progress in the records, and a chat with a save, are told apart', async () => {
  const { p, game, first, second, go } = await twoChats();
  await go(second);
  assert.equal(await game.save.earlier(), 'save');
  await go(first);
  // A fork: the records came along, the save did not.
  await go({ ...second, id: 'fork', contexts: structuredClone(second.contexts) });
  assert.equal(await game.save.earlier(), 'some');
  assert.equal(p.keys().length, 2);
});

// A card that only knows "no save came back: start a new game", written before `unread` existed.
const until = async (ok, what, ms = 8000) => { const end = Date.now() + ms; while (!ok()) { assert.ok(Date.now() < end, what); await sleep(20); } };
const failing = {
  'the line is down': () => offline(),
  'too many reads': () => Object.assign(new Error('slow down'), { code: 'RATE_LIMITED', retryAfterMs: 10 }),
};
for (const [why, error] of Object.entries(failing)) {
  test(`${why} for a moment while the page opens: the save of free moves is not passed over for a new game, and comes by itself`, async () => {
    const p = platform();
    const first = p.open();
    const before = await p.play(first);
    before.save.startNew();
    before.dispatch('move', { by: 100 });
    assert.equal((await before.save.checkpoint()).ok, true);
    first.close();
    const kept = JSON.stringify([...p.disk]);
    const tab = p.open();
    const { list } = tab.sdk.history;
    let down = true;
    tab.sdk.history.list = async (...args) => { if (down) throw error(); return list(...args); };
    const game = createGame(definition(), tab.sdk, { seed: 's', slots: true });
    const started = [];
    game.on('save:missing', () => started.push(game.save.startNew()));
    assert.equal(await game.save.restore(), false);
    assert.deepEqual(started, [false]);
    assert.equal(game.dispatch('move', { by: 1 }).ok, false);
    down = false;
    await until(() => game.state.value === 100, 'the save');
    assert.deepEqual([game.locked, JSON.stringify([...p.disk])], [null, kept]);
    assert.deepEqual((await game.turn.run(step)).rows.map((row) => row.status), ['applied']);
    assert.equal((await game.save.checkpoint()).ok, true);
    const again = await p.play(p.open());
    assert.deepEqual([again.locked, again.state.value], [null, 103]);
  });

  test(`${why} for a moment on the way to an empty chat: the new game starts by itself once that is known`, async () => {
    const { p, game, first, go, net, tab } = await twoChats();
    const { list } = tab.sdk.history;
    tab.sdk.history.list = async (...args) => { if (net.down) throw error(); return list(...args); };
    const started = [];
    game.on('save:missing', () => started.push(game.save.startNew()));
    net.down = true;
    await go({ id: 'third', messages: [], contexts: [], revision: '1' });
    if (started.length === 0) await until(() => started.length, 'the answer');
    assert.deepEqual(started, [false]);
    net.down = false;
    await until(() => started.includes(true), 'the new game');
    assert.equal(game.state.value, 0);
    assert.deepEqual((await game.turn.run(step)).rows.map((row) => row.status), ['applied']);
    await go(first);
    assert.equal(game.state.value, 3);
    assert.equal(p.keys().length, 3);
  });
}

test('nothing of this game is stored on the device: a chat that cannot be read holds no new game back, and it is not read over', async () => {
  const p = platform();
  const tab = p.open();
  let asked = 0;
  tab.sdk.history.list = async () => { asked++; throw offline(); };
  const game = createGame(definition(), tab.sdk, { seed: 's', slots: true });
  assert.equal(await game.save.restore(), false);
  assert.equal(game.save.startNew(), true);
  game.dispatch('move', { by: 7 });
  const before = asked;
  await sleep(2600);
  assert.deepEqual([asked, game.state.value], [before, 7]);
});
