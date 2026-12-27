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
  // Some hosts report only capacity. A write hint must not change the byte limits.
  const rate = count(stated?.writesPerMinute) ? { writesPerMinute: stated.writesPerMinute } : {};
  if (!count(stated?.maxValueBytes)) return { ...LEGACY_LIMITS, ...rate };
  return {
    ...rate,
    maxKeys: count(stated.maxKeys) ? stated.maxKeys : LEGACY_LIMITS.maxKeys,
    maxValueBytes: stated.maxValueBytes,
    maxTotalBytes: count(stated.maxTotalBytes) ? stated.maxTotalBytes : null,
  };
}

const encoder = new TextEncoder();
const bytesOf = (value) => (value === undefined ? 0 : encoder.encode(JSON.stringify(value) ?? '').length);

/** What each key of the store holds now, in bytes. */
export function keySizes(save) {
  const sizes = new Map();
  const keys = typeof save?.keys === 'function' ? save.keys() : [];
  for (const key of keys) sizes.set(key, bytesOf(save.get(key)));
  return sizes;
}

const othersThan = (sizes, keep) => {
  let n = 0;
  for (const [key, bytes] of sizes) if (!keep(key)) n += bytes;
  return n;
};

/**
 * The most one key may store now: the value limit, or less when every other key (other games,
 * old-format keys, the card's own) leaves less of the total. `sizes` from keySizes().
 */
export function roomIn(sizes, limits, key) {
  if (limits.maxTotalBytes == null) return limits.maxValueBytes;
  return Math.max(0, Math.min(limits.maxValueBytes, limits.maxTotalBytes - othersThan(sizes, (k) => k === key)));
}

export const roomFor = (save, limits, key) => (limits.maxTotalBytes == null ? limits.maxValueBytes : roomIn(keySizes(save), limits, key));

/**
 * Without save slots the save layer may write all of `own` at once, so each keeps to an even
 * share of what the keys outside `own` leave of the total: together they can never pass it.
 */
export function shareFor(save, limits, own) {
  if (limits.maxTotalBytes == null) return limits.maxValueBytes;
  const mine = new Set(own);
  const free = limits.maxTotalBytes - othersThan(keySizes(save), (k) => mine.has(k));
  return Math.max(0, Math.min(limits.maxValueBytes, Math.floor(free / mine.size)));
}

// Count actual stage requests below the slot adapter, including live calls,
// direct receipts and slot maintenance. Never delay a paid journal here.
export function watchWrites(save) {
  const sent = [];
  function recent() {
    const now = Date.now();
    while (sent.length && now - sent[0].at >= 60_050) sent.shift();
    return sent;
  }
  if (typeof save?.set !== 'function') return { save, recent };
  const watched = Object.create(save, {
    set: { value: async (...args) => {
      const entry = { at: Date.now() };
      recent().push(entry);
      try { return await save.set(...args); }
      catch (error) {
        // A refusal gives its own pacing signal and did not consume a write.
        const index = sent.indexOf(entry);
        if (error?.code === 'RATE_LIMITED' && index >= 0) sent.splice(index, 1);
        throw error;
      }
    } },
  });
  return { save: watched, recent };
}
