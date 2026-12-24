// The night as the player watches it. Every role on the board gets its part, at a length that says
// nothing about who is alive, what the witch has left or how often the wolves talked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CALL_MS, SEEN_MS, absentMs, createNight, paceOf, planNight } from '../cards/wolf6/night.mjs';
import { nightSteps } from '../cards/wolf6/rules.mjs';

const ORDER = nightSteps(12, 'standard');
const steady = () => 0.5;
const plan = planNight({ order: ORDER, wolves: 4, pace: CALL_MS, random: steady });
const total = plan.reduce((n, x) => n + x.ms, 0);

// Runs a night on a fake clock. calls: [step, ms] for each answer the rules wait for, in order.
// player: { step, ms } when the player acts that night. Returns what the screen showed and when.
function watch({ calls, player = null, night = createNight({ plan, own: player?.step ?? null, now: 0 }), fast = () => false, alive = false, from = 0 }) {
  const shown = []; let last = null; let i = 0; let spent = 0; let acted = null;
  const queue = player ? [...calls.filter(([s]) => ORDER.indexOf(s) < ORDER.indexOf(player.step)), [player.step, null], ...calls.filter(([s]) => ORDER.indexOf(s) > ORDER.indexOf(player.step))] : calls;
  for (let now = from; now < from + 3_600_000; now += 250) {
    const up = queue[i];
    if (up && up[1] === null) { if (night.view().mine) { acted ??= now; if (now - acted >= player.ms) { i++; spent = 0; } } }
    else if (up) { spent += 250; if (spent >= up[1]) { i++; spent = 0; } }
    night.tick(now, { engine: queue[i] ? ORDER.indexOf(queue[i][0]) : ORDER.length, holding: false, fast: fast(now), alive });
    const v = night.view();
    const line = v.over ? 'dawn' : v.step ?? 'going on';
    if (line !== last) { shown.push([line, now - from]); last = line; }
    if (v.over) return shown;
  }
  throw new Error('the night never ended');
}
const FULL = [['guard', 9000], ...Array(4).fill(['wolves', 14000]), ['witch', 11000], ['seer', 9000]];

test('nothing on the screen or the clock tells a dead guard, a witch with nothing left, a dead seer or fewer wolves from a full table', () => {
  const full = watch({ calls: FULL });
  assert.deepEqual(full.map(([line]) => line), [...ORDER, 'dawn']);
  const without = (step) => FULL.filter(([s]) => s !== step);
  for (const [name, calls] of [['guard out', without('guard')], ['witch out or both potions used', without('witch')], ['seer out', without('seer')],
    ['two wolves left', [FULL[0], FULL[1], FULL[2], ...FULL.slice(5)]], ['only one wolf left', [FULL[1]]]]) {
    assert.deepEqual(watch({ calls }), full, name);
  }
  assert.deepEqual(watch({ calls: [FULL[0], ...Array(8).fill(['wolves', 6000]), ...FULL.slice(5)] }), full, 'a second round of quick answers');
});

test('a night the rules have not finished never stands on a role: it goes on unnamed, then dawn', () => {
  const slow = watch({ calls: FULL.map(([s, ms]) => [s, ms * 4]) });
  assert.deepEqual(slow.map(([line]) => line), [...ORDER, 'going on', 'dawn']);
  assert.equal(slow.at(-2)[1], watch({ calls: FULL }).at(-1)[1], 'the roles take as long as on any night');
  // The same wait whichever role is the slow one.
  const late = (step) => watch({ calls: FULL.map(([s, ms]) => [s, s === step ? ms + total : ms]) }).map(([line]) => line);
  assert.deepEqual(late('guard'), late('seer'));
});

test('the player\'s own part opens when the rules reach it and lasts as long as they take; no other part gets shorter', () => {
  const lengths = (shown) => Object.fromEntries(shown.slice(0, -1).map(([line, at], i) => [line, shown[i + 1][1] - at]));
  const others = lengths(watch({ calls: FULL }));
  for (const step of ['guard', 'witch', 'seer']) for (const ms of [500, 200_000]) {
    const mine = lengths(watch({ calls: FULL.filter(([s]) => s !== step), player: { step, ms } }));
    for (const other of ORDER) if (other !== step) assert.equal(mine[other], others[other], `${step} took ${ms}, ${other}`);
  }
  // Their part has come but the rules have not: unnamed until it is really their turn.
  const early = watch({ calls: [['guard', 9000], ...Array(4).fill(['wolves', 60_000]), ['seer', 9000]], player: { step: 'witch', ms: 5000 } });
  assert.deepEqual(early.map(([line]) => line), ['guard', 'wolves', 'going on', 'witch', 'seer', 'dawn']);
});

test('a reload picks the night up at the part it was in and never makes it shorter', () => {
  const whole = watch({ calls: FULL }).at(-1)[1];
  for (const cut of [1000, 30_000, 90_000, total - 1000]) {
    const night = createNight({ plan, own: null, now: 0 });
    let left = [...FULL]; let spent = 0;
    for (let now = 0; now < cut; now += 250) { night.tick(now, { engine: left.length ? ORDER.indexOf(left[0][0]) : ORDER.length }); spent += 250; if (left.length && spent >= left[0][1]) { left = left.slice(1); spent = 0; } }
    const kept = JSON.parse(JSON.stringify(night.keep()));
    const rest = watch({ calls: left, night: createNight({ ...kept, own: null, now: 1_000_000 }), from: 1_000_000 });
    assert.ok(cut + rest.at(-1)[1] >= whole, String(cut));
    assert.ok(!rest.some(([line]) => ORDER.indexOf(line) !== -1 && ORDER.indexOf(line) < kept.at), 'no part is played again');
  }
});

test('a player who is out may skip the parts, and then sees only that the night goes on', () => {
  const skipped = watch({ calls: FULL, fast: (now) => now >= 5000 });
  assert.deepEqual(skipped.map(([line]) => line), ['guard', 'going on', 'dawn']);
  assert.equal(skipped.at(-1)[1], FULL.reduce((n, [, ms]) => n + ms, 0) - 250);
});

test('a player still in may skip too, and waits as long as with every seat in', () => {
  const answers = FULL.reduce((n, [, ms]) => n + ms, 0), [first] = FULL, short = FULL.slice(1);
  const skip = (calls, absent) => watch({ calls, night: createNight({ plan, now: 0, absent }), fast: (now) => now >= 1000, alive: true }).at(-1)[1];
  assert.ok(Math.abs(skip(FULL, 0) - skip(short, first[1])) <= 500, 'a seat that is out is waited for all the same');
  assert.ok(skip(FULL, 0) < answers + 500, 'nothing but the answers is waited for');
  let at = 0; const night = createNight({ plan, now: 0, own: 'witch' }), can = (upTo, engine) => { for (; at < upTo; at += 1000) night.tick(at, { engine }); return night.view().skip; };
  assert.equal(can(1000, 0), false, 'not while their own part is still to come: how soon it comes would tell');
  assert.equal(can(10 * total, 2), false, 'nor in it'); assert.equal(can(10 * total + 2000, 3), true, 'once it is over');
  const one = createNight({ plan, now: 0, follow: true }); one.tick(100, { engine: 0 }); assert.equal(one.view().skip, false, 'the first night follows the answers as it is');
  night.tick(10 * total + 3000, { engine: 3, fast: true, alive: true });
  assert.deepEqual([night.view().wait, night.view().order], ['fast', null], 'the page does not claim that every part is done');
});

test('later nights are planned from times the player has seen, for the board and not for who is left', () => {
  assert.equal(paceOf([]), CALL_MS);
  const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} is not near ${b}`);
  near(paceOf(Array(12).fill({ n: 1, ms: 9000 })), 9000, 1100);
  near(paceOf(Array(12).fill({ n: 4, ms: 36_000 })), 9000, 700); // four seats, one after another
  assert.ok(paceOf(Array(8).fill({ n: 1, ms: 400 })) >= 5000 && paceOf(Array(8).fill({ n: 1, ms: 300_000 })) <= 30_000, 'a stuck line does not make nights endless');
  const of = (step, p) => p.find((x) => x.step === step).ms;
  assert.ok(of('wolves', plan) >= 4 * of('guard', plan), 'four wolves, one after another');
  assert.ok(of('wolves', planNight({ order: ORDER, wolves: 4, pace: CALL_MS, pack: 20_000, random: steady })) < of('wolves', plan), 'their first night counts');
  const drawn = Array.from({ length: 50 }, () => of('witch', planNight({ order: ORDER, wolves: 4, pace: CALL_MS, random: Math.random })));
  assert.ok(new Set(drawn).size > 20 && Math.min(...drawn) >= CALL_MS * 0.85, 'no two nights alike');
});

test('the first night follows the rules: each part ends when its answers are in, and stays long enough to read', () => {
  const night = createNight({ plan, now: 0, follow: true });
  const shown = watch({ calls: [['guard', 500], ['wolves', 40_000], ['witch', 9000], ['seer', 1000]], night });
  assert.deepEqual(shown.map(([line]) => line), [...ORDER, 'dawn']);
  const at = Object.fromEntries(shown);
  assert.equal(at.wolves, SEEN_MS); assert.ok(at.witch >= 40_250 && at.witch <= 41_000, String(at.witch));
  assert.ok(at.dawn - 50_500 <= SEEN_MS + 250, `dawn came ${at.dawn - 50_500} ms after the last answer`);
  assert.deepEqual(night.took().map((x) => x.step), ORDER);
  // The player's own part is theirs, and says nothing about how fast answers come.
  const mine = createNight({ plan, own: 'witch', now: 0, follow: true });
  assert.deepEqual(watch({ calls: FULL.filter(([s]) => s !== 'witch'), player: { step: 'witch', ms: 90_000 }, night: mine }).map(([line]) => line), [...ORDER, 'dawn']);
  assert.deepEqual(mine.took().map((x) => x.step), ORDER.filter((x) => x !== 'witch'));
  // A part a reload cut in two was not seen whole.
  const back = createNight({ plan, at: 1, now: 0, follow: true, resumed: true });
  watch({ calls: FULL.slice(1), night: back });
  assert.deepEqual(back.took().map((x) => x.step), ORDER.slice(2));
});

test('a first night that takes long says so on the part it waits for, the pack\'s after twice the time', () => {
  for (const [engine, step, from] of [[0, 'guard', 45], [1, 'wolves', plan[1].ms * 1.5 / 1000]]) {
    const night = createNight({ plan, at: engine, now: 0, follow: true });
    night.tick(from * 1000 - 1000, { engine }); assert.deepEqual([night.view().step, night.view().slow], [step, false]);
    night.tick(from * 1000, { engine }); assert.deepEqual([night.view().step, night.view().slow], [step, true]);
  }
});

test('a night that runs over its plan waits for the seats that are out as well', () => {
  const slow = FULL.map(([s, ms]) => [s, ms * 4]), gone = slow.filter(([s]) => s !== 'seer');
  const full = watch({ calls: slow }), out = watch({ calls: gone, night: createNight({ plan, now: 0, absent: 36_000 }) });
  assert.deepEqual(out.map(([line]) => line), full.map(([line]) => line));
  assert.ok(Math.abs(out.at(-1)[1] - full.at(-1)[1]) <= 500);
  const some = Array.from({ length: 400 }, () => absentMs({ parts: 1 }, CALL_MS, Math.random)), mean = some.reduce((a, b) => a + b, 0) / some.length;
  assert.ok(mean > CALL_MS * 0.85 && mean < CALL_MS * 1.15, String(mean)); assert.equal(absentMs({}, CALL_MS, Math.random), 0);
  assert.ok(absentMs({ wolves: 2 }, CALL_MS, () => 0.5) > absentMs({ wolves: 1 }, CALL_MS, () => 0.5));
});

test('an older save of the same night opened after the player acted: their part opens again and the night ends', () => {
  const at = ORDER.indexOf('witch'), night = createNight({ plan, at, own: 'guard', now: 0 }), guard = ORDER.indexOf('guard');
  night.tick(0, { engine: guard });
  assert.deepEqual([night.view().step, night.view().mine], ['guard', true]);
  let now = 0;
  while (!night.view().over && now < 10 * total) night.tick(now += 250, { engine: ORDER.length });
  assert.equal(night.view().over, true);
});

test('a shot decided in the night, after the witch, shows nowhere: her part is over and dawn still waits', () => {
  const witch = ORDER.indexOf('witch'), between = witch + 0.5;
  for (const own of ['witch', null]) {
    const night = createNight({ plan, at: witch, own, now: 0 });
    if (own) { night.tick(0, { engine: witch }); assert.equal(night.view().mine, true); }
    for (let now = 0; now < 2 * total; now += 250) { night.tick(now, { engine: between }); assert.equal(night.view().mine, false); assert.equal(night.view().over, false); }
    assert.equal(night.view().step, null);
    night.tick(2 * total, { engine: ORDER.length });
    assert.equal(night.view().over, true);
  }
});

test('the view tells the public order, how far it has come, and why it names nobody', () => {
  const witch = ORDER.indexOf('witch'), night = createNight({ plan, own: 'witch', now: 0 });
  assert.deepEqual([night.view().order, night.view().at, night.view().wait], [ORDER, 0, null]);
  let now = 0;
  while (night.view().at < witch && now < 4 * total) night.tick(now += 250, { engine: 0 });
  assert.deepEqual([night.view().step, night.view().at, night.view().wait], [null, witch, 'soon']);
  night.tick(now, { engine: witch });
  assert.deepEqual([night.view().step, night.view().wait], ['witch', null]);
  while (night.view().at < ORDER.length && now < 8 * total) night.tick(now += 250, { engine: ORDER.length - 0.5 });
  assert.deepEqual([night.view().step, night.view().wait, night.view().over], [null, 'dawn', false]);
});

test('a wait is called long by the time the page has shown it, and only where nobody is named', () => {
  const night = createNight({ plan, now: 0 }); let now = 0, named = 0;
  while (night.view().at < ORDER.length && now < 4 * total) { night.tick(now += 250, { engine: 0 }); if (night.view().slow) named++; }
  assert.equal(named, 0, 'a part that has a name is as long as planned');
  const from = now; while (!night.view().slow && now < 8 * total) night.tick(now += 250, { engine: 0 });
  assert.ok(now - from >= 45000 && now - from < 46000, String(now - from));
});
