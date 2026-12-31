// A page that goes away in the very moment a paid call leaves it. The call reaches the server and
// is charged; the write of hg-live, which leaves with it, does not arrive (2026-12-23: a reload
// right then left a game locked as "newer progress" for good, whatever the player did).
import assert from 'node:assert/strict';
import test from 'node:test';
import { definition } from '../conformance/fixture.mjs';
import { createGame } from '../src/index.mjs';
import { createLiveRecord } from '../src/live-record.mjs';
import { decodeSlot, expandValue } from '../src/slot-codec.mjs';
import { channelDefinition } from './support/channel-game.mjs';
import { browser, die, offline, platform, rows, sleep, step, storeError, until } from './support/tabs.mjs';

const applied = [['applied', null, 2]];
const locked = [['unknown', 'newer_progress', null]];
const three = [...step, ...step, ...step];
const kinds = { commands: definition, 'state only': channelDefinition };
const turnTo = (game) => game.dispatch('move', { by: 1 }, { source: 'system' }).ok;

/** A later moment: the clock of every page is moved on. */
function later(t, ms) {
  const { now } = Date;
  const from = now();
  Date.now = () => now() + ms;
  t.after(() => { Date.now = now; });
  return from;
}

/** A game at 3, saved and (reopened) loaded by a fresh page, whose next turn is cut off: its call
 * number `at` arrives, the record of that call does not, and the page is gone. */
async function cutOff({ def = definition(), plan = step, at = 1, reopened = true, storage = null, settle = true } = {}) {
  const p = platform();
  let [tab, game] = await p.begin(def, { storage });
  if (reopened) { tab.close(); tab = p.open(); game = await p.play(tab, def, { storage }); }
  assert.ok(turnTo(game));
  const { run } = tab.sdk.context;
  const { set } = tab.sdk.save;
  let sent = 0;
  let gone = false;
  tab.sdk.context.run = (...args) => {
    sent += 1;
    if (gone) return new Promise(() => {});
    if (sent < at) return run(...args);
    tab.hang = true;
    gone = true;
    void run(...args);
    return new Promise(() => {});
  };
  // The record of the call is made just before it: hold every record back until it is known whose it is.
  tab.sdk.save.set = async (key, value) => {
    if (key === 'hg-live') await sleep(5);
    if (gone) throw offline();
    return set(key, value);
  };
  void game.turn.run(plan).catch(() => {});
  for (let i = 0; i < 200 && !gone; i++) await sleep(5);
  assert.ok(gone, 'the call went out');
  await sleep(20);
  die(tab);
  tab.close();
  if (settle) p.last.settle(7);
  return { p, def, storage, sends: p.ops.size };
}

async function reopen({ p, def, storage }, options = {}) {
  const tab = p.open();
  return [tab, await p.play(tab, def, { storage, ...options })];
}

for (const [kind, define] of Object.entries(kinds)) for (const [plan, at] of [[step, 1], [three, 1], [three, 2], [three, 3]]) {
  for (const settle of [true, false]) {
    test(`same browser, ${kind}: call ${at} of ${plan.length} cut off, ${settle ? 'answered' : 'still running'}: the new page takes it up`, async () => {
      const cut = await cutOff({ def: define(), plan, at, settle, storage: browser() });
      const [, game] = await reopen(cut);
      assert.deepEqual([game.locked, Boolean(game.turn.pending())], [null, true]);
      const going = game.turn.resume({ manual: true });
      if (!settle) { await sleep(20); cut.p.last.settle(7); }
      assert.deepEqual(rows(await going)[at - 1], applied[0]);
      assert.deepEqual([game.locked, game.state.value, cut.p.ops.size], [null, 4 + 3 * (at - 1) + 7, cut.sends]);
      if (at < plan.length) await game.turn.run(plan.slice(at));
      assert.deepEqual([game.locked, game.state.value], [null, 4 + 7 + 3 * (plan.length - 1)]);
      assert.equal(cut.p.ops.size, 1 + plan.length, 'each step was asked for once');
      await game.save.checkpoint();
      assert.equal(cut.storage.kept.size, 0, 'the record is gone once the turn is stored');
    });
  }
}

test('a chat switched away from and back takes the call up, on a page that stayed open or not', async () => {
  const cut = await cutOff({ storage: browser() });
  // Another chat of the card is played in the same browser meanwhile.
  const other = platform({ disk: cut.p.disk, id: 'another' });
  const tab = other.open();
  const there = await other.play(tab, cut.def, { storage: cut.storage });
  there.save.startNew();
  assert.deepEqual(rows(await there.turn.run(step)), applied);
  await there.save.checkpoint();
  tab.close();
  const [, game] = await reopen(cut);
  assert.deepEqual(rows(await game.turn.resume({ manual: true })), applied);
  assert.deepEqual([game.locked, game.state.value, cut.p.ops.size], [null, 11, cut.sends]);
});

test('the record is kept in the browser while hg-live cannot be written, and is gone with the turn', async () => {
  const p = platform();
  const storage = browser();
  const [tab, game] = await p.begin(definition(), { storage });
  tab.fail = (key) => (key === 'hg-live' ? offline() : null);
  const { call, result } = await p.running(tab, game);
  assert.equal(storage.records(), 1);
  call.settle(7);
  assert.deepEqual(rows(await result), applied);
  await game.save.checkpoint();
  assert.equal(storage.kept.size, 0);
});

test('two tabs of one browser: each knows the records it opened with and its own, and removes no other', () => {
  const storage = browser();
  const save = { get: () => undefined, keys: () => [], set: async () => {}, remove: async () => {} };
  const open = () => createLiveRecord(save, { game: 'g', limits: { maxValueBytes: 1e6 }, continues: () => true, storage });
  const row = (key) => ({ page: key, on: null, task: { inFlight: { key } }, channel: null, at: Date.now() });
  const [a, b] = [open(), open()];
  assert.equal(a.keep('chat', row('a1')), true);
  assert.deepEqual([Object.keys(a.rows()), Object.keys(b.rows()), Object.keys(open().rows())], [['chat'], [], ['chat']]);
  assert.equal(b.keep('other chat', row('b1')), true);
  void b.drop('chat', b.rows().chat);
  void b.drop('chat', row('b0'));
  assert.deepEqual(Object.keys(open().rows()).sort(), ['chat', 'other chat']);
  const [kept] = Object.values(a.rows());
  void a.drop('chat', { ...kept, at: kept.at - 1 });
  assert.deepEqual(Object.keys(a.rows()), ['chat'], 'an earlier attempt under the same key is another record');
  void a.drop('chat', kept);
  assert.deepEqual([Object.keys(a.rows()), Object.keys(open().rows())], [[], ['other chat']]);
  assert.equal(open().keep('old chat', { ...row('c1'), at: Date.now() - 25 * 60 * 60_000 }), true);
  assert.equal(b.keep('other chat', row('b1')), true);
  assert.deepEqual(Object.keys(open().rows()), ['other chat'], 'a day later nobody takes it up');
  // No room left: the step before it is not left standing for this one.
  storage.setItem = (key, value) => { if (value.includes('b2') || value.length > 40) throw new Error('QuotaExceededError'); storage.kept.set(key, value); };
  assert.equal(b.keep('other chat', row('b2')), false);
  assert.deepEqual([Object.keys(b.rows()), storage.records()], [[], 0]);
});

test('played on elsewhere since: the record in this browser is not taken up', async () => {
  const cut = await cutOff({ storage: browser() });
  const phone = { ...cut, storage: browser() };
  phone.storage.setItem([...cut.storage.kept.keys()][0], [...cut.storage.kept.values()][0]);
  const [, there] = await reopen(phone);
  assert.deepEqual(rows(await there.turn.resume({ manual: true })), applied);
  await there.turn.run(step);
  await there.save.checkpoint();
  const [, here] = await reopen(cut);
  assert.deepEqual([here.turn.pending(), here.state.value], [there.turn.pending(), 14]);
  assert.deepEqual(rows(await here.turn.run(step)), applied);
  assert.deepEqual([here.state.value, cut.p.ops.size], [17, cut.sends + 2]);
});

for (const [kind, define] of Object.entries(kinds)) {
  test(`${kind}: played on elsewhere without another call, and hg-live is gone: the save counts, not the record left in this browser`, async () => {
    const cut = await cutOff({ def: define(), storage: browser() });
    const phone = { ...cut, storage: browser() };
    phone.storage.setItem([...cut.storage.kept.keys()][0], [...cut.storage.kept.values()][0]);
    const [, there] = await reopen(phone);
    assert.deepEqual(rows(await there.turn.resume({ manual: true })), applied);
    there.dispatch('move', { by: 9 });
    await there.save.checkpoint();
    assert.deepEqual([cut.p.saved(), cut.p.disk.has('hg-live'), cut.storage.records()], [20, false, 1]);
    const [, here] = await reopen(cut);
    assert.deepEqual([here.locked, Boolean(here.turn.pending()), here.state.value], [null, false, 20]);
    assert.deepEqual(rows(await here.turn.run(step)), applied);
    await here.save.checkpoint();
    assert.deepEqual([cut.p.saved(), cut.p.ops.size], [23, cut.sends + 1]);
  });
}

for (const [kind, define] of Object.entries(kinds)) {
  test(`${kind}: a new game was started in this chat on another device: the record left in this browser does not bring the old one back`, async () => {
    const cut = await cutOff({ def: define(), storage: browser() });
    const [phone, there] = await reopen({ ...cut, storage: null });
    await there.slots.startNew();
    there.dispatch('move', { by: 9 });
    await there.save.checkpoint();
    phone.close();
    assert.deepEqual([cut.p.saved(), cut.p.disk.has('hg-live'), cut.storage.records()], [9, false, 1]);
    const [, here] = await reopen(cut);
    assert.deepEqual([here.locked, Boolean(here.turn.pending()), here.state.value], [null, false, 9]);
    assert.deepEqual(rows(await here.turn.run(step)), applied);
    await here.save.checkpoint();
    assert.deepEqual([cut.p.saved(), cut.p.ops.size], [12, cut.sends + 1]);
  });
}

// Another device, a frame without storage, or a game locked before 1.9.5: there is no record.
for (const [kind, define] of Object.entries(kinds)) for (const [who, shared] of [['another device', () => null], ['another tab of this browser', browser]]) {
  test(`${kind}: a call ${who} made after this page opened is not this page's`, async (t) => {
    const def = define();
    const p = platform();
    const storage = shared();
    const [first] = await p.begin(def, { storage });
    first.close();
    later(t, 61_000);
    const [, here] = await reopen({ p, def, storage });
    await sleep(10);
    const [there, other] = await reopen({ p, def, storage });
    turnTo(other);
    assert.deepEqual(rows(await other.turn.run(step)), applied);
    turnTo(here);
    assert.deepEqual(rows(await here.turn.run(step)), locked);
    await here.save.checkpoint();
    await other.save.checkpoint();
    assert.deepEqual([p.saved(), p.ops.size], [7, 2]);
    there.close();
  });

  test(`${kind}: a save of this page leaves the record of ${who}'s call alone`, async () => {
    const def = define();
    const p = platform();
    const storage = shared();
    const [first] = await p.begin(def, { storage });
    first.close();
    const [, here] = await reopen({ p, def, storage });
    const [there, other] = await reopen({ p, def, storage });
    turnTo(other);
    const { call, result } = await p.running(there, other);
    const kept = storage?.kept.size;
    await here.save.checkpoint().catch(() => {});
    assert.ok(p.disk.has('hg-live'));
    assert.equal(storage?.kept.size, kept);
    call.settle(7);
    assert.deepEqual(rows(await result), applied);
    await other.save.checkpoint();
    assert.deepEqual([p.saved(), p.ops.size], [11, 2]);
  });
}

test('a page of another chat does not remove a record it cannot judge', async () => {
  const storage = browser();
  const p = platform();
  const q = platform({ disk: p.disk, id: 'another' });
  (await p.begin(undefined, { storage }))[0].close();
  (await q.begin(undefined, { storage }))[0].close();
  const there = await q.play(q.open(), undefined, { storage });
  // The save the record belongs to is newer than what the page of the other chat has seen.
  const [tab, game] = await reopen({ p, storage });
  game.dispatch('move', { by: 4 });
  await game.save.checkpoint();
  tab.fail = (key) => (key === 'hg-live' ? offline() : null);
  const { call } = await p.running(tab, game);
  die(tab);
  tab.close();
  call.settle(7);
  await there.turn.run(step);
  await there.save.checkpoint();
  const [, next] = await reopen({ p, storage });
  assert.ok(next.turn.pending());
  assert.deepEqual(rows(await next.turn.resume({ manual: true })), applied);
  assert.equal(next.state.value, 14);
});

for (const [kind, define] of Object.entries(kinds)) for (const [where, storage] of [['a browser that keeps no data', null],
  ['a browser that refuses to keep data', { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } }]]) {
  test(`${kind}, ${where}: the stage record arrives before dispatch, even without a browser copy`, async (t) => {
    const cut = await cutOff({ def: define(), storage });
    later(t, 61_000);
    const [, game] = await reopen(cut);
    assert.equal(game.turn.pending()?.state, 'in-flight');
    await assert.rejects(game.turn.run(step), { code: 'not_ready', sent: false });
    assert.deepEqual(rows(await game.turn.resume({ manual: true })), applied);
    await game.save.checkpoint();
    assert.deepEqual([cut.p.saved(), cut.p.ops.size], [11, cut.sends]);
  });
}

for (const ahead of [15_000, 0, -15_000]) {
  test(`played on elsewhere, clock ${ahead / 1000} s apart: hg-live's record is taken up, not the one left in this browser`, async (t) => {
    const p = platform();
    const storage = browser();
    const { now } = Date;
    t.after(() => { Date.now = now; });
    const here = () => { Date.now = () => now() + ahead; };
    const there = () => { Date.now = now; };
    (await p.begin())[0].close();
    here();
    const a = p.open();
    const first = await p.running(a, await p.play(a, undefined, { storage }));
    a.fail = offline;
    a.close();
    first.call.settle(7);
    await first.result;
    there();
    const b = p.open();
    const phone = await p.play(b);
    assert.deepEqual(rows(await phone.turn.resume({ manual: true })), applied);
    await phone.save.checkpoint();
    const second = await p.running(b, phone);
    here();
    assert.equal(storage.records(), 1, 'the record left behind');
    const [, back] = await reopen({ p, storage });
    assert.ok(back.turn.pending());
    second.call.settle(9);
    await second.result;
    assert.deepEqual(rows(await back.turn.resume({ manual: true })), applied);
    assert.deepEqual([back.locked, back.state.value, p.ops.size], [null, 19, 3]);
  });
}

test('which record counts: the one that belongs to the save; of two, hg-live\'s, unless the browser\'s is of a later call of the same turns', () => {
  const rowOf = (page, execution, call, at) => ({ page, on: null, task: { execution, inFlight: { key: `hg:g:${execution}:${call}` } }, channel: null, at: Date.now() + at });
  const pick = (mine, theirs, over = []) => {
    const disk = { v: 1, game: 'g', rows: { chat: theirs } };
    const save = { get: () => disk, keys: () => ['hg-live'], set: async () => {}, remove: async () => {} };
    const record = createLiveRecord(save, { game: 'g', limits: { maxValueBytes: 1e6 }, continues: (_, row) => !over.includes(row.page), storage: browser() });
    record.keep('chat', mine);
    return record.rows().chat.page;
  };
  for (const at of [-9000, 9000]) {
    assert.equal(pick(rowOf('mine', 'x', '3:0:0', at), rowOf('theirs', 'y', '2:0:0', 0)), 'theirs');
    assert.equal(pick(rowOf('mine', 'x', '2:0:0', at), rowOf('theirs', 'y', '2:0:0', 0), ['theirs']), 'mine');
    assert.equal(pick(rowOf('mine', 'x', '2:1:0', at), rowOf('theirs', 'x', '2:0:0', 0), ['mine']), 'theirs');
    for (const [later, earlier] of [['2:1:0', '2:0:0'], ['10:0:0', '9:2:0'], ['2:0:1', '2:0:0'], ['2:0:0:r1', '2:0:1'], ['2:1:0:r1', '2:0:0:r1']]) {
      assert.equal(pick(rowOf('mine', 'x', later, at), rowOf('theirs', 'x', earlier, 0)), 'mine', `${later} after ${earlier}`);
      assert.equal(pick(rowOf('mine', 'x', earlier, at), rowOf('theirs', 'x', later, 0)), 'theirs', `${earlier} before ${later}`);
    }
  }
});

// The save before the call may still be on its way when the call goes out: the card does not wait
// for its own checkpoint, or the next step follows a turn at once. The page then takes that save
// down with the record of the call (2026-12-23, on the released werewolf card: 0.4 s for a write).
const TRAVEL = 40;
/** played: turns saved without waiting before the one that is cut off. first: nothing of this game
 * was saved before them. arrives: ms the page lives on once the call is out. */
async function cutOffWithSaves({ def = definition(), played = 1, first = false, arrives = 0, plan = step, storage = browser(), after = null, before = null, travel = TRAVEL } = {}) {
  const p = platform();
  let tab, game;
  if (first) { tab = p.open(); game = await p.play(tab, def, { storage }); game.save.startNew(); } else [tab, game] = await p.begin(def, { storage });
  await before?.(game, tab, p);
  tab.travel = travel;
  for (let i = 0; i < played; i++) {
    assert.deepEqual(rows(await game.turn.run(step)), applied);
    const at = p.sends;
    void game.save.checkpoint();
    await sleep(15 * (i + 1));
    assert.equal(p.sends, at);
  }
  const { value } = game.state;
  const onItsWay = () => JSON.stringify(p.disk.get('hg-s0')) !== JSON.stringify(tab.sdk.save.get('hg-s0'));
  // On a busy machine the write may not have begun yet; a slow one is still under way after this.
  if (travel > TRAVEL) await until(onItsWay, 'the save to be on its way');
  const known = structuredClone(tab.sdk.save.get('hg-s0'));
  const { run } = tab.sdk.context;
  let out = false;
  tab.sdk.context.run = (...args) => {
    if (out) return new Promise(() => {});
    tab.hang = true;
    out = true;
    void run(...args);
    return new Promise(() => {});
  };
  void game.turn.run(plan).catch(() => {});
  for (let i = 0; i < 400 && !out; i++) await sleep(5);
  assert.ok(out, 'the call went out');
  if (arrives) await sleep(arrives);
  const lost = JSON.stringify(p.disk.get('hg-s0')) !== JSON.stringify(known);
  die(tab);
  tab.close();
  await sleep(travel + 10);
  await after?.(p);
  p.last.settle(7);
  return { p, def, storage, sends: p.ops.size, value, lost };
}

for (const [kind, define] of Object.entries(kinds)) for (const [name, options] of Object.entries({
  'the save before it': {},
  'the first save of the game': { first: true },
  'two saves before it': { played: 2 },
})) test(`same browser, ${kind}: the call goes out, its record and ${name} do not arrive: the new page takes it up`, async () => {
  const cut = await cutOffWithSaves({ def: define(), travel: 1000, ...options });
  assert.ok(cut.lost, 'the save was still on its way');
  const [, game] = await reopen(cut);
  assert.deepEqual([game.locked, Boolean(game.turn.pending()), game.state.value], [null, true, cut.value]);
  assert.deepEqual(rows(await game.turn.resume({ manual: true })), applied);
  assert.deepEqual([game.locked, game.state.value, cut.p.ops.size], [null, cut.value + 7, cut.sends]);
  assert.deepEqual(rows(await game.turn.run(step)), applied);
  assert.equal((await game.save.checkpoint()).ok, true);
  const [, again] = await reopen(cut);
  assert.deepEqual([again.locked, again.state.value, cut.p.ops.size, cut.storage.records()], [null, cut.value + 10, cut.sends + 1, 0]);
});

// Kill the page before, between and after whole slot commits. No partial index can arrive.
for (const [kind, define] of Object.entries(kinds)) test(`same browser, ${kind}: zero, one or both checkpoints arrive before the page closes`, async () => {
  const states = new Set();
  for (const played of [1, 2]) for (let arrives = 0; arrives <= 6 * TRAVEL; arrives += TRAVEL / 2) {
    const cut = await cutOffWithSaves({ def: define(), played, arrives });
    const { header, body } = decodeSlot(cut.p.disk.get('hg-s0'));
    assert.equal(Object.keys(body.records).length, 1);
    assert.ok(body.records[body.keys['hg-meta'].entries.at(-1).slot]);
    states.add(cut.p.saved());
    const at = `${played} played, ${arrives} ms`;
    const [, game] = await reopen(cut);
    assert.deepEqual([game.locked, Boolean(game.turn.pending()), game.state.value], [null, true, cut.value], at);
    assert.deepEqual(rows(await game.turn.resume({ manual: true })), applied, at);
    assert.deepEqual(rows(await game.turn.run(step)), applied, at);
    assert.deepEqual([game.locked, game.state.value, cut.p.ops.size], [null, cut.value + 10, cut.sends + 1], at);
  }
  assert.deepEqual([...states].sort(), [3, 6, 9]);
});

test('the save before the call did not arrive and the game was played on elsewhere: the record is over', async () => {
  // Slow enough that the page is gone before its save arrives, on a busy machine too. Had it arrived, the
  // slot would hold the unsettled turn, and starting over would rightly be refused (slot_busy).
  const cut = await cutOffWithSaves({ travel: 1000, after: async (p) => {
    p.last.settle(7);
    // Another device finds the older save, starts over from there and saves.
    const phone = await p.play(p.open());
    await phone.slots.startNew();
    assert.deepEqual(rows(await phone.turn.run(step)), applied);
    assert.equal((await phone.save.checkpoint()).ok, true);
  } });
  assert.ok(cut.lost, 'the save was still on its way');
  const stored = structuredClone(cut.p.disk.get('hg-s0'));
  const [, game] = await reopen(cut);
  assert.deepEqual([game.locked, game.turn.pending(), game.state.value], [null, null, 3]);
  assert.deepEqual(cut.p.disk.get('hg-s0'), stored);
});

test('a save the page was told had failed arrived all the same: the record still belongs to it', async () => {
  const cut = await cutOffWithSaves({ before: async (game, tab) => {
    const { set } = tab.sdk.save;
    let lie = true;
    tab.sdk.save.set = async (key, value) => {
      await set(key, value);
      if (lie && key === 'hg-s0') { lie = false; throw offline(); }
    };
    await game.save.checkpoint();
  } });
  const [, game] = await reopen(cut);
  assert.deepEqual([game.locked, Boolean(game.turn.pending())], [null, true]);
  assert.deepEqual(rows(await game.turn.resume({ manual: true })), applied);
  assert.deepEqual([game.locked, game.state.value], [null, cut.value + 7]);
});

test('the last save before the call was refused and arrived all the same: the record still belongs to it', async () => {
  const p = platform();
  const storage = browser();
  const [tab, game] = await p.begin(definition(), { storage });
  await game.save.checkpoint();
  // The page is told every write fails, and goes on reading the save before.
  const { set } = tab.sdk.save;
  let refused = 0;
  tab.sdk.save.set = async (key, value) => {
    if (key !== 'hg-s0') return set(key, value);
    refused += 1;
    p.disk.set(key, structuredClone(value));
    throw offline();
  };
  const at = game.state.value;
  await game.save.checkpoint('again');
  assert.ok(refused, 'a write was refused');
  const kept = tab.sdk.save.get('hg-s0');
  assert.notDeepEqual(p.disk.get('hg-s0'), kept);
  const { call } = await p.running(tab, game);
  die(tab);
  call.settle(7);
  const [, next] = await reopen({ p, def: definition(), storage });
  assert.deepEqual([next.locked, Boolean(next.turn.pending()), next.state.value], [null, true, at]);
});

test('a record names no other saves once they have arrived', async () => {
  const p = platform();
  const storage = browser();
  const [tab, game] = await p.begin(definition(), { storage });
  for (let i = 0; i < 3; i++) { await game.turn.run(step); assert.equal((await game.save.checkpoint()).ok, true); }
  const { call, result } = await p.running(tab, game);
  const row = Object.values(expandValue(JSON.parse([...storage.kept.values()][0])).rows)[0];
  assert.deepEqual([typeof row.on, 'before' in row], ['string', false]);
  call.settle(3);
  await result;
});

test('a record whose list of saves is damaged is not used, and the game opens', async () => {
  for (const before of [{}, 'x', 7]) {
    const cut = await cutOffWithSaves({ travel: 1000 });
    const key = [...cut.storage.kept.keys()][0];
    const value = expandValue(JSON.parse(cut.storage.kept.get(key)));
    for (const row of Object.values(value.rows)) row.before = before;
    cut.storage.setItem(key, JSON.stringify(value));
    const [, game] = await reopen(cut);
    assert.equal(game.state.value, 3);
  }
});

// The page stays open. The card does not wait for its checkpoint, the store is slow, and the next
// answer is there first (2026-12-23): the checkpoint is then of the game as it was, no more.
for (const [kind, define] of Object.entries(kinds)) for (const takes of [0, 20, 60]) {
  test(`${kind}: answers that take ${takes} ms come in while checkpoints are still being written: the page does not lock itself`, async () => {
    for (const gap of [0, 5, 15, 30, 60]) {
      const p = platform();
      const [tab, game] = await p.begin(define(), { storage: browser() });
      tab.travel = TRAVEL;
      const { run } = tab.sdk.context;
      tab.sdk.context.run = async (...args) => { const out = run(...args); await sleep(takes); return out; };
      const saved = [];
      for (let i = 0; i < 4; i++) {
        assert.deepEqual(rows(await game.turn.run(step)), applied, `gap ${gap}, turn ${i}`);
        saved.push(game.save.checkpoint());
        await sleep(gap);
      }
      assert.equal((await saved.at(-1)).ok, true, 'the last one holds the game as it is');
      assert.deepEqual([game.locked, game.state.value, p.saved(), p.ops.size], [null, 15, 15, 5]);
      die(tab);
      const c = await p.play(p.open(), define());
      assert.deepEqual([c.locked, c.turn.pending(), c.state.value], [null, null, 15]);
    }
  });
}

// After a turn left alone for two seconds the slot also holds its journal, which the checkpoint clears last.
for (const [kind, define] of Object.entries(kinds)) test(`${kind}: the next answer comes in while a checkpoint clears the journal of the turn before: no lock`, async () => {
  await Promise.all([20, 60, 100, 140, 180, 220, 260, 300, 340].map(async (takes) => {
    const p = platform();
    const [tab, game] = await p.begin(define(), { storage: browser() });
    assert.deepEqual(rows(await game.turn.run(step)), applied);
    await until(() => decodeSlot(p.disk.get('hg-s0')).body.keys['hg-pending'], 'the journal to be written');
    tab.travel = 100;
    const { run } = tab.sdk.context;
    tab.sdk.context.run = async (...args) => { const out = run(...args); await sleep(takes); return out; };
    const saved = game.save.checkpoint();
    assert.deepEqual(rows(await game.turn.run(step)), applied, `${takes} ms`);
    await saved;
    assert.deepEqual([game.locked, game.state.value], [null, 9], `${takes} ms`);
    assert.equal((await game.save.checkpoint()).ok, true, `${takes} ms`);
    assert.equal(p.saved(), 9);
  }));
});

// The real card at daybreak (2026-12-23): the last write of the checkpoint removes the journal of the turn
// before. That says nothing about the call made meanwhile, whose record is all there is of it.
for (const [kind, define] of Object.entries(kinds)) for (const maxCharge of [undefined, 50]) {
  test(`${kind}${maxCharge ? ', with a charge limit' : ''}: a checkpoint clears the journal of the turn before while the next call runs: the call can still be taken up`, async () => {
    await Promise.all([0, 60, 120, 180, 240, 300, 360, 420, 480, 600, 900].map(async (at) => {
      const p = platform();
      const storage = browser();
      const def = define();
      const [tab, game] = await p.begin(def, { storage });
      assert.deepEqual(rows(await game.turn.run(step)), applied);
      await until(() => decodeSlot(p.disk.get('hg-s0')).body.keys['hg-pending'], 'the journal to be written');
      tab.travel = 100;
      void game.save.checkpoint();
      const { call } = await p.running(tab, game, maxCharge ? { maxCharge } : undefined);
      await sleep(at);
      die(tab);
      tab.close();
      await sleep(110);
      call.settle(7);
      const [, next] = await reopen({ p, def, storage });
      assert.deepEqual([next.locked, Boolean(next.turn.pending()), next.state.value], [null, true, 6], `gone ${at} ms after the call`);
      assert.deepEqual(rows(await next.turn.resume({ manual: true })), applied);
      assert.deepEqual([next.locked, next.state.value, p.ops.size], [null, 13, 3]);
    }));
  });
}

// Known, as in 1.9.5 (AGENTS.md): the cancelled call's record has taken the place of the turn before.
test('known limitation: a call cancelled as it leaves takes the turn before it along when the page is gone before the next save', async () => {
  const p = platform();
  const storage = browser();
  const def = definition();
  const [tab, game] = await p.begin(def, { storage });
  tab.travel = 1000; // far longer than the page has left
  assert.deepEqual(rows(await game.turn.run(step)), applied);
  await sleep(50);
  tab.sdk.context.run = (_context, _vars, { signal }) => new Promise((_, reject) => {
    const stop = () => reject(Object.assign(new Error('stopped'), { name: 'AbortError', code: 'ABORTED' }));
    if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop);
  });
  const { setItem } = storage;
  storage.setItem = (...row) => { setItem(...row); storage.setItem = setItem; void game.turn.cancel().catch(() => {}); };
  await game.turn.run(step).catch(() => {});
  await sleep(30);
  die(tab);
  tab.close();
  await sleep(1100);
  const [, next] = await reopen({ p, def, storage });
  assert.deepEqual([next.locked, next.turn.pending(), next.state.value], [null, null, 3], 'the turn that made it 6 is gone');
  assert.deepEqual(rows(await next.turn.run(step)), locked);
});

for (const [kind, define] of Object.entries(kinds)) {
  test(`${kind}: checkpoints asked for before a chat's first call and written after its answer do not lock the page`, async () => {
    const p = platform();
    const def = define();
    const tab = p.open();
    tab.travel = 100;
    const game = await p.play(tab, def, { storage: browser() });
    game.save.startNew();
    void game.save.checkpoint();
    void game.save.checkpoint();
    const { call, result } = await p.running(tab, game);
    await sleep(500);
    call.settle(5);
    assert.deepEqual(rows(await result), applied);
    await sleep(2500);
    assert.deepEqual([game.locked, p.ops.size], [null, 1]);
    const [, next] = await reopen({ p, def });
    assert.deepEqual([next.locked, next.turn.pending(), next.state.value], [null, null, 5]);
  });

  test(`${kind}: a refused turn is sent again while a checkpoint is being written: the call can be taken up`, async () => {
    await Promise.all([100, 600, 1500].map(async (at) => {
      const p = platform();
      const storage = browser();
      const def = define();
      const [tab, game] = await p.begin(def, { storage });
      const { run } = tab.sdk.context;
      tab.sdk.context.run = async () => { throw storeError('INSUFFICIENT', 'no credits'); };
      await game.turn.run(step).catch(() => {});
      tab.sdk.context.run = run;
      tab.travel = 100;
      tab.hang = true;
      void game.save.checkpoint();
      void game.turn.retry().catch(() => {});
      await until(() => p.ops.size === 2, 'the call to be sent');
      await sleep(at);
      die(tab);
      tab.close();
      await sleep(110);
      p.last.settle(7);
      const [, next] = await reopen({ p, def, storage });
      assert.deepEqual([next.locked, Boolean(next.turn.pending())], [null, true], `gone ${at} ms after the call`);
      assert.deepEqual(rows(await next.turn.resume({ manual: true })), applied);
      assert.deepEqual([next.locked, next.state.value, p.ops.size], [null, 10, 2]);
    }));
  });

  test(`${kind}: refused twice, then sent again while a checkpoint is being written: the call can be taken up`, async () => {
    await Promise.all([300, 600, 1500].map(async (at) => {
      const p = platform();
      const storage = browser();
      const def = define();
      const [tab, game] = await p.begin(def, { storage });
      const { run } = tab.sdk.context;
      tab.sdk.context.run = async () => { throw storeError('INSUFFICIENT', 'no credits'); };
      await game.turn.run(step).catch(() => {});
      await game.turn.retry().catch(() => {});
      tab.sdk.context.run = run;
      tab.travel = 100;
      tab.hang = true;
      void game.save.checkpoint();
      void game.turn.retry().catch(() => {});
      await until(() => p.ops.size === 2, 'the call to be sent');
      await sleep(at);
      die(tab);
      tab.close();
      await sleep(110);
      p.last.settle(7);
      const [, next] = await reopen({ p, def, storage });
      assert.deepEqual([next.locked, Boolean(next.turn.pending())], [null, true], `gone ${at} ms after the call`);
      assert.deepEqual(rows(await next.turn.resume({ manual: true })), applied);
      assert.deepEqual([next.locked, next.state.value, p.ops.size], [null, 10, 2]);
    }));
  });

  // Both attempts have the same key: what ends the record of the one before must not end this one's.
  for (const [name, refuse] of [
    ['while the checkpoint made after the second refusal is still being written', null],
    ['and hg-live does not take its record', 'hg-live'],
  ]) test(`${kind}: refused twice, then sent again ${name}: the call can be taken up`, async () => {
    const p = platform();
    const storage = browser();
    const def = define();
    const [tab, game] = await p.begin(def, { storage });
    const { run } = tab.sdk.context;
    tab.sdk.context.run = async () => { throw storeError('INSUFFICIENT', 'no credits'); };
    tab.travel = 500;
    await game.turn.run(step).catch(() => {});
    await game.turn.retry().catch(() => {});
    if (!refuse) {
      await sleep(150);
      void game.save.checkpoint();
      await sleep(450);
    } else tab.fail = (key) => (key === refuse ? offline() : null);
    tab.sdk.context.run = run;
    tab.hang = true;
    void game.turn.retry().catch(() => {});
    await until(() => p.ops.size === 2, 'the call to be sent');
    await sleep(1500);
    die(tab);
    tab.close();
    await sleep(510);
    p.last.settle(7);
    const [, next] = await reopen({ p, def, storage });
    assert.deepEqual([next.locked, Boolean(next.turn.pending())], [null, true]);
    assert.deepEqual(rows(await next.turn.resume({ manual: true })), applied);
    assert.deepEqual([next.locked, next.state.value, p.ops.size], [null, 10, 2]);
  });

  test(`${kind}: the same in a new chat opened on a page that has played another one`, async () => {
    const p = platform();
    const def = define();
    const [tab, game] = await p.begin(def, { storage: browser() });
    await game.save.checkpoint();
    tab.travel = 100;
    Object.assign(p.transcript, { id: 'chat-b', messages: [], contexts: [], revision: '1' });
    tab.f.emit('conversation:switch', { conversationId: 'chat-b' });
    await sleep(300);
    game.save.startNew();
    void game.save.checkpoint();
    void game.save.checkpoint();
    const { call, result } = await p.running(tab, game);
    await sleep(1000);
    call.settle(7);
    assert.deepEqual(rows(await result), applied);
    assert.deepEqual([game.locked, game.state.value], [null, 7]);
  });

  test(`${kind}: the first call of a new game is taken up, not the last turn of the game before`, async () => {
    const p = platform();
    const storage = browser();
    const def = define();
    const tab = p.open();
    tab.travel = 200;
    const game = await p.play(tab, def, { storage });
    game.save.startNew();
    const before = await p.running(tab, game);
    await sleep(300);
    before.call.settle(5);
    assert.deepEqual(rows(await before.result), applied);
    await game.slots.startNew();
    const { call } = await p.running(tab, game);
    die(tab);
    tab.close();
    await sleep(210);
    call.settle(7);
    const [, next] = await reopen({ p, def, storage });
    assert.deepEqual([next.locked, next.state.value, Boolean(next.turn.pending())], [null, 0, true]);
    assert.deepEqual(rows(await next.turn.resume({ manual: true })), applied);
    assert.deepEqual([next.locked, next.state.value, p.ops.size], [null, 7, 2]);
  });

  for (const how of ['startNew', 'load']) {
    test(`${kind}: a turn right after slots.${how}() that nobody waited for does not lock the page`, async () => {
      const p = platform();
      const def = define();
      const [tab, game] = await p.begin(def, { storage: browser() });
      const copy = await game.slots.saveAs();
      assert.deepEqual(rows(await game.turn.run(step)), applied);
      await until(() => decodeSlot(p.disk.get('hg-s0')).body.keys['hg-pending'], 'the journal to be written');
      tab.travel = 100;
      const replaced = how === 'load' ? game.slots.load(copy) : game.slots.startNew();
      await until(() => game.state.value === (how === 'load' ? 3 : 0), 'the other game');
      const { call, result } = await p.running(tab, game);
      call.settle(7);
      assert.deepEqual(rows(await result), applied);
      await replaced;
      await sleep(2500);
      const value = how === 'load' ? 10 : 7;
      assert.deepEqual([game.locked, game.state.value], [null, value]);
      const [, next] = await reopen({ p, def });
      assert.deepEqual([next.locked, next.turn.pending(), next.state.value], [null, null, value]);
    });
  }
}

test('another device plays on in a chat this page has just opened after another one: this page does lock', async () => {
  const p = platform();
  const [tab, game] = await p.begin(definition(), { storage: browser() });
  for (let i = 0; i < 3; i++) await game.turn.run(step);
  await game.save.checkpoint();
  Object.assign(p.transcript, { id: 'chat-b', messages: [], contexts: [], revision: '1' });
  tab.f.emit('conversation:switch', { conversationId: 'chat-b' });
  await sleep(200);
  game.save.startNew();
  tab.travel = 100;
  const phone = await p.play(p.open());
  phone.save.startNew();
  void game.save.checkpoint();
  // Once the first is being written, or the two would be one write from before the phone's.
  await sleep(10);
  const second = game.save.checkpoint();
  await phone.turn.run(step);
  await phone.save.checkpoint();
  assert.equal((await second).ok, false);
  assert.equal(game.locked, 'newer_progress');
});

test('without slots: a checkpoint that would lose what another chat has paid for locks, it is not dropped in silence', async () => {
  const p = platform();
  const [tab, game] = await p.begin(definition(), { slots: false, storage: browser() });
  const chatA = { ...p.transcript };
  const show = async (chat) => {
    Object.assign(p.transcript, chat);
    tab.f.emit('conversation:switch', { conversationId: chat.id });
    await sleep(100);
  };
  await show({ id: 'chat-b', messages: [], contexts: [], revision: '1' });
  game.save.startNew();
  tab.fail = offline;
  await game.turn.run(step).catch(() => {});
  await show(chatA);
  tab.fail = null;
  await sleep(200);
  assert.equal(turnTo(game), true);
  assert.equal((await game.save.checkpoint()).ok, false);
  assert.equal(game.locked, 'newer_progress');
});

test('the journal of a call with a charge limit is not cleared by a checkpoint that was being written when it was sent', async () => {
  // The removal of the old journal waits behind the new one, which is the only record of its call.
  await Promise.all([0, 60, 120, 150, 180, 240].map(async (wait) => {
    const p = platform();
    const storage = browser();
    const def = definition();
    const [tab, game] = await p.begin(def, { storage });
    assert.deepEqual(rows(await game.turn.run(step)), applied);
    await until(() => decodeSlot(p.disk.get('hg-s0')).body.keys['hg-pending'], 'the journal to be written');
    tab.travel = 100;
    void game.save.checkpoint();
    await sleep(wait);
    const { call } = await p.running(tab, game, { maxCharge: 50 });
    await sleep(500);
    die(tab);
    tab.close();
    await sleep(110);
    call.settle(7);
    const [, next] = await reopen({ p, def, storage });
    assert.deepEqual([next.locked, Boolean(next.turn.pending())], [null, true], `sent ${wait} ms after the checkpoint`);
    assert.deepEqual(rows(await next.turn.resume({ manual: true })), applied);
    assert.deepEqual([next.locked, next.state.value, p.ops.size], [null, 13, 3]);
  }));
});

test('a checkpoint still being written while another device has played on: this page does lock', async () => {
  const p = platform();
  const [tab, game] = await p.begin();
  tab.travel = TRAVEL;
  const phone = await p.play(p.open());
  await phone.turn.run(step);
  await phone.save.checkpoint();
  tab.travel = TRAVEL;
  assert.equal((await game.save.checkpoint()).ok, false);
  assert.equal(game.locked, 'newer_progress');
});

test('a paid call begun while the very first slot is in flight survives its arrival', async () => {
  const cut = await cutOffWithSaves({ first: true, travel: 150, arrives: 400 });
  assert.equal(cut.lost, false);
  const [, game] = await reopen(cut);
  assert.deepEqual([game.locked, Boolean(game.turn.pending()), game.state.value], [null, true, cut.value]);
  assert.deepEqual(rows(await game.turn.resume({ manual: true })), applied);
  assert.deepEqual([game.locked, game.state.value, cut.p.ops.size], [null, cut.value + 7, cut.sends]);
});
