# AI turn status bar

This component (`community/game-turn-ux`) turns every AI turn state (thinking, incomplete input, cooldown countdown, low credits, unsupported model, progress check, locked progress, and failures) into a single status bar pinned at the top of your content area. When `ready`, it stays hidden. When active, it shows one clear sentence with built-in action buttons ("Check progress" when delivery is uncertain, "Retry" on retryable failures, "Switch model" when a picker is provided, and an optional "Skip" button when you pass `onSkip`).

The bar never displays quotes or amounts; actual spending lives in the site's top Records panel. Built-in labels cover five languages and follow the chat page theme automatically.

**When to use it**: Best for game cards with AI steps that need clear feedback for thinking, cooldown countdowns, and failures. Pairs with `official/game-core`. Skip it if your card makes no AI calls.

![AI turn status bar showing turn progress and verification controls from community/game-turn-ux.](media/preview.webp)

*AI turn status bar showing turn progress and verification controls from `community/game-turn-ux`.*

## Install

```sh
hearthroom component add community/game-turn-ux --dir my-game
hearthroom media manifest my-game
```

This also installs `official/game-core`. After running the second command, give `dist/index.mjs` a short key (such as `turn-ux`) in your asset manifest.

## Minimal example

```js
const { createTurnUx } = await import(url('turn-ux'));

const turnUx = createTurnUx({
  game,
  sdk,
  barrier: true,                                      // avoids duplicate lock banners alongside community/game-barrier
  onStatusChange: (state) => {
    playButton.disabled = ['running', 'needs_reconcile', 'locked', 'rate_limited'].includes(state.status);
  },
  onSwitchModel: () => roster.pickModel(currentSeatId), // optional: switch only the failed seat's model
  onSkip: () => playRulebookFallback(currentSeatId),    // optional: omit to hide the Skip button
});

const removeBanner = turnUx.renderBanner(document.querySelector('#content'));

playButton.onclick = async () => {
  await turnUx.execute(steps).catch(() => {});
};

// Clean up on exit: removeBanner(); turnUx.dispose();
```

## API

### `createTurnUx(options)`

Creates the turn status controller and returns a frozen object.

| Parameter | Required | Default | Description |
|---|---|---|---|
| `game` | Yes | — | Game instance created by `official/game-core` |
| `sdk` | No | `null` | Used to detect the player's locale |
| `barrier` | No | `false` | Set `true` when paired with `community/game-barrier` so lock and startup checks are not duplicated |
| `onStatusChange(state)` | No | — | Called whenever status changes, useful for enabling or disabling your primary button |
| `onSwitchModel(state)` | No | — | Called when the player clicks "Switch model" (e.g. `roster.pickModel(seatId)` from `community/ai-player-roster`) |
| `onSkip(state)` | No | — | Optional hook for the "Skip" button in failure states; omitted by default so no Skip button appears. Return `false` to keep the failure bar open |
| `autoRetry` | No | `2` | How many times a failed AI step is retried on its own (after 1 s, then 3 s) before the bar asks the player; also accepts `{ attempts, delaysMs }`, `0` turns it off. Low credits, models without tool support and refused steps are never retried on their own |
| `dismissible` | No | `true` | Set `false` on auto-driven table cards to omit the close button |
| `locale`, `copy` | No | auto-detected | Override locale or any string in `TURN_TEXT` |

### Returned object and other exports

| Member | Description |
|---|---|
| `renderBanner(container)` | Prepends the status bar inside `container` and returns a remove function |
| `execute(steps)` | Runs an AI turn and updates the status bar across progress and outcomes; if `game.turn.run` throws, updates the bar first and then rethrows |
| `retry()` | Retries the failed tail on the same turn via `game.turn.retry()` |
| `switchModel()` | Runs `onSwitchModel(state)` or opens the host picker when available |
| `skip()` | Runs `onSkip(state)` from a failure state and dismisses the bar unless `onSkip` returns `false` |
| `reconcile()` | Connects to verify an unconfirmed step (called only when the player clicks "Check progress") |
| `refresh()` | Recomputes status from local game state without making network calls |
| `setInvalid(message?)`, `clearInvalid()` | Shows or clears a card-specific incomplete-input notice |
| `dismiss()` | Closes a failure notice and returns to `ready` |
| `getState()`, `getRunLog()` | Returns the current status object or run history |
| `dispose()` | Stops countdown timers and removes listeners |
| `createTurnUxCore`, `STATUSES`, `chargeOf`, `TURN_TEXT`, `turnLocale` | Headless core and helpers |

## FAQ

**Does the status bar hit the network on load to check unfinished turns?**
No. On load it only reads local state; network reconciliation runs only when the player clicks "Check progress".

**Will it overlap with `community/game-barrier` banners?**
No. Pass `barrier: true` so startup lock and reconcile prompts aren't duplicated. As long as the status bar's container sits inside `game-barrier`'s `root`, the bar automatically shifts below any `game-barrier` strip.

**Do failure notices disappear on their own?**
No. Failure messages stay visible until the player clicks the close button or starts the next action.

**Does the status bar play a fallback move automatically when the player clicks "Skip"?**
No. The component never invents a fallback move. If you omit `onSkip`, the Skip button is not shown at all; when you provide `onSkip`, your card decides how to substitute or advance the failed step.

**Why doesn't the status bar show credit amounts?**
Actual spending is shown exclusively in the top Records panel. The bar only states when nothing was charged, and points players to Records otherwise.

**Does the bar retry a failed AI turn by itself?**
Yes. On an upstream error, a timeout, a dropped connection, or a tool call still missing after repair, the bar shows "Retrying (attempt 1)…" and retries on its own, up to 2 times by default. Only then does it show Retry, Switch model and Skip. Retries go through `game.turn.retry()`, so an applied result is never applied twice; each attempt is billed for what it actually used. Pass `autoRetry: 0` to turn it off.
