// official/adaptive-music: music written bar by bar from score data, played by a
// wasm synthesizer in an AudioWorklet, with a plain Web Audio fallback. The card
// passes the asset URLs of dist/adaptive_synth.wasm and dist/synth-worklet.js.
export { SoundEngine, defaults } from './runtime.mjs';
export { Conductor, INST } from './conductor.mjs';
export { MODES } from './theory.mjs';
