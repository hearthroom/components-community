// A page that goes away in the very moment a paid call leaves it. The call reaches the server and
// is charged; the write of hg-live, which leaves with it, does not arrive (2026-12-23: a reload
// right then left a game locked as "newer progress" for good, whatever the player did).
import assert from 'node:assert/strict';
import test from 'node:test';
import { definition } from '../conformance/fixture.mjs';
import { createGame } from '../src/index.mjs';
import { createLiveRecord } from '../src/live-record.mjs';
import { channelDefinition } from './support/channel-game.mjs';
import { browser, die, offline, platform, rows, sleep, step } from './support/tabs.mjs';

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
  assert.equal(storage.kept.size, 1);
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
  void a.drop('chat', row('a1'));
  assert.deepEqual([Object.keys(a.rows()), Object.keys(open().rows())], [[], ['other chat']]);
  assert.equal(open().keep('old chat', { ...row('c1'), at: Date.now() - 25 * 60 * 60_000 }), true);
  assert.equal(b.keep('other chat', row('b1')), true);
  assert.deepEqual(Object.keys(open().rows()), ['other chat'], 'a day later nobody takes it up');
  // No room left: the step before it is not left standing for this one.
  storage.setItem = (key, value) => { if (value.includes('b2') || value.length > 40) throw new Error('QuotaExceededError'); storage.kept.set(key, value); };
  assert.equal(b.keep('other chat', row('b2')), false);
  assert.deepEqual([Object.keys(b.rows()), storage.kept.size], [[], 0]);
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
    assert.deepEqual([cut.p.saved(), cut.p.disk.has('hg-live'), cut.storage.kept.size], [20, false, 1]);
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
    assert.deepEqual([cut.p.saved(), cut.p.disk.has('hg-live'), cut.storage.kept.size], [9, false, 1]);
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
  test(`${kind}, ${where}: locked as before, nothing is sent again and the save is left alone`, async (t) => {
    const cut = await cutOff({ def: define(), storage });
    later(t, 61_000);
    const [, game] = await reopen(cut);
    turnTo(game);
    assert.deepEqual(rows(await game.turn.run(step)), locked);
    await game.save.checkpoint();
    assert.deepEqual([cut.p.saved(), cut.p.ops.size], [3, cut.sends]);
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
    assert.equal(storage.kept.size, 1, 'the record left behind');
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
