// Deterministic RPG dice notation parser & roller: supports NdS, dS, khK/klK/dhK/dlK, multi-term & +/- flat modifiers.
import { assertRng } from './prng.mjs';

const MAX_DICE_COUNT = 1000;
const MAX_DICE_SIDES = 1000000;
const MAX_TERMS = 16;

const DICE_TERM_RE = /^(\d*)d(\d+)(?:(kh|kl|dh|dl)(\d+))?$/i;
const INT_TERM_RE = /^\d+$/;

/**
 * Parse a dice notation expression without consuming any RNG calls.
 * Examples: "d20", "2d6+3", "2d20kh1+4", "4d6dl1", "1d8 + 1d4 - 1".
 * @param {string} expr
 * @returns {{ expr: string, terms: Array<{ sign: 1 | -1, count: number, sides: number, filter: null | { mode: 'kh'|'kl'|'dh'|'dl', count: number } }>, modifier: number }}
 */
export function parseDiceExpr(expr) {
  if (typeof expr !== 'string') {
    throw new TypeError('game-rng-kit: dice expression must be a string');
  }
  const compact = expr.replace(/\s+/g, '');
  if (!compact) {
    throw new RangeError('game-rng-kit: dice expression cannot be empty');
  }
  if (/^[+-]/.test(compact) || /[+-]$/.test(compact) || /[+-]{2,}/.test(compact)) {
    throw new RangeError(`game-rng-kit: malformed dice expression "${expr}"`);
  }

  const rawParts = compact.split(/(?=[+-])/);
  if (rawParts.length > MAX_TERMS) {
    throw new RangeError(`game-rng-kit: too many terms in dice expression (max ${MAX_TERMS})`);
  }

  const terms = [];
  let modifier = 0;

  for (let i = 0; i < rawParts.length; i++) {
    let token = rawParts[i];
    let sign = 1;
    if (token.startsWith('+')) {
      token = token.slice(1);
    } else if (token.startsWith('-')) {
      sign = -1;
      token = token.slice(1);
    }
    if (!token) {
      throw new RangeError(`game-rng-kit: malformed dice expression "${expr}"`);
    }

    if (INT_TERM_RE.test(token)) {
      const n = Number(token);
      if (!Number.isSafeInteger(n)) {
        throw new RangeError(`game-rng-kit: modifier out of range in "${expr}"`);
      }
      modifier += sign * n;
      if (!Number.isSafeInteger(modifier)) {
        throw new RangeError(`game-rng-kit: cumulative modifier out of range in "${expr}"`);
      }
      continue;
    }

    const match = DICE_TERM_RE.exec(token);
    if (!match) {
      throw new RangeError(`game-rng-kit: invalid dice term "${token}" in "${expr}"`);
    }
    const count = match[1] === '' ? 1 : Number(match[1]);
    const sides = Number(match[2]);
    if (!Number.isSafeInteger(count) || count < 1 || count > MAX_DICE_COUNT) {
      throw new RangeError(`game-rng-kit: dice count must be between 1 and ${MAX_DICE_COUNT}`);
    }
    if (!Number.isSafeInteger(sides) || sides < 1 || sides > MAX_DICE_SIDES) {
      throw new RangeError(`game-rng-kit: dice sides must be between 1 and ${MAX_DICE_SIDES}`);
    }

    let filter = null;
    if (match[3]) {
      const mode = /** @type {'kh'|'kl'|'dh'|'dl'} */ (match[3].toLowerCase());
      const k = Number(match[4]);
      if (mode === 'kh' || mode === 'kl') {
        if (!Number.isSafeInteger(k) || k < 1 || k > count) {
          throw new RangeError(`game-rng-kit: ${mode} count must be between 1 and ${count}`);
        }
      } else {
        if (!Number.isSafeInteger(k) || k < 0 || k >= count) {
          throw new RangeError(`game-rng-kit: ${mode} count must be between 0 and ${count - 1}`);
        }
      }
      filter = { mode, count: k };
    }

    terms.push({ sign: /** @type {1 | -1} */ (sign), count, sides, filter });
  }

  if (terms.length === 0) {
    throw new RangeError(`game-rng-kit: dice expression "${expr}" must include at least one dice term`);
  }

  return { expr: compact, terms, modifier };
}

/**
 * Roll a dice notation expression deterministically using `rng`.
 * @param {{ next(): number, int(maxExclusive: number): number }} rng
 * @param {string} expr
 * @returns {{ total: number, rolls: number[], kept: number[], dropped: number[], modifier: number, expr: string }}
 */
export function rollDice(rng, expr) {
  assertRng(rng);
  const parsed = parseDiceExpr(expr);
  const rolls = [];
  const kept = [];
  const dropped = [];
  let sum = parsed.modifier;

  for (const term of parsed.terms) {
    const raw = [];
    for (let i = 0; i < term.count; i++) {
      const face = rng.int(term.sides) + 1;
      raw.push(face);
      rolls.push(face);
    }

    let keptIndices;
    if (!term.filter) {
      keptIndices = new Set(raw.map((_, idx) => idx));
    } else {
      const indexed = raw.map((val, idx) => ({ val, idx }));
      if (term.filter.mode === 'kh' || term.filter.mode === 'dh') {
        indexed.sort((a, b) => (b.val - a.val) || (a.idx - b.idx));
      } else {
        indexed.sort((a, b) => (a.val - b.val) || (a.idx - b.idx));
      }
      const chosen = term.filter.mode === 'kh' || term.filter.mode === 'kl'
        ? indexed.slice(0, term.filter.count)
        : indexed.slice(term.filter.count);
      keptIndices = new Set(chosen.map((e) => e.idx));
    }

    for (let idx = 0; idx < raw.length; idx++) {
      if (keptIndices.has(idx)) {
        kept.push(raw[idx]);
        sum += term.sign * raw[idx];
      } else {
        dropped.push(raw[idx]);
      }
    }
  }

  return {
    total: sum,
    rolls,
    kept,
    dropped,
    modifier: parsed.modifier,
    expr: parsed.expr,
  };
}
