// Generic seat target validation with deterministic fallback (compatible with game-core ctx.rng).
import { fail, isPlainObject } from './guard.mjs';

function pickWithRng(list, rng) {
  if (!list.length) return null;
  if (rng && typeof rng.int === 'function') {
    const idx = rng.int(list.length);
    return Number.isInteger(idx) ? list[((idx % list.length) + list.length) % list.length] : list[0];
  }
  if (rng && typeof rng.next === 'function') {
    const n = Number(rng.next());
    const idx = Number.isFinite(n) ? Math.floor(Math.max(0, Math.min(0.999999999, n)) * list.length) : 0;
    return list[idx];
  }
  return list[0];
}

/**
 * Validates a model- or player-supplied target seat against the allowed seat list.
 * When the target is missing, dead, self (if excluded), or outside allowedSeatIds,
 * falls back deterministically using ctx.rng (or abstain / first allowed) so a turn
 * never stalls mid-match.
 *
 * @param {unknown} targetSeatId
 * @param {string[]} allowedSeatIds
 * @param {{
 *   selfSeatId?: string | null,
 *   excludeSelf?: boolean,
 *   aliveSeatIds?: string[] | null,
 *   rng?: { int?(maxExclusive: number): number, next?(): number } | null,
 *   allowAbstain?: boolean,
 *   abstainValues?: unknown[],
 *   fallback?: 'rng' | 'first' | 'abstain' | 'none',
 * }} [options]
 */
export function validateSeatTarget(targetSeatId, allowedSeatIds, options = {}) {
  if (!Array.isArray(allowedSeatIds)) fail('allowedSeatIds must be an array');
  if (options !== null && options !== undefined && !isPlainObject(options)) fail('options must be an object');
  const {
    selfSeatId = null,
    excludeSelf = false,
    aliveSeatIds = null,
    rng = null,
    allowAbstain = false,
    abstainValues = [null, undefined, '', 'abstain'],
    fallback = rng ? 'rng' : 'first',
  } = options || {};

  const aliveSet = Array.isArray(aliveSeatIds) ? new Set(aliveSeatIds.filter((s) => typeof s === 'string')) : null;
  const deduped = [];
  const seen = new Set();
  for (const id of allowedSeatIds) {
    if (typeof id !== 'string' || !id || seen.has(id)) continue;
    seen.add(id);
    if (excludeSelf && selfSeatId && id === selfSeatId) continue;
    if (aliveSet && !aliveSet.has(id)) continue;
    deduped.push(id);
  }
  const effectiveSet = new Set(deduped);

  if (allowAbstain && abstainValues.includes(targetSeatId)) {
    return Object.freeze({ ok: true, target: null, abstain: true, usedFallback: false, reason: null });
  }

  if (typeof targetSeatId === 'string' && targetSeatId && effectiveSet.has(targetSeatId)) {
    return Object.freeze({ ok: true, target: targetSeatId, abstain: false, usedFallback: false, reason: null });
  }

  let reason = 'not_allowed';
  if (targetSeatId === null || targetSeatId === undefined || targetSeatId === '') {
    reason = 'empty';
  } else if (typeof targetSeatId !== 'string') {
    reason = 'invalid_type';
  } else if (excludeSelf && selfSeatId && targetSeatId === selfSeatId) {
    reason = 'self';
  } else if (aliveSet && !aliveSet.has(targetSeatId) && seen.has(targetSeatId)) {
    reason = 'eliminated';
  }

  if (fallback === 'abstain' && allowAbstain) {
    return Object.freeze({ ok: true, target: null, abstain: true, usedFallback: true, reason });
  }
  if (fallback === 'none' || !deduped.length) {
    return Object.freeze({
      ok: false,
      target: null,
      abstain: false,
      usedFallback: true,
      reason: deduped.length ? reason : 'no_allowed_targets',
    });
  }

  const picked = fallback === 'first' ? deduped[0] : pickWithRng(deduped, rng);
  return Object.freeze({ ok: true, target: picked, abstain: false, usedFallback: true, reason });
}
