# Phaser 4 adapter

Load Phaser and the adapter from the card's asset manifest, then mount on the stage:

    const Phaser = (await import(game.assets.url('engine/phaser'))).default;
    const { createPhaserAdapter } = await import(game.assets.url('engine/adapter'));
    sdk.stage.open('full');
    const adapter = createPhaserAdapter({ Phaser, sdk, scene });
    await adapter.mount(sdk.stage.el(), game);

- Build scene objects only from game.state. Turn taps and collisions into
  ctx.dispatch(name, args); never change state in the scene.
- onEvents receives the events of one command; rebuild runs after a restore
  (load, rewind, conversation switch). Redraw everything there.
- Queue assets with ctx.load(key) in preload. Keys come from the card's asset
  manifest, so the same scene works with library and GitHub hosting.
- Call adapter.resize() after changing the layout and before enabling input for
  a new turn, for example when a hidden view comes back. It sizes the canvas to the
  container right away, within your scale.min/max; ResizeObserver and Phaser's own
  check handle later changes. Do not call phaser.scale.refresh() yourself.
- The adapter pauses when the page is hidden, unlocks audio on the first tap,
  and unmounts on stage:close and dispose. Call adapter.setMuted for a mute toggle.
- dist/templates/harbor.mjs is a playable template: it exports harborScene and
  the harbor game definition in one module.
- Local preview: run `hearthroom game preview <card-dir>` to render the Phaser
  stage locally with a synthetic SDK (zero credits), save phone (`390x844`) and
  desktop (`1440x900`) screenshots, and list console errors (`--serve` keeps an
  interactive URL open).
