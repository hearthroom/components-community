// Anti-theft, plain-JSON, and plain-text output guards for official/ai-narrator.
// Pure ES2022, zero DOM, zero network, zero Node-only imports.

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const CONTROL_CHARS_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

export const FORBIDDEN_NARRATOR_KEYS = Object.freeze([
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
]);

const FORBIDDEN_KEY_SET = new Set(FORBIDDEN_NARRATOR_KEYS.map((k) => k.toLowerCase()));

export const RESERVED_NARRATOR_VAR_KEYS = Object.freeze(['narratorEvent', 'hg']);
const RESERVED_VAR_SET = new Set(RESERVED_NARRATOR_VAR_KEYS);

export const DEFAULT_NARRATOR_VOICE = 'narrative';

export function fail(msg) {
  throw new TypeError(`ai-narrator: ${msg}`);
}

export const isPlainObject = (x) =>
  x !== null && typeof x === 'object' && !Array.isArray(x) &&
  (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);

export function assertId(value, label) {
  if (typeof value !== 'string' || !ID_RE.test(value)) {
    fail(`${label} must match ${ID_RE}`);
  }
  return value;
}

export function assertInt(value, label, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    fail(`${label} must be an integer in [${min}, ${max}]`);
  }
  return value;
}

export function truncateSafe(text, maxChars) {
  if (text.length <= maxChars) return text;
  if (maxChars <= 0) return '';
  if (maxChars === 1) {
    const first = text.charCodeAt(0);
    return first >= 0xd800 && first <= 0xdbff ? '' : text.slice(0, 1);
  }
  let end = maxChars - 1;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return text.slice(0, end) + '…';
}

export function sanitizePlainText(value, maxChars) {
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(CONTROL_CHARS_RE, '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!cleaned) return '';
  return truncateSafe(cleaned, maxChars);
}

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
        fail(`forbidden secret/author key "${k}" at ${label}`);
      }
      assertNoForbiddenKeys(v, `${label}.${k}`, seen);
    }
  }
  seen.delete(value);
}

export function sanitizeNarratorVars(obj, label) {
  if (obj === undefined || obj === null) return {};
  if (!isPlainObject(obj)) fail(`${label} must be a plain object`);
  assertNoForbiddenKeys(obj, label);
  for (const key of Object.keys(obj)) {
    if (RESERVED_VAR_SET.has(key)) fail(`${label} must not overwrite reserved key "${key}"`);
  }
  return cloneJson(obj, label);
}
