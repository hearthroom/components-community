# Godot 4 engine (`community/engine-godot`)

`dist/index.mjs` exports `createGodotAdapter`, `createGodotBridge`, `createGodotUrlRouter`, and `computeCanvasMetrics`.
It connects single-threaded Godot 4.3+ Web exports (GDScript, Compatibility Renderer) to `official/game-core` inside Hearthroom's sandbox stage.

## Usage

```js
const { createGodotAdapter } = await import(game.assets.url('engine/godot'));
sdk.stage.open('full');
const adapter = createGodotAdapter({
  sdk,
  files: {
    loader: 'godot/game.js',
    wasm: 'godot/game.wasm',
    pck: 'godot/game.pck',
    worklet: 'godot/game.audio.worklet.js',
    positionWorklet: 'godot/game.audio.position.worklet.js',
  },
  options: {
    onProgress: (loaded, total) => { /* render progress bar */ },
  },
});
await game.save.restore();
await adapter.mount(sdk.stage.el(), game);
```

## Rules for agents and authors

- **Single-threaded Web export only**: export from Godot 4.3+ with Thread Support disabled (`variant/thread_support=false`) and Compatibility Renderer (`gl_compatibility`). Multi-threaded exports require COOP/COEP and fail with `code: 'threads_unsupported'`. C# projects are not supported on Web.
- **Keep `.wasm` and `.pck` in card `assets/`**: this component does not bundle Godot's `.wasm` binary so each card matches its own Godot version. Both `library` and `github` hosting accept `.js`, `.wasm`, and `.pck` up to 100 MiB per file; prefer `github` hosting for large builds.
- **No quote barrier or cost estimates in canvas**: call `Hearthroom.run_turn(steps)` in GDScript. The bridge calls `game.turn.run(steps)` directly per the 2026-12-17 game P0 contract and never passes charge caps or estimates to Godot. Let the host stage control bar own model selection (`card.json` `model.prefer`) and actual usage history.
- **State and replay determinism**: route every state change through `Hearthroom.dispatch(cmd, args)` so Node `game test` and browser execution produce identical state hashes. Redraw scenes on `state_rebuilt` after load, rewind, or conversation switch.
- **Content protection boundary**: `window.__hearthroomGodot` is frozen and null-prototype, exposing only `game-core` public methods over JSON strings. It never exposes raw `sdk`, `window.parent`, `postMessage`, lorebooks, regex rules, or system prompts.
- **Safari / mobile guardrails**: the adapter caps canvas DPR at 2 and total drawing buffer pixels at 2,400,000, probes WebGL 2 on a detached canvas (`webgl2_unsupported`) without locking Godot's canvas attributes, routes `audio.worklet.js` and `audio.position.worklet.js` directly to their manifest HTTPS/same-origin URLs (compliant with `script-src`), pauses on `webglcontextlost`, and releases the WebGL context on `stage:close` and `dispose`. Enable ETC2/ASTC VRAM texture compression and set long music players to `PLAYBACK_TYPE_STREAM`.
- **GDScript addon**: copy `.author/addons/hearthroom/` from the installed component into your Godot project and enable `Hearthroom` as an Autoload (`res://addons/hearthroom/hearthroom_bridge.gd`).

## Lantern Pier from a fresh card

Follow README.md. Copy the installed `.author/templates/starter/godot` outside the card before opening it. The project already registers the Autoload. Use the repository's `templates/starter/setup-lantern.mjs` after export, alongside the two sibling folders. Keep this author tool outside the asset manifest. It sets up one new card only. The CLI preview picks up `preview/game-replies.json` locally. A silver fish is the mock encounter. Check real calls separately in Card activity.

A missing export key fails before a canvas is mounted (`asset_missing`). Match the key to the exact filename and regenerate the manifest. For `loader_timeout`, check the loader and URLs from one build. Keep the adapter returned by `await mountGodotStarter({ sdk, game })` and call `adapter.unmount()` before closing your own view. The launcher restores saved state before opening the scene. Avoid a second restore on startup. Use `Hearthroom.save_result` to show checkpoint success or failure.

The scene draws the pier and lanterns with Godot primitives. The N and S keys trigger movement and a checkpoint only when the matching button is enabled. AI and ending the run require an explicit button press. No external art, audio or fonts are required.

- **Way back into the game**: after the player's back button closes the stage, the adapter shows a "Back to game" button above the composer; pressing it opens the stage and mounts the game again from `game.state`. It stays away when the card creates a `community/game-barrier`, after a conversation switch, and when the card calls `adapter.unmount()` itself. A card with its own way back passes `returnEntry: false`. `sdk.stage.close()` from the card shows no button. When updating a card from 1.1.0 that has its own way back, add `returnEntry: false`, or players see two. The button only mounts the game again: code after `await adapter.mount()` does not run a second time, so anything needed on every entry belongs in the scene's `_ready()`. On exit the adapter suppresses the WebGL loss alert for the retired canvas only. Pass the same flag to `mountGodotStarter` to opt out of the button.
