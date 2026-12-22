// game.slots.leave(): the player gives up calls the save does not hold and goes on from the save.
// Nothing changes on the page that is pressed; the next page that opens carries it out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { expandValue } from '../src/slot-codec.mjs';
import { createLiveRecord, LIVE_KEY } from '../src/live-record.mjs';
import { channelDefinition, seat } from './support/channel-game.mjs';
import { completeMainReply, definition } from '../conformance/fixture.mjs';
import { createGame } from '../src/index.mjs';
import { createChannelHost, withChannel } from './support/channel-sdk.mjs';
import { codeOf, die, offline, platform, rows, sleep, step, storeError, until } from './support/tabs.mjs';

const applied = [['applied', null, 2]];
const capped = { maxCharge: 50 };
const live = (p) => expandValue(p.disk.get(LIVE_KEY)) ?? null;
const reopen = (p) => p.play(p.open());

/** A paid call no page can explain: its page could store nothing and is gone. */
async function locked(p, begun) {
  const [A, a] = begun ?? await p.begin();
  A.fail = offline;
  const { call } = await p.running(A, a);
  call.settle(7);
  await sleep(20);
  const B = p.open();
  const b = await p.play(B);
  await b.turn.run(step).catch(() => {});
  assert.equal(b.locked, 'newer_progress');
  return [B, b];
}

test('a locked game goes on from its save once the page is opened again', async () => {
  const p = platform();
  const [, b] = await locked(p);
  const paid = p.ops.size;
  assert.equal(await b.slots.leave(), true);
  assert.equal(b.locked, 'newer_progress', 'this page stays as it is');
  assert.equal(b.slots.left, false);
  const c = await reopen(p);
  assert.deepEqual([c.state.value, c.slots.left], [3, true]);
  assert.equal(p.ops.size, paid, 'giving up sends nothing');
  assert.equal(live(p), null, 'the note is gone');
  assert.deepEqual(rows(await c.turn.run(step)), applied);
  await c.save.checkpoint();
  const d = await reopen(p);
  assert.deepEqual([d.state.value, d.locked, d.slots.left], [6, null, false]);
  assert.deepEqual(rows(await d.turn.run(step)), applied);
});

test('a page that listens before the game is restored is told by the restore that something was given up', async () => {
  const p = platform();
  const [, b] = await locked(p);
  await b.slots.leave();
  const c = createGame(definition(), p.open().sdk, { seed: 'seed', slots: true });
  let left = null;
  c.on('state:change', ({ reason }) => { if (reason === 'restore') left = c.slots.left; });
  await c.save.restore();
  assert.equal(left, true);
});

test('opened again twice without playing: still the same game, not locked', async () => {
  const p = platform();
  const [, b] = await locked(p);
  await b.slots.leave();
  await reopen(p);
  const d = await reopen(p);
  assert.deepEqual([d.state.value, d.locked], [3, null]);
  assert.deepEqual(rows(await d.turn.run(step)), applied);
});

test('without a press nothing is given up', async () => {
  const p = platform();
  await locked(p);
  const c = await reopen(p);
  await c.turn.run(step).catch(() => {});
  assert.equal(c.locked, 'newer_progress');
});

test('what another tab plays after the press stays', async () => {
  const p = platform();
  const [, b] = await locked(p);
  await b.slots.leave();
  const c = await reopen(p);
  await c.turn.run(step);
  await c.save.checkpoint();
  const d = await reopen(p);
  assert.deepEqual([d.state.value, d.locked], [6, null]);
  assert.deepEqual(rows(await d.turn.run(step)), applied);
  assert.equal(d.state.value, 9);
});

test('a press on a page that has been open for long does not bring its old save back', async () => {
  const p = platform();
  await p.begin();
  const old = await reopen(p);
  const c = await reopen(p);
  await c.turn.run(step);
  await c.save.checkpoint();
  await old.turn.run(step).catch(() => {});
  assert.equal(old.locked, 'newer_progress');
  assert.equal(await old.slots.leave(), true);
  assert.equal(p.saved(), 6);
  const d = await reopen(p);
  assert.deepEqual([d.state.value, d.locked], [6, null]);
  assert.deepEqual(rows(await d.turn.run(step)), applied);
});

// steps: the call that never settles is the last of these. listed: whether the platform has it.
for (const options of [undefined, capped]) for (const steps of [1, 2, 3]) for (const listed of [true, false]) {
  test(`a turn that never settles is given up, the moves paid for before it are kept: ${options ? 'capped' : 'uncapped'}, step ${steps}, ${listed ? 'listed' : 'not listed'}`, async () => {
    const p = platform();
    const [A, a] = await p.begin();
    await a.turn.run(step);
    const { run } = A.sdk.context;
    let sent = 0;
    A.sdk.context.run = (...args) => { A.hang = ++sent === steps; return run(...args); };
    void a.turn.run(Array(steps).fill(step[0]), options).catch(() => {});
    await until(() => p.ops.size === 2 + steps, 'the calls');
    await sleep(20);
    die(A);
    const { opts } = p.last;
    if (!listed) p.transcript.contexts.splice(-1);
    const busy = async () => {
      const tab = p.open();
      const { run: send } = tab.sdk.context;
      tab.sdk.context.run = (context, vars, o) => (o.idempotencyKey === opts.idempotencyKey
        ? Promise.reject(storeError('BUSY', 'busy')) : send(context, vars, o));
      return p.play(tab);
    };
    let game = await busy();
    assert.ok(game.turn.pending());
    assert.equal(await game.slots.leave(), true);
    assert.ok(game.turn.pending(), 'this page stays as it is');
    game = await busy();
    const kept = 6 + 3 * (steps - 1);
    assert.deepEqual([game.turn.pending(), game.state.value], [null, kept]);
    game = await busy();
    assert.deepEqual([game.turn.pending(), game.state.value, game.locked], [null, kept, null]);
    assert.deepEqual(rows(await game.turn.run(step)), applied);
    if (listed) p.ops.get(opts.idempotencyKey).settle(50);
    assert.deepEqual(rows(await game.turn.run(step)), applied);
    assert.deepEqual([game.state.value, game.locked], [kept + 6, null]);
  });
}

test('a request that arrives between the press and the reload is given up with its turn', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  await p.running(A, a);
  die(A);
  const [late] = p.transcript.contexts.splice(-1);
  const b = await reopen(p);
  await b.slots.leave();
  p.transcript.contexts.push(late);
  const c = await reopen(p);
  assert.deepEqual([c.turn.pending(), c.state.value], [null, 3]);
  assert.deepEqual(rows(await c.turn.run(step)), applied);
});

test('the first turn of a game never saved: given up, a new game starts', async () => {
  for (const options of [undefined, capped]) {
    const p = platform();
    const A = p.open();
    const a = await p.play(A);
    a.save.startNew();
    await p.running(A, a, options);
    die(A);
    const b = await reopen(p);
    assert.ok(b.turn.pending());
    await b.slots.leave();
    const c = await reopen(p);
    assert.equal(c.turn.pending(), null);
    await c.slots.startNew();
    assert.deepEqual(rows(await c.turn.run(step)), applied);
    await c.save.checkpoint();
    const d = await reopen(p);
    assert.deepEqual([d.state.value, d.locked], [3, null]);
    assert.deepEqual(rows(await d.turn.run(step)), applied);
  }
});

test('a clean-up that cannot be written: the game goes on, and the next page finishes it', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  await p.running(A, a, capped);
  die(A);
  const b = await reopen(p);
  await b.slots.leave();
  const C = p.open();
  C.fail = offline;
  const c = await p.play(C);
  assert.deepEqual([c.turn.pending(), c.state.value], [null, 3]);
  assert.ok(live(p).leave, 'the note stays');
  const d = await reopen(p);
  assert.deepEqual([d.turn.pending(), d.state.value], [null, 3]);
  assert.deepEqual(rows(await d.turn.run(step)), applied);
});

for (const at of [1, 2, 3, 4]) test(`the page that carries it out dies at its write ${at}: no paid move is lost`, async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const { run } = A.sdk.context;
  let sent = 0;
  A.sdk.context.run = (...args) => { A.hang = ++sent === 2; return run(...args); };
  void a.turn.run([step[0], step[0]], capped).catch(() => {});
  await until(() => p.ops.size === 3, 'the calls');
  await sleep(20);
  die(A);
  const b = await reopen(p);
  await b.slots.leave();
  const C = p.open();
  let writes = 0;
  C.fail = () => (++writes >= at ? offline() : null);
  await p.play(C);
  const d = await reopen(p);
  assert.deepEqual([d.turn.pending(), d.state.value, d.locked], [null, 6, null]);
  assert.deepEqual(rows(await d.turn.run(step)), applied);
  assert.equal(d.state.value, 9);
});

test('a turn another tab sent after the press is not given up', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  await p.running(A, a);
  die(A);
  // Neither page finds the call listed: one gives the turn up, the other sends its request again.
  p.transcript.contexts.splice(-1);
  const [B, C] = [p.open(), p.open()];
  const [b, c] = [await p.play(B), await p.play(C)];
  await b.slots.leave();
  await c.turn.resume({ manual: true });
  assert.ok(c.turn.retryable());
  C.hang = true;
  void c.turn.retry(capped).catch(() => {});
  await until(() => p.ops.size === 3, 'the other call');
  await sleep(20);
  die(C);
  p.last.settle(7);
  const d = await reopen(p);
  assert.ok(d.turn.pending(), 'the later turn is still on record');
  assert.deepEqual(rows(await d.turn.resume({ manual: true })), applied);
  assert.equal(d.state.value, 10);
});

test('refused while a turn runs; pressed again after a failed write', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const { call, result } = await p.running(A, a);
  assert.equal(await codeOf(a.slots.leave()), 'BUSY');
  call.settle(3);
  assert.deepEqual(rows(await result), applied);
  await a.save.checkpoint();
  const [B, b] = await locked(p, [A, a]);
  B.fail = offline;
  assert.equal(await codeOf(b.slots.leave()), 'NETWORK');
  B.fail = null;
  assert.equal(await b.slots.leave(), true);
  assert.deepEqual(rows(await (await reopen(p)).turn.run(step)), applied);
});

test('calls that cannot be read: NETWORK, and the page that opens keeps the note for the next', async () => {
  const p = platform();
  const [B, b] = await locked(p);
  const { list } = B.sdk.context;
  B.sdk.context.list = async () => { throw offline(); };
  assert.equal(await codeOf(b.slots.leave()), 'NETWORK');
  B.sdk.context.list = list;
  await b.slots.leave();
  const C = p.open();
  C.sdk.context.list = async () => { throw offline(); };
  await p.play(C);
  assert.ok(live(p).leave);
  assert.deepEqual(rows(await (await reopen(p)).turn.run(step)), applied);
});

test('nine saves and a locked game: it takes the last key for a moment, and no save is lost', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  for (let i = 1; i < 9; i++) await a.slots.saveAs(`hg-s${i}`);
  const [, b] = await locked(p, [A, a]);
  assert.equal(await b.slots.leave(), true);
  const c = await reopen(p);
  assert.deepEqual(rows(await c.turn.run(step)), applied);
  await c.save.checkpoint();
  assert.equal(p.keys().filter((key) => key !== LIVE_KEY).length, 9);
  for (let i = 1; i < 9; i++) assert.equal(p.saved(`hg-s${i}`), 3);
});

test('ten saves and a locked game: slots_full with nothing changed, and it works once a save is deleted on that page', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  for (let i = 1; i < 10; i++) await a.slots.saveAs(`hg-s${i}`);
  const [, b] = await locked(p, [A, a]);
  const before = structuredClone([...p.disk]);
  assert.equal(await codeOf(b.slots.leave()), 'slots_full');
  assert.deepEqual([...p.disk], before);
  await b.slots.remove('hg-s9');
  assert.equal(await b.slots.leave(), true);
  const c = await reopen(p);
  assert.deepEqual([c.state.value, rows(await c.turn.run(step))], [3, applied]);
});

test('a card that keeps data of its own under the name: refused, its data is untouched', async () => {
  const p = platform();
  const [, b] = await locked(p);
  p.disk.set(LIVE_KEY, { mine: true });
  const c = await reopen(p);
  assert.equal(await codeOf(c.slots.leave()), 'slots_full');
  assert.deepEqual(p.disk.get(LIVE_KEY), { mine: true });
  void b;
});

test('two conversations: giving up in one leaves the turn on its way in the other', async () => {
  const p = platform();
  const q = platform({ disk: p.disk, id: 'other' });
  const [, b] = await locked(p);
  const Q = q.open();
  const other = await q.play(Q);
  other.save.startNew();
  await other.turn.run(step);
  await other.save.checkpoint();
  const { call } = await q.running(Q, other);
  die(Q);
  const c = await reopen(p);
  await c.slots.leave();
  void b;
  const d = await reopen(p);
  assert.deepEqual(rows(await d.turn.run(step)), applied);
  call.settle(7);
  const back = await reopen(q);
  assert.deepEqual(rows(await back.turn.resume({ manual: true })), applied);
  assert.equal(back.state.value, 10);
});

/** A conversation whose AI seats remember through the card stream. */
function streamPlatform() {
  const p = platform();
  const host = createChannelHost();
  const { open, play } = p;
  p.host = host;
  p.open = () => open({ wrap: (sdk) => withChannel(sdk, { contexts: [{ ...seat, contextBudget: 1e6 }], host }) });
  p.play = (tab, def = channelDefinition()) => play(tab, def);
  return p;
}

for (const options of [undefined, capped]) for (const copied of [false, true]) test(`a card with a stream: its seats remember every saved turn after a give-up (${options ? 'with' : 'no'} cap${copied ? ', with a saved copy' : ''})`, async () => {
  const p = streamPlatform();
  const [A, a] = await p.begin();
  await a.turn.run(step, options);
  await a.save.checkpoint();
  if (copied) await a.slots.saveAs();
  const { call } = await p.running(A, a, options);
  die(A);
  const b = await reopen(p);
  await b.slots.leave();
  const c = await reopen(p);
  assert.deepEqual([c.state.value, c.slots.left], [6, true]);
  call.settle(7);
  await sleep(20);
  assert.deepEqual(rows(await c.turn.run(step, options)), applied);
  const heard = p.host.lastRun.history.filter((row) => row.role === 'assistant').length;
  assert.ok(heard >= 2, `the seat still has its two saved turns, not ${heard}`);
  assert.equal(c.state.value, 9);
  await c.save.checkpoint();
  const d = await reopen(p);
  assert.deepEqual([d.state.value, d.locked], [9, null]);
  assert.deepEqual(rows(await d.turn.run(step, options)), applied);
});

/** Play a main-chat step on this page and give it its reply. */
async function playMain(p, tab, game, id) {
  const turn = game.turn.run([{ step: 'main' }]);
  await sleep(50);
  const { revision } = p.transcript;
  completeMainReply(tab.f, id);
  p.transcript.revision = String(Number(revision) + 1);
  return rows(await turn).at(-1)[0];
}

test('the reply of a saved main-chat turn is gone: the game goes on from the save, and stays unlocked', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  assert.equal(await playMain(p, A, a, 'reply-1'), 'applied');
  await a.save.checkpoint();
  const { value } = a.state;
  const reply = p.transcript.messages.findLastIndex((item) => item.role === 'ai');
  p.transcript.messages.splice(reply, 1);
  p.transcript.revision = '3';
  const b = await reopen(p);
  await b.turn.run(step).catch(() => {});
  assert.ok(b.locked);
  assert.equal(await b.slots.leave(), true);
  const c = await reopen(p);
  assert.equal(c.state.value, value);
  assert.deepEqual(rows(await c.turn.run(step)), applied);
  await c.save.checkpoint();
  const D = p.open();
  const d = await p.play(D);
  assert.deepEqual([d.state.value, d.locked], [value + 3, null]);
  assert.equal(await playMain(p, D, d, 'reply-2'), 'applied', 'the main chat plays on too');
  await d.save.checkpoint();
  const e = await reopen(p);
  assert.deepEqual(rows(await e.turn.run(step)), applied);
});

test('another tab plays the main chat on after the press: the press is void and its turn is kept', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  assert.equal(await playMain(p, A, a, 'reply-1'), 'applied');
  await a.save.checkpoint();
  const { value } = a.state;
  const reply = p.transcript.messages.findLastIndex((item) => item.role === 'ai');
  p.transcript.messages.splice(reply, 1);
  p.transcript.revision = '3';
  const b = await reopen(p);
  await b.turn.run(step).catch(() => {});
  assert.ok(b.locked);
  await b.slots.leave();
  // The reloaded page has read the old save when the first tab plays and saves one more turn.
  const C = p.open();
  assert.equal(await playMain(p, A, a, 'reply-2'), 'applied');
  await a.save.checkpoint();
  const newer = a.state.value;
  assert.ok(newer > value);
  await p.play(C);
  const d = await reopen(p);
  assert.equal(d.state.value, newer);
  assert.deepEqual(rows(await d.turn.run(step)), applied);
  assert.equal(d.state.value, newer + 3);
});

test('it is the same game that goes on: definition.branch does not run, so appended AI history stays', async () => {
  const p = platform();
  let branched = 0;
  const def = definition({ branch: (state) => { branched++; return state; } });
  const [, b] = await locked(p, await p.begin(def));
  await b.slots.leave();
  const c = await p.play(p.open(), def);
  assert.deepEqual([c.slots.left, c.state.value, branched], [true, 3, 0]);
  assert.deepEqual(rows(await c.turn.run(step)), applied);
});

test('a note older than a day is not carried out', async (t) => {
  const p = platform();
  const [, b] = await locked(p);
  await b.slots.leave();
  const now = Date.now;
  t.after(() => { Date.now = now; });
  Date.now = () => now() + 25 * 60 * 60_000;
  await reopen(p);
  assert.equal(p.saved(), 3);
  assert.ok(expandValue(p.disk.get(LIVE_KEY)).leave, 'nothing was carried out');
});

test('the page that was pressed never carries it out itself: its save may be an old one', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const { call } = await p.running(A, a);
  die(A);
  const B = p.open();
  const b = await p.play(B);
  // Meanwhile another tab takes the answer back and saves it.
  call.settle(7);
  const c = await reopen(p);
  await c.turn.resume({ manual: true });
  await c.save.checkpoint();
  assert.equal(p.saved(), 10);
  await b.slots.leave();
  B.f.emit('back');
  await sleep(50);
  assert.equal(p.saved(), 10);
  const d = await reopen(p);
  assert.deepEqual([d.state.value, d.turn.pending(), d.locked], [10, null, null]);
  assert.deepEqual(rows(await d.turn.run(step)), applied);
});

test('pressed, then the answer arrives on that page after all: nothing is given up', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const { call } = await p.running(A, a);
  die(A);
  const b = await reopen(p);
  await b.slots.leave();
  call.settle(7);
  assert.deepEqual(rows(await b.turn.resume({ manual: true })), applied);
  await b.save.checkpoint();
  const c = await reopen(p);
  assert.deepEqual([c.state.value, c.turn.pending(), live(p)], [10, null, null]);
  assert.deepEqual(rows(await c.turn.run(step)), applied);
});

for (const gone of [1, 2]) {
  test(`the save's last ${gone === 1 ? 'reply' : 'call'} is gone from the conversation: the game goes on from the save, and nothing was given up`, async () => {
    const p = platform();
    const [A] = await p.begin();
    die(A);
    p.transcript.contexts.splice(-gone);
    const b = await reopen(p);
    await b.turn.run(step).catch(() => {});
    assert.equal(b.locked, 'progress_unverified');
    assert.equal(await b.slots.leave(), true);
    const c = await reopen(p);
    assert.deepEqual([c.state.value, c.locked, c.slots.left], [3, null, false]);
    assert.deepEqual(rows(await c.turn.run(step)), applied);
    await c.save.checkpoint();
    const d = await reopen(p);
    assert.deepEqual([d.state.value, d.locked], [6, null]);
    assert.deepEqual(rows(await d.turn.run(step)), applied);
  });
}

test('a card with a stream: every play after a give-up is applied', async () => {
  const p = platform();
  const host = createChannelHost();
  const { open, play } = p;
  p.open = () => open({ wrap: (sdk) => withChannel(sdk, { contexts: [{ ...seat, contextBudget: 1e6 }], host }) });
  p.play = (tab, def = channelDefinition()) => play(tab, def);
  const [, b] = await locked(p);
  await b.slots.leave();
  let page = await reopen(p);
  for (const value of [6, 9, 12]) {
    assert.deepEqual(rows(await page.turn.run(step)), applied);
    assert.equal(page.state.value, value);
    await page.save.checkpoint();
    page = await reopen(p);
    assert.equal(page.state.value, value);
  }
});

test('a conversation alone in the record gets 28 of its calls a minute recorded, not 14: taking the last row away is not counted', async () => {
  const store = new Map();
  const save = { get: (key) => store.get(key), keys: () => [...store.keys()],
    set: async (key, value) => { store.set(key, value); }, remove: async (key) => { store.delete(key); } };
  const record = createLiveRecord(save, { game: 'g', limits: { maxValueBytes: 1e6, maxTotalBytes: 1e7 }, continues: () => true });
  let kept = 0;
  for (let i = 0; i < 40; i++) {
    const row = { at: Date.now(), task: { inFlight: { key: `k${i}` } } };
    if (await record.put('c', row)) kept += 1;
    await record.drop('c', row);
  }
  assert.equal(kept, 28);
});

test('known limitation: the store is full by size, and the clean-up\'s first save write fails: the step paid for before the lost call is given up too', async () => {
  const p = platform({ total: 400_000 });
  const [A, a] = await p.begin();
  const { run } = A.sdk.context;
  let sent = 0;
  A.sdk.context.run = (...args) => { A.hang = ++sent === 2; return run(...args); };
  void a.turn.run([step[0], step[0]]).catch(() => {});
  await until(() => p.ops.size === 3, 'the calls');
  await sleep(20);
  die(A);
  const b = await reopen(p);
  assert.equal(b.state.value, 6);
  await b.slots.leave();
  p.disk.set('own', 'x'.repeat(p.free() - 50));
  const C = p.open();
  let failed = 0;
  C.fail = (key) => (key.startsWith('hg-s') && !failed++ ? offline() : null);
  await p.play(C);
  die(C);
  assert.equal(failed, 1);
  const d = await reopen(p);
  assert.deepEqual([live(p), d.state.value], [null, 3], 'the record made room for the save that was not written');
  await d.slots.leave();
  p.disk.delete('own');
  const e = await reopen(p);
  assert.deepEqual(rows(await e.turn.run(step)), applied, 'and it does not stay locked');
});

test('known limitation: two pages open at once after a press, and the slower clean-up puts the save back over what the faster one has played since', async () => {
  const p = platform();
  const [, b] = await locked(p);
  await b.slots.leave();
  const C = p.open();
  const slow = C.sdk.save.set;
  let release; const held = new Promise((resolve) => { release = resolve; });
  C.sdk.save.set = async (...args) => { await held; return slow(...args); };
  const opening = p.play(C);
  await sleep(50);
  const d = await reopen(p);
  await d.turn.run(step);
  await d.save.checkpoint();
  assert.equal(p.saved(), 6);
  release();
  await opening;
  await sleep(50);
  assert.equal(p.saved(), 3);
  assert.equal(p.ops.size, p.sends, 'nothing is charged twice');
});

test('known limitation: a press on a page open since before replaces the record another conversation has written meanwhile', async () => {
  const p = platform();
  const q = platform({ disk: p.disk, id: 'other' });
  const [, b] = await locked(p);
  const [Q, g] = await q.begin();
  await q.running(Q, g);
  assert.ok(Object.keys(live(p).rows).length);
  await b.slots.leave();
  assert.deepEqual(Object.keys(live(p).rows ?? {}), []);
});
