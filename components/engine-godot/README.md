# Godot 4 engine

Run a Godot Web export in a card. GDScript draws the scene and sends actions to `official/game-core`, which handles rules, AI turns and saves.

**When to use it** — Choose it for single-threaded Godot 4.3+ projects using GDScript and the Compatibility renderer. For pure JavaScript games try the Web game loader.

![Lantern Pier · Godot 4.8](media/preview.webp)

*Lantern Pier in Chrome at 1600 × 900. The local preview simulates the Oracle and saves. No physical phone was tested.*

## Install

Use the [standard Godot editor](https://godotengine.org/download/), matching Web export templates, [Hearthroom CLI](https://cli.hearthroom.club/guides/install/) and [Node.js](https://nodejs.org/). Start in an empty folder.

**1. Install and copy the project outside the card**

```sh
hearthroom card init my-game --language en
hearthroom component add community/engine-godot@1.2.0 --dir my-game
```

Copy before opening in Godot. The hidden `.author` directory stays out of the asset manifest. Finder shows it with **Command + Shift + .**. Use one of these commands.

```sh
test ! -e godot-project && cp -R my-game/assets/components/community/engine-godot@1.2.0/.author/templates/starter/godot godot-project
```

Windows PowerShell

```powershell
if (!(Test-Path godot-project)) { Copy-Item -Recurse 'my-game/assets/components/community/engine-godot@1.2.0/.author/templates/starter/godot' 'godot-project' }
```

**2. Export Lantern Pier**

Open `godot-project/project.godot`. Install templates under **Editor → Manage Export Templates**. Create `build` inside the project. Under **Project → Export**, use Web with **Thread Support** off and save as `build/game.html`. Or run this if your editor command is `godot`.

```sh
mkdir -p godot-project/build
godot --headless --path godot-project --export-release Web build/game.html
```

**3. Connect the export to the new card**

Download [setup-lantern.mjs](https://github.com/hearthroom/components-community/blob/main/components/engine-godot/templates/starter/setup-lantern.mjs) with **Download raw file** and save it beside `my-game`. Run it once. It copies the loader, WASM, PCK and available audio worklets to `my-game/assets/godot/` and wires the two locked components. Keep the HTML outside the card.

```sh
node setup-lantern.mjs
hearthroom media manifest my-game
hearthroom game check my-game --offline
hearthroom card check my-game
```

**4. Preview the card**

```sh
hearthroom game preview my-game --serve
```

Open the local URL. Press **Step North** (N), then **Ask Oracle (AI)**. The silver fish is a simulated reply and costs no credits. Press **Checkpoint** (S), wait for **Saved** and reload to check progress. **End Run** ends the trip.

**5. Try privately**

Only accounts on the game test list can push. If you see “Not found”, check access or wait for the [opening notice](https://sukisuki.ai/updates). After signing in, check the card setup with `hearthroom card push my-game --dry-run` before using `hearthroom card push my-game`. [Oracle costs and sharing](STARTER-CARD.md)

## Minimal example

For your own project copy `.author/addons/hearthroom` to `res://addons/hearthroom` and enable the plugin. Map `engine/godot` to the installed `dist/index.mjs` in your manifest. Use the keys from one export and omit worklets it did not produce. This example assumes the starter game and SDK are ready.

```js
const { createGodotAdapter } = await import(game.assets.url('engine/godot'));
const adapter = createGodotAdapter({ sdk, files: {
  loader: 'godot/game.js', wasm: 'godot/game.wasm', pck: 'godot/game.pck',
  worklet: 'godot/game.audio.worklet.js',
  positionWorklet: 'godot/game.audio.position.worklet.js'
} });
sdk.stage.open('full');
await game.save.restore();
await adapter.mount(sdk.stage.el(), game);
```

```gdscript
func _on_step_pressed() -> void:
    Hearthroom.dispatch("step", {"direction": "north"})

func _on_ai_pressed() -> void:
    Hearthroom.run_turn([{"step": "ask_oracle"}])
```

### Use the Stage bridge from GDScript

Check `Hearthroom.has_stage_bridge()`, then call `Hearthroom.call_platform(method, params, done, on_delta)`. Use `cancel_request(id)` to request a stop and wait for the final status in the original callback. Store subscription tokens and pass them to `unsubscribe(token)` when the scene exits. Existing room, AI-step and save methods remain available.

Follow the [three-witness tutorial](../../docs/stage-engines/README.md) to install the shared declarations and preview speaking, voting and restoring a saved result in either engine.

## API

| JavaScript | GDScript |
| --- | --- |
| `game.state` / `game.turnNo` | `Hearthroom.get_state()` / `get_turn_no()` |
| `game.dispatch(cmd, args)` | `Hearthroom.dispatch(cmd, args)` → `events_received` |
| `game.turn.run(steps)` | `Hearthroom.run_turn(steps)` → `turn_step`, `turn_completed` |
| `game.save.checkpoint()` / `restore()` | `Hearthroom.checkpoint()` / `restore()` → `save_result` |
| `adapter.rebuild(state)` | `state_rebuilt` |
| `adapter.pause()` / `resume()` / `setMuted(bool)` | `paused_changed` / `muted_changed` |

Use `options.onProgress(loaded, total)` and `options.loadTimeoutMs` (default 120000). Call `adapter.resize()` after layout changes and `adapter.unmount()` before closing a custom view.

## FAQ

**Why is the canvas empty?**

For `webgl2_unsupported`, use a WebGL 2 browser with hardware acceleration. For `threads_unsupported`, disable Thread Support and export again. C# projects are unsupported.

**Why did loading fail?**

For `asset_missing` check the named key. For `loader_timeout` check the loader path and network. Replace the full set from one export, then rerun `hearthroom media manifest my-game`. Limit each file to 100 MiB.

**Why did the update stop?**

Opening the installed project creates a `.godot` cache. Move the entire installed version folder outside the card to keep your edits, run `hearthroom component restore my-game`, then update. Edit only the separate copy.

**What if I see “conflicting sources for game-core”?**

For 1.0.1 or earlier, back up the card. Remove `community/engine-godot` first, then `community/game-core` once no other component needs it. Add the new adapter again. It installs `official/game-core`. Refresh the launcher keys.

**What changes on mobile?**

Test touch, audio after a tap and reload on the target phone. Reduce texture size if memory is tight. The editor uses a stub. Verify real controls in the Web preview.

**After the player closes the screen, how do they get back?**
The component shows a “Back to game” button above the chat input. Pressing it opens the stage and mounts your scene again from the current state, so progress is kept. The engine’s button goes away when the player switches chats. If you use `community/game-barrier`, it manages the only button, including after a switch. If your card has its own way back, or calls `adapter.unmount()` when the stage closes, pass `returnEntry: false`. “Back to game” only mounts the scene again; code after `await adapter.mount()` does not run a second time. Put anything needed on every entry in your scene’s `_ready()`.

**What changes when I update from 1.1.0?**
If your card already has its own way back, add `returnEntry: false` when you update, or players will see two. Other cards need no change.
