// A conversation that cannot be played on, because of a paid call no save holds or a reply deleted
// or rewritten since the save: the player loads a save, the one being played too, or starts a new
// game, in the same conversation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeSlot, encodeSlot } from '../src/slot-codec.mjs';
import { completeMainReply } from '../conformance/fixture.mjs';
import { channelDefinition, seat } from './support/channel-game.mjs';
import { createChannelHost, withChannel } from './support/channel-sdk.mjs';
import { codeOf, die, offline, platform, rows, sleep, step, until } from './support/tabs.mjs';

const applied = [['applied', null, 2]];
const COPY = 'hg-s5';
const PLAYING = 'hg-s0';

function streamPlatform() {
  const p = platform();
  const host = createChannelHost();
  const { open, play } = p;
  p.open = () => open({ wrap: (sdk) => withChannel(sdk, { contexts: [{ ...seat, contextBudget: 1e6 }], host }) });
  p.play = (tab, def = channelDefinition()) => play(tab, def);
  return p;
}
const reopen = (p) => p.play(p.open());
/** Plays, and again after a reload: every step applied, charged once, never sent twice. */
async function playsOn(p, game, from) {
  const sent = p.sends;
  assert.deepEqual([game.state.value, game.locked], [from, null]);
  assert.deepEqual(rows(await game.turn.run(step)), applied);
  assert.equal((await game.save.checkpoint()).ok, true);
  const again = await reopen(p);
  assert.deepEqual([again.state.value, again.locked], [from + 3, null]);
  assert.deepEqual(rows(await again.turn.run(step)), applied);
  assert.equal(again.state.value, from + 6);
  assert.equal(p.sends, sent + 2);
}
async function playMain(p, tab, game, id) {
  const turn = game.turn.run([{ step: 'main' }]);
  await sleep(50);
  completeMainReply(tab.f, id);
  bump(p);
  await turn;
}
let revision = 10;
const bump = (p) => { p.transcript.revision = String(++revision); };
const lastReply = (p) => p.transcript.messages.findLastIndex((item) => item.role === 'ai');

/** A game at 3 with a copy of it, and then what the player or the network does. now: its value. */
const cases = {
  'a paid call whose page could store nothing': { now: 3, async make(p, A, a) {
    A.fail = offline;
    const { call } = await p.running(A, a);
    call.settle(7);
    await sleep(20);
  } },
  'the last main-chat reply deleted': { now: 5, async make(p, A, a) {
    await playMain(p, A, a, 'reply-1');
    await a.save.checkpoint();
    die(A);
    p.transcript.messages.splice(lastReply(p), 1);
    bump(p);
  } },
  'the last main-chat reply rewritten, which gives it another id': { now: 5, async make(p, A, a) {
    await playMain(p, A, a, 'reply-1');
    await a.save.checkpoint();
    die(A);
    p.transcript.messages[lastReply(p)].id = 'reply-1b';
    bump(p);
  } },
  "the save's last call no longer in the conversation": { now: 3, async make(p, A) {
    die(A);
    p.transcript.contexts.splice(-2);
  } },
};
const replace = {
  'the save being played': { from: ({ now }) => now, run: (game) => game.slots.load(PLAYING) },
  'another save': { from: () => 3, run: (game) => game.slots.load(COPY) },
  'a new game': { from: () => 0, run: (game) => game.slots.startNew() },
};

for (const stream of [false, true]) for (const [what, made] of Object.entries(cases)) {
  const begun = async () => {
    const p = stream ? streamPlatform() : platform();
    const [A, a] = await p.begin();
    await a.slots.saveAs(COPY);
    await made.make(p, A, a);
    return p;
  };
  for (const [name, { from, run }] of Object.entries(replace)) {
    test(`${what}${stream ? ' (card stream)' : ''}: after a reload, ${name} plays on in the same conversation`, async () => {
      const p = await begun();
      const sent = p.sends;
      const game = await reopen(p);
      await run(game);
      assert.equal(p.sends, sent, 'nothing is sent by it');
      await playsOn(p, game, from(made));
    });
  }
  test(`${what}${stream ? ' (card stream)' : ''}: replaced, and opened again without a turn in between`, async () => {
    const p = await begun();
    await (await reopen(p)).slots.load(PLAYING);
    await reopen(p);
    await playsOn(p, await reopen(p), made.now);
  });
  test(`${what}${stream ? ' (card stream)' : ''}: once a turn has locked the page, it has to be opened again first`, async () => {
    const p = await begun();
    const game = await reopen(p);
    await game.turn.run(step).catch(() => {});
    assert.ok(game.locked);
    const before = structuredClone(p.disk.get(PLAYING));
    for (const { run } of Object.values(replace)) assert.equal(await codeOf(run(game)), 'not_ready');
    assert.deepEqual(p.disk.get(PLAYING), before);
    const again = await reopen(p);
    await again.slots.load(PLAYING);
    await playsOn(p, again, made.now);
  });
}

for (const gone of ['deleted', 'rewritten']) for (const name of ['another save', 'a new game']) {
  test(`the last main-chat reply ${gone} on the page being played: ${name} plays on, after a reload too, however long the page has been open`, async (t) => {
    const p = platform();
    const [A, a] = await p.begin();
    await a.slots.saveAs(COPY);
    await playMain(p, A, a, 'reply-1');
    await a.save.checkpoint();
    if (gone === 'deleted') p.transcript.messages.splice(lastReply(p), 1);
    else p.transcript.messages[lastReply(p)].id = 'reply-1b';
    bump(p);
    const { now } = Date;
    t.mock.method(Date, 'now', () => now() + 3_600_000);
    await replace[name].run(a);
    await playsOn(p, a, replace[name].from());
  });
}

test('a first turn paid for and lost before the game was ever saved: a new game plays on', async () => {
  const p = platform();
  const A = p.open();
  const a = await p.play(A);
  a.save.startNew();
  A.fail = offline;
  const { call } = await p.running(A, a);
  call.settle(7);
  await sleep(20);
  const game = await reopen(p);
  await game.slots.startNew();
  await playsOn(p, game, 0);
});

test('the lost call is still running: nothing is replaced until it is answered', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  await a.slots.saveAs(COPY);
  A.fail = offline;
  const { call } = await p.running(A, a);
  const game = await reopen(p);
  const before = structuredClone([...p.disk]);
  for (const { run } of Object.values(replace)) assert.equal(await codeOf(run(game)), 'slot_busy');
  assert.deepEqual([[...p.disk], game.state.value, game.locked], [before, 3, null]);
  call.settle(7);
  await sleep(20);
  await game.slots.load(PLAYING);
  await playsOn(p, game, 3);
});

test('a turn waiting for its result on this page is not given up: slot_busy, and Retry brings it back', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  await a.slots.saveAs(COPY);
  const { call } = await p.running(A, a);
  die(A);
  const game = await reopen(p);
  for (const { run } of Object.values(replace)) assert.equal(await codeOf(run(game)), 'slot_busy');
  call.settle(7);
  assert.deepEqual(rows(await game.turn.resume({ manual: true })), applied);
  await playsOn(p, game, 10);
});

for (const name of Object.keys(replace)) test(`another tab has played on since this page was opened long ago: ${name} does not write over it`, async (t) => {
  const p = platform();
  const [A, a] = await p.begin();
  await a.slots.saveAs(COPY);
  const old = await reopen(p);
  await a.turn.run(step);
  await a.turn.run(step);
  await a.save.checkpoint();
  assert.equal(p.saved(), 9);
  const { now } = Date;
  t.mock.method(Date, 'now', () => now() + 180_000);
  assert.ok(await codeOf(replace[name].run(old)));
  assert.equal(p.saved(), 9);
  const game = await reopen(p);
  assert.equal(game.state.value, 9);
  assert.deepEqual(rows(await game.turn.run(step)), applied);
  void A;
});

test('known limitation: another tab has played on within two minutes of this page opening, and the player replaces the game here: its progress is replaced', async () => {
  const p = platform();
  const [, a] = await p.begin();
  await a.slots.saveAs(COPY);
  const page = await reopen(p);
  await a.turn.run(step);
  await a.save.checkpoint();
  assert.equal(p.saved(), 6);
  await page.slots.load(COPY);
  assert.equal(p.saved(), 3);
});

test('the save being played, when nothing stops it: loading it changes nothing', async () => {
  const p = platform();
  const [, a] = await p.begin();
  a.dispatch('move', { by: 4 });
  const before = structuredClone([...p.disk]);
  await a.slots.load(PLAYING);
  assert.equal(a.state.value, 7);
  assert.deepEqual([...p.disk], before);
});

test('the save being played is damaged: it is not loaded, another save is', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  await a.slots.saveAs(COPY);
  await a.turn.run(step);
  await a.save.checkpoint();
  die(A);
  const { header, body } = decodeSlot(p.disk.get(PLAYING));
  for (const record of Object.values(body.records)) record.machine.state.value = 99;
  p.disk.set(PLAYING, encodeSlot(header, body));
  const before = structuredClone(p.disk.get(PLAYING));
  const game = await reopen(p);
  assert.equal(await codeOf(game.slots.load(PLAYING)), 'slot_unreadable');
  assert.deepEqual(p.disk.get(PLAYING), before);
  await game.slots.load(COPY);
  await playsOn(p, game, 3);
});

test('the player goes to another conversation while the calls are read: nothing is replaced', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  await a.slots.saveAs(COPY);
  await cases['a paid call whose page could store nothing'].make(p, A, a);
  const tab = p.open();
  const game = await p.play(tab);
  const before = structuredClone([...p.disk]);
  let gone = false;
  tab.afterList = async () => {
    if (gone) return;
    gone = true;
    Object.assign(p.transcript, { id: 'other', messages: [], contexts: [] });
    tab.f.emit('conversation:switch', { conversationId: 'other' });
  };
  assert.equal(await codeOf(game.slots.load(COPY)), 'not_ready');
  assert.equal(gone, true);
  await sleep(100);
  assert.deepEqual([...p.disk], before);
});

test('a card that starts a game by itself when it opens (game.save.startNew) never replaces a save this way', async () => {
  for (const made of Object.values(cases)) {
    const p = platform();
    const [A, a] = await p.begin();
    await a.slots.saveAs(COPY);
    await made.make(p, A, a);
    const game = await reopen(p);
    game.save.startNew();
    await sleep(100);
    assert.equal(p.saved(), made.now, 'the save is as it was');
    const again = await reopen(p);
    await again.slots.load(PLAYING);
    await playsOn(p, again, made.now);
  }
});

/** Holds the reading of the calls that a load starts with, until release(). */
function hold(tab) {
  const entered = Promise.withResolvers();
  const free = Promise.withResolvers();
  tab.afterList = async () => { tab.afterList = null; entered.resolve(); await free.promise; };
  return { entered: entered.promise, release: free.resolve };
}

for (const name of ['the save being played', 'another save', 'a new game']) {
  test(`a turn is played while ${name} waits for the calls to be read: the turn is kept`, async () => {
    const p = platform();
    const [tab, game] = await p.begin();
    await game.slots.saveAs(COPY);
    const held = hold(tab);
    const asked = codeOf(replace[name].run(game));
    await held.entered;
    assert.deepEqual(rows(await game.turn.run(step)), applied);
    held.release();
    assert.equal(await asked, name === 'the save being played' ? null : 'BUSY');
    assert.equal(game.state.value, 6);
    assert.equal(await codeOf(game.slots.saveAs('hg-s4')), null);
    assert.equal((await game.save.checkpoint()).ok, true);
    const again = await reopen(p);
    assert.equal(again.state.value, 6);
    await playsOn(p, again, 6);
  });
}

test('loading the save being played during a turn changes nothing and does not fail', async () => {
  const p = platform();
  const [tab, game] = await p.begin();
  const { result, call } = await p.running(tab, game);
  await game.slots.load(PLAYING);
  call.settle(7);
  await result;
  assert.equal(game.state.value, 10);
});

test('a new game asked for behind a load does not start in the conversation the player went to', async () => {
  const a = platform({ id: 'A' });
  await a.begin();
  const b = platform({ id: 'B', disk: a.disk });
  const [, other] = await b.begin();
  const key = other.slots.list().find((row) => row.current).key;
  await other.turn.run(step);
  await other.save.checkpoint();
  const tab = a.open();
  const game = await a.play(tab);
  const held = hold(tab);
  const asked = [game.slots.load(PLAYING), game.slots.startNew(), game.slots.load(COPY)].map((one) => codeOf(one));
  await held.entered;
  Object.assign(a.transcript, structuredClone(b.transcript));
  tab.f.emit('conversation:switch', { conversationId: 'B' });
  await until(() => game.state.value === 6);
  held.release();
  assert.deepEqual(await Promise.all(asked), ['not_ready', 'not_ready', 'not_ready']);
  assert.deepEqual([b.saved(key), a.saved(PLAYING), game.state.value], [6, 3, 6]);
});

for (const how of ['deleted', 'rewritten']) for (const name of ['the save being played', 'a new game']) {
  test(`the only reply of the game ${how}, so the save is not restored: ${name} plays on after a reload`, async () => {
    const p = platform();
    const tab = p.open();
    const first = await p.play(tab);
    first.save.startNew();
    await playMain(p, tab, first, 'reply-1');
    await first.save.checkpoint();
    const { value } = first.state;
    die(tab);
    if (how === 'deleted') p.transcript.messages.splice(lastReply(p), 1);
    else p.transcript.messages[lastReply(p)].id = 'reply-1b';
    bump(p);
    const game = await reopen(p);
    await replace[name].run(game);
    await playsOn(p, game, name === 'a new game' ? 0 : value);
  });
}

test('the save being played keeps what the AI seats remember in the card stream', async () => {
  const p = platform();
  const host = createChannelHost();
  const open = () => p.open({ wrap: (sdk) => withChannel(sdk, { contexts: [{ ...seat, contextBudget: 1e6 }], host }) });
  const tab = open();
  const first = await p.play(tab, channelDefinition());
  first.save.startNew();
  await first.turn.run(step);
  await playMain(p, tab, first, 'reply-1');
  await first.save.checkpoint();
  const { value } = first.state;
  die(tab);
  p.transcript.messages.splice(lastReply(p), 1);
  bump(p);
  const game = await p.play(open(), channelDefinition());
  const remembered = host.seen(seat).length;
  assert.ok(remembered > 0);
  await game.slots.load(PLAYING);
  assert.equal(game.state.value, value);
  assert.equal(host.seen(seat).length, remembered);
  assert.deepEqual(rows(await game.turn.run(step)), applied);
  assert.ok(host.seen(seat).length > remembered);
});

for (const [what, wall, tick] of [['set back', -600_000, 180_000], ['set back a little', 60_000, 180_000], ['standing still while the device slept', 180_000, 0]]) {
  test(`a page open for more than two minutes, one of its clocks ${what}: another tab's progress is not written over`, async (t) => {
    const p = platform();
    const [, a] = await p.begin();
    const old = await reopen(p);
    await a.turn.run(step);
    await a.save.checkpoint();
    const [now, ticks] = [Date.now, performance.now.bind(performance)];
    t.mock.method(Date, 'now', () => now() + wall);
    t.mock.method(performance, 'now', () => ticks() + tick);
    for (const name of ['the save being played', 'a new game']) assert.ok(await codeOf(replace[name].run(old)));
    assert.equal(p.saved(), 6);
  });
}

test('restoring again fails on a page that plays the game: loading the save being played keeps the progress', async () => {
  const p = platform();
  p.transcript.messages.push({ id: 'ordinary', role: 'ai', complete: true });
  const [, game] = await p.begin();
  p.transcript.messages.pop();
  bump(p);
  assert.equal(await game.save.restore(), false);
  assert.equal(game.dispatch('move', { by: 7 }).ok, true);
  await game.slots.load(PLAYING);
  assert.equal(game.state.value, 10);
  assert.equal((await game.save.checkpoint()).ok, true);
  assert.equal(p.saved(), 10);
});

test('a game that began without startNew() has nothing to restore: loading it keeps what is not written yet', async () => {
  const p = platform();
  const game = await reopen(p);
  await game.turn.run(step);
  await game.save.checkpoint();
  assert.equal(game.dispatch('move', { by: 7 }).ok, true);
  await game.slots.load(PLAYING);
  assert.equal(game.state.value, 10);
});

test('the player goes to another conversation while the save to load is checked: the game there is kept', async (t) => {
  const a = platform({ id: 'A' });
  a.transcript.messages.push({ id: 'ordinary', role: 'ai', complete: true });
  const seed = async (p, by) => {
    const tab = p.open();
    const game = await p.play(tab);
    game.save.startNew();
    game.dispatch('move', { by });
    await game.save.checkpoint();
    die(tab);
    return game.slots.list().find((row) => row.current).key;
  };
  const keyA = await seed(a, 3);
  const b = platform({ id: 'B', disk: a.disk });
  const keyB = await seed(b, 6);
  // The save names a message that is gone, so this page could not restore it.
  a.transcript.messages.pop();
  bump(a);
  const tab = a.open();
  const game = await a.play(tab);
  assert.equal(game.state.value, 0);
  const entered = Promise.withResolvers();
  const free = Promise.withResolvers();
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  let first = true;
  t.mock.method(crypto.subtle, 'digest', async (...args) => {
    if (first) { first = false; entered.resolve(); await free.promise; }
    return digest(...args);
  });
  const asked = codeOf(game.slots.load(keyA));
  await entered.promise;
  Object.assign(a.transcript, structuredClone(b.transcript));
  tab.f.emit('conversation:switch', { conversationId: 'B' });
  await until(() => game.state.value === 6);
  free.resolve();
  assert.equal(await asked, 'not_ready');
  assert.deepEqual([game.state.value, a.saved(keyA), b.saved(keyB)], [6, 3, 6]);
});

test('a lost turn had gone into the card stream: loading the save being played takes it out of what the AI seats hear', async () => {
  const p = platform();
  const host = createChannelHost();
  const open = () => p.open({ wrap: (sdk) => withChannel(sdk, { contexts: [{ ...seat, contextBudget: 25 }], tokens: () => 1, host }) });
  const heard = () => host.seen(seat).some((entry) => entry.content.includes('UNSAVED'));
  const tab = open();
  const first = await p.play(tab, channelDefinition());
  first.save.startNew();
  await first.turn.run(step);
  await first.save.checkpoint();
  die(tab);
  first.dispatch('note', { text: 'UNSAVED' });
  const { call, result } = await p.running(tab, first);
  call.settle(7);
  await result;
  const game = await p.play(open(), channelDefinition());
  assert.equal(heard(), true);
  await game.slots.load(PLAYING);
  assert.equal(game.state.value, 3);
  assert.deepEqual(rows(await game.turn.run(step)), applied);
  assert.equal(heard(), false);
});

for (const name of ['another save', 'a new game']) {
  test(`the game keeps moving by itself while the calls are read: ${name} still replaces it`, async () => {
    const p = platform();
    const [tab, game] = await p.begin();
    await game.slots.saveAs(COPY);
    const held = hold(tab);
    const asked = codeOf(replace[name].run(game));
    await held.entered;
    assert.equal(game.dispatch('move', { by: 1 }).ok, true);
    held.release();
    assert.equal(await asked, null);
    await playsOn(p, game, name === 'a new game' ? 0 : 3);
  });
}

test('a turn is played while a save is being put in place: the turn is kept', async (t) => {
  const p = platform();
  const tab = p.open();
  const game = await p.play(tab);
  game.save.startNew();
  await playMain(p, tab, game, 'reply-1');
  await game.save.checkpoint();
  await game.slots.saveAs(COPY);
  // Its reply is gone, which stops the game only once the page is opened again.
  p.transcript.messages.splice(lastReply(p), 1);
  bump(p);
  const { value } = game.state;
  const entered = Promise.withResolvers();
  const free = Promise.withResolvers();
  tab.afterList = async () => {
    tab.afterList = null;
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    let first = true;
    t.mock.method(crypto.subtle, 'digest', async (...args) => {
      if (first) { first = false; entered.resolve(); await free.promise; }
      return digest(...args);
    });
  };
  const asked = codeOf(game.slots.load(COPY));
  await entered.promise;
  const ran = rows(await game.turn.run(step));
  free.resolve();
  assert.deepEqual(ran, applied);
  assert.ok(await asked);
  assert.equal(game.state.value, value + 3);
});

test('the save of the conversation the player went to is not restored there: loading it brings it back', async () => {
  const a = platform({ id: 'A' });
  await a.begin();
  const b = platform({ id: 'B', disk: a.disk });
  const other = b.open();
  const there = await b.play(other);
  there.save.startNew();
  await playMain(b, other, there, 'reply-1');
  await there.save.checkpoint();
  const key = there.slots.list().find((row) => row.current).key;
  const { value } = there.state;
  die(other);
  b.transcript.messages.splice(lastReply(b), 1);
  bump(b);
  const tab = a.open();
  const game = await a.play(tab);
  assert.equal(game.state.value, 3);
  Object.assign(a.transcript, structuredClone(b.transcript));
  const missing = Promise.withResolvers();
  game.on('save:missing', missing.resolve);
  tab.f.emit('conversation:switch', { conversationId: 'B' });
  await missing.promise;
  await game.slots.load(key);
  assert.equal(game.state.value, value);
  assert.equal(a.saved(PLAYING), 3);
});

// What the game was made of (m: a main-chat reply, c: a seat's call), whether its last turn was
// also written as a checkpoint, and what became of the replies before the page was opened again.
const harm = {
  'the last reply deleted': (list) => { list.splice(list.findLastIndex((item) => item.role === 'ai'), 1); },
  'the last reply rewritten': (list) => { list[list.findLastIndex((item) => item.role === 'ai')].id = 'rewritten'; },
  'every message deleted': (list) => { list.splice(0); },
};
for (const made of ['m', 'mm', 'cm', 'mc', 'cmm', 'mcm']) for (const written of [true, false]) for (const [what, hurt] of Object.entries(harm)) {
  test(`${made}, ${written ? 'saved' : 'its last turn only on record'}, ${what}: every way plays on after a reload`, async () => {
    for (const [name, way] of Object.entries(replace)) {
      const p = platform();
      const tab = p.open();
      const first = await p.play(tab);
      first.save.startNew();
      let copied;
      for (const [index, kind] of [...made].entries()) {
        if (kind === 'c') await first.turn.run(step); else await playMain(p, tab, first, `reply-${index}`);
        if (!index) { await first.save.checkpoint(); await first.slots.saveAs(COPY); copied = first.state.value; }
      }
      if (written) await first.save.checkpoint(); else await sleep(20);
      const { value } = first.state;
      die(tab);
      hurt(p.transcript.messages);
      bump(p);
      const game = await reopen(p);
      await way.run(game);
      const now = game.state.value;
      if (name === 'a new game') assert.equal(now, 0);
      else if (name === 'another save') assert.equal(now, copied);
      // A seat's call whose turn was still being written when the page closed is lost with it.
      else assert.equal(now, made === 'mc' && !written ? copied : value);
      await playsOn(p, game, now);
    }
  });
}

test('restoring again fails before the restored game was written: loading it keeps the progress', async () => {
  const p = platform();
  p.transcript.messages.push({ id: 'ordinary', role: 'ai', complete: true });
  await p.begin();
  const game = await reopen(p);
  assert.equal(game.state.value, 3);
  assert.equal(game.dispatch('move', { by: 7 }).ok, true);
  p.transcript.messages.pop();
  bump(p);
  assert.equal(await game.save.restore(), false);
  await game.slots.load(PLAYING);
  assert.equal(game.state.value, 10);
});

test("the clock was set back while the other one stood still: another tab's progress is not written over", async (t) => {
  const p = platform();
  const [, a] = await p.begin();
  const old = await reopen(p);
  await a.turn.run(step);
  await a.save.checkpoint();
  const now = Date.now;
  t.mock.method(Date, 'now', () => now() - 600_000);
  for (const name of ['the save being played', 'a new game']) assert.ok(await codeOf(replace[name].run(old)));
  assert.equal(p.saved(), 6);
});

test('a reply is deleted on the page that plays the game: loading the save being played keeps what is not written yet', async () => {
  const p = platform();
  const tab = p.open();
  const game = await p.play(tab);
  game.save.startNew();
  await playMain(p, tab, game, 'reply-1');
  p.transcript.messages.splice(lastReply(p), 1);
  bump(p);
  const { value } = game.state;
  assert.equal(game.dispatch('move', { by: 7 }).ok, true);
  await game.slots.load(PLAYING);
  assert.equal(game.state.value, value + 7);
});

for (const name of ['another save', 'a new game']) {
  test(`${name} was put in place but could not be written: loading the save being played does not bring the replaced game back`, async () => {
    const p = platform();
    const [tab, first] = await p.begin();
    await first.slots.saveAs(COPY);
    await playMain(p, tab, first, 'reply-1');
    await playMain(p, tab, first, 'reply-2');
    await sleep(20);
    die(tab);
    p.transcript.messages.splice(lastReply(p), 1);
    bump(p);
    const page = p.open();
    const game = await p.play(page);
    page.fail = () => Object.assign(new Error('offline'), { code: 'NETWORK' });
    assert.ok(await codeOf(replace[name].run(game)));
    const { value } = game.state;
    assert.equal(value, name === 'a new game' ? 0 : 3);
    page.fail = null;
    await game.slots.load(PLAYING);
    assert.equal(game.state.value, value);
  });
}
