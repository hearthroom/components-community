# Harbor mini-game template

This component (`community/template-harbor`) is a small, complete game built on `official/game-core`. Players sail across a 6×6 grid, pick up cargo crates, and sell them at the dock to reach 10 coins before fuel runs out. Players can also spend a few credits to ask an AI harbormaster to set the upcoming weather.

The code is intentionally short so you can read and adapt it quickly. It demonstrates commands, events, seeded crate spawns for deterministic replays, a non-blocking AI step validated like any player move, and a rule-based fallback when the AI does not return a valid answer.

**When to use it**: Start here for your first game card, see how an AI decision fits into a turn, or use it as a compact test card for engines, saves, restores, and paid steps. It is an example template, not a finished game to publish as-is.


![Harbormaster forecast applied, shifting the sea into storm weather.](media/forecast.webp)

*Harbormaster forecast applied, shifting the sea into storm weather.*

## Install

```sh
hearthroom component add community/template-harbor --dir my-game
hearthroom media manifest my-game
```

This also installs `official/game-core`. To render visuals, add `official/engine-phaser` (2D) or `official/engine-three` (3D); both ship `dist/templates/harbor.mjs` bundling this game definition with its matching scene.

The harbormaster requires one extra AI call config and one tool:
- Copy `templates/contexts/harbormaster.json` and its preset into your card's `contexts/` folder.
- Add the tool from `templates/tools.json` into `tools` in your `card.json`.

## Minimal example

```js
const { createGame } = await import(url('core'));
const { harbor, harborScene } = await import(url('engine/harbor'));   // dist/templates/harbor.mjs
const { createPhaserAdapter } = await import(url('engine/adapter'));
const Phaser = (await import(url('engine/phaser'))).default;

const game = createGame(harbor, sdk, { assetManifest: MANIFEST });
await game.save.restore();          // starts a new run automatically if no save exists
sdk.stage.open('full');
const adapter = createPhaserAdapter({ Phaser, sdk, scene: harborScene({ boatKey: 'boat', crateKey: 'crate' }) });
await adapter.mount(sdk.stage.el(), game);
```

For a full launch script with status bar, paid weather forecast, and return notices, see `cards/harbor/launch.mjs` in this repository.

## API

### Exports from `dist/harbor.mjs`

| Export | Description |
|---|---|
| `harbor` | Game definition passed to `createGame` |
| `SIZE`, `DOCK`, `GOAL` | Grid size (6), dock coordinates, and win target (10 coins) |
| `crateCells(state)` | Returns the current list of crate positions on the grid |

### Commands

| Command | Source | Arguments and effect |
|---|---|---|
| `start` | System | Starts a fresh sea: boat at the dock, 30 fuel, seeded crates |
| `move` | Player | `{ dir: 'n' \| 's' \| 'e' \| 'w' }`, moves one tile. Costs 1 fuel (2 in a storm); fog caps cargo at 2 crates |
| `dock` | Player | Sells carried cargo at the dock (double price in calm weather) and refills 4 fuel |
| `weather` | Model or system | `{ kind: 'calm' \| 'fog' \| 'storm', line? }`, sets the next leg's weather with an optional harbormaster line |

The weather forecast asks `harbormaster` to call the `weather` tool. Because the tool schema matches the `weather` command, the core validates the AI's reply the same way it validates player moves.

### Events

| Event | When it fires |
|---|---|
| `harbor:started` | A new sea is ready |
| `boat:moved` | The boat moved one tile |
| `crate:picked` | The boat picked up a crate |
| `cargo:sold` | Cargo was sold at the dock |
| `harbor:over` | The run ended in a win or loss |
| `weather:changed` | Next leg's weather updated |

## FAQ

**Does the weather forecast charge credits automatically?**
No. It runs only when the player triggers the forecast action, and actual usage is billed by the platform after settlement. Do not gate play with a pre-turn credit-cap confirmation prompt.

**Will the game freeze if the AI returns an invalid response?**
No. When the model fails to return a valid answer, the rules cycle the weather based on the current coin count so play continues smoothly.

**What happens if extra AI calls are unavailable in this chat?**
This template relies on extra AI calls. When paired with `community/game-barrier`, players see the "Can't play right now" notice with a button back to the chat.

**Can I ship the sample UI strings as-is?**
The strings in `cards/harbor/launch.mjs` are placeholder English and Traditional Chinese copy. Replace them with your own copy before publishing.
