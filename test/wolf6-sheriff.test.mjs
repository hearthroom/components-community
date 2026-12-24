// The sheriff election: every seat decides for itself whether to run, and may withdraw after the
// speeches. Choices are made as if at once: nobody learns one before the last seat has answered.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGame } from '../components/game-core/src/index.mjs';
import * as T from '../components/multi-context-table/src/index.mjs';
import { makeWolf, AI_CONTEXTS, LIMITS, SEAT_TOOLS, aliveIds, autoMove, chooseOptions, current, isWolf } from '../cards/wolf6/rules.mjs';
import { fill, reply } from './support/wolf6-answer.mjs';

const def = makeWolf(T);
const ok = (r) => (assert.ok(r.ok, r.error), r);
const NOTE = 'secret-note';

function dealt(seed, { players = 12, level = 'advanced', prefer = 'villager', rules = def } = {}) {
  const g = createGame(rules, {}, { seed });
  ok(g.dispatch('deal', { players, level, prefer, lang: 'en' }));
  return g;
}
// Plays until `stop`. run and withdraw: the seats that do; vote: (state, seat) => seat or 'none'.
function play(g, stop, { run = [], withdraw = [], vote = () => 'none', kill, seen } = {}) {
  for (let i = 0; i < 400 && g.state.phase !== 'end' && !stop(g.state); i++) {
    const s = g.state; const a = current(s); const me = a.seat;
    seen?.(s, a);
    const choice = a.why === 'withdraw' ? (withdraw.includes(me) ? 'withdraw' : 'stay') : run.includes(me) ? 'run' : 'stay';
    if (me === s.human) {
      if (a.kind === 'run') ok(g.dispatch('run', { join: a.why === 'withdraw' ? choice === 'stay' : choice === 'run' }));
      else if (a.kind === 'speak') ok(g.dispatch('speak', { text: 'Listening.' }));
      else if (a.kind === 'vote') { const v = vote(s, me); ok(g.dispatch('vote', { target: v === 'none' ? null : v })); }
      else if (a.kind === 'night') {
        const other = aliveIds(s).find((id) => id !== me && !isWolf(s.secret.roles[id]));
        ok(g.dispatch('night_choice', { guard: { use: 'pass', target: null }, wolves: { use: 'kill', target: kill ?? other }, witch: { use: 'pass', target: null }, seer: { use: 'check', target: other } }[s.night.step]));
      } else ok(g.dispatch('choose', a.why === 'direction' ? { target: null, dir: 1 } : { target: a.why === 'claw' ? chooseOptions(s, me, a.why)[0] : null }));
      continue;
    }
    ok(g.dispatch('begin_turn', { seatId: me }, { source: 'system' }));
    const answer = a.kind === 'run' ? { choice } : a.kind === 'speak' ? { speech: `Words of ${me}.` } : a.kind === 'vote' ? { target: vote(s, me) }
      : a.kind === 'night' && a.why === 'wolves' && kill ? { target: kill } : null;
    if (answer) { ok(reply(g, { privateNote: NOTE, ...answer })); continue; }
    const m = autoMove(s);
    ok(g.dispatch(m.name, m.args, { source: 'system' }));
  }
}
const asking = (why) => (s) => s.phase === 'day' && s.step?.kind === 'run' && s.step.why === why;
const electionOver = (s) => Boolean(s.sheriff || s.badgeLost);
const kinds = (g) => g.state.table.events.map((e) => e.action?.kind).filter(Boolean);
const lines = (g, phase) => g.state.table.events.filter((e) => e.kind === 'speech' && e.phase === phase).map((e) => e.speaker);

test('every living seat is asked once whether it runs, the player first, and candidates alone are asked to withdraw', () => {
  const g = dealt('ask');
  const asked = { run: [], withdraw: [] };
  const run = [g.state.human, ...g.state.seats.filter((id) => id !== g.state.human).slice(0, 3)];
  play(g, electionOver, { run, seen: (s, a) => { if (a.kind === 'run') asked[a.why].push(a.seat); } });
  assert.equal(asked.run[0], g.state.human);
  assert.deepEqual([...asked.run].sort(), [...g.state.seats].sort());
  assert.equal(asked.withdraw[0], g.state.human);
  assert.deepEqual([...asked.withdraw].sort(), [...run].sort());
});

test('no choice shows before the last seat has answered: not in events, the stream, the page\'s view or a later seat\'s input', () => {
  for (const why of ['run', 'withdraw']) {
    const g = dealt(`hidden-${why}`);
    const run = g.state.seats.slice(0, 5);
    play(g, asking(why), { run });
    const before = { events: g.state.table.events.length, stream: def.channel.outbox(g.state, 0).events.length };
    const last = g.state.step.order.at(-1);
    play(g, (s) => !asking(why)(s) || current(s).seat === last, { run, withdraw: run.slice(0, 2) });
    assert.equal(current(g.state).seat, last);
    const own = Object.fromEntries(Object.entries(g.state.ctx).map(([seat, ctx]) => [`private:${seat}`, ctx]));
    for (const e of def.channel.outbox(g.state, 0).events.slice(before.stream)) {
      const channel = Object.keys(own).find((c) => e.text.includes(`[${c}]`));
      assert.deepEqual(e.audience, [own[channel]], 'a seat keeps its own note; nothing else is sent');
    }
    assert.deepEqual(g.state.table.events.slice(before.events).filter((e) => !e.channel.startsWith('private:')), []);
    const view = def.project(g.state);
    assert.ok(!JSON.stringify(view).includes('"stay"') && !JSON.stringify(view).includes(NOTE));
    assert.deepEqual(Object.keys(view.step).sort(), ['at', 'kind', 'order', 'why']);
    const input = JSON.stringify(def.steps[`sheriff_run_${g.state.ctx[last]}`].vars({ ...g.state, table: { ...g.state.table, activeSeat: last } }, undefined, { channels: true }));
    assert.ok(!/"stay"|"withdraw":|decided|order/.test(input), input);
    assert.ok(input.includes(`"why":"${why}"`));
  }
});

test('nobody runs: the badge is lost, with no speech and no vote', () => {
  const g = dealt('none');
  play(g, electionOver);
  assert.ok(g.state.badgeLost);
  assert.deepEqual(lines(g, 'campaign'), []);
  assert.ok(!kinds(g).includes('vote-open'));
});

test('one seat runs: it is elected at once, with no speech and no vote', () => {
  const g = dealt('one');
  const only = g.state.seats.find((id) => id !== g.state.human);
  play(g, electionOver, { run: [only] });
  assert.equal(g.state.sheriff, only);
  assert.deepEqual(lines(g, 'campaign'), []);
  assert.ok(!kinds(g).includes('vote-open'));
});

test('withdrawn seats are named together, are no longer candidates and do not vote', () => {
  const g = dealt('withdraw');
  const run = g.state.seats.slice(0, 5);
  play(g, (s) => s.step?.kind === 'vote', { run, withdraw: [run[3], run[1]] });
  assert.deepEqual([...lines(g, 'campaign')].sort(), [...run].sort(), 'every candidate spoke first');
  const told = g.state.table.events.filter((e) => e.action?.kind === 'withdraw');
  assert.equal(told.length, 1);
  assert.equal(told[0].channel, 'public');
  assert.match(told[0].text, /Seat 2, Seat 4/);
  assert.deepEqual([...g.state.step.cands].sort(), [run[0], run[2], run[4]].sort());
  assert.deepEqual([...g.state.step.order].sort(), g.state.seats.filter((id) => !run.includes(id)).sort());
});

test('after withdrawals: one candidate left is elected without a vote, none left loses the badge', () => {
  const g = dealt('left-one');
  const run = g.state.seats.slice(0, 3);
  play(g, electionOver, { run, withdraw: run.slice(1) });
  assert.equal(g.state.sheriff, run[0]);
  const h = dealt('left-none');
  play(h, electionOver, { run, withdraw: run });
  assert.ok(h.state.badgeLost);
  for (const x of [g, h]) assert.ok(!kinds(x).includes('vote-open'));
});

test('everyone runs: they still speak; two or more left lose the badge since nobody may vote, one left is elected', () => {
  const g = dealt('all');
  play(g, electionOver, { run: g.state.seats, withdraw: g.state.seats.slice(2) });
  assert.equal(lines(g, 'campaign').length, 12);
  assert.ok(g.state.badgeLost);
  const h = dealt('all-but-one');
  play(h, electionOver, { run: h.state.seats, withdraw: h.state.seats.slice(1) });
  assert.equal(h.state.sheriff, h.state.seats[0]);
});

test('a tie is spoken and voted once more by the same voters, without asking to withdraw again', () => {
  const g = dealt('tie');
  const run = g.state.seats.slice(0, 4);
  const asked = []; const ballots = [];
  play(g, electionOver, { run, withdraw: [run[3]], vote: (s, me) => run[s.step.order.indexOf(me) % 2],
    seen: (s, a) => { if (a.kind === 'run') asked.push(a.why); if (a.kind === 'vote' && s.step.at === 0) ballots.push([...s.step.order]); } });
  assert.equal(lines(g, 'sheriffpk').length, 2);
  assert.equal(asked.filter((x) => x === 'withdraw').length, 4);
  assert.equal(ballots.length, 2);
  assert.deepEqual(ballots[0], ballots[1]);
  assert.ok(g.state.badgeLost);
});

test('a seat killed in the night does not know it yet: it is asked, may run and may be elected before the deaths are told', () => {
  const g = dealt('dead-man', { prefer: 'villager' });
  const me = g.state.human;
  play(g, asking('run'), { kill: me });
  assert.ok(g.state.secret.dawn.some((x) => (x.seat ?? x) === me), 'the player was killed that night');
  assert.equal(current(g.state).seat, me);
  play(g, (s) => electionOver(s), { run: [me] });
  assert.equal(g.state.sheriff, me);
});

test('an explosion during the speeches ends the election: nobody is asked to withdraw', () => {
  const g = dealt('boom', { prefer: 'whitewolf' });
  const run = [g.state.human, ...g.state.seats.filter((id) => id !== g.state.human).slice(0, 3)];
  play(g, (s) => s.step?.why === 'campaign' && s.step.kind === 'speak', { run });
  ok(g.dispatch('explode', {}));
  assert.ok(g.state.badgeLost);
  const asked = [];
  play(g, (s) => s.phase === 'night', { seen: (s, a) => { if (a.kind === 'run') asked.push(a.seat); } });
  assert.deepEqual(asked, []);
});

test('running and withdrawing are asked with their own tool, each with only its two choices', () => {
  const g = dealt('refuse');
  const run = g.state.seats.slice(0, 4);
  for (const [why, tool, other, choices] of [['run', 'sheriff_run', 'sheriff_withdraw', ['run', 'stay']], ['withdraw', 'sheriff_withdraw', 'sheriff_run', ['stay', 'withdraw']]]) {
    play(g, (s) => asking(why)(s) && current(s).seat !== s.human, { run });
    assert.ok(asking(why)(g.state), `${why} is asked`);
    assert.deepEqual(SEAT_TOOLS[tool].schema.properties.choice.enum, choices);
    const { seat } = current(g.state);
    ok(g.dispatch('begin_turn', { seatId: seat }, { source: 'system' }));
    assert.equal(g.dispatch(other, fill(other), { source: 'model' }).ok, false);
    assert.equal(current(g.state).seat, seat);
    ok(reply(g, { choice: 'stay' }));
  }
});

test('small tables have no election', () => {
  const small = dealt('small', { players: 8, level: 'standard' });
  play(small, (s) => s.step?.kind === 'speak' && s.step.why === 'day', { seen: (_s, a) => assert.notEqual(a.kind, 'run') });
});

test('a campaign speech is cut at its own limit, and the seats are told that limit', () => {
  const g = dealt('limit');
  const run = g.state.seats.filter((id) => id !== g.state.human).slice(0, 2);
  play(g, (s) => s.step?.kind === 'speak', { run });
  const seat = current(g.state).seat;
  ok(g.dispatch('begin_turn', { seatId: seat }, { source: 'system' }));
  ok(reply(g, { speech: 'x'.repeat(600) }));
  assert.equal(g.state.table.events.findLast((e) => e.kind === 'speech').text.length, LIMITS.campaign);
  for (const id of AI_CONTEXTS) assert.ok(readFileSync(new URL(`../cards/wolf6/contexts/${id}.preset.json`, import.meta.url), 'utf8').includes(`or ${LIMITS.campaign} when why is campaign or sheriffpk`), id);
});

test('the seats are told how the election works, and nothing still says the table picks the candidates', () => {
  const read = (f) => readFileSync(new URL(`../cards/wolf6/${f}`, import.meta.url), 'utf8');
  for (const id of AI_CONTEXTS) {
    const text = read(`contexts/${id}.preset.json`);
    assert.doesNotMatch(text, /table decides who runs|nobody withdraws|you always do|no way to withdraw/);
    assert.match(text, /withdraw/);
  }
  assert.doesNotMatch(read('docs/strategy-guide.md'), /上警不由你決定|由系統排定|沒有退水|會被排上警|被排上警/);
});
