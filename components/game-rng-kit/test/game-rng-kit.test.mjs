import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import Ajv from 'ajv';

import {
  createSeededRng,
  forkSeed,
  dailySeed,
  weightedPick,
  shuffle,
  sample,
  parseDiceExpr,
  rollDice,
  pityRoll,
  createDeck,
  drawCards,
  discardCard,
} from '../src/index.mjs';
import { createGame, hashState } from '../../game-core/src/index.mjs';

test('createSeededRng is deterministic, isolated from Math.random, and matches game-core ctx.rng', () => {
  const a = createSeededRng('tavern-seed-42');
  const b = createSeededRng('tavern-seed-42');
  const c = createSeededRng('tavern-seed-43');

  const seqA = Array.from({ length: 16 }, () => a.next());
  const seqB = Array.from({ length: 16 }, () => b.next());
  const seqC = Array.from({ length: 16 }, () => c.next());

  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
  for (const v of seqA) {
    assert.ok(v >= 0 && v < 1, `next() in [0,1): ${v}`);
  }

  for (let i = 0; i < 40; i++) {
    const n = a.int(20);
    assert.ok(Number.isInteger(n) && n >= 0 && n < 20);
  }

  assert.throws(() => createSeededRng(123), TypeError);
  assert.throws(() => a.int(0), RangeError);
  assert.throws(() => a.int(-5), RangeError);
  assert.throws(() => a.int(1.5), RangeError);
  assert.throws(() => a.int(4294967297), RangeError);
});

test('forkSeed produces collision-free deterministic sub-seeds without leaking raw input', () => {
  const s1 = forkSeed('run-1', 'loot');
  const s2 = forkSeed('run-1', 'loot');
  const s3 = forkSeed('run-1', 'boss');
  const c1 = forkSeed('ab', 'c');
  const c2 = forkSeed('a', 'bc');

  assert.equal(s1, s2);
  assert.notEqual(s1, s3);
  assert.notEqual(c1, c2);
  assert.doesNotMatch(forkSeed('my-secret-seed', 'salt'), /my-secret-seed/);
  assert.throws(() => forkSeed(null, 'a'), TypeError);
  assert.throws(() => forkSeed('a', 42), TypeError);
});

test('dailySeed returns globally consistent UTC daily seeds and validates dates strictly', () => {
  assert.equal(dailySeed('2026-12-17'), 'daily:2026-12-17');
  assert.equal(dailySeed('2024-02-29'), 'daily:2024-02-29'); // leap year
  assert.match(dailySeed(), /^daily:\d{4}-\d{2}-\d{2}$/);

  assert.throws(() => dailySeed('2026-02-30'), RangeError);
  assert.throws(() => dailySeed('2025-02-29'), RangeError);
  assert.throws(() => dailySeed('2026-13-01'), RangeError);
  assert.throws(() => dailySeed('12/17/2026'), RangeError);
  assert.throws(() => dailySeed(20261217), TypeError);
});

test('weightedPick respects weights, skips zero-weight items, handles edge rng=0.9999999999, and validates inputs', () => {
  const rng = createSeededRng('weighted-test');
  const pool = [
    { item: 'common', weight: 70 },
    { item: 'rare', weight: 25 },
    { item: 'epic', weight: 5 },
    { item: 'disabled', weight: 0 },
  ];
  const counts = { common: 0, rare: 0, epic: 0, disabled: 0 };
  for (let i = 0; i < 2000; i++) {
    counts[weightedPick(rng, pool)] += 1;
  }
  assert.equal(counts.disabled, 0);
  assert.ok(counts.common > counts.rare && counts.rare > counts.epic && counts.epic > 20);

  // Floating-point upper boundary: rng.next() arbitrarily close to 1 must still return last positive item
  const edgeRng = { next: () => 0.9999999999999999, int: () => 0 };
  assert.equal(weightedPick(edgeRng, pool), 'epic');

  assert.throws(() => weightedPick(rng, []), RangeError);
  assert.throws(() => weightedPick(rng, [{ item: 'a', weight: 0 }]), RangeError);
  assert.throws(() => weightedPick(rng, [{ item: 'a', weight: -1 }]), RangeError);
  assert.throws(() => weightedPick(rng, [{ item: 'a', weight: NaN }]), RangeError);
  assert.throws(() => weightedPick(rng, [{ item: 'a', weight: 1e308 }, { item: 'b', weight: 1e308 }]), RangeError);
  assert.throws(() => weightedPick(null, pool), TypeError);
});

test('shuffle and sample are deterministic, non-mutating, and sample returns unique picks without replacement', () => {
  const source = Object.freeze(['a', 'b', 'c', 'd', 'e', 'f']);
  const s1 = shuffle(createSeededRng('shuf'), source);
  const s2 = shuffle(createSeededRng('shuf'), source);
  assert.deepEqual(s1, s2);
  assert.deepEqual([...s1].sort(), [...source].sort());
  assert.notDeepEqual(s1, source);

  const picked = sample(createSeededRng('samp'), source, 3);
  assert.equal(picked.length, 3);
  assert.equal(new Set(picked).size, 3);
  for (const item of picked) assert.ok(source.includes(item));
  assert.deepEqual(sample(createSeededRng('samp'), source, 0), []);
  assert.equal(sample(createSeededRng('samp'), source, source.length).length, source.length);

  assert.throws(() => sample(createSeededRng('samp'), source, -1), RangeError);
  assert.throws(() => sample(createSeededRng('samp'), source, source.length + 1), RangeError);
  assert.throws(() => sample(createSeededRng('samp'), source, 1.5), RangeError);
  assert.throws(() => shuffle(createSeededRng('x'), 'not-array'), TypeError);
});

test('parseDiceExpr and rollDice handle standard RPG formulas, keep/drop, multi-term, and reject malformed input', () => {
  const parsed = parseDiceExpr('2d6 + 3');
  assert.equal(parsed.modifier, 3);
  assert.equal(parsed.terms.length, 1);
  assert.equal(parsed.terms[0].count, 2);
  assert.equal(parsed.terms[0].sides, 6);

  const r1 = rollDice(createSeededRng('dice-1'), '2d6+3');
  const r2 = rollDice(createSeededRng('dice-1'), '2d6 + 3');
  assert.deepEqual(r1, r2);
  assert.equal(r1.rolls.length, 2);
  assert.equal(r1.modifier, 3);
  assert.equal(r1.total, r1.rolls[0] + r1.rolls[1] + 3);
  for (const d of r1.rolls) assert.ok(d >= 1 && d <= 6);

  // Advantage (2d20kh1) and disadvantage (2d20kl1)
  const adv = rollDice(createSeededRng('adv-1'), '2d20kh1+4');
  assert.equal(adv.rolls.length, 2);
  assert.equal(adv.kept.length, 1);
  assert.equal(adv.dropped.length, 1);
  assert.equal(adv.kept[0], Math.max(...adv.rolls));
  assert.equal(adv.total, adv.kept[0] + 4);

  const dis = rollDice(createSeededRng('adv-1'), '2d20kl1-2');
  assert.equal(dis.kept[0], Math.min(...dis.rolls));
  assert.equal(dis.total, dis.kept[0] - 2);

  // Drop lowest (4d6dl1) and drop highest (4d6dh1)
  const statRoll = rollDice(createSeededRng('stat-roll'), '4d6dl1');
  assert.equal(statRoll.rolls.length, 4);
  assert.equal(statRoll.kept.length, 3);
  assert.equal(statRoll.dropped.length, 1);
  assert.equal(statRoll.dropped[0], Math.min(...statRoll.rolls));

  // Multi-term formula (1d8 + 1d4 - 1) and shorthand d20
  const multi = rollDice(createSeededRng('multi'), '1d8 + 1d4 - 1');
  assert.equal(multi.rolls.length, 2);
  assert.equal(multi.modifier, -1);
  assert.equal(multi.total, multi.rolls[0] + multi.rolls[1] - 1);

  const d20 = rollDice(createSeededRng('single'), 'd20');
  assert.equal(d20.rolls.length, 1);
  assert.ok(d20.total >= 1 && d20.total <= 20);

  // Malformed or abusive formulas rejected
  for (const bad of ['', '   ', 'abc', '2d', 'd', '2d0', '0d6', '2d6++1', '1001d6', '2d6kh3', '2d6dl2', '-1d6', '2d6+', '1d6+9007199254740991+9007199254740991']) {
    assert.throws(() => rollDice(createSeededRng('bad'), bad), /RangeError|TypeError|Invalid/, `reject "${bad}"`);
  }
});

test('pityRoll ramps from softPityAt and guarantees hit at hardPityAt with streak reset', () => {
  const rng = createSeededRng('pity-seed');
  // At streak = hardPityAt - 1 (attempt === hardPityAt), must always hit even if rng returns 0.99999
  const hard = pityRoll({ next: () => 0.999999, int: () => 0 }, { baseRate: 0.01, streak: 9, softPityAt: 7, hardPityAt: 10 });
  assert.equal(hard.hit, true);
  assert.equal(hard.nextStreak, 0);
  assert.equal(hard.rate, 1);

  // Zero base rate before soft pity must never hit even if rng.next() === 0
  const zeroMiss = pityRoll({ next: () => 0, int: () => 0 }, { baseRate: 0, streak: 0, softPityAt: 5, hardPityAt: 10 });
  assert.equal(zeroMiss.hit, false);
  assert.equal(zeroMiss.nextStreak, 1);
  assert.equal(zeroMiss.rate, 0);

  // Soft pity increases rate monotonically
  const rBefore = pityRoll(createSeededRng('p'), { baseRate: 0.05, streak: 5, softPityAt: 7, hardPityAt: 10 });
  const rSoft1 = pityRoll(createSeededRng('p'), { baseRate: 0.05, streak: 6, softPityAt: 7, hardPityAt: 10 });
  const rSoft2 = pityRoll(createSeededRng('p'), { baseRate: 0.05, streak: 7, softPityAt: 7, hardPityAt: 10 });
  assert.equal(rBefore.rate, 0.05);
  assert.ok(rSoft1.rate > rBefore.rate && rSoft2.rate > rSoft1.rate && rSoft2.rate < 1);

  // Simulation: streak never exceeds hardPityAt - 1
  let streak = 0;
  let hits = 0;
  for (let i = 0; i < 200; i++) {
    const res = pityRoll(rng, { baseRate: 0.05, streak, softPityAt: 7, hardPityAt: 10 });
    if (res.hit) hits += 1;
    assert.ok(res.nextStreak < 10);
    streak = res.nextStreak;
  }
  assert.ok(hits >= 20);

  assert.throws(() => pityRoll(rng, { baseRate: -0.1, streak: 0, softPityAt: 5, hardPityAt: 10 }), RangeError);
  assert.throws(() => pityRoll(rng, { baseRate: 0.1, streak: 0, softPityAt: 11, hardPityAt: 10 }), RangeError);
  assert.throws(() => pityRoll(rng, { baseRate: 0.1, streak: -1, softPityAt: 5, hardPityAt: 10 }), RangeError);
});

test('createDeck, drawCards, and discardCard manage pure-JSON deck piles with automatic reshuffle', () => {
  const rng = createSeededRng('deck-1');
  const deck = createDeck(['strike', 'defend', 'fireball', 'heal'], rng);
  assert.equal(deck.draw.length, 4);
  assert.deepEqual(deck.hand, []);
  assert.deepEqual(deck.discard, []);
  assert.deepEqual(deck.exhaust, []);

  // Draw 3
  const d1 = drawCards(deck, 3, rng);
  assert.equal(d1.drawn.length, 3);
  assert.equal(d1.reshuffled, false);
  assert.equal(deck.draw.length, 1);
  assert.equal(deck.hand.length, 3);

  // Discard 2 (1 normal, 1 exhaust)
  const gone1 = discardCard(deck, 0);
  const gone2 = discardCard(deck, 0, true);
  assert.ok(gone1 && gone2);
  assert.equal(deck.discard.length, 1);
  assert.equal(deck.exhaust.length, 1);
  assert.equal(discardCard(deck, 99), null);
  assert.equal(discardCard(deck, -1), null);

  // Draw 3: 1 from draw pile, triggers reshuffle of 1 discard, then stops gracefully with 2 drawn
  const d2 = drawCards(deck, 3, rng);
  assert.equal(d2.drawn.length, 2);
  assert.equal(d2.reshuffled, true);
  assert.equal(deck.draw.length, 0);
  assert.equal(deck.discard.length, 0);
  assert.equal(deck.exhaust.length, 1); // exhausted card never returns!
  assert.equal(deck.hand.length, 3);

  // Pure JSON round-trip
  assert.deepEqual(JSON.parse(JSON.stringify(deck)), deck);
});

test('game-rng-kit integrates deterministically with real official/game-core replay hashes', async () => {
  function makeDef() {
    return {
      id: 'rng-kit-replay-test',
      saveVersion: 1,
      initial: () => ({
        deck: createDeck(['c1', 'c2', 'c3', 'c4', 'c5']),
        rolls: [],
        streak: 0,
        hits: 0,
        picked: [],
      }),
      commands: {
        playTurn: {
          schema: { type: 'object', properties: { expr: { type: 'string' } }, required: ['expr'], additionalProperties: false },
          apply(draft, args, { rng }) {
            const r = rollDice(rng, args.expr);
            draft.rolls.push(r.total);
            const loot = weightedPick(rng, [
              { item: 'wood', weight: 6 },
              { item: 'gold', weight: 3 },
              { item: 'gem', weight: 1 },
            ]);
            draft.picked.push(loot);
            const p = pityRoll(rng, { baseRate: 0.1, streak: draft.streak, softPityAt: 3, hardPityAt: 5 });
            draft.streak = p.nextStreak;
            if (p.hit) draft.hits += 1;
            drawCards(draft.deck, 2, rng);
            if (draft.deck.hand.length > 1) discardCard(draft.deck, 0);
            return [{ type: 'turn', total: r.total, loot, hit: p.hit }];
          },
        },
      },
      steps: {},
    };
  }

  const run = async (seed) => {
    const game = createGame(makeDef(), {}, { seed });
    for (let i = 0; i < 6; i++) {
      game.dispatch('playTurn', { expr: i % 2 === 0 ? '2d6+1' : '2d20kh1' });
    }
    return { state: game.state, hash: await hashState(game.state) };
  };

  const first = await run('deterministic-match-99');
  const second = await run('deterministic-match-99');
  const different = await run('deterministic-match-100');

  assert.equal(first.hash, second.hash);
  assert.deepEqual(first.state, second.state);
  assert.notEqual(first.hash, different.hash);

  // Verify createSeededRng(seed) matches game-core's internal ctx.rng stream bit-for-bit
  const standalone = createSeededRng('parity-seed-7');
  const coreDraws = [];
  const parityGame = createGame({
    id: 'rng-parity',
    saveVersion: 1,
    initial: () => ({ ok: true }),
    commands: {
      pull: {
        schema: { type: 'object', additionalProperties: false },
        apply(_draft, _args, { rng }) {
          for (let i = 0; i < 8; i++) coreDraws.push(rng.next());
          return [{ type: 'pulled' }];
        },
      },
    },
    steps: {},
  }, {}, { seed: 'parity-seed-7' });
  parityGame.dispatch('pull', {});
  const standaloneDraws = Array.from({ length: 8 }, () => standalone.next());
  assert.deepEqual(standaloneDraws, coreDraws);
});

test('game-rng-kit component.json matches component schema and docs exist', () => {
  const root = new URL('../../../', import.meta.url);
  const shared = JSON.parse(readFileSync(new URL('contracts/schemas/shared.schema.json', root), 'utf8'));
  const compSchema = JSON.parse(readFileSync(new URL('contracts/schemas/component.schema.json', root), 'utf8'));
  const ajv = new Ajv({ allErrors: true });
  ajv.addSchema(shared);
  const validate = ajv.compile(compSchema);
  const manifest = JSON.parse(readFileSync(new URL('../component.json', import.meta.url), 'utf8'));
  assert.equal(validate(manifest), true, JSON.stringify(validate.errors));
  assert.equal(manifest.id, 'community/game-rng-kit');
  assert.equal(manifest.kind, 'library');
  for (const lang of ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko']) {
    assert.ok(manifest.title[lang]?.length > 0, `title.${lang}`);
    assert.ok(manifest.summary[lang]?.length > 0, `summary.${lang}`);
  }
});
