// Deterministic seed hashing and mulberry32 PRNG compatible with official/game-core ctx.rng.
const encoder = new TextEncoder();

export function assertRng(rng) {
  if (!rng || typeof rng.next !== 'function' || typeof rng.int !== 'function') {
    throw new TypeError('game-rng-kit: expected an RngLike object with next() and int(maxExclusive)');
  }
}

function fnv1a32(text, basis = 2166136261) {
  let h = basis >>> 0;
  for (const byte of encoder.encode(text)) {
    h = Math.imul(h ^ byte, 16777619) >>> 0;
  }
  return h;
}

/**
 * Create a standalone deterministic RNG matching official/game-core's FNV-1a + mulberry32 stream.
 * Use this for non-game-core cards or isolated presentation randomness; inside game-core commands,
 * pass `ctx.rng` directly instead.
 * @param {string} seed
 * @returns {{ next(): number, int(maxExclusive: number): number }}
 */
export function createSeededRng(seed) {
  if (typeof seed !== 'string') {
    throw new TypeError('game-rng-kit: seed must be a string');
  }
  let state = fnv1a32(seed);
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let result = Math.imul(state ^ (state >>> 15), 1 | state);
    result ^= result + Math.imul(result ^ (result >>> 7), 61 | result);
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
  };
  return Object.freeze({
    next,
    int(maxExclusive) {
      if (!Number.isSafeInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > 4294967296) {
        throw new RangeError('game-rng-kit: int(maxExclusive) must be an integer between 1 and 2^32');
      }
      return Math.floor(next() * maxExclusive);
    },
  });
}

/**
 * Derive a collision-free deterministic sub-seed without exposing the raw baseSeed or salt.
 * Length-prefixing prevents delimiter collisions such as forkSeed('ab', 'c') vs forkSeed('a', 'bc').
 * @param {string} baseSeed
 * @param {string} salt
 * @returns {string}
 */
export function forkSeed(baseSeed, salt) {
  if (typeof baseSeed !== 'string' || typeof salt !== 'string') {
    throw new TypeError('game-rng-kit: forkSeed(baseSeed, salt) requires string arguments');
  }
  const canonical = `${baseSeed.length}:${baseSeed}|${salt.length}:${salt}`;
  const hi = fnv1a32(`hr-rng-hi|${canonical}`, 2166136261).toString(16).padStart(8, '0');
  const lo = fnv1a32(`hr-rng-lo|${canonical}`, 0x84222325).toString(16).padStart(8, '0');
  return `fork:${hi}${lo}`;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Return a globally identical daily challenge seed for a UTC calendar date ('YYYY-MM-DD').
 * Defaults to today's UTC date when omitted.
 * @param {string} [utcDateStr]
 * @returns {string}
 */
export function dailySeed(utcDateStr) {
  if (utcDateStr === undefined) {
    const now = new Date();
    const y = String(now.getUTCFullYear()).padStart(4, '0');
    const m = String(now.getUTCMonth() + 1).padStart(2, '0');
    const d = String(now.getUTCDate()).padStart(2, '0');
    return `daily:${y}-${m}-${d}`;
  }
  if (typeof utcDateStr !== 'string') {
    throw new TypeError('game-rng-kit: dailySeed(utcDateStr) expects a YYYY-MM-DD string');
  }
  const match = ISO_DATE_RE.exec(utcDateStr);
  if (!match) {
    throw new RangeError('game-rng-kit: dailySeed expects strict YYYY-MM-DD format');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    throw new RangeError(`game-rng-kit: invalid calendar date "${utcDateStr}"`);
  }
  return `daily:${utcDateStr}`;
}
