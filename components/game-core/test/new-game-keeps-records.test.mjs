// A chat with earlier progress in its records and no save of its own (a fork, or a save that was
// deleted): the card opens it and starts a new game as usual. The platform deletes the records no
// line of the stream reaches, so the stream moves at the new game's first AI call, not before:
// until then the player can still take the earlier progress back.
import assert from 'node:assert/strict';
import test from 'node:test';
import { channelDefinition, seat } from './support/channel-game.mjs';
import { createChannelHost, withChannel } from './support/channel-sdk.mjs';
import { offline, platform, rows, sleep, step, storeError } from './support/tabs.mjs';

/** A chat played to 6 whose save is gone, and a page on another chat. */
async function recordsOnly() {
  const p = platform(), host = createChannelHost(), { open, play } = p;
  p.open = () => open({ wrap: (sdk) => withChannel(sdk, { contexts: [{ ...seat, contextBudget: 1e6 }], host }) });
  p.play = (tab) => play(tab, channelDefinition());
  const [tab, game] = await p.begin();
  await game.turn.run(step);
  assert.equal((await game.save.checkpoint()).ok, true);
  tab.close();
  p.disk.clear();
  return { p, host, kept: host.live(), said: host.seen(seat).length, moved: host.stats.restores };
}
const same = ({ host, kept, said, moved }) => assert.deepEqual([host.live(), host.seen(seat).length, host.stats.restores], [kept, said, moved]);

/** As a card does when a chat opens. */
async function opens(chat) {
  const game = await chat.p.play(chat.p.open());
  assert.equal(game.state.value, 0);
  assert.equal(game.save.startNew(), true);
  await sleep(60);
  return game;
}

test('opening the card deletes nothing, and progress these records cannot bring back is not offered', async () => {
  // This card's calls carry none of the game's moves (replay: 'none'), as every AI seat's do.
  const chat = await recordsOnly();
  const game = await opens(chat);
  same(chat);
  assert.deepEqual([await game.save.earlier(), await game.save.historyAvailable()], ['none', false]);
  // Asked for all the same: refused, nothing locks, and the game started goes on.
  assert.equal(await game.save.restore(undefined, { manual: true }), false);
  assert.equal(game.locked, null);
  same(chat);
  assert.equal(game.save.startNew(), true);
  assert.deepEqual(rows(await game.turn.run(step)), [['applied', null, 2]]);
  assert.deepEqual([game.state.value, game.locked], [3, null]);
});

test('a copy of the new game is saved before any AI call: nothing is deleted, and the copy can be loaded', async () => {
  const chat = await recordsOnly();
  const game = await opens(chat);
  game.dispatch('move', { by: 5 });
  const key = await game.slots.saveAs();
  same(chat);
  assert.deepEqual(rows(await game.turn.run(step)), [['applied', null, 2]]);
  await game.slots.load(key);
  assert.equal(game.state.value, 5);
  assert.deepEqual(rows(await game.turn.run(step)), [['applied', null, 2]]);
  assert.deepEqual([game.state.value, game.locked], [8, null]);
});

test('the page is opened again and again before a turn: still nothing is deleted', async () => {
  const chat = await recordsOnly();
  for (let i = 0; i < 3; i++) await opens(chat);
  same(chat);
});

test('the new game is played instead: its first AI call leaves the earlier line, and it plays on', async () => {
  const chat = await recordsOnly();
  const game = await opens(chat);
  for (const value of [3, 6]) {
    assert.deepEqual(rows(await game.turn.run(step)), [['applied', null, 2]]);
    assert.deepEqual([game.state.value, game.locked], [value, null]);
  }
  assert.equal(chat.host.stats.restores, chat.moved + 1);
  assert.equal((await game.save.checkpoint()).ok, true);
  const again = await chat.p.play(chat.p.open());
  assert.equal(again.state.value, 6);
  assert.deepEqual(rows(await again.turn.run(step)), [['applied', null, 2]]);
});

test('started while the chat could not be read: nothing is deleted once it can', async () => {
  const chat = await recordsOnly();
  const tab = chat.p.open();
  let down = true;
  const { list } = tab.sdk.history;
  tab.sdk.history.list = async (...args) => { if (down) throw offline(); return list(...args); };
  const game = await chat.p.play(tab);
  game.save.stopWaiting();
  assert.equal(game.save.startNew(undefined, { replace: true }), true);
  down = false;
  await sleep(2600);
  same(chat);
  assert.deepEqual(rows(await game.turn.run(step)), [['applied', null, 2]]);
  assert.equal(chat.host.stats.restores, chat.moved + 1);
});

for (const [name, ask] of Object.entries({
  'a call of one step': (game) => game.ai.call('resolve', {}),
  narration: (game) => game.ai.narrate('turn', {}),
  'a turn': (game) => game.turn.run(step),
})) test(`the new game's first AI call is ${name}: the earlier line is left, and turns go on`, async () => {
  const chat = await recordsOnly();
  const game = await opens(chat);
  await ask(game);
  assert.deepEqual([chat.host.stats.restores, game.locked], [chat.moved + 1, null]);
  const { value } = game.state;
  assert.deepEqual(rows(await game.turn.run(step)), [['applied', null, 2]]);
  assert.deepEqual([game.state.value, game.locked], [value + 3, null]);
});

test('the earlier calls cannot be read as the new game starts: its turn waits, unsent and free, and goes on after', async () => {
  const chat = await recordsOnly();
  const tab = chat.p.open();
  const { list } = tab.sdk.context;
  let down = true;
  tab.sdk.context.list = async (...args) => { if (down) throw offline(); return list(...args); };
  const game = await chat.p.play(tab);
  assert.equal(game.save.startNew(), true);
  const { sends } = chat.p;
  assert.deepEqual([(await game.turn.run(step)).rows[0].error, chat.p.sends], ['NETWORK', sends]);
  same(chat);
  down = false;
  assert.deepEqual(rows(await game.turn.run(step)), [['applied', null, 2]]);
  assert.equal(game.locked, null);
});

test('another page plays on in the chat after the new game started: that is not passed over', async () => {
  const p = platform();
  const [tab] = await p.begin();
  tab.close();
  p.disk.clear();
  const here = await p.play(p.open()), there = await p.play(p.open());
  assert.equal(there.save.startNew(), true);
  assert.equal(here.save.startNew(), true);
  await sleep(60);
  assert.deepEqual(rows(await there.turn.run(step)), [['applied', null, 2]]);
  const { sends } = p;
  await here.turn.run(step).catch(() => null);
  assert.deepEqual([here.locked, p.sends], ['newer_progress', sends]);
  assert.equal(there.state.value, 3);
});

for (const [name, code] of [['refused', 'BUSY'], ['lost on the way', 'NETWORK']]) for (const reload of [false, true]) test(`the move at the first AI call is ${name}, ${reload ? 'the page closed and opened again' : 'asked for again'}: no lock, and the new game goes on`, async () => {
  const chat = await recordsOnly();
  const { p, host } = chat;
  const tab = p.open();
  let game = await p.play(tab);
  assert.equal(game.save.startNew(), true);
  const { restore } = host.channel;
  host.channel.restore = async (token) => { if (code === 'NETWORK') await restore(token); throw storeError(code, 'no'); };
  const { sends } = p;
  await game.turn.run(step).catch(() => null);
  assert.deepEqual([p.sends, game.locked], [sends, null]);
  host.channel.restore = restore;
  if (reload) { tab.close(); game = await p.play(p.open()); }
  if (game.turn.pending()) await game.turn.resume({ manual: true });
  if (game.state.value === 0) assert.deepEqual(rows(await game.turn.run(step)), [['applied', null, 2]]);
  assert.deepEqual([game.state.value, game.locked, p.sends], [3, null, sends + 1]);
  assert.deepEqual(rows(await game.turn.run(step)), [['applied', null, 2]]);
  assert.equal(game.locked, null);
});
