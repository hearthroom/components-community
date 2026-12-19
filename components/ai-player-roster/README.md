# AI player lobby

This component (`community/ai-player-roster`) renders the pre-game lobby for multi-AI games and also exposes `pickModel(seatId)` to open a single AI seat's series-grouped model picker at any point during play (such as from `community/game-turn-ux`'s `onSwitchModel`). Players can add or remove AI bots, toggle Watch only (AI vs AI) mode, and pick a model and play style for each AI seat. Seats without a custom model follow the card's top-bar model; changing the top-bar model updates only the following seats and leaves custom seat picks intact.

The component owns only the lobby seat list and pickers. In-game badges, health bars, and the Start match button belong to your card. All labels ship in five languages and follow the chat page theme automatically.

**When to use it**: Best for cards with two or more players or AI opponents (such as board games, deduction, or card battles) where players can assign different models or play styles per seat. Skip it if your card has only one AI character and no lobby seats.

![Pre-game AI seat lobby with per-seat model and play style pickers rendered by community/ai-player-roster.](media/preview.webp)

*Pre-game AI seat lobby with per-seat model and play style pickers rendered by `community/ai-player-roster`.*

## Install

```sh
hearthroom component add community/ai-player-roster --dir my-game
hearthroom media manifest my-game
```

This component has no dependency on `official/game-core`, though your card must declare matching `contexts` for its AI seats. After running the second command, give `dist/index.mjs` a short key (such as `roster`) in your asset manifest.

## Minimal example

```js
const { createRoster } = await import(url('roster'));

const roster = createRoster({
  sdk,
  minPlayers: 2,
  maxPlayers: 4,
  slots: [
    { seatId: 's1', contextId: 'bot-1', allowHuman: true },
    { seatId: 's2', contextId: 'bot-2' },
    { seatId: 's3', contextId: 'bot-3' },
    { seatId: 's4', contextId: 'bot-4' },
  ],
  personas: [
    { id: 'bold', label: 'Bold', hint: 'Takes risks early', promptVars: { style: 'aggressive' } },
    { id: 'calm', label: 'Calm', hint: 'Plays defensively', promptVars: { style: 'cautious' } },
  ],
  onChange: (state) => {
    startButton.disabled = state.seats.filter((s) => s.kind !== 'empty').length < 2;
  },
});

await roster.mount(document.querySelector('#lobby'));
// Pair with community/game-turn-ux onSwitchModel to switch only the failed seat:
// const picked = await roster.pickModel(failedSeatId, { title: 'Switch model' });
// When starting a match, read persona vars: const vars = roster.seatVars('s2');
// Clean up on leave: roster.unmount();
```

## API

### `createRoster(config)`

Creates the lobby controller and returns a frozen object.

| Parameter | Required | Default | Description |
|---|---|---|---|
| `slots` | Yes | — | Seat definitions `[{ seatId, contextId?, allowHuman? }]` |
| `personas` | Yes | — | Play styles `[{ id, label, hint?, promptVars? }]`; only `label` and `hint` appear in UI, while `promptVars` never enter DOM or aria text |
| `minPlayers`, `maxPlayers` | Yes | — | Minimum and maximum players required to start |
| `sdk` | No | `null` | Used to read locale and fetch available models from the environment |
| `container` | No | `null` | Optional anchor element for `pickModel()` when the full lobby is not mounted |
| `requiresTools` | No | `false` | Disables models marked `supportsTools: false` in the picker |
| `defaultActiveBots` | No | `1` | Number of AI seats activated initially |
| `allowSpectate` | No | `true` | Shows the "Watch only (AI vs AI)" switch |
| `onChange(state)` | No | — | Called whenever seats, spectating, models, or styles change |
| `locale`, `copy` | No | auto-detected | Override locale or any string in `ROSTER_TEXT` |

### Returned object and other exports

| Member | Description |
|---|---|
| `mount(el)`, `unmount()` | Mounts the lobby inside `el`, or tears down DOM and listeners |
| `getState()` | Returns `{ spectating, seats }`; each seat has `seatId`, `kind` (`'human' \| 'bot' \| 'empty'`), `contextId`, `name`, `modelKnown`, `modelId`, `modelName`, `modelLane`, `thinkingDepth`, `thinkingDepthLabel`, `personaId`, and `error` |
| `addBot()`, `removeBot(seatId)` | Adds or removes an AI seat |
| `setSpectating(on)` | Toggles watch-only mode (seat 1 becomes a configurable AI seat when enabled) |
| `setSeatModel(seatId, modelId \| null)` | Sets a seat's model, or `null` to follow the top-bar model |
| `setSeatPersona(seatId, personaId)` | Sets a seat's play style |
| `markSeatError(seatId, code \| null)` | Flags or clears a seat model error (such as `'MODEL_UNSUPPORTED'`) |
| `syncFromHost()` | Reads every seat's model, reasoning depth and name back from the stage; a read the stage cannot answer yet (the page has just opened) is tried again on its own. Resolves `{ ok }` |
| `seatVars(seatId)` | Returns the seat's `promptVars` for your card's AI calls |
| `pickModel(seatId, options?)` | Lets the player choose one AI seat's model, changing only that seat's context. Opens the stage's own model picker (series, lanes, reasoning depth) when `sdk.capabilities().modelPicker` is true; otherwise the component's menu, grouped by series with each model's lanes folded under it (works with or without `mount()`). Call it from the player's click. Resolves with `{ ok, cancelled, seatId, contextId, modelId, modelName, lane, thinkingDepth?, thinkingDepthLabel?, error }`; `thinkingDepth` comes from the stage's picker. Supports `{ container?, title?, opener? }` |
| `randomizeSeatModels()` | Gives every AI seat a random model: one per series before any series repeats, a model with several lanes counted once, and no model that cannot call tools when `requiresTools` is set. Resolves with `{ ok, picks, error? }` |
| `clearSeatModels()` | Puts every AI seat back on the top-bar model |
| `listModels(seatId)` | Lists available models for that seat |
| `createRosterCore`, `groupModels`, `rosterView`, `modelMenuView`, `ROSTER_TEXT`, `rosterLocale`, `rosterCopy` | Headless core and helpers |

## FAQ

**Does changing the top-bar model wipe out models I picked for individual AI seats?**
No. Only seats set to "Follow" update to the new top-bar model; custom seat picks stay intact. To switch a seat back to following, pick the first row ("Follow the model above") in its model menu.

**Can players see `promptVars` from `personas`?**
No. Only `label` and `hint` are rendered or placed in accessibility labels. `promptVars` stay private and are read by your code through `seatVars(seatId)`.

**Can I open the model picker for one failed AI seat mid-game without mounting the full lobby?**
Yes. Create the roster with your AI seat `slots` (plus `container: root` and `defaultActiveBots`), then call `await roster.pickModel(seatId, { title })` from `game-turn-ux`'s `onSwitchModel`. It queries `sdk.context.models` for that seat, groups models by series, and calls `sdk.context.setModel` only for that seat.

**How do I show that a seat's chosen model was rejected during a step?**
Call `roster.markSeatError(seatId, 'MODEL_UNSUPPORTED')`. That seat's model chip highlights with an error border and prompt, and clears automatically once the player picks a valid model.
