// Weighted selection, Fisher-Yates shuffle/sample, soft/hard pity roll, and pure-JSON deck helpers.
import { assertRng } from './prng.mjs';

/**
 * Pick one item according to positive numeric weights. Zero-weight entries are never chosen.
 * @template T
 * @param {{ next(): number, int(maxExclusive: number): number }} rng
 * @param {readonly Array<{ item: T, weight: number }>} items
 * @returns {T}
 */
export function weightedPick(rng, items) {
  assertRng(rng);
  if (!Array.isArray(items) || items.length === 0) {
    throw new RangeError('game-rng-kit: weightedPick requires a non-empty array');
  }
  let totalWeight = 0;
  let lastPositive = -1;
  for (let i = 0; i < items.length; i++) {
    const entry = items[i];
    if (!entry || typeof entry !== 'object') {
      throw new TypeError(`game-rng-kit: weightedPick entry at index ${i} must be an object`);
    }
    const w = entry.weight;
    if (typeof w !== 'number' || !Number.isFinite(w) || w < 0) {
      throw new RangeError(`game-rng-kit: weight at index ${i} must be a finite number >= 0`);
    }
    if (w > 0) {
      totalWeight += w;
      lastPositive = i;
    }
  }
  if (!Number.isFinite(totalWeight) || totalWeight <= 0 || lastPositive < 0) {
    throw new RangeError('game-rng-kit: total weight must be a finite number greater than 0');
  }

  const target = rng.next() * totalWeight;
  let cumulative = 0;
  for (let i = 0; i < items.length; i++) {
    const w = items[i].weight;
    if (w <= 0) continue;
    cumulative += w;
    if (target < cumulative) {
      return items[i].item;
    }
  }
  return items[lastPositive].item;
}

/**
 * Return a new shuffled copy of `list` using Fisher-Yates (does not mutate `list`).
 * @template T
 * @param {{ next(): number, int(maxExclusive: number): number }} rng
 * @param {readonly T[]} list
 * @returns {T[]}
 */
export function shuffle(rng, list) {
  assertRng(rng);
  if (!Array.isArray(list)) {
    throw new TypeError('game-rng-kit: shuffle requires an array');
  }
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/**
 * Sample `count` unique elements from `list` without replacement (does not mutate `list`).
 * @template T
 * @param {{ next(): number, int(maxExclusive: number): number }} rng
 * @param {readonly T[]} list
 * @param {number} count
 * @returns {T[]}
 */
export function sample(rng, list, count) {
  assertRng(rng);
  if (!Array.isArray(list)) {
    throw new TypeError('game-rng-kit: sample requires an array');
  }
  if (!Number.isSafeInteger(count) || count < 0 || count > list.length) {
    throw new RangeError(`game-rng-kit: sample count must be an integer between 0 and ${list.length}`);
  }
  if (count === 0) return [];
  const pool = list.slice();
  const out = [];
  for (let i = 0; i < count; i++) {
    const j = i + rng.int(pool.length - i);
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
    out.push(pool[i]);
  }
  return out;
}

/**
 * Roll with soft pity ramp and hard pity guarantee.
 * `streak` is the number of consecutive misses before this roll (attempt = streak + 1).
 * @param {{ next(): number, int(maxExclusive: number): number }} rng
 * @param {{ baseRate: number, streak: number, softPityAt?: number, hardPityAt: number }} opts
 * @returns {{ hit: boolean, nextStreak: number, rate: number }}
 */
export function pityRoll(rng, opts) {
  assertRng(rng);
  if (!opts || typeof opts !== 'object') {
    throw new TypeError('game-rng-kit: pityRoll requires an options object');
  }
  const { baseRate, streak, hardPityAt } = opts;
  const softPityAt = opts.softPityAt === undefined ? hardPityAt : opts.softPityAt;

  if (typeof baseRate !== 'number' || !Number.isFinite(baseRate) || baseRate < 0 || baseRate > 1) {
    throw new RangeError('game-rng-kit: baseRate must be a finite number in [0, 1]');
  }
  if (!Number.isSafeInteger(streak) || streak < 0) {
    throw new RangeError('game-rng-kit: streak must be a safe integer >= 0');
  }
  if (!Number.isSafeInteger(hardPityAt) || hardPityAt < 1) {
    throw new RangeError('game-rng-kit: hardPityAt must be a safe integer >= 1');
  }
  if (!Number.isSafeInteger(softPityAt) || softPityAt < 1 || softPityAt > hardPityAt) {
    throw new RangeError('game-rng-kit: softPityAt must be a safe integer between 1 and hardPityAt');
  }

  const attempt = streak + 1;
  let rate;
  if (attempt >= hardPityAt) {
    rate = 1;
  } else if (attempt >= softPityAt) {
    const steps = hardPityAt - softPityAt + 1;
    const progress = (attempt - softPityAt + 1) / steps;
    rate = baseRate + (1 - baseRate) * progress;
  } else {
    rate = baseRate;
  }

  const roll = rng.next();
  const hit = rate >= 1 || (rate > 0 && roll < rate);
  return {
    hit,
    nextStreak: hit ? 0 : streak + 1,
    rate,
  };
}

function assertDeck(deck) {
  if (
    !deck ||
    typeof deck !== 'object' ||
    !Array.isArray(deck.draw) ||
    !Array.isArray(deck.hand) ||
    !Array.isArray(deck.discard) ||
    !Array.isArray(deck.exhaust)
  ) {
    throw new TypeError('game-rng-kit: deck must have draw, hand, discard, and exhaust arrays');
  }
}

/**
 * Create a pure-JSON deck state (`{ draw, hand, discard, exhaust }`).
 * If `rng` is supplied, the initial draw pile is shuffled deterministically.
 * @template T
 * @param {readonly T[]} cards
 * @param {{ next(): number, int(maxExclusive: number): number }} [rng]
 * @returns {{ draw: T[], hand: T[], discard: T[], exhaust: T[] }}
 */
export function createDeck(cards, rng) {
  if (!Array.isArray(cards)) {
    throw new TypeError('game-rng-kit: createDeck requires an array of cards');
  }
  const draw = rng ? shuffle(rng, cards) : cards.slice();
  return { draw, hand: [], discard: [], exhaust: [] };
}

/**
 * Draw up to `count` cards from `deck.draw` into `deck.hand`, automatically reshuffling
 * `deck.discard` into `deck.draw` when the draw pile empties. Mutates `deck` in place
 * (designed for `game-core` `draft.deck` inside `command.apply`).
 * @template T
 * @param {{ draw: T[], hand: T[], discard: T[], exhaust: T[] }} deck
 * @param {number} count
 * @param {{ next(): number, int(maxExclusive: number): number }} rng
 * @returns {{ drawn: T[], reshuffled: boolean }}
 */
export function drawCards(deck, count, rng) {
  assertDeck(deck);
  assertRng(rng);
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new RangeError('game-rng-kit: draw count must be a safe integer >= 0');
  }
  const drawn = [];
  let reshuffled = false;

  for (let i = 0; i < count; i++) {
    if (deck.draw.length === 0) {
      if (deck.discard.length === 0) break;
      const recycled = shuffle(rng, deck.discard);
      deck.draw.push(...recycled);
      deck.discard.length = 0;
      reshuffled = true;
    }
    const card = deck.draw.shift();
    deck.hand.push(card);
    drawn.push(card);
  }

  return { drawn, reshuffled };
}

/**
 * Move the card at `index` from `deck.hand` to `deck.discard` (or `deck.exhaust` when `exhaust` is true).
 * Returns the removed card, or `null` when `index` is out of bounds.
 * @template T
 * @param {{ draw: T[], hand: T[], discard: T[], exhaust: T[] }} deck
 * @param {number} index
 * @param {boolean} [exhaust=false]
 * @returns {T | null}
 */
export function discardCard(deck, index, exhaust = false) {
  assertDeck(deck);
  if (!Number.isSafeInteger(index) || index < 0 || index >= deck.hand.length) {
    return null;
  }
  const [card] = deck.hand.splice(index, 1);
  if (exhaust) deck.exhaust.push(card);
  else deck.discard.push(card);
  return card;
}
