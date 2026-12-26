export async function start({ manifest, sdk, root = globalThis.document }) {
  const url = key => {
    const value = manifest.assets[key]?.url;
    if (!value) throw new Error('asset_missing');
    return new URL(value, globalThis.location?.origin).href;
  };
  const entry = name => Object.keys(manifest.assets).find(key =>
    key.startsWith('components/' + name + '@') && key.endsWith('/dist/index.mjs'));
  const { createGame } = await import(url(entry('official/game-core')));
  const { createUnityAdapter } = await import(url(entry('community/engine-unity')));
  const { default: definition, controls } = await import(url('game/definition.mjs'));
  const game = createGame(definition, sdk, { assetManifest: manifest });
  const adapter = createUnityAdapter({ sdk, options: {
    tapOnly: !controls, controls, companyName: 'Five Stars', productName: 'Five Stars', productVersion: '0.2.0',
  }, files: {
    loader: 'stars/Stars.loader.js', data: 'stars/Stars.data',
    framework: 'stars/Stars.framework.js', wasm: 'stars/Stars.wasm',
  } });
  let generation = 0;
  let disposed = false;
  let initialized;
  function leave() {
    generation++;
  }
  sdk.on?.('stage:close', leave);
  sdk.on?.('dispose', () => {
    disposed = true;
    leave();
    root?.removeEventListener('click', reopen);
  });
  async function play() {
    if (disposed) return;
    const ticket = ++generation;
    sdk.stage.open('full');
    try {
      initialized ??= game.save.restore().then(found => {
        if (!found && !disposed) return game.save.startNew();
      });
      await initialized;
      if (generation !== ticket) return;
      await adapter.mount(sdk.stage.el(), game);
    } catch (error) {
      if (generation !== ticket) return;
      initialized = null;
      sdk.stage.close?.();
      leave();
      throw error;
    }
  }
  // The greeting can mount after this script or be re-rendered after a turn.
  function reopen(event) {
    if (event.target?.closest?.('#five-stars-open, #beacon-run-open') && !sdk.stage.visible?.()) return play();
  }
  root?.addEventListener('click', reopen);
  await play();
  return adapter;
}
