# Three.js 3D scene engine

This component (`community/engine-three`) lets you build full-page 3D scenes with Three.js, the standard 3D graphics library for the web. `community/game-core` owns scores, rules, and saves; Three.js builds geometry and textured meshes from state and turns clicks into commands. Renderer, camera, raycast picking, and GPU cleanup are managed for you, including automatic recovery if the browser loses its WebGL context.

`dist/index.mjs` bundles Three.js r187 and the lifecycle wrapper into a single module. The package also includes a playable harbor scene (`dist/templates/harbor.mjs`, exporting `harborScene` and the harbor definition; see `community/template-harbor`).

**When to use it**: Best for 3D boards, maps, and compact scenes built from geometry and image textures with a camera you control. Use `community/engine-phaser` for 2D games. External 3D model files are not supported yet; use 2D sprites or textured planes if you need character models.

![3D harbor example scene rendered with community/engine-three.](media/harbor-3d.webp)

*3D harbor example scene rendered with `community/engine-three`.*

## Install

```sh
hearthroom component add community/engine-three --dir my-game
hearthroom media manifest my-game
```

This also installs `community/game-core`. Files land under `assets/components/community/engine-three@<version>/`. Give `dist/index.mjs` a short key (such as `engine/three`) in your asset manifest so future upgrades require no code changes.

## Minimal example

```js
const { THREE, createThreeAdapter } = await import(url('engine/three'));

const scene = {
  async create(ctx) {
    ctx.camera.position.set(0, 8, 8);
    ctx.camera.lookAt(0, 0, 0);
    ctx.scene.add(new THREE.HemisphereLight(0xffffff, 0x335577, 2));
    const map = await ctx.texture('crate');            // key from your asset manifest
    if (!ctx.active()) return;                         // player left while loading
    ctx.box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ map }));
    ctx.scene.add(ctx.box);
  },
  pick(ctx, hits) { if (hits.length) ctx.dispatch('open', {}); },
  onEvents(ctx, events) { for (const e of events) if (e.type === 'box:opened') ctx.box.rotation.y += 1; },
};

sdk.stage.open('full');
const adapter = createThreeAdapter({ THREE, sdk, scene });
await adapter.mount(sdk.stage.el(), game);
```

`url(key)` resolves URLs from your card's asset manifest, and `game` comes from `createGame` in `community/game-core`.

## API

### `createThreeAdapter(options)`

Creates a Three.js scene controller bound to your scene callbacks and environment SDK.

| Parameter | Required | Description |
|---|---|---|
| `THREE` | Yes | The Three.js object imported from `engine/three` |
| `sdk` | Yes | The SDK provided by the game environment |
| `scene` | Yes | Your scene lifecycle object (see below) |
| `options` | No | `options.renderer` is forwarded to `WebGLRenderer`; `options.fov` sets camera field of view (default `50`) |

### `scene` callbacks

| Callback | When it runs |
|---|---|
| `create(ctx)` | Required. Builds the 3D scene from `ctx.game.state` |
| `update(ctx, dt)` | Every frame; `dt` is seconds since last frame, capped at `0.1` |
| `onEvents(ctx, events)` | Receives events emitted by a command |
| `rebuild(ctx, state)` | Runs after load, rewind, or chat switch; if omitted, the scene clears and calls `create` again |
| `pick(ctx, hits, event)` | Runs on click with raycast hits under the pointer; dispatch moves here |
| `key(ctx, event)` | Runs on key press while the canvas has focus |
| `resize(ctx, width, height)` | Runs when the viewport size changes (CSS pixels) |
| `dispose(ctx)` | Runs before teardown so you can free your own resources |

`ctx` exposes `THREE`, `scene`, `camera`, `renderer`, `game`, `adapter`, `dispatch(name, args)`, `url(key)`, `texture(key)` (loads each image texture once), `audio(key)` (decodes audio preloaded by the core), and `active()` (returns `false` once the mount has ended).

### Returned object

| Method | Description |
|---|---|
| `mount(el, game)` | Starts Three.js inside container element `el` |
| `unmount()` | Stops Three.js and frees GPU resources |
| `pause()`, `resume()` | Pauses or resumes rendering and audio |
| `resize()` | Immediately fits the canvas to the container |
| `setMuted(on)` | Toggles mute |

## FAQ

**Can I mutate `game.state` directly inside the scene?**
No. Send moves through `ctx.dispatch(name, args)` so replays match what players saw on screen.

**What if the player leaves while a texture is still loading?**
Check `if (!ctx.active()) return;` after any `await` before touching the scene so you don't mutate a disposed instance.

**What are the performance limits on mobile?**
The drawing buffer is capped at 2.4 million pixels and a device pixel ratio of 2. Keep mobile scenes light; the harbor example stays within 24 draw calls and 20,000 triangles.

**Are GPU resources freed automatically on exit or WebGL context loss?**
Yes. Rendering pauses when the page hides or WebGL context is lost, and rebuilds once the context returns. On `stage:close` and `dispose`, geometries, materials, textures, and the renderer are disposed automatically.

**Why didn't cleanup run when my custom button closed the game?**
Calling `sdk.stage.close()` directly does not emit `stage:close`. Use the close button from `community/game-barrier` so cleanup runs properly, and call `adapter.resize()` whenever your layout changes.
