// One tool for each step a seat answers: what each holds, when it is asked for, and what is refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from '../components/multi-context-table/src/index.mjs';
import { createGame } from '../components/game-core/src/index.mjs';
import { makeWolf, current, aliveIds, isWolf, chooseOptions, stepFor, stepInfo, toolFor, ALL_SEATS, AI_CONTEXTS, SEAT_TOOLS } from '../cards/wolf6/rules.mjs';
import { fill as answer, reply } from './support/wolf6-answer.mjs';

const def = makeWolf(T);
const ok = (r) => (assert.ok(r.ok, r.error), r);
const read = (f) => JSON.parse(readFileSync(new URL(`../cards/wolf6/${f}`, import.meta.url), 'utf8'));
const preyOf = (s) => aliveIds(s).find((id) => !isWolf(s.secret.roles[id]));

function humanStep(g) {
  const s = g.state; const a = current(s);
  const others = aliveIds(s).filter((id) => id !== s.human);
  if (a.kind === 'night') return ok(g.dispatch('night_choice', s.night.step === 'wolves' ? { use: 'kill', target: preyOf(s) } : s.night.step === 'seer' ? { use: 'check', target: others[0] } : { use: 'pass', target: null }));
  if (a.kind === 'run') return ok(g.dispatch('run', { join: false }));
  if (a.kind === 'speak') return ok(g.dispatch('speak', { text: 'I will listen first.' }));
  if (a.kind === 'vote') return ok(g.dispatch('vote', { target: null }));
  if (a.why === 'direction') return ok(g.dispatch('choose', { target: null, dir: 1 }));
  return ok(g.dispatch('choose', { target: a.why === 'claw' ? chooseOptions(s, s.human, a.why)[0] : null }));
}
const nowOf = (g, seat) => { const v = def.steps[stepFor(g.state, seat)].vars({ ...g.state, table: { ...g.state.table, activeSeat: seat } }, undefined, { channels: true }); return v.now ?? v; };
const start = (seed, players = 12, level = 'advanced', prefer = 'villager') => {
  const g = createGame(def, {}, { seed });
  ok(g.dispatch('deal', { players, level, prefer, lang: 'en' }));
  return g;
};
// Plays with the seats' own tools until stop, or to the end; pick may give an answer's fields.
function play(g, stop, pick = () => ({})) {
  for (let i = 0; i < 2000 && g.state.phase !== 'end' && !stop(g.state); i += 1) {
    const s = g.state; const a = current(s);
    if (a.seat === s.human) { humanStep(g); continue; }
    ok(g.dispatch('begin_turn', { seatId: a.seat }, { source: 'system' }));
    const name = toolFor(g.state);
    const base = name === 'night_wolves' || name === 'night_seer' ? { target: name === 'night_wolves' ? preyOf(s) : aliveIds(s).find((id) => id !== a.seat) } : a.why === 'claw' ? { target: chooseOptions(s, a.seat, a.why)[0] } : {};
    ok(g.dispatch(name, answer(name, { ...base, ...pick(g.state, a, name) }), { source: 'model' }));
  }
  return g;
}

test('every tool holds only its step\'s fields and requires them all, but for blowing up', () => {
  const fields = Object.fromEntries(Object.entries(SEAT_TOOLS).map(([k, t]) => [k, Object.keys(t.schema.properties).sort().join()]));
  assert.deepEqual(fields, {
    night_guard: 'privateNote,target', night_wolves: 'packChat,privateNote,target', night_seer: 'privateNote,target', night_witch: 'action,privateNote,target',
    sheriff_run: 'choice,privateNote', sheriff_withdraw: 'choice,privateNote',
    table_speech: 'checkResult,checkSeat,claimRole,privateNote,speech,suspect', wolf_speech: 'checkResult,checkSeat,claimRole,explode,privateNote,speech,suspect', last_words_shot: 'checkResult,checkSeat,claimRole,privateNote,shootSeat,speech,suspect',
    cast_vote: 'privateReason,target', pick_seat: 'privateNote,target',
  });
  for (const [name, t] of Object.entries(SEAT_TOOLS)) {
    assert.deepEqual([...t.schema.required].sort(), Object.keys(t.schema.properties).filter((k) => k !== 'explode').sort(), name);
    assert.equal(t.schema.additionalProperties, false);
  }
  // A step with no way to pass has no word for it.
  for (const name of ['night_wolves', 'night_seer']) assert.deepEqual(SEAT_TOOLS[name].schema.properties.target.enum, ALL_SEATS);
});

test('the card and every seat declare the step tools, and the seat prompt names none of them', () => {
  const card = read('card.json');
  for (const [name, t] of Object.entries(SEAT_TOOLS)) assert.deepEqual(card.tools.find((x) => x.name === name), { name, description: t.description, schema: t.schema });
  for (const id of AI_CONTEXTS) assert.deepEqual(read(`contexts/${id}.json`).tools, Object.keys(SEAT_TOOLS));
  assert.doesNotMatch(JSON.stringify(read('contexts/ai_1.preset.json')), /\bmove tool\b|call move|use say\b|kind set to/);
});

test('each step asks for its own tool through the seat\'s own context', () => {
  const seen = new Set();
  for (let n = 0; n < 14; n += 1) {
    play(start(`steps-${n}`), (s) => {
      const a = current(s);
      if (a.seat === s.human) return false;
      const step = def.steps[stepFor(s, a.seat)];
      const name = toolFor(s);
      assert.equal(step.tool, name);
      assert.equal(step.context, s.ctx[a.seat]);
      assert.deepEqual(stepInfo(stepFor(s, a.seat)), { ctx: s.ctx[a.seat], kind: a.kind });
      const vars = step.vars({ ...s, table: { ...s.table, activeSeat: a.seat } }, undefined, { channels: true });
      assert.equal((vars.now ?? vars).tool, name, 'the turn names the tool too');
      seen.add(name);
      return false;
    }, (s, a, name) => (name === 'cast_vote' ? { target: s.step.cands.find((id) => id !== a.seat) ?? 'none' } : name === 'sheriff_run' ? { choice: a.seat < 'seat_4' ? 'run' : 'stay' } : {}));
  }
  assert.equal(stepInfo('advisor'), null);
  assert.deepEqual([...seen].sort(), Object.keys(SEAT_TOOLS).sort());
});

// Three ways models answered the old single tool in a real match.
test('a speech written into the private note is refused and never read out; so is an answer sent as text', () => {
  const byName = (o) => Object.keys(o).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  for (const [name, t] of Object.entries(SEAT_TOOLS)) {
    const order = byName(t.schema.properties); const first = { sheriff_run: 'choice', sheriff_withdraw: 'choice', night_witch: 'action' }[name] ?? ('speech' in t.schema.properties ? 'speech' : 'target');
    assert.equal(order[0], first, `${name}: the model answers first`); assert.match(order.at(-1), /^private/, `${name}: and keeps its private words for last`);
    assert.ok(Object.values(t.schema.properties).every((p) => p.type === 'string' || p.type === 'boolean'), `${name} is flat`);
  }
  const g = start('misplaced'); const said = 'I am a wolf and seat 9 is with me. Table, vote seat 5 today.';
  for (const [kind, bad] of [['speak', { privateNote: said, suspect: 'seat_5' }], ['speak', { privateNote: said }], ['speak', { speech: '', privateNote: said }], ['vote', JSON.stringify({ target: 'seat_9', privateReason: said })], ['vote', { target: 'seat_9' }]]) {
    play(g, (s) => current(s).kind === kind && current(s).seat !== s.human);
    const { seat } = current(g.state); const name = toolFor(g.state);
    if (g.state.table.activeSeat !== seat) ok(g.dispatch('begin_turn', { seatId: seat }, { source: 'system' }));
    const before = JSON.stringify(g.state);
    const args = typeof bad === 'string' || kind === 'vote' || !('speech' in bad) ? bad : { ...answer(name), ...bad };
    const r = g.dispatch(name, args, { source: 'model' });
    assert.equal(r.ok, false, JSON.stringify(bad)); assert.equal(JSON.stringify(g.state), before, 'nothing is kept of it');
    ok(g.dispatch(name, answer(name, kind === 'speak' ? { speech: 'My turn.' } : {}), { source: 'model' }));
  }
  assert.ok(!JSON.stringify(g.state.table.events).includes(said));
});

test('a tool that is not this step\'s is refused, and so is one from the player', () => {
  const g = start('refused');
  play(g, (s) => current(s).kind === 'speak' && current(s).seat !== s.human);
  ok(g.dispatch('begin_turn', { seatId: current(g.state).seat }, { source: 'system' }));
  assert.equal(g.dispatch('cast_vote', answer('cast_vote'), { source: 'model' }).ok, false);
  assert.equal(g.dispatch(toolFor(g.state), answer(toolFor(g.state)), { source: 'player' }).ok, false);
});

test('the witch saves, poisons and passes; the guard protects a seat or nobody', () => {
  const witchAt = (seed, given) => {
    const g = start(seed);
    play(g, (s) => s.night?.step === 'witch' && current(s).seat !== s.human);
    const seat = current(g.state).seat;
    const before = structuredClone(g.state.secret);
    const target = aliveIds(g.state).find((id) => id !== seat && id !== before.kill);
    ok(g.dispatch('begin_turn', { seatId: seat }, { source: 'system' }));
    ok(g.dispatch('night_witch', answer('night_witch', given(before, target)), { source: 'model' }));
    return { potions: g.state.secret.potions, target };
  };
  assert.deepEqual(witchAt('witch', (sec) => ({ action: 'save', target: sec.kill })).potions, { save: false, poison: true });
  assert.deepEqual(witchAt('witch', (_s, target) => ({ action: 'poison', target })).potions, { save: true, poison: false });
  assert.deepEqual(witchAt('witch', () => ({ action: 'pass' })).potions, { save: true, poison: true });
  for (const target of ['none', 'seat_3']) {
    const g = start('guard');
    play(g, (s) => s.night?.step === 'guard');
    ok(g.dispatch('begin_turn', { seatId: current(g.state).seat }, { source: 'system' }));
    ok(g.dispatch('night_guard', answer('night_guard', { target }), { source: 'model' }));
    assert.equal(g.state.secret.guarded, target === 'none' ? null : target);
  }
});

test('a wolf blows itself up through its own speech tool; no other seat, and no last words, has the field', () => {
  let blown = false; let last = false;
  for (let n = 0; n < 12; n += 1) {
    const g = play(start(`boom-${n}`), (s) => {
      const a = current(s);
      if (a.kind !== 'speak' || a.seat === s.human) return false;
      const wolf = isWolf(s.secret.roles[a.seat]) && s.phase === 'day' && a.why !== 'last';
      assert.equal(toolFor(s), wolf ? 'wolf_speech' : a.why === 'last' && s.queue[0]?.why === 'shoot' ? 'last_words_shot' : 'table_speech');
      last ||= a.why === 'last';
      return false;
    }, (s, a, name) => (name === 'wolf_speech' && s.day === 1 ? { speech: 'Enough.', explode: true } : name === 'wolf_speech' ? { explode: undefined } : name === 'cast_vote' ? { target: s.step.cands.find((id) => id !== a.seat) ?? 'none' } : {}));
    blown ||= g.state.table.events.some((e) => /explode|blew|reveals/i.test(e.text ?? '') || e.kind === 'explode');
  }
  assert.ok(blown && last);
});

test('the badge handed on and the white wolf king\'s claw go through pick_seat', () => {
  const done = new Set();
  for (let n = 0; n < 40 && done.size < 2; n += 1) {
    const g = start(`pick-${n}`);
    for (let i = 0; i < 1500 && g.state.phase !== 'end'; i += 1) {
      const s = g.state; const a = current(s);
      if (a.seat === s.human) { humanStep(g); continue; }
      if (['badge', 'claw'].includes(a.why)) {
        const pick = chooseOptions(s, a.seat, a.why)[0];
        ok(g.dispatch('begin_turn', { seatId: a.seat }, { source: 'system' }));
        assert.equal(toolFor(g.state), 'pick_seat');
        ok(g.dispatch('pick_seat', answer('pick_seat', { target: pick }), { source: 'model' }));
        if (a.why === 'badge') assert.equal(g.state.sheriff, pick); else assert.ok(!aliveIds(g.state).includes(pick), a.why);
        done.add(a.why);
        continue;
      }
      let once = false;
      play(g, () => (once ? true : ((once = true), false)), (st, seat, name) => (name === 'sheriff_run' ? { choice: ['seat_2', 'seat_5'].includes(seat.seat) ? 'run' : 'stay' }
        : name === 'wolf_speech' && st.day === 2 && st.secret.roles[seat.seat] === 'whitewolf' ? { explode: true }
        : name === 'cast_vote' ? { target: st.day > 1 && st.sheriff && st.step.cands.includes(st.sheriff) && st.sheriff !== seat.seat ? st.sheriff : st.step.cands.find((id) => id !== seat.seat) ?? 'none' } : {}));
    }
  }
  assert.deepEqual([...done].sort(), ['badge', 'claw']);
});

test('an AI seat\'s shot never costs the table a turn of its own by day: it goes with the last words, or is settled in the night', () => {
  const seen = { spoken: 0, night: 0, held: 0, poisoned: 0 };
  for (let n = 0; n < 60; n += 1) {
    const g = start(`shot-${n}`, 12, n % 2 ? 'advanced' : 'standard'); let due = null;
    play(g, (s) => {
      const a = current(s);
      if (due) {
        const line = s.table.events.find((e) => e.seq > due.seq && e.action?.kind === (due.target ? 'shot' : 'noshot') && e.action.meta.by === Number(due.seat.slice(5)));
        if (s.phase === 'day' || line) {
          assert.ok(line, 'the shot is told as soon as the words are out, or with the news at dawn');
          const news = s.table.events.find((e) => e.seq > due.seq && e.action?.kind === 'dawn');
          if (due.night) assert.ok(news && news.seq < line.seq);
          if (due.target) assert.ok(s.out.includes(due.target)); else { assert.equal(line.channel, `private:${due.seat}`); seen.held += 1; }
          due = null;
        }
      }
      if (a.seat !== s.human && s.phase === 'day') assert.notEqual(a.why, 'shoot');
      const words = a.kind === 'speak' && a.why === 'last' && a.seat !== s.human;
      if (words && s.secret.roles[a.seat] === 'hunter' && s.secret.poisoned === a.seat && s.day === 1) { assert.equal(toolFor(s), 'table_speech'); seen.poisoned += 1; }
      return false;
    }, (s, a, name) => {
      const since = s.table.nextSeq - 1;
      if (name === 'last_words_shot' || a.why === 'shoot') {
        const { options, outTonight } = nowOf(g, a.seat); const night = s.phase === 'night'; const target = n % 3 ? options[0] : 'none';
        assert.ok(options.length && !options.includes(a.seat));
        if (night) { assert.ok(s.day > 1 && outTonight.includes(a.seat) && !options.some((id) => outTonight.includes(id))); seen.night += 1; } else seen.spoken += 1;
        // Nothing the page or another seat reads says that a shot is being asked for.
        if (night) assert.deepEqual(def.project(s), def.project({ ...s, secret: { ...s.secret, shot: null } }));
        due = { seat: a.seat, target: target === 'none' ? null : target, seq: since, night };
        return night ? { target } : { speech: 'My last words.', shootSeat: target };
      }
      if (name === 'night_wolves' && s.day > 1) { const hunter = aliveIds(s).find((id) => s.secret.roles[id] === 'hunter'); return hunter && n % 4 < 2 ? { target: hunter } : {}; }
      if (name === 'night_witch' && s.day === 1 && n % 4 === 3) { const hunter = aliveIds(s).find((id) => s.secret.roles[id] === 'hunter'); return hunter && hunter !== a.seat ? { action: 'poison', target: hunter } : {}; }
      if (name === 'cast_vote') { const c = s.step.cands.filter((id) => id !== a.seat); return { target: c.find((id) => ['hunter', 'wolfking'].includes(s.secret.roles[id]) && n % 4 > 1) ?? c[0] ?? 'none' }; }
      return {};
    });
    assert.equal(due, null, 'no shot is lost');
  }
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 3, `${k} ${v}`);
});

test('a player who is the hunter still decides when the time comes, after the news or the last words', () => {
  let night = 0; let day = 0;
  for (let n = 0; n < 12; n += 1) {
    play(start(`mine-${n}`, 12, 'standard', 'hunter'), (s) => {
      const a = current(s); if (a.why !== 'shoot') return false;
      assert.ok(a.seat === s.human && s.phase === 'day' && s.out.includes(s.human)); if (s.deaths.find((d) => d.seat === s.human).how === 'night') night += 1; else day += 1;
      return false;
    }, (s, a, name) => (name === 'night_wolves' && s.day > 1 && n % 2 && aliveIds(s).includes(s.human) ? { target: s.human } : name === 'cast_vote' ? { target: (n % 2 ? null : s.step.cands.find((id) => id === s.human)) ?? s.step.cands.find((id) => id !== a.seat) ?? 'none' } : {}));
  }
  assert.ok(night > 1 && day > 1, `${night} ${day}`);
});

test('a step that needs a seat never gets one picked for it: the answer is refused and names the seats it may pick', () => {
  for (const step of ['wolves', 'seer', 'claw']) {
    const up = (s) => { const a = current(s); return a.seat !== s.human && a.why === step; };
    let g; for (let n = 0; n < 40 && !(g && up(g.state)); n += 1) g = play(start(`must-${step}-${n}`), up, (s, a, name) => (name === 'wolf_speech' && s.secret.roles[a.seat] === 'whitewolf' ? { explode: true } : {}));
    const { seat } = current(g.state); const mate = g.state.seats.find((id) => id !== seat && isWolf(g.state.secret.roles[id]));
    ok(g.dispatch('begin_turn', { seatId: seat }, { source: 'system' }));
    const { options } = nowOf(g, seat);
    assert.ok(options.length > 3 && !options.includes(seat));
    if (step === 'wolves') assert.ok(!options.includes(mate));
    for (const target of [seat, ...(step === 'wolves' ? [mate] : []), ...(step === 'claw' ? ['none'] : [])]) {
      const r = reply(g, { target });
      assert.equal(r.ok, false, `${step} ${target}`);
      assert.match(r.error, new RegExp(options[0]));
      assert.equal(current(g.state).seat, seat);
    }
    ok(reply(g, { target: options[0] }));
  }
});

test('each night step lists the seats it may pick, dead seats and last night\'s guarded seat left out', () => {
  const guard = (s) => s.day === 2 && s.night?.step === 'guard' && current(s).seat !== s.human;
  let g; for (let n = 0; n < 40 && !(g && g.state.phase === 'night' && guard(g.state)); n += 1) g = play(start(`guard-${n}`), guard, (_s, _a, name) => (name === 'night_guard' ? { target: 'seat_3' } : {}));
  const alive = aliveIds(g.state);
  assert.ok(alive.length < 12);
  assert.deepEqual(nowOf(g, current(g.state).seat).options, alive.filter((id) => id !== g.state.secret.lastGuard));
});

const varsOf = (s, seat) => { const v = def.steps[stepFor(s, seat)].vars({ ...s, table: { ...s.table, activeSeat: seat } }, undefined, { channels: true }); return v.now ?? v; };

test('a seat is told its own role, pack and night moves every turn, and nothing another seat alone knows', () => {
  const seen = new Set();
  for (let n = 0; n < 10; n++) {
    const g = start(`self-${n}`, 12, n % 2 ? 'advanced' : 'standard');
    play(g, () => false, (s, a, name) => {
      const { you, ...rest } = varsOf(s, a.seat);
      const role = s.secret.roles[a.seat];
      assert.equal(you.role, role);
      assert.deepEqual(Object.entries(you.packmates ?? {}), isWolf(role) ? s.seats.filter((id) => id !== a.seat && isWolf(s.secret.roles[id])).map((id) => [id, s.out.includes(id) ? 'out' : 'alive']) : []);
      const night = (k) => s.secret.log.filter((x) => x[k]).length;
      const witchSawNoSave = s.secret.log.filter((x) => x.witchSaw && !x.saved).length;
      assert.equal((you.did ?? []).length, { seer: s.secret.checks.length, guard: night('guard'), witch: night('saved') + night('poison') + witchSawNoSave }[role] ?? 0);
      // Deal every hidden thing about the others differently: this seat's turn must read the same.
      const other = structuredClone(s); const { secret } = other;
      const hidden = s.seats.filter((id) => id !== a.seat && !(isWolf(role) && isWolf(secret.roles[id])));
      const dealt = hidden.map((id) => secret.roles[id]);
      hidden.forEach((id, k) => { secret.roles[id] = dealt[(k + 1) % dealt.length]; });
      const swap = (id) => (id ? hidden[(hidden.indexOf(id) + 1) % hidden.length] : id);
      for (const x of secret.log) { if (role !== 'guard') x.guard = swap(x.guard); if (role !== 'witch') Object.assign(x, { poison: swap(x.poison), saved: !x.saved, witchSaw: swap(x.witchSaw) }); }
      if (secret.shot && secret.shot.seat !== a.seat) secret.shot = null;
      if (role !== 'seer') for (const c of secret.checks) Object.assign(c, { target: swap(c.target), wolf: !c.wolf });
      if (role !== 'witch') secret.potions = { save: !secret.potions.save, poison: !secret.potions.poison };
      assert.deepEqual(varsOf(other, a.seat), { you, ...rest }, `${role} ${name}`);
      if (you.did) seen.add(role);
      if (name === 'night_guard') return { target: rest.options[0] };
      return name === 'night_witch' && s.secret.potions.save && s.secret.kill && s.secret.kill !== a.seat ? { action: 'save', target: s.secret.kill } : {};
    });
  }
  assert.deepEqual([...seen].sort(), ['guard', 'seer', 'witch']);
});

test('whichever turn a summary falls on, the votes and deaths of every finished day are in that turn or the two before it', () => {
  // The platform summarises a seat's stream but keeps its last two turns whole.
  let late = 0; let pages = 0;
  for (let n = 0; n < 8; n++) {
    const g = start(`past-${n}`, 12, n % 2 ? 'advanced' : 'standard');
    const turns = {};
    play(g, () => false, (s, a, name) => {
      const { pastDays } = nowOf(g, a.seat);
      const mine = (turns[a.seat] ??= []); mine.push(pastDays ?? null);
      if (s.day > 1 && !s.out.includes(a.seat)) {
        const table = mine.slice(-3).findLast(Boolean);
        assert.equal(table?.length, s.day - 1, `${a.seat} ${name} ${a.why} on day ${s.day}`);
        if (name === 'night_wolves' && s.secret.packRound === 2) late++;
      }
      if (pastDays) {
        pages++;
        pastDays.forEach((line, k) => {
          const pairs = [...line.matchAll(/([\d ]+) > (\d+|nobody)/g)].flatMap(([, from, to]) => from.trim().split(' ').map((v) => `${v}>${to}`)).sort();
          assert.deepEqual(pairs, s.votes.filter((v) => v.day === k + 1).flatMap((v) => v.ballots.map(([from, to]) => `${from}>${to || 'nobody'}`)).sort());
          assert.deepEqual([...line.matchAll(/seat (\d+) \((\w+)\)/g)].map((m) => [m[1], m[2]]), s.deaths.filter((d) => d.day === k + 1).map((d) => [d.seat.slice(5), d.how]));
        });
      }
      // The pack disagrees at first, so it talks twice; ties send the day to a runoff.
      if (name === 'night_wolves') return { target: aliveIds(s).filter((id) => !isWolf(s.secret.roles[id]))[s.secret.packRound === 1 ? s.secret.pending.length % 2 : 0] };
      if (name === 'cast_vote') { const c = s.step.cands.filter((id) => id !== a.seat); return { target: c[a.why === 'day' ? s.step.at % 2 : 0] ?? 'none' }; }
      return {};
    });
  }
  assert.ok(late > 4 && pages > 40, `${late} ${pages}`);
});

test('witch you.did records wolves attack target when witch held save and passed, and never leaks kills after save is spent', () => {
  let verifiedNoSave = false;
  let verifiedAfterSpent = false;
  for (let n = 0; n < 6 && (!verifiedNoSave || !verifiedAfterSpent); n++) {
    const g = start(`witch-saw-${n}`, 12, 'advanced');
    // Keep witch alive by always having wolves bite a villager, guard miss, and village abstain.
    let saveNight = null;
    play(g, (s) => s.day > 4, (s, a, name) => {
      const role = s.secret.roles[a.seat];
      if (name === 'night_guard') {
        const w = aliveIds(s).find((id) => isWolf(s.secret.roles[id]) && id !== s.secret.lastGuard);
        return { target: w ?? 'none' };
      }
      if (name === 'night_wolves') {
        const v = aliveIds(s).find((id) => s.secret.roles[id] === 'villager' && id !== s.human)
          ?? aliveIds(s).find((id) => !isWolf(s.secret.roles[id]) && s.secret.roles[id] !== 'witch');
        return { target: v, packChat: `N${s.day} plan from ${a.seat}` };
      }
      if (name === 'night_witch') {
        // Night 1: hold save potion and intentionally pass; Night 2: spend save potion; Night 3+: save is gone!
        if (s.day === 1) return { action: 'pass', target: 'none' };
        if (s.day === 2 && s.secret.potions.save && s.secret.kill && s.secret.kill !== a.seat) {
          saveNight = 2;
          return { action: 'save', target: s.secret.kill };
        }
        return { action: 'pass', target: 'none' };
      }
      if (name === 'cast_vote') return { target: 'none' };
      if (role === 'witch' && s.day === 2) {
        const { you } = varsOf(s, a.seat);
        const n1 = s.secret.log.find((x) => x.night === 1);
        if (n1?.kill) {
          assert.ok(
            (you.did ?? []).includes(`night 1: wolves attacked ${n1.kill} (did not save)`),
            `Day 2 witch you.did must include Night 1 unseen-save pass target (got ${JSON.stringify(you.did)})`
          );
          verifiedNoSave = true;
        }
      }
      if (role === 'witch' && s.day >= 4 && saveNight === 2) {
        const { you } = varsOf(s, a.seat);
        const n3 = s.secret.log.find((x) => x.night === 3);
        if (n3?.kill) {
          assert.ok(
            !(you.did ?? []).some((line) => line.startsWith('night 3: wolves attacked')),
            `After spending save on Night 2, Night 3 kill must NEVER leak into witch you.did (got ${JSON.stringify(you.did)})`
          );
          verifiedAfterSpent = true;
        }
      }
      // Verify no non-witch seat ever sees witchSaw info in you.did
      if (role !== 'witch') {
        const { you } = varsOf(s, a.seat);
        assert.ok(!(you.did ?? []).some((line) => line.includes('wolves attacked')), `non-witch ${role} must never see witchSaw`);
      }
      return {};
    });
  }
  assert.equal(verifiedNoSave, true, 'verified witchSaw recorded when witch held save and passed');
  assert.equal(verifiedAfterSpent, true, 'verified witchSaw stays hidden after save potion is spent');
});

test('packTalk is wolf-only, survives compaction on the pastDays cadence, and keeps Night 1 plus the latest finished night', () => {
  let sawWolfPackTalk = false;
  let verifiedWindowTrim = false;
  let checkedGoodSeats = 0;
  for (let n = 0; n < 2; n++) {
    const g = start(`packtalk-${n}`, 12, 'advanced');
    const turns = {};
    play(g, (s) => s.day > 5, (s, a, name) => {
      const role = s.secret.roles[a.seat];
      const now = nowOf(g, a.seat);
      if (!isWolf(role)) {
        checkedGoodSeats += 1;
        assert.equal('packTalk' in now, false, `good seat ${a.seat} (${role}) must NEVER receive packTalk`);
      } else {
        const mine = (turns[a.seat] ??= []);
        mine.push(now.packTalk ?? null);
        const finishedWolfChats = s.table.events.filter((e) => e.channel === 'wolves' && e.kind === 'chat' && e.round < s.day && e.text);
        if (s.day > 1 && finishedWolfChats.length > 0 && !s.out.includes(a.seat)) {
          const recent = mine.slice(-3).findLast(Boolean);
          assert.ok(Array.isArray(recent) && recent.length > 0, `wolf ${a.seat} ${name} day ${s.day} must have packTalk in current turn or previous two`);
        }
        if (now.packTalk) {
          sawWolfPackTalk = true;
          assert.ok(now.packTalk.every((line) => !line.startsWith(`N${s.day}:`)), 'packTalk must only include finished nights (< current day)');
          if (s.day >= 5) {
            // On Day 5, finished nights are 1, 2, 3, 4 -> must keep Night 1 + latest finished night (N4), omitting N2/N3.
            const hasN1 = now.packTalk.some((line) => line.startsWith('N1:'));
            const hasN2 = now.packTalk.some((line) => line.startsWith('N2:'));
            const hasN3 = now.packTalk.some((line) => line.startsWith('N3:'));
            const hasN4 = now.packTalk.some((line) => line.startsWith('N4:'));
            if (hasN1 && hasN4) {
              assert.equal(hasN2, false, `Day 5 packTalk must omit N2 (got ${JSON.stringify(now.packTalk)})`);
              assert.equal(hasN3, false, `Day 5 packTalk must omit N3 (got ${JSON.stringify(now.packTalk)})`);
              verifiedWindowTrim = true;
            }
          }
        }
      }
      if (name === 'night_guard') {
        const target = aliveIds(s).find((id) => !isWolf(s.secret.roles[id]) && id !== s.secret.lastGuard);
        return { target: target ?? 'none' };
      }
      if (name === 'night_wolves') {
        const guarded = s.secret.guarded;
        const target = guarded && !isWolf(s.secret.roles[guarded]) ? guarded : aliveIds(s).find((id) => !isWolf(s.secret.roles[id]));
        return { target, packChat: `N${s.day} ${a.seat}分工計畫` };
      }
      if (name === 'cast_vote') return { target: 'none' };
      return {};
    });
  }
  assert.ok(checkedGoodSeats > 100, 'checked many good-seat turns');
  assert.equal(sawWolfPackTalk, true, 'wolves received packTalk');
  assert.equal(verifiedWindowTrim, true, 'verified Day 5+ packTalk keeps Night 1 + latest finished night');
});
