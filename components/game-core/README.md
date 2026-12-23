# Game rules and save core

This component (`community/game-core`) manages your game card's rules and saves. You define the starting state and each allowed action (such as picking up a token or ending a turn). The core validates every move, updates the JSON state, and notifies your UI to redraw. When the AI makes a move, it goes through the same rules and cannot alter scores directly.

Progress is saved automatically to the current chat, so reloading, switching chats, or rewinding keeps the game state in sync. Paid AI turns support cost quotes and confirmation before running, and won't double-charge if the connection drops.

**When to use it**: Add this component whenever your game card has programmatic rules, scores, saves, or needs buttons, keyboard controls, and AI moves to share the same validation. The other four official components install it automatically. Skip it for pure text adventures with no coded rules.

![Rule validation, chat save sync, and deterministic replay managed by community/game-core.](media/cover.webp)

*Rule validation, chat save sync, and deterministic replay managed by `community/game-core`.*

## Install

Sign in with an account that can access the component catalog, then run these commands from the parent folder of your card (replace `my-game` with your folder name):

```sh
hearthroom component add community/game-core --dir my-game
hearthroom component verify my-game
```

The CLI records the installed version and path in `hearthroom.lock.json`. Keep this file with your card so everyone gets the exact same version.

## Minimal example

Requires Node.js 24 or later. Save the script below as `my-game/demo-counter.mjs` to test a simple counter rule locally using an empty object in place of the SDK:

```js
import { readFile } from 'node:fs/promises';

const lockUrl = new URL('./hearthroom.lock.json', import.meta.url);
const { components } = JSON.parse(await readFile(lockUrl, 'utf8'));
const core = components.find(({ id }) => id === 'community/game-core');
if (!core) throw new Error('Install community/game-core first.');

const { createGame } = await import(new URL(`${core.dir}/dist/index.mjs`, import.meta.url));
const game = createGame({
  id: 'demo-counter',
  saveVersion: 1,
  initial: () => ({ tokens: 0 }),
  commands: {
    collect: {
      description: 'Collect one token',
      schema: { type: 'object', additionalProperties: false },
      apply(state) {
        state.tokens += 1;
        return [{ type: 'token:collected' }];
      },
    },
  },
}, {}, { seed: 'counter-demo' });

const move = game.dispatch('collect', {});
if (!move.ok) throw new Error(move.error);
console.log(game.state.tokens); // 1
```

Run it and you will see `1` in your terminal:

```sh
node my-game/demo-counter.mjs
```

### Wiring it to your UI

When your card launches in the app, pass the provided `sdk` and your generated `assetManifest` into `createGame(definition, sdk, { assetManifest })` (see the [Harbor launch example](../../cards/harbor/launch.mjs)).

Subscribe to `game.on('state:change', () => render(game.state))` to keep your screen up to date. If your game uses saves, wait until `await game.save.restore()` returns `true` before enabling input. When the player chooses to start a new run, call `game.save.startNew()` and enable input once it returns `true`. With `{ slots: true }`, that button calls `await game.slots.startNew()` instead; keep `game.save.startNew()` for the game your card starts by itself when it opens without a save.

## API

### `createGame(definition, sdk, options)`

Creates a game instance bound to your rule definition, environment SDK, and asset manifest.

| Parameter | Required | Description |
|---|---|---|
| `definition` | Yes | Your game spec containing `id`, `saveVersion`, `initial()`, and `commands` |
| `sdk` | Yes | The SDK provided by the game environment; pass `{}` for local rule tests |
| `options` | No | Extra settings such as `{ seed }` for local replay or `{ assetManifest }` at runtime. `{ slots: true }` keeps each game in a save slot (see the FAQ); `{ slots: { label(state) } }` also names it. `{ slots: { max: 8 } }` lets the game use fewer than the card's 10 save keys (see the FAQ). |

### Common methods and properties

| Member | Description |
|---|---|
| `game.dispatch(name, args)` | Validates and applies a command, returning `{ ok, error }` |
| `game.state` | Current game state as a JSON object |
| `game.on('state:change', fn)` | Runs your callback after a move or restore so you can re-render |
| `game.log()`, `game.replay(log)`, `hashState(state)` | Export action logs, replay from the same start, and compare state hashes to debug issues |
| `game.turn.run(steps)` | Runs AI steps directly when the player acts; do not display pre-turn estimates or caps—actual charges are shown in the platform card operation records |
| `game.turn.resume({ manual: true })` | Rechecks a paid turn whose delivery outcome was uncertain after the player clicks to verify |
| `game.turn.stop()` | For a stop button of your own: stops the call on its way, which is charged for what it used, and sends nothing after it. A step with a default move plays that move; otherwise `game.turn.retry()` goes on from the stopped step. Returns `false` when nothing is under way. If an `ai.call` ends as `unknown` (the answer was lost), make the same call again with the game unchanged: it brings the first answer back and is not charged twice |
| `game.save.continueFromSave()` | After a turn throws `unsaved_progress` (paid turns after the save cannot be replayed, for example `replay: 'none'` steps), goes on from the save; run the turn again afterwards |
| `game.save.restore()`, `game.save.startNew()`, `game.save.checkpoint()` | Load the current chat's save, start a fresh run, or write a checkpoint |
| `game.save.failure()`, `game.save.retry()`, `game.save.waiting()` | A finished turn the platform did not save still counts. `failure()` returns `{ code, full, message, tries }` until it is saved, otherwise `null`; the game saves again by itself, and `retry()` tries now. A next step may be refused before it is sent (`error.sent === false`, nothing charged); the player can retry it once the turn is saved. `waiting()` tells whether writes wait for the platform's limit. Events: `save:failed`, `save:recovered`, `save:waiting`, `save:caught-up` |
| `game.assets.url(key)`, `game.assets.preload(group)` | Look up an asset URL from the manifest or preload a group of assets |
| `game.locked` | Indicates the core locked progress due to a newer save or unverified state |
| `TURN_ERROR_CODES` | Codes on errors `game.turn.run()` throws (`err.code`); `err.sent === false` means the call never reached the model |
| `game.slots.list()`, `saveAs(key?)`, `load(key)`, `startNew()`, `remove(key)`, `usage()` | With `{ slots: true }`: list the save slots, save a copy of the game being played, load a save into this chat's autosave, start over, delete a slot (`'legacy'` deletes 1.x saves), count the 10 slots |
| `definition.channel` | With `{ slots: true }` on a host that has the card stream: AI seats remember through the platform, and saves, loads and new games move their memory with the game (see the FAQ) |

For full integration details, see the [Integration guide](./AGENTS.md) and [TypeScript types](../../contracts/game.d.ts).

## FAQ

**Why does replaying the same log produce a different result?**
All state and command arguments must be JSON-serializable. Whenever a rule needs randomness, use `ctx.rng` instead of `Math.random()` so replays stay deterministic.

**What does a paid AI turn require, and what if the result is uncertain?**
Paid turns require writable saves, verified progress for the current chat, and the SDK features used by that step. If delivery is uncertain, keep the unconfirmed state and call `game.turn.resume({ manual: true })` when the player asks to recheck.

**How do I keep hidden game information out of the AI's context?**
Leave secrets out of model inputs. For steps involving hidden data, set `replay: 'none'` and pass only the fields the AI is supposed to know.

**What should the UI do when `game.locked` is set?**
This means the core detected newer progress or could not verify the save. Ask the player in plain text to reload the page, or leave and reopen the card.

**Does this component render any visuals?**
No. Build your UI with plain HTML/DOM, or pair it with `official/engine-phaser` (2D) or `official/engine-three` (3D).

**What happens to old saves if I replace my card's game?**
Saves belong to the game `id` in your definition. If you give the card a game with a different `id`, saves from the old game are ignored and the new game's first save overwrites them. Keep the same `id` (and raise `saveVersion` with `migrate`) when you want players to keep their progress.

**How do AI seats remember without the save holding their history? (1.3.0)**
Give the definition `channel` (for a table game, `tableChannel()` from `community/multi-context-table` 1.4.0) and use `{ slots: true }`. Before each AI call the core writes what the game recorded since into the conversation's card stream, and each seat's context reads its part from there. `saveAs` pins the stream in the copy, `load` brings every seat back to that save (a save from another chat, or one whose pin was pushed out, starts the seats fresh from the game's own record), a new game starts an empty stream, and deleting or overwriting a save drops its pin, so nothing no save points at is kept. A seat whose history no longer fits its model is refused before anything is charged, with `row.reason === 'context_full'`. On a host without the stream nothing changes.

**How do save slots work?**
Pass `createGame(definition, sdk, { slots: true })`. Each chat plays one slot, its autosave, written every turn. `game.slots.saveAs()` copies that game into another slot that later turns never change; `game.slots.load(key)` copies a save back into this chat's autosave, so the save can be loaded again, from any chat. Saves are compressed, one game per slot, 10 slots per card. Old 1.x saves are listed as one row the player can delete; they cannot be continued. Without the option nothing changes. `game-turn-ux` draws a ready-made panel with `renderSlots`. `{ slots: { label: (state) => 'Day 2, night' } }` names the game from its state at every save, so the autosave and the copies made from it read that and not a turn number. `{ slots: { max: 8 } }` stops taking new slots once the card uses 8 save keys, its own keys included; `usage()` and the full state follow it, and slots already there stay usable. Up to 8 leaves room to take a call back when its page goes away with every slot taken. Tell players before you lower it on a published card. If a paid result was lost, or the last chat reply was deleted or rewritten, a game may refuse to go on: the player reloads the page, then loads another save or starts a new game, and plays on in the same chat. The autosave of the game that stopped cannot be continued, so suggest saving a copy now and then. A game that cannot go on can be replaced this way for two minutes after the page opens; past that, `load()` and `startNew()` are refused, so ask the player to reload once more and load right away. A game that can go on has no such limit. While a result is still awaited, the player retries first.
