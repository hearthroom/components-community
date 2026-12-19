// The stage states its save limits through sdk.save.limits(): { maxKeys, maxValueBytes,
// maxTotalBytes }. A host without that method keeps one value under 64 KB (save-budget.test.mjs
// covers that, unchanged). Since 2026-12-20 the stage allows 1 MB per value and 1 MB across
// every key of the card: a game uses the room the other keys leave, and a turn that would not
// fit is refused before it is sent, not by the stage after it was paid for.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { readSaveLimits } from '../src/save-limits.mjs';
import { definition, fixture, model } from '../conformance/fixture.mjs';
import { noise } from './stored-noise.mjs';

const MB = 1024 * 1024;
const bytesOf = (value) => new TextEncoder().encode(JSON.stringify(value) ?? '').length;

// The stage's rule (moonstage create-sdk.ts save.set): a value over maxValueBytes, a new key past
// maxKeys, or every other key plus this value past maxTotalBytes is refused with INVALID_ARGS.
function platform(limits = { maxKeys: 10, maxValueBytes: MB, maxTotalBytes: MB }) {
  const f = fixture();
  const set = f.sdk.save.set;
  f.sdk.save.limits = () => ({ ...limits });
  f.sdk.save.set = async (key, value) => {
    const size = bytesOf(value);
    if (size > limits.maxValueBytes) throw Object.assign(new Error('save value is too large'), { code: 'INVALID_ARGS' });
    if (!f.stored.has(key) && f.stored.size >= limits.maxKeys) throw Object.assign(new Error('too many save keys'), { code: 'INVALID_ARGS' });
    let others = 0;
    for (const [k, v] of f.stored) if (k !== key) others += bytesOf(v);
    if (others + size > limits.maxTotalBytes) throw Object.assign(new Error('save quota exceeded'), { code: 'INVALID_ARGS' });
    return set(key, value);
  };
  let sent = 0;
  f.sdk.context.run = async (_id, vars) => {
    sent += 1;
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, settled: true, status: 'complete', charged: 2 });
    return { ...model(3), callId };
  };
  return { f, sent: () => sent, total: () => [...f.stored.values()].reduce((n, v) => n + bytesOf(v), 0) };
}

// noise() barely compresses, so the slot really stores about this many bytes.
const bigDefinition = (bytes) => definition({ initial: (seed) => ({ seed, value: 0, data: noise(bytes, 31) }) });

test('a slot holding far more than 64 KB plays, saves and reopens when the stage allows 1 MB', async () => {
  const { f, sent } = platform();
  const def = bigDefinition(200 * 1024);
  const game = createGame(def, f.sdk, { seed: 'big', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew('big'), true);
  const first = await game.turn.run([{ step: 'resolve' }]);
  assert.deepEqual(first.rows.map((r) => [r.status, r.error ?? null]), [['applied', null]], JSON.stringify(first.rows));
  await game.save.checkpoint();
  const slot = [...f.stored.keys()].find((key) => /^hg-s\d$/.test(key));
  assert.ok(bytesOf(f.stored.get(slot)) > 128 * 1024, 'the slot stores more than two of the old limit');

  const again = createGame(def, f.sdk, { seed: 'other', slots: true });
  assert.equal(await again.save.restore(), true);
  assert.equal(again.state.value, 3);
  assert.equal((await again.turn.run([{ step: 'resolve' }])).rows.at(-1).status, 'applied');
  assert.equal(again.state.value, 6);
  assert.equal(sent(), 2);
});

test('the room other keys take counts: a turn that would pass the 1 MB total is refused before it is sent', async () => {
  const { f, sent, total } = platform();
  // Something else the card keeps, beside the game's slot.
  f.stored.set('notes', noise(900 * 1024, 5));
  const def = bigDefinition(150 * 1024);
  const game = createGame(def, f.sdk, { seed: 'full', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew('full'), true);
  let over = null;
  game.on?.('save:over-budget', (event) => { over = event; });
  const outcome = await game.turn.run([{ step: 'resolve' }]).then((r) => r.rows.at(-1)?.error ?? r.rows.at(-1)?.status, (e) => e?.code);
  assert.equal(outcome, 'save_over_budget');
  assert.equal(sent(), 0, 'nothing was sent');
  assert.ok(over, 'the game says the save is over its budget');
  assert.ok(total() <= MB, 'the stage was never asked to pass its total');

  // Once the other key is gone the same game plays.
  f.stored.delete('notes');
  const played = await game.turn.run([{ step: 'resolve' }]);
  assert.equal(played.rows.at(-1).status, 'applied', JSON.stringify(played.rows));
  assert.equal(sent(), 1);
});

test('usage is measured against the room the slot really has', async () => {
  const { f } = platform();
  f.stored.set('notes', noise(780 * 1024, 6));
  const def = bigDefinition(200 * 1024);
  const game = createGame(def, f.sdk, { seed: 'use', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew('use'), true);
  const usage = [];
  game.on?.('save:usage', (event) => usage.push(event));
  await game.turn.run([{ step: 'resolve' }]);
  await game.save.checkpoint();
  const slot = [...f.stored.keys()].find((key) => /^hg-s\d$/.test(key));
  const room = MB - bytesOf(f.stored.get('notes'));
  const expected = Math.round((bytesOf(f.stored.get(slot)) / room) * 100);
  assert.ok(expected >= 80, `the slot fills ${expected}% of what is left`);
  assert.equal(usage.at(-1)?.percent, expected);
  const row = game.slots.list().find((r) => r.key === slot);
  assert.equal(row.percent, Math.min(100, expected));
});

// Without save slots the save layer writes several keys (index, snapshot chunks, journal), so
// each keeps to an even share of the total (here 400 KB / 10 keys = 40 KB): together they
// never pass it, whatever the value limit says.
test('without save slots a game that fits each key\'s even share of the total plays turn after turn', async () => {
  const { f, sent, total } = platform({ maxKeys: 10, maxValueBytes: MB, maxTotalBytes: 400 * 1024 });
  const game = createGame(bigDefinition(30 * 1024), f.sdk, { seed: 'plain' });
  await game.save.restore();
  assert.equal(game.save.startNew('plain'), true);
  for (let i = 0; i < 6; i++) {
    const r = await game.turn.run([{ step: 'resolve' }]);
    assert.equal(r.rows.at(-1).status, 'applied', JSON.stringify(r.rows));
    await game.save.checkpoint();
    for (const [key, value] of f.stored) assert.ok(bytesOf(value) <= 40 * 1024, `${key} keeps to 40 KB`);
    assert.ok(total() <= 400 * 1024);
  }
  assert.equal(sent(), 6);
});

test('without save slots a turn whose journal would pass its key\'s even share is refused before it is sent', async () => {
  const { f, sent } = platform({ maxKeys: 10, maxValueBytes: MB, maxTotalBytes: 400 * 1024 });
  const game = createGame(bigDefinition(45 * 1024), f.sdk, { seed: 'plain' });
  await game.save.restore();
  assert.equal(game.save.startNew('plain'), true);
  const outcome = await game.turn.run([{ step: 'resolve' }]).then((r) => r.rows.at(-1)?.error ?? r.rows.at(-1)?.status, (e) => e?.code);
  assert.equal(outcome, 'save_over_budget');
  assert.equal(sent(), 0, 'nothing was sent');
  for (const [key, value] of f.stored) assert.ok(bytesOf(value) <= 40 * 1024, `${key} keeps to 40 KB`);
});

test('limits come from the stage when it states them, and fall back to one 64 KB value when it does not', () => {
  const limits = { maxKeys: 10, maxValueBytes: MB, maxTotalBytes: MB };
  assert.deepEqual(readSaveLimits({ limits: () => limits }), limits);
  const old = { maxKeys: 10, maxValueBytes: 64 * 1024, maxTotalBytes: null };
  assert.deepEqual(readSaveLimits({}), old, 'an older stage has no limits()');
  assert.deepEqual(readSaveLimits({ limits: () => { throw Object.assign(new Error('denied'), { code: 'HOST_DENIED' }); } }), old);
  assert.deepEqual(readSaveLimits({ limits: () => ({ maxValueBytes: 'lots' }) }), old, 'a shape it cannot use');
  assert.deepEqual(readSaveLimits({ limits: () => ({ maxKeys: 10, maxValueBytes: MB }) }), { maxKeys: 10, maxValueBytes: MB, maxTotalBytes: null });
});

// Review 12-20: without slots the even share must leave out what the card's own keys (and any
// key game-core does not write in this mode) already take, or a paid turn's save is refused.
test('without save slots the card\'s own keys count too: a turn that would pass the total is refused before it is sent', async () => {
  const { f, sent, total } = platform();
  f.stored.set('notes', noise(1010 * 1024, 7));
  const game = createGame(bigDefinition(30 * 1024), f.sdk, { seed: 'own' });
  await game.save.restore();
  assert.equal(game.save.startNew('own'), true);
  const outcome = await game.turn.run([{ step: 'resolve' }]).then((r) => r.rows.at(-1)?.error ?? r.rows.at(-1)?.status, (e) => e?.code);
  assert.equal(outcome, 'save_over_budget');
  assert.equal(sent(), 0, 'nothing was sent');
  assert.ok(total() <= MB);
  f.stored.delete('notes');
  assert.equal((await game.turn.run([{ step: 'resolve' }])).rows.at(-1).status, 'applied');
  assert.equal(sent(), 1);
});

for (const [label, options] of [['save slots', { slots: true }], ['no save slots', {}]]) test(`a checkpoint the stage refuses for its total reads as over budget, not as denied (${label})`, async () => {
  const { f } = platform();
  const game = createGame(bigDefinition(30 * 1024), f.sdk, { seed: 'late', ...options });
  await game.save.restore();
  assert.equal(game.save.startNew('late'), true);
  await game.turn.run([{ step: 'resolve' }]);
  // Something else fills the store between the check and the write.
  const set = f.sdk.save.set;
  f.sdk.save.set = async (key, value) => { f.stored.set('notes', noise(1000 * 1024, 8)); f.sdk.save.set = set; return set(key, value); };
  let over = null;
  game.on?.('save:over-budget', (event) => { over = event; });
  const result = await game.save.checkpoint();
  assert.equal(result?.ok, false);
  assert.equal(result?.reason, 'over-budget');
  assert.ok(over);
});
