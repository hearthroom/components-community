// Public entry point for official/context-kit.
// Pure ES2022, zero DOM, zero network, zero Node-only imports.

export {
  CONTEXT_KIT_VERSION,
  PRESET_SCHEMA_VERSION,
  VOICE_SLOT_MACRO,
  WRITING_STYLE_SLOT_MACRO,
  VALID_VOICES,
  VALID_HISTORIES,
  VALID_THINKING,
  VALID_PLAYER_PERSONA,
  VALID_PLAYER_LORE,
  VALID_ASSEMBLIES,
  VALID_VOICE_SLOT_POSITIONS,
  TEMPLATE_IDS,
  KNOWN_PRESET_MACROS,
  WARNING_CODES,
  TEMPLATES,
} from './constants.mjs';

export {
  createContext,
  createContexts,
  getTemplateSpec,
  listTemplates,
  formatContextBundle,
} from './create.mjs';

export {
  lintContext,
  assertContextSafe,
} from './lint.mjs';
