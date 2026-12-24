// The game's save is gone and only the chat's records are left: "Restore from chat history" works the
// game out again from them, says beforehand when it cannot, and never leaves the player locked out.
import assert from 'node:assert/strict';
import test from 'node:test';
import { definition } from '../conformance/fixture.mjs';
import { platform, rows, sleep, step } from './support/tabs.mjs';

const modes = { slots: true, 'one set of keys': false };
const free = (game, by = 1) => assert.equal(game.dispatch('move', { by }).ok, true);
const turn = async (game, plan = step) => assert.equal((await game.turn.run(plan)).rows.at(-1).status, 'applied');
// The platform here answers every call with a move of 3. A narration's answer is text to the game.
const told = async (game) => { const { value } = game.state; assert.equal((await game.ai.narrate('turn', {})).settled, true); assert.equal(game.state.value, value); };
const single = async (game) => assert.equal((await game.ai.call('resolve')).status, 'applied');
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
  'a narration answered with a tool, last': async (g) => { await turn(g()); free(g()); await told(g()); },
  'a narration answered with a tool, between turns': async (g) => { await turn(g()); await told(g()); await turn(g()); },
  'a single call, last': async (g) => { await turn(g()); await single(g()); },
  'a single call, between turns': async (g) => { await single(g()); free(g()); await turn(g()); },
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

// Each time the page is opened adds a link to the chain the game is worked out along.
for (const [name, whole] of [['restored', true], ['refused', false]]) test(`a game reopened 24 times: ${name} without the player waiting`, async () => {
  const { value, open } = await lost(true, async (g, again) => {
    await turn(g());
    if (!whole) free(g());
    for (let i = 0; i < 24; i++) { await again(); await turn(g()); }
  });
  const game = await open();
  const began = performance.now();
  assert.equal(await game.save.earlier(), whole ? 'some' : 'none');
  assert.equal(await game.save.restore(undefined, { manual: true }), whole);
  assert.ok(performance.now() - began < 5000, `${Math.round(performance.now() - began)} ms`);
  assert.deepEqual([game.state.value, game.locked], [whole ? value : 0, null]);
});

for (const [name, def, holds] of [['its moves', undefined, true], ['none of its moves', cannot['calls sent without the moves (replay: none)'][1], false]]) test(`a chat rewound past its save, the records holding ${name}: restorable() says what a restore would do`, async () => {
  const p = platform();
  const messages = [{ id: '1', role: 'user' }, { id: '2', role: 'assistant' }];
  p.transcript.messages = messages;
  const tab = p.open(), game = await p.play(tab, def);
  game.save.startNew();
  await turn(game);
  assert.equal((await game.save.checkpoint()).ok, true);
  tab.close();
  Object.assign(p.transcript, { messages: messages.slice(0, 1), revision: '9' });
  const here = await p.play(p.open(), def);
  assert.deepEqual([here.state.value, await here.save.earlier(), await here.save.restorable()], [0, 'save', holds]);
  assert.equal(await here.save.restore(undefined, { manual: true }), holds);
  assert.deepEqual([here.state.value, here.locked], [holds ? 3 : 0, null]);
});

// Up to 1.9.12 nothing in a record tells a narration, whose answer moves nothing, from a single call,
// whose answer is a move. The call after it shows which it was; the very last one is not guessed at.
const unmarked = (p) => { for (const { vars } of p.transcript.contexts) delete vars?.hg?.answer; };
const store = (p) => structuredClone([...p.disk]);
for (const [name, holds] of [['a narration answered with a tool, last', false], ['a narration answered with a tool, between turns', true],
  ['a single call, last', false], ['a single call, between turns', true]]) test(`${name}, recorded by 1.9.12 or older: ${holds ? 'restored' : 'refused, and no save is written'}`, async () => {
  const { p, value, open } = await lost(true, played[name]);
  unmarked(p);
  const game = await open();
  assert.equal(await game.save.earlier(), holds ? 'some' : 'none');
  assert.equal(await game.save.restore(undefined, { manual: true }), holds);
  assert.deepEqual([game.state.value, game.locked], [holds ? value : 0, null]);
  if (!holds) assert.deepEqual(store(p), []);
});

for (const [name, play] of [['a turn', turn], ['a single call', single]]) test(`the record of ${name} does not say what the model did: refused, not taken for no move`, async () => {
  const { p, open } = await lost(true, async (g) => { await turn(g()); await play(g()); });
  delete p.transcript.contexts.at(-1).toolCall;
  const game = await open();
  assert.deepEqual([await game.save.earlier(), await game.save.restorable()], ['none', false]);
  assert.equal(await game.save.restore(undefined, { manual: true }), false);
  assert.deepEqual([game.state.value, game.locked, store(p)], [0, null, []]);
});

for (const [name, holds] of [['hold it', true], ['do not say what the model did', false]]) test(`another page played on after this page's save, and the records ${name}: ${holds ? 'its progress comes back' : 'refused'}, never the older save`, async () => {
  const p = platform();
  const tab = p.open(), game = await p.play(tab);
  game.save.startNew();
  await turn(game);
  assert.equal((await game.save.checkpoint()).ok, true);
  tab.close();
  const older = store(p);
  const other = p.open(), there = await p.play(other);
  await turn(there);
  assert.equal((await there.save.checkpoint()).ok, true);
  const newer = store(p);
  if (!holds) delete p.transcript.contexts.at(-1).toolCall;
  // This page's copy of the store is from before that.
  p.disk.clear();
  for (const [key, value] of older) p.disk.set(key, value);
  const here = p.open();
  p.disk.clear();
  for (const [key, value] of newer) p.disk.set(key, structuredClone(value));
  const late = await p.play(here);
  assert.equal(late.state.value, 3);
  assert.equal(await late.save.restore(undefined, { manual: true }), holds);
  assert.deepEqual([late.state.value, late.locked], [holds ? 6 : 3, null]);
  if (!holds) {
    // Played on all the same: nothing is sent, and the other page's save stays.
    const { sends } = p;
    assert.equal((await late.turn.run(step)).rows.at(-1).error, 'newer_progress');
    assert.deepEqual([p.sends, late.locked], [sends, 'newer_progress']);
    assert.deepEqual(store(p), newer);
  }
  assert.equal((await p.play(p.open())).state.value, 6);
});
