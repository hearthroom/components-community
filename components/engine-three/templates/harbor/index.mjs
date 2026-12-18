// Published template entry: the harbor scene and the game definition in one module,
// so a card loads the template with a single import() and no relative imports.
export { harborScene } from './scene.mjs';
export { harbor, SIZE, DOCK, GOAL, crateCells } from '../../../template-harbor/src/harbor.mjs';
