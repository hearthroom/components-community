// A save carries the version this page knows. The platform refuses it when the slot was written elsewhere
// since: that slot is left alone, and what this page holds is kept.
// Design: docs studio/tasks/2026-12-24-card-save-interface/design-v0.4.md
import assert from 'node:assert/strict';
import test from 'node:test';
import { offline, platform, step, storeError } from './support/tabs.mjs';

const guard = { guard: true };
/** One game, open in two places: `here` is about to play, `there` is what else happens to it. */
async function twoPlaces({ id = 'opaque' } = {}) {
  const p = platform({ id });
  const first = p.open(guard);
  const game = await p.play(first);
  game.save.startNew();
  await game.turn.run(step);
  assert.equal((await game.save.checkpoint()).ok, true);
  const second = p.open(guard);
  const there = await p.play(second);
  assert.equal(there.state.value, game.state.value);
  return { p, tab: first, game, second, there };
}
const charged = (p) => p.transcript.contexts.filter(({ role }) => role === 'assistant').reduce((sum, { charged }) => sum + (charged ?? 0), 0);
const statuses = (result) => result?.rows?.map(({ status }) => status);
const quiet = (promise) => promise.then((value) => value, (error) => ({ code: error.code }));

/** Another chat of the card plays on the same store. */
const elsewhere = (p, id) => { const other = platform({ disk: p.disk, revs: p.revs, id }); return other.play(other.open(guard)).then((game) => ({ p: other, game })); };
/** That chat's game now sits in the slot of this one. */
async function takesTheSlot(p) {
  p.disk.delete('hg-s0'); p.revs.delete('hg-s0');
  const { game } = await elsewhere(p, 'other');
  game.save.startNew();
  game.dispatch('move', { by: 7 });
  assert.equal((await game.save.checkpoint()).ok, true);
  assert.ok(p.disk.has('hg-s0'));
  return () => JSON.stringify(p.disk.get('hg-s0'));
}
const slotKeys = (p) => p.keys().filter((key) => /^hg-s\d$/.test(key));
/** Every slot but the one this game is in holds something else. */
const fill = (p) => { for (let i = 1; i < 10; i++) { p.disk.set(`own-${i}`, 'x'); p.revs.set(`own-${i}`, `r${i}`); } };

test('1 stored elsewhere since: a save here does not write over it, and that progress loads without a reload', async () => {
  const { p, game, there } = await twoPlaces();
  there.dispatch('move', { by: 100 });
  assert.equal((await there.save.checkpoint()).ok, true);
  const kept = JSON.stringify(p.disk.get('hg-s0')), paid = charged(p);
  game.dispatch('move', { by: 5 });
  await quiet(game.save.checkpoint());
  assert.equal(JSON.stringify(p.disk.get('hg-s0')), kept);
  assert.equal(game.locked?.rows.at(-1).error, 'newer_progress');
  assert.equal(await game.save.loadLatest(), true);
  assert.deepEqual([game.locked, game.state.value, charged(p)], [null, there.state.value, paid]);
  assert.deepEqual(statuses(await game.turn.run(step)), ['applied']);
});

test('2 what was stored elsewhere is an older point of the game: it is left alone all the same', async () => {
  const p = platform();
  const tab = p.open(guard), game = await p.play(tab);
  game.save.startNew();
  game.dispatch('move', { by: 1 });
  assert.equal((await game.save.checkpoint()).ok, true);
  const older = structuredClone(p.disk.get('hg-s0'));
  for (const by of [1, 1, 1]) { game.dispatch('move', { by }); assert.equal((await game.save.checkpoint()).ok, true); }
  // Another place went back to the first point and stored it.
  p.disk.set('hg-s0', older); p.revs.set('hg-s0', 'elsewhere');
  const kept = JSON.stringify(older);
  game.dispatch('move', { by: 1 });
  await quiet(game.save.checkpoint());
  assert.equal(JSON.stringify(p.disk.get('hg-s0')), kept);
  assert.ok(slotKeys(p).some((key) => key !== 'hg-s0' && p.saved(key) === 5));
  assert.equal(await game.save.loadLatest(), true);
  assert.equal(game.state.value, 1);
});

test('3 stored elsewhere while the AI answered here: the paid answer is in the copy, and is not charged again', async () => {
  const { p, game, there } = await twoPlaces();
  there.dispatch('move', { by: 100 });
  assert.equal((await there.save.checkpoint()).ok, true);
  const kept = JSON.stringify(p.disk.get('hg-s0')), told = [];
  game.on('save:copied', ({ key }) => told.push(key));
  assert.deepEqual(statuses(await game.turn.run(step)), ['applied']);
  await quiet(game.save.checkpoint());
  const paid = charged(p);
  assert.equal(JSON.stringify(p.disk.get('hg-s0')), kept);
  assert.deepEqual([told.length, p.saved(told[0])], [1, 6]);
  assert.equal(await game.save.loadLatest(), true);
  assert.deepEqual([game.locked, game.state.value, charged(p)], [null, there.state.value, paid]);
  assert.deepEqual(statuses(await game.turn.run(step)), ['applied']);
});

test('4 the slot was deleted elsewhere: stored there again, without a question', async () => {
  const { p, tab, game } = await twoPlaces();
  await (await elsewhere(p, 'other')).game.slots.remove('hg-s0');
  const told = [];
  for (const type of ['save:copied', 'save:no-slot']) game.on(type, () => told.push(type));
  game.dispatch('move', { by: 5 });
  assert.equal((await game.save.checkpoint()).ok, true);
  assert.deepEqual([game.locked, told, slotKeys(p), p.saved()], [null, [], ['hg-s0'], 8]);
  assert.ok(tab.guarded > 0);
});

test('5 the slot holds the game of another chat as this one saves: a free slot is taken, that game stays', async () => {
  const { p, game } = await twoPlaces();
  const theirs = await takesTheSlot(p), kept = theirs();
  game.dispatch('move', { by: 5 });
  assert.equal((await game.save.checkpoint()).ok, true);
  assert.deepEqual([theirs(), game.locked], [kept, null]);
  assert.equal((await p.play(p.open(guard))).state.value, 8);
});

test('6 the slot is taken by another chat while the AI answers: the paid answer is stored in a free slot', async () => {
  const { p, tab, game } = await twoPlaces();
  const { call, result } = await p.running(tab, game);
  const other = platform({ disk: p.disk, revs: p.revs, id: 'other' });
  p.disk.delete('hg-s0'); p.revs.delete('hg-s0');
  const theirs = await other.play(other.open(guard));
  theirs.save.startNew();
  theirs.dispatch('move', { by: 7 });
  await theirs.save.checkpoint();
  assert.ok(p.disk.has('hg-s0'));
  const kept = [...p.disk].filter(([key]) => /^hg-s/.test(key)).map(([key, value]) => [key, JSON.stringify(value)]);
  call.settle(3);
  assert.deepEqual(statuses(await result), ['applied']);
  assert.equal((await game.save.checkpoint()).ok, true);
  for (const [key, value] of kept) assert.equal(JSON.stringify(p.disk.get(key)), value, key);
  assert.equal((await p.play(p.open(guard))).state.value, 6);
});

test('7 the same with no free slot: nothing is written over, the player is asked, and it is saved once there is room', async () => {
  const { p, game } = await twoPlaces();
  const theirs = await takesTheSlot(p), kept = theirs(), told = [];
  fill(p);
  game.on('save:no-slot', () => told.push(1));
  game.dispatch('move', { by: 5 });
  assert.equal((await game.save.checkpoint()).ok, false);
  await quiet(game.save.checkpoint());
  assert.deepEqual([theirs(), told.length, game.state.value, game.locked], [kept, 1, 8, null]);
  p.disk.delete('own-9'); p.revs.delete('own-9');
  assert.equal((await game.save.checkpoint()).ok, true);
  assert.deepEqual([theirs(), (await p.play(p.open(guard))).state.value], [kept, 8]);
});

test('8 known to have no place to be stored: asked before the AI is called; not chosen: nothing sent or charged; chosen: sent', async () => {
  for (const choose of [false, true]) {
    const { p, game } = await twoPlaces();
    const theirs = await takesTheSlot(p), kept = theirs(), { sends } = p, paid = charged(p);
    fill(p);
    let asked = 0;
    game.on('save:no-slot', ({ use, cancel }) => { asked++; if (choose && asked === 2) use('hg-s0'); else cancel(); });
    game.dispatch('move', { by: 5 });
    assert.equal((await game.save.checkpoint()).ok, false);
    const out = await quiet(game.turn.run(step));
    assert.deepEqual([asked, p.sends, charged(p) > paid, theirs() === kept, game.locked], [2, sends + (choose ? 1 : 0), choose, !choose, null]);
    if (choose) assert.deepEqual(statuses(out), ['applied']);
    assert.equal(game.state.value, choose ? 11 : 8);
  }
});

test('9 stopped as it saves: kept in a free slot by itself, one slot however often; stopped again later: in another', async () => {
  const { p, game, there } = await twoPlaces();
  const told = [];
  game.on('save:copied', ({ key }) => told.push(key));
  there.dispatch('move', { by: 100 });
  await there.save.checkpoint();
  const newest = JSON.stringify(p.disk.get('hg-s0'));
  game.dispatch('move', { by: 5 });
  for (let i = 0; i < 5; i++) await quiet(game.save.checkpoint());
  assert.equal(game.locked?.rows.at(-1).error, 'newer_progress');
  assert.deepEqual([slotKeys(p).length, JSON.stringify(p.disk.get('hg-s0')), told.length], [2, newest, 1]);
  const [copy] = told, kept = JSON.stringify(p.disk.get(copy));
  assert.equal(p.saved(copy), 8);
  assert.equal(await game.save.loadLatest(), true);
  // The first copy may hold an answer the player has not seen yet.
  there.dispatch('move', { by: 100 });
  await quiet(there.save.checkpoint());
  game.dispatch('move', { by: 1 });
  await quiet(game.save.checkpoint());
  assert.deepEqual([told.length, new Set(told).size, slotKeys(p).length], [2, 2, 3]);
  assert.equal(JSON.stringify(p.disk.get(copy)), kept);
  assert.equal(p.saved(told[1]), 104);
});

test('10 stopped with no free slot, or the copy cannot be stored: nothing is loaded by itself, and the player may try again', async () => {
  for (const why of ['full', 'refused']) {
    const { p, tab, game, there } = await twoPlaces();
    there.dispatch('move', { by: 100 });
    await there.save.checkpoint();
    if (why === 'full') fill(p); else tab.fail = (key) => (key !== 'hg-s0' && /^hg-s/.test(key) ? offline() : null);
    game.dispatch('move', { by: 5 });
    await quiet(game.save.checkpoint());
    assert.deepEqual([game.locked?.rows.at(-1).error, game.state.value, game.save.unsaved()], ['newer_progress', 8, true], why);
    const { sends } = p;
    await quiet(game.turn.run(step));
    assert.equal(p.sends, sends, why);
    if (why === 'full') { p.disk.delete('own-9'); p.revs.delete('own-9'); await tab.sdk.save.refresh(); } else tab.fail = null;
    const copy = await game.save.copyHere();
    assert.equal(game.save.unsaved(), false);
    assert.equal(p.saved(copy), 8);
  }
});

test('11 the slot the player is about to write over was stored again meanwhile: not written, asked again with what it holds now', async () => {
  const { p, game } = await twoPlaces();
  const { game: theirs } = await elsewhere(p, 'other');
  theirs.save.startNew();
  theirs.dispatch('move', { by: 7 });
  assert.equal((await theirs.save.checkpoint()).ok, true);
  const page = p.open(guard), here = await p.play(page);
  const shown = here.slots.list().find(({ key }) => key === 'hg-s1');
  theirs.dispatch('move', { by: 1 });
  await theirs.save.checkpoint();
  const kept = JSON.stringify(p.disk.get('hg-s1'));
  assert.equal(await here.slots.saveAs('hg-s1', { overwrite: true, version: shown.version }).catch((error) => error.code), 'slot_changed');
  assert.equal(JSON.stringify(p.disk.get('hg-s1')), kept);
  const again = here.slots.list().find(({ key }) => key === 'hg-s1');
  assert.notEqual(again.version, shown.version);
  assert.equal(await here.slots.saveAs('hg-s1', { overwrite: true, version: again.version }), 'hg-s1');
  assert.equal(p.saved('hg-s1'), game.state.value);
});

test('12 two new chats save for the first time at once: a slot each', async () => {
  const p = platform({ id: 'one' });
  const other = platform({ disk: p.disk, revs: p.revs, id: 'two' });
  const [one, two] = [await p.play(p.open(guard)), await other.play(other.open(guard))];
  for (const [game, by] of [[one, 5], [two, 7]]) { game.save.startNew(); game.dispatch('move', { by }); }
  const saved = await Promise.all([one.save.checkpoint(), two.save.checkpoint()]);
  assert.deepEqual([saved.map(({ ok }) => ok), slotKeys(p).map((key) => p.saved(key)).sort()], [[true, true], [5, 7]]);
});

test('13 stored, but the answer was lost: saved again with the version it had; that is no newer progress', async () => {
  const { p, tab, game } = await twoPlaces();
  const { set } = tab.sdk.save;
  let lose = true;
  tab.sdk.save.set = async (key, ...rest) => { await set(key, ...rest); if (lose && key === 'hg-s0') { lose = false; p.lost = tab.sdk.save.version(key); throw offline(); } };
  game.dispatch('move', { by: 5 });
  await quiet(game.save.checkpoint());
  assert.equal(lose, false);
  game.dispatch('move', { by: 1 });
  assert.equal((await game.save.checkpoint()).ok, true);
  assert.deepEqual([game.locked, slotKeys(p).length, p.saved()], [null, 1, 9]);
  assert.ok(tab.guarded > 0);
});

test('14 a platform without versions: the requests are the ones of today', async () => {
  const p = platform();
  const [tab, game] = await p.begin();
  const written = [];
  const { set } = tab.sdk.save;
  tab.sdk.save.set = (...args) => { written.push([args[0], args.length]); return set(...args); };
  assert.deepEqual(statuses(await game.turn.run(step)), ['applied']);
  await game.save.checkpoint();
  assert.ok(written.length > 0);
  assert.ok(written.every(([, length]) => length === 2));
});

test('15 the platform stops comparing versions while a game is played: it is saved and played all the same', async () => {
  const { p, tab, game } = await twoPlaces();
  const { set } = tab.sdk.save;
  tab.sdk.save.set = async (key, value, opts) => { if (opts && 'ifVersion' in opts) { tab.refused = true; throw storeError('NOT_SUPPORTED', 'no versions'); } return set(key, value); };
  game.dispatch('move', { by: 5 });
  assert.equal((await game.save.checkpoint()).ok, true);
  assert.deepEqual(statuses(await game.turn.run(step)), ['applied']);
  await game.save.checkpoint();
  assert.deepEqual([tab.refused, p.saved(), game.locked], [true, 11, null]);
});

test('16 the platform stops comparing versions with a save refused or unanswered: that slot is not written without a version', async () => {
  for (const how of ['refused', 'unanswered']) {
    const { p, tab, game, there } = await twoPlaces();
    there.dispatch('move', { by: 100 });
    assert.equal((await there.save.checkpoint()).ok, true);
    const kept = JSON.stringify(p.disk.get('hg-s0'));
    // Nothing can be stored at first, so no copy is made either.
    tab.fail = (key) => (how === 'unanswered' || key !== 'hg-s0' ? offline() : null);
    game.dispatch('move', { by: 5 });
    await quiet(game.save.checkpoint());
    tab.fail = null;
    const { set } = tab.sdk.save;
    tab.sdk.save.set = async (key, value, opts) => { if (opts && 'ifVersion' in opts) { tab.refused = true; throw storeError('NOT_SUPPORTED', 'no versions'); } return set(key, value); };
    if (how === 'unanswered') { game.dispatch('move', { by: 1 }); await quiet(game.save.checkpoint()); } else await game.save.copyHere();
    assert.equal(tab.refused, true, how);
    assert.equal(JSON.stringify(p.disk.get('hg-s0')), kept, how);
    assert.ok(slotKeys(p).some((key) => key !== 'hg-s0' && p.saved(key) === (how === 'unanswered' ? 9 : 8)), how);
  }
});

test('17 the store is full: the game can be played all the same', async () => {
  const { p, tab, game } = await twoPlaces();
  tab.fail = () => storeError('INVALID_ARGS', 'saves are full: 10 keys or 1 MB in total');
  const { sends } = p;
  await quiet(game.turn.run(step));
  assert.equal(p.sends, sends + 1);
  assert.equal(game.locked, null);
});
