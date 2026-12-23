// A page that goes away in the very moment a paid call leaves it. The call reaches the server and
// is charged; the write of hg-live, which leaves with it, does not arrive (2026-12-23: a reload
// right then left a game locked as "newer progress" for good, whatever the player did).
import assert from 'node:assert/strict';
import test from 'node:test';
import { definition } from '../conformance/fixture.mjs';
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
