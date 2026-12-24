# Title and result screens

Four screens every small game needs: title, pause, result and loading. Buttons, difficulty choice, how-to-play notes, save code export and import, and result copying are already built.

It only handles the screens. Your code decides how the game plays, how it scores and when it pauses.

**When to use it**: Full-page games with a beginning and an end. For a top bar during play, pair it with `community/game-hud-kit`. Chat-only cards don’t need it.

![A game title screen shown with game-flow-shell, with difficulty, how to play and a start button](media/cover.webp)

*A game title screen shown with game-flow-shell, with difficulty, how to play and a start button*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/game-flow-shell --dir my-game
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
hearthroom component add community/game-flow-shell --dir my-game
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
  const { createFlowShell } = await use('game-flow-shell');

  sdk.stage.open('full');
  const root = document.createElement('div');
  root.style.height = '100dvh';
  sdk.stage.el().append(root);
  root.innerHTML = '<p></p><button data-act="pause" style="min-height:44px">Pause</button> <button data-act="end" style="min-height:44px">End this run</button>';
  const score = root.querySelector('p');

  let points = 0;
  const play = () => {
    points = Math.ceil(Math.random() * 100);
    score.textContent = `Score ${points}`;
  };

  const shell = createFlowShell({
    container: root,
    sdk,
    title: 'Lighthouse Defense',
    subtitle: 'Hold out until dawn',
    rules: ['You can act twice each turn.'],
    onStart: play,
    onRestart: play,
  });

  root.querySelector('[data-act=pause]').onclick = () => shell.openPause();
  root.querySelector('[data-act=end]').onclick = () => shell.showResult({
    outcome: 'victory',
    stats: [{ label: 'Score', value: points }],
  });
  shell.showTitle();
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** The title screen. Press “Start game” to show a score, “Pause” to open the pause menu, and “End this run” to see the result, where you can play again.

## API

### `createFlowShell(options)`

| Option | Default | Description |
|---|---|---|
| `container` | Required | The screens cover this element, so it needs a height. |
| `onStart({ mode, difficulty })` | Required | The player pressed start. `mode` is `'new'` or `'continue'`. The screen closes by itself when this finishes. |
| `onRestart()` | Required | The player pressed restart or play again. |
| `title`, `subtitle` | Empty | Game name and subtitle. |
| `rules` | `[]` | How-to-play lines. At most three are shown. |
| `difficulties`, `defaultDifficulty` | None, the first one | Difficulty levels: `[{ id, label }]`. |
| `game` | None | A `game-core` game. “Continue” and save codes appear only when you pass it. |
| `sdk`, `locale`, `copy` | The player’s language | Interface language and text. English if neither `sdk` nor `locale` is given. |
| `canContinue` | Checks for a save | Lets you decide whether to show “Continue”. |
| `autoRestore` | `true` | When “Continue” is pressed, loads the save first. |
| `confirmRestart` | `true` | Asks before restarting. |
| `showSaveTransfer`, `showBackToTitle` | `true` | Whether to offer save codes and a way back to the title. |
| `onPauseChange(paused)` | None | The pause menu opened or closed. |
| `onOpenSettings()` | None | The settings button appears only when you pass this. |
| `onSaveImport()` | None | Called after a save code is imported. |

| Member | Description |
|---|---|
| `showTitle()` | Shows the title screen. |
| `openPause()`, `closePause()` | Open and close the pause menu. |
| `showResult({ outcome, headline, grade, stats, summary, shareText })` | Shows the result. `outcome` is required: `'victory'`, `'defeat'` or `'complete'`. `stats` is `[{ label, value }]`. The copy button appears only with `shareText`. |
| `showLoading({ tip, progress })` | Shows the loading screen. `progress` runs from 0 to 100; `null` means unknown. |
| `await loadAssetGroup(group, options?)` | Loads a group of assets and shows progress. Options are `tips`, `tipIntervalMs`, `loader(report)`, `onLoaded()` and `waitForRetry`. |
| `hideAll()` | Closes the screen. |
| `setGame(game)`, `setLocale(locale)` | Change the game or the language. |
| `screen`, `paused`, `difficulty` | Which screen is showing, whether the game is paused, and the chosen difficulty. |
| `destroy()` | Removes it. |

It also exports the helpers `normalizeProgress`, `sanitizeOutcome`, `hasAvailableSave`, `formatResultStats`, `copyPlainText` and `flowLocale`, plus `FLOW_TEXT`, `OUTCOMES` and `FLOW_CSS_VARS` (color variables you can change).

## Errors

| Message or situation | Cause and fix |
|---|---|
| `createFlowShell requires a container element` | The container does not exist. Check that it is already on the page. |
| `createFlowShell requires an onStart callback`, `… onRestart callback` | A required function is missing. |
| `showResult outcome must be one of victory, defeat, complete` | `outcome` is misspelled. |
| `loadAssetGroup` fails | The screen offers “Retry loading”, but your `await` throws right away. Add `waitForRetry: true` to wait until the player’s retry succeeds before going on. |
| `onStart` or `onRestart` throws | The error is not passed on. The screen shows “That action did not complete. Please try again.” |

When a save code is wrong or no save is found, the screen tells the player.

## Limits and FAQ

**The pause menu is open but the game keeps running?**
Stop your game in `onPauseChange`. It is not called when the title or result screen opens, so check `shell.screen !== 'none'` as well.

**Can Esc open the pause menu?**
Esc only closes it. To open it with a key, listen for the key yourself and call `openPause()`.

**I load assets in `onStart` and the screen doesn’t close?**
Once a loading screen has been shown, it no longer closes by itself. Call `hideAll()` when loading is done.

**The screen doesn’t appear?**
The container has no height, or you used `sdk.stage.el()` directly. Add an element inside it and give that a height, as the example does.
