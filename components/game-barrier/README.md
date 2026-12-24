# Back button and error notices

A full-page game covers the whole chat page, so even the site’s back button is out of sight. This component adds what players need: a button back to the chat, a “Back to game” entry after closing, a notice when the AI did not finish, and choices when no save is found. All five languages are built in, and the colors follow the chat page.

It does not handle game rules, and it does not show progress while the AI is thinking.

**When to use it**: Game cards that open to a full page. A card that only shows a small card inside a message, without opening a full page, does not need it.

![The “Back to game” entry above the message box after closing a full-page game](media/back-to-game.webp)

*The “Back to game” entry above the message box after closing a full-page game*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/game-barrier --dir my-game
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
hearthroom component add community/game-barrier --dir my-game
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
export async function start({ sdk, manifest, url, use }) {
  const { createGame } = await use('game-core');
  const { createBarrier } = await use('game-barrier');
  const { default: definition } = await import(url('game/definition.mjs'));
  const game = createGame(definition, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const stage = sdk.stage.el();
  const root = document.createElement('div');
  root.style.cssText = 'position:relative;height:100dvh;padding:12px';
  stage.replaceChildren(root);

  const view = document.createElement('div');
  view.innerHTML = '<p></p><button style="min-height:44px">Collect</button>';
  const [count, button] = view.children;
  const draw = () => {
    count.textContent = game.state.count + ' / 5';
    button.disabled = game.state.count === 5;
  };
  button.onclick = () => {
    if (game.dispatch('collect', {}).ok) game.save.checkpoint();
  };
  game.on('state:change', draw);

  const barrier = createBarrier({
    sdk,
    game,
    root,
    mount: () => { root.append(view); draw(); },
    unmount: () => view.remove(),
    onNewGame: () => game.save.startNew(undefined, { replace: true }),
  });
  root.append(barrier.closeButton());

  if (!(await game.save.restore())) game.save.startNew();
  await barrier.whenPlayable();
  root.append(view);
  draw();
  barrier.mounted();
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** A back button at top left, with “0 / 5” and “Collect” below. The back button returns you to the chat, where “Back to game” appears above the message box; press it to keep playing.

## API

### `createBarrier(options)`

| Option | Required | Description |
|---|---|---|
| `sdk`, `game` | Yes | The platform interface and the game made by `game-core`. |
| `root` | Yes | The outer element of the game screen. Notices are drawn over it. Give it `position: relative` or `absolute`. |
| `mount()`, `unmount()` | Yes | Put up and take down the game screen. `mount()` is called again when the player returns through “Back to game”. |
| `onNewGame()` | No | Starts a new game. Only when you pass it do “Restore from chat history” and “Start a new run” appear when no save is found. Return `false` if the game cannot be started. |
| `onRetry()` | No | Adds a “Try again” button when an AI reply in the ordinary chat is confirmed not to have been sent. |
| `needs` | No | The features the game cannot do without. The default is `['contexts']`. A card that uses only the ordinary chat and makes no extra AI calls passes `[]`. |
| `canRestore()` | No | Return `false` to hide the restore option for the moment. |
| `onStripChange(height)` | No | Called when the restore strip at the top appears or goes away. `height` is its height. |
| `text` | No | Overrides strings in `BARRIER_TEXT`. |
| `errorPrefix` | No | The start of error codes. The default is `HR`. |

### The returned object

| Member | Description |
|---|---|
| `closeButton({ className, onClose })` | A button back to the chat. Pressing it runs `onClose` first, then puts the game away. |
| `await whenPlayable()` | Continues only once the game can be played. While it cannot, it waits here and shows a notice. |
| `mounted()` | Tells the component that the game screen is up. |
| `offerRestore()`, `offerHistoryRestore()` | Open the restore dialog yourself, or show the restore strip at the top. |
| `blocked`, `restoreOffered` | Whether a notice is covering the game, and whether the player is being asked about restoring. |

Order matters: call `createBarrier` before `game.save.restore()`, so that a step left unfinished can be picked up after a reload.

## Errors

The component handles these cases for you, so you do not build screens for them:

| Case | What the player sees |
|---|---|
| This card or chat cannot call the AI | A full-page notice and a button back to the chat. `whenPlayable()` keeps waiting. |
| An AI reply in the ordinary chat fails or its result is uncertain | Whether credits were charged, and “Back to game”. When it is confirmed unsent and you passed `onRetry`, there is also a “Try again” button. |
| No save is found for this chat | “Restore from chat history” and “Start a new run”. With `game-core` 1.9.12 or later, the restore button appears only after it is confirmed that the game can be picked up. Only when you pass `onNewGame`. |
| The chat history may hold earlier progress | A strip at the top that does not interrupt the game. |

Every notice carries a short code, such as `HR-NO-CREDITS`, which players can include when they report a problem.

Handle these two cases yourself:

- When `game.locked` has a value, ask the player in words to reload the page.
- When an AI call in a game step fails (the result of `game.turn.run` is not `applied`), no notice appears. Show it on your screen, or pair this with `community/game-turn-ux`.

## Limits and FAQ

**The notice is in the wrong place or does not cover everything?**
Check that `root` has `position: relative` or `absolute`, and that its height is that of the whole game screen.

**“Back to game” does not appear after closing the game?**
The game was closed with `sdk.stage.close()`. Use `closeButton()` instead, which puts the screen away and places the entry.

**The restore strip covers the title at the top of the game?**
Set the CSS variable `--hr-game-strip-top` on `root` to the height of the title.

**Why does “Restore from chat history” not appear?**
The full progress cannot be worked out from the history of this chat. It does not appear in games where every AI step is set to `replay: 'none'`, such as games using `community/multi-context-table`.

**If I pass `onNewGame`, do I still need my own “no save” screen?**
No. Do not restore automatically in the background either, or it will clash with the choice the component offers.
