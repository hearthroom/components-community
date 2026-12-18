// Sub-context generator and validation logic aligned with Hearthroom server cardcontext rules.

import {
  TEMPLATE_IDS,
  TEMPLATES,
  VALID_ASSEMBLIES,
  VALID_HISTORIES,
  VALID_PLAYER_LORE,
  VALID_PLAYER_PERSONA,
  VALID_THINKING,
  VALID_VOICES,
  VALID_VOICE_SLOT_POSITIONS,
} from './constants.mjs';
import { lintContext } from './lint.mjs';
import { buildPresetSkeleton } from './skeletons.mjs';

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function fail(msg) {
  throw new TypeError(`context-kit: ${msg}`);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function cloneSafeJson(value, label, seen = new Set()) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail(`${label} must not contain NaN or Infinity`);
    return value;
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) fail(`${label} must not be circular`);
    seen.add(value);
    const out = value.map((item, i) => (item === undefined ? null : cloneSafeJson(item, `${label}[${i}]`, seen)));
    seen.delete(value);
    return out;
  }
  if (isPlainObject(value)) {
    if (seen.has(value)) fail(`${label} must not be circular`);
    seen.add(value);
    const out = {};
    for (const key of Object.keys(value)) {
      if (UNSAFE_KEYS.has(key)) fail(`${label} must not contain unsafe key "${key}"`);
      const v = value[key];
      if (v === undefined) continue;
      out[key] = cloneSafeJson(v, `${label}.${key}`, seen);
    }
    if (Object.prototype.hasOwnProperty.call(value, '__proto__')) {
      fail(`${label} must not contain unsafe key "__proto__"`);
    }
    seen.delete(value);
    return out;
  }
  fail(`${label} must be plain JSON`);
}

function assertOneOf(value, allowed, label) {
  if (!allowed.includes(value)) {
    fail(`${label} must be one of ${allowed.join(', ')}`);
  }
  return value;
}

function assertPositiveInt(value, label, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    fail(`${label} must be an integer in [${min}, ${max}]`);
  }
  return value;
}

function assertContextId(id) {
  if (typeof id !== 'string' || !ID_RE.test(id)) {
    fail('id must match ^[A-Za-z0-9_-]{1,64}$');
  }
  if (id === 'main') {
    fail('id cannot be "main" (reserved for the primary chat)');
  }
  if (UNSAFE_KEYS.has(id)) {
    fail(`id "${id}" is not allowed`);
  }
  return id;
}

function assertContextName(name) {
  if (typeof name !== 'string') fail('name must be a non-empty string');
  if (/[\x00\r\n]/.test(name)) fail('name must be a single line without control characters');
  const trimmed = name.trim();
  const runes = [...trimmed].length;
  if (runes < 1 || runes > 100) fail('name must be 1..100 characters');
  return trimmed;
}

function assertUniqueIdList(list, label, maxCount) {
  if (!Array.isArray(list)) fail(`${label} must be an array of IDs`);
  if (list.length > maxCount) fail(`${label} cannot exceed ${maxCount} items`);
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (typeof item !== 'string' || !ID_RE.test(item)) {
      fail(`${label} contains invalid identifier "${String(item)}"`);
    }
    if (seen.has(item)) fail(`${label} contains duplicate identifier "${item}"`);
    seen.add(item);
    out.push(item);
  }
  return out;
}

function assertRelativeContextFile(filePath, label, { requirePresetSuffix = false, expectedExact = null } = {}) {
  if (typeof filePath !== 'string' || !filePath.startsWith('contexts/') || !filePath.endsWith('.json')) {
    fail(`${label} must be a relative JSON path inside contexts/`);
  }
  const rest = filePath.slice('contexts/'.length);
  if (!rest || rest.includes('/') || filePath.includes('..') || filePath.includes('\\') || /[\x00-\x1f\x7f]/.test(filePath)) {
    fail(`${label} must be a direct file inside contexts/ with no subdirectories or unsafe segments`);
  }
  if (requirePresetSuffix && !filePath.endsWith('.preset.json')) {
    fail(`${label} must end with ".preset.json" so CLI does not treat it as a context declaration`);
  }
  if (expectedExact !== null && filePath !== expectedExact) {
    fail(`${label} must match "${expectedExact}" (CLI requires context declaration filenames to match their id)`);
  }
  return filePath;
}

function normalizeModel(model) {
  if (model === undefined) return undefined;
  if (!isPlainObject(model)) fail('model must be a plain object');
  const out = {};
  if (model.family !== undefined) {
    if (typeof model.family !== 'string' || !model.family.trim() || model.family.length > 200) {
      fail('model.family must be a non-empty string up to 200 characters');
    }
    out.family = model.family.trim();
  }
  if (model.prefer !== undefined) {
    if (!Array.isArray(model.prefer) || model.prefer.length < 1 || model.prefer.length > 5) {
      fail('model.prefer must be an array of 1..5 model or series identifiers');
    }
    const seen = new Set();
    out.prefer = model.prefer.map((entry) => {
      if (typeof entry !== 'string' || !entry.trim() || entry.trim().length > 120) {
        fail('model.prefer entries must be non-empty strings up to 120 characters');
      }
      const trimmed = entry.trim();
      const key = trimmed.toLowerCase();
      if (seen.has(key)) fail(`model.prefer contains duplicate entry "${trimmed}"`);
      seen.add(key);
      return trimmed;
    });
  }
  if (!out.family && !out.prefer) {
    fail('model must specify family or prefer');
  }
  return out;
}

function normalizeInclude(include, selfId) {
  if (include === undefined) return undefined;
  if (!Array.isArray(include) || include.length > 32) {
    fail('include must be an array of at most 32 entries');
  }
  return include.map((entry, idx) => {
    if (!isPlainObject(entry)) fail(`include[${idx}] must be a plain object`);
    const from = entry.from;
    if (typeof from !== 'string' || !from) fail(`include[${idx}].from must be a non-empty string`);
    if (from === 'main') {
      const turns = assertPositiveInt(entry.turns, `include[${idx}].turns`, 1, 1000);
      if (entry.entries || entry.instance) {
        fail(`include[${idx}] from "main" only allows turns`);
      }
      return { from: 'main', turns };
    }
    if (!ID_RE.test(from) || from === selfId) {
      fail(`include[${idx}].from must name another valid context ID`);
    }
    const entries = assertPositiveInt(entry.entries, `include[${idx}].entries`, 1, 1000);
    if (entry.turns) fail(`include[${idx}] from "${from}" only allows entries, not turns`);
    const normalized = { from, entries };
    if (entry.instance !== undefined && entry.instance !== '') {
      if (typeof entry.instance !== 'string' || !ID_RE.test(entry.instance)) {
        fail(`include[${idx}].instance must match ^[A-Za-z0-9_-]{1,64}$`);
      }
      normalized.instance = entry.instance;
    }
    return normalized;
  });
}

function normalizeInput(input) {
  if (input === undefined) {
    return { schema: { type: 'object' }, maxBytes: 16384 };
  }
  if (!isPlainObject(input)) fail('input must be a plain object');
  const schema = input.schema === undefined
    ? { type: 'object' }
    : cloneSafeJson(input.schema, 'input.schema');
  if (!isPlainObject(schema) || schema.type !== 'object') {
    fail('input.schema must be a JSON Schema object with type: "object"');
  }
  const maxBytes = input.maxBytes === undefined
    ? 16384
    : assertPositiveInt(input.maxBytes, 'input.maxBytes', 1, 65536);
  return { schema, maxBytes };
}

export function getTemplateSpec(templateId) {
  if (typeof templateId !== 'string' || !Object.prototype.hasOwnProperty.call(TEMPLATES, templateId)) {
    fail(`unknown template "${String(templateId)}"; expected one of ${TEMPLATE_IDS.join(', ')}`);
  }
  return TEMPLATES[templateId];
}

export function listTemplates() {
  return TEMPLATE_IDS.map((id) => TEMPLATES[id]);
}

/**
 * Generates a ready-to-push sub-context declaration (`contexts/<id>.json`) and cache-friendly
 * preset (`contexts/<id>.preset.json`), plus static lint warnings.
 */
export function createContext(options) {
  if (!isPlainObject(options)) fail('createContext requires an options object');
  const spec = getTemplateSpec(options.template);
  const id = assertContextId(options.id);
  const name = assertContextName(options.name);

  const voice = options.voice === undefined ? spec.voice : assertOneOf(options.voice, VALID_VOICES, 'voice');
  const history = options.history === undefined ? spec.history : assertOneOf(options.history, VALID_HISTORIES, 'history');
  const thinking = options.thinking === undefined ? spec.thinking : assertOneOf(options.thinking, VALID_THINKING, 'thinking');
  const playerPersona = options.playerPersona === undefined
    ? spec.playerPersona
    : assertOneOf(options.playerPersona, VALID_PLAYER_PERSONA, 'playerPersona');
  const playerLore = options.playerLore === undefined
    ? spec.playerLore
    : assertOneOf(options.playerLore, VALID_PLAYER_LORE, 'playerLore');
  const assembly = options.assembly === undefined
    ? spec.assembly
    : assertOneOf(options.assembly, VALID_ASSEMBLIES, 'assembly');

  const stream = options.stream === undefined ? spec.stream : Boolean(options.stream);
  const visible = options.visible === undefined ? spec.visible : Boolean(options.visible);

  if (options.voiceSlot !== undefined && options.voiceSlot !== false && options.voiceSlot !== true) {
    assertOneOf(options.voiceSlot, VALID_VOICE_SLOT_POSITIONS, 'voiceSlot');
  }

  const defaultBudget = history === 'append' ? Math.max(spec.contextBudget, 16000) : spec.contextBudget;
  const contextBudget = options.contextBudget === undefined
    ? defaultBudget
    : assertPositiveInt(options.contextBudget, 'contextBudget', 1, 2000000);
  const maxOutputTokens = options.maxOutputTokens === undefined
    ? spec.maxOutputTokens
    : assertPositiveInt(options.maxOutputTokens, 'maxOutputTokens', 1, 2000000);
  if (maxOutputTokens > contextBudget) {
    fail(`maxOutputTokens (${maxOutputTokens}) cannot exceed contextBudget (${contextBudget})`);
  }

  let maxChargePerCall;
  if (options.maxChargePerCall !== undefined) {
    maxChargePerCall = assertPositiveInt(options.maxChargePerCall, 'maxChargePerCall', 0, Number.MAX_SAFE_INTEGER);
  }

  const tools = options.tools === undefined ? [] : assertUniqueIdList(options.tools, 'tools', 32);
  const worldbooks = options.worldbooks === undefined ? [] : assertUniqueIdList(options.worldbooks, 'worldbooks', 64);
  const include = normalizeInclude(options.include, id);
  const model = normalizeModel(options.model);
  const input = normalizeInput(options.input);

  const declarationPath = assertRelativeContextFile(
    options.declarationPath ?? `contexts/${id}.json`,
    'declarationPath',
    { expectedExact: `contexts/${id}.json` },
  );
  const presetPath = assertRelativeContextFile(
    options.presetPath ?? `contexts/${id}.preset.json`,
    'presetPath',
    { requirePresetSuffix: true },
  );
  if (presetPath === declarationPath) {
    fail('presetPath must not equal declarationPath');
  }

  if (options.rules !== undefined && options.rules !== null && typeof options.rules !== 'string') {
    fail('rules must be a string');
  }
  if (options.persona !== undefined && options.persona !== null && typeof options.persona !== 'string') {
    fail('persona must be a string');
  }
  const rules = options.rules == null ? '' : options.rules;
  const persona = options.persona == null ? '' : options.persona;

  const declaration = {
    id,
    name,
    preset: presetPath,
    visible,
    voice,
    history,
    assembly,
    playerLore,
    playerPersona,
    thinking,
    stream,
    ...(tools.length > 0 ? { tools } : {}),
    ...(worldbooks.length > 0 ? { worldbooks } : {}),
    ...(include && include.length > 0 ? { include } : {}),
    ...(model ? { model } : {}),
    input,
    contextBudget,
    maxOutputTokens,
    ...(maxChargePerCall !== undefined ? { maxChargePerCall } : {}),
  };

  const preset = options.preset !== undefined
    ? cloneSafeJson(options.preset, 'preset')
    : buildPresetSkeleton({
        template: spec.id,
        rules,
        persona,
        tools,
        outputConstraints: options.outputConstraints,
        locale: options.locale,
        voiceSlot: options.voiceSlot ?? false,
        sampleText: name,
      });

  const warnings = lintContext({ declaration, preset, rules, persona });

  const files = {
    [declarationPath]: JSON.stringify(declaration, null, 2) + '\n',
    [presetPath]: JSON.stringify(preset, null, 2) + '\n',
  };

  return {
    id,
    template: spec.id,
    declarationPath,
    presetPath,
    declaration,
    preset,
    files,
    warnings,
  };
}

/**
 * Generates multiple sub-contexts in one call, rejecting duplicate IDs or file paths.
 */
export function createContexts(items) {
  if (!Array.isArray(items) || items.length === 0) {
    fail('createContexts requires a non-empty array of context options');
  }
  if (items.length > 32) {
    fail('a card can declare at most 32 contexts');
  }
  const seenIds = new Set();
  const files = {};
  const contexts = [];
  const warnings = [];

  for (const item of items) {
    const res = createContext(item);
    if (seenIds.has(res.id)) {
      fail(`duplicate context id "${res.id}"`);
    }
    seenIds.add(res.id);
    for (const [filePath, content] of Object.entries(res.files)) {
      if (Object.prototype.hasOwnProperty.call(files, filePath)) {
        fail(`duplicate output path "${filePath}"`);
      }
      files[filePath] = content;
    }
    contexts.push(res);
    for (const w of res.warnings) {
      warnings.push({ contextId: res.id, ...w });
    }
  }

  return { contexts, files, warnings };
}

/**
 * Summarizes generated context files for build scripts or CLI output.
 */
export function formatContextBundle(result) {
  if (!result || typeof result !== 'object') fail('formatContextBundle requires a createContext or createContexts result');
  const contexts = Array.isArray(result.contexts) ? result.contexts : [result];
  return {
    files: { ...(result.files || {}) },
    summary: contexts.map((c) => ({
      id: c.id,
      template: c.template,
      voice: c.declaration.voice,
      history: c.declaration.history,
      thinking: c.declaration.thinking,
      maxOutputTokens: c.declaration.maxOutputTokens,
      warningCount: c.warnings.length,
    })),
  };
}
