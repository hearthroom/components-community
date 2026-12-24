# Pre-game seat setup

A seat list for before the match: which seat the player takes, how many AI players join, and which model and style each one uses. Every seat can also go to an AI while the player watches.

It only arranges seats. It does not start the game or call any AI. Seats and styles are not saved and return to the defaults when reopened; the platform remembers the model choices.

**When to use it**: Board games, card games or deduction games with several AI players. You don’t need it when there is only one AI opponent, or when players don’t need to choose models.

![Pre-game seats shown with ai-player-roster, with a model and style choice for each AI](media/cover.webp)

*Pre-game seats shown with ai-player-roster, with a model and style choice for each AI*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/ai-player-roster --dir my-game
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
hearthroom component add community/ai-player-roster --dir my-game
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

**Add two more files, one for each AI.** `my-game/contexts/bot-2.json`:

```json
{ "id": "bot-2", "name": "AI 2", "preset": "contexts/starter.preset.json", "history": "none" }
```

Write `my-game/contexts/bot-3.json` the same way, changing every `2` to `3`. `starter.preset.json` is a file the new card already has. For a real card, give each AI its own settings; `community/context-kit` can generate them.

**3. Create `my-game/assets/game/main.mjs` with this code.**

```js
export async function start({ sdk, use }) {
  const { createRoster } = await use('ai-player-roster');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div></div><button style="min-height:44px">Start</button><p></p>';
  const [lobby, begin, note] = root.children;

  let bots = '';
  const roster = createRoster({
    sdk,
    minPlayers: 2,
    maxPlayers: 3,
    slots: [
      { seatId: 's1' },
      { seatId: 's2', contextId: 'bot-2' },
      { seatId: 's3', contextId: 'bot-3' },
    ],
    personas: [{ id: 'bold', label: 'Bold' }, { id: 'calm', label: 'Calm' }],
    onChange: (state) => {
      begin.disabled = state.seats.filter((seat) => seat.kind !== 'empty').length < 2;
      // Re-read models only when the list of AI seats changes, to avoid an endless loop
      const now = state.seats.filter((seat) => seat.kind === 'bot').map((seat) => seat.seatId).join();
      if (now !== bots) {
        bots = now;
        queueMicrotask(() => roster.syncFromHost());
      }
    },
  });

  await roster.mount(lobby);
  begin.onclick = () => {
    note.textContent = roster.getState().seats.map((seat) => `${seat.seatId}: ${seat.kind}`).join(' / ');
  };
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** Two seats: You and AI 1. “Add AI player” adds a third seat, and you can change each AI’s style and model. Press “Start” to list the current seating below.

## API

### `createRoster(config)`

| Option | Default | Description |
|---|---|---|
| `slots` | Required | The seat list: `{ seatId, contextId, allowHuman }`. Only a seat with a `contextId` can hold an AI. The player takes the first seat; to move them, set `allowHuman: true` on that seat and `false` on the first. At most one human. |
| `minPlayers`, `maxPlayers` | Required | The fewest and most players. |
| `personas` | Required | Styles: `{ id, label, hint, promptVars }`. May be an empty array. |
| `sdk` | None | Used to read and change models. |
| `defaultActiveBots` | `1` | How many AI players there are at the start. |
| `allowSpectate` | `true` | Whether to show the watch-only switch. |
| `requiresTools` | `false` | Set to `true` if the game needs the AI to use card tools; models that can’t are disabled. This affects only the component’s own menu. |
| `locale`, `copy` | The player’s language | Interface language and text. |
| `onChange(state)` | None | Called when the seats change. On creation, it is also called once for each AI seated. |

Seats and screen:

| Member | Description |
|---|---|
| `await mount(element)` | Draws the seat list, clearing whatever the element already held. |
| `getState()` | `{ spectating, seats }`. Each seat has `seatId`, `kind` (`human`, `bot`, `empty`), `name`, `modelName`, `personaId` and more. |
| `addBot(seatId?)`, `removeBot(seatId)` | Add or remove an AI. Returns `true` on success. |
| `setSpectating(on)`, `setSeatPersona(seatId, personaId)` | Switch watch-only mode; change a style. |
| `seatVars(seatId)` | This AI’s style data, to send along when you call the AI. |
| `markSeatError(seatId, code)` | Marks the seat with “This model can’t play this step”. Pass `null` to clear it. |
| `unmount()` | Removes the screen and shuts the component down. It can’t be used afterward. |

Models (all need `await`):

| Member | Description |
|---|---|
| `syncFromHost()` | Re-reads each AI’s current model. |
| `pickModel(seatId)` | Opens the model menu and returns after the player chooses. Call it from the player’s click. |
| `setSeatModel(seatId, modelId)`, `listModels(seatId)` | Set a model directly; list the available models. `null` follows the main chat. |
| `randomizeSeatModels()`, `clearSeatModels()` | Give every AI a random model; set them all back to following. |

`createRosterCore(config)` is the version without a screen. `groupModels`, `rosterView`, `modelMenuView`, `rosterLocale`, `rosterCopy` and `ROSTER_TEXT` are exported too; you only need them to draw your own seat table.

## Errors

Wrong settings throw a `TypeError` straight away. The message starts with `ai-player-roster:`:

| Message | Cause and fix |
|---|---|
| `slots must list at least one seat`, `slot N needs a unique seatId` | There are no seats, an ID is repeated, or an ID uses characters other than English letters, digits, `_` and `-`. |
| `need 1 <= minPlayers <= maxPlayers <= number of slots` | The player range is wrong. |
| `personas need id and label` | A style is missing its ID or name. |
| `mount needs an element` | The element you passed does not exist. |

Adding or removing a seat returns `false` when it fails. Model operations do not throw; they return `{ ok: false, error }`:

| `error` | Cause and fix |
|---|---|
| `INVALID_ARGS` | The seat is not an AI, has no `contextId`, or `unmount()` has already been called. |
| `NOT_SUPPORTED` | The platform can’t change the model for a single AI. |
| `NO_MODELS` | No models are available. |
| `MODEL_UNSUPPORTED` | This model can’t be used. The seat shows a notice. |

When `pickModel()` returns `cancelled: true`, the player closed the menu.

## Limits and FAQ

**An AI’s model stays on “Loading”?**
You need to call `syncFromHost()`, and call it again after adding a new AI. The example does this for you. Don’t call it on every `onChange`, or it loops forever.

**Can models be changed after the game starts?**
Yes, but don’t call `unmount()` first. Hide the seat list, then call `pickModel(seatId)` later.

**I removed an AI and the others were renamed?**
Names are numbered in order. Use `seatId` to keep track of who is who.

**How does watch-only mode arrange seats?**
An AI takes over the player’s seat, or the seat is left empty if it has no `contextId`. Then AI players are added until there are at least two, or `minPlayers` if that is more. They stay after you turn watch-only mode off.
