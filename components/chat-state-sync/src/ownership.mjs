// Field ownership schema (One Owner Per Value), anti-theft whitelist guards,
// variables.json (plain / MVU) unwrapping, and sandbox-kit [status] block parsing.

import { cloneJson } from './hash.mjs';

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Private card/author keys that are never allowed in synced state schemas or payloads.
 */
export const FORBIDDEN_PRIVATE_KEYS = Object.freeze([
  'definition',
  'lorebook',
  'worldbook',
  'regex',
  'rules',
  'systemPrompt',
  'system_prompt',
  'preset',
  'secretTruth',
  'hiddenTruth',
  'truth',
  'solution',
]);

const FORBIDDEN_SET = new Set(FORBIDDEN_PRIVATE_KEYS.map((k) => k.toLowerCase()));

function isSafeKey(key) {
  if (typeof key !== 'string') return false;
  const trimmed = key.trim();
  if (!trimmed || UNSAFE_KEYS.has(trimmed)) return false;
  if (FORBIDDEN_SET.has(trimmed.toLowerCase())) return false;
  return true;
}

function own(obj, key) {
  return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * Unwrap a variables.json value (`mvu` `[value, "rule"]` tuple or nested object),
 * stripping `$meta` and unsafe prototype keys recursively.
 * @param {unknown} raw
 * @param {number} [depth=0]
 * @returns {unknown}
 */
export function unwrapMvuValue(raw, depth = 0) {
  if (depth > 12 || raw === null || raw === undefined) return raw;
  if (looksLikeMvuTuple(raw)) {
    const inner = raw[0];
    if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
      return extractVariablesData(inner, { convention: 'mvu' }, depth + 1);
    }
    return cloneJson(inner);
  }
  if (Array.isArray(raw)) {
    return raw.map((item) => unwrapMvuValue(item, depth + 1));
  }
  if (typeof raw === 'object') {
    return extractVariablesData(raw, { convention: 'mvu' }, depth + 1);
  }
  return raw;
}

function looksLikeMvuTuple(val) {
  return Array.isArray(val) && val.length === 2 && typeof val[1] === 'string';
}

function isPlainObj(val) {
  return !!val && typeof val === 'object' && !Array.isArray(val);
}

function detectMvuObject(obj) {
  if (!isPlainObj(obj)) return false;
  if (own(obj, '$meta')) return true;
  const keys = Object.keys(obj).filter((k) => k !== '$meta' && !UNSAFE_KEYS.has(k));
  if (keys.length === 0) return false;
  // Ignore nested plain-object containers when deciding whether leaf entries are MVU tuples.
  const leafKeys = keys.filter((k) => !isPlainObj(obj[k]));
  if (leafKeys.length === 0) return false;
  let tupleCount = 0;
  let nonStringFirstTuple = 0;
  for (const k of leafKeys) {
    const v = obj[k];
    if (looksLikeMvuTuple(v)) {
      tupleCount += 1;
      if (typeof v[0] !== 'string') nonStringFirstTuple += 1;
    }
  }
  return tupleCount === leafKeys.length && (nonStringFirstTuple > 0 || leafKeys.length >= 2);
}

function extractFieldValue(raw, mode, requestedMode, depth = 0) {
  if (depth > 12 || raw === null || raw === undefined) return raw;
  const useMvu = mode === 'mvu';
  if (useMvu && looksLikeMvuTuple(raw)) {
    const inner = raw[0];
    if (isPlainObj(inner)) {
      return extractVariablesData(inner, { convention: 'mvu' }, depth + 1);
    }
    return cloneJson(inner);
  }
  if (Array.isArray(raw)) {
    return cloneJson(raw);
  }
  if (isPlainObj(raw)) {
    const childConvention = requestedMode === 'auto' ? (useMvu ? 'mvu' : 'auto') : requestedMode;
    return extractVariablesData(raw, { convention: childConvention }, depth + 1);
  }
  return raw;
}

/**
 * Extract plain key-value data from a Hearthroom `variables.json` (`plain` or `mvu`) payload.
 * Strips `$meta` and unsafe prototype keys.
 *
 * @param {unknown} raw
 * @param {{ convention?: 'auto' | 'plain' | 'mvu' }} [options]
 * @param {number} [depth=0]
 * @returns {Record<string, unknown>}
 */
export function extractVariablesData(raw, options = {}, depth = 0) {
  if (depth > 12 || !isPlainObj(raw)) return {};
  const requested = options.convention || 'auto';
  const mode = requested === 'auto' ? (detectMvuObject(raw) ? 'mvu' : 'plain') : requested;
  const out = {};
  for (const key of Object.keys(raw)) {
    if (key === '$meta' || UNSAFE_KEYS.has(key)) continue;
    out[key] = extractFieldValue(raw[key], mode, requested, depth + 1);
  }
  return out;
}

// ---------------------------------------------------------------------------
// sandbox-kit [status] block parser (compatible with assets/sandbox-kit/kit/hr-status.js)
// ---------------------------------------------------------------------------
const FULLWIDTH_MAP = {
  '：': ':',
  '，': ',',
  '、': ',',
  '＝': '=',
  '／': '/',
  '％': '%',
  '－': '-',
  '｜': '|',
  '＞': '>',
  '\u3000': ' ',
};

function normPunct(str) {
  return String(str ?? '')
    .replace(/[：，、＝／％－｜＞\u3000]/g, (c) => FULLWIDTH_MAP[c] || c)
    .replace(/[\uff10-\uff19]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

function parseScalarNumber(str) {
  const t = String(str ?? '').trim();
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function parseStatusValue(rawVal) {
  const normalized = normPunct(rawVal).trim();
  if (!normalized) return { kind: 'text', value: '', raw: '' };

  // Ratio: 72/100 or 14/20
  const ratioMatch = normalized.match(/^([+-]?\d+(?:\.\d+)?)\s*\/\s*([+-]?\d+(?:\.\d+)?)$/);
  if (ratioMatch) {
    const value = Number(ratioMatch[1]);
    const max = Number(ratioMatch[2]);
    if (Number.isFinite(value) && Number.isFinite(max)) {
      return { kind: 'ratio', value, max, raw: `${value}/${max}` };
    }
  }

  // Percent: 62%
  const pctMatch = normalized.match(/^([+-]?\d+(?:\.\d+)?)\s*%$/);
  if (pctMatch) {
    const value = Number(pctMatch[1]);
    if (Number.isFinite(value)) {
      return { kind: 'percent', value, raw: `${value}%` };
    }
  }

  // Pure number
  const num = parseScalarNumber(normalized);
  if (num !== null) {
    return { kind: 'number', value: num, raw: normalized };
  }

  // Comma-separated list (when >= 2 non-empty items)
  if (normalized.includes(',')) {
    const items = normalized.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 24);
    if (items.length >= 2) {
      return { kind: 'list', value: items, raw: normalized };
    }
  }

  return { kind: 'text', value: String(rawVal ?? '').trim().slice(0, 200), raw: normalized.slice(0, 200) };
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Parse a `sandbox-kit`-compatible `[status]...[/status]` block from an AI reply.
 * Supports square brackets `[status]`, angle brackets `<status>`, CJK brackets `【status】`,
 * optional closing tag (ends at `[choices]` or EOF), multi-line `key: value`, and
 * single-line `key::value;;key::value`.
 *
 * @param {string} text
 * @param {string} [blockName='status']
 * @returns {{ found: boolean, order: string[], fields: Record<string, { kind: string, value: unknown, max?: number, raw: string }>, values: Record<string, unknown> }}
 */
export function parseStatusBlock(text, blockName = 'status') {
  const empty = { found: false, order: [], fields: {}, values: {} };
  if (typeof text !== 'string' || !text) return empty;
  const cleanName = String(blockName || 'status').replace(/^[<\[【\/]+|[>\]】]+$/g, '').trim();
  if (!cleanName) return empty;
  const esc = escapeRegExp(cleanName);

  // Find the LAST status block in the reply (if a reply contains more than one, latest wins).
  const closedRe = new RegExp(`[<\\[【]\\s*${esc}\\s*[>\\]】]([\\s\\S]*?)[<\\[【]\\s*[\\/／]\\s*${esc}\\s*[>\\]】]`, 'gi');
  let body = null;
  let m;
  while ((m = closedRe.exec(text)) !== null) {
    body = m[1];
  }
  if (body === null) {
    // Optional closing tag: ends before [choices] or end of text.
    const openRe = new RegExp(`[<\\[【]\\s*${esc}\\s*[>\\]】]([\\s\\S]*?)(?=[<\\[【]\\s*choices\\s*[>\\]】]|$)`, 'gi');
    while ((m = openRe.exec(text)) !== null) {
      body = m[1];
    }
  }
  if (body === null) return empty;

  const trimmed = body.trim();
  if (!trimmed) return empty;

  const lines = trimmed.split(/\r?\n|;;/);

  const order = [];
  const fields = {};
  const values = {};

  for (const rawLine of lines) {
    const stripped = rawLine.trim().replace(/^[-*+•・]\s+/, '').trim();
    if (!stripped) continue;
    // Normalize double full-width/mixed colons (`：：`, `：:`, `:：`) before splitting key & value.
    const sepMatch = stripped.match(/[:：]{1,2}/);
    if (!sepMatch || sepMatch.index == null) continue;
    const rawKey = stripped.slice(0, sepMatch.index).trim();
    const key = rawKey.replace(/^[*_`#]+|[*_`#]+$/g, '').trim();
    const valStr = stripped.slice(sepMatch.index + sepMatch[0].length).trim();
    if (!key || key.length > 40 || UNSAFE_KEYS.has(key)) continue;
    const parsed = parseStatusValue(valStr);
    if (!own(fields, key)) order.push(key);
    fields[key] = parsed;
    values[key] = parsed.value;
  }

  if (order.length === 0) return empty;
  return { found: true, order, fields, values };
}

// ---------------------------------------------------------------------------
// Ownership table
// ---------------------------------------------------------------------------

/**
 * Declare a strict single-owner field schema for `createChatStateSync`.
 * Every field has exactly one owner (`'code'` or `'model'`). Undeclared keys and
 * forbidden private card keys are rejected by default.
 *
 * @param {Record<string, {
 *   owner: 'code' | 'model',
 *   initial?: unknown,
 *   min?: number,
 *   max?: number,
 *   aliases?: string[],
 *   syncToState?: boolean,
 *   private?: boolean,
 *   validate?: (value: unknown) => boolean,
 * }>} schema
 */
export function defineOwnership(schema) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    throw new TypeError('ownership schema must be a plain object');
  }

  const fields = new Map();
  const aliasToKey = new Map();
  const codeKeys = [];
  const modelKeys = [];

  for (const key of Object.keys(schema)) {
    if (!isSafeKey(key)) {
      throw new TypeError(`Invalid or forbidden schema field key: ${String(key)}`);
    }
    const spec = schema[key];
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
      throw new TypeError(`Field "${key}" must be an object descriptor`);
    }
    if (spec.owner !== 'code' && spec.owner !== 'model') {
      throw new TypeError(`Field "${key}" must declare owner as "code" or "model"`);
    }
    if (spec.min !== undefined && (typeof spec.min !== 'number' || !Number.isFinite(spec.min))) {
      throw new TypeError(`Field "${key}" min must be a finite number`);
    }
    if (spec.max !== undefined && (typeof spec.max !== 'number' || !Number.isFinite(spec.max))) {
      throw new TypeError(`Field "${key}" max must be a finite number`);
    }
    if (spec.min !== undefined && spec.max !== undefined && spec.min > spec.max) {
      throw new TypeError(`Field "${key}" min cannot exceed max`);
    }
    if (spec.validate !== undefined && typeof spec.validate !== 'function') {
      throw new TypeError(`Field "${key}" validate must be a function`);
    }

    const aliases = [];
    if (Array.isArray(spec.aliases)) {
      for (const aliasRaw of spec.aliases) {
        if (!isSafeKey(aliasRaw)) {
          throw new TypeError(`Invalid or forbidden alias "${String(aliasRaw)}" on field "${key}"`);
        }
        const alias = aliasRaw.trim();
        if (alias !== key) aliases.push(alias);
      }
    }

    const descriptor = Object.freeze({
      key,
      owner: spec.owner,
      initial: spec.initial,
      min: spec.min,
      max: spec.max,
      aliases: Object.freeze(aliases),
      syncToState: spec.owner === 'code' && spec.syncToState === true,
      private: spec.private === true,
      validate: spec.validate || null,
    });

    fields.set(key, descriptor);
    if (spec.owner === 'code') codeKeys.push(key);
    else modelKeys.push(key);
  }

  if (fields.size === 0) {
    throw new TypeError('ownership schema must declare at least one field');
  }

  // Register canonical keys first, then aliases, rejecting any collision.
  for (const [key, desc] of fields.entries()) {
    aliasToKey.set(key, key);
    for (const alias of desc.aliases) {
      if (aliasToKey.has(alias) && aliasToKey.get(alias) !== key) {
        throw new TypeError(`Alias "${alias}" collides across fields "${aliasToKey.get(alias)}" and "${key}"`);
      }
      aliasToKey.set(alias, key);
    }
  }

  function resolveKey(rawKey) {
    if (typeof rawKey !== 'string') return null;
    const trimmed = rawKey.trim();
    if (!trimmed || UNSAFE_KEYS.has(trimmed)) return null;
    return aliasToKey.get(trimmed) || null;
  }

  function ownerOf(rawKey) {
    const canonical = resolveKey(rawKey);
    return canonical ? fields.get(canonical).owner : null;
  }

  function getDescriptor(rawKey) {
    const canonical = resolveKey(rawKey);
    return canonical ? fields.get(canonical) : null;
  }

  function normalizeValue(desc, rawValue) {
    let val = rawValue;
    // Unwrap single-field MVU `[value, "rule"]` tuples for non-array fields when auto-detecting.
    const initialVal = typeof desc.initial === 'function' ? undefined : desc.initial;
    if (
      !Array.isArray(initialVal) &&
      Array.isArray(val) &&
      val.length === 2 &&
      typeof val[1] === 'string' &&
      (initialVal === undefined || typeof val[0] === typeof initialVal)
    ) {
      val = val[0];
    }
    // If a ratio/percent object `{ value, max }` was passed for a numeric field, unwrap `.value`.
    if (val && typeof val === 'object' && !Array.isArray(val) && typeof val.value === 'number' && (desc.min !== undefined || desc.max !== undefined)) {
      val = val.value;
    }
    if (desc.min !== undefined || desc.max !== undefined) {
      if (typeof val !== 'number' || !Number.isFinite(val)) return { ok: false, reason: 'invalid_value' };
      if (desc.min !== undefined && val < desc.min) val = desc.min;
      if (desc.max !== undefined && val > desc.max) val = desc.max;
    } else if (typeof val === 'number') {
      if (!Number.isFinite(val)) return { ok: false, reason: 'invalid_value' };
    }
    if (desc.validate) {
      let valid = false;
      try { valid = desc.validate(val) === true; } catch { valid = false; }
      if (!valid) return { ok: false, reason: 'validation_failed' };
    }
    return { ok: true, value: cloneJson(val) };
  }

  function filterPatch(patch, expectedOwner) {
    const accepted = {};
    const rejected = [];
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      return { accepted, rejected };
    }
    for (const rawKey of Object.keys(patch)) {
      if (UNSAFE_KEYS.has(rawKey)) {
        rejected.push({ key: rawKey, reason: 'invalid_key' });
        continue;
      }
      if (FORBIDDEN_SET.has(rawKey.toLowerCase())) {
        rejected.push({ key: rawKey, reason: 'forbidden_key' });
        continue;
      }
      const canonical = resolveKey(rawKey);
      if (!canonical) {
        rejected.push({ key: rawKey, reason: 'undeclared' });
        continue;
      }
      const desc = fields.get(canonical);
      if (desc.owner !== expectedOwner) {
        rejected.push({
          key: rawKey,
          canonicalKey: canonical,
          reason: expectedOwner === 'code' ? 'owned_by_model' : 'owned_by_code',
        });
        continue;
      }
      const norm = normalizeValue(desc, patch[rawKey]);
      if (!norm.ok) {
        rejected.push({ key: rawKey, canonicalKey: canonical, reason: norm.reason });
        continue;
      }
      accepted[canonical] = norm.value;
    }
    return { accepted, rejected };
  }

  function createInitial(ownerFilter = null) {
    const out = {};
    for (const [key, desc] of fields.entries()) {
      if (ownerFilter && desc.owner !== ownerFilter) continue;
      const raw = typeof desc.initial === 'function' ? desc.initial() : desc.initial;
      out[key] = raw === undefined ? null : cloneJson(raw);
    }
    return out;
  }

  function toStatePatch(codeState, convention = 'plain') {
    const patch = {};
    for (const key of codeKeys) {
      const desc = fields.get(key);
      if (!desc.syncToState) continue;
      if (!own(codeState, key)) continue;
      const val = cloneJson(codeState[key]);
      patch[key] = convention === 'mvu' ? [val, 'code-owned'] : val;
    }
    return patch;
  }

  return Object.freeze({
    fields,
    codeKeys: Object.freeze([...codeKeys]),
    modelKeys: Object.freeze([...modelKeys]),
    resolveKey,
    ownerOf,
    getDescriptor,
    normalizeValue,
    filterCodePatch: (patch) => filterPatch(patch, 'code'),
    filterModelPatch: (patch) => filterPatch(patch, 'model'),
    createInitialCode: () => createInitial('code'),
    createInitialModel: () => createInitial('model'),
    toStatePatch,
  });
}
