// Loading a save or starting over moves the card stream, and the platform then lists only the
// calls on the line it moved to. The calls left behind are this game's own doing: the next turn
// must run, on this page and after a reload, and calls made elsewhere must still be noticed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { channelDefinition, seat } from './support/channel-game.mjs';
import { createChannelHost, withChannel } from './support/channel-sdk.mjs';
import { decodeSlot, encodeSlot } from '../src/slot-codec.mjs';
import { codeOf, die, platform, rows, sleep, step } from './support/tabs.mjs';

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

// Two pages of one chat. The first one is `ready` to play when the second moves the stream on.
const elsewhere = {
  'starts a new game': [0, (b) => b.slots.startNew()],
  'starts a new game and plays': [3, async (b) => { await b.slots.startNew(); await b.turn.run(step); await b.save.checkpoint(); }],
  'loads an earlier save': [3, (b) => b.slots.load('hg-s3')],
  'plays the next match': [12, async (b) => { b.dispatch('rematch', {}); await b.turn.run(step); await b.save.checkpoint(); }],
};
const ready = {
  'has just been opened': async (p) => p.play(p.open()),
  'has just been opened on an older version\'s save': async (p) => { byOlderVersion(p); return p.play(p.open()); },
  'was opened again after loading the newest save': async (p, a) => { await a.slots.saveAs('hg-s4'); await a.slots.load('hg-s4'); await a.save.checkpoint(); return p.play(p.open()); },
  'has loaded the newest save': async (p, a) => { await a.slots.saveAs('hg-s4'); await a.slots.load('hg-s4'); return a; },
  'has loaded a save and played': async (p, a) => { await a.slots.load('hg-s3'); await plays(p, a, 3); await a.save.checkpoint(); return a; },
};
for (const [when, prepare] of Object.entries(ready)) for (const [what, [, move]] of Object.entries(elsewhere)) {
  test(`a page that ${when}, and another that ${what}: the first one sends nothing and writes nothing over it`, async () => {
    const p = streamPlatform();
    const [, a] = await ahead(p);
    await a.save.checkpoint();
    const first = await prepare(p, a);
    await sleep(20);
    assert.equal(first.state.value, 9);
    const other = await p.play(p.open());
    await move(other);
    const [sent, saved] = [p.sends, p.saved()];
    await first.turn.run(step).catch(() => {});
    await first.save.checkpoint().catch(() => {});
    assert.deepEqual([p.sends, p.saved()], [sent, saved]);
    assert.ok(first.locked);
    await plays(p, other, other.state.value);
  });
}

test('a call still on the line after a load, removed later: noticed', async () => {
  const p = streamPlatform();
  const [, a] = await ahead(p);
  await a.slots.saveAs('hg-s4');
  await a.slots.load('hg-s4');
  p.transcript.contexts.splice(-2);
  const sent = p.sends;
  await a.turn.run(step).catch(() => {});
  assert.deepEqual([p.sends, a.locked], [sent, 'progress_unverified']);
});

test('the answer to a stream move is lost on the way: the game plays on, now and after a reload', async () => {
  for (const reload of [false, true]) for (const move of [moves['a loaded save'], moves['a new game']]) {
    const p = streamPlatform();
    const [, a] = await ahead(p);
    const { restore } = p.host.channel;
    p.host.channel.restore = async (token) => { p.host.channel.restore = restore; await restore(token); throw Object.assign(new Error('lost'), { code: 'NETWORK' }); };
    await move[1](a);
    const page = reload ? await p.play(p.open()) : a;
    await plays(p, page, move[0]);
  }
});

test('known limitation: a page that has moved the stream and not played since does not see that another has loaded an earlier save', async () => {
  const p = streamPlatform();
  const [, a] = await ahead(p);
  await a.slots.startNew();
  const b = await p.play(p.open());
  await b.slots.load('hg-s3');
  assert.deepEqual(rows(await a.turn.run(step)), applied);
  await a.save.checkpoint();
  assert.equal(p.saved(), 3);
  assert.equal(p.ops.size, p.sends, 'nothing is charged twice');
  assert.equal(p.saved('hg-s3'), 3, 'and the save itself stays');
});

for (const stream of [true, false]) {
  test(`a turn right after game.save.startNew(), ${stream ? 'with' : 'without'} a stream: it waits for the new game to be written, and the game plays on`, async () => {
    for (let ticks = 0; ticks < 200; ticks += 7) {
      const p = stream ? streamPlatform() : platform();
      const [, a] = await ahead(p);
      a.save.startNew();
      for (let i = 0; i < ticks; i++) await null;
      await plays(p, a, 0);
      assert.equal((await a.save.checkpoint()).ok, true);
      const b = await p.play(p.open());
      assert.equal(b.state.value, 6);
      await plays(p, b, 6);
    }
  });
}

test('known limitation: the page goes away between the stream\'s move for a next match and the first write after it', async () => {
  const p = streamPlatform();
  const [A, a] = await ahead(p);
  await a.save.checkpoint();
  a.dispatch('rematch', {});
  a.dispatch('note', { text: 'dealt' });
  const { append } = p.host.channel;
  p.host.channel.append = async () => { die(A); throw Object.assign(new Error('gone'), { code: 'NETWORK' }); };
  await a.turn.run(step).catch(() => {});
  p.host.channel.append = append;
  const sent = p.sends;
  const b = await p.play(p.open());
  assert.equal(b.state.value, 9);
  await b.turn.run(step).catch(() => {});
  assert.deepEqual([p.sends, b.locked], [sent, 'progress_unverified'], 'nothing is charged; a new chat with the same saves plays on');
});

/** The same for the reads that follow the page's next stream move. */
function readsAfterMove(p, tab, options) {
  const { restore } = p.host.channel;
  const state = { count: 0, release: () => {} };
  p.host.channel.restore = async (token) => {
    p.host.channel.restore = restore;
    await restore(token);
    const seen = reads(tab, options);
    Object.defineProperty(state, 'count', { get: () => seen.count });
    state.release = seen.release;
  };
  return state;
}

/** The page's next reads of the seats' records: `fail` refuses the first ones, `hold` keeps the first. */
function reads(tab, { fail = 0, hold = false } = {}) {
  const { context } = tab.sdk;
  const { list } = context;
  let release;
  const gate = hold ? new Promise((resolve) => { release = resolve; }) : null;
  const state = { count: 0, release: () => release?.() };
  context.list = async (...args) => {
    state.count += 1;
    if (state.count <= fail) throw Object.assign(new Error('down'), { code: 'NETWORK' });
    if (state.count === 1) await gate;
    return list(...args);
  };
  return state;
}

for (const [when, prepare] of Object.entries({
  'has just been opened on an older version\'s save': async (p) => { byOlderVersion(p); const tab = p.open(); reads(tab, { fail: 1 }); return p.play(tab); },
  'has loaded the newest save': async (p, a, A) => { await a.slots.saveAs('hg-s4'); const seen = readsAfterMove(p, A, { fail: 1 }); await a.slots.load('hg-s4'); assert.ok(seen.count > 0); return a; },
  'was opened on a save that still owes its move': async (p, a, A) => {
    await a.slots.saveAs('hg-s4'); await a.slots.load('hg-s4'); die(A);
    assert.ok('restore' in marks(p));
    const tab = p.open(); reads(tab, { fail: 1 }); return p.play(tab);
  },
})) for (const [what, [, move]] of Object.entries(elsewhere)) {
  test(`a page that ${when} and could not read the calls, and another that ${what}: the first one sends nothing and writes nothing over it`, async () => {
    const p = streamPlatform();
    const [A, a] = await ahead(p);
    await a.save.checkpoint();
    const first = await prepare(p, a, A);
    await sleep(20);
    const other = await p.play(p.open());
    await move(other);
    const [sent, saved] = [p.sends, p.saved()];
    await first.turn.run(step).catch(() => {});
    await first.save.checkpoint().catch(() => {});
    assert.deepEqual([p.sends, p.saved()], [sent, saved]);
    await plays(p, other, other.state.value);
  });
}

test('the calls cannot be read right after a load or a new game: the next turn is refused, not charged, and a reload plays on', async () => {
  for (const [from, move] of [moves['a loaded save'], moves['a new game']]) {
    const p = streamPlatform();
    const [A, a] = await ahead(p);
    const seen = readsAfterMove(p, A, { fail: 1 });
    await move(a);
    assert.equal(seen.count, 1);
    const sent = p.sends;
    await a.turn.run(step).catch(() => {});
    assert.deepEqual([p.sends, a.locked], [sent, 'progress_unverified']);
    const b = await p.play(p.open());
    await plays(p, b, from);
  }
});

test('the calls cannot be read once while a next match moves the stream: read again, and the game plays on', async () => {
  const p = streamPlatform();
  const [A, a] = await ahead(p);
  a.dispatch('rematch', {});
  const seen = readsAfterMove(p, A, { fail: 1 });
  assert.deepEqual(rows(await a.turn.run(step)), applied);
  assert.ok(seen.count > 1);
  await plays(p, a, 12);
});

for (const how of ['stop', 'cancel']) test(`${how}() while a turn waits for a new game's calls to be read: it ends at once, unsent, and the game plays on`, async () => {
  for (const move of [(a) => a.save.startNew(), (a) => { a.dispatch('rematch', {}); }]) {
    const p = streamPlatform();
    const [A, a] = await ahead(p);
    await a.save.checkpoint();
    const held = readsAfterMove(p, A, { hold: true });
    const sent = p.sends;
    move(a);
    const run = a.turn.run(step).then(rows, (error) => error.code);
    for (let i = 0; !held.count && i < 200; i++) await sleep(5);
    assert.ok(held.count);
    a.turn[how]();
    const ended = await Promise.race([run, sleep(500).then(() => 'still waiting')]);
    assert.notEqual(ended, 'still waiting');
    assert.equal(p.sends, sent);
    held.release();
    await sleep(20);
    await plays(p, a, a.state.value);
    assert.equal((await a.save.checkpoint()).ok, true);
  }
});

test('a slow read on a page opened on such a save: the turn waits for it, is saved, and plays on', async () => {
  const p = streamPlatform();
  const [A, a] = await ahead(p);
  await a.slots.startNew();
  await a.save.checkpoint();
  die(A);
  byOlderVersion(p);
  const B = p.open();
  const held = reads(B, { hold: true });
  const b = await p.play(B);
  const run = b.turn.run(step);
  await sleep(50);
  assert.equal(p.ops.size, 3);
  held.release();
  assert.deepEqual(rows(await run), applied);
  assert.equal((await b.save.checkpoint()).ok, true);
  await plays(p, b, 3);
});

test('known limitation: another page starts a new game while this one is still reading the calls after its own load', async () => {
  const p = streamPlatform();
  const [A, a] = await ahead(p);
  await a.slots.saveAs('hg-s4');
  const held = readsAfterMove(p, A, { hold: true });
  const loading = a.slots.load('hg-s4');
  for (let i = 0; !held.count && i < 200; i++) await sleep(5);
  const b = await p.play(p.open());
  await b.slots.startNew();
  held.release();
  await loading;
  assert.deepEqual(rows(await a.turn.run(step)), applied, 'both moves look like its own');
  assert.equal(p.ops.size, p.sends, 'nothing is charged twice');
});

test('the listing after a load never answers: the next turn waits no longer than its limit', async (t) => {
  const p = streamPlatform();
  const [A, a] = await ahead(p);
  await a.slots.saveAs('hg-s4');
  const held = readsAfterMove(p, A, { hold: true });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const turn = () => new Promise((resolve) => { setImmediate(resolve); });
  const loading = a.slots.load('hg-s4');
  for (let i = 0; !held.count && i < 500; i++) await turn();
  assert.ok(held.count);
  const sent = p.sends;
  let done = null;
  void loading.then(() => a.turn.run(step)).then((result) => { done = rows(result); }, (error) => { done = error.code; });
  for (let i = 0; i < 50; i++) await turn();
  assert.equal(done, null, 'it waits for a slow answer');
  for (let i = 0; !done && i < 60; i++) { t.mock.timers.tick(1000); for (let j = 0; j < 20; j++) await turn(); }
  t.mock.timers.reset();
  assert.deepEqual(done, applied);
  assert.equal(p.sends, sent + 1);
  held.release();
});

test('the stand-in drops a direct call whose answer was lost once the stream has moved on', async () => {
  const p = streamPlatform();
  const [A] = await ahead(p);
  const { list, run } = A.f.sdk.context;
  const last = () => list('turn').then(({ entries }) => entries.at(-1).seq);
  const before = await last();
  const sdk = withChannel({ ...A.f.sdk, context: Object.assign(Object.create(A.f.sdk.context), {
    run: async (...args) => { await run(...args); throw Object.assign(new Error('lost'), { code: 'NETWORK' }); } }) },
  { contexts: [{ ...seat, contextBudget: 1e6 }], host: p.host });
  await assert.rejects(sdk.context.run('turn', { said: 'direct' }, { idempotencyKey: 'direct-1' }), { code: 'NETWORK' });
  assert.ok(await last() > before);
  assert.ok((await sdk.context.list('turn', { afterSeq: before })).entries.length > 0);
  await p.host.channel.restore(null);
  assert.deepEqual((await sdk.context.list('turn', { afterSeq: before + 1 })).entries, []);
});

test('a new game after a stream move, then another conversation with no save: a game can start there', async () => {
  const p = streamPlatform();
  const [A, a] = await ahead(p);
  await a.ai.call('resolve');
  await a.save.checkpoint();
  die(A);
  const B = p.open();
  const b = await p.play(B);
  assert.equal(b.save.startNew(), true);
  await sleep(50);
  const before = { ...p.transcript };
  Object.assign(p.transcript, { id: 'other', messages: [], contexts: [] });
  B.f.emit('conversation:switch', { conversationId: 'other' });
  await sleep(300);
  assert.equal(b.save.startNew(), true);
  assert.deepEqual([b.locked, b.state.value], [null, 0]);
  assert.ok(before.contexts.length > 0);
});

test('the calls cannot be read at all while a next match moves the stream: nothing is sent or charged, and a reload plays on', async () => {
  const p = streamPlatform();
  const [A, a] = await ahead(p);
  a.dispatch('rematch', {});
  readsAfterMove(p, A, { fail: 3 });
  const sent = p.sends;
  assert.deepEqual(rows(await a.turn.run(step)), [['stopped', 'NETWORK', 0]]);
  assert.equal(p.sends, sent);
  await a.save.checkpoint();
  const b = await p.play(p.open());
  assert.equal(b.state.value, 9);
  await plays(p, b, 9);
});

test('a narration right after a load moves the stream first, and the game plays on', async () => {
  const p = streamPlatform();
  const [, a] = await ahead(p);
  await a.slots.load('hg-s3');
  const sent = p.sends;
  assert.ok(await a.ai.narrate('turn', { hello: 1 }));
  assert.equal(p.sends, sent + 1);
  await plays(p, a, 3);
});

/** The next append reaches the stream; its answer is kept until released. */
function holdAppend(p) {
  const { append } = p.host.channel;
  const state = { reached: false };
  const gate = new Promise((resolve) => { state.release = resolve; });
  p.host.channel.append = async (events) => {
    p.host.channel.append = append;
    const out = await append(events);
    state.reached = true;
    await gate;
    return out;
  };
  return state;
}

/** A game under way in one conversation, and a page in another, `first`, that has just started one.
 * One stream per conversation, as on the platform; reads counts the page's readings of the listing. */
async function twoConversations() {
  const p = platform();
  const hosts = new Map();
  const streamOf = (id) => { if (!hosts.has(id)) hosts.set(id, createChannelHost()); return hosts.get(id); };
  const host = new Proxy({}, { get: (_, key) => streamOf(p.transcript.id)[key], set: (_, key, value) => { streamOf(p.transcript.id)[key] = value; return true; } });
  const { open } = p;
  p.host = host;
  const reads = { count: 0, listed: 0, gate: null };
  const page = () => open({ wrap: (sdk) => {
    const wrapped = withChannel(sdk, { contexts: [{ ...seat, contextBudget: 1e6 }], host });
    const { instances, list } = wrapped.context;
    wrapped.context.instances = async (...args) => {
      reads.count += 1;
      const { gate } = reads;
      reads.gate = null;
      const out = await instances.apply(wrapped.context, args);
      await gate;
      return out;
    };
    wrapped.context.list = (...args) => { reads.listed += 1; return list.apply(wrapped.context, args); };
    return wrapped;
  } });
  const second = page();
  const b = await p.play(second, channelDefinition());
  b.save.startNew();
  await plays(p, b, 0);
  await b.save.checkpoint();
  second.close();
  const there = { ...p.transcript };
  Object.assign(p.transcript, { id: 'first', messages: [], contexts: [] });
  const A = page();
  const a = await p.play(A, channelDefinition());
  const goThere = () => {
    Object.assign(p.transcript, there);
    A.f.emit('conversation:switch', { conversationId: there.id });
  };
  return { p, a, reads, goThere, streamOf, there };
}

test('the player goes to another conversation while the stream is being written: that one keeps its record', async () => {
  const { p, a, goThere, streamOf, there } = await twoConversations();
  assert.equal(a.save.startNew(), true);
  a.dispatch('note', { text: 'first' });
  const held = holdAppend(p);
  const run = a.turn.run(step).catch((error) => error.code);
  for (let i = 0; !held.reached && i < 200; i++) await sleep(5);
  assert.ok(held.reached);
  goThere();
  await run;
  await sleep(300);
  held.release();
  await sleep(50);
  assert.equal(a.state.value, 6);
  assert.deepEqual(rows(await a.turn.run(step)), applied);
  assert.equal(streamOf(there.id).stats.restores, 1, 'only its own new game moved it');
  assert.equal(streamOf(there.id).seen(seat).length, 6, 'its seat still remembers the calls before');
  assert.equal(streamOf('first').stats.appends, 1);
});

test('the player goes to another conversation while the stream moves for a new game: nothing is read for the game left', async () => {
  const { p, a, reads, goThere, streamOf, there } = await twoConversations();
  const { restore } = p.host.channel;
  let reached = false; let release;
  const gate = new Promise((resolve) => { release = resolve; });
  p.host.channel.restore = async (token) => { const out = await restore(token); reached = true; await gate; return out; };
  assert.equal(a.save.startNew(), true);
  for (let i = 0; !reached && i < 200; i++) await sleep(5);
  assert.ok(reached);
  goThere();
  await sleep(300);
  assert.equal(a.state.value, 6);
  // The turns of the conversation gone to wait for the stream, and would wait for this too.
  const before = reads.count;
  release();
  await sleep(50);
  assert.equal(reads.count, before);
  assert.deepEqual(rows(await a.turn.run(step)), applied);
  assert.equal(streamOf(there.id).seen(seat).length, 6);
});

test('the player goes to another conversation while the listing is read after a move: its first turn does not wait for that', async () => {
  const { p, a, reads, goThere, streamOf, there } = await twoConversations();
  const { restore } = p.host.channel;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  // The reading right after the move is the one held.
  p.host.channel.restore = async (token) => { const out = await restore(token); reads.gate = gate; return out; };
  assert.equal(a.save.startNew(), true);
  for (let i = 0; !(p.host.stats.restores && reads.gate === null) && i < 200; i++) await sleep(5);
  goThere();
  await sleep(300);
  assert.equal(a.state.value, 6);
  assert.deepEqual(await Promise.race([a.turn.run(step).then(rows), sleep(3000).then(() => 'still waiting')]), applied);
  const { listed } = reads;
  release();
  await sleep(50);
  assert.equal(reads.listed, listed, 'nothing more is read for the game left');
  assert.equal(streamOf(there.id).seen(seat).length, 6);
});

for (const how of ['stop', 'cancel']) test(`${how}() while the stream is being written, then an earlier save or a new game: the stream follows that one`, async () => {
  for (const [name, [from, move]] of Object.entries(moves).slice(0, 3)) {
    const p = streamPlatform();
    const [, a] = await ahead(p);
    a.dispatch('note', { text: 'later' });
    const held = holdAppend(p);
    const run = a.turn.run(step).catch((error) => error.code);
    for (let i = 0; !held.reached && i < 200; i++) await sleep(5);
    assert.ok(held.reached);
    a.turn[how]();
    await run;
    const { restore } = p.host.channel;
    const asked = [];
    p.host.channel.restore = (token) => { asked.push(token); return restore(token); };
    const moving = move(a);
    await sleep(50);
    held.release();
    await moving;
    await plays(p, a, from);
    assert.deepEqual(asked.map((token) => token === null), [name === 'a new game'], name);
  }
});
