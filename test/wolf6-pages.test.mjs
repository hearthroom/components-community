import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../components/game-core/src/index.mjs';
import * as T from '../components/multi-context-table/src/index.mjs';
import { makeWolf, current, autoMove, aliveIds, chooseOptions, isWolf, levelsFor, toolFor, SIZES } from '../cards/wolf6/rules.mjs';
import { factsOf, beatsOf, limitOf } from '../cards/wolf6/facts.mjs';
import { startPages, settle, forward, back, open, unread, livePage, mayRun, resumePages, loadedPages, notEntered } from '../cards/wolf6/pages.mjs';

const ok = (r) => { assert.equal(r?.ok, true, JSON.stringify(r?.error)); return r; };
function deal({ players = 9, level = 'standard', prefer = 'villager', seed = 'p1' } = {}) {
  const g = createGame(makeWolf(T), { capabilities: () => ({}) }, { seed });
  ok(g.dispatch('deal', { players, level, prefer, lang: 'zh-Hant' }, { source: 'player' }));
  return g;
}
// One AI move, plain but varied: wolves sometimes explode, votes gather on one seat or tie.
function aiMove(g, i, { explode = false, run = false } = {}) {
  const s = g.state, a = current(s), m = autoMove(s);
  const args = { ...m.args };
  if (a.kind === 'speak') { args.speech = `我是${Number(a.seat.slice(5))}號，第${s.day}天，發言${i}。`; args.suspect = aliveIds(s).find((x) => x !== a.seat) ?? 'none'; }
  if (a.kind === 'run' && run) args.choice = a.why === 'run' ? 'run' : 'stay';
  if (a.kind === 'vote') args.target = i % 5 === 0 ? 'none' : s.step.cands.filter((x) => x !== a.seat)[i % 2] ?? 'none';
  if (a.kind === 'choose' && a.why !== 'direction') args.target = chooseOptions(s, a.seat, a.why)[0] ?? 'none';
  ok(g.dispatch('begin_turn', { seatId: a.seat }, { source: 'system' }));
  if (a.kind === 'speak' && explode && isWolf(s.secret.roles[a.seat]) && s.step.why !== 'last') {
    return ok(g.dispatch(toolFor(s), { ...args, explode: true }, { source: 'model' }));
  }
  return ok(g.dispatch(m.name, args, { source: 'system' }));
}
function myMove(g, i) {
  const s = g.state, a = current(s), me = s.human;
  if (a.kind === 'run') return ok(g.dispatch('run', { join: i % 2 === 0 }, { source: 'player' }));
  if (a.kind === 'speak') return ok(g.dispatch('speak', { text: `我先說到這裡${i}。` }, { source: 'player' }));
  if (a.kind === 'vote') return ok(g.dispatch('vote', { target: s.step.cands.find((x) => x !== me) ?? null }, { source: 'player' }));
  if (a.kind === 'choose') return ok(g.dispatch('choose', a.why === 'direction' ? { target: null, dir: 1 } : { target: chooseOptions(s, me, a.why)[0] ?? null }, { source: 'player' }));
  const alive = aliveIds(s), step = s.night.step;
  if (step === 'wolves') return ok(g.dispatch('night_choice', { use: 'kill', target: alive.find((x) => !isWolf(s.secret.roles[x])) }, { source: 'player' }));
  if (step === 'seer') return ok(g.dispatch('night_choice', { use: 'check', target: alive.find((x) => x !== me) }, { source: 'player' }));
  return ok(g.dispatch('night_choice', { use: 'pass', target: null }, { source: 'player' }));
}
// The page as a player drives it: read a page, press Next, answer when asked. Nothing else moves it.
function playThrough(g, opts = {}, onPage = () => {}) {
  let p = settle(g.state, startPages());
  const read = [];
  for (let i = 0; i < 6000; i++) {
    const s = g.state;
    if (p.at !== 'live') read.push(p.at);
    onPage(s, p);
    if (p.at === 'live' && livePage(s, p).kind === 'end') return { read, p, steps: i };
    const a = current(s);
    let moved = false;
    if (a && a.seat !== s.human && mayRun(s, p, opts)) { aiMove(g, i, opts); moved = true; }
    else if (a && a.seat === s.human && p.at === 'live') { myMove(g, i); moved = true; }
    const was = p;
    p = settle(g.state, p, opts);
    if (p === was && !moved) p = forward(g.state, p);
    if (p === was && !moved) assert.fail(`stuck: ${JSON.stringify({ a, p, unread: unread(s, p), live: livePage(s, p) })}`);
  }
  assert.fail('the match did not end');
}

test('every board plays to the end by reading and answering alone, and every public beat is read once, in order', () => {
  for (const players of SIZES) for (const level of levelsFor(players)) for (const prefer of ['wolf', 'seer', 'witch', 'villager', 'hunter', 'guard', 'random']) {
    const g = deal({ players, level, prefer, seed: `${players}${level}${prefer}` });
    const seen = [], came = new Set();
    const { p } = playThrough(g, {}, (s, page) => {
      // Collected as they come: a long match may drop its oldest lines.
      for (const e of beatsOf(s)) if (e.speaker !== s.human) came.add(e.seq);
      if (page.at !== 'live' && seen.at(-1) !== page.at) seen.push(page.at);
    });
    assert.deepEqual(seen, [...came], `${players} ${level} ${prefer}`);
    assert.equal(unread(g.state, p), 0);
  }
});

test('explosions, a crowded election and watching at speed do not stop the table', () => {
  for (const seed of ['a', 'b', 'c', 'd']) {
    playThrough(deal({ players: 12, level: 'advanced', seed }), { explode: true });
    playThrough(deal({ players: 12, level: 'advanced', seed }), { run: true });
    playThrough(deal({ players: 10, seed }), { fast: true });
  }
});

test('an AI seat never plays more than one page ahead, and never while the table is paused', () => {
  const g = deal({ players: 12, level: 'advanced', seed: 'ahead' });
  let most = 0;
  playThrough(g, {}, (s, p) => { most = Math.max(most, unread(s, p)); });
  // A death can bring its own pages with it (the shot after a vote), all from one move.
  assert.ok(most <= 3, `${most} pages ahead`);
  const h = deal({ seed: 'pause' });
  const p = settle(h.state, startPages());
  assert.equal(mayRun(h.state, p, { paused: true }), false);
  assert.equal(mayRun(h.state, p, { paused: true, fast: true }), false);
});

test('what the page is given is the same whatever the rules hide or have already played ahead', () => {
  const g = deal({ players: 12, level: 'advanced', seed: 'hide' });
  playThrough(g, {}, (s, p) => {
    const live = p.at === 'live';
    if (live && s.phase === 'end') return;
    const limit = limitOf(s, p.seen);
    const other = structuredClone(s);
    const me = s.human;
    for (const id of s.seats) if (id !== me && !isWolf(s.secret.roles[me])) other.secret.roles[id] = 'villager';
    Object.assign(other.secret, { picks: {}, votes: {}, runs: {}, kill: null, dawn: [], log: [], saved: true });
    if (Number.isFinite(limit)) {
      other.table.events = other.table.events.filter((e) => e.seq <= limit);
      // Whatever ran ahead of the reader is unknown to the page.
      const cut = s.votes.length - s.table.events.filter((e) => e.seq > limit && ['exile', 'tie', 'sheriff', 'badge-lost'].includes(e.action?.kind) && ['sheriff', 'sheriffpk', 'day', 'pk'].includes(e.action.meta?.why)).length;
      other.votes = s.votes.slice(0, cut);
      const ahead = s.table.events.filter((e) => e.seq > limit && e.channel === 'public');
      const dead = new Set(ahead.flatMap((e) => (e.action?.kind === 'dawn' ? e.action.meta.out.map((n) => s.seats[n - 1])
        : ['exile', 'explode', 'shot', 'claw'].includes(e.action?.kind) ? [e.action.target] : [])));
      const badge = ahead.find((e) => ['sheriff', 'badge', 'badge-lost'].includes(e.action?.kind));
      Object.assign(other, { deaths: s.deaths.filter((d) => !dead.has(d.seat)), out: s.out.filter((id) => !dead.has(id)), winner: null, revealed: null,
        ...(badge ? { sheriff: badge.action.kind === 'badge' ? s.seats[badge.action.meta.by - 1] : null, badgeLost: false } : {}) });
    }
    assert.deepEqual(factsOf(s, p.seen), factsOf(other, p.seen));
  });
});

test('while the election runs, nothing says what happened in the night', () => {
  const g = deal({ players: 12, level: 'advanced', seed: 'night1' });
  let met = 0;
  playThrough(g, { run: true }, (s, p) => {
    if (s.day !== 1 || s.phase !== 'day' || beatsOf(s).some((e) => e.action?.kind === 'dawn')) return;
    if (!s.secret.dawn?.length) return;
    met++;
    const f = factsOf(s, p.seen);
    assert.deepEqual(f.out, []);
    assert.equal(f.alive.length, 12);
  });
  assert.ok(met > 0);
});

test('going back turns pages without rewinding the table, and forward returns to where the reader was', () => {
  const g = deal({ players: 9, seed: 'back' });
  let tried = 0;
  playThrough(g, {}, (s, p) => {
    const read = beatsOf(s).filter((e) => e.seq <= p.seen);
    if (read.length < 3 || p.at === 'live') return;
    tried++;
    const b = back(s, back(s, p));
    assert.equal(b.at, read.at(-3).seq);
    assert.equal(b.seen, p.seen);
    assert.deepEqual(forward(s, forward(s, b)), p);
    assert.equal(open(s, p, read[0].seq).at, read[0].seq);
  });
  assert.ok(tried > 3);
});

test('a reload goes on from the last page read, and a record that no longer holds it starts at the oldest page left', () => {
  const g = deal({ players: 9, seed: 'load' });
  let p = settle(g.state, startPages());
  for (let i = 0; beatsOf(g.state).length < 8; i++) {
    const a = current(g.state);
    if (a.seat === g.state.human) myMove(g, i); else aiMove(g, i);
  }
  p = forward(g.state, forward(g.state, settle(g.state, p)));
  const again = resumePages(g.state, { seen: p.seen });
  assert.equal(again.seen, p.seen);
  assert.equal(again.at, p.seen);
  assert.ok(unread(g.state, again) > 0);
  // Without a record on this device (another device, cleared data) nothing is skipped silently.
  assert.equal(resumePages(g.state, null).fresh, true);
  const s = structuredClone(g.state);
  const cut = beatsOf(s).slice(3).find((e) => e.speaker !== s.human).seq;
  s.table.events = s.table.events.filter((e) => e.seq >= cut);
  s.table.evictedThroughSeq = cut - 1;
  assert.equal(forward(s, resumePages(s, { seen: 1 })).at, cut);
});

test('opened again: a page being read stays open, a player who was waiting gets what came', () => {
  const g = deal({ players: 9, seed: 'load' });
  let p = settle(g.state, startPages());
  for (let i = 0; beatsOf(g.state).length < 6; i++) { const a = current(g.state); if (a.seat === g.state.human) myMove(g, i); else aiMove(g, i); p = settle(g.state, forward(g.state, p)); }
  while (p.at !== 'live') p = forward(g.state, p);
  const before = structuredClone(g.state), seen = p.seen;
  assert.deepEqual([resumePages(before, { seen, at: 'live' }).at, unread(before, p)], ['live', 0], 'still waiting');
  for (let i = 9; unread(g.state, p) === 0; i++) { const a = current(g.state); if (a.seat === g.state.human) myMove(g, i); else aiMove(g, i); }
  const next = beatsOf(g.state).find((e) => e.seq > seen).seq;
  assert.equal(resumePages(g.state, { seen, at: 'live' }).at, next, 'the one waited for came while the page was closed');
  assert.equal(settle(g.state, resumePages(before, { seen, at: 'live' })).at, next, 'and it comes after the page is open');
  const reading = resumePages(g.state, { seen, at: seen });
  assert.deepEqual([reading.at, unread(g.state, reading) > 0], [seen, true], 'a page being read is not turned');
  assert.equal(settle(g.state, reading).at, seen);
});

test('a save loaded over another of the same match opens where its name says, not on the page just left', () => {
  const g = deal({ players: 9, seed: 'a' }), at = {};
  for (let i = 0; g.state.phase !== 'end' && !(g.state.day === 2 && g.state.phase === 'day' && beatsOf(g.state).at(-1).round === 2); i++) {
    const s = g.state, a = current(s);
    if (s.phase === 'day' && s.day === 1) at.day1 = structuredClone(s);
    if (s.phase === 'night' && s.day === 2) at.night2 = structuredClone(s);
    if (a.seat === s.human) myMove(g, i); else aiMove(g, i);
  }
  at.day2 = structuredClone(g.state);
  assert.ok(at.day1 && at.night2 && g.state.day === 2 && g.state.phase === 'day');
  const roundOf = (s, p) => beatsOf(s).find((e) => e.seq === p.at)?.round, end = (s) => beatsOf(s).at(-1).seq;
  const day1 = { seen: beatsOf(at.day1)[0].seq, at: beatsOf(at.day1)[0].seq }, night2 = { seen: end(at.night2), at: 'live' };
  // Day 1 to night 2: the night, not day 1's page.
  assert.deepEqual(loadedPages(at.night2, day1, { day: 2, when: 'n' }), night2);
  assert.deepEqual(loadedPages(at.night2, null, { day: 2, when: 'n' }), night2, 'another device');
  // Saved in the night with the morning already written: the morning comes next.
  assert.equal(roundOf(at.day2, loadedPages(at.day2, day1, { day: 2, when: 'n' })), 2);
  // Day 1 to day 2, and back, also when the match itself had gone on into the night.
  assert.equal(roundOf(at.day2, loadedPages(at.day2, day1, { day: 2, when: 'd' })), 2);
  const back = (s) => loadedPages(s, { seen: end(at.day2), at: 'live' }, { day: 1, when: 'd' });
  assert.equal(factsOf(at.day1, back(at.day1).seen).day, 1);
  assert.equal(roundOf(at.night2, back(at.night2)), 1, 'on a page of day 1, not in the night');
  // The same day: the page this device was on. No save loaded, or one with no name: as before.
  assert.deepEqual(loadedPages(at.day1, day1, { day: 1, when: 'd' }), resumePages(at.day1, day1));
  for (const name of [null, { when: undefined }]) assert.deepEqual(loadedPages(at.day1, day1, name), resumePages(at.day1, day1));
});

test('deaths, the badge and the votes still add up after the table drops its oldest lines', () => {
  const g = deal({ players: 12, level: 'advanced', seed: 'evict' });
  playThrough(g);
  const s = g.state, full = factsOf(s, Infinity);
  assert.deepEqual(new Set(full.out.map((d) => d.seat)), new Set(s.out));
  assert.equal(full.sheriff, s.sheriff);
  assert.equal(full.votes.length, s.votes.length);
  const t = structuredClone(s);
  const cut = beatsOf(t).at(-3).seq;
  t.table.events = t.table.events.filter((e) => e.seq >= cut);
  t.table.evictedThroughSeq = cut - 1;
  const left = factsOf(t, Infinity);
  assert.deepEqual(new Set(left.out.map((d) => d.seat)), new Set(s.out));
  assert.equal(left.votes.length, s.votes.length);
});

test('a shot decided in the night runs while the page shows the night, and the page does not tell', () => {
  let asked = 0;
  for (const seed of ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8']) playThrough(deal({ players: 12, level: 'advanced', seed }), {}, (s, p) => {
    if (s.phase !== 'night' || current(s)?.kind !== 'choose') return;
    asked += 1;
    assert.deepEqual(livePage(s), { kind: 'night' });
    assert.equal(mayRun(s, p), p.at === 'live' && unread(s, p) === 0, 'it waits for the night page like every night step');
  });
  assert.ok(asked, 'no seat had to decide in the night');
});

test('a match dealt but not entered is told from one whose first night has begun', () => {
  const all = [...SIZES].flatMap((players) => levelsFor(players).map((level) => ({ players, level })));
  assert.ok(all.length > 6);
  for (const size of all) for (const prefer of ['villager', 'wolf']) {
    const g = deal({ ...size, prefer, seed: `role-${size.players}-${size.level}` }), name = JSON.stringify({ ...size, prefer });
    assert.equal(notEntered(g.state), true, `dealt: ${name}`);
    assert.equal(notEntered(JSON.parse(JSON.stringify(g.state))), true, `dealt and read back: ${name}`);
    // Whoever acts first, a guard included (its part leaves no line in the record), the night is on.
    if (current(g.state).seat === g.state.human) myMove(g, 0); else aiMove(g, 0);
    assert.equal(notEntered(g.state), false, `first part done: ${name}`);
  }
  assert.equal(notEntered(createGame(makeWolf(T), { capabilities: () => ({}) }, { seed: 'x' }).state), false, 'the setup page');
});

test('no later moment of a match is taken for the deal', () => {
  for (const seed of ['late-1', 'late-2']) {
    const g = deal({ players: 12, seed }); let first = true;
    playThrough(g, {}, (s) => { if (!first) { const a = current(s); if (s.day > 1 || s.phase !== 'night' || s.table.events.some((e) => e.action?.kind === 'pick')) assert.equal(notEntered(s), false, `day ${s.day} ${s.phase} ${a?.kind}`); } first = false; });
  }
});
