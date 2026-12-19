// A plan of four AI seats: three answers were paid and applied, then the server stopped
// answering, the fourth answer and every save failed, and the page was closed. The save still
// holds the game from before the plan. Reopened, the game takes the paid answers from the
// platform's records instead of locking as "newer progress" or asking for them again.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { canonical } from '../src/state.mjs';
import { definition, fixture } from '../conformance/fixture.mjs';

const SEATS = ['a', 'b', 'c', 'd'];
const offline = () => Object.assign(new Error('服務暫時無法回應，請稍後再試'), { name: 'SdkError', code: 'NETWORK' });

// One AI context per seat, like wolf6; each step moves by its seat's number.
function seats(overrides = {}) {
  const def = definition();
  const steps = Object.fromEntries(SEATS.map((seat) => [`vote_${seat}`,
    { version: 1, channel: 'context', context: `seat_${seat}`, tool: 'move', purpose: 'vote' }]));
  return { ...def, steps, ...overrides };
}
const plan = (from = 0) => SEATS.slice(from).map((seat) => ({ step: `vote_${seat}` }));

// A platform that keeps one call per idempotency key, refuses a reused key with other inputs
// (CONFLICT, nothing charged), records requests and answers per context, and can go down.
function platform() {
  const f = fixture();
  const net = { down: false, saveDown: false, dropAt: 0, lose: false };
  const byKey = new Map();
  const entries = new Map();
  let calls = 0;
  const by = { seat_a: 1, seat_b: 2, seat_c: 3, seat_d: 4 };
  f.sdk.context.instances = async () => SEATS.map((seat) => ({ context: `seat_${seat}`, instance: '', source: 'card' }));
  f.sdk.context.list = async (context) => {
    if (net.down) throw offline();
    return { entries: structuredClone(entries.get(context) ?? []), nextAfterSeq: 0 };
  };
  f.sdk.context.run = async (context, vars, opts) => {
    calls += 1;
    if (net.dropAt && calls === net.dropAt) net.down = true;
    const known = byKey.get(opts.idempotencyKey);
    if (known) {
      if (canonical(known.vars) !== canonical(vars)) throw Object.assign(new Error('conflict'), { code: 'CONFLICT' });
      if (net.down) throw offline();
      return structuredClone(known.out);
    }
    if (net.down && !net.lose) throw offline();
    const list = entries.get(context) ?? [];
    entries.set(context, list);
    const seq = (list.at(-1)?.seq ?? 0) + 1;
    const callId = `${context}-${seq}`;
    const toolCall = { valid: true, name: 'move', args: { by: by[context] } };
    list.push({ role: 'user', seq, callId, vars: structuredClone(vars) });
    list.push({ role: 'assistant', seq: seq + 1, callId, status: 'complete', settled: true, charged: 2, toolCall });
    const out = { status: 'complete', text: 'ok', charged: 2, settled: true, toolCall, callId };
    byKey.set(opts.idempotencyKey, { vars: structuredClone(vars), out });
    if (net.down) throw offline();
    return structuredClone(out);
  };
  for (const [owner, name] of [[f.sdk.history, 'list'], [f.sdk.save, 'set']]) {
    const fn = owner[name];
    owner[name] = async (...args) => { if (net.down || net.saveDown) throw offline(); return fn(...args); };
  }
  const charged = () => byKey.size * 2;
  return { f, net, charged, byKey };
}

async function opened(p, options = {}) {
  const game = createGame(seats(), p.f.sdk, { seed: 'seed', ...options });
  await game.save.restore();
  return game;
}

// Turn 1 plays and is saved; turn 2 is the plan where the server goes down at its fourth call.
async function ownerShape({ lose, slots }) {
  const p = platform();
  const first = await opened(p, { slots });
  assert.equal(first.save.startNew(), true);
  assert.deepEqual((await first.turn.run([{ step: 'vote_a' }])).rows.map((r) => r.status), ['applied']);
  await first.save.checkpoint();
  const saved = first.state.value;
  p.net.dropAt = 5;
  p.net.lose = lose;
  const result = await first.turn.run(plan());
  assert.deepEqual(result.rows.slice(0, 3).map((r) => r.status), ['applied', 'applied', 'applied']);
  assert.equal(first.state.value, saved + 6, 'three answers shown on the page');
  p.f.emit('dispose');
  p.net.down = false;
  p.net.lose = false;
  p.net.dropAt = 0;
  return { p, saved };
}

for (const slots of [true, false]) for (const lose of [false, true]) {
  test(`reopened after the server went down mid-plan (slots ${slots}, last answer ${lose ? 'paid but lost' : 'never sent'}), the paid answers are kept`, async () => {
    const { p, saved } = await ownerShape({ lose, slots });
    const game = await opened(p, { slots });
    assert.equal(game.state.value, saved, 'the save holds the game from before the plan');
    const before = p.charged();
    const adopted = await game.turn.run(plan());
    assert.ok(adopted.rows.every((r) => r.error === 'progress_adopted'), JSON.stringify(adopted.rows));
    assert.equal(game.locked, null, 'not locked as newer progress');
    const paidSeats = lose ? 4 : 3;
    assert.equal(game.state.value, saved + [1, 2, 3, 4].slice(0, paidSeats).reduce((a, b) => a + b, 0),
      'the paid answers are back, in order');
    assert.equal(p.charged(), before, 'adopting charged nothing');
    // The card plans again from the state it sees: the seats still to vote.
    if (paidSeats < 4) {
      const rest = await game.turn.run(plan(paidSeats));
      assert.ok(rest.rows.every((r) => r.status === 'applied'), JSON.stringify(rest.rows));
    }
    assert.equal(game.state.value, saved + 10);
    assert.equal(p.charged(), before + (4 - paidSeats) * 2, 'only the seat that was never answered paid');
    assert.equal(game.locked, null);
    // And a reload after that sees a save that holds everything.
    await game.save.checkpoint();
    const again = await opened(p, { slots });
    assert.equal(again.state.value, saved + 10);
    const next = await again.turn.run([{ step: 'vote_a' }]);
    assert.equal(next.rows[0].status, 'applied');
    assert.equal(again.locked, null);
  });
}

test('another page that played ahead of this one still locks as newer progress', async () => {
  const p = platform();
  const a = await opened(p);
  assert.equal(a.save.startNew(), true);
  await a.turn.run([{ step: 'vote_a' }]);
  await a.save.checkpoint();
  const b = await opened(p);
  assert.equal(b.state.value, a.state.value);
  assert.deepEqual((await b.turn.run([{ step: 'vote_b' }])).rows.map((r) => r.status), ['applied']);
  const before = p.charged();
  const stale = await a.turn.run([{ step: 'vote_c' }]);
  assert.equal(a.locked, 'newer_progress', JSON.stringify(stale.rows));
  assert.equal(p.charged(), before, 'nothing sent from the stale page');
});

test('paid records that do not continue the save are not adopted', async () => {
  const { p, saved } = await ownerShape({ lose: false, slots: true });
  // A request whose commands do not match what the replay produces (here: another move at that step).
  const original = p.f.sdk.context.list;
  p.f.sdk.context.list = async (...args) => {
    const out = await original(...args);
    for (const entry of out.entries) {
      if (entry.role === 'user' && entry.vars?.hg?.commands?.length) {
        entry.vars.hg.commands = entry.vars.hg.commands.map((row) => row.source === 'model' ? { ...row, args: { by: 50 } } : row);
      }
    }
    return out;
  };
  const game = await opened(p, { slots: true });
  const before = p.charged();
  await game.turn.run(plan());
  assert.equal(game.state.value, saved, 'nothing adopted');
  assert.notEqual(game.locked, null, 'the turn does not go ahead over paid progress it cannot explain');
  assert.equal(p.charged(), before);
});
