// Shared constants, template specifications, and warning codes for official/context-kit.
// Pure ES2022, zero DOM, zero network, zero Node-only imports.

export const CONTEXT_KIT_VERSION = '1.0.3';
export const PRESET_SCHEMA_VERSION = 'hearthroom.st-preset.v1';

export const VOICE_SLOT_MACRO = '{{voiceSlot}}';
export const WRITING_STYLE_SLOT_MACRO = '{{writingStyleSlot}}';

export const VALID_VOICES = Object.freeze(['dialogue', 'narrative', 'none']);
export const VALID_HISTORIES = Object.freeze(['none', 'append', 'window']);
export const VALID_THINKING = Object.freeze(['default', 'off']);
export const VALID_PLAYER_PERSONA = Object.freeze(['include', 'omit']);
export const VALID_PLAYER_LORE = Object.freeze(['deny', 'allow']);
export const VALID_ASSEMBLIES = Object.freeze(['platform', 'client']);
export const VALID_VOICE_SLOT_POSITIONS = Object.freeze(['before-rules', 'after-rules', 'after-persona', 'end']);

export const TEMPLATE_IDS = Object.freeze([
  'seat-speaker',
  'npc-chat',
  'judge',
  'narrator',
  'compute',
]);

// Macros allowed in static prefix prompts (before chatHistory) by Hearthroom server preset compiler.
// Note: {{voiceSlot}} is paired with the platform sub-context voice release.
export const PREFIX_ALLOWED_MACROS = Object.freeze([
  'char',
  'user',
  'voiceSlot',
  'preferredReplyLanguage',
  'preferredReplyLanguageName',
]);

// Macros recognized only in post-history blocks (e.g. input or response slots).
export const SUFFIX_ONLY_MACROS = Object.freeze([
  'lastUserMessage',
  'toolReplySlot',
  'ruleSlot',
  'writingStyleSlot',
  'perspectiveSlot',
  'lengthSlot',
  'turnInputInstructionSlot',
]);

// All macros recognized by server preset compiler (plus {{voiceSlot}} for sub-context voice placement).
export const KNOWN_PRESET_MACROS = Object.freeze([
  ...PREFIX_ALLOWED_MACROS,
  ...SUFFIX_ONLY_MACROS,
]);

export const WARNING_CODES = Object.freeze({
  THINKING_BUDGET_RISK: 'thinking-budget-risk',
  HARDCODED_SEAT_ADDRESS: 'hardcoded-seat-address',
  WRITING_STYLE_SLOT_CONFLICT: 'writing-style-slot-conflict',
  APPEND_BUDGET_LOW: 'append-budget-low',
  VOICE_SLOT_WITH_NONE: 'voice-slot-with-none',
  UNKNOWN_PRESET_MACRO: 'unknown-preset-macro',
  COOLING_ANALYSIS_PHRASE: 'cooling-analysis-phrase',
  DYNAMIC_STATE_IN_STATIC_PROMPT: 'dynamic-state-in-static-prompt',
});

export const TEMPLATES = Object.freeze({
  'seat-speaker': Object.freeze({
    id: 'seat-speaker',
    voice: 'dialogue',
    history: 'none',
    thinking: 'off',
    stream: false,
    playerPersona: 'omit',
    playerLore: 'deny',
    assembly: 'platform',
    visible: false,
    contextBudget: 8000,
    maxOutputTokens: 240,
    recommendedMaxOutputTokens: Object.freeze([160, 320]),
    summary: 'Stateless tabletop AI seat (werewolf, roulette trash talk, multi-seat turn speech).',
  }),
  'npc-chat': Object.freeze({
    id: 'npc-chat',
    voice: 'dialogue',
    history: 'append',
    thinking: 'off',
    stream: true,
    playerPersona: 'include',
    playerLore: 'deny',
    assembly: 'platform',
    visible: true,
    contextBudget: 16000,
    maxOutputTokens: 360,
    recommendedMaxOutputTokens: Object.freeze([240, 512]),
    summary: 'Multi-turn 1-on-1 NPC with memory (shopkeeper, companion, interrogation suspect).',
  }),
  judge: Object.freeze({
    id: 'judge',
    voice: 'dialogue',
    history: 'none',
    thinking: 'off',
    stream: false,
    playerPersona: 'omit',
    playerLore: 'deny',
    assembly: 'platform',
    visible: false,
    contextBudget: 8000,
    maxOutputTokens: 320,
    recommendedMaxOutputTokens: Object.freeze([240, 400]),
    summary: 'AI judge or host delivering structured verdicts and spoken commentary.',
  }),
  narrator: Object.freeze({
    id: 'narrator',
    voice: 'narrative',
    history: 'none',
    thinking: 'off',
    stream: true,
    playerPersona: 'include',
    playerLore: 'deny',
    assembly: 'platform',
    visible: true,
    contextBudget: 12000,
    maxOutputTokens: 900,
    recommendedMaxOutputTokens: Object.freeze([600, 1500]),
    summary: 'ADV/TRPG narrator, live caster, or scene transition storyteller.',
  }),
  compute: Object.freeze({
    id: 'compute',
    voice: 'none',
    history: 'none',
    thinking: 'off',
    stream: false,
    playerPersona: 'omit',
    playerLore: 'deny',
    assembly: 'platform',
    visible: false,
    contextBudget: 8000,
    maxOutputTokens: 256,
    recommendedMaxOutputTokens: Object.freeze([128, 512]),
    summary: 'Pure JSON settlement, numeric check, state machine, or tool router with zero voice tokens.',
  }),
});
