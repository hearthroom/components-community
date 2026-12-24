# AI waiting screen

While players wait for the AI to reply, this shows a waiting panel wherever you choose: what is happening, how many seconds have passed, short lines that take turns, and small buttons to play with. If the reply fails, it switches to the platform’s own buttons, such as retry or change model.

It sends no messages and never retries on its own. You supply the short lines and the small buttons.

**When to use it**: Full-page cards that make players wait for AI replies. If you run AI turns with `official/game-core` and only need a one-line status, use `community/game-turn-ux`. The regular chat page already shows a waiting indicator, so it doesn’t need this.

![A waiting screen shown with wait-stage, with a timer, a short line and small buttons](media/cover.webp)

*A waiting screen shown with wait-stage, with a timer, a short line and small buttons*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/wait-stage --dir my-game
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
hearthroom component add community/wait-stage --dir my-game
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
  const { createWaitStage } = await use('wait-stage');
  const waitStage = createWaitStage({
    sdk,
    banters: ['The fire crackles in the hearth.', 'A bell rings somewhere far away.'],
    interactions: [{ id: 'tea', label: 'Pour a cup of tea', reply: 'The scent of tea slowly fills the air.' }],
  });

  sdk.stage.open('content');
  const root = sdk.stage.el();
  waitStage.mount(root);

  const button = document.createElement('button');
  button.textContent = 'Simulate an 8-second wait';
  button.style.minHeight = '44px';
  button.onclick = () => {
    waitStage.start('thinking');
    setTimeout(() => waitStage.stop(), 8000);
  };
  root.append(button);
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code. In real use, once you pass `sdk` the panel appears when the AI starts replying and closes when it finishes, so you don’t call `start()` or `stop()` yourself.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** One button. Press it and “AI is thinking” appears above it. The seconds start showing after three, “Pour a cup of tea” brings up a reply, and the panel closes after eight seconds.

## API

### `createWaitStage(options)`

All options are optional.

| Option | Default | Description |
|---|---|---|
| `sdk` | None | Tells the component when the AI starts and finishes. With neither `sdk` nor `game`, you can only use `start()` and `stop()` by hand. |
| `game` | None | A `game-core` game. The panel follows its AI turns. |
| `recovery` | `'auto'` | Whether to show the platform’s buttons on failure. With `'auto'`, they are hidden when you pass `game`. |
| `banters` | `[]` | Short lines shown in turn. They can also be split by phase: `{ default, preparing, summarizing, thinking, writing }`. A phase with its own list uses only that list. |
| `interactions` | `[]` | Small buttons: `{ id, label, reply, onTap }`. `reply` is the response after a tap, as text or a function. |
| `elapsedThresholdSec` | `3` | Seconds to wait before the timer shows. |
| `rotateMs` | `3800` | How often the short line changes. |
| `locale`, `copy` | The player’s language | Interface language and text. |
| `onStateChange(state)`, `onInteraction(item, ctx)` | None | Called when the state changes and when the player taps a small button. |

| Member | Description |
|---|---|
| `mount(container, { mode, renderSlot })` | Draws the waiting panel and returns a function that removes it. `mode` is `'card'` (stacked), `'bar'` (in a row) or `'overlay'` (stacked with a shadow). `renderSlot(element, state)` lets you add your own content and is called every second while waiting. |
| `start(phase, options?)`, `stop()` | Show and hide by hand. The phases are `preparing`, `summarizing`, `thinking` and `writing`. |
| `setPhase(phase)`, `setPreview(text, ms)` | Change phase; show a line briefly. |
| `setOutcome(outcome)`, `dismissOutcome()` | Show or hide the failure screen. |
| `nextBanter()`, `triggerInteraction(id)` | Move to the next line; trigger a small button. |
| `await act(action)` | Runs an action on the failure screen. Call it from the player’s click. |
| `getState()`, `dispose()` | Current state; shut down. |

`createWaitStageCore(options)` is the version without a screen.

## Errors

`act()` does not throw. When it fails it returns `{ ok: false, code }`. Failures reported by the platform also show on screen, while `RECOVERY_DISABLED` and `INVALID_ARGS` are only returned:

| `code` | Cause and fix |
|---|---|
| `BUSY` | The previous action has not finished. |
| `NOT_SUPPORTED` | The platform does not offer this action. |
| `RATE_LIMITED` | Too many presses. Wait a moment and try again. |
| `RECOVERY_DISABLED` | You passed `game` or turned off `recovery`. Set `recovery: true` if you want the platform’s buttons. |
| `INVALID_ARGS` | No action was given, or the component is already shut down. |

`mount()` throws a `TypeError` if the element does not exist. Errors inside `renderSlot` or `onTap` are thrown straight through.

## Limits and FAQ

**Why is nothing visible after mounting?**
The panel is hidden when there is nothing to wait for. It appears when the AI starts replying.

**The waiting panel never closes?**
After calling `start()` by hand, you have to call `stop()` yourself. When sending a message, use `try { … } finally { waitStage.stop() }` so the panel closes even if the message is blocked. Close the failure screen with `dismissOutcome()`.

**Why doesn’t `'overlay'` cover the screen?**
It only adds a shadow and a stacking level. To cover the whole page, give the outer container `position: fixed`.

**Content from `renderSlot` keeps piling up?**
It is called every second, so replace the content instead of adding more elements.

**What should I do when leaving?**
Call the function returned by `mount`, then call `dispose()`.
