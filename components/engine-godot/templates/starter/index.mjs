// Starter launcher module for Godot 4.3+ single-threaded Web games.
// Pairs official/game-core with official/engine-godot inside the sandbox stage.

import { createGodotAdapter } from '../../src/adapter.mjs';
import { starterGameDef } from './game-def.mjs';

export { starterGameDef };

export const defaultGodotFiles = {
  loader: 'godot/game.js',
  wasm: 'godot/game.wasm',
  pck: 'godot/game.pck',
  worklet: 'godot/game.audio.worklet.js',
  positionWorklet: 'godot/game.audio.position.worklet.js',
};

export async function mountGodotStarter({ sdk, game, files, options = {}, returnEntry = true }) {
  const manifestAssets = typeof game?.assets?.manifest === 'function' ? game.assets.manifest()?.assets ?? {} : {};
  const resolvedFiles = files ?? {
    loader: defaultGodotFiles.loader,
    wasm: defaultGodotFiles.wasm,
    pck: defaultGodotFiles.pck,
    ...(manifestAssets[defaultGodotFiles.worklet] ? { worklet: defaultGodotFiles.worklet } : {}),
    ...(manifestAssets[defaultGodotFiles.positionWorklet] ? { positionWorklet: defaultGodotFiles.positionWorklet } : {}),
  };
  sdk.stage.open('full');
  if (options.skipInitialRestore !== true && typeof game?.save?.restore === 'function') {
    await game.save.restore();
  }
  const adapter = createGodotAdapter({ sdk, files: resolvedFiles, options, returnEntry });
  await adapter.mount(sdk.stage.el(), game);
  return adapter;
}
