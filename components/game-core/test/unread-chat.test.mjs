// The player turns to another chat and its records cannot be read: that is not a chat without a save.
import assert from 'node:assert/strict';
import test from 'node:test';
import { offline, platform, sleep, step } from './support/tabs.mjs';

async function twoChats() {
  const p = platform();
  const [tab, game] = await p.begin();
  const first = { ...p.transcript };
  const go = async (chat) => { Object.assign(p.transcript, chat); tab.f.emit('conversation:switch', { conversationId: chat.id }); await sleep(60); };
  await go({ id: 'second', messages: [], contexts: [], revision: '1' });
  await game.slots.startNew();
  await game.turn.run(step);
  game.dispatch('move', { by: 100 });
  await game.save.checkpoint();
  const second = { ...p.transcript };
  await go(first);
  assert.equal(game.state.value, 3);
  const told = [];
  game.on('save:missing', ({ type: _type, ...rest }) => told.push(rest));
  // which: the reads that fail while net.down is set.
  const net = { down: false };
  const cut = (group, name) => { const read = tab.sdk[group][name]; tab.sdk[group][name] = async (...args) => { if (net.down) throw offline(); return read(...args); }; };
  return { p, tab, game, first, second, go, told, net, cut };
}
const reads = { history: [['history', 'list']], archive: [['archive', 'list']], everything: [['history', 'list'], ['archive', 'list'], ['context', 'instances'], ['context', 'list']] };

for (const what of ['history', 'everything']) test(`${what} cannot be read: said to be unread, not missing, and the save is there once it can`, async () => {
  const { p, game, second, go, told, net, cut } = await twoChats();
  for (const read of reads[what]) cut(...read);
  const kept = new Map(p.disk);
  net.down = true;
  await go(second);
  assert.deepEqual(told, [{ localSlotMismatch: false, unread: true }]);
  assert.equal(await game.save.earlier(), 'unread');
  assert.equal(await game.save.restore(), false);
  assert.equal(told.length, 2);
  net.down = false;
  assert.equal(await game.save.restore(), true);
  assert.equal(game.state.value, 103);
  assert.deepEqual([...p.disk], [...kept]);
});

for (const what of ['history', 'archive', 'everything']) test(`a chat never played, ${what} cannot be read: unread until it can, then surely without a save`, async () => {
  const { game, go, told, net, cut } = await twoChats();
  for (const read of reads[what]) cut(...read);
  net.down = true;
  await go({ id: 'third', messages: [], contexts: [], revision: '1' });
  assert.deepEqual(told.at(-1), { localSlotMismatch: false, unread: true });
  net.down = false;
  assert.equal(await game.save.restore(), false);
  assert.deepEqual(told.at(-1), { localSlotMismatch: false });
  assert.equal(await game.save.earlier(), 'none');
});

for (const name of ['instances', 'list']) test(`a chat never played, its seats' records cannot be read (${name}): whether it has earlier progress is unread, not none`, async () => {
  const { game, go, told, net, cut } = await twoChats();
  cut('context', name);
  net.down = true;
  await go({ id: 'third', messages: [], contexts: [], revision: '1' });
  assert.deepEqual(told.at(-1), { localSlotMismatch: false });
  assert.equal(await game.save.earlier(), 'unread');
  net.down = false;
  assert.equal(await game.save.earlier(), 'none');
});

test('earlier progress in the records, and a chat with a save, are told apart', async () => {
  const { p, game, first, second, go } = await twoChats();
  await go(second);
  assert.equal(await game.save.earlier(), 'save');
  await go(first);
  // A fork: the records came along, the save did not.
  await go({ ...second, id: 'fork', contexts: structuredClone(second.contexts) });
  assert.equal(await game.save.earlier(), 'some');
  assert.equal(p.keys().length, 2);
});
