// The published module: Three.js r187 and the adapter in one ES module, so a card
// loads it with a single import() and no import map.
export * as THREE from 'three';
export { createThreeAdapter } from './adapter.mjs';
