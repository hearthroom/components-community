// Before the first AI call of a turn the game is stored with the version this page knows. Stored: this is
// the newest game and the call goes out. Refused: someone played on elsewhere, nothing is sent or charged.
// Design: CardSaveVersionCondition V0.4.
import assert from 'node:assert/strict';
import test from 'node:test';
import { offline, platform, sleep, step, storeError, until } from './support/tabs.mjs';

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

test('1 a free move was stored elsewhere: the AI is not called and nothing is charged; the newest game loads without a reload', async () => {
  const { p, game, there } = await twoPlaces();
  there.dispatch('move', { by: 100 });
  assert.equal((await there.save.checkpoint()).ok, true);
  const { sends } = p, paid = charged(p);
  await quiet(game.turn.run(step));
  assert.deepEqual([p.sends, charged(p)], [sends, paid]);
  assert.equal(game.locked?.rows.at(-1).error, 'newer_progress');
  assert.equal(await game.save.loadLatest(), true);
  assert.deepEqual([game.locked, game.state.value], [null, there.state.value]);
  assert.deepEqual(statuses(await game.turn.run(step)), ['applied']);
});

test('2 the AI is called in both places at once: one call goes out', async () => {
  const { p, tab, game, second, there } = await twoPlaces();
  tab.travel = second.travel = 20;
  const { sends } = p;
  await Promise.all([quiet(game.turn.run(step)), quiet(there.turn.run(step))]);
  assert.equal(p.sends, sends + 1);
  assert.equal([game, there].filter((one) => one.locked).length, 1);
});

test('3 the slot holds the game of another chat by now: this game goes on in a free slot and that one stays', async () => {
  const { p, tab, game } = await twoPlaces();
  const other = platform({ disk: p.disk, revs: p.revs, id: 'other' });
  const theirs = await other.play(other.open(guard));
  await theirs.slots.remove('hg-s0');
  theirs.save.startNew();
  theirs.dispatch('move', { by: 7 });
  assert.equal((await theirs.save.checkpoint()).ok, true);
  const kept = JSON.stringify(p.disk.get('hg-s0'));
  const before = game.state.value;
  assert.deepEqual(statuses(await game.turn.run(step)), ['applied']);
  assert.equal((await game.save.checkpoint()).ok, true);
  assert.equal(JSON.stringify(p.disk.get('hg-s0')), kept);
  assert.equal((await p.play(p.open(guard))).state.value, before + 3);
  assert.ok(tab.guarded > 0);
});

test('4 the slot was deleted elsewhere: the player goes on, without a question', async () => {
  const { p, tab, game } = await twoPlaces();
  const other = platform({ disk: p.disk, revs: p.revs, id: 'other' });
  await (await other.play(other.open(guard))).slots.remove('hg-s0');
  const before = game.state.value;
  const told = [];
  game.on('save:waiting', (e) => told.push(e));
  assert.deepEqual(statuses(await game.turn.run(step)), ['applied']);
  await game.save.checkpoint();
  assert.deepEqual([game.locked, told, (await p.play(p.open(guard))).state.value], [null, [], before + 3]);
  assert.ok(tab.guarded > 0);
});

test('5 the line drops for a moment: stored again by itself, then the call goes out once; the player is told nothing', async () => {
  const { p, tab, game } = await twoPlaces();
  let left = 2;
  tab.fail = (key) => (key === 'hg-s0' && left-- > 0 ? offline() : null);
  const { sends } = p, told = [];
  game.on('save:waiting', (e) => told.push(e));
  assert.deepEqual(statuses(await game.turn.run(step)), ['applied']);
  assert.deepEqual([p.sends, told, left < 0], [sends + 1, [], true]);
});

test('6 the store stays out of reach: after a while the player is told, and can send all the same', async () => {
  const { p, tab, game } = await twoPlaces();
  tab.fail = (key) => (/^hg-s/.test(key) ? offline() : null);
  const { sends } = p, told = [];
  game.on('save:waiting', ({ reason }) => told.push(reason));
  const played = quiet(game.turn.run(step));
  await sleep(100);
  assert.deepEqual([p.sends, told], [sends, []]);
  await until(() => told.length, 'the player to be told');
  assert.deepEqual([p.sends, told], [sends, ['network']]);
  assert.equal(game.turn.sendUnsaved(), true);
  assert.deepEqual(statuses(await played), ['applied']);
  assert.equal(p.sends, sends + 1);
});

test('7 stopped, or another chat opened, while it waits for the store: the call never goes out', async () => {
  for (const how of ['stop', 'switch']) {
    const { p, tab, game } = await twoPlaces();
    let down = true;
    tab.fail = (key) => (down && /^hg-s/.test(key) ? offline() : null);
    const { sends } = p, paid = charged(p);
    const played = quiet(game.turn.run(step));
    await sleep(50);
    if (how === 'stop') await game.turn.cancel();
    else { Object.assign(p.transcript, { id: 'other', messages: [], contexts: [], revision: '1' }); tab.f.emit('conversation:switch', { conversationId: 'other' }); }
    down = false;
    await played;
    await sleep(3000);
    assert.equal(p.sends, sends, how);
    if (how === 'stop') assert.equal(charged(p), paid);
  }
});

test('8 writes are refused for a while (too many): waited for, then sent', async () => {
  const { p, tab, game } = await twoPlaces();
  let left = 1;
  tab.fail = (key) => (key === 'hg-s0' && left-- > 0 ? Object.assign(storeError('RATE_LIMITED', 'too many writes'), { retryAfterMs: 200 }) : null);
  const { sends } = p;
  assert.deepEqual(statuses(await game.turn.run(step)), ['applied']);
  assert.deepEqual([p.sends, left < 0], [sends + 1, true]);
});

test('9 the store is full: the game can be played all the same', async () => {
  const { p, tab, game } = await twoPlaces();
  tab.fail = () => storeError('INVALID_ARGS', 'saves are full: 10 keys or 1 MB in total');
  const { sends } = p;
  await quiet(game.turn.run(step));
  assert.equal(p.sends, sends + 1);
  assert.equal(game.locked, null);
});

test('10 the page dies while the AI answers: opened elsewhere, the same answer is taken back and charged once', async () => {
  const { p, tab, game } = await twoPlaces();
  const { call } = await p.running(tab, game);
  assert.ok(tab.guarded > 0, 'the slot was claimed before the call');
  tab.close();
  tab.fail = () => offline();
  call.settle(3);
  const paid = charged(p), operations = p.ops.size;
  const next = await p.play(p.open(guard));
  assert.ok(next.turn.pending());
  await next.turn.resume({ manual: true });
  assert.deepEqual([next.state.value, next.locked, charged(p), p.ops.size], [6, null, paid, operations]);
});

test('11 while the AI answers here, a place that was open before cannot store over it, and says so', async () => {
  const { p, tab, game, there } = await twoPlaces();
  const { call, result } = await p.running(tab, game);
  there.dispatch('move', { by: 100 });
  await quiet(there.save.checkpoint());
  assert.equal(there.locked?.rows.at(-1).error, 'newer_progress');
  call.settle(3);
  assert.deepEqual(statuses(await result), ['applied']);
  assert.equal((await game.save.checkpoint()).ok, true);
  assert.equal(game.locked, null);
  assert.equal((await p.play(p.open(guard))).state.value, 6);
});

test('12 the slot is taken by another chat while the AI answers: the paid answer is stored in a free slot', async () => {
  const { p, tab, game } = await twoPlaces();
  const { call, result } = await p.running(tab, game);
  const other = platform({ disk: p.disk, revs: p.revs, id: 'other' });
  // By a page of an older version, which knows nothing of the claim.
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

test('13 a turn of several calls, replaced elsewhere after the first: at most one more goes out', async () => {
  const { p, tab, game } = await twoPlaces();
  tab.hang = true;
  const { sends } = p;
  const played = quiet(game.turn.run([...step, ...step, ...step, ...step]));
  await until(() => p.sends === sends + 1, 'the first call');
  // Given up and played again elsewhere: the slot has another version.
  p.revs.set('hg-s0', 'elsewhere');
  for (let i = 1; i <= 4; i++) { if (p.sends < sends + i) break; p.last.settle(3); await sleep(60); }
  await played;
  assert.ok(p.sends <= sends + 2, `${p.sends - sends} calls`);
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

test('15 stopped by newer progress: what was not stored here can be kept in another slot, and the newest game stays', async () => {
  const { p, game, there } = await twoPlaces();
  there.dispatch('move', { by: 100 });
  await there.save.checkpoint();
  game.dispatch('move', { by: 5 });
  await quiet(game.turn.run(step));
  const here = game.state.value, newest = JSON.stringify(p.disk.get('hg-s0'));
  const copy = await game.slots.saveAs();
  assert.notEqual(copy, 'hg-s0');
  assert.equal(JSON.stringify(p.disk.get('hg-s0')), newest);
  assert.equal(await game.save.loadLatest(), true);
  assert.equal(game.state.value, there.state.value);
  await game.slots.load(copy);
  assert.equal(game.state.value, here);
});

test('16 an answer that was paid for but comes to nothing: said once, and the newest game can be played on', async () => {
  const { p, tab, game, there } = await twoPlaces();
  // The store is full for a moment, so the call went out without the claim.
  let full = true;
  tab.fail = () => (full ? storeError('INVALID_ARGS', 'saves are full: 10 keys or 1 MB in total') : null);
  const told = [];
  game.on('reply:unused', ({ type: _type, ...rest }) => told.push(rest));
  const { call, result } = await p.running(tab, game);
  there.dispatch('move', { by: 100 });
  await there.save.checkpoint();
  full = false;
  call.settle(3);
  await quiet(result);
  await quiet(game.save.checkpoint());
  tab.hang = false;
  assert.equal(await game.save.loadLatest(), true);
  assert.equal(told.length, 1);
  assert.deepEqual([game.locked, game.state.value], [null, there.state.value]);
  assert.deepEqual(statuses(await game.turn.run(step)), ['applied']);
});
