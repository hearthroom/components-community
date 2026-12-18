// Static lint checks and safety assertions for sub-context declarations and presets.

import {
  KNOWN_PRESET_MACROS,
  PREFIX_ALLOWED_MACROS,
  VOICE_SLOT_MACRO,
  WARNING_CODES,
  WRITING_STYLE_SLOT_MACRO,
} from './constants.mjs';

const KNOWN_MACRO_SET = new Set(KNOWN_PRESET_MACROS);
const PREFIX_MACRO_SET = new Set(PREFIX_ALLOWED_MACROS);

// Hardcoded English seat/player address patterns (e.g., "Seat 1", "Seat 12", "seat 1", "Player 10", "Player A").
// Carefully excludes normal prose ("Seats take turns", "Seat a player") and internal snake_case IDs ("seat_1").
const HARDCODED_ADDRESS_RE = /\b(?:(?:[Ss]eat|[Pp]layer)\s*\d+|(?:Seat|Player)\s+[A-Z]|calling\s+seats\s+Seat)\b/;

// Cooling/analytical instructions that clash with voice: "dialogue".
const COOLING_PHRASE_RE = /(?:客觀冷靜|客观冷静|請客觀|请客观|克制地分析|冷靜地分析|冷静地分析|理性客觀地|理性客观地|客觀中立|客观中立|\b(?:objectively\s+and\s+calmly|calmly\s+and\s+objectively|logically\s+and\s+objectively|in\s+an\s+objective,?\s+analytical\s+tone)\b)/i;

// JavaScript template interpolation accidentally embedded in static system prompts.
const DYNAMIC_INTERPOLATION_RE = /\$\{[A-Za-z_$][A-Za-z0-9_$.[\]]*\}/;

const MACRO_RE = /\{\{([^{}]+)\}\}/g;

function isStaticHelperMacro(rawName) {
  if (rawName === 'trim') return true;
  // Server normalizeStaticMacros accepts {{// comment}} (not empty {{//}} or {{///...}}).
  if (rawName.startsWith('//') && !rawName.startsWith('///') && rawName.slice(2).trim().length > 0) {
    return true;
  }
  return false;
}

function buildOrderPositions(preset) {
  const promptOrders = preset.st && Array.isArray(preset.st.prompt_order) ? preset.st.prompt_order : [];
  if (promptOrders.length === 0) return null;
  const profileId = preset.selection && typeof preset.selection.profileId === 'number'
    ? preset.selection.profileId
    : null;
  const selected = (profileId !== null
    ? promptOrders.find((p) => p && typeof p === 'object' && p.character_id === profileId && Array.isArray(p.order))
    : null) || promptOrders.find((p) => p && typeof p === 'object' && Array.isArray(p.order));
  if (!selected) return null;
  const positions = new Map();
  let seenHistory = false;
  for (const item of selected.order) {
    if (!item || typeof item !== 'object' || item.enabled === false) continue;
    const id = item.identifier;
    if (typeof id !== 'string') continue;
    if (id === 'chatHistory') {
      seenHistory = true;
      continue;
    }
    positions.set(id, seenHistory ? 'suffix' : 'prefix');
  }
  return positions.size > 0 ? positions : null;
}

function extractPromptBlocks(preset) {
  if (!preset || typeof preset !== 'object') return [];
  const prompts = preset.st && Array.isArray(preset.st.prompts) ? preset.st.prompts : [];
  const orderPositions = buildOrderPositions(preset);
  const out = [];
  let seenHistory = false;
  for (const entry of prompts) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.marker) {
      if (entry.identifier === 'chatHistory') seenHistory = true;
      continue;
    }
    if (typeof entry.content === 'string') {
      const id = entry.identifier || 'prompt';
      if (orderPositions && !orderPositions.has(id)) continue;
      out.push({
        identifier: id,
        role: entry.role || '',
        content: entry.content,
        position: orderPositions ? orderPositions.get(id) : (seenHistory ? 'suffix' : 'prefix'),
      });
    }
  }
  return out;
}

/**
 * Runs static best-practice and safety checks on a context declaration + preset pair.
 * Accepts either the return value of `createContext()` or a `{ declaration, preset, rules?, persona? }` object.
 */
export function lintContext(target) {
  if (!target || typeof target !== 'object') {
    throw new TypeError('context-kit: lintContext requires a context result or { declaration, preset } object');
  }
  const declaration = target.declaration && typeof target.declaration === 'object' ? target.declaration : target;
  const preset = target.preset && typeof target.preset === 'object' ? target.preset : null;
  const warnings = [];
  const push = (code, severity, field, message) => {
    warnings.push({ code, severity, field, message });
  };

  // 1. Core check: maxOutputTokens <= 300 with thinking !== "off"
  const maxOut = declaration.maxOutputTokens;
  const thinking = declaration.thinking ?? 'default';
  if (typeof maxOut === 'number' && maxOut <= 300 && thinking !== 'off') {
    push(
      WARNING_CODES.THINKING_BUDGET_RISK,
      'warn',
      'thinking',
      `maxOutputTokens=${maxOut} with thinking="${thinking}" can let reasoning consume the entire output cap and truncate tool JSON; set thinking: "off" or raise maxOutputTokens above 300.`,
    );
  }

  // Gather texts from preset prompts and any raw rules/persona passed in.
  const promptBlocks = extractPromptBlocks(preset);
  const allTexts = promptBlocks.map((b) => ({ field: `preset.${b.identifier}`, text: b.content, position: b.position }));
  if (typeof target.rules === 'string' && target.rules.trim()) {
    allTexts.push({ field: 'rules', text: target.rules, position: 'prefix' });
  }
  if (typeof target.persona === 'string' && target.persona.trim()) {
    allTexts.push({ field: 'persona', text: target.persona, position: 'prefix' });
  }

  // 2. Core check: hardcoded English seat/player addresses (Seat 1, Player A, ...)
  for (const item of allTexts) {
    const match = HARDCODED_ADDRESS_RE.exec(item.text);
    if (match) {
      push(
        WARNING_CODES.HARDCODED_SEAT_ADDRESS,
        'warn',
        item.field,
        `Found hardcoded English seat/player address "${match[0]}". Ask the model to address seats naturally in the active language so non-English dialogue does not leak raw labels.`,
      );
      break;
    }
  }

  // 3. Core check: {{writingStyleSlot}} inside sub-context preset + strict macro placement
  let hasWritingStyleSlot = false;
  let hasVoiceSlot = false;
  const unknownMacros = new Set();
  const misplacedPrefixMacros = new Set();

  for (const item of allTexts) {
    if (item.text.includes(WRITING_STYLE_SLOT_MACRO)) hasWritingStyleSlot = true;
    if (item.text.includes(VOICE_SLOT_MACRO)) hasVoiceSlot = true;
    MACRO_RE.lastIndex = 0;
    let m;
    while ((m = MACRO_RE.exec(item.text)) !== null) {
      const name = m[1];
      if (isStaticHelperMacro(name)) continue;
      if (!KNOWN_MACRO_SET.has(name)) {
        unknownMacros.add(name);
      } else if (item.position === 'prefix' && !PREFIX_MACRO_SET.has(name) && name !== 'writingStyleSlot') {
        misplacedPrefixMacros.add(name);
      }
    }
  }

  if (hasWritingStyleSlot) {
    push(
      WARNING_CODES.WRITING_STYLE_SLOT_CONFLICT,
      'warn',
      'preset',
      'Sub-context preset contains {{writingStyleSlot}}, which triggers main-chat response slots and skips sub-context voice injection. Remove it and rely on declaration.voice (or place {{voiceSlot}} for custom positioning).',
    );
  }

  // 4. Extra check: voice: "none" with explicit {{voiceSlot}}
  const effectiveVoice = declaration.voice ?? 'dialogue';
  if (hasVoiceSlot && effectiveVoice === 'none') {
    push(
      WARNING_CODES.VOICE_SLOT_WITH_NONE,
      'warn',
      'preset',
      'Preset places {{voiceSlot}} while declaration.voice is "none"; the slot will expand to empty text.',
    );
  }

  // 5. Extra check: history: "append" with tight contextBudget (< 8000)
  if (declaration.history === 'append' && typeof declaration.contextBudget === 'number' && declaration.contextBudget < 8000) {
    push(
      WARNING_CODES.APPEND_BUDGET_LOW,
      'warn',
      'contextBudget',
      `history: "append" with contextBudget=${declaration.contextBudget} leaves little room for multi-turn history; use >= 8000 or switch to history: "none" with compact turn input.`,
    );
  }

  // 6. Extra check: unknown or misplaced {{...}} macros rejected by server preset compiler
  if (unknownMacros.size > 0 || misplacedPrefixMacros.size > 0) {
    const bad = [...unknownMacros, ...misplacedPrefixMacros].sort().map((n) => `{{${n}}}`).join(', ');
    push(
      WARNING_CODES.UNKNOWN_PRESET_MACRO,
      'error',
      'preset',
      `Unsupported or misplaced preset macro(s) ${bad} will be rejected by the server preset compiler. Pass per-turn dynamic values via context input instead of embedding macros in the static prefix.`,
    );
  }

  // 7. Extra check: cooling / analytical wording clashing with voice: "dialogue"
  if (effectiveVoice === 'dialogue') {
    for (const item of allTexts) {
      const match = COOLING_PHRASE_RE.exec(item.text);
      if (match) {
        push(
          WARNING_CODES.COOLING_ANALYSIS_PHRASE,
          'warn',
          item.field,
          `Found analytical/cooling phrase "${match[0]}" in a dialogue-voice context. Describe character temperament instead so it does not fight natural spoken voice.`,
        );
        break;
      }
    }
  }

  // 8. Extra check: dynamic JS template interpolation inside static prefix breaks prefix cache
  for (const block of promptBlocks) {
    if (block.identifier === 'input') continue;
    const match = DYNAMIC_INTERPOLATION_RE.exec(block.content);
    if (match) {
      push(
        WARNING_CODES.DYNAMIC_STATE_IN_STATIC_PROMPT,
        'warn',
        `preset.${block.identifier}`,
        `Found dynamic template expression "${match[0]}" in static prefix. Keep per-turn values in input ({{lastUserMessage}}) to preserve prompt prefix caching.`,
      );
      break;
    }
  }

  return warnings;
}

/**
 * CI/test guard: throws if lintContext reports any error-severity issue (or any warning when failOnWarn is true).
 */
export function assertContextSafe(target, { failOnWarn = false } = {}) {
  const warnings = Array.isArray(target?.warnings) && target.declaration && target.preset
    ? target.warnings
    : lintContext(target);
  const failing = warnings.filter((w) => w.severity === 'error' || (failOnWarn && w.severity === 'warn'));
  if (failing.length > 0) {
    const summary = failing.map((w) => `[${w.code}] ${w.message}`).join('; ');
    throw new Error(`context-kit: unsafe context configuration: ${summary}`);
  }
  return true;
}
