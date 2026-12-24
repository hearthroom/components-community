// A save played on more than one way: the ways hold different calls of a seat, and the one a load goes
// back to may hold newer calls than the one it leaves. What is missing then is not the end of the list
// but a gap in it. The game must play on, and a call that goes missing later must still be noticed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CHANNEL_MARK, channelSystem } from '../src/channel.mjs';
import { decodeSlot, encodeSlot } from '../src/slot-codec.mjs';
import { channelDefinition, seat } from './support/channel-game.mjs';
import { createChannelHost, withChannel } from './support/channel-sdk.mjs';
import { die, platform, rows, step } from './support/tabs.mjs';

const applied = [['applied', null, 2]];

function streamPlatform() {
  const p = platform();
  const host = createChannelHost();
  const { open, play } = p;
  p.host = host;
  p.open = () => open({ wrap: (sdk) => withChannel(sdk, { contexts: [{ ...seat, contextBudget: 1e6 }], host }) });
  p.play = (tab, def = channelDefinition()) => play(tab, def);
  return p;
}
async function plays(game, from) {
  for (const value of [from + 3, from + 6]) {
    assert.deepEqual(rows(await game.turn.run(step)), applied);
    assert.deepEqual([game.state.value, game.locked], [value, null]);
  }
}
const marks = (p) => decodeSlot(p.disk.get('hg-s0')).body.keys[CHANNEL_MARK];
/** The page is closed and the card opened again. */
async function again(p, tab) {
  tab.close();
  const next = p.open();
  return [next, await p.play(next)];
}

/** hg-s3 played on two ways, `calls` calls at a time: hg-s5 is the second way, and hg-s6 the first one
 * played on after it, so it holds newer calls than hg-s5 and not those of hg-s5. The page plays hg-s5. */
async function twoWays(p, calls = 1) {
  const [A, a] = await p.begin();
  const on = async () => { for (let i = 0; i < calls; i++) assert.deepEqual(rows(await a.turn.run(step)), applied); };
  await a.slots.saveAs('hg-s3');
  await on();
  await a.slots.saveAs('hg-s4');
  await a.slots.load('hg-s3');
  await on();
  await a.slots.saveAs('hg-s5');
  await a.slots.load('hg-s4');
  await on();
  await a.slots.saveAs('hg-s6');
  await a.slots.load('hg-s5');
  return [A, a, 3 + 6 * calls];
}
/** The store as 1.9.1 to 1.9.15 leave it: only what is missing after the last call listed is noted. */
function byOlderVersion(p) {
  const { header, body } = decodeSlot(p.disk.get('hg-s0'));
  delete body.keys[CHANNEL_MARK].gaps;
  p.disk.set('hg-s0', encodeSlot(header, body));
}

for (const [missing, calls] of [['one call', 1], ['several calls', 3]]) {
  test(`${missing} missing in the middle after a load: the game plays on, and again after a reload`, async () => {
    const p = streamPlatform();
    let [A, a, value] = await twoWays(p, calls);
    await a.slots.load('hg-s6');
    [A, a] = await again(p, A);
    assert.equal(a.state.value, value);
    const sent = p.sends;
    await plays(a, value);
    await a.save.checkpoint();
    [A, a] = await again(p, A);
    await plays(a, value + 6);
    assert.deepEqual([p.sends - sent, p.ops.size], [4, p.sends], 'no call was sent twice');
  });
}

test('one call missing in the middle after a load, and the page stays open: the game plays on', async () => {
  const p = streamPlatform();
  let [A, a, value] = await twoWays(p);
  // The save of the way being left now names the newest call on it, as after another seat's turn.
  await a.save.checkpoint();
  [A, a] = await again(p, A);
  await a.slots.load('hg-s6');
  const sent = p.sends;
  await plays(a, value);
  assert.deepEqual([p.sends - sent, p.ops.size], [2, p.sends]);
});

for (const reload of [false, true]) test(`three ways of one match, back and forth${reload ? ', with a reload after each load' : ''}: every one plays on`, async () => {
  const p = streamPlatform();
  let [A, a] = await p.begin();
  await a.slots.saveAs('hg-s3');
  const at = {};
  for (const key of ['hg-s4', 'hg-s5', 'hg-s6']) {
    await a.slots.load('hg-s3');
    assert.deepEqual(rows(await a.turn.run(step)), applied);
    await a.slots.saveAs(key);
    at[key] = a.state.value;
  }
  // A page writes only so often in a minute: opened again here, and fewer loads on one page.
  [A, a] = await again(p, A);
  for (const key of ['hg-s4', 'hg-s6', 'hg-s5', 'hg-s4', ...(reload ? ['hg-s5', 'hg-s6', 'hg-s4'] : [])]) {
    await a.slots.load(key);
    if (reload) [A, a] = await again(p, A);
    assert.deepEqual([key, a.state.value, a.locked], [key, at[key], null]);
    assert.deepEqual(rows(await a.turn.run(step)), applied);
    at[key] = a.state.value;
    await a.slots.saveAs(key, { overwrite: true });
  }
  assert.equal(p.ops.size, p.sends);
});

test('a save an older version locked plays on after a reload: nothing is lost, nothing charged twice', async () => {
  const p = streamPlatform();
  let [A, a, value] = await twoWays(p);
  await a.slots.load('hg-s6');
  A.close();
  byOlderVersion(p);
  [A, a] = await again(p, A);
  assert.equal(a.state.value, value);
  const sent = p.sends;
  // The card may save at once, before the listing has been read again.
  assert.equal((await a.save.checkpoint()).ok, true);
  await plays(a, value);
  assert.deepEqual([p.sends - sent, p.ops.size], [2, p.sends]);
  await a.save.checkpoint();
  assert.equal(typeof marks(p).gaps, 'object', 'the leniency ends with the first write');
});

test('the listing cannot be read when such a save is opened: nothing is excused or noted, and the next opening plays on', async () => {
  const p = streamPlatform();
  let [A, a, value] = await twoWays(p);
  await a.slots.load('hg-s6');
  A.close();
  byOlderVersion(p);
  const B = p.open();
  let fails = 1;
  B.afterList = () => { if (fails) { fails -= 1; throw Object.assign(new Error('offline'), { code: 'NETWORK' }); } };
  const b = await p.play(B);
  const sent = p.sends;
  await b.turn.run(step).catch(() => {});
  assert.deepEqual([fails, p.sends], [0, sent]);
  assert.equal(marks(p).gaps, undefined);
  [A, a] = await again(p, B);
  assert.equal(a.state.value, value);
  await plays(a, value);
});

for (const older of [false, true]) test(`a call that goes missing after the load is still noticed${older ? ', also on an older version\'s save' : ''}`, async () => {
  const p = streamPlatform();
  let [A, a, value] = await twoWays(p);
  await a.slots.load('hg-s6');
  [A, a] = await again(p, A);
  await plays(a, value);
  await a.save.checkpoint();
  die(A);
  if (older) byOlderVersion(p);
  p.transcript.contexts.splice(-2);
  [A, a] = await again(p, A);
  const sent = p.sends;
  await a.turn.run(step).catch(() => {});
  assert.deepEqual([p.sends, a.locked], [sent, 'progress_unverified']);
});

test('an older version\'s save whose last call went missing under a newer call of another page: still noticed', async () => {
  const p = streamPlatform();
  let [A, a, value] = await twoWays(p);
  await a.slots.load('hg-s6');
  [A, a] = await again(p, A);
  await plays(a, value);
  await a.save.checkpoint();
  die(A);
  byOlderVersion(p);
  const pair = p.transcript.contexts.splice(-2);
  p.transcript.contexts.push(...pair.map((entry) => ({ ...entry, seq: entry.seq + 2, callId: 'elsewhere', ...(entry.vars ? { vars: { ...entry.vars, hg: { ...entry.vars.hg, operation: 'elsewhere' } } } : {}) })));
  [A, a] = await again(p, A);
  const sent = p.sends;
  await a.turn.run(step).catch(() => {});
  assert.equal(p.sends, sent);
  assert.ok(a.locked);
});

test('a loaded way is sent only what was said on it', async () => {
  const p = streamPlatform();
  let [A, a, value] = await twoWays(p);
  a.dispatch('note', { text: 'only on the way left behind' });
  await plays(a, a.state.value);
  await a.slots.load('hg-s6');
  [A, a] = await again(p, A);
  await plays(a, value);
  assert.doesNotMatch(JSON.stringify([p.host.lastRun.input, p.host.lastRun.history]), /left behind/);
});

/** The stream layer alone, over seats whose calls are listed as the test says. saved: the calls the save
 * itself names; seats: with those the page has read. gate.wait holds the listing back. */
function layer(mark, seats, saved = seats) {
  const keys = new Map(mark ? [[CHANNEL_MARK, mark]] : []);
  const active = { conversation: 'c', keys };
  const listed = {}, gate = {};
  const sdk = { capabilities: () => ({ channels: true }), channel: { append: async () => {}, restore: async () => {} } };
  const channel = channelSystem({ channel: { outbox: () => null } }, sdk, { active: () => active },
    { seats: (options) => ({ ...(options?.saved ? saved : seats) }), listing: async () => { await gate.wait; return structuredClone(listed); } });
  return { channel, keys, listed, gate };
}
const excused = (channel, key, upTo, listed) => Array.from({ length: upTo }, (_, i) => i + 1).filter((n) => channel.leftBehind(key, n, listed));

test('every seat has its own: gaps, the end of the list, both, all of it, or nothing', async () => {
  const { channel, keys, listed } = layer(null, { one: 6, several: 10, end: 8, both: 9, gone: 4, whole: 4 });
  Object.assign(listed, { one: [1, 2, 5, 6], several: [1, 4, 5, 8, 9, 10], end: [1, 2, 3, 4], both: [1, 2, 5, 6], whole: [1, 2, 3, 4] });
  channel.owe({ seq: 1, token: 'cp1' });
  await channel.settle();
  const seen = Object.fromEntries(['one', 'several', 'end', 'both', 'gone', 'whole'].map((key) => [key, excused(channel, key, 12)]));
  assert.deepEqual(seen, { one: [3, 4], several: [2, 3, 6, 7], end: [5, 6, 7, 8], both: [3, 4, 7, 8, 9], gone: [1, 2, 3, 4], whole: [] });
  // `left` stays as versions before 1.9.16 read it.
  assert.deepEqual(keys.get(CHANNEL_MARK).left, { end: [4, 8], both: [6, 9], gone: [0, 4] });
});

test('an older note is completed only for calls the save names: what the page has read since does not count', async () => {
  const { channel, listed } = layer({ seq: 1, left: {} }, { a: 14 }, { a: 10 });
  // Call 10 went missing under calls 13 and 14, which this save does not know.
  Object.assign(listed, { a: [1, 2, 5, 6, 13, 14] });
  await channel.reread();
  assert.deepEqual(excused(channel, 'a', 14), [3, 4]);
});

test('an older note is completed with the gaps only: calls missing after the last one listed stay unexcused', async () => {
  const older = { seq: 1, left: { b: [6, 8] } };
  const { channel, keys, listed } = layer(older, { a: 12, b: 10, c: 6 });
  Object.assign(listed, { a: [1, 2, 5, 6, 13, 14], b: [1, 2, 5, 6], c: [1, 2, 5, 6] });
  await channel.reread();
  assert.deepEqual([excused(channel, 'a', 14), excused(channel, 'b', 14), excused(channel, 'c', 14)], [[3, 4], [3, 4, 7, 8], [3, 4]]);
  assert.deepEqual(keys.get(CHANNEL_MARK).left, older.left);
  // Once only: what goes missing from now on is noticed.
  listed.c = [1, 6];
  await channel.reread();
  assert.deepEqual(excused(channel, 'c', 6), [3, 4]);
});

test('while an older note is being completed: only a call under a newer listed one is excused', async () => {
  const { channel, listed, gate } = layer({ seq: 1, left: {} }, { a: 6 });
  listed.a = [1, 2, 4];
  let go; gate.wait = new Promise((resolve) => { go = resolve; });
  const reading = channel.reread();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(excused(channel, 'a', 8, listed.a), [1, 2, 3]);
  go(); await reading;
  assert.deepEqual(excused(channel, 'a', 8, listed.a), [3]);
});
