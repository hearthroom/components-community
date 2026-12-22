// Loading a save or starting over moves the card stream, and the platform then lists only the
// calls on the line it moved to. The calls left behind are this game's own doing: the next turn
// must run, on this page and after a reload, and calls made elsewhere must still be noticed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { channelDefinition, seat } from './support/channel-game.mjs';
import { createChannelHost, withChannel } from './support/channel-sdk.mjs';
import { decodeSlot, encodeSlot } from '../src/slot-codec.mjs';
import { codeOf, die, platform, rows, step } from './support/tabs.mjs';

const applied = [['applied', null, 2]];

function streamPlatform(options) {
  const p = platform(options);
  const host = createChannelHost();
  const { open, play } = p;
  p.host = host;
  p.open = () => open({ wrap: (sdk) => withChannel(sdk, { contexts: [{ ...seat, contextBudget: 1e6 }], host }) });
  p.play = (tab, def = channelDefinition()) => play(tab, def);
  return p;
}
async function plays(p, game, from) {
  for (const value of [from + 3, from + 6]) {
    assert.deepEqual(rows(await game.turn.run(step)), applied);
    assert.deepEqual([game.state.value, game.locked], [value, null]);
  }
}
/** A game that has saved a copy at 3 and gone on to 9. */
async function ahead(p) {
  const [A, a] = await p.begin();
  await a.slots.saveAs('hg-s3');
  await plays(p, a, 3);
  return [A, a];
}
const moves = {
  'a loaded save': [3, (a) => a.slots.load('hg-s3')],
  'the newest save': [9, async (a) => { await a.slots.saveAs('hg-s4'); await a.slots.load('hg-s4'); }],
  'a new game': [0, (a) => a.slots.startNew()],
  'game.save.startNew()': [0, (a) => { assert.equal(a.save.startNew(), true); }],
  'the next match': [9, (a) => { a.dispatch('rematch', {}); }],
};

for (const [name, [from, move]] of Object.entries(moves)) {
  test(`${name}: the game plays on, and does so again after a reload`, async () => {
    const p = streamPlatform();
    const [A, a] = await ahead(p);
    await move(a);
    const sent = p.sends;
    await plays(p, a, from);
    assert.equal((await a.save.checkpoint()).ok, true);
    A.close();
    const b = await p.play(p.open());
    assert.equal(b.state.value, from + 6);
    await plays(p, b, from + 6);
    assert.deepEqual([p.sends - sent, p.ops.size], [4, p.sends]);
  });

  test(`${name}: the page goes away right after it, before a turn`, async () => {
    const p = streamPlatform();
    const [A, a] = await ahead(p);
    await move(a);
    await a.save.checkpoint();
    die(A);
    const b = await p.play(p.open());
    assert.equal(b.state.value, from);
    await plays(p, b, from);
  });

  test(`${name}: the page goes away during the next call, which is taken back`, async () => {
    const p = streamPlatform();
    const [A, a] = await ahead(p);
    await move(a);
    const { call } = await p.running(A, a);
    die(A);
    call.settle(7);
    const b = await p.play(p.open());
    assert.deepEqual(rows(await b.turn.resume({ manual: true })), applied);
    assert.equal(b.state.value, from + 7);
    await plays(p, b, from + 7);
  });
}

test('the stream refuses to move at first: the next turn moves it, once, and plays on', async () => {
  for (const [from, move] of [moves['a loaded save'], moves['a new game']]) {
    const p = streamPlatform();
    const [, a] = await ahead(p);
    p.host.busyOnRestore = 1;
    const before = p.host.stats.restores;
    await move(a);
    await plays(p, a, from);
    assert.equal(p.host.stats.restores - before, 1);
  }
});

test('the page goes away at any write of a load: the next one plays on, from the old game or the loaded one', async () => {
  for (let at = 1; at <= 6; at++) {
    const p = streamPlatform();
    const [A, a] = await ahead(p);
    await a.save.checkpoint();
    let n = 0;
    A.fail = () => (++n >= at ? Object.assign(new Error('gone'), { code: 'NETWORK' }) : null);
    await a.slots.load('hg-s3').catch(() => {});
    const b = await p.play(p.open());
    assert.ok([3, 9].includes(b.state.value), `write ${at}: ${b.state.value}`);
    await plays(p, b, b.state.value);
  }
});

test('back and forth between two saves', async () => {
  const p = streamPlatform();
  const [A, a] = await ahead(p);
  await a.slots.saveAs('hg-s4');
  A.close();
  const b = await p.play(p.open());
  for (const [key, value] of [['hg-s3', 3], ['hg-s4', 9], ['hg-s3', 3]]) {
    await b.slots.load(key);
    await plays(p, b, value);
  }
});

test('a call another tab made after the move is still noticed', async () => {
  const p = streamPlatform();
  const [, a] = await ahead(p);
  await a.slots.startNew();
  const b = await p.play(p.open());
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  const sent = p.sends;
  await a.turn.run(step).catch(() => {});
  assert.equal(p.sends, sent, 'nothing was paid for on top of it');
});

test('a call that disappears after the move is still noticed', async () => {
  const p = streamPlatform();
  const [, a] = await ahead(p);
  await a.slots.startNew();
  await plays(p, a, 0);
  p.transcript.contexts.splice(-2);
  const sent = p.sends;
  await a.turn.run(step).catch(() => {});
  assert.deepEqual([p.sends, a.locked], [sent, 'progress_unverified']);
});

/** The store as a version before 1.9.1 leaves it: no word on whether it moved the stream. */
function byOlderVersion(p) {
  for (const [key, value] of p.disk) {
    if (!/^hg-s\d$/.test(key)) continue;
    const { header, body } = decodeSlot(value);
    if (body.keys['hg-channel']) delete body.keys['hg-channel'].left;
    p.disk.set(key, encodeSlot(header, body));
  }
}
const marks = (p) => decodeSlot(p.disk.get('hg-s0')).body.keys['hg-channel'];

for (const [name, [from, move]] of Object.entries(moves)) {
  test(`${name}, made by an older version that then locked: this one plays on`, async () => {
    const p = streamPlatform();
    const [A, a] = await ahead(p);
    await move(a);
    await a.save.checkpoint();
    die(A);
    await p.host.channel.restore(null);
    byOlderVersion(p);
    assert.equal(marks(p).left, undefined);
    const b = await p.play(p.open());
    assert.equal(b.state.value, from);
    await plays(p, b, from);
    await b.save.checkpoint();
    assert.equal(typeof marks(p).left, 'object', 'the leniency ends with the first write');
  });

  test(`${name}, and a call an older version was charged for without its answer: the save goes on, nothing is charged twice`, async (t) => {
    const p = streamPlatform();
    const [A, a] = await ahead(p);
    await move(a);
    const { call } = await p.running(A, a);
    die(A);
    call.settle(7);
    byOlderVersion(p);
    p.disk.delete('hg-live');
    // Opened again later: the page that was charged is no longer writing.
    const now = Date.now;
    t.mock.method(Date, 'now', () => now() + 600_000);
    const b = await p.play(p.open());
    const sent = p.sends;
    assert.equal(await codeOf(b.turn.run(step)), 'unsaved_progress');
    assert.equal(p.sends, sent);
    assert.equal(b.save.continueFromSave(), true);
    await plays(p, b, from);
    assert.equal(p.ops.size, p.sends);
  });
}

test('an older save is taken as it is once only: a call that disappears later is noticed', async () => {
  const p = streamPlatform();
  const [A, a] = await ahead(p);
  await a.slots.startNew();
  die(A);
  byOlderVersion(p);
  const b = await p.play(p.open());
  await plays(p, b, 0);
  p.transcript.contexts.splice(-2);
  const sent = p.sends;
  await b.turn.run(step).catch(() => {});
  assert.deepEqual([p.sends, b.locked], [sent, 'progress_unverified']);
});

test('an older save does not hide a call another page has made since', async () => {
  const p = streamPlatform();
  const [, a] = await ahead(p);
  await a.slots.startNew();
  byOlderVersion(p);
  const b = await p.play(p.open());
  const c = await p.play(p.open());
  assert.deepEqual(rows(await b.turn.run(step)), applied);
  const sent = p.sends;
  await c.turn.run(step).catch(() => {});
  assert.equal(p.sends, sent);
});
