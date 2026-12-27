# Lantern Pier trial card

Follow [Install](README.md#install) from an empty folder. The [setup script](templates/starter/setup-lantern.mjs) runs once, after the Web export. Keep it beside `my-game/` and `godot-project/`. It uses Node.js built-ins and does not upload anything.

## What goes where

| Path | Purpose |
| --- | --- |
| `godot-project/build/game.html` | Export target. Keep the HTML outside the card. |
| `my-game/assets/godot/` | The script copies `game.js`, `game.wasm`, `game.pck` and the audio worklets present in that build. |
| `my-game/hearthroom.lock.json` | The CLI records installed versions. The script reads the two entry keys from this lock. |
| `my-game/card.json` | Selects Godot, the game tag and library hosting, and declares the `encounter` tool. |
| `my-game/rules.json` | Imports the locked core and starter, creates the game and mounts the scene at the opening marker in `welcome.md`. |
| `my-game/contexts/oracle.json` | Binds the Oracle preset, model and tool. |
| `my-game/preview/game-replies.json` | Supplies the silver fish encounter for local preview only. |

For another export, replace the contents of `my-game/assets/godot/` with the new set, then rerun the manifest, checks and preview. Keep your card edits. Running setup again on a configured card stops before changing it. After a component update, check the two imports in `rules.json` against the new lock.

## What the Oracle costs

The local preview uses no credits. The Oracle has 2,048 tokens per call (`contextBudget: 2048`), including up to 192 tokens for the reply. Leave enough room for the complete tool call.

The starter runs the turn directly. If you add a player-facing estimate, use `expectedCharge` from `context.quote`. The final charge depends on actual usage and can be higher or lower. Use `maxCharge` only to set the budget when opening a batch with `batch.open`.

## Verify a trial

After preview, sign in with an account on the game test list. Run `hearthroom card push my-game` to create a private trial and open the printed Play link. Check the encounter and the settled charge under **Card activity**. A line about fog settling comes from the fallback and does not confirm an AI reply.

If you later share an unlisted card before its content rating is approved, readers must sign in and enable **Show adult content** under **Settings → Content**. Check with a reader's account since the author can already open it.
