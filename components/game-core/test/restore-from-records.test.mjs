// The game's save is gone and only the chat's records are left: "Restore from chat history" works the
// game out again from them, says beforehand when it cannot, and never leaves the player locked out.
import assert from 'node:assert/strict';
import test from 'node:test';
import { definition } from '../conformance/fixture.mjs';
import { platform, rows, sleep, step } from './support/tabs.mjs';

const modes = { slots: true, 'one set of keys': false };
const free = (game, by = 1) => assert.equal(game.dispatch('move', { by }).ok, true);
const turn = async (game, plan = step) => assert.equal((await game.turn.run(plan)).rows.at(-1).status, 'applied');
const reopened = async (p, tab, game, slots) => { assert.equal((await game.save.checkpoint()).ok, true); tab.close(); const next = p.open(); return [next, await p.play(next, undefined, { slots })]; };

/** play(game, again): what was played; again() closes the page and opens the chat anew. */
async function lost(slots, play, def = undefined) {
  const p = platform();
  let tab = p.open(), game = await p.play(tab, def, { slots });
  assert.equal(game.save.startNew(), true);
  await play(() => game, async () => { [tab, game] = await reopened(p, tab, game, slots); return game; });
  assert.equal((await game.save.checkpoint()).ok, true);
  const { value } = game.state;
  tab.close();
  p.disk.clear();
  return { p, value, open: () => p.play(p.open(), def, { slots }) };
}

const played = {
  'one turn': async (g) => { await turn(g()); },
  'three turns': async (g) => { for (let i = 0; i < 3; i++) await turn(g()); },
  'moves between the turns': async (g) => { free(g()); await turn(g()); free(g(), 4); await turn(g()); },
  'two steps in a turn': async (g) => { await turn(g(), [...step, ...step]); },
  'closed and opened again after a turn': async (g, again) => { await turn(g()); await again(); await turn(g()); await again(); await turn(g()); },
  'a new game after another': async (g) => { await turn(g()); await turn(g()); assert.equal(g().save.startNew(), true); await sleep(60); free(g(), 7); await turn(g()); },
  'random moves': async (g) => { assert.equal(g().dispatch('roll', {}).ok, true); await turn(g()); },
};
for (const [mode, slots] of Object.entries(modes)) for (const [name, play] of Object.entries(played)) test(`${name}: restored from the records and played on (${mode})`, async () => {
  const { value, open } = await lost(slots, play);
  const game = await open();
  assert.equal(await game.save.earlier(), 'some');
  assert.equal(await game.save.restore(undefined, { manual: true }), true);
  assert.deepEqual([game.state.value, game.locked], [value, null]);
  for (const more of [3, 6]) {
    await turn(game);
    assert.deepEqual([game.state.value, game.locked], [value + more, null]);
  }
  assert.equal((await game.save.checkpoint()).ok, true);
  assert.equal((await open()).state.value, value + 6);
});

for (const [mode, slots] of Object.entries(modes)) test(`restored after the card already started a new game over it (${mode})`, async () => {
  const { value, open } = await lost(slots, played['three turns']);
  const game = await open();
  assert.equal(game.save.startNew(), true);
  await sleep(40);
  assert.equal(await game.save.earlier(), 'some');
  assert.equal(await game.save.restore(undefined, { manual: true }), true);
  await turn(game);
  assert.deepEqual([game.state.value, game.locked], [value + 3, null]);
});

test('restored twice from the same records: the game after the first is worked out as well', async () => {
  const { p, value, open } = await lost(true, played['three turns']);
  const game = await open();
  assert.equal(await game.save.restore(undefined, { manual: true }), true);
  await turn(game);
  p.disk.clear();
  const again = await open();
  assert.equal(await again.save.restore(undefined, { manual: true }), true);
  assert.equal(again.state.value, value + 3);
});

// What the records do not hold is not made up, and the player is never stuck for having asked.
const cannot = {
  'calls sent without the moves (replay: none)': [async (g) => { await turn(g()); await turn(g()); },
    definition({ steps: { ...definition().steps, resolve: { ...definition().steps.resolve, replay: 'none' } } })],
  'moves made after the last call, kept only by the save that is gone': [async (g, again) => { await turn(g()); free(g()); await again(); await turn(g()); }],
};
for (const [mode, slots] of Object.entries(modes)) for (const [name, [play, def]] of Object.entries(cannot)) test(`${name}: not offered, refused without a lock, and a new game goes on (${mode})`, async () => {
  const { open } = await lost(slots, play, def);
  const game = await open();
  assert.deepEqual([await game.save.earlier(), await game.save.historyAvailable()], ['none', false]);
  assert.equal(await game.save.restore(undefined, { manual: true }), false);
  assert.equal(game.locked, null);
  assert.equal(game.save.startNew(), true);
  for (const value of [3, 6]) { await turn(game); assert.deepEqual([game.state.value, game.locked], [value, null]); }
  assert.equal((await game.save.checkpoint()).ok, true);
  assert.equal((await open()).state.value, 6);
});

for (const [mode, slots] of Object.entries(modes)) test(`a call is still being answered: nothing is restored yet, nothing locks, and it is once the answer is there (${mode})`, async () => {
  const p = platform();
  const tab = p.open(), game = await p.play(tab, undefined, { slots });
  game.save.startNew();
  await turn(game);
  const { call } = await p.running(tab, game);
  tab.close();
  p.disk.clear();
  const here = await p.play(p.open(), undefined, { slots });
  const told = [];
  here.on('save:missing', ({ unread }) => told.push(unread === true));
  assert.equal(await here.save.earlier(), 'unread');
  assert.equal(await here.save.restore(undefined, { manual: true }), false);
  assert.deepEqual([told.at(-1), here.locked], [true, null]);
  call.settle(4);
  assert.equal(await here.save.restore(undefined, { manual: true }), true);
  assert.deepEqual([here.state.value, here.locked], [7, null]);
});
