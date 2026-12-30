// Multi-human werewolf rules: 0..N human seats, per-seat pure visibility (seatView),
// multi-human turn-taking / voting / night actions, AI takeover & handback, and old-save compatibility.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, hashState } from '../components/game-core/src/index.mjs';
import * as T from '../components/multi-context-table/src/index.mjs';
import {
  makeWolf, ALL_SEATS, AI_CONTEXTS, isWolf, aliveIds, chooseOptions, current, autoMove,
  humansOf, takeoverOf, isHumanSeat, isAiTakenOver, isHuman, pendingHumans, seatView,
  stepFor, toolFor, advisorVars, humanTitle,
} from '../cards/wolf6/rules.mjs';
import { factsOf } from '../cards/wolf6/facts.mjs';
import { startPages, settle, toLatest, livePage, mayRun } from '../cards/wolf6/pages.mjs';
import { modelOf } from '../cards/wolf6/model.mjs';
import { reply } from './support/wolf6-answer.mjs';

const def = makeWolf(T);
const ok = (r) => (assert.ok(r.ok, r.error), r);
const fresh = (seed = 'mp') => createGame(def, {}, { seed });

function humanMoveFor(g, seat, pick = {}) {
  const s = g.state;
  const a = current(s);
  const others = aliveIds(s).filter((id) => id !== seat);
  if (s.phase === 'night') {
    const st = s.night.step;
    if (pick.night) return ok(g.dispatch('night_choice', { ...pick.night, seat }));
    if (st === 'wolves') return ok(g.dispatch('night_choice', { use: 'kill', target: others.find((id) => !isWolf(s.secret.roles[id])), ...(pick.say ? { say: pick.say } : {}), seat }));
    if (st === 'seer') return ok(g.dispatch('night_choice', { use: 'check', target: others[0], seat }));
    if (st === 'guard') return ok(g.dispatch('night_choice', { use: 'pass', target: null, seat }));
    return ok(g.dispatch('night_choice', { use: 'pass', target: null, seat }));
  }
  if (a.kind === 'run') return ok(g.dispatch('run', { join: pick.run ?? false, seat }));
  if (a.kind === 'speak') return ok(g.dispatch('speak', { text: pick.text ?? `Seat ${seat} speaking.`, seat }));
  if (a.kind === 'vote') return ok(g.dispatch('vote', { target: pick.vote !== undefined ? pick.vote : null, seat }));
  if (a.why === 'direction') return ok(g.dispatch('choose', { target: null, dir: pick.dir ?? 1, seat }));
  return ok(g.dispatch('choose', { target: pick.choose ?? (a.why === 'claw' ? chooseOptions(s, seat, a.why)[0] : null), seat }));
}

function aiMove(g, answer) {
  const a = current(g.state);
  ok(g.dispatch('begin_turn', { seatId: a.seat }, { source: 'system' }));
  const pick = answer?.(g.state, a);
  if (pick) return ok(reply(g, pick));
  const m = autoMove(g.state);
  assert.ok(m, `autoMove returned null for ${JSON.stringify(a)}`);
  return ok(g.dispatch(m.name, m.args, { source: 'system' }));
}

function playTo(g, stop = () => false, { humanPick, aiAnswer, onStep } = {}) {
  for (let i = 0; i < 3000 && g.state.phase !== 'end' && !stop(g.state); i++) {
    const a = current(g.state);
    assert.ok(a, `stalled: ${JSON.stringify({ phase: g.state.phase, step: g.state.step, queue: g.state.queue })}`);
    onStep?.(g.state, a, i);
    if (isHuman(g.state, a.seat)) {
      humanMoveFor(g, a.seat, typeof humanPick === 'function' ? humanPick(g.state, a, i) : humanPick);
    } else {
      aiMove(g, aiAnswer);
    }
  }
}

// ---- 1. State, deal validation, old saves & single-player compatibility

test('deal validates human seat lists and preserves single-player state & RNG when humans is omitted', () => {
  const g1 = fresh('sp-exact');
  ok(g1.dispatch('deal', { players: 9, level: 'standard', prefer: 'seer', lang: 'en' }));
  assert.deepEqual(g1.state.humans, [g1.state.human]);
  assert.deepEqual(g1.state.takeover, []);
  assert.deepEqual(def.project(g1.state).humans, [g1.state.human]);
  assert.deepEqual(def.project(g1.state).takeover, []);

  // Invalid human lists are rejected cleanly.
  const bad = fresh('bad-humans');
  assert.equal(bad.dispatch('deal', { players: 6, level: 'easy', prefer: 'random', lang: 'en', humans: ['seat_7'] }).ok, false);
  assert.equal(bad.dispatch('deal', { players: 6, level: 'easy', prefer: 'random', lang: 'en', humans: ['seat_1', 'seat_1'] }).ok, false);
  assert.equal(bad.dispatch('deal', { players: 12, level: 'standard', prefer: 'random', lang: 'en', humans: ['seat_13'] }).ok, false);
  assert.equal(bad.state.phase, 'lobby');
  // With ai_12 added, a 12-seat all-AI deal (`humans: []`) is now valid (12 AI contexts <= 12).
  const allAi12 = fresh('all-ai-12');
  assert.equal(allAi12.dispatch('deal', { players: 12, level: 'standard', prefer: 'random', lang: 'en', humans: [] }).ok, true);
  assert.equal(allAi12.state.phase, 'night');
});

test('old single-human saves without `humans` or `takeover` load, render, and play cleanly to the end', () => {
  const g = fresh('old-save-compat');
  ok(g.dispatch('deal', { players: 6, level: 'standard', prefer: 'seer', lang: 'zh-Hant' }));
  // Strip new fields to simulate a pre-multiplayer wolf-table-2 save snapshot.
  const oldSnap = structuredClone(g.state);
  delete oldSnap.humans;
  delete oldSnap.takeover;

  assert.deepEqual(humansOf(oldSnap), [oldSnap.human]);
  assert.deepEqual(takeoverOf(oldSnap), []);
  assert.equal(isHuman(oldSnap, oldSnap.human), true);
  assert.equal(isHumanSeat(oldSnap, oldSnap.human), true);
  assert.deepEqual(def.project(oldSnap).humans, [oldSnap.human]);

  const oldDef = { ...def, initial: () => structuredClone(oldSnap) };
  const restored = createGame(oldDef, {}, { seed: 'old-save-compat' });
  const view = seatView(restored.state, restored.state.human);
  assert.equal(view.role, 'seer');
  assert.equal(factsOf(restored.state, 0).role, 'seer');
  assert.equal(factsOf(view, 0).role, 'seer');

  // Single-player commands without `seat` still work, and takeover/handback also work on old saves.
  let tookOver = false;
  for (let i = 0; i < 1000 && restored.state.phase !== 'end'; i++) {
    const s = restored.state;
    const a = current(s);
    if (a.seat === s.human && s.phase === 'day' && a.kind === 'speak' && !tookOver) {
      tookOver = true;
      ok(restored.dispatch('takeover', { seat: s.human }, { source: 'system' }));
      aiMove(restored);
      ok(restored.dispatch('handback', { seat: s.human }, { source: 'system' }));
      continue;
    }
    if (isHuman(s, a.seat)) {
      const others = aliveIds(s).filter((id) => id !== s.human);
      if (a.kind === 'night') ok(restored.dispatch('night_choice', s.night.step === 'seer' ? { use: 'check', target: others[0] } : { use: 'pass', target: null }));
      else if (a.kind === 'speak') ok(restored.dispatch('speak', { text: 'Old save speech.' }));
      else if (a.kind === 'vote') ok(restored.dispatch('vote', { target: null }));
      else ok(restored.dispatch('choose', { target: null }));
    } else {
      aiMove(restored);
    }
  }
  assert.equal(restored.state.phase, 'end');
  assert.ok(tookOver);
});

// ---- 2. Pure per-seat visibility (seatView): roles, wolf pack chat, seer checks, witch potions, guard, votes, runs

test('seatView is pure and never leaks hidden roles to other living seats or spectators', () => {
  const g = fresh('privacy-roles');
  const humans = ALL_SEATS.slice(0, 12);
  ok(g.dispatch('deal', { players: 12, level: 'advanced', prefer: 'random', lang: 'en', humans }));
  const before = JSON.stringify(g.state);

  const roles = g.state.secret.roles;
  const wolves = g.state.seats.filter((id) => isWolf(roles[id]));

  for (const me of [...g.state.seats, null]) {
    // Living players cannot peek even if peek: true is requested.
    const view = seatView(g.state, me, { peek: me !== null });
    assert.equal(JSON.stringify(g.state), before, 'seatView never mutates state');
    const serialized = JSON.stringify(view);
    assert.deepEqual(JSON.parse(serialized), view, 'seatView returns plain JSON');

    if (me === null) {
      assert.deepEqual(view.secret.roles, {});
      assert.equal(view.role, null);
    } else if (isWolf(roles[me])) {
      assert.deepEqual(Object.keys(view.secret.roles).sort(), [...wolves].sort());
      for (const id of g.state.seats) {
        if (!wolves.includes(id)) assert.equal(view.secret.roles[id], undefined);
      }
    } else {
      assert.deepEqual(view.secret.roles, { [me]: roles[me] });
    }

    // No other seat's private channels or roles leak via table.seats.
    for (const row of view.table.seats) {
      if (row.seatId !== me) assert.deepEqual(row.channels, ['public']);
    }

    // Mutating the returned view must not mutate original state.
    view.seats.push('seat_99');
    view.secret.roles.seat_99 = 'wolf';
    assert.equal(JSON.stringify(g.state), before);
  }
});

test('seatView isolates wolf pack night talk, signals, picks, seer checks, witch potions/victim, and guard history', () => {
  const g = fresh('privacy-night');
  const humans = ALL_SEATS.slice(0, 12);
  ok(g.dispatch('deal', { players: 12, level: 'advanced', prefer: 'random', lang: 'en', humans }));
  const roles = g.state.secret.roles;
  const find = (r) => g.state.seats.find((id) => roles[id] === r);
  const guardSeat = find('guard');
  const witchSeat = find('witch');
  const seerSeat = find('seer');
  const villagerSeat = find('villager');
  const wolves = g.state.seats.filter((id) => isWolf(roles[id]));
  const nonWolves = g.state.seats.filter((id) => !isWolf(roles[id]));

  // 1) Guard acts on Night 1
  const guardedTarget = villagerSeat;
  assert.equal(current(g.state).seat, guardSeat);
  // Before guard acts, non-guards see night.step === null
  assert.equal(seatView(g.state, villagerSeat).night.step, null);
  assert.equal(seatView(g.state, guardSeat).night.step, 'guard');
  ok(g.dispatch('night_choice', { use: 'guard', target: guardedTarget, seat: guardSeat }));

  // Verify guard choice is hidden from everyone except guard
  assert.equal(seatView(g.state, guardSeat).secret.guarded, guardedTarget);
  for (const other of g.state.seats.filter((id) => id !== guardSeat)) {
    const v = seatView(g.state, other);
    assert.equal(v.secret.guarded, null);
    assert.equal(v.secret.lastGuard, null);
  }

  // 2) Wolves act on Night 1 with secret chat + signal + disagreement -> round 2
  const SECRET_PACK_TEXT = 'PACK_ONLY_SECRET_PHRASE_881';
  const [targetA, targetB] = nonWolves.filter((id) => id !== guardSeat && id !== witchSeat);
  const w1 = current(g.state).seat;
  assert.ok(wolves.includes(w1));
  ok(g.dispatch('signal', { key: 'lead', seat: w1 }));
  // Duplicate signal by same wolf rejected; second wolf can still signal.
  assert.equal(g.dispatch('signal', { key: 'lowkey', seat: w1 }).ok, false);
  const w2 = wolves.find((id) => id !== w1);
  ok(g.dispatch('signal', { key: 'lowkey', seat: w2 }));
  // Non-wolf cannot signal.
  assert.equal(g.dispatch('signal', { key: 'lead', seat: villagerSeat }).ok, false);

  // Round 1: split vote so packRound advances to 2
  for (let i = 0; i < wolves.length; i++) {
    const w = current(g.state).seat;
    ok(g.dispatch('night_choice', {
      use: 'kill',
      target: i === 0 ? targetA : targetB,
      say: i === 0 ? SECRET_PACK_TEXT : '',
      seat: w,
    }));
  }
  assert.equal(g.state.secret.packRound, 2);

  // Mid-wolf-night privacy check: every wolf sees pack talk & picks; NO non-wolf sees ANY of it!
  for (const w of wolves) {
    const vw = seatView(g.state, w);
    assert.equal(vw.night.step, 'wolves');
    assert.equal(vw.secret.packRound, 2);
    assert.ok(vw.table.events.some((e) => e.channel === 'wolves' && e.text === SECRET_PACK_TEXT));
    assert.ok(vw.table.events.some((e) => e.channel === 'wolves' && e.kind === 'signal'));
  }
  for (const other of [...nonWolves, null]) {
    const vo = seatView(g.state, other);
    const json = JSON.stringify(vo);
    assert.equal(vo.night.step, null, `${other} must not know it is wolves step`);
    assert.equal(vo.secret.packRound, 0);
    assert.deepEqual(vo.secret.picks, {});
    assert.ok(!json.includes(SECRET_PACK_TEXT), `${other} must not see wolf pack chat`);
    assert.ok(!json.includes('"wolves"'), `${other} must not see wolves channel`);
    assert.ok(!json.includes('Back me up'), `${other} must not see wolf signals`);
  }

  // Round 2: all wolves agree on targetB (not guarded, not witch)
  for (let i = 0; i < wolves.length; i++) {
    const w = current(g.state).seat;
    ok(g.dispatch('night_choice', { use: 'kill', target: targetB, seat: w }));
  }

  // 3) Witch step on Night 1: witch sees victim & potions; nobody else does!
  assert.equal(g.state.night.step, 'witch');
  assert.equal(current(g.state).seat, witchSeat);
  const vWitch = seatView(g.state, witchSeat);
  assert.equal(vWitch.night.step, 'witch');
  assert.equal(vWitch.secret.kill, targetB);
  assert.deepEqual(vWitch.secret.potions, { save: true, poison: true });
  assert.ok(vWitch.table.events.some((e) => e.channel === `private:${witchSeat}` && e.action?.kind === 'victim' && e.action.target === targetB));

  for (const other of [...g.state.seats.filter((id) => id !== witchSeat), null]) {
    const vo = seatView(g.state, other);
    assert.equal(vo.secret.potions, null, `${other} must not see witch potions`);
    assert.equal(vo.secret.kill, null, `${other} must not see witch victim`);
    assert.equal(vo.secret.saved, false);
    assert.equal(vo.secret.poisoned, null);
    assert.ok(!vo.table.events.some((e) => e.action?.kind === 'victim'), `${other} must not see victim event`);
  }

  // Witch saves targetB -> save potion becomes false
  ok(g.dispatch('night_choice', { use: 'save', target: targetB, seat: witchSeat }));

  // 4) Seer step on Night 1: seer checks a wolf
  assert.equal(g.state.night.step, 'seer');
  assert.equal(current(g.state).seat, seerSeat);
  const checkedWolf = wolves[0];
  ok(g.dispatch('night_choice', { use: 'check', target: checkedWolf, seat: seerSeat }));

  // Now Day 1 (campaign): verify seer's check & witch's potions stay strictly private!
  assert.equal(g.state.phase, 'day');
  const vSeer = seatView(g.state, seerSeat);
  assert.equal(vSeer.secret.checks.length, 1);
  assert.deepEqual(vSeer.secret.checks[0], { night: 1, seer: seerSeat, target: checkedWolf, wolf: true });
  assert.ok(vSeer.table.events.some((e) => e.channel === `private:${seerSeat}` && e.action?.kind === 'check'));
  assert.equal(factsOf(vSeer, Infinity).known[checkedWolf]?.side, 'wolf');

  for (const other of [...g.state.seats.filter((id) => id !== seerSeat), null]) {
    const vo = seatView(g.state, other);
    assert.deepEqual(vo.secret.checks, [], `${other} must not see seer checks`);
    assert.ok(!vo.table.events.some((e) => e.action?.kind === 'check'), `${other} must not see seer check event`);
    if (other && !isWolf(roles[other])) {
      assert.equal(factsOf(vo, Infinity).known[checkedWolf], undefined);
    }
  }

  // Also verify Night 2 witch with save=false does NOT see Night 2's wolf attack victim!
  playTo(g, (s) => s.phase === 'night' && s.day === 2 && s.night.step === 'witch');
  assert.equal(g.state.secret.potions.save, false);
  const vWitchN2 = seatView(g.state, witchSeat);
  assert.deepEqual(vWitchN2.secret.potions, { save: false, poison: true });
  assert.equal(vWitchN2.secret.kill, null, 'witch without save potion must not see tonight\'s attack target');
  assert.ok(!vWitchN2.table.events.some((e) => e.round === 2 && e.action?.kind === 'victim'));
});

test('seatView hides unrevealed votes, unrevealed sheriff runs, hidden day hunter shots, and works with modelOf/factsOf/pages', () => {
  const g = fresh('privacy-day');
  const humans = ALL_SEATS.slice(0, 9);
  ok(g.dispatch('deal', { players: 9, level: 'standard', prefer: 'random', lang: 'zh-Hant', humans }));

  // Advance to Day 1 sheriff election (`run`)
  playTo(g, (s) => s.phase === 'day' && s.step?.kind === 'run' && s.step.why === 'run');
  // Submit out-of-order: seat_5 answers BEFORE seat_1
  ok(g.dispatch('run', { join: true, seat: 'seat_5' }));
  // Duplicate answer rejected
  assert.equal(g.dispatch('run', { join: false, seat: 'seat_5' }).ok, false);
  // seat_5 sees its own run choice; seat_1 does NOT see seat_5's run choice
  assert.equal(seatView(g.state, 'seat_5').secret.runs.seat_5, 'run');
  assert.deepEqual(seatView(g.state, 'seat_1').secret.runs, {});
  assert.equal(livePage(seatView(g.state, 'seat_1')).kind, 'ask');
  assert.equal(livePage(seatView(g.state, 'seat_5')).kind, 'askwait');

  // Finish election and advance to Day 1 vote
  playTo(g, (s) => s.phase === 'day' && s.step?.kind === 'vote' && s.step.why === 'day');
  const voters = [...g.state.step.order];
  const [firstVoter, secondVoter] = voters;
  const pickTarget = g.state.step.cands.find((id) => id !== firstVoter && id !== secondVoter);
  // Second voter votes BEFORE first voter (concurrent voting)
  ok(g.dispatch('vote', { target: pickTarget, seat: secondVoter }));
  // Duplicate vote rejected
  assert.equal(g.dispatch('vote', { target: null, seat: secondVoter }).ok, false);
  // Self vote rejected
  assert.equal(g.dispatch('vote', { target: firstVoter, seat: firstVoter }).ok, false);

  // Privacy check on unrevealed votes
  const vFirst = seatView(g.state, firstVoter);
  const vSecond = seatView(g.state, secondVoter);
  assert.deepEqual(vFirst.secret.votes, {}, 'unrevealed vote of another seat is hidden');
  assert.equal(vSecond.secret.votes[secondVoter].target, pickTarget, 'voter sees own ballot');

  // modelOf works directly on a projected seatView.
  const blankNotes = { marks: {}, memo: {}, lines: [], guesses: [], peek: false, showMarks: true };
  const mFirst = modelOf({ s: vFirst, p: toLatest(vFirst, startPages()), notes: blankNotes, lang: 'zh-Hant', art: () => 'none' });
  const mSecond = modelOf({ s: vSecond, p: toLatest(vSecond, startPages()), notes: blankNotes, lang: 'zh-Hant', art: () => 'none' });
  assert.equal(mFirst.page.v, 'vote');
  assert.equal(mSecond.page.v, 'voting');
  assert.equal(mSecond.queued, g.state.seats.indexOf(pickTarget) + 1);
  assert.equal(mFirst.count.done, 1);
  assert.ok(mFirst.guess.full > 0, 'guessOf counts board targets without reading other seats roles');

  // Verify dead player peek vs living player peek, and dead wolf isolation from later wolf chat!
  const deadTarget = g.state.step.cands.find((id) => isWolf(g.state.secret.roles[id])) ?? g.state.step.cands[0];
  for (const v of voters) {
    if (!g.state.voted.includes(v)) {
      ok(g.dispatch('vote', { target: v === deadTarget ? null : deadTarget, seat: v }));
    }
  }
  playTo(g, (s) => s.phase === 'night' && s.day === 2);
  assert.ok(g.state.out.includes(deadTarget));
  const deadNoPeek = seatView(g.state, deadTarget, { peek: false });
  const deadPeek = seatView(g.state, deadTarget, { peek: true });
  assert.equal(Object.keys(deadPeek.secret.roles).length, 9, 'dead player with peek:true sees all roles');
  assert.ok(Object.keys(deadNoPeek.secret.roles).length < 9, 'dead player without peek does not see all roles');
  const livingOther = aliveIds(g.state).find((id) => !isWolf(g.state.secret.roles[id]));
  assert.deepEqual(seatView(g.state, livingOther, { peek: true }).secret.roles, { [livingOther]: g.state.secret.roles[livingOther] }, 'living player cannot peek');

  // If a wolf was exiled on Day 1, Night 2 wolf chat must NOT appear in the dead wolf's seatView!
  if (isWolf(g.state.secret.roles[deadTarget])) {
    playTo(g, (s) => s.phase === 'night' && s.day === 2 && s.night.step === 'wolves');
    const N2_SECRET = 'NIGHT2_ALIVE_WOLVES_ONLY_992';
    const liveWolf = current(g.state).seat;
    const prey = aliveIds(g.state).find((id) => !isWolf(g.state.secret.roles[id]));
    ok(g.dispatch('night_choice', { use: 'kill', target: prey, say: N2_SECRET, seat: liveWolf }));
    assert.ok(!JSON.stringify(seatView(g.state, deadTarget)).includes(N2_SECRET), 'eliminated wolf does not see later nights wolf chat');
    const otherLiveWolf = aliveIds(g.state).find((id) => id !== liveWolf && isWolf(g.state.secret.roles[id]));
    if (otherLiveWolf) assert.ok(JSON.stringify(seatView(g.state, otherLiveWolf)).includes(N2_SECRET));
  }

  // Also test day hunter choose/shoot redacts step.seat for other seats
  const gh = fresh('privacy-day-hunter');
  ok(gh.dispatch('deal', { players: 6, level: 'standard', prefer: 'hunter', lang: 'zh-Hant', humans: ALL_SEATS.slice(0, 6) }));
  const hunterSeat = 'seat_1';
  assert.equal(gh.state.secret.roles[hunterSeat], 'hunter');
  playTo(gh, (s) => s.phase === 'day' && s.step?.kind === 'vote' && s.step.why === 'day', {
    humanPick: (s) => (s.phase === 'night' && s.night.step === 'wolves'
      ? { night: { use: 'kill', target: aliveIds(s).find((id) => !isWolf(s.secret.roles[id]) && id !== hunterSeat) } }
      : {}),
  });
  for (const v of [...gh.state.step.order]) {
    ok(gh.dispatch('vote', { target: v === hunterSeat ? null : hunterSeat, seat: v }));
  }
  assert.deepEqual(current(gh.state), { seat: hunterSeat, kind: 'speak', why: 'last' });
  ok(gh.dispatch('speak', { text: 'My last words.', seat: hunterSeat }));
  assert.deepEqual(current(gh.state), { seat: hunterSeat, kind: 'choose', why: 'shoot' });
  const otherAlive = aliveIds(gh.state).find((id) => id !== hunterSeat);
  assert.equal(seatView(gh.state, hunterSeat).step.seat, hunterSeat);
  assert.equal(seatView(gh.state, hunterSeat).step.why, 'shoot');
  assert.equal(seatView(gh.state, otherAlive).step.seat, null, 'day hunter shoot hides shooter seat from others');
  assert.equal(seatView(gh.state, otherAlive).step.why, null, 'day hunter shoot hides shoot why from others');
  assert.deepEqual(advisorVars(T, gh.state, { seat: null }).seat, null);
  assert.equal(advisorVars(T, gh.state, { seat: null }).role, null);
  assert.deepEqual(advisorVars(T, gh.state, { seat: null }).record, []);
});

// ---- 3. Multi-human turn-taking, spoofing rejection, explode, sheriff direction, AI takeover & handback

test('multi-human rules enforce turn ownership, reject spoofing/omitted seat, and support explode & sheriff direction', () => {
  const g = fresh('turn-ownership');
  const humans = ['seat_1', 'seat_3', 'seat_5', 'seat_7', 'seat_9'];
  ok(g.dispatch('deal', { players: 9, level: 'advanced', prefer: 'wolfking', lang: 'en', humans }));
  assert.equal(g.state.secret.roles.seat_1, 'wolfking');

  // Omitting `seat` in a multi-human match must fail.
  playTo(g, (s) => s.phase === 'day' && s.step?.kind === 'run');
  assert.equal(g.dispatch('run', { join: true }).ok, false);
  // AI seat cannot use human command.
  assert.equal(g.dispatch('run', { join: true, seat: 'seat_2' }).ok, false);

  // Elect seat_3 (second human) as sheriff and verify seat_3 gets `direction` choice!
  for (const h of humans) ok(g.dispatch('run', { join: h === 'seat_3', seat: h }));
  playTo(g, (s) => s.step?.kind === 'choose' && s.step.why === 'direction', { aiAnswer: (s, a) => (a.kind === 'run' ? { choice: 'stay' } : null) });
  assert.deepEqual(current(g.state), { seat: 'seat_3', kind: 'choose', why: 'direction' });
  // Another human cannot pick direction for seat_3
  assert.equal(g.dispatch('choose', { target: null, dir: -1, seat: 'seat_1' }).ok, false);
  ok(g.dispatch('choose', { target: null, dir: -1, seat: 'seat_3' }));

  // During day speeches, wrong human cannot speak
  assert.equal(g.state.step.kind, 'speak');
  const speaker = current(g.state).seat;
  const wrongHuman = humans.find((id) => id !== speaker);
  assert.equal(g.dispatch('speak', { text: 'Spoof!', seat: wrongHuman }).ok, false);

  // Living human wolf (seat_1) can explode during speeches, even while an AI speaker is bound!
  assert.equal(g.dispatch('explode', { seat: wrongHuman === 'seat_1' ? 'seat_3' : wrongHuman }).ok, false);
  playTo(g, (s) => s.phase === 'day' && s.step?.kind === 'speak' && !isHuman(s, current(s).seat));
  if (aliveIds(g.state).includes('seat_1')) {
    const aiSpeaker = current(g.state).seat;
    ok(g.dispatch('begin_turn', { seatId: aiSpeaker }, { source: 'system' }));
    assert.equal(g.state.table.activeSeat, aiSpeaker);
    ok(g.dispatch('explode', { seat: 'seat_1' }));
    assert.equal(g.state.table.activeSeat, null, 'explode clears activeSeat when interrupting an AI turn');
    assert.deepEqual(current(g.state), { seat: 'seat_1', kind: 'speak', why: 'last' });
    ok(g.dispatch('speak', { text: 'Boom.', seat: 'seat_1' }));
  }
});

test('AI takeover and handback work across speech, vote, night, sheriff direction, and isolate AI contexts on the channel stream', async () => {
  const g = fresh('takeover-full');
  const humans = ['seat_1', 'seat_3', 'seat_5'];
  ok(g.dispatch('deal', { players: 6, level: 'standard', prefer: 'wolf', lang: 'en', humans }));
  // Initial AI contexts: seat_2->ai_1, seat_4->ai_2, seat_6->ai_3; ai_4..ai_11 are free.
  assert.equal(g.state.ctx.seat_1, undefined);
  assert.equal(g.state.ctx.seat_3, undefined);

  // Take over seat_1 (a human wolf!) during Night 1 wolves step
  playTo(g, (s) => s.phase === 'night' && s.night.step === 'wolves' && current(s).seat === 'seat_1');
  ok(g.dispatch('takeover', { seat: 'seat_1' }, { source: 'system' }));
  assert.equal(isHumanSeat(g.state, 'seat_1'), true);
  assert.equal(isAiTakenOver(g.state, 'seat_1'), true);
  assert.equal(isHuman(g.state, 'seat_1'), false);
  // Only seat_1 itself sees its own takeover; other players & spectators cannot tell seat_1 disconnected!
  assert.deepEqual(seatView(g.state, 'seat_1').takeover, ['seat_1']);
  assert.equal(seatView(g.state, 'seat_1').table.seats.find((x) => x.seatId === 'seat_1').isHuman, false);
  for (const other of ['seat_3', 'seat_5', null]) {
    const vo = seatView(g.state, other);
    assert.deepEqual(vo.takeover, [], `${other} must not see seat_1 takeover`);
    assert.equal(vo.table.seats.find((x) => x.seatId === 'seat_1').isHuman, true, `${other} must not see seat_1 isHuman flip`);
    assert.equal(vo.table.activeSeat, null, `${other} must not see activeSeat`);
  }
  const ctx1 = g.state.ctx.seat_1;
  assert.ok(AI_CONTEXTS.includes(ctx1), 'free AI context assigned to taken-over seat');
  // Duplicate takeover rejected; human command rejected while taken over
  assert.equal(g.dispatch('takeover', { seat: 'seat_1' }, { source: 'system' }).ok, false);
  assert.equal(g.dispatch('night_choice', { use: 'kill', target: 'seat_2', seat: 'seat_1' }).ok, false);
  // Real LLM tool command works on taken-over seat via its assigned context & channel outbox!
  const stepName = stepFor(g.state, 'seat_1');
  assert.equal(stepName, `night_wolves_${ctx1}`);
  ok(g.dispatch('begin_turn', { seatId: 'seat_1' }, { source: 'system' }));
  const vars1 = def.steps[stepName].vars(g.state, undefined, { channels: true });
  assert.equal(vars1.seatId, 'seat_1');
  assert.equal(vars1.you.role, 'wolf');
  const prey = aliveIds(g.state).find((id) => !isWolf(g.state.secret.roles[id]));
  ok(reply(g, { target: prey, packChat: 'AI takeover wolf line', privateNote: 'AI takeover wolf thought' }));

  // Verify brief was pushed for seat_1 on channel outbox and NOT visible to seat_3's seatView
  const outbox = def.channel.outbox(g.state, 0).events;
  const briefs1 = outbox.filter((e) => e.kind === 'brief' && e.audience.includes(ctx1));
  assert.equal(briefs1.length, 1);
  assert.ok(!JSON.stringify(seatView(g.state, 'seat_3')).includes('AI takeover wolf thought'));
  assert.ok(!JSON.stringify(seatView(g.state, 'seat_1')).includes('AI takeover wolf thought'), 'AI internal thoughts stay hidden before end');

  // Hand seat_1 back to human!
  ok(g.dispatch('handback', { seat: 'seat_1' }, { source: 'system' }));
  assert.equal(isHuman(g.state, 'seat_1'), true);
  assert.equal(isAiTakenOver(g.state, 'seat_1'), false);
  assert.equal(stepFor(g.state, 'seat_1'), null);
  assert.equal(g.state.table.seats.find((x) => x.seatId === 'seat_1').isHuman, true);
  // Duplicate handback rejected
  assert.equal(g.dispatch('handback', { seat: 'seat_1' }, { source: 'system' }).ok, false);

  // Now take over seat_3 -> MUST get a DIFFERENT context than ctx1 so seat_1's wolf brief never leaks to seat_3!
  ok(g.dispatch('takeover', { seat: 'seat_3' }, { source: 'system' }));
  const ctx3 = g.state.ctx.seat_3;
  assert.ok(ctx3 && ctx3 !== ctx1, `seat_3 context (${ctx3}) must differ from seat_1 context (${ctx1})`);
  const outboxAfter = def.channel.outbox(g.state, 0).events;
  assert.ok(!outboxAfter.some((e) => e.kind === 'brief' && e.audience.includes(ctx3) && e.text.includes('"seatId":"seat_1"')));
  ok(g.dispatch('handback', { seat: 'seat_3' }, { source: 'system' }));

  // Take over seat_1 a SECOND time (e.g. during Day 1 speech): reuses ctx1, does NOT push a duplicate brief,
  // and marks the channel stream stale so ctx1 receives its brief + all prior visible events on replay!
  playTo(g, (s) => s.phase === 'day' && s.step?.kind === 'speak' && current(s).seat === 'seat_1');
  const beforeOutbox = def.channel.outbox(g.state, 0);
  assert.equal(beforeOutbox.events.filter((e) => e.kind === 'brief' && e.audience.includes(ctx1)).length, 0, 'while human, outbox skips ctx1');
  ok(g.dispatch('takeover', { seat: 'seat_1' }, { source: 'system' }));
  assert.equal(g.state.ctx.seat_1, ctx1);
  assert.equal(g.state.table.events.filter((e) => e.kind === 'brief' && e.channel === 'private:seat_1').length, 1);
  const staleCheck = def.channel.outbox(g.state, beforeOutbox.through, beforeOutbox.tail);
  assert.equal(staleCheck.stale, true, 'takeover invalidates channel stream so taken-over seat gets full history');
  const replayed = def.channel.outbox(g.state, 0).events;
  assert.equal(replayed.filter((e) => e.kind === 'brief' && e.audience.includes(ctx1)).length, 1, 'replayed stream includes brief for ctx1');
  assert.ok(replayed.some((e) => e.audience.includes(ctx1) && e.text.includes('The wolves are')), 'replayed stream includes prior wolf pack deal');
  // Bind activeSeat, then hand back BEFORE AI finishes -> activeSeat must be cleared cleanly!
  ok(g.dispatch('begin_turn', { seatId: 'seat_1' }, { source: 'system' }));
  assert.equal(g.state.table.activeSeat, 'seat_1');
  ok(g.dispatch('handback', { seat: 'seat_1' }, { source: 'system' }));
  assert.equal(g.state.table.activeSeat, null);
  // Human seat_1 now speaks on its own turn!
  ok(g.dispatch('speak', { text: 'Back in control!', seat: 'seat_1' }));

  // Verify AI-taken-over vote does NOT leak privateReason in seatView.secret.votes[me]
  playTo(g, (s) => s.phase === 'day' && s.step?.kind === 'vote' && current(s).seat === 'seat_1');
  if (g.state.phase === 'day' && g.state.step?.kind === 'vote' && current(g.state)?.seat === 'seat_1') {
    const vTarget = g.state.step.cands.find((id) => id !== 'seat_1') ?? 'none';
    ok(g.dispatch('takeover', { seat: 'seat_1' }, { source: 'system' }));
    ok(g.dispatch('begin_turn', { seatId: 'seat_1' }, { source: 'system' }));
    ok(reply(g, { target: vTarget, privateReason: 'AI_SECRET_VOTE_REASON_777' }));
    const vVote = seatView(g.state, 'seat_1');
    assert.ok(!JSON.stringify(vVote).includes('AI_SECRET_VOTE_REASON_777'), 'AI privateReason must not leak into seatView');
    if (vVote.secret.votes.seat_1) assert.deepEqual(Object.keys(vVote.secret.votes.seat_1), ['target']);
    ok(g.dispatch('handback', { seat: 'seat_1' }, { source: 'system' }));
  }

  // Play to end and verify deterministic replay hash!
  playTo(g);
  assert.equal(g.state.phase, 'end');
  assert.equal(await hashState(g.replay(g.log())), await hashState(g.state));
});

test('takeover during human sheriff direction resolves direction immediately; handback during secret night shot defers shot to dawn', () => {
  // Part A: sheriff direction takeover (ensure AI wolves do not kill seat_1 on Night 1)
  const g = fresh('takeover-dir');
  const humans = ['seat_1', 'seat_2'];
  ok(g.dispatch('deal', { players: 9, level: 'standard', prefer: 'villager', lang: 'en', humans }));
  playTo(g, (s) => s.step?.kind === 'choose' && s.step.why === 'direction', {
    humanPick: (s, a) => {
      if (a.kind === 'run') return { run: a.seat === 'seat_1' };
      if (s.phase === 'night' && s.night.step === 'wolves') {
        return { night: { use: 'kill', target: aliveIds(s).find((id) => !isWolf(s.secret.roles[id]) && id !== 'seat_1') } };
      }
      return {};
    },
    aiAnswer: (s, a) => {
      if (a.kind === 'run') return { choice: 'stay' };
      if (a.kind === 'night' && s.night.step === 'wolves') {
        return { target: aliveIds(s).find((id) => !isWolf(s.secret.roles[id]) && id !== 'seat_1') };
      }
      if (a.kind === 'night' && s.night.step === 'witch') return { action: 'pass', target: 'none' };
      return null;
    },
  });
  assert.deepEqual(current(g.state), { seat: 'seat_1', kind: 'choose', why: 'direction' });
  ok(g.dispatch('takeover', { seat: 'seat_1' }, { source: 'system' }));
  assert.equal(g.state.step?.kind, 'speak', 'direction was resolved automatically on takeover');
  assert.equal(g.state.step.why, 'day');

  // Part B: 12-seat 1-human takeover now binds the 12th AI context (`ai_12`) cleanly
  const h = fresh('takeover-12-full');
  ok(h.dispatch('deal', { players: 12, level: 'standard', prefer: 'villager', lang: 'en' }));
  playTo(h, (s) => s.phase === 'day' && s.step?.kind === 'speak' && current(s).seat === s.human);
  const me = h.state.human;
  ok(h.dispatch('takeover', { seat: me }, { source: 'system' }));
  assert.equal(stepFor(h.state, me), 'table_speech_ai_12', 'ai_12 gives the 12th seat its own AI context');
  assert.ok(autoMove(h.state), 'autoMove still produces a legal fallback move');
  aiMove(h);
  ok(h.dispatch('handback', { seat: me }, { source: 'system' }));
  assert.equal(isHuman(h.state, me), true);

  // Part C: handback during secret night shot defers shot to day after dawn
  const k = fresh('handback-night-shot');
  ok(k.dispatch('deal', { players: 6, level: 'standard', prefer: 'hunter', lang: 'en', humans: ['seat_1', 'seat_2'] }));
  const hunter = 'seat_1';
  assert.equal(k.state.secret.roles[hunter], 'hunter');
  // Take over hunter before Night 2 so AI night shot is asked when wolves kill hunter on Night 2
  ok(k.dispatch('takeover', { seat: hunter }, { source: 'system' }));
  playTo(k, (s) => s.phase === 'night' && s.day === 2 && Boolean(s.secret.shot?.asked), {
    humanPick: (s) => {
      if (s.phase === 'night' && s.night.step === 'wolves') {
        const prey = s.day === 2 && aliveIds(s).includes(hunter) ? hunter : aliveIds(s).find((id) => !isWolf(s.secret.roles[id]) && id !== hunter);
        return { night: { use: 'kill', target: prey } };
      }
      return {};
    },
    aiAnswer: (s, a) => {
      if (a.kind === 'night' && s.night.step === 'wolves') {
        const prey = s.day === 2 && aliveIds(s).includes(hunter) ? hunter : aliveIds(s).find((id) => !isWolf(s.secret.roles[id]) && id !== hunter);
        return { target: prey };
      }
      if (a.kind === 'night' && s.night.step === 'witch') return { action: 'pass', target: 'none' };
      if (a.kind === 'vote') return { target: 'none' };
      return null;
    },
  });
  assert.ok(k.state.secret.shot?.asked && k.state.secret.shot.seat === hunter, 'reached secret night shot for taken-over hunter');
  ok(k.dispatch('handback', { seat: hunter }, { source: 'system' }));
  assert.equal(k.state.secret.shot, null, 'secret night shot cancelled on handback');
  playTo(k, (s) => s.phase === 'day' && current(s)?.seat === hunter && current(s)?.why === 'shoot');
  assert.deepEqual(current(k.state), { seat: hunter, kind: 'choose', why: 'shoot' });
  const target = chooseOptions(k.state, hunter, 'shoot')[0];
  ok(k.dispatch('choose', { target, seat: hunter }));
  assert.ok(k.state.out.includes(target));
});

// ---- 4. Combinations: 6-seat (0..6 humans), 2 humans, and 12 humans

test('6-seat matches play cleanly to the end for every human count from 0 to 6, with deterministic replay and leak-free seatView', async () => {
  for (let count = 0; count <= 6; count++) {
    for (const level of ['easy', 'standard']) {
      const humans = ALL_SEATS.slice(0, count);
      const g = fresh(`six-${count}-${level}`);
      ok(g.dispatch('deal', { players: 6, level, prefer: 'random', lang: 'zh-Hant', humans }));
      assert.deepEqual(g.state.humans, humans);
      assert.equal(g.state.human, humans[0] ?? null);
      assert.equal(Object.keys(g.state.ctx).length, 6 - count);

      let checks = 0;
      playTo(g, () => false, {
        humanPick: (s, a, i) => {
          if (a.kind === 'vote') {
            const c = s.step.cands.filter((id) => id !== a.seat);
            return { vote: c[i % c.length] ?? null };
          }
          return {};
        },
        aiAnswer: (s, a) => (a.kind === 'vote' ? { target: s.step.cands.find((id) => id !== a.seat) ?? 'none' } : null),
        onStep: (s, _a, i) => {
          if (i % 7 !== 0) return;
          checks++;
          // Check every human's seatView + spectator view
          for (const viewer of [...humans, null]) {
            const v = seatView(s, viewer);
            const f = factsOf(v, Infinity);
            assert.equal(f.me, viewer);
            if (viewer) assert.equal(f.role, s.secret.roles[viewer]);
            else assert.equal(f.role, null);
          }
          // Check pendingHumans & mayRun consistency
          const ph = pendingHumans(s);
          if (ph.length) assert.equal(mayRun(s, startPages()), false);
        },
      });

      assert.equal(g.state.phase, 'end', `6-seat ${count} humans (${level}) reached end`);
      assert.ok(['good', 'wolf'].includes(g.state.winner));
      assert.ok(checks > 0);
      assert.equal(await hashState(g.replay(g.log())), await hashState(g.state));

      // End-of-game seatView reveals all roles & night log and works with humanTitle / advisorVars
      for (const viewer of [...humans, null]) {
        const endView = seatView(g.state, viewer);
        assert.deepEqual(endView.revealed, g.state.revealed);
        assert.ok(Array.isArray(endView.log) && endView.log.length >= 1);
        assert.ok(typeof humanTitle(endView, { seat: viewer }) === 'string');
        if (viewer) assert.equal(advisorVars(T, g.state, { seat: viewer }).seat, viewer);
      }
    }
  }
});

test('2-human matches (6-seat and 12-seat) and a 12-human match (0 AI) play cleanly to the end', async () => {
  // 2 humans in 6-seat and 12-seat (non-adjacent seats)
  for (const [players, level, humans] of [
    [6, 'standard', ['seat_2', 'seat_5']],
    [12, 'advanced', ['seat_3', 'seat_10']],
  ]) {
    const g = fresh(`two-humans-${players}`);
    ok(g.dispatch('deal', { players, level, prefer: 'random', lang: 'en', humans }));
    assert.deepEqual(g.state.humans, humans);
    assert.equal(Object.keys(g.state.ctx).length, players - 2);
    playTo(g, () => false, {
      humanPick: (s, a, i) => ({
        run: i % 2 === 0,
        vote: a.kind === 'vote' ? (s.step.cands.filter((id) => id !== a.seat)[0] ?? null) : undefined,
      }),
      aiAnswer: (s, a) => (a.kind === 'vote' ? { target: s.step.cands.find((id) => id !== a.seat) ?? 'none' } : null),
    });
    assert.equal(g.state.phase, 'end', `2 humans in ${players}-seat ended`);
    assert.ok(['good', 'wolf'].includes(g.state.winner));
    assert.equal(await hashState(g.replay(g.log())), await hashState(g.state));
  }

  // 12 humans in 12-seat advanced (0 AI seats, full election, guard, 4 human wolves, witch, seer, hunter, whitewolf)
  const g12 = fresh('twelve-humans');
  const all12 = ALL_SEATS.slice(0, 12);
  ok(g12.dispatch('deal', { players: 12, level: 'advanced', prefer: 'random', lang: 'zh-Hant', humans: all12 }));
  assert.deepEqual(g12.state.humans, all12);
  assert.deepEqual(g12.state.ctx, {});
  assert.deepEqual(def.channel.outbox(g12.state, 0).events, [], '0 AI seats produce no channel stream events');

  playTo(g12, () => false, {
    humanPick: (s, a, i) => ({
      run: a.why === 'run' ? Number(a.seat.slice(5)) <= 4 : Number(a.seat.slice(5)) !== 4,
      vote: a.kind === 'vote' ? (s.step.cands.filter((id) => id !== a.seat)[i % 2] ?? null) : undefined,
      say: a.kind === 'night' && s.night.step === 'wolves' ? `wolf ${a.seat} night ${s.day}` : '',
    }),
  });
  assert.equal(g12.state.phase, 'end', '12-human match ended');
  assert.ok(['good', 'wolf'].includes(g12.state.winner));
  assert.ok(g12.state.sheriff || g12.state.badgeLost, 'sheriff election completed');
  assert.equal(await hashState(g12.replay(g12.log())), await hashState(g12.state));
});

// ---- 5. Non-interference differential probe (20 fixed-seed matches across 6/9/12 seats)

test('non-interference probe: mutating hidden roles, night state, hidden event counts, or another seat dropping never changes seatView', () => {
  const J = JSON.stringify;
  const diff = (a, b, p = '') => {
    if (J(a) === J(b)) return [];
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      return [...keys].flatMap((x) => diff(a[x], b[x], `${p}.${/^\d+$/.test(x) ? '#' : x}`));
    }
    return [p];
  };
  const leaks = {};
  let checks = 0;
  let games = 0;
  const check = (kind, s, viewer, mutated) => {
    const a = seatView(s, viewer);
    const b = seatView(mutated, viewer);
    checks++;
    for (const p of new Set(diff(a, b))) {
      const k = `${kind} | ${viewer ? 'player' : 'spectator'} | ${s.phase} | ${p.replace(/seat_\d+/g, 'seat_*')}`;
      leaks[k] = (leaks[k] || 0) + 1;
    }
    // Contiguous per-viewer seqs with no gaps when nothing public was evicted.
    if (a.table.evictedThroughSeq === 0) {
      for (let i = 0; i < a.table.events.length; i++) {
        assert.equal(a.table.events[i].seq, i + 1, `non-contiguous seq for ${viewer} in ${s.phase}`);
      }
    }
  };

  function probeState(s) {
    if (s.phase === 'end' || s.phase === 'lobby' || !s.secret?.roles) return;
    for (const viewer of [...(s.humans || []).filter((h) => s.secret.roles[h] === 'villager'), null]) {
      const others = s.seats.filter((id) => id !== viewer && !s.out.includes(id));
      if (others.length < 2) continue;
      const wolf = others.find((id) => isWolf(s.secret.roles[id]));
      const good = others.find((id) => !isWolf(s.secret.roles[id]));
      if (wolf && good) {
        const x = structuredClone(s);
        [x.secret.roles[wolf], x.secret.roles[good]] = [x.secret.roles[good], x.secret.roles[wolf]];
        check('swap roles', s, viewer, x);
      }
      {
        const x = structuredClone(s);
        x.secret.picks = {};
        x.secret.kill = good ?? null;
        x.secret.saved = !x.secret.saved;
        x.secret.poisoned = wolf ?? null;
        x.secret.guarded = good ?? null;
        if (x.secret.potions) x.secret.potions = { save: !x.secret.potions.save, poison: !x.secret.potions.poison };
        x.secret.checks = [];
        check('hidden night state', s, viewer, x);
      }
      {
        const x = structuredClone(s);
        const ev = x.table.events;
        const idx = ev.findIndex((q) => q.channel !== 'public');
        if (idx >= 0) {
          ev.splice(idx, 1);
          for (let j = idx; j < ev.length; j++) ev[j].seq -= 1;
          check('one hidden event fewer', s, viewer, x);
        }
      }
      const otherHuman = (s.humans || []).find((q) => q !== viewer && !s.out.includes(q) && !(s.takeover || []).includes(q));
      if (otherHuman) {
        const x = structuredClone(s);
        x.takeover = [...(x.takeover || []), otherHuman];
        const row = x.table.seats.find((r) => r.seatId === otherHuman);
        if (row) row.isHuman = false;
        x.table.activeSeat = otherHuman;
        check('someone dropped', s, viewer, x);
      }
    }
  }

  for (const n of [6, 9, 12]) {
    for (let k = 0; k < (n === 12 ? 4 : 8); k++) {
      const g = createGame(def, {}, { seed: `p${n}-${k}` });
      const hs = Array.from({ length: n === 12 ? 5 : 3 }, (_, i) => `seat_${i * 2 + 1}`);
      ok(g.dispatch('deal', { players: n, level: 'standard', prefer: 'random', lang: 'en', humans: hs }));
      games++;
      for (let i = 0; i < 2500 && g.state.phase !== 'end'; i++) {
        probeState(g.state);
        const s = g.state;
        const a = current(s);
        if (isHuman(s, a.seat)) {
          const seat = a.seat;
          const o = aliveIds(s).filter((q) => q !== seat);
          if (s.phase === 'night') {
            ok(s.night.step === 'wolves'
              ? g.dispatch('night_choice', { use: 'kill', target: o.find((q) => !isWolf(s.secret.roles[q])), seat })
              : s.night.step === 'seer'
                ? g.dispatch('night_choice', { use: 'check', target: o[0], seat })
                : g.dispatch('night_choice', { use: 'pass', target: null, seat }));
          } else if (a.kind === 'run') ok(g.dispatch('run', { join: i % 2 === 0, seat }));
          else if (a.kind === 'speak') ok(g.dispatch('speak', { text: 'hi', seat }));
          else if (a.kind === 'vote') ok(g.dispatch('vote', { target: s.step?.cands?.find((c) => c !== seat) ?? null, seat }));
          else if (a.why === 'direction') ok(g.dispatch('choose', { target: null, dir: 1, seat }));
          else ok(g.dispatch('choose', { target: a.why === 'claw' ? chooseOptions(s, seat, a.why)[0] : null, seat }));
        } else {
          ok(g.dispatch('begin_turn', { seatId: a.seat }, { source: 'system' }));
          probeState(g.state);
          const m = autoMove(g.state);
          ok(g.dispatch(m.name, m.args, { source: 'system' }));
        }
      }
    }
  }
  assert.equal(games, 20);
  assert.ok(checks > 20000, `expected >20k checks, got ${checks}`);
  assert.deepEqual(leaks, {}, `seatView leaked fields: ${JSON.stringify(leaks, null, 2)}`);
});

test('seatView hides raw evictedThroughSeq and eliminatedAtSeq while keeping factsOf working after eviction', () => {
  const g = fresh('evict-view');
  const humans = ['seat_1', 'seat_3'];
  ok(g.dispatch('deal', { players: 6, level: 'standard', prefer: 'random', lang: 'en', humans }));
  playTo(g, (s) => s.day >= 2 && s.out.length > 0 && s.phase === 'day');
  // Case A: only hidden events evicted -> evictedThroughSeq stays 0 for villager
  const onlyHidden = structuredClone(g.state);
  const firstHidden = onlyHidden.table.events.find((e) => e.channel !== 'public');
  onlyHidden.table.events = onlyHidden.table.events.filter((e) => e.seq !== firstHidden.seq);
  onlyHidden.table.evictedThroughSeq = firstHidden.seq;
  const vA = seatView(onlyHidden, null);
  assert.equal(vA.table.evictedThroughSeq, 0);
  assert.equal(vA.table.events[0].seq, 1);

  // Case B: public events evicted -> evictedThroughSeq is 1 (never raw seq), kept events start at 2, factsOf keeps deaths & votes
  const pubEvicted = structuredClone(g.state);
  const cut = pubEvicted.table.events.filter((e) => e.channel === 'public').at(-2).seq;
  pubEvicted.table.events = pubEvicted.table.events.filter((e) => e.seq >= cut);
  pubEvicted.table.evictedThroughSeq = cut - 1;
  const vB = seatView(pubEvicted, null);
  assert.equal(vB.table.evictedThroughSeq, 1);
  assert.equal(vB.table.events[0].seq, 2);
  assert.deepEqual(new Set(factsOf(vB, Infinity).out.map((d) => d.seat)), new Set(g.state.out));
  assert.equal(factsOf(vB, Infinity).votes.length, g.state.votes.length);
});
