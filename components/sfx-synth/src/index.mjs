// official/sfx-synth: procedural Web Audio SFX synthesizer with 32 curated presets
// and deterministic bilingual (zh-Hant / zh-Hans / en) prompt-to-patch mapping.

export { createSfxSynth } from './engine.mjs';
export { PRESET_NAMES } from './presets.mjs';
export { preset, describe, mutate } from './describe.mjs';
