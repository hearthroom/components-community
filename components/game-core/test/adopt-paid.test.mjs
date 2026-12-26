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
  const history = f.sdk.history.list;
  f.sdk.history.list = async (...args) => { if (net.down) throw offline(); return history(...args); };
  const set = f.sdk.save.set;
  f.sdk.save.set = async (...args) => { if (net.down || net.saveDown) throw offline(); return set(...args); };
  const charged = () => byKey.size * 2;
  return { f, net, charged, byKey };
}

// A save another tab is still playing was written moments ago; the reopen tests come back
// after the save has sat for a minute, as a player does after closing the page.
const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
const later = () => { skew += 61_000; };

async function opened(p, options = {}) {
  const game = createGame(seats(), p.f.sdk, { seed: 'seed', ...options });
  await game.save.restore();
  return game;
}

// Turn 1 plays and is saved; turn 2 is the plan where the server goes down at its fourth call.
// record: whether game-core may keep a record of a turn on its way. Without one (here the card
// uses that key for data of its own) the paid answers come back from the platform's records.
const noRecord = (p) => p.f.sdk.save.set('hg-live', { mine: true });
async function ownerShape({ lose, slots, record = false }) {
  const p = platform();
  if (!record) await noRecord(p);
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

for (const lose of [false, true]) {
  const slots = true;
  test(`reopened after the server went down mid-plan (last answer ${lose ? 'paid but lost' : 'never sent'}), the paid answers are kept`, async () => {
    const { p, saved } = await ownerShape({ lose, slots });
    later();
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
    later();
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

test('paid records of this game that do not continue the save are not adopted, and the player can go on from the save', async () => {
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
  await goOnFromSave(p, saved, { slots: true });
});

async function goOnFromSave(p, saved, options) {
  later();
  const game = await opened(p, options);
  const before = p.charged();
  const error = await game.turn.run(plan()).then(() => null, (e) => e);
  assert.ok(error, 'the turn does not go ahead over paid progress it cannot explain');
  assert.deepEqual([error.code, error.sent, error.charged], ['unsaved_progress', false, 0]);
  assert.equal(game.state.value, saved, 'nothing adopted');
  assert.equal(game.locked, null, 'not locked: the player can choose');
  assert.equal(p.charged(), before);
  assert.equal(game.save.continueFromSave(), true);
  const result = await game.turn.run(plan());
  assert.ok(result.rows.every((r) => r.status === 'applied'), JSON.stringify(result.rows));
  assert.equal(game.state.value, saved + 10);
  assert.equal(game.locked, null);
  await game.save.checkpoint();
  later();
  const again = await opened(p, options);
  assert.equal(again.state.value, saved + 10, 'the save now holds the game played on from the save');
  assert.equal((await again.turn.run([{ step: 'vote_a' }])).rows[0].status, 'applied');
  assert.equal(again.locked, null);
}

test('snapshot-input seats (inputs without commands, like wolf6) whose save fell behind: the player goes on from the save', async () => {
  const p = platform();
  const def = seats();
  const steps = Object.fromEntries(Object.entries(def.steps).map(([name, step]) => [name, { ...step, replay: 'none' }]));
  const options = { slots: true };
  const make = () => createGame({ ...def, steps }, p.f.sdk, { seed: 'seed', ...options });
  const first = make();
  await first.save.restore();
  first.save.startNew();
  await first.turn.run([{ step: 'vote_a' }]);
  await first.save.checkpoint();
  const saved = first.state.value;
  p.net.saveDown = true;
  await first.turn.run([{ step: 'vote_b' }]);
  await first.turn.run(plan()).catch(() => null);
  p.f.emit('dispose');
  p.net.saveDown = false;
  later();
  const game = make();
  await game.save.restore();
  assert.equal(game.state.value, saved);
  const error = await game.turn.run(plan()).then(() => null, (e) => e);
  assert.equal(error?.code, 'unsaved_progress');
  assert.equal(game.locked, null);
  assert.equal(game.save.continueFromSave(), true);
  const result = await game.turn.run(plan());
  assert.ok(result.rows.every((r) => r.status === 'applied'), JSON.stringify(result.rows));
  assert.equal(game.locked, null);
});

// The shape read back from the reported save: turns keep being written while the server answers
// (no explicit checkpoint), then several paid turns land with every save failing, the last seat's
// call is lost, and the page is closed. The requests carry no commands (replay: 'none', as every
// multi-context-table seat), so the game can only go on from the save.
test('reported save shape: writes fail for several paid turns, the last call is lost, the page closes', async () => {
  const p = platform();
  await noRecord(p);
  const def = seats();
  const steps = Object.fromEntries(Object.entries(def.steps).map(([name, step]) => [name, { ...step, replay: 'none' }]));
  const make = () => createGame({ ...def, steps }, p.f.sdk, { seed: 'seed', slots: true });
  const first = make();
  await first.save.restore();
  first.save.startNew();
  for (const step of ['vote_a', 'vote_b', 'vote_c']) await first.turn.run([{ step }]);
  await new Promise((r) => setTimeout(r, 2_300)); // the coalesced save lands after its debounce
  const saved = first.state.value;
  p.net.saveDown = true;
  for (const step of ['vote_a', 'vote_b', 'vote_c']) await first.turn.run([{ step }]);
  const run = p.f.sdk.context.run;
  p.f.sdk.context.run = async (context, vars, opts) => {
    if (context === 'seat_d') throw Object.assign(new Error('服務暫時無法回應，請稍後再試'), { code: 'NETWORK' });
    return run(context, vars, opts);
  };
  await first.turn.run(plan()).catch(() => null);
  p.f.emit('dispose');
  p.f.sdk.context.run = run;
  p.net.saveDown = false;
  const requests = [...p.byKey.values()].map((known) => known.vars.hg);
  assert.ok(requests.length > 4 && requests.every((hg) => hg.execution && hg.base && !('commands' in hg) && !('from' in hg)),
    'requests carry only base, execution and operation');
  const before = p.charged();
  later();
  const game = make();
  await game.save.restore();
  assert.equal(game.state.value, saved, 'the reopened game is the last one written');
  assert.equal(game.locked, null);
  const error = await game.turn.run(plan()).then(() => null, (e) => e);
  assert.deepEqual([error?.code, error?.sent, error?.charged], ['unsaved_progress', false, 0]);
  assert.equal(game.locked, null);
  assert.equal(game.save.continueFromSave(), true);
  const result = await game.turn.run(plan());
  assert.ok(result.rows.every((r) => r.status === 'applied'), JSON.stringify(result.rows));
  assert.equal(p.charged(), before + 8, 'only the new plan is charged');
});

test('a save written moments ago may belong to a tab still playing: it locks, and a minute later it goes on', async () => {
  const { p, saved } = await ownerShape({ lose: false, slots: true });
  const now = await opened(p, { slots: true });
  const locked = await now.turn.run(plan());
  assert.equal(locked.rows.at(-1).error, 'newer_progress', JSON.stringify(locked.rows));
  assert.equal(now.state.value, saved);
  later();
  const game = await opened(p, { slots: true });
  const adopted = await game.turn.run(plan());
  assert.ok(adopted.rows.every((r) => r.error === 'progress_adopted'), JSON.stringify(adopted.rows));
  assert.equal(game.locked, null);
});

for (const lose of [false, true]) test(`with a record the reopened game already shows the answers that arrived, and the plan goes on once confirmed (last answer ${lose ? 'paid but lost' : 'never sent'})`, async () => {
  const { p, saved } = await ownerShape({ lose, slots: true, record: true });
  const game = await opened(p, { slots: true });
  assert.equal(game.state.value, saved + 6, 'the three answers are back without waiting a minute');
  const before = p.charged();
  const checked = await game.turn.resume({ manual: true });
  if (lose) assert.equal(checked.rows.at(-1).status, 'applied', JSON.stringify(checked.rows));
  else {
    assert.equal(checked.rows.at(-1).error, 'confirmation_required', JSON.stringify(checked.rows));
    assert.equal(p.charged(), before, 'nothing is sent before the player confirms');
    const sent = await game.turn.retry();
    assert.equal(sent.rows.at(-1).status, 'applied', JSON.stringify(sent.rows));
  }
  assert.equal(game.state.value, saved + 10);
  assert.equal(p.charged(), before + (lose ? 0 : 2), 'only an answer never sent is paid for');
  assert.equal(game.locked, null);
});

test('without slots a pending request must be checked before the next turn', async () => {
  const { p } = await ownerShape({ lose: false, slots: false });
  later();
  const game = await opened(p, { slots: false });
  const before = p.charged();
  await assert.rejects(game.turn.run(plan()), { code: 'not_ready', sent: false });
  const checked = await game.turn.resume({ manual: true });
  assert.equal(checked.rows.at(-1).error, 'confirmation_required');
  assert.equal(p.charged(), before);
  assert.equal((await game.turn.retry()).rows.at(-1).status, 'applied');
  assert.equal(p.charged(), before + 2);
});
