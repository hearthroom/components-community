# Three witnesses in Unity and Godot

Use the v1 Stage bridge from the matching Unity and Godot component release. Both projects use the same agent configuration, tools, and clues from `templates/stage-seats`. In the example, three AIs give statements about a missing lighthouse logbook and vote to identify the witness who moved it.

Each witness has 2,048 tokens per call (`contextBudget: 2048`) for instructions, clues, earlier statements and a reply of up to 256 tokens.

If you show players an estimate, use `expectedCharge` from `context.quote`. The final charge depends on actual usage and can be higher or lower. Use `maxCharge` only to set the budget when opening a batch with `batch.open`.

## Start with a working Web export

For an existing project, add the matching Unity UPM package or enable the Godot add-on, then copy the script and JSON as shown below. If you already have a game scene, wire the calls to your scene's own actions. Update its launcher's asset keys to match the Web export.

### Unity · local preview only

The site does not yet accept Unity `.data` uploads. You can export the game, run the offline checks and play it in the local CLI preview. Keep all four files together and do not upload the card.

Run these commands from the root of the component source repository in a fresh checkout. Use Unity 6000.7.1f1 with Web Build Support, Node.js and Hearthroom CLI 0.13.52.

```sh
set -e
test ! -e Starter
cp -R components/engine-unity/templates/Starter Starter
mkdir -p Starter/Assets/Resources
mv Starter/Assets/Scripts/FiveStars.cs Starter/FiveStars.cs.txt
cp templates/stage-seats/unity/StageSeats.cs Starter/Assets/Scripts/
cp templates/stage-seats/stage-seats-case.json Starter/Assets/Resources/
```

Open `Starter` in Unity, switch to Web and select **Five Stars → Build Web**. Back at the repository root, run the block below. The first initialization may download game-core. The local copy of the Unity adapter comes from this checkout.

Keep `components/engine-unity/templates/rules.json` as the launch rule. It declares `"stars/Stars.data":{"path":"stars/Stars.data"}` inside the embedded manifest. CLI 0.13.52 skips this file during the media scan, so an empty launch manifest can pass the offline check and still fail with `asset_missing` at startup.

```sh
set -e
hearthroom game init witnesses --engine dom
engine=components/engine-unity
sample=templates/stage-seats
build=Starter/Build/Stars/Build
mkdir -p witnesses/assets/components/community/engine-unity@0.6.0/dist witnesses/assets/stars witnesses/assets/game witnesses/contexts
cp "$engine/dist/index.mjs" witnesses/assets/components/community/engine-unity@0.6.0/dist/
cp "$engine/templates/rules.json" witnesses/rules.json
cp "$engine/templates/main.mjs" "$sample/card/definition.mjs" witnesses/assets/game/
cp "$build/Stars.loader.js" "$build/Stars.framework.js" "$build/Stars.wasm" "$build/Stars.data" witnesses/assets/stars/
cp "$sample"/card/contexts/*.json witnesses/contexts/
node --input-type=module <<'JS'
import { readFileSync, writeFileSync } from 'node:fs'
const path = 'witnesses/card.json'
const card = JSON.parse(readFileSync(path, 'utf8'))
const sample = JSON.parse(readFileSync('templates/stage-seats/card/card.json', 'utf8'))
card.tools = [...(card.tools ?? []), ...sample.tools]
writeFileSync(path, JSON.stringify(card, null, 2) + '\n')
JS
cd witnesses
hearthroom media manifest .
hearthroom game check . --offline
hearthroom game preview . --serve
```

### Godot

Copy the engine component's starter Godot project. Keep the Hearthroom add-on enabled and select `res://stage_seats.tscn` as the main scene. The starter includes the script, the shared `stage-seats-case.json` and the Web export filter for that file. Export Web with the matching export templates. Keep the starter's launch script and copy the matching `game.js`, `game.wasm`, `game.pck`, and any generated audio worklets into `assets/godot`.

#### Apply the Godot declarations and preview

Start from a separate local game directory with the matching engine component installed. Keep its engine and hosting fields. Copy the `tools` entry from `templates/stage-seats/card/card.json` into the local `card.json`, copy the four JSON files under `card/contexts/` into `contexts/`, and run the following from the game directory.

```sh
hearthroom media manifest .
hearthroom game check . --offline
hearthroom game preview . --serve
```

## Verify either engine

Open the preview URL and select **Start three witnesses**. Check that three statements arrive before the votes and that **Restore saved result** restores the same completed result in the same conversation. Allow all six simulated replies to finish before restoring. Local preview simulates AI, tools, and saves, and the platform model picker may be unavailable.

## Use the bridge from your scene

| Task | Unity | Godot |
|---|---|---|
| Call the platform | `stage.Call(method, paramsJson, done, onDelta)` | `Hearthroom.call_platform(method, params, done, on_delta)` |
| Stop the active call | `stage.Cancel(requestId)` | `Hearthroom.cancel_request(requestId)` |
| Listen for a route change | `stage.Subscribe("conversation:switch", handler)` | `Hearthroom.subscribe("conversation:switch", handler)` |
| Release event handlers | Dispose the subscription and the StageClient | Unsubscribe the token as the scene exits |
| Display dynamic text | `stage.ShowText(text, "top")` | `Hearthroom.show_text(text, "top")` |

Start model selection directly from a pointer event and keep the previous model if the result is null. Leave SDK calls at one request per explicit action when reconnecting. Read the terminal reply before continuing or tallying. The Stop button sends an intent for the current context and waits for its final status. Run the sample in a fresh dedicated conversation. Starting replaces that conversation's channel position. Each playthrough uses a separate context instance and stores the completed round together with its checkpoint. A checkpoint from another conversation fails to restore.

Start with an empty conversation and three contexts with audience tags `all+A`, `all+B`, and `all+C`. The examples request text for statements by omitting `options.tool`. Each context declares both `seat_statement` and `seat_vote`, so an omitted tool does not select a sole declared tool. Choose `seat_statement` explicitly if your own scene needs a structured statement. Write a statement with `all` only after the corresponding call completes. Keep votes out of the stream until all three have arrived. Accept a declared `seat_vote` result only when `toolCall.valid`, the tool name and target agree with the schema and the active vote. As a fallback when the bridge or channels are unavailable, show the offline clues locally.

From the source root, `node templates/stage-seats/verify.mjs` checks the declarations. Pass the local CLI's `internal/preview/assets/game-sdk.js` to `node templates/stage-seats/verify-preview.mjs` to verify assembled input in the preview SDK, including a deliberate wrong-audience case. This proof is limited to the preview SDK. A live model can disclose information it has received, so use synthetic clues when checking audience filters.
