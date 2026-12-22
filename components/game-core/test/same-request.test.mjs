// A request whose arrival is not known is only ever sent again as the very same request, so that
// whichever copy arrives first is the only one charged; and only when the player asks for it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { definition, fixture } from '../conformance/fixture.mjs';
import { die, offline, platform, rows, sleep, step, until } from './support/tabs.mjs';

const applied = [['applied', null, 2]];
const caps = [undefined, { maxCharge: 50 }];
const capName = (options) => (options ? 'with a cap' : 'without a cap');

/** A page sent a turn that never reached the platform, and went away. land() delivers it late. */
async function lostRequest({ steps = 1, options, def } = {}) {
  const p = platform();
  const [A, a] = await p.begin(def);
  const { run } = A.sdk.context;
  let lost = null;
  A.sdk.context.run = (...args) => { lost = args; return new Promise(() => {}); };
  void a.turn.run(Array(steps).fill(step[0]), options).catch(() => {});
  await until(() => lost, 'the request');
  A.close();
  // A closed batch turns the late request away.
  const land = () => { if (!lost[2].batch || !p.closed.has(lost[2].batch)) void run(...lost); };
  return { p, lost, land };
}
const check = async (p, def) => {
  const tab = p.open();
  const game = await p.play(tab, def);
  assert.equal((await game.turn.resume({ manual: true })).rows.at(-1).error, 'confirmation_required');
  return [tab, game];
};

for (const steps of [1, 3]) for (const options of caps) for (const arrives of ['never', 'before the player confirms', 'after the player confirms']) {
  test(`a request that had not arrived is sent only once confirmed, and paid once (${steps} steps, ${capName(options)}; it arrives ${arrives})`, async () => {
    const { p, land } = await lostRequest({ steps, options });
    const [, b] = await check(p);
    assert.equal(p.ops.size, 1, 'nothing is sent before the player confirms');
    if (arrives.startsWith('before')) land();
    const sent = await b.turn.retry();
    if (arrives.startsWith('after')) land();
    await sleep(20);
    assert.ok(sent.rows.every((row) => row.status === 'applied'), JSON.stringify(sent.rows));
    assert.deepEqual([b.state.value, p.ops.size, b.locked], [3 + 3 * steps, 1 + steps, null], 'one call per step');
  });
}

test('the page reloads between the check and the retry: still the same request', async () => {
  const { p, land } = await lostRequest();
  await check(p);
  const c = await p.play(p.open());
  if (c.turn.pending()) await c.turn.resume({ manual: true });
  assert.deepEqual(rows(await c.turn.retry()), applied);
  land();
  assert.deepEqual([p.ops.size, c.state.value], [2, 6]);
});

test('the confirmed request is the very same one; if it fails, the next try is a request of its own', async () => {
  const { fallback: _, ...resolve } = definition().steps.resolve;
  const def = definition({ steps: { resolve } });
  const { p, lost } = await lostRequest({ def });
  const [B, b] = await check(p, def);
  B.hang = true;
  const failing = b.turn.retry();
  await until(() => p.ops.size === 2, 'the request');
  assert.equal(p.last.opts.idempotencyKey, lost[2].idempotencyKey);
  assert.deepEqual(p.last.vars, lost[1]);
  p.last.settle(0, { status: 'failed', toolCall: null, reasonCode: 'upstream_error' });
  B.hang = false;
  assert.notEqual((await failing).rows.at(-1).status, 'applied');
  assert.equal((await b.turn.retry()).rows.at(-1).status, 'applied');
  assert.equal(p.ops.size, 3, 'a new key, or the platform would answer with the failure again');
});

test('a retry whose history read fails keeps the same request for the next one', async () => {
  const { p, land } = await lostRequest();
  const [B, b] = await check(p);
  const { list } = B.sdk.context;
  B.sdk.context.list = async () => { throw offline(); };
  const failed = await b.turn.retry().catch((error) => error);
  assert.equal(p.ops.size, 1, JSON.stringify(failed));
  assert.notEqual(b.turn.pending?.()?.charge ?? 'unknown', 'none', 'the first request may still be charged');
  B.sdk.context.list = list;
  assert.deepEqual(rows(await b.turn.retry()), applied);
  land();
  await sleep(20);
  assert.equal(p.ops.size, 2, 'the late original is the same call');
});

test('a retry with a charge limit is held to it', async () => {
  const { p } = await lostRequest();
  const [, b] = await check(p);
  const out = await b.turn.retry({ maxCharge: 1 });
  assert.equal(out.rows.at(-1).error, 'budget_exceeded');
  assert.equal(p.ops.size, 1);
});

test('a retry that loses its answer too stays pending, over a reload as well', async () => {
  const { p, land } = await lostRequest();
  const [B, b] = await check(p);
  B.sdk.context.run = async () => { throw offline(); };
  assert.equal((await b.turn.retry()).rows.at(-1).status, 'unknown');
  const c = await p.play(p.open());
  assert.ok(c.turn.pending(), 'kept to be checked');
  assert.equal((await c.turn.resume({ manual: true })).rows.at(-1).error, 'confirmation_required');
  assert.equal(p.ops.size, 1, 'a check sends nothing');
  assert.deepEqual(rows(await c.turn.retry()), applied);
  land();
  await sleep(20);
  assert.deepEqual([p.ops.size, c.state.value], [2, 6]);
});

test('a retry cancelled on its way is not sent by a check after a reload', async () => {
  const { p } = await lostRequest();
  const [B, b] = await check(p);
  let sent = 0;
  B.sdk.context.run = () => { sent++; return new Promise(() => {}); };
  void b.turn.retry().catch(() => {});
  await until(() => sent, 'the retry');
  await b.turn.cancel();
  await sleep(20);
  const c = await p.play(p.open());
  for (let i = 0; i < 2; i++) await c.turn.resume({ manual: true });
  assert.deepEqual([p.ops.size, c.state.value], [1, 3]);
});

test('a retry refused for lack of credits goes out as the same request once there are some', async () => {
  const { p, land } = await lostRequest();
  const [B, b] = await check(p);
  const { run } = B.sdk.context;
  B.sdk.context.run = async () => { throw Object.assign(new Error('no'), { code: 'INSUFFICIENT' }); };
  assert.deepEqual(rows(await b.turn.retry()), [['stopped', 'INSUFFICIENT', 0]]);
  B.sdk.context.run = run;
  assert.deepEqual(rows(await b.turn.retry()), applied);
  land();
  await sleep(20);
  assert.equal(p.ops.size, 2);
});

test('stopped before the retry goes out: nothing is sent, and the next retry is still the same request', async () => {
  const { p, lost, land } = await lostRequest();
  const [B, b] = await check(p);
  const { list } = B.sdk.context;
  B.sdk.context.list = async (...args) => { b.turn.stop(); return list(...args); };
  const out = await b.turn.retry();
  assert.equal(p.ops.size, 1, JSON.stringify(out));
  assert.equal(out.rows.at(-1).error, 'stopped');
  B.sdk.context.list = list;
  assert.deepEqual(rows(await b.turn.retry()), applied);
  assert.equal(p.last.opts.idempotencyKey, lost[2].idempotencyKey);
  land();
  await sleep(20);
  assert.equal(p.ops.size, 2);
});

for (const charged of [0, 2]) test(`an answer whose call is not on the list is not asked for again and again (charged ${charged})`, async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const { call } = await p.running(A, a);
  A.close();
  call.settle(7, { charged });
  p.transcript.contexts.splice(-2); // another tab moved the stream to an earlier save
  const [, b] = await check(p);
  assert.equal((await b.turn.retry()).rows.at(-1).status, 'unknown');
  assert.equal(p.ops.size, 2, 'the same request, answered as before');
  // Also after a reload: that it was answered is on record.
  const c = await p.play(p.open());
  const checked = (await c.turn.resume({ manual: true })).rows.at(-1);
  assert.deepEqual([checked.status, checked.error, checked.charged],
    charged ? ['failed', 'discarded', 2] : ['stopped', 'confirmation_required', null]);
  assert.deepEqual(rows(await c.turn.retry()), applied);
  assert.deepEqual([p.ops.size, c.state.value, c.locked], [3, 6, null]);
});

// ── ai.call: one step outside a turn ──
async function direct() {
  const f = fixture();
  const game = createGame(definition(), f.sdk, { seed: 'seed' });
  await game.save.restore();
  const ops = new Map();
  let reply = true;
  f.sdk.context.run = async (_context, vars, opts) => {
    const known = ops.get(opts.idempotencyKey);
    if (!known && f.offline) throw offline();
    const op = known ?? { vars: structuredClone(vars) };
    ops.set(opts.idempotencyKey, op);
    if (known) assert.deepEqual(vars, op.vars, 'the very same request');
    f.sent?.();
    if (!reply) throw offline();
    return { text: 'ok', status: 'complete', charged: 2, settled: true, callId: 'c1', toolCall: { valid: true, name: 'move', args: { by: 3 } } };
  };
  return { f, game, ops, replies: (value) => { reply = value; } };
}

for (const stopped of [true, false]) test(`ai.call: a lost answer ${stopped ? 'at the moment of a stop' : 'on a dead line'} is taken back by the same call made again`, async () => {
  const { f, game, ops, replies } = await direct();
  replies(false);
  if (stopped) f.sent = () => game.turn.stop();
  const lost = await game.ai.call('resolve', null);
  assert.deepEqual([lost.status, lost.charged, game.state.value], ['unknown', null, 0]);
  f.sent = null;
  replies(true);
  assert.deepEqual([(await game.ai.call('resolve', null)).status, game.state.value], ['applied', 3]);
  assert.equal(ops.size, 1, 'one call, charged once');
  assert.equal((await game.ai.call('resolve', null)).status, 'applied');
  assert.equal(ops.size, 2, 'its answer is in: the next one is a call of its own');
});

test('ai.call: nothing is sent after a stop, and another input or a moved game is another call', async () => {
  const { f, game, ops, replies } = await direct();
  replies(false);
  let sent = 0;
  f.sent = () => { sent++; game.turn.stop(); };
  await game.ai.call('resolve', null);
  assert.equal(sent, 1);
  f.sent = null;
  replies(true);
  await game.ai.call('resolve', { other: true });
  assert.equal(ops.size, 2);
  replies(false);
  await game.ai.call('resolve', null);
  replies(true);
  game.dispatch('move', { by: 1 });
  await game.ai.call('resolve', null);
  assert.equal(ops.size, 4);
});

test('the line drops under a retry and its save: it stays to be checked on the same page, and is paid once', async () => {
  const { p, land } = await lostRequest();
  const [B, b] = await check(p);
  const { run } = B.sdk.context;
  B.sdk.context.run = async () => { B.fail = offline; throw offline(); };
  assert.equal(rows(await b.turn.retry()).at(-1)[0], 'unknown');
  assert.ok(b.turn.pending());
  B.sdk.context.run = run;
  B.fail = null;
  await assert.rejects(b.turn.run(step), { code: 'not_ready' });
  land();
  await sleep(20);
  assert.deepEqual(rows(await b.turn.resume({ manual: true })), applied);
  assert.deepEqual([b.state.value, p.ops.size, b.locked], [6, 2, null]);
});

for (const replay of [undefined, 'none']) test(`a retry reported as applied is saved by then, without room for a record (replay ${replay ?? 'as usual'})`, async () => {
  const def = replay && definition({ steps: { resolve: { ...definition().steps.resolve, replay } } });
  const p = platform({ own: 7 });
  const [A, a] = await p.begin(def);
  await a.slots.saveAs('hg-s1');
  const { run } = A.sdk.context;
  A.sdk.context.run = async () => { throw offline(); };
  assert.equal(rows(await a.turn.run(step)).at(-1)[0], 'unknown');
  assert.equal((await a.turn.resume({ manual: true })).rows.at(-1).error, 'confirmation_required');
  A.sdk.context.run = run;
  assert.deepEqual(rows(await a.turn.retry()), applied);
  die(A);
  const b = await p.play(p.open(), def);
  await b.turn.resume({ manual: true });
  assert.deepEqual([b.state.value, p.disk.has('hg-live'), b.locked], [6, false, null]);
  assert.deepEqual(rows(await b.turn.run(step)), applied);
});

for (const kind of ['a turn', 'ai.call']) test(`stopped while the request waits for the page's own rate limit: it is not sent again (${kind})`, async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const { run } = A.sdk.context;
  let sent = 0;
  const failing = async () => { sent++; throw offline(); };
  // The page sends 30 a minute; the lost request takes the last two.
  A.sdk.context.run = async () => { sent++; return { status: 'failed', text: '', charged: 0, settled: true, toolCall: null }; };
  for (let i = 0; i < 27; i++) await a.ai.call('resolve', { i });
  A.sdk.context.run = failing;
  if (kind === 'a turn') {
    await a.turn.run(step);
    await a.turn.resume({ manual: true });
  } else assert.equal((await a.ai.call('resolve', null)).status, 'unknown');
  A.sdk.context.run = (...args) => { sent++; return run(...args); };
  assert.equal(sent, 29);
  const again = kind === 'a turn' ? a.turn.retry() : a.ai.call('resolve', null);
  await sleep(50);
  a.turn.stop();
  await again;
  assert.deepEqual([sent, p.ops.size], [29, 1], 'nothing went out');
});

test('a repair request is sent again word for word', async () => {
  const p = platform();
  const [A, a] = await p.begin();
  const { run } = A.sdk.context;
  let lost = null;
  A.sdk.context.run = (...args) => {
    if (p.ops.size === 2) { lost = args; return new Promise(() => {}); }
    A.hang = true;
    const answer = run(...args);
    p.last.settle(0);
    return answer;
  };
  void a.turn.run(step).catch(() => {});
  await until(() => lost, 'the repair request');
  assert.ok(lost[1].hgRepair);
  A.close();
  const B = p.open();
  const b = await p.play(B);
  assert.equal((await b.turn.resume({ manual: true })).rows.at(-1).error, 'confirmation_required');
  const out = await b.turn.retry();
  assert.equal(out.rows.at(-1).status, 'applied');
  assert.deepEqual([p.last.opts.idempotencyKey, p.last.vars], [lost[2].idempotencyKey, lost[1]]);
  assert.deepEqual([b.state.value, p.ops.size], [6, 3]);
});
