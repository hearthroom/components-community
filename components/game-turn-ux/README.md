# AI turn status bar

In a game built with `game-core`, this shows one status line while the AI acts: who is thinking, how many seconds to wait, why a turn failed, and buttons to retry or switch models. It hides when there is nothing to report.

It also handles failures: temporary problems are retried automatically first, and when the page is reopened it checks a turn whose result never arrived, without charging credits twice. Your game decides what the AI does and whose turn it is.

**When to use it**: Games that run AI turns with `official/game-core`. For short lines and small interactions while players wait, use `community/wait-stage`. A game with no AI turns does not need it.

![Three states shown by game-turn-ux: thinking, a countdown, and a failure with options to retry or switch models](media/cover.webp)

*Three states shown by game-turn-ux: thinking, a countdown, and a failure with options to retry or switch models*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/game-turn-ux --dir my-game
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
hearthroom component add community/game-turn-ux --dir my-game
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
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createTurnUx } = await use('game-turn-ux');

  const game = createGame({
    id: 'turn-demo',
    saveVersion: 1,
    initial: () => ({ coins: 10 }),
    commands: {
      collect: {
        description: 'Take one coin',
        sources: ['player', 'model'],
        schema: { type: 'object', additionalProperties: false },
        validate: (state) => (state.coins > 0 ? null : 'No coins left'),
        apply(state) {
          state.coins -= 1;
          return [{ type: 'coin:taken' }];
        },
      },
    },
    steps: {
      slime: { version: 1, channel: 'context', context: 'starter', tool: 'collect', vars: (state) => ({ coins: state.coins }) },
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div></div><button style="min-height:44px"></button>';
  const [slot, button] = root.children;

  const render = () => {
    button.textContent = `Take a coin · Coins left: ${game.state.coins}`;
    button.disabled = ux.getState().status !== 'ready' || game.state.coins === 0;
  };
  const ux = createTurnUx({ game, sdk, onStatusChange: () => queueMicrotask(render) });
  ux.renderBanner(slot);
  game.on('state:change', render);
  render();

  button.onclick = async () => {
    if (game.dispatch('collect', {}).ok) await game.save.checkpoint();
    if (game.state.coins > 0) await ux.execute([{ step: 'slime', actorLabel: 'Slime' }]);
  };
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code. `manifest` is the asset list, passed to `game-core`. `game-core` is already installed when you create a new card.

`steps` registers one thing the AI can do: `context` is the AI settings file in `my-game/contexts/`, `tool` is the command it calls, and `vars` is the data it gets to see. The `starter` and `collect` used in the example come with every new card. If you switch to your own command, write the same name in `tools` in `card.json` and in `tools` in the AI settings file.

Always run AI turns with `ux.execute()`. If you call `game.turn.run()` directly, the status bar does not react.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** A button that reads “Take a coin · Coins left: 10”. Press it once: you take a coin, the AI takes one too, and 8 are left. The fake AI in the local preview answers too fast for you to see “Slime is thinking…”. Change the preview command to `hearthroom game preview my-game --serve --mode limited-run` to see the countdown and the automatic retries.

## API

### `createTurnUx(options)`

| Option | Default | Description |
|---|---|---|
| `game` | Required | The game made with `createGame`. |
| `sdk` | None | Used to read the player’s language. Without it the interface is in English. |
| `onStatusChange(state)` | None | Called when the status changes, and once a second during a countdown. Use it to disable your action buttons. |
| `onSwitchModel(state)` | None | The “Switch model” button appears only if you pass this. Inside it you can call `pickModel()` from `community/ai-player-roster`. |
| `onSkip(state)` | None | The “Skip” button appears only if you pass this. Let the game go on inside it, for example by having your code move for the AI. Return `false` to keep the failure message. |
| `onOpenSlots()` | None | The “View saves” button appears only if you pass this. For games with multiple save slots. |
| `autoRetry` | See right | Automatic retries: `{ attempts: 2, toolFailures: 0, delaysMs: [1000, 3000] }`. `attempts` is the number of tries for problems such as a bad connection, up to 5; `toolFailures` is the number for when the AI does not follow the rules. `false` turns all of them off. |
| `autoCheck` | `true` | When the page is opened, the tab is shown again or the connection comes back, checks any turn whose result never arrived. |
| `barrier` | `false` | Set `true` when you also use `community/game-barrier`, which then shows progress locks and main chat failures. Leave it off if that component is not installed, or those situations are not shown at all. |
| `dismissible` | `true` | Whether a failure message can be closed. |
| `locale`, `copy`, `slotsCopy` | The player’s language | Interface language and text. |
| `errorPrefix` | `'HR'` | The start of error codes: a capital letter first, then capital letters or digits, up to 8 characters. Anything else falls back to `HR`. |
| `seatModel(state)` | None | Return the name of this AI’s model to put it in the error report. |

| Member | Description |
|---|---|
| `renderBanner(element)` | Puts the status bar at the top of this element and returns a function that removes it. |
| `await execute(steps)` | Runs an AI turn, for example `[{ step: 'slime', actorLabel: 'Slime' }]`. It can run several steps in a row. Returns `null` when a turn cannot run right now. |
| `getState()` | The current state; see the table below. |
| `await retry()`, `stop()` | Retries, or stops the running turn. |
| `await switchModel()`, `await skip()`, `dismiss()` | The same as pressing the matching button. |
| `await reconcile()`, `await recheck()`, `await continueFromSave()`, `refresh()` | Checks an unconfirmed turn, checks progress again, continues from the save, reads the state again. |
| `setInvalid(message)`, `clearInvalid()` | Shows or clears a notice such as “Something is still missing”. |
| `renderSlots(element, { onClose, label })` | Draws the save panel. The game must be created with `{ slots: true }`. |
| `reportText()`, `getRunLog()` | The text of the error report, and the steps run this time. |
| `text`, `slotsText`, `locale` | The text for the current language. |
| `dispose()` | Shuts it down. Remove the screen elements separately with the function `renderBanner` returned. |

`getState().status`:

| Value | Meaning |
|---|---|
| `ready` | The player can act. |
| `running` | The AI is acting. |
| `rate_limited` | Too many requests; counting down. |
| `invalid_input` | Shows the notice you gave with `setInvalid()`. |
| `insufficient` | Not enough credits. |
| `tool_unsupported` | The current model cannot use card tools; switch models. |
| `needs_reconcile` | The result of the last step is not known yet. “Retry” checks it first. |
| `locked` | Progress was updated on another page; reload. |
| `failed_uncharged`, `failed_charged` | Failed. The first charged no credits; the second charged credits, or it isn’t known yet whether it did. |

`createTurnUxCore(options)` is the version with no interface. Also exported are `STATUSES`, `TURN_ERRORS`, `TURN_TEXT`, `SLOT_TEXT`, `VERSION`, and `chargeOf`, `stepChargeOf`, `isToolFailure`, `turnLocale`, `errorCode`, `slotRows`, `slotFailure`.

## Errors

When the AI fails, credits run short or requests come too often, `execute()` does not throw; look at `getState()`. When the game is set up wrong or the connection drops, it updates the status bar first and then throws, so catch it with `try`.

| Message | Cause and fix |
|---|---|
| `game-turn-ux: game with turn.run and turn.pending is required` | `game` was not passed, or something else was passed. |
| `renderSlots needs a game created with { slots: true }` | The game does not have multiple save slots turned on. |

On a failure the status bar shows an error code, and players can copy an error report to send you. The report holds no game content and no AI replies.

**Saves**

| Code | Meaning |
|---|---|
| `HR-SAVE-FULL` | This run’s save has no room for the next step. |
| `HR-SAVE-WRITE` | The save was not written before sending. |
| `HR-SAVE-OFF` | The save feature did not load. |
| `HR-SAVE-UNCHECKED` | Progress cannot be confirmed right now. |
| `HR-NEWER-SAVE` | Another page has newer progress. |
| `HR-UNSAVED` | The turns after the last save cannot be brought back; you can continue from the save. |
| `HR-SLOTS-FULL` | All save slots are used. |
| `HR-SLOT-BUSY`, `HR-SLOT-UNREADABLE`, `HR-SLOT-CHANGED` | This slot still has a step waiting for its result, cannot be read, or was changed by another page. |

**Before sending**

| Code | Meaning |
|---|---|
| `HR-NOT-SENT` | Stopped before anything was sent. Most often the step is not in `steps`. |
| `HR-NOT-READY`, `HR-BUSY` | The game has not finished loading, or another turn is running. |
| `HR-SWITCHED` | The player switched chats before it was sent. |
| `HR-NO-CREDITS`, `HR-STEP-COST` | Not enough credits, or over the per-step limit set by the card. |
| `HR-RATE` | Too many requests. |
| `HR-SIGNED-OUT` | The sign-in is no longer valid. |
| `HR-MODEL-TOOLS` | The current model cannot use card tools. “Retry” appears only after switching models. |
| `HR-AI-OFF`, `HR-AI-UNAVAILABLE` | Extra AI calls are not turned on, or this AI setting cannot be found. |
| `HR-CHATS-FULL`, `HR-CONTEXT-FULL` | The AI’s chat records are full, or longer than the model can read. |
| `HR-MSG-NOT-SENT` | The main chat step was not sent. |

**The AI’s reply**

| Code | Meaning |
|---|---|
| `HR-AI-NO-MOVE` | The AI did not call the required command. |
| `HR-AI-BAD-MOVE` | What the AI called breaks the rules. |
| `HR-AI-TOO-LONG`, `HR-AI-CUT-OFF` | The reply was too long and got truncated, or broke off partway. |
| `HR-AI-FAILED`, `HR-LINE-DOWN` | Nothing was received, or the model is unavailable for now. |
| `HR-AI-STOPPED` | The player stopped it, or the chat was rolled back. |
| `HR-AI-BLOCKED` | Content rules blocked the reply. |

**Unknown results and others**

| Code | Meaning |
|---|---|
| `HR-NETWORK`, `HR-UNKNOWN`, `HR-NO-RECORD` | No result was received. A retry checks first and sends again only if the step did not finish. |
| `HR-CONFLICT`, `HR-EXPIRED` | It does not match the platform’s record, or this round has expired. |
| `HR-CARD-UPDATED`, `HR-CARD-ERROR` | The card changed this step, or what the card sent was not accepted. |
| `HR-OTHER` | Another problem; the original code is in the report. |

## Limits and FAQ

**Is there an automatic retry when the AI does not follow the rules?**
`game-core` first asks it to correct itself once. If that still fails, it stops and lets the player decide. To try again automatically, set `autoRetry: { toolFailures: 1 }`. Every try is charged by usage.

**Why is there no “Switch model” button?**
You need to provide `onSwitchModel`. This also applies when a failure message mentions switching models.

**The AI failed, so why does the status bar show nothing?**
When a step has a `fallback`, it goes straight to that and is not treated as a failure. Also check that you run it with `ux.execute()` and have not turned on `barrier` by mistake.

**Why does a failure message come back after I close it?**
The step is still unresolved, so it shows again after a reload or after loading a save. It goes away once you retry, skip or let the game move on.

**How do I keep the game running on its own?**
After each `execute()`, check `getState().status` and start the next turn only when it is `'ready'`. Do not call it again during a countdown or an automatic retry.
