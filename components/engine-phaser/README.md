# Phaser 2D game engine

This component (`community/engine-phaser`) lets you draw full-page 2D visuals with Phaser, a widely used 2D web game engine. `community/game-core` owns scores, rules, and saves; Phaser renders the current state and turns taps or clicks into commands. Resizing, pausing in the background, unlocking mobile audio on first tap, and tearing down on exit are all handled for you.

The package bundles Phaser 4.3.0, the lifecycle wrapper, and a playable harbor scene (`dist/templates/harbor.mjs`, exporting `harborScene` and the harbor definition; see `community/template-harbor`).

**When to use it**: Choose this for 2D games with sprites, tile maps, lightweight physics, or tween animations. For 3D scenes, use `community/engine-three`. If your card only needs buttons, text, or HTML cards, skip both engines and write plain HTML.

![2D harbor example scene rendered with community/engine-phaser.](media/harbor-2d.webp)

*2D harbor example scene rendered with `community/engine-phaser`.*

## Install

```sh
hearthroom component add community/engine-phaser --dir my-game
hearthroom media manifest my-game
```

This also installs `community/game-core`. Files land under `assets/components/community/engine-phaser@<version>/`. Give the two main entry files short manifest keys (such as `engine/phaser` for `dist/phaser.esm.min.js` and `engine/adapter` for `dist/index.mjs`) so future component upgrades do not require code changes.

## Minimal example

```js
const Phaser = (await import(url('engine/phaser'))).default;
const { createPhaserAdapter } = await import(url('engine/adapter'));

const scene = {
  preload(ctx) { ctx.load('boat'); },              // key from your asset manifest
  create(ctx) {
    const { boat } = ctx.game.state;
    ctx.sprite = ctx.scene.add.image(boat.x * 64, boat.y * 64, 'boat');
    ctx.scene.input.on('pointerdown', (p) => ctx.dispatch('move', { x: p.x, y: p.y }));
  },
  onEvents(ctx, events) {
    for (const e of events) if (e.type === 'boat:moved') ctx.sprite.setPosition(e.x * 64, e.y * 64);
  },
};

sdk.stage.open('full');
const adapter = createPhaserAdapter({ Phaser, sdk, scene });
await adapter.mount(sdk.stage.el(), game);
```

`url(key)` resolves URLs from your card's asset manifest, and `game` comes from `createGame` in `community/game-core`.

## API

### `createPhaserAdapter(options)`

Creates a Phaser display controller bound to your scene callbacks and environment SDK.

| Parameter | Required | Description |
|---|---|---|
| `Phaser` | Yes | The Phaser 4 module imported from `engine/phaser` |
| `sdk` | Yes | The SDK provided by the game environment |
| `scene` | Yes | Your scene lifecycle object (see below) |
| `config` | No | Extra Phaser config such as `backgroundColor`, `scale.min`, or `scale.max`. Scaling always fits the container and images load with CORS |

### `scene` callbacks

| Callback | When it runs |
|---|---|
| `create(ctx)` | Required. Builds visual objects from `ctx.game.state` |
| `preload(ctx)` | Before `create`; queue assets with `ctx.load(key)` |
| `update(ctx, time, delta)` | Every frame while not paused |
| `onEvents(ctx, events)` | Receives events emitted by a command |
| `rebuild(ctx, state)` | Runs after load, rewind, or chat switch; if omitted, the scene resets and calls `create` again |
| `snapshotTransient(ctx)`, `restoreTransient(ctx, data)` | Preserves visual-only effects across remounts |

`ctx` exposes `scene` (the Phaser scene), `Phaser`, `game`, `adapter`, `dispatch(name, args)` to send player moves, `url(key)`, and `load(key, kind?)` to load images, audio, or JSON from the asset manifest.

### Returned object

| Method | Description |
|---|---|
| `mount(el, game)` | Starts Phaser inside container element `el` |
| `unmount()` | Stops Phaser and cleans up resources |
| `pause()`, `resume()` | Pauses or resumes the loop and audio |
| `resize()` | Immediately fits the canvas to the container |
| `setMuted(on)` | Toggles mute |

## FAQ

**Can I mutate `game.state` directly inside the scene?**
No. Send moves through `ctx.dispatch(name, args)` so replays match what players saw on screen.

**How should I resize the canvas after a layout change?**
Call `adapter.resize()` before enabling input for the next turn. Do not call Phaser's `scale.refresh()` directly.

**Do I need to handle background pause, audio unlock, and teardown myself?**
No. The wrapper pauses when the page hides, unlocks audio on the first tap, and tears down on `stage:close` and `dispose`.

**Why didn't Phaser clean up when my custom button closed the game?**
Calling `sdk.stage.close()` directly does not emit `stage:close`. Use the close button from `community/game-barrier` so cleanup runs automatically.

**Why load scripts and images through the asset manifest?**
Using the manifest keeps the same card working whether assets are hosted in the site library or on GitHub.
