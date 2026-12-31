// TDD tests for Wolf6 table-wide public count (`countOf`), preset documentation,
// night-shoot privacy isolation, and an independent brute-force seat-assignment oracle.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import * as T from '../components/multi-context-table/src/index.mjs';
import {
  ALL_SEATS,
  BOARDS,
  GODS,
  WOLF_TEAM,
  advisorVars,
  aliveIds,
  autoMove,
  boardOf,
  countOf,
  current,
  edgeWin,
  isWolf,
  levelsFor,
  makeWolf,
  seatView,
} from '../cards/wolf6/rules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeRng(seed) {
  let x = (seed >>> 0) || 1;
  const next = () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
  return {
    next,
    int: (n) => Math.floor(next() * n),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    shuffle(arr) {
      const a = [...arr];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    },
  };
}

/**
 * Independent brute-force oracle: enumerates concrete seat-level role assignments from the
 * board's actual role multiset (`whitewolf`, `wolfking`, `wolf`, `hunter`, `otherGod`, `villager`),
 * checks every dead seat's public reveal constraint directly, and checks the real game win rule
 * (`edgeWin` vs `outnumber`) on the resulting living seats. Does NOT share any formula with `countOf`.
 */
function bruteForceBounds({ n, level, deaths, deathSettled }) {
  const board = boardOf(n, level);
  const seats = ALL_SEATS.slice(0, n);
  const deadBySeat = new Map(deaths.map((d) => [d.seat, d]));
  const shooters = new Set(deaths.map((d) => d.by).filter(Boolean));
  const clawDays = new Set(deaths.filter((d) => d.how === 'claw').map((d) => d.day));

  // Concrete role counts from board (preserving every role that has distinct public reveal rules).
  const pool = {
    whitewolf: board.whitewolf ?? 0,
    wolfking: board.wolfking ?? 0,
    wolf: board.wolf ?? 0,
    hunter: board.hunter ?? 0,
    otherGod: GODS.filter((r) => r !== 'hunter' && board[r]).length,
    villager: board.villager ?? 0,
  };
  const roleKeys = Object.keys(pool).filter((k) => pool[k] > 0);
  const isWolfKey = (k) => k === 'whitewolf' || k === 'wolfking' || k === 'wolf';
  const isGodKey = (k) => k === 'hunter' || k === 'otherGod';

  // Per-dead-seat allowed concrete roles purely from public rules.
  const deadConstraints = deaths.map((d) => {
    const idx = ALL_SEATS.indexOf(d.seat) + 1;
    if (d.how === 'explode') {
      if (clawDays.has(d.day)) return ['whitewolf'];
      return roleKeys.filter(isWolfKey);
    }
    if (shooters.has(idx)) {
      return roleKeys.filter((k) => k === 'hunter' || k === 'wolfking');
    }
    return roleKeys;
  });

  let minW = Infinity, maxW = -Infinity;
  let minG = Infinity, maxG = -Infinity;
  let minV = Infinity, maxV = -Infinity;
  let minGood = Infinity, maxGood = -Infinity;
  let validCount = 0;

  // Assign concrete roles to each dead seat, then remaining roles in `pool` are the living seats!
  // Because `pool` holds the exact multiset of all n seats, assigning every dead seat a valid
  // concrete role from `pool` uniquely determines the multiset of living seats (and every distinct
  // living seat permutation has the same living counts). To keep this strictly a dead-seat
  // concrete-role enumeration, we recurse over each individual dead seat `i = 0 .. deaths.length-1`.
  const rem = { ...pool };
  // Order most-constrained dead seats first for fast pruning.
  const order = deaths.map((_, i) => i).sort((a, b) => deadConstraints[a].length - deadConstraints[b].length);

  // Memoize by (pos, remaining role tuple) since identical remaining multisets explore the same
  // reachable living counts, while still enumerating concrete role assignments for every dead seat.
  const seen = new Set();

  function dfs(pos) {
    if (pos === order.length) {
      const w = rem.whitewolf + rem.wolfking + rem.wolf;
      const g = rem.hunter + rem.otherGod;
      const v = rem.villager;
      const good = g + v;
      if (deathSettled) {
        if (w <= 0) return;
        if (edgeWin(n)) {
          if (g <= 0 || v <= 0) return;
        } else {
          if (w >= good) return;
        }
      }
      validCount += 1;
      if (w < minW) minW = w;
      if (w > maxW) maxW = w;
      if (g < minG) minG = g;
      if (g > maxG) maxG = g;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
      if (good < minGood) minGood = good;
      if (good > maxGood) maxGood = good;
      return;
    }
    const key = `${pos}|${rem.whitewolf},${rem.wolfking},${rem.wolf},${rem.hunter},${rem.otherGod},${rem.villager}`;
    if (seen.has(key)) return;
    seen.add(key);

    const allowed = deadConstraints[order[pos]];
    for (const k of allowed) {
      if (rem[k] <= 0) continue;
      rem[k] -= 1;
      dfs(pos + 1);
      rem[k] += 1;
    }
  }

  dfs(0);
  if (validCount === 0) return null;
  return { minW, maxW, minG, maxG, minV, maxV, minGood, maxGood, living: seats.length - deadBySeat.size };
}

function fmtRange(lo, hi, singular, plural) {
  if (lo === hi) return `${lo} ${lo === 1 ? singular : plural}`;
  return `${lo}-${hi} ${plural}`;
}

test('independent brute-force oracle matches countOf().left across 4,000 random public board states', () => {
  const rng = makeRng(20261226);
  const configs = [];
  for (const n of Object.keys(BOARDS).map(Number)) {
    for (const level of levelsFor(n)) configs.push({ n, level });
  }

  let checked = 0;
  let settledChecked = 0;
  let unsettledChecked = 0;
  let withExplode = 0;
  let withOneShot = 0;
  let withTwoShots = 0;

  while (checked < 4000) {
    const { n, level } = rng.pick(configs);
    const board = boardOf(n, level);
    const seats = ALL_SEATS.slice(0, n);

    // Deal a genuinely valid hidden assignment first, then derive a legal random death sequence
    // from it (so every generated public state is 100% reachable in real werewolf play!).
    const roleDeck = [];
    for (const [role, cnt] of Object.entries(board)) {
      for (let i = 0; i < cnt; i++) roleDeck.push(role);
    }
    const shuffledRoles = rng.shuffle(roleDeck);
    const hidden = Object.fromEntries(seats.map((id, i) => [id, shuffledRoles[i]]));

    const deathCount = rng.int(n); // 0 .. n-1 dead
    const deadOrder = rng.shuffle(seats).slice(0, deathCount);
    const deaths = [];
    let day = 1;
    const shootersUsed = new Set();

    for (let i = 0; i < deadOrder.length; i++) {
      const seat = deadOrder[i];
      const role = hidden[seat];
      if (i > 0 && rng.int(3) === 0) day += 1;

      // Decide legal public death cause consistent with the hidden role.
      let how = rng.pick(['night', 'vote']);
      if (isWolf(role) && rng.int(4) === 0) {
        how = 'explode';
      }
      const entry = { seq: 10 + i * 2, seat, day, how };
      deaths.push(entry);

      // If whitewolf exploded and another dead seat remains, optionally pair it with a claw on the same day.
      if (how === 'explode') {
        if (role === 'whitewolf' && i + 1 < deadOrder.length && rng.int(2) === 0) {
          i += 1;
          deaths.push({ seq: 10 + i * 2, seat: deadOrder[i], day, how: 'claw' });
        }
        // An explosion ends the day immediately, so the next death must be on a later day.
        day += 1;
        continue;
      }

      // If hunter or wolfking died (without exploding), optionally have them shoot the next dead seat.
      if (how !== 'explode' && (role === 'hunter' || role === 'wolfking') && !shootersUsed.has(seat) && i + 1 < deadOrder.length && rng.int(2) === 0) {
        shootersUsed.add(seat);
        i += 1;
        deaths.push({ seq: 10 + i * 2, seat: deadOrder[i], day, how: 'shot', by: ALL_SEATS.indexOf(seat) + 1 });
      }
    }

    const out = deaths.map((d) => d.seat);
    const alive = seats.filter((id) => !out.includes(id));
    const aliveW = alive.filter((id) => isWolf(hidden[id])).length;
    const aliveG = alive.filter((id) => GODS.includes(hidden[id])).length;
    const aliveV = alive.filter((id) => hidden[id] === 'villager').length;
    const gameStillOn = aliveW > 0 && (edgeWin(n) ? (aliveG > 0 && aliveV > 0) : aliveW < aliveG + aliveV);

    // Choose whether this state is at a settled turn (day speech/vote/night) or unsettled (last words / choose / end).
    const deathSettled = gameStillOn ? rng.int(5) !== 0 : false;
    const phase = deathSettled
      ? rng.pick(['day', 'night'])
      : rng.pick(['day', 'end']);
    const step = phase === 'day'
      ? (deathSettled
        ? rng.pick([{ kind: 'speak', why: 'day' }, { kind: 'vote', why: 'day' }, { kind: 'choose', why: 'direction' }])
        : rng.pick([{ kind: 'speak', why: 'last' }, { kind: 'choose', why: 'shoot' }, { kind: 'choose', why: 'claw' }, { kind: 'choose', why: 'badge' }]))
      : null;

    const synthetic = {
      n,
      level,
      phase,
      step,
      seats,
      out,
      deaths,
      table: { events: [] },
      secret: { roles: hidden },
    };

    const oracle = bruteForceBounds({ n, level, deaths, deathSettled });
    assert.ok(oracle, `reachable state must have >=1 valid assignment (${n} ${level})`);

    const c = countOf(synthetic);
    assert.equal(c.living, oracle.living);

    // Verify `out` formatting
    if (deaths.length === 0) {
      assert.equal(c.out, 'none');
    } else {
      for (const d of deaths) {
        assert.ok(c.out.includes(`${d.seat} (D${d.day} ${d.how})`), `out missing ${d.seat}: ${c.out}`);
      }
    }

    // Verify `left` matches brute-force oracle exact min/max bounds!
    const expectedWolves = fmtRange(oracle.minW, oracle.maxW, 'wolf', 'wolves');
    const expectedGods = fmtRange(oracle.minG, oracle.maxG, 'god', 'gods');
    const expectedVillagers = fmtRange(oracle.minV, oracle.maxV, 'villager', 'villagers');
    const expectedGood = fmtRange(oracle.minGood, oracle.maxGood, 'good', 'good');

    assert.ok(typeof c.left === 'string' && c.left.length > 0, 'count.left must be present');
    if (edgeWin(n)) {
      assert.ok(
        c.left.startsWith(`${expectedWolves}, ${expectedGods}, ${expectedVillagers} (`),
        `mismatch on ${n}p ${level} settled=${deathSettled} deaths=${JSON.stringify(deaths)}: got "${c.left}", expected "${expectedWolves}, ${expectedGods}, ${expectedVillagers}"`
      );
    } else {
      assert.ok(
        c.left.startsWith(`${expectedWolves}, ${expectedGood} (${expectedGods}, ${expectedVillagers}; `),
        `mismatch on ${n}p ${level} settled=${deathSettled} deaths=${JSON.stringify(deaths)}: got "${c.left}", expected "${expectedWolves}, ${expectedGood} (${expectedGods}, ${expectedVillagers}; "`
      );
    }

    // Verify zero-leak invariance: wiping secret.roles produces identical countOf!
    assert.deepEqual(countOf({ ...synthetic, secret: { roles: {} } }), c);

    checked += 1;
    if (deathSettled) settledChecked += 1; else unsettledChecked += 1;
    if (deaths.some((d) => d.how === 'explode')) withExplode += 1;
    if (shootersUsed.size === 1) withOneShot += 1;
    if (shootersUsed.size === 2) withTwoShots += 1;
  }

  assert.equal(checked, 4000);
  assert.ok(settledChecked > 500 && unsettledChecked > 500, 'covered both settled and unsettled states');
  assert.ok(withExplode > 200 && withOneShot > 200 && withTwoShots > 5, `covered explode=${withExplode}, 1-shot=${withOneShot}, 2-shots=${withTwoShots}`);
});

test('night shoot privacy: only the shooter is asked during s.secret.shot.asked, and countOf never leaks or relaxes bounds for anyone', () => {
  const spec = makeWolf(T);
  let hitNightShoot = false;

  for (let seed = 1; seed <= 80 && !hitNightShoot; seed++) {
    const rng = makeRng(seed * 97 + 13);
    const ctx = { rng };
    const s = spec.initial(`night-shoot-${seed}`);
    spec.commands.deal.apply(s, { players: 9, level: 'standard', prefer: 'villager', lang: 'zh-Hant' }, ctx);

    for (let stepIdx = 0; stepIdx < 400; stepIdx++) {
      const a = current(s);
      if (!a || s.phase === 'end') break;

      // On Night 2, steer wolves to attack the AI hunter (and witch to hold save) so AI night shoot triggers!
      if (s.phase === 'night' && s.day === 2) {
        const hunter = s.seats.find((id) => !s.out.includes(id) && s.secret.roles[id] === 'hunter' && id !== s.human);
        if (hunter && a.kind === 'night' && a.why === 'wolves') {
          const m = autoMove(s);
          m.args.target = hunter;
          spec.commands.begin_turn.apply(s, { seatId: a.seat }, ctx);
          spec.commands[m.name].apply(s, m.args, ctx);
          continue;
        }
        if (hunter && a.kind === 'night' && a.why === 'witch') {
          const m = autoMove(s);
          m.args.action = 'pass';
          m.args.target = 'none';
          spec.commands.begin_turn.apply(s, { seatId: a.seat }, ctx);
          spec.commands[m.name].apply(s, m.args, ctx);
          continue;
        }
      }

      if (s.phase === 'night' && s.secret.shot?.asked) {
        hitNightShoot = true;
        const shooter = s.secret.shot.seat;

        // 1. Only the shooter is asked right now — no other seat is up.
        assert.deepEqual(a, { seat: shooter, kind: 'choose', why: 'shoot' });
        for (const other of s.seats) {
          if (other === shooter) continue;
          assert.notEqual(current(s).seat, other);
        }

        // 2. countOf(s) is identical whether s.secret.shot is active or null (never drops min to 0, never leaks!).
        const duringShot = countOf(s);
        const withoutShot = countOf({ ...s, secret: { ...s.secret, shot: null } });
        assert.deepEqual(duringShot, withoutShot, 'countOf must NOT change during secret night shoot');
        assert.ok(!duringShot.left.startsWith('0-'), `night shoot must NOT relax wolves lower bound to 0: ${duringShot.left}`);

        // 3. Every other seat's seatView & advisorVars see identical count with or without shot!
        for (const other of s.seats) {
          if (other === shooter) continue;
          const vWith = seatView(s, other);
          const vWithout = seatView({ ...s, secret: { ...s.secret, shot: null } }, other);
          assert.deepEqual(countOf(vWith), countOf(vWithout));
          assert.deepEqual(
            advisorVars(T, vWith, { seat: other }).count,
            advisorVars(T, vWithout, { seat: other }).count,
          );
        }
        break;
      }

      const m = autoMove(s);
      if (!m) {
        // Human turn
        if (a.kind === 'run') spec.commands.run.apply(s, { join: false }, ctx);
        else if (a.kind === 'speak') spec.commands.speak.apply(s, { text: '過。' }, ctx);
        else if (a.kind === 'vote') spec.commands.vote.apply(s, { target: null }, ctx);
        else if (a.kind === 'choose') spec.commands.choose.apply(s, { target: null, dir: 1 }, ctx);
        else spec.commands.night_choice.apply(s, { use: 'pass', target: null }, ctx);
      } else {
        spec.commands.begin_turn.apply(s, { seatId: a.seat }, ctx);
        spec.commands[m.name].apply(s, m.args, ctx);
      }
    }
  }

  assert.equal(hitNightShoot, true, 'test must actually reach a real Night 2 secret shoot state');
});

test('daytime death-resolution (last words of final wolf) relaxes lower bound to 0 without lying', () => {
  const s = {
    n: 6,
    level: 'standard',
    phase: 'day',
    step: { kind: 'speak', why: 'last', order: ['seat_5'], at: 0 },
    seats: ALL_SEATS.slice(0, 6),
    out: ['seat_1', 'seat_2', 'seat_5'],
    deaths: [
      { seq: 10, seat: 'seat_1', day: 1, how: 'night' },
      { seq: 20, seat: 'seat_2', day: 1, how: 'vote' },
      { seq: 30, seat: 'seat_5', day: 2, how: 'vote' },
    ],
    table: { events: [] },
    secret: { roles: {} },
  };
  const c = countOf(s);
  assert.equal(c.living, 3);
  assert.equal(c.out, 'seat_1 (D1 night), seat_2 (D1 vote), seat_5 (D2 vote)');
  // 6p standard has 2 wolves, 3 gods (seer, witch, hunter), 1 villager.
  // During last words before finishIfWon, 0 wolves left (all 2 wolves could be in the 3 out) IS possible!
  assert.match(c.left, /^0-2 wolves, 1-3 good \(0-3 gods, 0-1 villagers; from 3 living, 3 out unrevealed\)$/);
});

test('G3 Day 3 and today dawn deaths appear in count.out and count.left; presets explain count without prohibitive rules', () => {
  const sG3 = {
    n: 12,
    level: 'advanced',
    phase: 'day',
    step: { kind: 'speak', why: 'day', order: ['seat_3', 'seat_2', 'seat_12', 'seat_8', 'seat_6', 'seat_5'], at: 2 },
    seats: ALL_SEATS.slice(0, 12),
    out: ['seat_10', 'seat_7', 'seat_1', 'seat_9', 'seat_4', 'seat_11'],
    deaths: [
      { seq: 10, seat: 'seat_10', day: 1, how: 'vote' },
      { seq: 20, seat: 'seat_7', day: 2, how: 'night' },
      { seq: 30, seat: 'seat_1', day: 2, how: 'explode' },
      { seq: 31, seat: 'seat_9', day: 2, how: 'claw' },
      { seq: 40, seat: 'seat_4', day: 3, how: 'night' },
      { seq: 41, seat: 'seat_11', day: 3, how: 'night' },
    ],
    table: { events: [] },
    secret: { roles: {} },
  };
  const c = countOf(sG3);
  assert.equal(c.win, 'clear-one-side: wolves win only when every god or every villager is out, not on numbers');
  assert.equal(c.dealt, '4 wolves (one whitewolf), 4 gods (seer, witch, hunter, guard), 4 villagers');
  assert.equal(c.living, 6);
  assert.equal(c.out, 'seat_10 (D1 vote), seat_7 (D2 night), seat_1 (D2 explode), seat_9 (D2 claw), seat_4 (D3 night), seat_11 (D3 night)');
  assert.equal(c.shown, 'seat_1 is the whitewolf');
  assert.equal(c.left, '1-3 wolves, 1-4 gods, 1-4 villagers (from 6 living, 5 out unrevealed)');

  // All 12 AI presets are identical and document count + claims distinction without adding prohibitive phrasing.
  const p1 = readFileSync(path.join(ROOT, 'cards/wolf6/contexts/ai_1.preset.json'), 'utf8');
  for (let i = 2; i <= 12; i++) {
    const pi = readFileSync(path.join(ROOT, `cards/wolf6/contexts/ai_${i}.preset.json`), 'utf8');
    assert.equal(pi, p1, `ai_${i}.preset.json must match ai_1.preset.json`);
  }
  const main = JSON.parse(p1).st.prompts.find((p) => p.identifier === 'main').content;
  assert.ok(main.includes("count, in every turn, holds the table's public facts:"), 'ai preset must explain count');
  assert.ok(main.includes('Claims and last words in the record are what a seat said, not table-revealed facts.'), 'ai preset must distinguish claims from revealed facts');

  const adv = JSON.parse(readFileSync(path.join(ROOT, 'cards/wolf6/contexts/advisor.preset.json'), 'utf8'))
    .st.prompts.find((p) => p.identifier === 'main').content;
  assert.ok(adv.includes('who is out so far') && adv.includes('arithmetic range'), 'advisor preset must match count fields');
});
