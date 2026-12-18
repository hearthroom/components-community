// Isolated deterministic PRNG (FNV-1a 32-bit + mulberry32).
// Never touches game-core's ctx.rng or mutates any external game state.

export function hashString(str) {
  let h = 0x811c9dc5;
  const text = String(str ?? '');
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function createRng(seed) {
  let a = typeof seed === 'number' ? (seed >>> 0) : hashString(seed);
  if (a === 0) a = 0x6d2b79f5;
  return {
    next() {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    range(min, max) {
      return min + (max - min) * this.next();
    },
  };
}

export function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

export function round(value, digits = 4) {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

export function clonePatch(patch) {
  return {
    volume: patch.volume ?? 1,
    layers: patch.layers.map((layer) => ({ ...layer })),
  };
}
