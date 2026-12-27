# Game rules and saves

Rules and saves for game cards. You write the opening state and a rule for each command; it checks that a command is allowed, updates the state, tells the screen to redraw and saves progress in this chat. A player pressing a button and the AI taking a move go through the same rules, so the AI cannot change the score however it likes.

It does not draw the screen. Build the screen with ordinary web elements, or pair it with `community/engine-phaser` (2D) or `community/engine-three` (3D).

A card keeps either this community version or `official/game-core`, not both. Other components work with either one (`hearthroom` 0.13.43 or later).

**When to use it**: Cards with scores, turns, winning and losing, saves, or an AI that has to follow the rules. A card that moves forward only through AI writing, with no rules in code, does not need it.

![The player and the AI collect coins under the same rules, and the progress is still there after reopening the page](media/cover.webp)

*The player and the AI collect coins under the same rules, and the progress is still there after reopening the page*

## Install

A new card made with `hearthroom game init` already includes the official version, so there is nothing to install. To switch to the community version, just install it; it replaces the official one:

```sh
hearthroom component add community/game-core --dir my-game
hearthroom media manifest my-game
```

Then connect three files. You do this once per card, not once per component.

1. `rules.json`: if the card has none, use the whole file from the minimal example. If it has one, add the `game-launch` rule to `rules` and set `pageMode` to `sandbox`. If it was `classic`, check your existing styles afterwards.
2. `welcome.md`: add a line with `⟦hearthroom-game-launch⟧`. Players do not see it. Add it to each alternate opening too.
3. `assets/game/main.mjs`: your code, written like the minimal example. If the example also has files in `contexts/` or a tool for `card.json`, add those too.

When the files are in place, refresh the asset list and open the preview. Do this again whenever you add, change or remove a file under `assets/`:

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

The error `Cannot read properties of undefined (reading 'url')` means the asset list has not been refreshed. If the opening shows `⟦hearthroom-game-launch⟧`, first make sure `rules.json` has the `game-launch` rule, then refresh the asset list. Check an existing card with `hearthroom card check`; `game check` is only for cards made with `game init`.

New to the `hearthroom` command? See the [install guide](https://cli.hearthroom.club/guides/install/).

## Minimal example

These steps start from an empty folder and give you something running in the local preview. No credits are used.

**1. Create a card and install the component.**

```sh
hearthroom game init my-game --engine dom --language en
hearthroom component remove official/game-core --dir my-game
hearthroom component add community/game-core --dir my-game
```

**2. Replace the whole of `my-game/rules.json`.** This rule starts your code and only needs to be written once.

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "Launch game",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

`contexts/starter.json` and the `collect` tool in `card.json` are already there when a card is created. In your own game, give the tool the same name as the command.

**3. Create `my-game/assets/game/main.mjs` with this code.**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const game = createGame({
    id: 'token-demo',
    saveVersion: 1,
    initial: () => ({ tokens: 0 }),
    commands: {
      collect: {
        description: 'Collect one token',
        sources: ['player', 'model'],
        schema: { type: 'object', additionalProperties: false },
        validate: (state) => (state.tokens < 5 ? null : 'Round complete'),
        apply(state) {
          state.tokens += 1;
          return [{ type: 'token:collected' }];
        },
      },
    },
    steps: {
      aiCollect: { version: 1, channel: 'context', context: 'starter', tool: 'collect', vars: (state) => ({ tokens: state.tokens }) },
    },
  }, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<p id="count"></p><button id="me">Collect one</button> <button id="ai">Ask AI to collect one</button><p id="note"></p>';
  const $ = (id) => root.querySelector('#' + id);

  const draw = () => {
    $('count').textContent = game.state.tokens + ' / 5';
    $('me').disabled = $('ai').disabled = game.state.tokens >= 5;
  };
  game.on('state:change', draw);

  $('me').onclick = () => {
    const move = game.dispatch('collect', {});
    if (move.ok) game.save.checkpoint();
    $('note').textContent = move.ok ? '' : move.error;
  };
  $('ai').onclick = async () => {
    $('ai').disabled = true;
    try {
      const { rows } = await game.turn.run([{ step: 'aiCollect' }]);
      $('note').textContent = rows[0].status === 'applied' ? 'AI collected one' : 'The AI move did not finish';
    } catch (err) {
      $('note').textContent = 'The AI move did not finish (' + err.code + ')';
    }
    draw();
  };

  if (!(await game.save.restore())) game.save.startNew();
  draw();
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** “0 / 5” and two buttons. Press “Collect one” and the number goes up by one. Press “Ask AI to collect one” and the AI adds one under the same rule, with “AI collected one” shown below. At 5, both buttons are disabled. The number is still there after a reload. The AI in the preview is simulated and uses no credits.

## API

### `createGame(definition, sdk, options)`

`definition` holds the rules of the game:

| Field | Required | Description |
|---|---|---|
| `id` | Yes | The game ID. Saves are tied to it, so do not change it after publishing. |
| `saveVersion` | Yes | The save version, a positive integer. When the shape of the state changes, add one and provide `migrate`. |
| `initial(seed)` | Yes | Returns the opening state. The state may hold only things that can be turned into JSON. |
| `commands` | Yes | The commands. Each has a `description`, a `schema` (the shape of its arguments), `sources` (who may use it: `player`, `model`, `system`), an optional `validate(state, args)` (a returned string is the reason for refusal) and `apply(state, args, ctx)`. |
| `steps` | No | The steps of an AI turn: `version`, `channel`, `context`, `tool`, `vars(state, input)` and an optional `fallback`. |
| `derive(state)`, `project(state)` | No | Work out values that need not be saved; decide what may be made public. |

`apply` changes the `state` it receives directly and must always return an array of events. When there are none, return `[]`. For randomness use `ctx.rng`, not `Math.random()`, so a replay gives the same result.

`options`: `assetManifest` is the asset list; `seed` fixes the random seed; `slots: true` turns on multiple save slots, and `slots: { label, max }` names saves and limits the number of slots (1 to 10).

### Running the game

| Member | Description |
|---|---|
| `game.state` | The current state. Read it only. |
| `game.dispatch(name, args)` | Runs a command and returns `{ ok, error }`. |
| `game.on(event, fn)` | Listens for an event and returns a function that stops listening. `state:change` fires after the state changes or a save is loaded. Events returned by commands arrive the same way. |
| `game.locked` | Why progress is locked, or an empty value when it is not. |
| `game.log()`, `game.replay(log)`, `hashState(state)` | Export the command log, replay it and compare states, for tracking down problems. |

### AI turns

| Member | Description |
|---|---|
| `await game.turn.run([{ step, input }])` | Runs 1 to 16 steps and returns `{ rows, charged }`. The `status` of each row is `applied` (done), `fallback` (the fallback result was used instead), `failed`, `stopped` or `unknown` (the result is not known yet). |
| `game.turn.stop()` | Stops the AI while it is running. What was already generated is charged in credits by usage. |
| `game.turn.retryable()`, `game.turn.retry()` | Check for failed steps and run them again. Finished steps are not repeated. |
| `game.turn.pending()`, `game.turn.resume({ manual: true })` | Check for steps whose result is not known yet, and verify them when the player presses a button. |

### Saves and assets

| Member | Description |
|---|---|
| `await game.save.restore()` | Loads the save of this chat. Returns `true` when one is loaded. |
| `game.save.startNew(seed?, { replace })` | Starts a new game. From your own “New game” button, pass `replace: true` so that it replaces the existing save. |
| `await game.save.checkpoint()` | Saves and returns `{ ok, reason }`. AI turns save by themselves; the player’s own actions don’t, so call it at moments such as clearing a stage or ending a turn. |
| `await game.save.restorable()` | Whether the game can be picked up again from the chat history: `true`, `false`, or `null` when it is not certain. Available from 1.9.12. Show a restore button only when it is `true`, and call `game.save.restore(undefined, { manual: true })` when it is pressed. |
| `game.save.continueFromSave()` | When `unsaved_progress` appears, continues from the save instead. |
| `game.slots.list()`, `saveAs(key?)`, `load(key)`, `startNew()`, `remove(key)`, `usage()` | Multiple save slots: list, save a copy, load, start new, delete and check usage. `slots` must be on. |
| `game.assets.url(key)`, `game.assets.preload(group)` | Get the URL of an asset, or load a group of assets ahead of time. |

Before showing the next day, pause input and call `await game.save.checkpoint(undefined, { critical: true })`. Continue only on `ok`. If it fails, show `code` and retry the same state without applying rewards again. `SAVE_TIMEOUT` means the write is unconfirmed after eight seconds and may still arrive. Waiting unnamed saves can share a newer checkpoint in the same game. Compare `requestedRevision` and `savedRevision` within that game. Named saves and paid records stay separate.

For details on save slots, the memory of multiple AIs and verification after a dropped connection, see the [development notes](https://github.com/hearthroom/components-community/blob/main/components/game-core/AGENTS.md) (in English).

## Errors

A command that breaks the rules does not throw. `game.dispatch` returns `{ ok: false, error }`:

| `error` | Cause and fix |
|---|---|
| `Unknown command` | The command name is misspelled or is not in `commands`. |
| `Command source is unavailable` | `sources` does not list this source, for example a command for the AI without `model`. |
| `Command arguments do not match the schema` | The arguments do not match `schema`. |
| The string you wrote in `validate` | The rules do not allow it. You can show it to the player as it is. |
| `Command must return an array of typed events`, `Expected a JSON value` | `apply` did not return an array of events, or the state holds something that cannot be turned into JSON. |

`game.turn.run` and `retry` throw when they fail. Tell the cases apart with `err.code`. `err.sent === false` means this step never reached the AI.

| `err.code` | Cause and fix |
|---|---|
| `BUSY` | The previous step is still running. Disable the buttons while it runs. |
| `not_ready` | No save has been loaded and no new game started. Finish `restore()` or `startNew()` first. |
| `invalid_plan` | The step name does not exist, or the number of steps is not between 1 and 16. |
| `capability_missing` | This card or chat cannot use AI or saves. Check `err.data.capability`. |
| `save_unavailable`, `save_over_budget` | The save cannot be read or written, or this game is too large. In the second case, ask the player to delete saves they no longer need. |
| `conversation_changed` | The player switched chats, so this step is discarded. |
| `newer_progress` | From 1.9.12. Another tab has newer progress, so this step was not sent. Ask the player to reload the page. |
| `unsaved_progress` | The progress made after the save cannot be picked up again. Let the player press a button that calls `game.save.continueFromSave()`. |
| `slots_full`, `slot_busy`, `slot_unreadable` | The save slots are full, that slot still has a result that is not settled, or that slot cannot be read. |

When `game.locked` has a value, ask the player to reload the page. If you would rather not build these messages yourself, install `community/game-barrier` and `community/game-turn-ux`.

If `conflicting sources for game-core` appears during installation, your `hearthroom` is 0.13.42 or earlier. Run `hearthroom upgrade` and install again. The card has not been changed and works as before.

## Limits and FAQ

**Why are some steps missing after a reload, or why is the game back at the start?**
`game.save.checkpoint()` wasn’t called after the player’s actions. In games with frequent input, don’t save every time: save after about 2 seconds of inactivity, or about every 10 seconds while input keeps coming, because the platform limits writes per minute. Also, `await game.save.restore()` when the page opens, and start a new game only if it returns `false`.

**Why does replaying the same log give a different result?**
The rules use `Math.random()` or the current time. Use `ctx.rng` for randomness, and pass the time in as a command argument.

**Can the AI see hidden information?**
The AI sees only what `vars` returns, so do not put the answer there. When the arguments of a step are themselves secret, also add `replay: 'none'`.

**What happens to old saves if I change the game `id`?**
They cannot be read, because it counts as a different game. If you only change the rules or the shape of the state, keep `id`, raise `saveVersion` and provide `migrate`.

**If the save is gone, can the game be picked up again from the chat history?**
Sometimes. The progress has to be fully worked out from the records of the AI turns. Commands made after the last AI turn, and steps set to `replay: 'none'`, are not in those records.

**How many save slots are there?**
10 per card, one game per slot. `saveAs()` stores a copy that later turns do not change. `load()` replaces the game being played in this chat.
