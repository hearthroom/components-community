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

/** The page has been open for a while. */
function aged(t, ms = 180_000) {
  const [now, tick] = [Date.now, performance.now.bind(performance)];
  t.mock.method(Date, 'now', () => now() + ms);
  t.mock.method(performance, 'now', () => tick() + ms);
}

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

test('the records are read once as the page opens, also when the card asks for earlier progress then', async () => {
  const chat = await recordsOnly();
  const tab = chat.p.open();
  let reads = 0;
  const { list } = tab.sdk.context;
  tab.sdk.context.list = (...args) => { reads++; return list(...args); };
  const game = await chat.p.play(tab);
  assert.equal(await game.save.earlier(), 'none');
  assert.equal(reads, 1);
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

for (const asked of [true, false]) test(`the player starts long after opening the page, ${asked ? 'with the line down for a moment: the new game goes on' : 'which could not read the records as it opened: it stops unsent, and goes on once reloaded'}`, async (t) => {
  const chat = await recordsOnly();
  const { p } = chat;
  const tab = p.open();
  const { list } = tab.sdk.context;
  let down = !asked;
  tab.sdk.context.list = async (...args) => { if (down) throw offline(); return list(...args); };
  let game = await p.play(tab);
  await sleep(40);
  const { sends } = p;
  aged(t);
  // The line is down as the game starts.
  down = true;
  assert.equal(game.save.startNew(), true);
  assert.deepEqual([(await game.turn.run(step)).rows[0].error, p.sends], ['NETWORK', sends]);
  down = false;
  if (!asked) {
    await game.turn.run(step).catch(() => null);
    assert.deepEqual([game.locked, p.sends], ['newer_progress', sends]);
    tab.close();
    t.mock.restoreAll();
    game = await opens(chat);
  }
  assert.deepEqual(rows(await game.turn.run(step)), [['applied', null, 2]]);
  assert.deepEqual([game.locked, p.sends], [null, sends + 1]);
});

for (const old of [false, true]) for (const plain of [false, true]) test(`the earlier calls come slowly, and the game is saved before: its turn goes on all the same (${old ? 'open for long' : 'just opened'}${plain ? ', no card stream' : ''})`, async (t) => {
  const chat = plain ? { p: platform() } : await recordsOnly();
  if (plain) { const [first] = await chat.p.begin(); first.close(); chat.p.disk.clear(); }
  const tab = chat.p.open();
  const { list } = tab.sdk.context;
  tab.sdk.context.list = async (...args) => { await sleep(300); return list(...args); };
  const game = await chat.p.play(tab);
  if (old) aged(t);
  assert.equal(game.save.startNew(), true);
  game.dispatch('move', { by: 5 });
  await game.save.checkpoint();
  assert.deepEqual(rows(await game.turn.run(step)), [['applied', null, 2]]);
  assert.deepEqual([game.state.value, game.locked], [8, null]);
});

for (const plain of [false, true]) for (const down of [false, true]) test(`the new game is saved and the page closed before the earlier calls were read (${down ? 'they do not come' : 'they come slowly'}${plain ? ', no card stream' : ''}): it is played on after a reload`, async () => {
  const chat = plain ? { p: platform() } : await recordsOnly();
  if (plain) { const [first] = await chat.p.begin(); first.close(); chat.p.disk.clear(); }
  const tab = chat.p.open();
  const { list } = tab.sdk.context;
  tab.sdk.context.list = async (...args) => { await sleep(200); if (down) throw offline(); return list(...args); };
  const game = await chat.p.play(tab);
  assert.equal(game.save.startNew(), true);
  game.dispatch('move', { by: 5 });
  const saved = await game.save.checkpoint();
  tab.close();
  const next = await chat.p.play(chat.p.open());
  // Not saved while the calls cannot be read: a save that did not know of them would be stopped by them.
  assert.deepEqual([saved.ok, next.state.value, next.locked], [!down, down ? 0 : 5, null]);
  if (down) assert.equal(next.save.startNew(), true);
  const { value } = next.state;
  assert.deepEqual(rows(await next.turn.run(step)), [['applied', null, 2]]);
  assert.deepEqual([next.state.value, next.locked], [value + 3, null]);
});

for (const long of [true, false]) for (const free of [false, true]) for (const slots of [true, false]) test(`a page left open while another plays and saves, then a new game there: the other's save stays (${slots ? 'slots' : 'one set of keys'}, ${long ? 'much later' : 'right after'}${free ? ', after a move' : ''})`, async (t) => {
  const p = platform();
  const idle = await p.play(p.open(), undefined, { slots });
  const other = await p.play(p.open(), undefined, { slots });
  assert.equal(other.save.startNew(), true);
  for (let i = 0; i < 3; i++) assert.deepEqual(rows(await other.turn.run(step)), [['applied', null, 2]]);
  assert.equal((await other.save.checkpoint()).ok, true);
  if (long) aged(t);
  const { sends } = p;
  idle.save.startNew();
  if (free) idle.dispatch('move', { by: 1 });
  await idle.turn.run(step).catch(() => null);
  await idle.save.checkpoint();
  await sleep(60);
  assert.deepEqual([idle.locked, p.sends], ['newer_progress', sends]);
  assert.equal((await p.play(p.open(), undefined, { slots })).state.value, 9);
});

for (const long of [true, false]) for (const [name, ask] of Object.entries({
  'a turn': (game) => game.turn.run(step),
  'a call of one step': (game) => game.ai.call('resolve', {}),
  narration: (game) => game.ai.narrate('turn', {}),
  'a copy of the game': (game) => game.slots.saveAs(),
})) test(`a page left open while another plays with a card stream, then ${name} of a new game there (${long ? 'much later' : 'right after'}): the other's records and save stay`, async (t) => {
  const p = platform(), host = createChannelHost(), { open } = p;
  p.open = () => open({ wrap: (sdk) => withChannel(sdk, { contexts: [{ ...seat, contextBudget: 1e6 }], host }) });
  const play = () => p.play(p.open(), channelDefinition());
  const idle = await play(), other = await play();
  assert.equal(other.save.startNew(), true);
  for (let i = 0; i < 3; i++) assert.deepEqual(rows(await other.turn.run(step)), [['applied', null, 2]]);
  assert.equal((await other.save.checkpoint()).ok, true);
  if (long) aged(t);
  const { sends } = p, said = host.seen(seat).length, { restores } = host.stats;
  idle.save.startNew();
  await ask(idle).catch(() => null);
  await sleep(60);
  assert.deepEqual([p.sends, host.seen(seat).length, host.stats.restores], [sends, said, restores]);
  assert.equal(idle.locked, 'newer_progress');
  const next = await play();
  assert.equal(next.state.value, 9);
  assert.deepEqual(rows(await next.turn.run(step)), [['applied', null, 2]]);
});

test('known limitation: restored from the records and played on, and that save is lost too: said not to come back, nothing locks', async () => {
  // The restored game sends its events to a new stream, so that no seat reads a line twice; its
  // calls then start from a state only the save holds, and the earlier ones are gone.
  const own = channelDefinition();
  const def = { ...own, steps: Object.fromEntries(Object.entries(own.steps).map(([name, { replay, ...rest }]) => [name, rest])) };
  const p = platform(), host = createChannelHost(), { open } = p;
  const page = () => p.play(open({ wrap: (sdk) => withChannel(sdk, { contexts: [{ ...seat, contextBudget: 1e6 }], host }) }), def);
  const first = await page();
  assert.equal(first.save.startNew(), true);
  assert.deepEqual(rows(await first.turn.run(step)).map(([status]) => status), ['applied']);
  p.disk.clear();
  const game = await page();
  assert.equal(game.save.startNew(), true);
  assert.equal(await game.save.earlier(), 'some');
  assert.equal(await game.save.restore(undefined, { manual: true }), true);
  assert.equal(game.state.value, 3);
  await game.turn.run(step);
  assert.deepEqual([game.state.value, game.locked], [6, null]);
  assert.equal((await game.save.checkpoint()).ok, true);
  assert.equal((await page()).state.value, 6);
  p.disk.clear();
  const last = await page();
  assert.equal(await last.save.earlier(), 'none');
  assert.equal(await last.save.restore(undefined, { manual: true }), false);
  assert.equal(last.save.startNew(), true);
  await last.turn.run(step);
  assert.deepEqual([last.state.value, last.locked], [3, null]);
});
