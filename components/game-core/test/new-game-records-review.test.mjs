// A new game beside earlier calls: what the first AI call checks, and what a slow read or a change of
// chat meanwhile may not do. And a restore that is offered works, also in a chat that was rewound.
import assert from 'node:assert/strict';
import test from 'node:test';
import { definition } from '../conformance/fixture.mjs';
import { channelDefinition, seat } from './support/channel-game.mjs';
import { createChannelHost, withChannel } from './support/channel-sdk.mjs';
import { platform, rows, sleep, step } from './support/tabs.mjs';

const applied = [['applied', null, 2]];
const kinds = { 'with a card stream': true, 'without one': false };

function setup(stream, { replay = false } = {}) {
  const p = platform();
  if (!stream) return { p };
  const host = createChannelHost(), { open, play } = p;
  const def = () => { const d = channelDefinition(); if (replay) delete d.steps.resolve.replay; return d; };
  p.open = () => open({ wrap: (sdk) => withChannel(sdk, { contexts: [{ ...seat, contextBudget: 1e6 }], host }) });
  p.play = (tab) => play(tab, def());
  return { p, host };
}
/** Played for two turns; the save is gone. */
async function recordsOnly(stream, options) {
  const c = setup(stream, options);
  const [tab, game] = await c.p.begin();
  await game.turn.run(step);
  await game.save.checkpoint();
  tab.close();
  c.p.disk.clear();
  return c;
}
const slow = (tab, ms) => { const { list } = tab.sdk.context; tab.sdk.context.list = async (...args) => { await sleep(ms); return list(...args); }; };
/** More than one chat: go(id) opens it on the page. */
function chats(p) {
  const all = new Map([[p.transcript.id, p.transcript]]);
  let at = p.transcript.id;
  const now = () => all.get(at);
  p.transcript = Object.defineProperties({}, Object.fromEntries(['id', 'messages', 'contexts', 'revision'].map((key) => [key, { get: () => now()[key], enumerable: true }])));
  return (id, tab) => {
    if (!all.has(id)) all.set(id, { id, messages: [], contexts: [], revision: '1' });
    at = id;
    tab?.f.emit('conversation:switch', { conversationId: id });
  };
}

for (const ask of ['narrate', 'call']) test(`an idle new game's first AI call (${ask}) after another page played there: nothing sent, the other game's calls stay`, async () => {
  const { p, host } = setup(true, { replay: true });
  const idle = await p.play(p.open());
  const tab = p.open(), other = await p.play(tab);
  idle.save.startNew();
  await sleep(80);
  other.save.startNew();
  for (let i = 0; i < 3; i++) await other.turn.run(step);
  await other.save.checkpoint();
  const [sent, said] = [p.sends, host.seen(seat).length];
  await assert.rejects(ask === 'call' ? idle.ai.call('resolve', {}) : idle.ai.narrate('turn', {}));
  assert.deepEqual([p.sends, host.seen(seat).length, idle.locked], [sent, said, 'newer_progress']);
  tab.close();
  const again = await p.play(p.open());
  assert.equal(again.state.value, 9);
  assert.deepEqual(rows(await again.turn.run(step)), applied);
});

test('the chat changes while a direct call waits for the records: the next chat\'s stream is not touched, nothing is sent', async () => {
  const { p, host } = await recordsOnly(true, { replay: true });
  const go = chats(p), moves = [], { restore } = host.channel;
  host.channel.restore = async (token) => { moves.push([p.transcript.id, token]); return restore(token); };
  const tab = p.open();
  slow(tab, 200);
  const game = await p.play(tab);
  game.save.startNew();
  const sent = p.sends, call = game.ai.call('resolve', {}).catch((error) => error);
  await sleep(50);
  go('chat-B', tab);
  await call;
  await sleep(300);
  assert.deepEqual([moves, p.sends], [[], sent]);
});

for (const [kind, stream] of Object.entries(kinds)) {
  test(`a new game started again while the records are read plays on (${kind})`, async () => {
    const { p } = await recordsOnly(stream);
    const tab = p.open();
    slow(tab, 300);
    const game = await p.play(tab);
    game.save.startNew();
    await sleep(50);
    game.save.startNew();
    assert.deepEqual([rows(await game.turn.run(step)), game.locked], [applied, null]);
  });

  for (const when of ['before', 'after']) test(`a call still being answered as the page opened, answered ${when} the new game starts: it plays on (${kind})`, async () => {
    const { p } = setup(stream);
    const [tab, first] = await p.begin();
    const { call } = await p.running(tab, first);
    tab.close();
    p.disk.clear();
    const game = await p.play(p.open());
    await sleep(40);
    if (when === 'before') { call.settle(3); await sleep(20); }
    assert.equal(game.save.startNew(), true);
    await sleep(60);
    if (when === 'after') {
      // The player can move meanwhile; only the AI waits.
      assert.equal(game.dispatch('move', { by: 1 }).ok, true);
      await assert.rejects(game.turn.run(step), { code: 'slot_busy' });
      call.settle(3);
      await sleep(20);
    }
    assert.deepEqual([rows(await game.turn.run(step)), game.locked], [applied, null]);
  });

  test(`to another chat and back while the records are read: the first chat's own calls are known for old ones (${kind})`, async () => {
    const { p } = await recordsOnly(stream);
    const go = chats(p), tab = p.open(), { instances } = tab.sdk.context;
    tab.sdk.context.instances = async (...args) => { const found = await instances(...args); await sleep(60); return found; };
    const game = await p.play(tab);
    go('B', tab);
    await sleep(3300);
    go('opaque', tab);
    await sleep(3300);
    assert.equal(game.save.startNew(), true);
    assert.deepEqual([rows(await game.turn.run(step)), game.locked], [applied, null]);
  });

  for (const wait of [0, 400]) test(`a copy imported over the new game ${wait ? 'once the records are read' : 'at once'} is played on (${kind})`, async () => {
    const { p } = setup(stream);
    const [before, first] = await p.begin();
    first.dispatch('move', { by: 2 });
    const copy = first.save.export();
    await first.save.checkpoint();
    before.close();
    p.disk.clear();
    const tab = p.open();
    slow(tab, 100);
    const game = await p.play(tab);
    game.save.startNew();
    await sleep(wait);
    assert.equal(await game.save.import(copy), true);
    assert.equal(game.state.value, 5);
    assert.deepEqual([rows(await game.turn.run(step)), game.state.value, game.locked], [applied, 8, null]);
  });
}

for (const slots of [true, false]) for (const rewound of ['a message', 'calls']) test(`rewound by ${rewound} past its save: restored from the records, and played on (slots: ${slots})`, async () => {
  const p = platform();
  if (rewound === 'a message') p.transcript.messages.push({ id: '1', role: 'user' }, { id: '2', role: 'assistant' });
  const tab = p.open(), first = await p.play(tab, undefined, { slots });
  first.save.startNew();
  for (let i = 0; i < 2; i++) await first.turn.run(step);
  await first.save.checkpoint();
  tab.close();
  if (rewound === 'a message') p.transcript.messages.pop(); else p.transcript.contexts.splice(2);
  const value = rewound === 'a message' ? 6 : 3;
  // The places in the record are given out again, the names of the calls are not.
  let made = 0;
  const reopen = () => {
    const page = p.open(), { admit } = page.f;
    page.f.admit = (vars) => { admit(vars); return p.transcript.contexts.at(-1).callId = `later-${++made}`; };
    return page;
  };
  let page = reopen();
  const game = await p.play(page, undefined, { slots });
  assert.equal(await game.save.restorable(), true);
  assert.equal(await game.save.restore(undefined, { manual: true }), true);
  assert.equal(game.state.value, value);
  for (const more of [3, 6]) assert.deepEqual([rows(await game.turn.run(step)), game.state.value, game.locked], [applied, value + more, null]);
  // Closed without another save, and opened again and again.
  for (const more of [9, 12]) {
    page.close();
    page = reopen();
    const again = await p.play(page, undefined, { slots });
    assert.deepEqual([rows(await again.turn.run(step)), again.state.value, again.locked], [applied, value + more, null]);
  }
});

/** Played by play(game), the save gone, opened again. */
async function lost(def, play) {
  const p = platform(), tab = p.open(), game = await p.play(tab, def);
  game.save.startNew('one');
  await play(game);
  await game.save.checkpoint();
  const { value } = game.state;
  tab.close();
  p.disk.clear();
  return [value, await p.play(p.open(), def)];
}

for (const after of [[], ['roll']]) test(`two games reached the same state with other dice, and the page went on from the first${after.length ? ', rolling' : ''}: never another game's result`, async () => {
  const [value, game] = await lost(definition({ initial: () => ({ value: 0 }) }), async (g) => {
    await g.turn.run(step);
    const key = await g.slots.saveAs();
    await g.slots.startNew({ seed: 'two' });
    await g.turn.run(step);
    await g.slots.load(key);
    for (const name of after) g.dispatch(name, {});
    await g.turn.run(step);
  });
  const holds = await game.save.restorable();
  assert.equal(await game.save.restore(undefined, { manual: true }), holds);
  assert.equal(holds, !after.length);
  if (holds) assert.equal(game.state.value, value);
});

test('a step that names no tool: the last answer\'s move is restored too', async () => {
  const def = definition();
  delete def.steps.resolve.tool;
  const [value, game] = await lost(def, async (g) => { await g.turn.run(step); await g.turn.run(step); });
  assert.equal(value, 6);
  assert.equal(await game.save.restore(undefined, { manual: true }), true);
  assert.equal(game.state.value, value);
});

test('restorable() is true for a save that still fits: restoring loads it', async () => {
  const none = definition();
  none.steps.resolve.replay = 'none';
  const p = platform(), [tab] = await p.begin(none);
  tab.close();
  const game = await p.play(p.open(), none);
  assert.deepEqual([game.state.value, await game.save.restorable()], [3, true]);
  assert.equal(await game.save.restore(undefined, { manual: true }), true);
  assert.equal(game.state.value, 3);
});

test('an older call that was never answered, and later ones that were: said to be restorable, and restored', async () => {
  const p = platform(), [tab, first] = await p.begin();
  await p.running(tab, first);
  tab.close();
  p.disk.clear();
  const calls = p.transcript.contexts, stuck = calls.at(-1), vars = structuredClone(stuck.vars);
  vars.hg.operation += 'x';
  calls.push({ role: 'user', seq: stuck.seq + 1, callId: 'late', vars },
    { role: 'assistant', seq: stuck.seq + 2, callId: 'late', status: 'complete', settled: true, charged: 2, toolCall: { valid: true, name: 'move', args: { by: 3 } } });
  const game = await p.play(p.open());
  assert.equal(await game.save.earlier(), 'some');
  assert.equal(await game.save.restore(undefined, { manual: true }), true);
  assert.equal(game.state.value, 6);
});

// Known limit: on a page opened less than two minutes ago, calls another page made since cannot be told
// from older ones when the records could not be read as this page opened, or when it came from another
// chat; and slots.startNew() passes over them. Saving only over the version read will keep that save.
const limit = { todo: 'the other page\'s save is written over until saves carry a version' };
for (const how of ['the records could not be read as the page opened', 'the page came from another chat', 'slots.startNew()']) test(`another page played just now, and ${how}: its save stays`, limit, async () => {
  const p = platform(), go = chats(p), tab = p.open(), { list } = tab.sdk.context;
  let down = how.startsWith('the records');
  tab.sdk.context.list = async (...args) => { if (down) throw Object.assign(new Error('offline'), { code: 'NETWORK' }); return list(...args); };
  if (how.startsWith('the page')) { go('lobby'); }
  // An older game of this chat, so that there is something to read.
  const game = await p.play(tab);
  await sleep(40);
  if (how.startsWith('the page')) go('opaque');
  const other = await p.play(p.open());
  other.save.startNew();
  for (let i = 0; i < 3; i++) await other.turn.run(step);
  await other.save.checkpoint();
  down = false;
  if (how.startsWith('the page')) { go('opaque', tab); await sleep(3300); }
  if (how.startsWith('slots')) await game.slots.startNew(); else game.save.startNew();
  await game.turn.run(step).catch(() => null);
  await game.save.checkpoint();
  await sleep(40);
  assert.equal((await p.play(p.open())).state.value, 9);
});
