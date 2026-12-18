// Deterministic synchronous hashing, UTF-8 byte sizing, and fork-safe lineage chain hashes.
// Zero external dependencies; never leaks raw platform history/conversation identities.

const TEXT_ENCODER = typeof TextEncoder === 'function' ? new TextEncoder() : null;

/**
 * Exact UTF-8 byte length of a string (handles ASCII, CJK, and surrogate pairs).
 * @param {string} text
 * @returns {number}
 */
export function utf8Bytes(text) {
  const s = String(text ?? '');
  if (TEXT_ENCODER) return TEXT_ENCODER.encode(s).length;
  let bytes = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/**
 * Deterministic 64-bit hex digest (two independent 32-bit FNV-1a/Murmur-mixed lanes).
 * Synchronous and zero-dependency so it works identically in browsers, workers, and Node.
 * @param {string} text
 * @returns {string} 16 lowercase hex chars
 */
export function hashString(text) {
  const s = String(text ?? '');
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
    h2 ^= h2 >>> 13;
  }
  h1 ^= h1 >>> 16;
  h1 = Math.imul(h1, 0x85ebca6b);
  h1 ^= h1 >>> 13;
  h2 = Math.imul(h2, 0xc2b2ae35);
  h2 ^= h2 >>> 16;
  return ((h1 >>> 0).toString(16).padStart(8, '0')) + ((h2 >>> 0).toString(16).padStart(8, '0'));
}

/**
 * Hash an opaque platform identity (`conversationKey`, `history.id`, etc.) so raw
 * runtime identifiers are never written into sdk.save, logs, or exported metadata.
 * @param {string} value
 * @param {string} [prefix='id']
 * @returns {string}
 */
export function digestIdentity(value, prefix = 'id') {
  const safePrefix = typeof prefix === 'string' && /^[a-z0-9_-]{1,8}$/i.test(prefix) ? prefix : 'id';
  return `${safePrefix}_${hashString(`${safePrefix}\u0000${String(value ?? '')}`)}`;
}

/**
 * Canonicalize line endings for content hashing across hosts/forks.
 * @param {unknown} text
 * @returns {string}
 */
export function normalizeContent(text) {
  return typeof text === 'string' ? text.replace(/\r\n/g, '\n') : '';
}

/**
 * Compute Merkle-like prefix chain hashes for an ordered message list.
 * Each hash depends ONLY on the previous hash and `(role, kind, normalizedContent)` —
 * intentionally excluding `conversationKey` and message `id` so `archive.fork()` copies
 * inherit the exact same prefix chain hashes up to the fork point, while any edit or
 * regeneration diverges immediately.
 *
 * @param {Array<{ role?: string, kind?: string, content?: string }>} items
 * @returns {string[]}
 */
export function computeChainHashes(items) {
  if (!Array.isArray(items)) return [];
  const out = [];
  let prev = 'ch_root';
  for (let i = 0; i < items.length; i++) {
    const row = items[i] || {};
    const role = typeof row.role === 'string' ? row.role : '';
    const kind = typeof row.kind === 'string' ? row.kind : 'message';
    const content = normalizeContent(row.content);
    prev = `ch_${hashString(`${prev}\u0000${role}\u0000${kind}\u0000${content}`)}`;
    out.push(prev);
  }
  return out;
}

/**
 * Stable JSON serialization with sorted object keys for deterministic equality checks.
 * @param {unknown} value
 * @returns {string}
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map((v) => canonicalJson(v === undefined ? null : v)).join(',') + ']';
  const keys = Object.keys(value).sort();
  const parts = [];
  for (const k of keys) {
    const v = value[k];
    if (v === undefined) continue;
    parts.push(JSON.stringify(k) + ':' + canonicalJson(v));
  }
  return '{' + parts.join(',') + '}';
}

/**
 * Safe plain JSON deep clone (drops non-JSON artifacts and breaks shared references).
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function cloneJson(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}
