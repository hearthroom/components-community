// Anti-theft, prompt-injection boundary, and JSON determinism guards for official/ai-judge.
// Pure ES2022, zero DOM, zero network, zero Node-only imports.

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const CONTROL_CHARS_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

export const FORBIDDEN_JUDGE_KEYS = Object.freeze([
  // Author private card / prompt / lorebook fields
  'systemPrompt',
  'system_prompt',
  'worldbook',
  'worldBook',
  'world_book',
  'lorebook',
  'loreBook',
  'preset',
  'cardDefinition',
  'card_definition',
  'definition',
  'regexes',
  'displayRules',
  'display_rules',
  'authorPrompt',
  'author_prompt',
  // Secret-truth mystery fields that must stay server-side only
  'secret',
  'secretTruth',
  'secret_truth',
  'hiddenTruth',
  'hidden_truth',
  'truth',
  'solution',
  'answer',
  'answerKey',
  'answer_key',
  'soupBase',
  'soup_base',
  'mysteryAnswer',
  'mystery_answer',
  'hiddenAnswer',
  'hidden_answer',
]);

const FORBIDDEN_KEY_SET = new Set(FORBIDDEN_JUDGE_KEYS.map((k) => k.toLowerCase()));

export const RESERVED_JUDGE_VAR_KEYS = Object.freeze([
  'judgeMode',
  'playerSubmission',
  'rubric',
  'allowedClueIds',
  'hg',
  'hgRepair',
]);

const RESERVED_VAR_KEY_SET = new Set(RESERVED_JUDGE_VAR_KEYS);

export const DEFAULT_LIMITS = Object.freeze({
  maxInputChars: 300,
  maxCommentChars: 240,
  maxUnlockedCluesPerTurn: 3,
  passThreshold: 60,
  repair: 1,
});

export function fail(msg) {
  throw new TypeError(`ai-judge: ${msg}`);
}

export const isPlainObject = (x) =>
  x !== null && typeof x === 'object' && !Array.isArray(x) &&
  (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);

export function isUnsafeObjectKey(key) {
  return UNSAFE_OBJECT_KEYS.has(key);
}

export function isForbiddenJudgeKey(key) {
  return typeof key === 'string' && FORBIDDEN_KEY_SET.has(key.toLowerCase());
}

export function assertId(value, label) {
  if (typeof value !== 'string' || !ID_RE.test(value) || UNSAFE_OBJECT_KEYS.has(value)) {
    fail(`${label} must match ${ID_RE} and must not be an unsafe object key`);
  }
  return value;
}

export function assertPositiveInt(value, label, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    fail(`${label} must be an integer in [${min}, ${max}]`);
  }
  return value;
}

/** Strips ASCII control characters (preserving tabs/newlines normalized to single spaces/newlines). */
export function stripControlChars(text) {
  return text.replace(CONTROL_CHARS_RE, '').replace(/\r\n?/g, '\n');
}

/** Truncates text to at most maxChars UTF-16 units without splitting a surrogate pair. */
export function truncateSafe(text, maxChars) {
  if (typeof text !== 'string') fail('text must be a string');
  if (text.length <= maxChars) return { text, truncated: false };
  if (maxChars <= 0) return { text: '', truncated: true };
  if (maxChars === 1) {
    const first = text.charCodeAt(0);
    if (first >= 0xd800 && first <= 0xdbff) return { text: '', truncated: true };
    return { text: text.slice(0, 1), truncated: true };
  }
  let end = maxChars - 1;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return { text: text.slice(0, end) + '…', truncated: true };
}

export function sanitizePlainText(value, maxChars, { fallbackText = '' } = {}) {
  if (typeof value !== 'string') return fallbackText;
  const cleaned = stripControlChars(value).replace(/\n{3,}/g, '\n\n').trim();
  if (!cleaned) return fallbackText;
  return truncateSafe(cleaned, maxChars).text;
}

/** Deep-clones plain JSON, rejecting non-JSON types, NaN/Infinity, cycles, and unsafe keys. */
export function cloneJson(value, label = 'value', seen = new Set()) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail(`${label} must not contain NaN or Infinity`);
    return value;
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) fail(`${label} must not be circular`);
    seen.add(value);
    const out = value.map((item, i) => (item === undefined ? null : cloneJson(item, `${label}[${i}]`, seen)));
    seen.delete(value);
    return out;
  }
  if (isPlainObject(value)) {
    if (seen.has(value)) fail(`${label} must not be circular`);
    seen.add(value);
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (UNSAFE_OBJECT_KEYS.has(k)) fail(`${label} must not contain unsafe key "${k}"`);
      if (v === undefined) continue;
      out[k] = cloneJson(v, `${label}.${k}`, seen);
    }
    seen.delete(value);
    return out;
  }
  fail(`${label} must be plain JSON`);
}

export function canonicalJson(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

/** Rejects forbidden author/secret keys recursively across objects and arrays. */
export function assertNoForbiddenKeys(value, label = 'vars', seen = new Set()) {
  if (!value || typeof value !== 'object') return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    value.forEach((item, i) => assertNoForbiddenKeys(item, `${label}[${i}]`, seen));
  } else {
    for (const [k, v] of Object.entries(value)) {
      if (UNSAFE_OBJECT_KEYS.has(k)) fail(`unsafe key "${k}" at ${label}`);
      if (FORBIDDEN_KEY_SET.has(k.toLowerCase())) {
        fail(`forbidden secret/author key "${k}" at ${label}; keep secrets in the server-side context prompt only`);
      }
      assertNoForbiddenKeys(v, `${label}.${k}`, seen);
    }
  }
  seen.delete(value);
}

/** Validates public extra vars returned by projectContext(state, input). */
export function sanitizeProjectedVars(projected) {
  if (projected === undefined || projected === null) return {};
  if (!isPlainObject(projected)) fail('projectContext must return a plain object');
  assertNoForbiddenKeys(projected, 'projectContext');
  for (const key of Object.keys(projected)) {
    if (RESERVED_VAR_KEY_SET.has(key)) {
      fail(`projectContext must not overwrite reserved judge var "${key}"`);
    }
  }
  return cloneJson(projected, 'projectContext');
}

/**
 * Packages untrusted player free-text into an explicit data boundary object with
 * control-character stripping and surrogate-safe length truncation.
 */
export function formatPlayerSubmission(input, { maxInputChars = DEFAULT_LIMITS.maxInputChars } = {}) {
  const limit = assertPositiveInt(maxInputChars, 'maxInputChars', { min: 1, max: 4000 });
  let rawText = '';
  let targetId;
  if (typeof input === 'string') {
    rawText = input;
  } else if (isPlainObject(input)) {
    assertNoForbiddenKeys(input, 'input');
    if (typeof input.text === 'string') rawText = input.text;
    else if (typeof input.submission === 'string') rawText = input.submission;
    else if (typeof input.question === 'string') rawText = input.question;
    if (typeof input.targetId === 'string' && input.targetId.trim()) {
      targetId = assertId(input.targetId.trim(), 'input.targetId');
    }
  } else if (input !== null && input !== undefined) {
    fail('input must be a string, plain object, or null/undefined');
  }
  const cleaned = stripControlChars(rawText).replace(/\n{3,}/g, '\n\n').trim();
  const { text, truncated } = truncateSafe(cleaned, limit);
  return {
    untrustedUserInput: true,
    text,
    charCount: text.length,
    truncated,
    ...(targetId ? { targetId } : {}),
  };
}

/** Deterministic seeded RNG (FNV-1a + mulberry32) for replay-safe fallback verdict calculation. */
export function createDeterministicRng(seedText) {
  let state = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    state ^= seedText.charCodeAt(i);
    state = Math.imul(state, 16777619) >>> 0;
  }
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int(maxExclusive) {
      if (!Number.isSafeInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > 4294967296) {
        throw new RangeError('RNG integer range must be between 1 and 2^32');
      }
      return Math.floor(next() * maxExclusive);
    },
  };
}
