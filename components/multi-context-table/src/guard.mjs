// Privacy, anti-theft, and JSON determinism guards for official/multi-context-table.
// Pure ES2022, zero DOM, zero network, zero Node-only imports.

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const RUN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
// Matches server card_context.go contextKey (`^[A-Za-z0-9_-]{1,64}$`).
const INSTANCE_KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;
const CHANNEL_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const encoder = typeof TextEncoder === 'function' ? new TextEncoder() : null;

export const FORBIDDEN_VAR_KEYS = Object.freeze([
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
]);

const FORBIDDEN_KEY_SET = new Set(FORBIDDEN_VAR_KEYS.map((k) => k.toLowerCase()));

export const isPlainObject = (x) =>
  x !== null && typeof x === 'object' && !Array.isArray(x) &&
  (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);

export function fail(msg) {
  throw new TypeError(`multi-context-table: ${msg}`);
}

export function assertId(value, label) {
  if (typeof value !== 'string' || !ID_RE.test(value)) fail(`${label} must match ${ID_RE}`);
  return value;
}

export function assertRunId(value) {
  if (typeof value !== 'string' || !RUN_ID_RE.test(value)) fail(`runId must match ${RUN_ID_RE}`);
  return value;
}

export function assertInstanceKey(value) {
  if (typeof value !== 'string' || !INSTANCE_KEY_RE.test(value)) fail(`instanceKey must match ${INSTANCE_KEY_RE}`);
  return value;
}

export function assertChannel(value, label = 'channel') {
  if (typeof value !== 'string' || !CHANNEL_RE.test(value)) fail(`${label} must be a non-empty safe channel id`);
  return value;
}

export function assertBoundedString(value, label, maxChars) {
  if (typeof value !== 'string') fail(`${label} must be a string`);
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxChars) {
    fail(`${label} must be 1..${maxChars} characters`);
  }
  return trimmed;
}

/** Deterministic dual-32-bit FNV-1a hex digest (16 hex chars, zero external deps). */
export function fnv1a64Hex(input) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (c + i) & 0xffff;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/**
 * Deterministically derives a server-safe runId from a game seed (or conversation id)
 * and match number so consecutive matches never collide on history: "append" instances.
 */
export function deriveRunId(seed, matchNo = 1) {
  if ((typeof seed !== 'string' && typeof seed !== 'number') || String(seed).trim() === '') {
    fail('deriveRunId requires a non-empty seed string or number');
  }
  if (!Number.isInteger(matchNo) || matchNo < 1) {
    fail('deriveRunId matchNo must be an integer >= 1');
  }
  const digest = fnv1a64Hex(`${matchNo}\0${String(seed)}`);
  return `m${matchNo}_${digest}`;
}

/**
 * Builds a collision-free, server-valid context instance key (`^[A-Za-z0-9_-]{1,64}$`).
 * Length-prefixing `runId` prevents underscore boundary collisions (`a_b`+`c` vs `a`+`b_c`).
 * Long combinations compact deterministically with a 64-bit digest to stay <= 64 chars.
 */
export function makeInstanceKey(runId, seatId) {
  const r = assertRunId(runId);
  const s = assertId(seatId, 'seatId');
  const direct = `r${r.length}_${r}_${s}`;
  if (direct.length <= 64) return direct;
  const digest = fnv1a64Hex(`${r.length}:${r}:${s}`);
  return `rh_${digest}_${s.slice(0, 44)}`;
}

export function utf8Bytes(str) {
  if (encoder) return encoder.encode(str).length;
  let bytes = 0;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) { bytes += 4; i += 1; }
    else bytes += 3;
  }
  return bytes;
}

/** Truncates text to at most maxChars UTF-16 units without splitting a surrogate pair. */
export function truncateText(text, maxChars) {
  if (typeof text !== 'string') fail('text must be a string');
  if (text.length <= maxChars) return text;
  if (maxChars <= 1) return text.slice(0, Math.max(0, maxChars));
  let end = maxChars - 1;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return text.slice(0, end) + '…';
}

/** Deep-clones a plain JSON value, rejecting non-JSON types, NaN/Infinity, cycles, and unsafe keys. */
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

export function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

/** Validates extra vars passed into buildVars against author-secret leakage. */
export function sanitizeExtraVars(extra) {
  if (extra === undefined || extra === null) return {};
  if (!isPlainObject(extra)) fail('extra vars must be a plain object');
  const checkKeys = (obj, path) => {
    if (Array.isArray(obj)) {
      obj.forEach((v, i) => checkKeys(v, `${path}[${i}]`));
      return;
    }
    if (!isPlainObject(obj)) return;
    for (const [k, v] of Object.entries(obj)) {
      if (FORBIDDEN_KEY_SET.has(k.toLowerCase())) {
        fail(`forbidden author-secret key "${k}" at ${path}`);
      }
      checkKeys(v, `${path}.${k}`);
    }
  };
  checkKeys(extra, 'extra');
  return cloneJson(extra, 'extra');
}

/**
 * Verifies a card's context declaration and optional game-core StepDef enforce true
 * per-seat memory (`history: 'append'`) and prevent cross-seat replay leaks (`replay: 'none'`).
 */
export function assertContextConfig(contextDecl, stepDef) {
  if (!isPlainObject(contextDecl)) fail('context declaration must be an object');
  // A snapshot step sends the seat's whole chronicle each call, so the context keeps no
  // history of its own; a delta step sends only what is new and relies on that history; a
  // channel step's history is the card stream, filtered to "public" plus the seat's own id.
  const mode = isPlainObject(stepDef) ? stepDef.tableInput : undefined;
  if (mode === 'channel') {
    const h = contextDecl.history;
    const tags = isPlainObject(h) && isPlainObject(h.select) && Array.isArray(h.select.audience) ? h.select.audience : null;
    if (!isPlainObject(h) || h.from !== 'channel' || !tags) {
      throw new Error(`multi-context-table: context "${contextDecl.id ?? ''}" must set history: { from: "channel", select: { audience } } for channel input`);
    }
    // Exactly these two: another seat's id would hand this seat that seat's brief and private lines.
    if (contextDecl.id === 'public' || tags.length !== 2 || !tags.includes('public') || !tags.includes(contextDecl.id)) {
      throw new Error(`multi-context-table: context "${contextDecl.id ?? ''}" must select audience ["public", "${contextDecl.id ?? ''}"]`);
    }
    if (typeof h.render !== 'string' || !h.render.includes('{{text}}')) {
      throw new Error(`multi-context-table: context "${contextDecl.id ?? ''}" history.render must include {{text}}`);
    }
    if (h.fold !== undefined) {
      throw new Error(`multi-context-table: context "${contextDecl.id ?? ''}" must not fold: the table never replaces what a seat heard`);
    }
    if (contextDecl.assembly !== undefined && contextDecl.assembly !== 'platform') {
      throw new Error(`multi-context-table: context "${contextDecl.id ?? ''}" channel history needs assembly: "platform"`);
    }
  }
  if (mode === 'snapshot' && contextDecl.history !== 'none') {
    throw new Error(`multi-context-table: context "${contextDecl.id ?? ''}" must set history: "none" for snapshot input`);
  }
  if (mode !== 'snapshot' && mode !== 'channel' && contextDecl.history !== 'append') {
    throw new Error(`multi-context-table: context "${contextDecl.id ?? ''}" must set history: "append" for independent seat memory`);
  }
  if (stepDef !== undefined) {
    if (!isPlainObject(stepDef)) fail('step definition must be an object');
    if (stepDef.replay !== 'none') {
      throw new Error('multi-context-table: StepDef must set replay: "none" so private seat data cannot enter the replay envelope');
    }
  }
  return true;
}

/**
 * Verifies every step in a game-core definition sets `replay: 'none'`.
 * Any step left with default `replay: 'commands'` receives command args in `hg.commands`,
 * which would leak private tool-call arguments across contexts.
 */
export function assertAllStepsIsolated(steps) {
  if (!isPlainObject(steps)) fail('steps must be an object');
  for (const [name, stepDef] of Object.entries(steps)) {
    if (!isPlainObject(stepDef) || stepDef.replay !== 'none') {
      throw new Error(`multi-context-table: step "${name}" must set replay: "none" to prevent hg command leakage`);
    }
  }
  return true;
}
