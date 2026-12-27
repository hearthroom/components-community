# Three.js adapter

dist/index.mjs is one ES module with Three.js r187 and the adapter. Load it from
the card's asset manifest and mount on the stage:

    const { THREE, createThreeAdapter } = await import(game.assets.url('engine/three'));
    sdk.stage.open('full');
    const adapter = createThreeAdapter({ THREE, sdk, scene });
    await adapter.mount(sdk.stage.el(), game);

- Use WebGLRenderer, geometry and image textures. Load textures with
  TextureLoader and use ctx.audio(key) to decode the core's preloaded
  audioBytes. The adapter releases compressed bytes after decoding and keeps
  the decoded buffer for this mount. Decode failures warn and reject ctx.audio.
  Only older cores without audioBytes use AudioLoader. Get all
  URLs from game.assets.url.
- Call adapter.resize() after changing the viewport layout and before enabling
  input for a new turn. It synchronizes the buffer and camera immediately.
  ResizeObserver handles later changes.
- Build meshes from game.state. Turn pointer picks into ctx.dispatch(name, args).
- onEvents receives the events of one command; rebuild runs after a restore
  (load, rewind, conversation switch). Redraw everything there.
- The adapter pauses on a hidden page and on webglcontextlost, rebuilds after the
  context returns, and disposes geometry, materials, textures and the renderer
  on stage:close and dispose.
- After the player's back button closes the stage, the adapter shows a "Back to game" button
  above the composer; pressing it opens the stage and mounts the scene again from game.state.
  Nothing to write for it. It stays away when the card creates a community/game-barrier, after a
  conversation switch, and when the card calls adapter.unmount() itself. A card with its own way
  back passes `returnEntry: false`. sdk.stage.close() from the card shows no button.
  When updating a card from 1.0 that has its own way back, add `returnEntry: false`, or players
  see two. The button only mounts the scene again: code after `await adapter.mount()` does not
  run a second time, so anything needed on every entry belongs in scene.create.
- dist/templates/harbor.mjs is a playable template: it exports harborScene and
  the harbor game definition in one module.

## Harbor controls and budget

Use the shared cards/harbor launcher. It owns the HUD and opens the full stage.
Tap an adjacent cell to sail one step. Follow the gold ring home and tap the
boat again to sell. With the canvas focused, use arrow keys and Enter or Space.
The camera keeps north up and leaves room for the shared status and prompt.
The scene reads the restored board on every rebuild. It keeps cosmetic motion
out of saves and honours reduced motion.

The renderer caps the drawing buffer at 2.4 million pixels and DPR 2. Keep
the scene below 24 draw calls and 20,000 triangles with six crates. Static
details share a vertex-colour mesh. Check renderer.info.render after a frame.
The adapter has optional resize(ctx, width, height), key(ctx, event) and
dispose(ctx) hooks. Check ctx.active() after asynchronous loads. The template
starts in solid colours. Give water, crate and pickup sound separate manifest
groups so each can load independently. A failed preload leaves its entire group
on the fallback. The first touch release can unlock audio without another move.

## Local preview

Run `hearthroom game preview <card-dir>` to render the 3D stage locally with a
synthetic SDK (zero credits), save phone (`390x844`) and desktop (`1440x900`)
screenshots, and list console errors (`--serve` keeps an interactive URL open).
