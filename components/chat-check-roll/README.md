# Dice checks

A dice card. The player presses a button, code decides success or failure from the character’s ability and the difficulty, and the result is sent into the chat so the AI writes on from it. Code works out the result, so the AI cannot change it.

It supports three rule systems, d20, 2d6 and d100, and can also draw one entry from a table of your own. By default, neither the player nor the AI sees the difficulty.

**When to use it**: Tabletop-style and adventure cards where success depends on ability and luck. If you only need a random number, `community/game-rng-kit` is enough.

![A card showing a successful lockpicking check](media/cover.webp)

*A card showing a successful lockpicking check*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/chat-check-roll --dir my-game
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
hearthroom component add community/chat-check-roll --dir my-game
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

**3. Create `my-game/assets/game/main.mjs` with this code.**

```js
export async function start({ sdk, use }) {
  const { createCheckRoller } = await use('chat-check-roll');

  sdk.stage.open('content');
  const root = sdk.stage.el();
  root.innerHTML = '<div></div><p></p>';
  const [box, door] = root.children;

  const roller = createCheckRoller({ seed: 'lock-2', sdk });
  roller.mount(box, {
    label: 'Lockpicking',
    system: 'd20',
    stat: 3,
    statLabel: 'Dexterity',
    modifiers: [{ label: 'Rusty tools', value: -1 }],
    dc: 12,
    triggers: {
      success: { effect: 'The lock opens without a sound', stateDelta: { doorOpen: true } },
      failure: { effect: 'The lock is stuck' },
    },
  }, {
    onRoll: ({ internal }) => {
      door.textContent = internal.stateDelta?.doorOpen ? 'Door: open' : 'Door: closed';
    },
  });

  sdk.on('dispose', () => roller.destroy());
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** A check card titled “Lockpicking”, showing Dexterity +3 and Rusty tools −1. Press “Roll check” and you get 13, a success, and the line below changes to “Door: open”. Then press “Send check result” to send the line below as the player and ask the AI to continue:

> [Check Result] Lockpicking (Success, narrow margin; The lock opens without a sound)

The local preview does not really send it, and you cannot see the chat input box there. Push to a private card to see it. The example uses a fixed seed, so the result is the same every time.

## API

### `createCheckRoller(options)`

| Option | Default | Description |
|---|---|---|
| `seed` | A fixed string | The random seed. Without it, every page load gives the same result; in a real card, use a value that differs for each conversation. |
| `rng` | None | Your own random source, with `next()` and `int(max)`. When given, `seed` is ignored. |
| `sdk` | None | The platform interface. Required to send results or fill the input box. |
| `locale`, `copy` | The player’s language | The interface language, and text to override. |
| `maxHistory` | `50` | How many rolls to keep in the history. |

| Member | Description |
|---|---|
| `roll(check)` | Works out the result without showing a card. |
| `mount(element, check, options)` | Puts a check card inside an element. |
| `formatPrompt(result)` | Builds the line to send to the AI. |
| `history()` | The roll history, newest last. |
| `destroy()` | Removes all cards. |

### Check fields

| Field | Description |
|---|---|
| `label` | Required. The name of the check. |
| `system` | `d20` (default), `2d6`, `d100`, `opposed`. `opposed` compares your roll with an opponent’s; if you give a `table`, it instead picks the table row that matches your total. |
| `stat`, `statLabel`, `modifiers` | The ability value, its name, and up to 16 modifiers `{ label, value }`. |
| `dc` | The difficulty. `d20` has to meet or beat it. For `d100` it is the skill value, and the roll has to be at or under it. For `2d6` it is the threshold for full success, 10 by default. |
| `opponentStat`, `opponentModifiers`, `opponentExpr` | The opponent’s ability value, modifiers and dice for `opposed`. Rolls `1d20` by default. |
| `stance` | `normal`, `advantage`, `disadvantage`. |
| `partialMargin`, `partialAt` | How close a miss still counts as a partial success; the partial success threshold for `2d6`, 7 by default. |
| `critSuccessOn`, `critFailureOn` | Change the rolls that count as a critical success or critical failure. `null` turns them off. |
| `triggers` | `{ effect, stateDelta }` for each outcome. `effect` is a line the player and the AI see; `stateDelta` is only for your code. |
| `firewall` | `true` by default, which hides the difficulty. With `false`, the difficulty is shown and sent too. |

`triggers` accepts `critSuccess`, `success`, `partial`, `failure` and `critFailure`.

### Card options

| Option | Description |
|---|---|
| `onRoll(result)` | Called after a roll. `result.internal` holds the difficulty and `stateDelta`; do not display it. |
| `onSend(prompt)`, `onFill(prompt)` | Called after sending, or after filling the input box. |
| `fillInput` | `true` adds a “Fill chat input” button, so the player can edit before sending. |
| `allowReroll` | `true` allows rolling again. |
| `rollDurationMs`, `reducedMotion` | How long the dice animation lasts, 520 ms by default; whether to turn the animation off. |

`resolveCheck`, `mountCheckCard`, `formatCheckPrompt` and `createSeededRng` are also exported. Use them on their own when you do not need a history.

## Errors

Wrong settings throw a `TypeError` or `RangeError`. The message starts with `chat-check-roll:`:

| Message | Cause and fix |
|---|---|
| `check spec requires a non-empty label` | `label` is missing. |
| `unsupported system …`, `unsupported stance …` | The name of the system or stance is misspelled. |
| `opposed table must be a non-empty array …` | The `table` is empty. Leave the field out if you don’t use a table. |
| `partialAt cannot exceed dc/fullAt` | The partial success threshold is higher than the full success one. |
| `resolveCheck requires options.rng (preferred) or options.seed` | `resolveCheck` or `mountCheckCard` was used on its own without a random source. |

## Limits and FAQ

**Why does every reload roll the same result?**
The seed has not changed. In a real card, build `seed` from values that change, such as the conversation and turn numbers.

**Does the AI learn the difficulty?**
Not by default. Only success or failure, the size of the margin and `effect` are sent. `effect` is sent as written, so do not mention things that did not happen. For example, “the trap was not triggered” tells the player there is a trap.

**Does the result change the game state by itself?**
No. Read `result.internal.stateDelta` in `onRoll` and let your code decide what to change.

**Are results saved?**
No. A reload clears the cards and `history()`. To keep results, save them yourself, for example in the state of `game-core`.
