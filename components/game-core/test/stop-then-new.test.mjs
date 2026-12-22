// A player stops a turn, saves a copy and starts a new game at once, as a save page offers it:
// two turns, a reload, two more, and the old match loaded again.
import assert from 'node:assert/strict';
import test from 'node:test';
import { channelDefinition, seat } from './support/channel-game.mjs';
import { createChannelHost, withChannel } from './support/channel-sdk.mjs';
import { platform, rows, sleep, step } from './support/tabs.mjs';

const applied = [['applied', null, 2]];

function streamPlatform() {
  const p = platform(), host = createChannelHost(), { open, play } = p;
  p.host = host;
  p.open = () => open({ wrap: (sdk) => withChannel(sdk, { contexts: [{ ...seat, contextBudget: 1e6 }], host }) });
  p.play = (tab, def = channelDefinition()) => play(tab, def);
  return p;
}

async function plays(p, game, from) {
  for (const v of [from + 3, from + 6]) { assert.deepEqual(rows(await game.turn.run(step)), applied); assert.deepEqual([game.state.value, game.locked], [v, null]); }
}

// The page's own two steps, tried again while the stopped call is not settled, like a player would.
async function copyThenNew(game) {
  for (let i = 0; ; i++) {
    try { await game.slots.saveAs(); break; } catch (e) { if (i > 100) throw e; await sleep(20); }
  }
  assert.equal(game.save.startNew('next'), true);
}

async function after(p, A, a) {
  assert.equal(a.state.value, 0);
  await plays(p, a, 0);
  assert.equal((await a.save.checkpoint()).ok, true);
  A.close();
  const b = await p.play(p.open());
  assert.equal(b.state.value, 6);
  await plays(p, b, 6);
  assert.equal(b.slots.list().length, 2, 'the old match is among the saves');
  const old = b.slots.list().find((x) => !x.current).key;
  await b.slots.load(old);
  await plays(p, b, b.state.value);
  assert.equal(p.ops.size, p.sends, 'nothing sent twice');
}

for (const twice of [false, true]) test(`stopped while the record is written, before the call is sent${twice ? ', first turn of a new match' : ''}`, async () => {
  const p = streamPlatform(), [A, a] = await p.begin();
  if (twice) { await a.slots.saveAs(); await a.slots.remove(a.slots.list().find((x) => !x.current).key); a.save.startNew('second'); }
  const { append, restore } = p.host.channel; let reached = false, release; const gate = new Promise((r) => { release = r; });
  const hold = (f) => async (...x) => { p.host.channel.append = append; p.host.channel.restore = restore; const out = await f(...x); reached = true; await gate; return out; };
  p.host.channel.append = hold(append); if (twice) p.host.channel.restore = hold(restore);
  if (!twice) a.dispatch('note', { text: 'later' });
  const sent = p.sends, run = a.turn.run(step).catch((e) => e.code);
  for (let i = 0; !reached && i < 200; i++) await sleep(5);
  assert.ok(reached); a.turn.stop(); setTimeout(release, 60); await run;
  assert.equal(p.sends, sent, 'not sent');
  await copyThenNew(a);
  await after(p, A, a);
});

for (const late of [0, 120]) test(`stopped after the call was sent, answer ${late ? 'arrives later' : 'arrives at once'}`, async () => {
  const p = streamPlatform(), [A, a] = await p.begin();
  const { call, result } = await p.running(A, a);
  a.turn.stop(); setTimeout(() => call.settle(7), late);
  A.hang = false;
  await copyThenNew(a);
  await result;
  await after(p, A, a);
});

test('stopped after the call was sent, in the first turn of a new match', async () => {
  const p = streamPlatform(), [A, a] = await p.begin();
  a.save.startNew('second'); await sleep(50);
  const { call, result } = await p.running(A, a);
  a.turn.stop(); setTimeout(() => call.settle(7), 80); A.hang = false;
  await copyThenNew(a); await result;
  await after(p, A, a);
});
