// A conversation that cannot be played on, because of a paid call no save holds or a reply deleted
// or rewritten since the save: the player loads another save or starts a new game, in the same
// conversation.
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
    await (await reopen(p)).slots.load(COPY);
    await reopen(p);
    await playsOn(p, await reopen(p), 3);
  });
  for (const [name, { run }] of Object.entries(replace)) {
    test(`${what}${stream ? ' (card stream)' : ''}: a turn has locked the page, and ${name} plays on without another reload`, async () => {
      const p = await begun();
      const game = await reopen(p);
      await game.turn.run(step).catch(() => {});
      assert.ok(game.locked);
      const sent = p.sends;
      await run(game);
      assert.deepEqual([game.locked, p.sends], [null, sent], 'nothing is sent by it');
      await playsOn(p, game, name === 'a new game' ? 0 : 3);
    });
  }
  test(`${what}${stream ? ' (card stream)' : ''}: a locked page, and the save being played or the card's own start changes nothing`, async () => {
    const p = await begun();
    const game = await reopen(p);
    await game.turn.run(step).catch(() => {});
    const before = structuredClone([[...p.disk], game.state.value, game.locked, p.sends]);
    assert.ok(game.locked);
    await game.slots.load(PLAYING);
    assert.equal(game.save.startNew(), false);
    assert.deepEqual([[...p.disk], game.state.value, game.locked, p.sends], before);
  });
  test(`${what}${stream ? ' (card stream)' : ''}: locked on a page open for more than two minutes, it has to be opened again first`, async (t) => {
    const p = await begun();
    const game = await reopen(p);
    await game.turn.run(step).catch(() => {});
    assert.ok(game.locked);
    const before = structuredClone([...p.disk]);
    const { now } = Date;
    const clock = t.mock.method(Date, 'now', () => now() + 180_000);
    for (const { run } of Object.values(replace)) {
      await assert.rejects(run(game), (error) => error.code === 'not_ready' && error.data?.reload === true);
    }
    assert.ok(game.locked);
    assert.deepEqual([...p.disk], before);
    clock.mock.restore();
    const again = await reopen(p);
    await again.slots.load(COPY);
    await playsOn(p, again, 3);
  });
  test(`${what}${stream ? ' (card stream)' : ''}: loading the save being played changes nothing`, async () => {
    const p = await begun();
    const game = await reopen(p);
    const before = [structuredClone([...p.disk]), game.state.value, p.sends];
    await game.slots.load(PLAYING);
    assert.deepEqual([[...p.disk], game.state.value, p.sends], before);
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
  await game.slots.load(COPY);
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

/** Locks the page as one whose calls could not be checked; returns how to make them readable again. */
async function lockUnread(tab, game) {
  const { list } = tab.sdk.context;
  tab.sdk.context.list = async () => ({ contexts: 'not a list' });
  await game.turn.run(step);
  assert.equal(game.locked, 'progress_unverified');
  return () => { tab.sdk.context.list = list; };
}
const askReload = (error) => error.code === 'not_ready' && error.data?.reload === true;

for (const name of Object.keys(replace)) test(`locked, and the player went to another conversation: ${name} there touches neither game`, async () => {
  const a = platform({ id: 'A' });
  const [first, begunA] = await a.begin();
  await begunA.slots.saveAs(COPY);
  await begunA.turn.run(step);
  await begunA.save.checkpoint();
  first.close();
  const b = platform({ id: 'B', disk: a.disk });
  const [second, begunB] = await b.begin();
  await begunB.turn.run(step);
  await begunB.turn.run(step);
  await begunB.save.checkpoint();
  const keyB = begunB.slots.list().find((row) => row.current).key;
  second.close();
  const tab = a.open();
  const game = await a.play(tab);
  (await lockUnread(tab, game))();
  Object.assign(a.transcript, structuredClone(b.transcript));
  tab.f.emit('conversation:switch', { conversationId: 'B' });
  await sleep(20);
  await assert.rejects(replace[name].run(game), askReload);
  assert.deepEqual([a.saved(PLAYING), b.saved(keyB)], [6, 9]);
  assert.ok(game.locked);
});

test('locked for long and the calls still cannot be read: the refusal asks for a reload', async (t) => {
  const p = platform();
  const [, first] = await p.begin();
  await first.slots.saveAs(COPY);
  const tab = p.open();
  const game = await p.play(tab);
  await lockUnread(tab, game);
  const { now } = Date;
  t.mock.method(Date, 'now', () => now() + 121_000);
  for (const { run } of Object.values(replace)) await assert.rejects(run(game), askReload);
});

test('a new game refused for its seed leaves a locked game locked', async () => {
  const p = platform();
  await p.begin();
  const tab = p.open();
  const game = await p.play(tab);
  (await lockUnread(tab, game))();
  assert.equal(await codeOf(game.slots.startNew({ seed: 7 })), 'not_ready');
  assert.deepEqual([game.locked, game.state.value], ['progress_unverified', 3]);
});

for (const locked of [true, false]) test(`known limitation, older than 1.10.0: a new game ${locked ? 'from a locked page ' : ''}that could not be written and has played on: a reload goes back to the game before it`, async () => {
  const p = platform();
  const [tab, game] = await p.begin();
  if (locked) (await lockUnread(tab, game))();
  const { set } = tab.sdk.save;
  let failed = false;
  tab.sdk.save.set = async (key, value) => {
    if (key === PLAYING && !failed) { failed = true; throw offline(); }
    return set(key, value);
  };
  assert.equal(await codeOf(game.slots.startNew()), 'save_unavailable');
  assert.deepEqual([game.locked, game.state.value], [null, 0], 'the new game is on screen');
  tab.close();
  assert.equal((await reopen(p)).state.value, 3);
});

for (const name of Object.keys(replace)) test(`locked because the calls could not be checked, and they can be again: ${name} plays on`, async () => {
  const p = platform();
  const [, first] = await p.begin();
  await first.slots.saveAs(COPY);
  const tab = p.open();
  const game = await p.play(tab);
  const { list } = tab.sdk.context;
  tab.sdk.context.list = async () => ({ contexts: 'not a list' });
  await game.turn.run(step);
  assert.equal(game.locked, 'progress_unverified');
  assert.equal(await codeOf(replace[name].run(game)), 'not_ready', 'not while they cannot be');
  tab.sdk.context.list = list;
  assert.equal(game.save.startNew(), false);
  assert.ok(game.locked);
  await replace[name].run(game);
  assert.equal(game.locked, null);
  await playsOn(p, game, name === 'a new game' ? 0 : 3);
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
  await assert.rejects(replace[name].run(old), (error) => error.code === 'not_ready' && error.data?.reload === true);
  assert.deepEqual([p.saved(), old.locked], [9, null]);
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

test('the save being played is damaged: another save is loaded', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  await a.slots.saveAs(COPY);
  await a.turn.run(step);
  await a.save.checkpoint();
  die(A);
  const { header, body } = decodeSlot(p.disk.get(PLAYING));
  for (const record of Object.values(body.records)) record.machine.state.value = 99;
  p.disk.set(PLAYING, encodeSlot(header, body));
  const game = await reopen(p);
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
    await again.slots.load(COPY);
    await playsOn(p, again, 3);
  }
});

/** Holds the reading of the calls that a load starts with, until release(). */
function hold(tab) {
  const entered = Promise.withResolvers();
  const free = Promise.withResolvers();
  tab.afterList = async () => { tab.afterList = null; entered.resolve(); await free.promise; };
  return { entered: entered.promise, release: free.resolve };
}

for (const name of ['another save', 'a new game']) {
  test(`a turn is played while ${name} waits for the calls to be read: the turn is kept`, async () => {
    const p = platform();
    const [tab, game] = await p.begin();
    await game.slots.saveAs(COPY);
    const held = hold(tab);
    const asked = codeOf(replace[name].run(game));
    await held.entered;
    assert.deepEqual(rows(await game.turn.run(step)), applied);
    held.release();
    assert.equal(await asked, 'BUSY');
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
  const asked = [game.slots.load(COPY), game.slots.startNew(), game.slots.load(COPY)].map((one) => codeOf(one));
  await held.entered;
  Object.assign(a.transcript, structuredClone(b.transcript));
  tab.f.emit('conversation:switch', { conversationId: 'B' });
  await until(() => game.state.value === 6);
  held.release();
  assert.deepEqual(await Promise.all(asked), ['not_ready', 'not_ready', 'not_ready']);
  assert.deepEqual([b.saved(key), a.saved(PLAYING), game.state.value], [6, 3, 6]);
});

for (const how of ['deleted', 'rewritten']) {
  test(`the only reply of the game ${how}, so the save is not restored: a new game plays on after a reload`, async () => {
    const p = platform();
    const tab = p.open();
    const first = await p.play(tab);
    first.save.startNew();
    await playMain(p, tab, first, 'reply-1');
    await first.save.checkpoint();
    die(tab);
    if (how === 'deleted') p.transcript.messages.splice(lastReply(p), 1);
    else p.transcript.messages[lastReply(p)].id = 'reply-1b';
    bump(p);
    const game = await reopen(p);
    await game.slots.startNew();
    await playsOn(p, game, 0);
  });
}

for (const [what, wall, tick] of [['set back', -600_000, 180_000], ['set back a little', 60_000, 180_000], ['standing still while the device slept', 180_000, 0]]) {
  test(`a page open for more than two minutes, one of its clocks ${what}: another tab's progress is not written over`, async (t) => {
    const p = platform();
    const [, a] = await p.begin();
    await a.slots.saveAs(COPY);
    const old = await reopen(p);
    await a.turn.run(step);
    await a.save.checkpoint();
    const [now, ticks] = [Date.now, performance.now.bind(performance)];
    t.mock.method(Date, 'now', () => now() + wall);
    t.mock.method(performance, 'now', () => ticks() + tick);
    for (const name of ['another save', 'a new game']) assert.ok(await codeOf(replace[name].run(old)));
    assert.equal(p.saved(), 6);
  });
}

test('the player goes to another conversation while a save is being put in place: the game there is kept', async (t) => {
  const a = platform({ id: 'A' });
  const [first, begun] = await a.begin();
  await begun.slots.saveAs(COPY);
  die(first);
  const b = platform({ id: 'B', disk: a.disk });
  const [, other] = await b.begin();
  await other.turn.run(step);
  await other.save.checkpoint();
  const keyB = other.slots.list().find((row) => row.current).key;
  const tab = a.open();
  const game = await a.play(tab);
  const entered = Promise.withResolvers();
  const free = Promise.withResolvers();
  tab.afterList = async () => {
    tab.afterList = null;
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    let held = false;
    t.mock.method(crypto.subtle, 'digest', async (...args) => {
      if (!held) { held = true; entered.resolve(); await free.promise; }
      return digest(...args);
    });
  };
  const asked = codeOf(game.slots.load(COPY));
  await entered.promise;
  Object.assign(a.transcript, structuredClone(b.transcript));
  tab.f.emit('conversation:switch', { conversationId: 'B' });
  await until(() => game.state.value === 6);
  free.resolve();
  assert.equal(await asked, 'not_ready');
  assert.deepEqual([game.state.value, a.saved(PLAYING), b.saved(keyB)], [6, 3, 6]);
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
      die(tab);
      hurt(p.transcript.messages);
      bump(p);
      const game = await reopen(p);
      await way.run(game);
      const now = game.state.value;
      assert.equal(now, name === 'a new game' ? 0 : copied);
      await playsOn(p, game, now);
    }
  });
}

test("the clock was set back while the other one stood still: another tab's progress is not written over", async (t) => {
  const p = platform();
  const [, a] = await p.begin();
  await a.slots.saveAs(COPY);
  const old = await reopen(p);
  await a.turn.run(step);
  await a.save.checkpoint();
  const now = Date.now;
  t.mock.method(Date, 'now', () => now() - 600_000);
  for (const name of ['another save', 'a new game']) assert.ok(await codeOf(replace[name].run(old)));
  assert.equal(p.saved(), 6);
});

for (const how of ['deleted', 'rewritten']) for (const [name, { run }] of Object.entries(replace)) {
  test(`known limitation, as in 1.9.3: main-chat moves only, and an ordinary reply after the last one ${how}: after ${name} the next turn still locks`, async () => {
    const p = platform();
    const tab = p.open();
    const first = await p.play(tab);
    first.save.startNew();
    first.dispatch('move', { by: 3 });
    await first.save.checkpoint();
    await first.slots.saveAs(COPY);
    const turn = first.turn.run([{ step: 'main' }]);
    await until(() => tab.f.calls.some(([type]) => type === 'send'));
    completeMainReply(tab.f, 'game-reply');
    await turn;
    p.transcript.messages.push({ id: 'chat-user', role: 'user', complete: true }, { id: 'chat-reply', role: 'ai', complete: true, replyTo: 'chat-user' });
    bump(p);
    await first.save.checkpoint();
    die(tab);
    if (how === 'deleted') p.transcript.messages.pop(); else p.transcript.messages.at(-1).id = 'chat-reply-b';
    bump(p);
    await run(await reopen(p));
    const game = await reopen(p);
    assert.equal(game.state.value, name === 'a new game' ? 0 : 3, 'the save itself is kept');
    await game.turn.run(step);
    assert.deepEqual([game.locked, p.sends], ['newer_progress', 0], 'nothing is sent or charged');
  });
}
