// How much the stage's save store holds. A stage that states its limits answers
// sdk.save.limits() with { maxKeys, maxValueBytes, maxTotalBytes } (since 2026-12-20: 10 keys,
// 1 MB a value, 1 MB across every key of the card). An older stage has no such method and keeps
// each value under 64 KB with no total; 10 keys of 64 KB never reach the new total either.
// Sizes are what the stage counts: the UTF-8 bytes of the value's JSON.

export const LEGACY_LIMITS = Object.freeze({ maxKeys: 10, maxValueBytes: 64 * 1024, maxTotalBytes: null });

const count = (n) => Number.isSafeInteger(n) && n > 0;

export function readSaveLimits(save) {
  let stated;
  try {
    stated = typeof save?.limits === 'function' ? save.limits() : null;
  } catch {
    stated = null;
  }
  if (!stated || !count(stated.maxValueBytes)) return { ...LEGACY_LIMITS };
  return {
    maxKeys: count(stated.maxKeys) ? stated.maxKeys : LEGACY_LIMITS.maxKeys,
    maxValueBytes: stated.maxValueBytes,
    maxTotalBytes: count(stated.maxTotalBytes) ? stated.maxTotalBytes : null,
  };
}

const encoder = new TextEncoder();
const bytesOf = (value) => (value === undefined ? 0 : encoder.encode(JSON.stringify(value) ?? '').length);

/**
 * The most one key may store now: the value limit, or less when the other keys leave less of
 * the total. Every key counts, the card's own included.
 */
export function roomFor(save, limits, key) {
  if (limits.maxTotalBytes == null) return limits.maxValueBytes;
  let others = 0;
  const keys = typeof save?.keys === 'function' ? save.keys() : [];
  for (const k of keys) if (k !== key) others += bytesOf(save.get(k));
  return Math.max(0, Math.min(limits.maxValueBytes, limits.maxTotalBytes - others));
}

/**
 * Without save slots the save layer writes several keys at once, so each keeps to an even share
 * of the total: together they can never pass it.
 */
export function evenShare(limits) {
  if (limits.maxTotalBytes == null) return limits.maxValueBytes;
  return Math.min(limits.maxValueBytes, Math.floor(limits.maxTotalBytes / limits.maxKeys));
}
