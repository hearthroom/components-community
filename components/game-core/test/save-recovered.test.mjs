// What a card can rely on once an unsaved turn is saved: save:recovered comes when a turn may start,
// and a write that waits in line is told.
import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeSlot } from '../src/slot-codec.mjs';
import { createLiveRecord } from '../src/live-record.mjs';
import { browser, codeOf, platform, rows, sleep, step, until } from './support/tabs.mjs';

const full = () => Object.assign(new Error('saves are full: 10 keys or 1 MB in total'), { code: 'INVALID_ARGS' });
const applied = ['applied', null, 2];

// A game with a save to load, whose last turn (+3, now 6) the store has no room for.
async function unsaved() {
  const p = platform();
  const [tab, game] = await p.begin();
  const key = await game.slots.saveAs();
  const gate = { on: true };
  tab.fail = (k) => (gate.on && (k === 'hg-s0' || k === 'hg-live') ? full() : null);
  await game.turn.run(step);
  await until(() => game.save.failure(), 'the failed save');
  return { p, tab, game, gate, key };
}

for (const [name, act, value] of [
  ['another game is loaded', (game, key) => game.slots.load(key), 3],
  ['a new game is started', (game) => game.slots.startNew(), 0],
  ['the game is saved as a copy', (game) => game.slots.saveAs(), 6],
]) test(`${name} and the unsaved turn is saved on the way: save:recovered comes after it, and a turn started then does not get in between`, async () => {
  const { p, game, gate, key } = await unsaved();
  const seen = [];
  let started = null;
  game.on('save:recovered', () => { seen.push(game.state.value); started = game.turn.run(step); });
  gate.on = false;
  assert.equal(await codeOf(act(game, key)), null);
  assert.deepEqual(seen, [value]);
  assert.deepEqual(rows(await started), [applied]);
  assert.deepEqual([game.state.value, p.sends], [value + 3, 3]);
});

test('two changes of the saves in a row: save:recovered comes after both', async () => {
  const { game, gate, key } = await unsaved();
  const seen = [];
  game.on('save:recovered', () => seen.push(game.state.value));
  gate.on = false;
  await Promise.all([game.slots.saveAs(), game.slots.load(key)]);
  assert.deepEqual(seen, [3]);
});

test('a save is deleted: the turn is saved, and save:recovered has come when that is over', async () => {
  const { tab, game, gate, key } = await unsaved();
  let told = 0;
  game.on('save:recovered', () => { told += 1; });
  const { remove } = tab.sdk.save;
  tab.sdk.save.remove = async (k) => { await remove(k); if (k === key) gate.on = false; };
  await game.slots.remove(key);
  assert.deepEqual([told, game.save.failure()], [1, null]);
});

test('a write that has to wait its turn is told, and told once when the line is empty', async () => {
  const p = platform();
  const [tab, game] = await p.begin();
  const seen = [];
  for (const type of ['save:waiting', 'save:caught-up']) game.on(type, () => seen.push([type, game.save.waiting()]));
  assert.equal(game.save.waiting(), false);
  let busy = 1;
  tab.fail = (key) => (key === 'hg-s0' && busy-- > 0 ? Object.assign(new Error('slow down'), { code: 'RATE_LIMITED', data: { retryAfter: 2.2 } }) : null);
  await game.turn.run(step);
  await until(() => seen.length > 1, 'the line to clear');
  assert.deepEqual(seen, [['save:waiting', true], ['save:caught-up', false]]);
  assert.equal(game.save.failure(), null);
});

test('a short pause between writes is not worth a word', async () => {
  const p = platform();
  const [tab, game] = await p.begin();
  const seen = [];
  game.on('save:waiting', () => seen.push(1));
  let busy = 1;
  tab.fail = () => (busy-- > 0 ? Object.assign(new Error('slow down'), { code: 'RATE_LIMITED', data: { retryAfter: 0.1 } }) : null);
  await game.turn.run(step);
  await game.save.checkpoint();
  assert.deepEqual(seen, []);
});

test('a row in the browser\'s record that names no call is not taken for one', () => {
  const storage = browser();
  const row = (task) => ({ at: Date.now(), page: 'p', task });
  storage.setItem('hg-live:g', JSON.stringify({ v: 1, game: 'g', rows: { a: row({ inFlight: { key: 'k' } }), b: row({ inFlight: null }), c: row(null), d: null, e: 7 } }));
  const save = { get: () => undefined, set: async () => {}, remove: async () => {}, keys: () => [] };
  const record = createLiveRecord(save, { game: 'g', limits: { maxValueBytes: 1e6 }, continues: () => true, storage });
  assert.deepEqual(Object.keys(record.rows()), ['a']);
});

// Two chats with a game each; the page is in the first one, whose last turn is saved or not.
async function twoChats(refused) {
  const p = platform({ id: 'A' });
  const [tab, game] = await p.begin();
  p.first = { ...p.transcript };
  const chats = new Map();
  const go = (id) => {
    chats.set(p.transcript.id, { ...p.transcript });
    Object.assign(p.transcript, chats.get(id) ?? { id, messages: [], contexts: [], revision: '1' });
    tab.f.emit('conversation:switch', { conversationId: id });
  };
  const missing = new Promise((resolve) => { game.on('save:missing', resolve); });
  go('B');
  await missing;
  game.save.startNew();
  game.dispatch('move', { by: 100 });
  await game.turn.run(step);
  await game.save.checkpoint();
  const other = await game.slots.saveAs();
  go('A');
  await until(() => game.state.value === 3, 'the first chat');
  if (refused) {
    let on = true;
    tab.fail = (k) => (on && k.startsWith('hg') ? full() : null);
    await game.turn.run(step);
    await until(() => game.save.failure(), 'the refusal');
    on = false;
    tab.travel = 30;
  }
  return { p, tab, game, go, other };
}

for (const refused of [false, true]) for (const [name, act] of [
  ['a new game', ({ game }) => game.slots.startNew()],
  ['another save', ({ game, other }) => game.slots.load(other)],
  ['a copy', ({ game }) => game.slots.saveAs()],
]) for (const after of [0, 1, 3, 10, 'later']) {
  if (after === 'later' && !refused) continue;
  test(`the player asks for ${name} and goes to another chat at once (${refused ? 'the last turn is not saved' : 'all saved'}, ${after}): that chat's game stays`, async () => {
    const page = await twoChats(refused);
    const { p, tab, game, go } = page;
    const before = p.keys();
    const asked = codeOf(act(page));
    if (after === 'later') await sleep(15); else for (let i = 0; i < after; i++) await null;
    go('B');
    const code = await asked;
    await sleep(150);
    assert.ok([null, 'not_ready', ...(name === 'a copy' ? ['save_unavailable'] : [])].includes(code), code);
    assert.deepEqual([game.state.value, p.saved('hg-s1'), game.locked], [103, 103, null]);
    if (name === 'a copy' && code) assert.deepEqual(p.keys(), before);
    tab.close();
  });
}

// Known, the same in 1.9.6: at 50 and 70 ms the chat is changed between the write of the game asked
// for and the end of the replaced one's journal, and what is dropped then is the opened chat's: the
// call on its way there is no longer known. Keeping it instead brought the replaced game back when
// the player returned at once, which 1.9.6 does not do.
for (const [name, act] of [['a new game', ({ game }) => game.slots.startNew()], ['another save', ({ game, other }) => game.slots.load(other)]])
  for (const after of [5, 30, 50, 70, 90, 120, 160]) test(`${[50, 70, 90].includes(after) ? 'known: ' : ''}the player asks for ${name} and goes to a chat with a call on its way while it is written (${after} ms): that call is ${[50, 70, 90].includes(after) ? 'not' : 'still'} known there`, async () => {
    const { p, tab: old, game: before, go: leave, other } = await twoChats(false);
    leave('B');
    await until(() => before.state.value === 103, 'the second chat');
    const { call } = await p.running(old, before);
    const B = { ...p.transcript };
    old.close();
    const A = { id: 'A', messages: [], contexts: p.first.contexts, revision: '1' };
    Object.assign(p.transcript, A);
    const tab = p.open();
    const game = await p.play(tab);
    assert.equal(game.state.value, 3);
    const go = () => { Object.assign(p.transcript, B); tab.f.emit('conversation:switch', { conversationId: 'B' }); };
    tab.travel = 40;
    const page = { game, other };
    const asked = codeOf(act(page));
    await sleep(after);
    go('B');
    await asked;
    await sleep(200);
    const known = decodeSlot(p.disk.get('hg-s1')).body.keys['hg-pending']?.inFlight?.key ?? null;
    if ([50, 70, 90].includes(after)) {
      // On a busy machine the write may be over before the page turns: the call is known then.
      assert.ok(known === null || known === call.opts.idempotencyKey, String(known));
      assert.deepEqual([game.state.value, game.locked], [103, null]);
      tab.close();
      return;
    }
    assert.equal(known, call.opts.idempotencyKey);
    call.settle(7);
    if (game.turn.pending()) await game.turn.resume({ manual: true });
    assert.deepEqual([game.state.value, game.locked], [110, null]);
    tab.close();
  });

test('the player goes to another chat while a game is being imported: that chat keeps its own', async () => {
  const { tab, p, game, go } = await twoChats(false);
  const text = game.save.export();
  const { digest } = crypto.subtle;
  let first = true;
  crypto.subtle.digest = async function (...args) { if (first) { first = false; go('B'); await until(() => game.state.value === 103, 'the other chat'); } return digest.apply(crypto.subtle, args); };
  try { assert.equal(await game.save.import(text), false); } finally { delete crypto.subtle.digest; }
  await sleep(100);
  assert.deepEqual([game.state.value, p.saved('hg-s1')], [103, 103]);
  tab.close();
});

test('the save of a finished turn waits for the limit until it gives up: the turn counts, says it is not saved, and is saved later', async (t) => {
  const p = platform();
  const [tab, game] = await p.begin();
  const now = Date.now;
  let skew = 0, busy = true, tries = 0;
  t.mock.method(Date, 'now', () => now() + skew);
  const { set } = tab.sdk.save;
  tab.sdk.save.set = (key, value) => {
    if (busy && key === 'hg-s0' && decodeSlot(value).body.keys['hg-pending']?.completed) {
      if (++tries >= 2) skew = 66_000;
      return Promise.reject(Object.assign(new Error('save rate limit'), { code: 'RATE_LIMITED', data: { retryAfter: 0.005 } }));
    }
    return set(key, value);
  };
  assert.deepEqual(rows(await game.turn.run(step, { maxCharge: 50 })), [applied]);
  assert.deepEqual([game.state.value, game.turn.pending(), game.save.failure()?.code], [6, null, 'RATE_LIMITED']);
  busy = false;
  assert.deepEqual(rows(await game.turn.run(step)), [applied]);
  await game.save.checkpoint();
  assert.deepEqual([game.state.value, p.sends, game.save.failure(), p.saved()], [9, 3, null, 9]);
});

test('several short waits of one write add up: it is told once they pass two seconds', async () => {
  const p = platform();
  const [tab, game] = await p.begin();
  const seen = [];
  for (const type of ['save:waiting', 'save:caught-up']) game.on(type, () => seen.push(type));
  let busy = 2;
  tab.fail = (key) => (key === 'hg-s0' && busy-- > 0 ? Object.assign(new Error('slow down'), { code: 'RATE_LIMITED', data: { retryAfter: 1 } }) : null);
  await game.save.checkpoint();
  assert.deepEqual(seen, ['save:waiting', 'save:caught-up']);
});

test('one write that waits for the limit here and then at the platform\'s word adds both up', async () => {
  const p = platform();
  const tab = p.open();
  const { now } = Date;
  const base = now();
  let from = 0;
  Date.now = () => base + (from ? 58_950 + now() - from : 0);
  try {
    const game = await p.play(tab, undefined, { slots: false });
    game.save.startNew();
    const seen = [];
    for (const type of ['save:waiting', 'save:caught-up']) game.on(type, () => seen.push(type));
    for (let i = 0; i < 10; i++) assert.equal((await game.save.checkpoint()).ok, true);
    let busy = 1;
    tab.fail = () => (busy-- > 0 ? Object.assign(new Error('slow down'), { code: 'RATE_LIMITED', data: { retryAfter: 1.1 } }) : null);
    from = now();
    assert.equal((await game.save.checkpoint()).ok, true);
    assert.deepEqual(seen, ['save:waiting', 'save:caught-up']);
  } finally { Date.now = now; tab.close(); }
});

test('the player leaves a chat whose last turn waits for the limit: it is written once, and the chat opened is not held up', async () => {
  const { p, tab, game, go } = await twoChats(false);
  const { now } = Date;
  const { set } = tab.sdk.save;
  let offset = 0, refusals = 0, leaving = false, left = 0;
  Date.now = () => now() + offset;
  try {
    tab.sdk.save.set = (key, value) => {
      if (key === 'hg-s0' && decodeSlot(value).body.keys['hg-pending']?.completed) {
        const slow = (retryAfter) => { throw Object.assign(new Error('slow down'), { code: 'RATE_LIMITED', data: { retryAfter } }); };
        // The wait of the turn's own save runs out: it is refused, and saved again on leaving.
        if (!leaving) { if (++refusals >= 2) offset = 66_000; slow(0.005); }
        if (++left === 2) slow(0.6);
      }
      return set(key, value);
    };
    await game.turn.run(step, { maxCharge: 50 });
    leaving = true;
    go('B');
    await sleep(150);
    assert.deepEqual([left, game.state.value, game.dispatch('move', { by: 1 }).ok], [1, 103, true]);
    assert.equal(p.sends, 3);
  } finally { Date.now = now; tab.close(); }
});
