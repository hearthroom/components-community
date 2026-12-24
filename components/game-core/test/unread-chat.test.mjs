// The player turns to another chat and its records cannot be read: that is not a chat without a save.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { definition } from '../conformance/fixture.mjs';
import { offline, platform, sleep, step, storeError } from './support/tabs.mjs';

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

test('nothing of this game is stored on the device: a chat that cannot be read holds no new game back, and what is played stays', async () => {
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
  // Asked again, so that this game can be saved; what is played stays as it is.
  assert.ok(asked > before);
  assert.equal(game.state.value, 7);
});

// ---- The card is opened, or the player turns to a chat, and it is not known whether it has a save ----

/** One chat with a game (3 paid, then 110), saved; the page is gone. */
async function saved() {
  const p = platform();
  const [tab, game] = await p.begin();
  game.dispatch('move', { by: 107 });
  assert.equal((await game.save.checkpoint()).ok, true);
  tab.close();
  return p;
}
/** A page whose history cannot be read, with this code, until net.code is cleared. */
function opened(p, code, options = { slots: true }) {
  const tab = p.open(), net = { code, asked: 0 };
  const { list } = tab.sdk.history;
  tab.sdk.history.list = async (...args) => { net.asked++; if (net.code) throw storeError(net.code, 'no'); return list(...args); };
  return { tab, net, game: createGame(definition(), tab.sdk, { seed: 's', ...options }) };
}
const slot = (p, key) => JSON.stringify(p.disk.get(key));

for (const code of ['NETWORK', 'UNAUTHORIZED', 'HISTORY_UNAVAILABLE', 'BUSY', 'INTERNAL']) test(`the card is opened and the chat cannot be read (${code}): no new game, and the save comes by itself once it can`, async () => {
  const p = await saved();
  const kept = [...p.disk].map(String);
  const { net, game } = opened(p, code);
  const told = [];
  game.on('save:missing', ({ unread }) => told.push(unread === true));
  assert.equal(await game.save.restore(), false);
  assert.deepEqual([told, game.save.startNew()], [[true], false]);
  net.code = null;
  await until(() => game.state.value === 110, 'the save');
  assert.deepEqual([...p.disk].map(String), kept);
});

/** The save came by itself after restore() had answered false. */
async function cameLate() {
  const p = await saved();
  const { net, game } = opened(p, 'NETWORK');
  assert.equal(await game.save.restore(), false);
  net.code = null;
  await until(() => game.state.value === 110, 'the save');
  return { p, game };
}

test('a card that goes by what restore() said does not start over the save that came meanwhile', async () => {
  const { p, game } = await cameLate();
  assert.equal(game.save.startNew(), false);
  await game.save.checkpoint();
  assert.equal(game.state.value, 110);
  assert.equal((await p.play(p.open())).state.value, 110);
  // Only that one: from here on it is the player who asks.
  assert.equal(game.save.startNew(), true);
  assert.equal(game.state.value, 0);
});

test('a new game the player asks for over the save that came meanwhile is started', async () => {
  for (const before of [
    () => {},
    (game) => game.dispatch('move', { by: 1 }),
    (game) => game.turn.run(step),
    (game) => game.save.opened(),
  ]) {
    const { game } = await cameLate();
    await before(game);
    assert.equal(before.length ? game.save.startNew() : game.save.startNew(undefined, { replace: true }), true);
    assert.equal(game.state.value, 0);
  }
});

test('surely no save after all: the card starts its new game at the first try', async () => {
  const p = await saved();
  const { net, game } = opened(p, 'NETWORK');
  p.transcript.id = 'another';
  p.transcript.contexts = [];
  assert.equal(await game.save.restore(), false);
  net.code = null;
  const told = [];
  game.on('save:missing', ({ unread }) => told.push(unread === true));
  await until(() => told.includes(false), 'the answer');
  assert.equal(game.save.startNew(), true);
});

for (const code of ['HOST_DENIED', 'NOT_SUPPORTED']) test(`a host that keeps no records (${code}) holds no game back`, async () => {
  const p = platform();
  const { tab, game } = opened(p, code);
  tab.sdk.archive.list = async () => { throw storeError(code, 'no'); };
  const told = [];
  game.on('save:missing', ({ unread }) => told.push(unread === true));
  assert.equal(await game.save.restore(), false);
  assert.deepEqual([told, game.save.startNew()], [[false], true]);
});

test('the player would rather start a new game: it takes a slot of its own, the save stays, and no AI is called before the chat is read', async () => {
  const p = await saved();
  const kept = slot(p, 'hg-s0');
  const { tab, net, game } = opened(p, 'UNAUTHORIZED');
  assert.equal(await game.save.restore(), false);
  assert.equal(game.save.startNew(), false);
  assert.equal(game.save.stopWaiting(), true);
  assert.equal(game.save.startNew(), true);
  assert.equal(game.dispatch('move', { by: 5 }).ok, true);
  const { sends } = p;
  const refused = await game.turn.run(step);
  assert.deepEqual([p.sends, refused.rows[0].charged, game.locked, game.state.value], [sends, 0, null, 5]);
  net.code = null;
  const played = await game.turn.run(step);
  assert.deepEqual([played.rows[0].status, game.state.value], ['applied', 8]);
  assert.equal((await game.save.checkpoint()).ok, true);
  assert.equal(slot(p, 'hg-s0'), kept);
  tab.close();
  const next = await p.play(p.open());
  assert.deepEqual([next.state.value, next.locked], [8, null]);
  assert.deepEqual((await next.turn.run(step)).rows[0].status, 'applied');
});

test('that new game is saved by itself once the chat can be read, without an AI call', async () => {
  const p = await saved();
  const kept = slot(p, 'hg-s0');
  const { net, game } = opened(p, 'NETWORK');
  await game.save.restore();
  game.save.stopWaiting();
  game.save.startNew();
  game.dispatch('move', { by: 5 });
  net.code = null;
  await until(() => p.keys().length === 2, 'the new game to be stored');
  assert.deepEqual([slot(p, 'hg-s0'), game.state.value], [kept, 5]);
  assert.equal((await p.play(p.open())).state.value, 5);
});

test('turned to a chat that cannot be read, a new game there touches neither its save nor the one of the chat before', async () => {
  const { p, game, first, second, go, net, cut } = await twoChats();
  for (const read of reads.everything) cut(...read);
  const kept = [slot(p, 'hg-s0'), slot(p, 'hg-s1')];
  net.down = true;
  await go(second);
  assert.equal(game.save.startNew(), false);
  assert.equal(game.save.stopWaiting(), true);
  assert.equal(game.save.startNew(), true);
  game.dispatch('move', { by: 5 });
  await game.save.checkpoint();
  net.down = false;
  await until(() => p.keys().length === 3, 'the new game to be stored');
  assert.deepEqual([slot(p, 'hg-s0'), slot(p, 'hg-s1')], kept);
  await go(first);
  assert.equal(game.state.value, 3);
  await go(second);
  assert.equal(game.state.value, 5);
});

for (const from of ['another chat', 'opening the card']) test(`the read does not come back at all (${from}): the player can start a new game without waiting for its end`, async () => {
  const { p, tab, game: before, second, go } = await twoChats();
  const kept = [slot(p, 'hg-s0'), slot(p, 'hg-s1')];
  let game = before, page = tab, answer;
  if (from === 'opening the card') { tab.close(); Object.assign(p.transcript, second); page = p.open(); game = createGame(definition(), page.sdk, { seed: 'seed', slots: true }); }
  const { list } = page.sdk.history;
  page.sdk.history.list = (...args) => new Promise((resolve) => { answer ??= () => resolve(list(...args)); });
  if (from === 'opening the card') { void game.save.restore(); await sleep(60); } else await go(second);
  assert.equal(game.save.startNew(), false);
  assert.equal(game.save.stopWaiting(), true);
  assert.equal(game.save.startNew(), true);
  assert.equal(game.dispatch('move', { by: 5 }).ok, true);
  // The old answer comes after all: it does not take the new game away.
  page.sdk.history.list = list;
  answer();
  await until(() => p.keys().length === 3, 'the new game to be stored', 30_000);
  assert.deepEqual([slot(p, 'hg-s0'), slot(p, 'hg-s1'), game.state.value], [...kept, 5]);
});

test('after a slot was loaded, or another game started from the menu, startNew() is not held back', async () => {
  for (const act of [(game) => game.slots.startNew(), (game) => game.slots.load('hg-s1'), (game) => game.save.restore('hg-s0')]) {
    const { p, tab, first } = await twoChats();
    tab.close();
    Object.assign(p.transcript, first);
    const { net, game } = opened(p, 'NETWORK');
    assert.equal(await game.save.restore(), false);
    net.code = null;
    await until(() => game.state.value === 3, 'the save');
    await act(game);
    assert.equal(game.save.startNew(), true);
  }
});

test('all slots taken: the new game is not started where it could not be kept', async () => {
  const p = await saved();
  for (let i = 1; i < 10; i++) p.disk.set(`hg-s${i}`, structuredClone(p.disk.get('hg-s0')));
  const { game } = opened(p, 'NETWORK');
  await game.save.restore();
  assert.deepEqual([game.save.stopWaiting(), game.save.startNew()], [false, false]);
});

test('saves without slots: there is no place of its own for a new game, so it waits', async () => {
  const p = platform();
  const old = p.open();
  const before = await p.play(old, definition(), { slots: false });
  before.save.startNew();
  before.dispatch('move', { by: 9 });
  await before.save.checkpoint();
  old.close();
  const { net, game } = opened(p, 'NETWORK', {});
  assert.equal(await game.save.restore(), false);
  assert.deepEqual([game.save.stopWaiting(), game.save.startNew()], [false, false]);
  net.code = null;
  await until(() => game.state.value === 9, 'the save');
});

test('nothing stored yet and one read fails: the game started meanwhile is kept, and what its turn cost with it', async () => {
  const p = platform();
  const { tab, net, game } = opened(p, 'NETWORK');
  assert.equal(await game.save.restore(), false);
  assert.equal(game.save.startNew(), true);
  net.code = null;
  assert.equal((await game.turn.run(step)).rows[0].status, 'applied');
  game.dispatch('move', { by: 5 });
  assert.equal((await game.save.checkpoint()).ok, true);
  tab.close();
  const next = await p.play(p.open());
  assert.deepEqual([next.state.value, next.locked], [8, null]);
});

test('the list of chats is behind after a switch: that is not a chat without a save', async () => {
  const { tab, game, first, second, go } = await twoChats();
  const { list } = tab.sdk.archive;
  let behind = true;
  tab.sdk.archive.list = async () => (behind ? { items: [{ id: first.id, isCurrent: true, messageCount: 0 }] } : list());
  const told = [];
  game.on('save:missing', ({ unread }) => told.push(unread === true));
  await go(second);
  assert.deepEqual([told, game.save.startNew()], [[true], false]);
  behind = false;
  await until(() => game.state.value === 103, 'the second game');
});

for (const name of ['instances', 'list']) test(`the seats' records never answer (${name}): earlier() ends all the same, as unread`, async (t) => {
  const { tab, game, go } = await twoChats();
  await go({ id: 'third', messages: [], contexts: [], revision: '1' });
  if (name === 'list') tab.sdk.context.instances = async () => [{ context: 'seat', instance: '', source: 'card' }];
  tab.sdk.context[name] = () => new Promise(() => {});
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let found = null;
  void game.save.earlier().then((x) => { found = x; });
  for (let i = 0; i < 50; i++) await Promise.resolve();
  t.mock.timers.tick(25_000);
  for (let i = 0; i < 50; i++) await Promise.resolve();
  t.mock.timers.reset();
  assert.equal(found, 'unread');
});

for (const [name, ask] of Object.entries({
  'a call of one step': (game) => game.ai.call('resolve', {}),
  narration: (game) => game.ai.narrate('turn', {}),
})) test(`${name} is not made either before the chat of the new game is read`, async () => {
  const p = await saved();
  const { net, game } = opened(p, 'NETWORK');
  await game.save.restore();
  game.save.stopWaiting();
  game.save.startNew();
  const { sends } = p;
  const said = await ask(game).catch((error) => error);
  assert.deepEqual([p.sends, said.error ?? said.code, game.locked], [sends, 'NETWORK', null]);
  net.code = null;
  await ask(game);
  assert.equal(p.sends, sends + 1);
});

for (const [group, name] of [['context', 'instances'], ['context', 'list'], ['history', 'list'], ['archive', 'list']]) test(`the platform never answers (${group}.${name}): neither a turn nor a checkpoint waits for good`, async (t) => {
  const p = platform();
  const [tab, game] = await p.begin();
  const read = tab.sdk[group][name], { sends } = p;
  let mute = true;
  tab.sdk[group][name] = (...args) => (mute ? new Promise(() => {}) : read(...args));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const over = async (work) => {
    let out = null;
    void work.then((x) => { out = x; }, (error) => { out = error; });
    for (let s = 0; s < 120 && !out; s++) { t.mock.timers.tick(1000); await new Promise((resolve) => { setImmediate(resolve); }); }
    return out;
  };
  game.dispatch('move', { by: 5 });
  assert.notEqual(await over(game.save.checkpoint()), null, 'the checkpoint ends');
  const turn = await over(game.turn.run(step));
  t.mock.timers.reset();
  // The list of chats alone is not needed: the chat's own records tell which one it is.
  const known = group === 'archive';
  assert.deepEqual([turn?.rows?.map((row) => [row.status, row.error, row.charged]), p.sends, game.locked],
    known ? [[['applied', undefined, 2]], sends + 1, null] : [[['stopped', 'NETWORK', 0]], sends, null]);
  if (known) return;
  mute = false;
  assert.equal((await game.turn.run(step)).rows[0].status, 'applied');
  assert.deepEqual([game.state.value, p.sends], [11, sends + 1]);
});

test('the list of chats has never answered since the card opened: nothing waits for it for good, and the save comes once it does', async (t) => {
  const p = await saved();
  const { sends } = p, tab = p.open(), { list } = tab.sdk.archive;
  let mute = true;
  tab.sdk.archive.list = (...args) => (mute ? new Promise(() => {}) : list(...args));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const over = async (work) => {
    let out = null;
    void work.then((x) => { out = x; }, (error) => { out = error; });
    for (let s = 0; s < 60 && out === null; s++) { t.mock.timers.tick(1000); await new Promise((resolve) => { setImmediate(resolve); }); }
    return out;
  };
  const game = createGame(definition(), tab.sdk, { seed: 'seed', slots: true });
  // Which chat this is cannot be told without the list: it is not guessed, and the save is left alone.
  const kept = JSON.stringify([...p.disk]);
  assert.deepEqual([await over(game.save.restore()), game.save.startNew(), JSON.stringify([...p.disk]) === kept], [false, false, true]);
  // The player starts a new game instead: its turn ends unsent.
  assert.deepEqual([game.save.stopWaiting(), game.save.startNew()], [true, true]);
  const turn = await over(game.turn.run(step));
  assert.deepEqual([turn?.rows?.map((row) => [row.status, row.error, row.charged]) ?? String(turn), p.sends], [[['stopped', 'NETWORK', 0]], sends]);
  t.mock.timers.reset();
  mute = false;
  assert.equal((await game.turn.run(step)).rows[0].status, 'applied');
  assert.deepEqual([JSON.stringify([...p.disk].slice(0, 1)), p.sends], [kept, sends + 1]);
  tab.close();
});

test('many seats on a slow line: earlier() goes on for as long as answers come', async (t) => {
  const { tab, game, go } = await twoChats();
  await go({ id: 'third', messages: [], contexts: [], revision: '1' });
  let asked = 0;
  tab.sdk.context.instances = async () => Array.from({ length: 12 }, (_, i) => ({ context: `seat${i}`, instance: '', source: 'card' }));
  tab.sdk.context.list = async () => { asked++; await sleep(3000); return { entries: [] }; };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let found = null;
  void game.save.earlier().then((x) => { found = x; });
  for (let s = 0; s < 90 && !found; s++) { t.mock.timers.tick(1000); await new Promise((resolve) => { setImmediate(resolve); }); }
  t.mock.timers.reset();
  assert.deepEqual([found, asked >= 12], ['none', true]);
});

for (const [group, name] of [['context', 'list'], ['context', 'instances'], ['history', 'list'], ['archive', 'list']]) for (const reload of [true, false]) test(`the platform stops answering after a call was sent (${group}.${name}), ${reload ? 'reloaded' : 'same page'}: it is paid once, nothing locks, and its result is there`, async (t) => {
  const p = platform();
  const [tab, game] = await p.begin();
  const read = tab.sdk[group][name], before = game.state.value, ops = p.ops.size;
  let mute = false;
  tab.sdk[group][name] = (...args) => (mute ? new Promise(() => {}) : read(...args));
  const { call, result } = await p.running(tab, game);
  mute = true;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  call.settle(4);
  let out = null;
  void result.then((x) => { out = x; });
  for (let s = 0; s < 240 && !out; s++) { t.mock.timers.tick(1000); await new Promise((resolve) => { setImmediate(resolve); }); }
  t.mock.timers.reset();
  assert.notEqual(out, null, 'the turn ends');
  mute = false;
  tab.hang = false;
  assert.deepEqual([p.ops.size - ops, game.locked], [1, null]);
  // Reloaded, or played on in the same page: the unfinished turn is taken up, and the next one is played.
  let now = game;
  if (reload) { tab.close(); now = await p.play(p.open()); }
  if (now.state.value === before) await now.turn.resume({ manual: true });
  assert.deepEqual([now.state.value, now.locked, p.ops.size - ops], [before + 4, null, 1]);
  assert.deepEqual([(await now.turn.run(step)).rows[0].status, p.ops.size - ops], ['applied', 2]);
});

for (const slots of [true, false]) test(`the line was down as the card opened, then the chat surely has no save: the save:missing that says so may start the game at once (${slots ? 'slots' : 'one set of keys'})`, async () => {
  const p = platform();
  const [first] = await p.begin(undefined, { slots });
  first.close();
  Object.assign(p.transcript, { id: 'other', messages: [], contexts: [], revision: '1' });
  const tab = p.open(), { list } = tab.sdk.history;
  let down = true;
  tab.sdk.history.list = async (...args) => { if (down) throw offline(); return list(...args); };
  const game = createGame(definition(), tab.sdk, { seed: 'seed', ...(slots ? { slots } : {}) });
  const started = [];
  game.on('save:missing', ({ unread }) => { if (!unread) started.push(game.save.startNew()); });
  assert.equal(await game.save.restore(), false);
  down = false;
  await sleep(2600);
  assert.deepEqual([started, game.dispatch('move', { by: 1 }).ok], [[true], true]);
});

for (const slots of [true, false]) test(`the player asks again and the save comes: the next new game is not refused (${slots ? 'slots' : 'one set of keys'})`, async () => {
  const p = platform();
  const [first] = await p.begin(undefined, { slots });
  first.close();
  const tab = p.open(), { list } = tab.sdk.history;
  let down = true;
  tab.sdk.history.list = async (...args) => { if (down) throw offline(); return list(...args); };
  const game = createGame(definition(), tab.sdk, { seed: 'seed', ...(slots ? { slots } : {}) });
  assert.equal(await game.save.restore(), false);
  down = false;
  assert.equal(await game.save.restore(), true);
  assert.deepEqual([game.state.value, game.save.startNew()], [3, true]);
});

test('a component asks again by itself (byItself): the card may still go by the false it was told', async () => {
  const p = await saved();
  const { net, game } = opened(p, 'NETWORK');
  assert.equal(await game.save.restore(), false);
  net.code = null;
  assert.equal(await game.save.restore(undefined, { byItself: true }), true);
  assert.deepEqual([game.save.startNew(), game.state.value], [false, 110]);
});

for (const slots of [true, false]) test(`a device with no save of this card, the chat cannot be read: a new game may be started (${slots ? 'slots' : 'one set of keys'})`, async () => {
  const p = platform(), tab = p.open(), { list } = tab.sdk.history;
  let mute = true;
  tab.sdk.history.list = (...args) => (mute ? new Promise(() => {}) : list(...args));
  const game = createGame(definition(), tab.sdk, { seed: 'seed', ...(slots ? { slots } : {}) });
  void game.save.restore();
  await sleep(20);
  assert.equal(game.save.stopWaiting({ check: true }), true);
  assert.equal(game.save.startNew(), false, 'the check changes nothing');
  assert.deepEqual([game.save.stopWaiting(), game.save.startNew()], [true, true]);
  mute = false;
  assert.equal(game.dispatch('move', { by: 5 }).ok, true);
  const played = await game.turn.run(step);
  assert.deepEqual([played.rows[0].status, game.state.value, (await game.save.checkpoint()).ok], ['applied', 8, true]);
});

test('without slots a save on the device may be this chat\'s: no new game is offered over it', async () => {
  const p = platform();
  const [first] = await p.begin(undefined, { slots: false });
  first.close();
  const tab = p.open();
  tab.sdk.history.list = async () => { throw offline(); };
  const game = createGame(definition(), tab.sdk, { seed: 'seed' });
  await game.save.restore();
  assert.deepEqual([game.save.stopWaiting({ check: true }), game.save.stopWaiting(), game.save.startNew()], [false, false, false]);
});

test('no chat has begun yet (nothing to read, and the list of chats is empty): that is not unread', async () => {
  const p = platform(), tab = p.open();
  tab.sdk.history.capabilities = () => ({ available: false, reason: 'no_conversation' });
  tab.sdk.archive.list = async () => ({ items: [] });
  const game = createGame(definition(), tab.sdk, { seed: 'seed', slots: true });
  const told = [];
  game.on('save:missing', ({ unread }) => told.push(unread === true));
  assert.equal(await game.save.restore(), false);
  assert.deepEqual([told, await game.save.earlier(), game.save.startNew()], [[false], 'unknown', true]);
});
