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

const adopted = [['stopped', 'progress_adopted', 0]];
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

// Another device, a frame without storage, or a game locked before 1.9.5: there is no record.
for (const [kind, define] of Object.entries(kinds)) for (const reopened of [true, false]) {
  test(`no record, ${kind}, sent by ${reopened ? 'a page just opened' : 'the page that saved'}: the answer is taken from the platform`, async (t) => {
    const cut = await cutOff({ def: define(), reopened });
    later(t, 61_000);
    const [, game] = await reopen(cut);
    assert.ok(turnTo(game));
    assert.deepEqual(rows(await game.turn.run(step)), adopted);
    assert.deepEqual([game.locked, game.state.value, cut.p.ops.size], [null, 11, cut.sends]);
    assert.deepEqual(rows(await game.turn.run(step)), applied);
    await game.save.checkpoint();
    assert.deepEqual([game.state.value, cut.p.saved(), cut.p.ops.size], [14, 14, cut.sends + 1]);
  });
}

test('no record, state only: three answers of one plan are taken over in order', async (t) => {
  const def = channelDefinition();
  const p = platform();
  let [tab, game] = await p.begin(def);
  tab.close();
  tab = p.open();
  game = await p.play(tab, def);
  turnTo(game);
  tab.fail = offline;
  await game.turn.run(three).catch(() => {});
  tab.close();
  assert.equal(p.ops.size, 4);
  later(t, 61_000);
  const [, next] = await reopen({ p, def });
  turnTo(next);
  assert.deepEqual(rows(await next.turn.run(step)), adopted);
  assert.deepEqual([next.locked, next.state.value, p.ops.size], [null, 13, 4]);
});

// What the lock is for: somebody else is playing. Their calls are not taken for this page's own.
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

  test(`${kind}: ${who} plays on while the player decides: its progress is not written over`, async (t) => {
    const cut = await cutOff({ def: define() });
    later(t, 61_000);
    cut.storage = shared();
    const [, here] = await reopen(cut);
    assert.ok(here.dispatch('move', { by: 2 }).ok);
    const [, there] = await reopen(cut);
    turnTo(there);
    assert.deepEqual(rows(await there.turn.run(step)), adopted);
    assert.deepEqual(rows(await there.turn.run(step)), applied);
    await there.save.checkpoint();
    assert.equal(cut.p.saved(), 14);
    assert.deepEqual(rows(await here.turn.run(step)), locked);
    await here.save.checkpoint().catch(() => {});
    assert.deepEqual([cut.p.saved(), cut.p.ops.size], [14, cut.sends + 1]);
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

for (const [kind, define] of Object.entries(kinds)) {
  test(`${kind}: a call still running when this page opened is not taken over`, async (t) => {
    const def = define();
    const p = platform();
    const [first] = await p.begin(def);
    first.close();
    later(t, 61_000);
    const [there, other] = await reopen({ p, def });
    turnTo(other);
    const { call, result } = await p.running(there, other);
    p.disk.delete('hg-live');
    const [, here] = await reopen({ p, def });
    assert.equal(here.turn.pending(), null);
    await sleep(10);
    call.settle(7);
    await result;
    turnTo(here);
    assert.deepEqual(rows(await here.turn.run(step)), locked);
    await other.save.checkpoint();
    assert.deepEqual([p.saved(), p.ops.size], [11, 2]);
  });

  test(`${kind}: a save written less than a minute ago is somebody playing`, async () => {
    const cut = await cutOff({ def: define() });
    const [, game] = await reopen(cut);
    turnTo(game);
    assert.deepEqual(rows(await game.turn.run(step)), locked);
    assert.deepEqual([cut.p.saved(), cut.p.ops.size], [3, cut.sends]);
  });

  test(`${kind}: a call another line made from another state: locked, and the save is left alone`, async (t) => {
    const cut = await cutOff({ def: define() });
    later(t, 61_000);
    const [, game] = await reopen(cut);
    assert.ok(game.dispatch('move', { by: 2 }).ok);
    assert.deepEqual(rows(await game.turn.run(step)), locked);
    assert.equal(game.save.continueFromSave(), false);
    await game.save.checkpoint();
    assert.deepEqual([cut.p.saved(), cut.p.ops.size], [3, cut.sends]);
  });

  test(`${kind}: a call the save's line made from another state: as before, the player may go on from the save`, async (t) => {
    const cut = await cutOff({ def: define(), reopened: false });
    later(t, 61_000);
    const [, game] = await reopen(cut);
    assert.ok(game.dispatch('move', { by: 2 }).ok);
    await assert.rejects(game.turn.run(step), { code: 'unsaved_progress' });
    assert.deepEqual([game.locked, game.state.value, cut.p.saved()], [null, 5, 3]);
    assert.equal(game.save.continueFromSave(), true);
    assert.deepEqual(rows(await game.turn.run(step)), applied);
    assert.deepEqual([game.state.value, cut.p.ops.size], [8, cut.sends + 1]);
  });

  for (const seats of [1, 3]) for (const shared of [false, true]) {
    test(`${kind}: another page plays ${seats} and saves while this one loads${shared ? ', in the same browser' : ''}: its save is not written over`, async (t) => {
      const def = define();
      const p = platform();
      const options = { storage: shared ? browser() : null };
      (await p.begin(def, options))[0].close();
      later(t, 61_000);
      const tab = p.open(); // the store as it was before the other page played
      const other = await p.play(p.open(), def, options);
      turnTo(other);
      await other.turn.run(three.slice(0, seats));
      await other.save.checkpoint();
      const newer = p.saved();
      const here = await p.play(tab, def, options);
      assert.ok(here.dispatch('move', { by: 2 }).ok);
      assert.deepEqual(rows(await here.turn.run(step)), locked);
      assert.equal(here.save.continueFromSave(), false);
      await here.save.checkpoint();
      assert.deepEqual([p.saved(), p.ops.size], [newer, 1 + seats]);
    });
  }

  test(`${kind}: a call that failed and may have been played by its fallback: locked as before`, async (t) => {
    const cut = await cutOff({ def: define(), settle: false });
    cut.p.last.settle(0, { status: 'failed', toolCall: null });
    later(t, 61_000);
    const [, game] = await reopen(cut);
    turnTo(game);
    assert.deepEqual(rows(await game.turn.run(step)), locked);
    await game.save.checkpoint();
    assert.deepEqual([cut.p.saved(), cut.p.ops.size], [3, cut.sends]);
  });

  test(`${kind}: a call that failed in a step without a fallback changed nothing: the game goes on`, async (t) => {
    const def = define();
    def.steps = { ...def.steps, resolve: { ...def.steps.resolve, fallback: undefined } };
    const cut = await cutOff({ def, settle: false });
    // An answer cut short does not count, whatever is in it.
    cut.p.last.settle(9, { status: 'interrupted' });
    later(t, 61_000);
    const [, game] = await reopen(cut);
    turnTo(game);
    assert.deepEqual(rows(await game.turn.run(step)), adopted);
    assert.deepEqual([game.locked, game.state.value], [null, 4]);
    assert.deepEqual(rows(await game.turn.run(step)), applied);
    assert.deepEqual([game.state.value, cut.p.ops.size], [7, cut.sends + 1]);
  });

  test(`${kind}: calls of two pages are not taken over, even when they fit`, async (t) => {
    const def = define();
    const p = platform();
    (await p.begin(def))[0].close();
    const [tab, game] = await reopen({ p, def });
    turnTo(game);
    tab.fail = offline;
    await game.turn.run([...step, ...step]).catch(() => {});
    tab.close();
    const { hg } = p.transcript.contexts.findLast((entry) => entry.role === 'user').vars;
    hg.operation = hg.operation.replace(hg.execution, 'somebody');
    hg.execution = 'somebody';
    later(t, 61_000);
    const [, next] = await reopen({ p, def });
    turnTo(next);
    assert.deepEqual(rows(await next.turn.run(step)), locked);
  });

  test(`${kind}: a call asked before a move this page has made, or of a game that began elsewhere, is not taken over`, async (t) => {
    const cut = await cutOff({ def: define() });
    later(t, 61_000);
    const [, ahead] = await reopen(cut);
    turnTo(ahead);
    assert.ok(ahead.dispatch('move', { by: 2 }).ok);
    assert.deepEqual(rows(await ahead.turn.run(step)), locked);
    cut.p.transcript.contexts.findLast((entry) => entry.role === 'user').vars.hg.base.hash = 'f'.repeat(64);
    const [, game] = await reopen(cut);
    turnTo(game);
    assert.deepEqual(rows(await game.turn.run(step)), locked);
  });

  test(`known limitation, ${kind}: opened between another device's answer and its save, this page takes the same answer; no move is lost or paid twice`, async (t) => {
    const def = define();
    const p = platform();
    const [first] = await p.begin(def);
    first.close();
    const there = p.open();
    const other = await p.play(there, def);
    later(t, 61_000);
    turnTo(other);
    // Every write of the other device is on its way until this page has opened.
    let arrive;
    const arrived = new Promise((resolve) => { arrive = resolve; });
    const { set } = there.sdk.save;
    there.sdk.save.set = async (...args) => { await arrived; return set(...args); };
    const theirs = other.turn.run(step);
    for (let i = 0; i < 200 && p.ops.size < 2; i++) await sleep(5);
    await sleep(20);
    const [, here] = await reopen({ p, def });
    turnTo(here);
    assert.deepEqual(rows(await here.turn.run(step)), adopted);
    arrive();
    assert.deepEqual(rows(await theirs), applied);
    await other.save.checkpoint();
    assert.deepEqual([here.state.value, other.state.value, p.ops.size], [7, 7, 2]);
    assert.deepEqual(rows(await here.turn.run(step)), applied);
    await here.save.checkpoint();
    assert.deepEqual([p.saved(), p.ops.size], [10, 3]);
    assert.deepEqual(rows(await other.turn.run(step)), locked);
    await other.save.checkpoint().catch(() => {});
    assert.deepEqual([p.saved(), p.ops.size], [10, 3]);
  });
}

test('the list of seats never answers: stop ends the wait, nothing is sent, locked or taken over later', async (t) => {
  const cut = await cutOff({ def: channelDefinition() });
  later(t, 61_000);
  const [tab, game] = await reopen(cut);
  await sleep(10);
  turnTo(game);
  const { instances } = tab.sdk.context;
  let asked = 0;
  let answer;
  // The turn's own check reads it first; the one after it is what tells a lost call.
  tab.sdk.context.instances = async () => { asked += 1; if (asked === 2) await new Promise((resolve) => { answer = resolve; }); return instances(); };
  const going = game.turn.run(step);
  for (let i = 0; i < 200 && !answer; i++) await sleep(5);
  assert.ok(answer);
  await game.turn.stop();
  assert.deepEqual(rows(await going), [['stopped', 'stopped', 0]]);
  answer();
  await sleep(20);
  assert.deepEqual([game.locked, game.state.value, cut.p.ops.size], [null, 4, cut.sends]);
  assert.deepEqual(rows(await game.turn.run(step)), adopted);
  assert.deepEqual([game.state.value, cut.p.ops.size], [11, cut.sends]);
});

test('a host that does not say how many calls a seat has had: locked as before', async (t) => {
  const cut = await cutOff({ def: channelDefinition() });
  later(t, 61_000);
  const tab = cut.p.open();
  const { instances } = tab.sdk.context;
  tab.sdk.context.instances = async () => (await instances()).map((seat) => ({ ...seat, callCount: 0, active: false }));
  const game = await cut.p.play(tab, cut.def);
  turnTo(game);
  assert.deepEqual(rows(await game.turn.run(step)), locked);
  assert.equal(cut.p.ops.size, cut.sends);
});

test('a call asked about the game before its save: locked as before', async (t) => {
  const cut = await cutOff({ def: channelDefinition() });
  cut.p.transcript.contexts.findLast((entry) => entry.role === 'user').vars.hg.base.g = 0;
  later(t, 61_000);
  const [, game] = await reopen(cut);
  turnTo(game);
  assert.deepEqual(rows(await game.turn.run(step)), locked);
});

test('a plan of steps with and without commands: every answer is taken over', async (t) => {
  const def = definition();
  def.steps = { ...def.steps, secret: { ...def.steps.resolve, replay: 'none' } };
  const plan = [...step, { step: 'secret' }, ...step, { step: 'secret' }];
  const p = platform();
  (await p.begin(def))[0].close();
  const [tab, game] = await reopen({ p, def });
  turnTo(game);
  tab.fail = offline;
  await game.turn.run(plan).catch(() => {});
  tab.close();
  assert.deepEqual([p.ops.size, game.state.value], [5, 16]);
  later(t, 61_000);
  const [, next] = await reopen({ p, def });
  turnTo(next);
  assert.deepEqual(rows(await next.turn.run(step)), adopted);
  assert.deepEqual([next.locked, next.state.value, p.ops.size], [null, 16, 5]);
});

test('stopped while the state is being compared: nothing is taken over', async (t) => {
  const cut = await cutOff({ def: channelDefinition() });
  later(t, 61_000);
  const [tab, game] = await reopen(cut);
  await sleep(10);
  turnTo(game);
  const { instances } = tab.sdk.context;
  let asked = 0;
  tab.sdk.context.instances = async () => { asked += 1; return instances(); };
  const { digest } = crypto.subtle;
  t.after(() => { delete crypto.subtle.digest; });
  let stopped = 0;
  crypto.subtle.digest = async (...args) => {
    if (asked === 2 && !stopped++) game.turn.stop();
    return digest.apply(crypto.subtle, args);
  };
  assert.deepEqual(rows(await game.turn.run(step)), [['stopped', 'stopped', 0]]);
  assert.deepEqual([stopped, game.locked, game.state.value], [1, null, 4]);
  assert.deepEqual(rows(await game.turn.run(step)), adopted);
});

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

for (const [again, first, wait] of [['reads its save again minutes later', true, 120_000], ['reads its save again seconds later', true, 10_000],
  ['reads its save for the first time minutes later', false, 120_000]]) {
  test(`a page ${again}: what another page has saved since is not written over`, async (t) => {
    const def = definition();
    const p = platform();
    (await p.begin(def))[0].close();
    later(t, 61_000);
    const tab = p.open();
    const here = first ? await p.play(tab, def) : createGame(def, tab.sdk, { seed: 'seed', storage: null, slots: true });
    await sleep(10);
    later(t, wait / 2);
    const [, other] = await reopen({ p, def });
    turnTo(other);
    assert.deepEqual(rows(await other.turn.run(step)), applied);
    other.dispatch('move', { by: 9 });
    await other.save.checkpoint();
    assert.equal(p.saved(), 16);
    later(t, wait / 2);
    await here.save.restore();
    turnTo(here);
    assert.deepEqual(rows(await here.turn.run(step)), locked);
    await here.save.checkpoint();
    assert.deepEqual([p.saved(), p.ops.size], [16, 2]);
  });
}

test('a page that reads its save twice right after it opened still takes a lost call over', async (t) => {
  const cut = await cutOff({ def: channelDefinition() });
  later(t, 61_000);
  const [, game] = await reopen(cut);
  await game.save.restore();
  turnTo(game);
  assert.deepEqual(rows(await game.turn.run(step)), adopted);
  assert.deepEqual([game.state.value, cut.p.ops.size], [11, cut.sends]);
});

for (const [who, reopened] of [['a page just opened', true], ['the page that saved', false]]) {
  test(`a step that leaves the tool to the model, sent by ${who}: its answer counts`, async (t) => {
    const def = definition();
    def.steps = { ...def.steps, resolve: { ...def.steps.resolve, tool: undefined, fallback: undefined } };
    const cut = await cutOff({ def, reopened });
    later(t, 61_000);
    const [, game] = await reopen(cut);
    turnTo(game);
    assert.deepEqual(rows(await game.turn.run(step)), adopted);
    assert.equal(game.state.value, 11);
  });
}

test('a failed call that is taken over counts as a turn, as on the page that made it', async (t) => {
  const def = definition();
  const { apply } = def.commands.move;
  def.commands = { ...def.commands, move: { ...def.commands.move, apply: (state, args, env) => { state.at = env.turn; return apply(state, args, env); } } };
  def.steps = { ...def.steps, resolve: { ...def.steps.resolve, fallback: undefined } };
  const cut = await cutOff({ def, settle: false });
  cut.p.last.settle(0, { status: 'failed', toolCall: null });
  later(t, 61_000);
  const [, game] = await reopen(cut);
  turnTo(game);
  assert.deepEqual(rows(await game.turn.run(step)), adopted);
  await game.turn.run(step);
  assert.equal(game.state.at, 3);
});

test('two seats asked in the same state: their calls are put in the order they were made', async (t) => {
  const def = definition();
  const seat = (id) => ({ ...def.steps.resolve, context: id, fallback: undefined, vars: () => ({ seat: id }) });
  def.steps = { ...def.steps, resolve: seat('turn'), second: seat('second') };
  const p = platform();
  // Each seat numbers its own calls: the first has been asked before, the second has not.
  const entries = (id) => {
    const calls = new Set(p.transcript.contexts.filter((entry) => entry.vars?.seat === id).map((entry) => entry.callId));
    return p.transcript.contexts.filter((entry) => calls.has(entry.callId)).map((entry, i) => ({ ...entry, seq: i + 1 }));
  };
  const open = async () => {
    const tab = p.open();
    tab.sdk.context.instances = async () => ['second', 'turn'].map((context) => ({ context, instance: '', source: 'card', active: false,
      callCount: entries(context).filter((entry) => entry.role === 'user').length }));
    tab.sdk.context.list = async (id, { afterSeq = 0 } = {}) => ({ entries: entries(id).filter((entry) => entry.seq > afterSeq), nextAfterSeq: 0 });
    return [tab, await p.play(tab, def)];
  };
  const [first, saved] = await open();
  saved.save.startNew();
  await saved.turn.run(step);
  await saved.save.checkpoint();
  first.close();
  const [tab, game] = await open();
  tab.fail = offline;
  const { call, result } = await p.running(tab, game);
  call.settle(0, { status: 'failed', toolCall: null });
  await result;
  tab.hang = false;
  await game.turn.run([{ step: 'second' }]);
  assert.equal(game.state.value, 6);
  tab.close();
  later(t, 61_000);
  const [, next] = await open();
  assert.deepEqual(rows(await next.turn.run(step)), adopted);
  assert.deepEqual([next.locked, next.state.value, p.ops.size], [null, 6, 3]);
});

test('known limitation: two moves that leave the same state but draw differently are not told apart in a step that sends no commands', async (t) => {
  const def = channelDefinition();
  const plain = { schema: { type: 'object' } };
  def.commands = { ...def.commands,
    draw: { ...plain, apply(state, _, { rng }) { rng.next(); return []; } }, pass: { ...plain, apply() { return []; } } };
  const p = platform();
  (await p.begin(def))[0].close();
  const [tab, game] = await reopen({ p, def });
  game.dispatch('draw', {});
  tab.fail = offline;
  await game.turn.run(step).catch(() => {});
  tab.close();
  later(t, 61_000);
  const [, next] = await reopen({ p, def });
  next.dispatch('pass', {});
  assert.deepEqual(rows(await next.turn.run(step)), adopted);
  assert.deepEqual([next.state.value, p.ops.size], [6, 2]);
});

test('gone to another chat on the same page: the seats seen when it opened say nothing there; opened anew, the call is taken over', async (t) => {
  const cut = await cutOff();
  const stuck = { ...cut.p.transcript };
  // The chat the page is opened in has had as many calls.
  Object.assign(cut.p.transcript, { id: 'here', messages: [], contexts: [] });
  const [tab, game] = await cut.p.begin();
  await game.turn.run(step);
  await game.save.checkpoint();
  tab.close();
  later(t, 61_000);
  const [page, open] = await reopen(cut);
  await sleep(10);
  Object.assign(cut.p.transcript, stuck);
  page.f.emit('navigate');
  assert.equal(await open.save.restore(), true);
  turnTo(open);
  assert.deepEqual([open.state.value, rows(await open.turn.run(step))], [4, locked]);
  page.close();
  const [, next] = await reopen(cut);
  turnTo(next);
  assert.deepEqual(rows(await next.turn.run(step)), adopted);
  assert.equal(next.state.value, 11);
});
