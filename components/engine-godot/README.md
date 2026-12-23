# Godot 4 game engine

This component (`community/engine-godot`) runs single-threaded Web games exported from Godot 4.3 or later inside a full-page card view. `community/game-core` owns rules, AI turns, and saves, while your Godot project renders scenes and sends player actions through the included GDScript Autoload plugin (`Hearthroom`). Canvas sizing, exported file URL routing, background pause, first-input audio unlock, and WebGL 2 cleanup on exit are handled automatically.

Because Godot's `.js` loader, `.wasm` binary, `.pck` archive, and audio worklets must come from the exact same Godot export version, this component does not bundle a `.wasm` binary; instead, you place your exported build under the card's `assets/` folder. The package includes the JavaScript lifecycle wrapper (`dist/index.mjs`), a starter launcher (`dist/templates/starter.mjs`), the GDScript plugin (`.author/addons/hearthroom/`), and a minimal Godot 4 starter project (`.author/templates/starter/godot/`).

**When to use it**: Best when you want to build RPGs, exploration maps, tactics boards, or interactive visual scenes in the Godot 4 editor with GDScript and connect events or characters to AI turns. Only GDScript projects exported for Web with **Thread Support** turned off and the **Compatibility** renderer are supported; C# projects and multi-threaded Web exports cannot run in the card environment. If you are writing 2D or 3D visuals directly in JavaScript, use `community/engine-phaser` or `community/engine-three` for a much smaller download.

## Install and export

Game features are open only to accounts on the test list for now. The [update notes](https://sukisuki.ai/updates) will announce wider access.

Add this component to a card folder that uses the community core source, then copy `.author/templates/starter/godot/` outside the card folder **before** opening it in Godot.

```sh
hearthroom auth login
hearthroom component add community/engine-godot@1.0.1 --dir my-game
cp -R my-game/assets/components/community/engine-godot@1.0.1/.author/templates/starter/godot godot-project
```

This installs `community/game-core` too. The versioned directory contains the runtime adapter and the editor files. Only the runtime files enter the card's asset manifest.

If you opened the installed copy and `component update` reports untracked files such as `.godot/`, move the whole installed version directory outside the card folder to preserve your work. Run `hearthroom component restore my-game` to restore the verified copy, then update. Continue editing your separate Godot project.

1. For a project you already have, copy `.author/addons/hearthroom/` from the installed component to your project's `addons/hearthroom/`. In **Project → Project Settings → Plugins**, enable **Hearthroom Bridge** to register the `Hearthroom` Autoload.
2. Set the renderer to **Compatibility** (`gl_compatibility`) in Project Settings and turn on **ETC2/ASTC** VRAM texture compression to keep memory usage low on mobile browsers and Safari.
3. Add a **Web** export preset with **Thread Support** turned off (`variant/thread_support=false`), export as `game.html`, and place the generated `game.js`, `game.wasm`, `game.pck` (plus `game.audio.worklet.js` and `game.audio.position.worklet.js` when emitted) into your card's `assets/godot/` folder.
4. Before pushing, refresh and check the card:

```sh
hearthroom media manifest my-game
hearthroom game check my-game
```

Both the media library (`library`) and GitHub hosting (`github`) accept `.js`, `.wasm`, and `.pck` files up to 100 MiB per file. Because an uncompressed Godot `.wasm` binary is around 30 MiB, `github` hosting in `card.json` is recommended for larger builds so they do not consume your 2 GiB media library quota. Give `dist/index.mjs` a short key (such as `engine/godot`) in your asset manifest so future component upgrades require no code changes.

## Minimal example

Card launch script (JavaScript):

```js
const { createGodotAdapter } = await import(url('engine/godot'));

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
    onProgress(loaded, total) {
      // Update your loading bar here
    },
  },
});
await adapter.mount(sdk.stage.el(), game);
```

`url(key)` resolves URLs from your card's asset manifest (such as `game.assets.url(key)`), and `game` comes from `createGame` in `community/game-core`. Omit `worklet` or `positionWorklet` if your Godot version did not emit those audio worklet files.

Godot scene script (GDScript; see `templates/starter/godot/main.gd` for a complete runnable scene):

```gdscript
extends Control

func _ready() -> void:
	Hearthroom.events_received.connect(_on_events)
	Hearthroom.state_rebuilt.connect(_on_state_rebuilt)
	Hearthroom.turn_completed.connect(_on_turn_completed)
	_render(Hearthroom.get_state())

func _on_move_pressed() -> void:
	Hearthroom.dispatch("step", {"direction": "north"})

func _on_ask_ai_pressed() -> void:
	Hearthroom.run_turn([{"step": "ask_oracle", "input": {"prompt": "Listen to the harbor bell."}}])

func _on_save_pressed() -> void:
	Hearthroom.checkpoint({"scene": "pier"})

func _on_events(_events: Array) -> void:
	_render(Hearthroom.get_state())

func _on_state_rebuilt(state: Dictionary) -> void:
	_render(state)

func _on_turn_completed(_req_id: String, result: Dictionary) -> void:
	if result.get("ok", false):
		_render(result.get("state", Hearthroom.get_state()))

func _render(state: Dictionary) -> void:
	pass
```

When you preview a scene directly in the desktop Godot editor, `Hearthroom` automatically switches to a local stub mode so you can test UI and scene logic before exporting.

## API

### `createGodotAdapter({ sdk, files, options })`

Creates a Godot controller linking your exported asset keys, environment SDK, and `community/game-core`.

| Parameter | Required | Description |
|---|---|---|
| `sdk` | Yes | The SDK object provided by the card environment for close and teardown events |
| `files` | Yes | Asset manifest keys: required `loader` (`.js`), `wasm` (`.wasm`), `pck` (`.pck`); optional `worklet` (`.audio.worklet.js`), `positionWorklet` (`.audio.position.worklet.js` on Godot 4.8+), and `extra` (`{ aliasName: manifestKey }`) |
| `options` | No | Load and runtime settings: `executableName` (default `'game'`), `loadTimeoutMs` (default `120000` ms), `muted` (default `false`), `focusCanvas` (default `true`), `onProgress(loaded, total)`, `onPrint`, `onPrintError`, `onContextLost`, `onContextRestored`, `onAudioUnlock`, `engineConfig` |

`dist/index.mjs` also exports `computeCanvasMetrics(width, height, devicePixelRatio?)`; `dist/templates/starter.mjs` exports `starterGameDef`, `defaultGodotFiles`, and `mountGodotStarter({ sdk, game, files?, options? })`.

### Returned object

| Member | Description |
|---|---|
| `mount(el, game, mountOpts?)` | Creates a canvas inside `el`, verifies WebGL 2, installs asset URL routing, and boots Godot; throws `code: 'webgl2_unsupported'` when WebGL 2 is unavailable or `code: 'threads_unsupported'` if a multi-threaded export is loaded |
| `unmount()` | Quits Godot, removes listeners and URL routing, releases the WebGL 2 context, and removes the canvas |
| `pause()`, `resume()` | Pauses or resumes and notifies GDScript via `paused_changed` |
| `resize()` | Immediately fits the canvas to its container (capped at DPR `2` and `2,400,000` pixels) |
| `setMuted(on)` | Toggles mute and notifies GDScript via `muted_changed` |
| `snapshotTransient()`, `restoreTransient(data)` | Reads or restores transient visual data attached by GDScript during `checkpoint` |
| `canvas`, `engine`, `paused`, `muted` | Read-only properties exposing the active canvas element, Godot instance, pause state, and mute state |

### GDScript `Hearthroom` Autoload

| Method or signal | Description |
|---|---|
| `dispatch(command, args = {}) -> Dictionary` | Sends a player move to `game.dispatch` and returns `{ "ok": true, "events": [...] }` or an error reason |
| `get_state() -> Dictionary`, `get_turn_no() -> int` | Reads the current game state snapshot and turn number |
| `get_locked() -> String`, `get_capabilities() -> Dictionary` | Reads the lock reason (empty string when unlocked) and the card's enabled capabilities |
| `run_turn(steps: Array) -> String` | Runs 1 to 16 AI steps directly and returns `req_id`; progress and completion arrive via `turn_step` and `turn_completed`. Actual usage appears in the card's activity log, while model selection is handled by the full-page control bar and `card.json` `model.prefer` |
| `get_pending()`, `resume_pending(manual = false)`, `cancel_turn()` | Checks an unfinished turn, continues verification when the player clicks to check (`manual = true`), or cancels an active turn |
| `checkpoint(transient = {}, label = "") -> String`, `restore() -> String` | Saves or restores conversation progress (with optional transient visual data and label); results arrive via `save_result` |
| `is_web_platform() -> bool`, `is_connected_to_host() -> bool` | Checks whether the project is running on Web and connected to the card host |
| Signal `events_received(events)`, `state_rebuilt(state)` | Emitted when a command produces events, or after initial connect, load, rewind, or chat switch |
| Signal `turn_step(row)`, `turn_completed(req_id, result)` | Emitted on each AI step update and when the turn finishes |
| Signal `save_result(req_id, result)` | Emitted when `checkpoint` or `restore` finishes |
| Signal `paused_changed(paused)`, `muted_changed(muted)`, `capability_missing(info)` | Emitted on background pause, mute changes, or missing card capabilities |

## FAQ

**Why aren't C# projects or multi-threaded Web exports supported?**
Godot 4 does not support Web export for C# projects, and multi-threaded Web exports require cross-origin isolation (`SharedArrayBuffer`), which is not enabled in the card sandbox (mounting a multi-threaded build fails with `threads_unsupported`). Build with GDScript in Godot 4.3 or later, disable **Thread Support**, and select the **Compatibility** renderer.

**Can I keep game state solely in GDScript variables without calling `dispatch`?**
Keep rules and authoritative state in `community/game-core`, send every state change through `Hearthroom.dispatch(command, args)`, and update your nodes on `events_received` and `state_rebuilt`. That keeps local `hearthroom game test` replays identical to browser sessions and restores progress cleanly after reloads or conversation switches.

**How do I prevent stalls or memory crashes on Safari and mobile devices?**
Use the **Compatibility** renderer and enable **ETC2/ASTC** VRAM texture compression. Set long background music tracks to `PLAYBACK_TYPE_STREAM` while leaving short sound effects on `Sample` to avoid single-threaded audio glitches. Because the initial 30 MiB `.wasm` download can take several seconds, pass `options.onProgress` to display a loading bar (the default load timeout is 120 seconds).

**Can GDScript read the card's private Lorebooks, response formatting rules, or prompts?**
No. Lorebooks, prompts, and response formatting rules are assembled on the server. The browser bridge is frozen and exchanges only JSON commands, step inputs, and state snapshots, never exposing raw `sdk`, `window.parent`, or `postMessage` to GDScript.

**Why didn't cleanup run when my custom button closed the full-page game?**
Calling `sdk.stage.close()` directly does not emit `stage:close`. Use the close button from `community/game-barrier` so shutdown and WebGL cleanup run properly, and call `adapter.resize()` whenever your layout changes.
