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
| `seatModel(state)` | No | — | Returns the name of the model the failed step's seat runs on (for example from the roster's seat). The copyable report shows it as `seat model:`; the chat's own model is `chat model:` |
| `onSkip(state)` | No | — | Optional hook for the "Skip" button in failure states; omitted by default so no Skip button appears. Return `false` to keep the failure bar open |
| `onOpenSlots()` | No | — | With save slots: when one slot or none is left, the status bar says so between turns with a "View saves" button that calls this; open your save panel here. A turn stopped because every slot is taken shows the same button |
| `autoRetry` | No | `2` | How many times a failed AI step is retried on its own (after 1 s, then 3 s) before the bar asks the player; also accepts `{ attempts, toolFailures, delaysMs }`, `0` turns it off. Low credits, models without tool support and refused steps are never retried on their own. An AI that still made no valid move after its repairs is retried on its own only `toolFailures` times (default `0`, at most 5), because each try is charged |
| `autoCheck` | No | `true` | When the page is opened, shown again or back on line while a step waits to be checked, the bar checks it by itself and finishes the turn that was under way; the card's next turn is not started. `false` leaves it to the player. Needs game-core 1.9.8 |
| `dismissible` | No | `true` | Set `false` on auto-driven table cards to omit the close button |
| `locale`, `copy` | No | auto-detected | Override locale or any string in `TURN_TEXT` |
| `errorPrefix` | No | `'HR'` | Prefix of the error codes; `'WG'` shows `WG-SAVE-FULL` |

### Returned object and other exports

| Member | Description |
|---|---|
| `renderBanner(container)` | Prepends the status bar inside `container` and returns a remove function |
| `renderSlots(container, { onClose, label })` | For a game created with `{ slots: true }`: draws the save panel (list, save, load, new game, delete, with a confirmation before anything is replaced) into `container` and returns a remove function |
| `execute(steps)` | Runs an AI turn and updates the status bar across progress and outcomes; if `game.turn.run` throws, updates the bar first and then rethrows |
| `stop()` | For a stop button of your own (needs game-core 1.7.0 or later): stops the call on its way, the pause before an automatic retry and a countdown. The bar shows "Stopping…" until the call has settled. Nothing more is sent until the player acts; the bar offers Retry unless a default move finished the step. Returns `false` when nothing is under way |
| `retry()` | Retries the failed tail on the same turn via `game.turn.retry()` |
| `switchModel()` | Runs `onSwitchModel(state)` or opens the host picker when available |
| `skip()` | Runs `onSkip(state)` from a failure state and dismisses the bar unless `onSkip` returns `false` |
| `recheck()` | Only for a step whose result is unknown (`state.canRecheck`). It confirms a step the game still holds, or shows Retry for a kept failure. Otherwise it returns the bar to `ready`; your card starts its next turn as usual, and game-core checks the seats before it sends anything. A step whose result is unknown never offers Skip |
| `saveAgain()` | For `state.unsaved` (`{ reason: 'full' \| 'write', saving? }`, any status): the last turn counts but is not saved yet. The game saves again by itself; the bar says so between turns with "Save again". Resolves to `true` once saved. A step the player starts before then may not be sent: the bar says so, and the player retries it once the turn is saved. `state.savesWaiting` says that writes wait for the platform's limit. Needs game-core 1.10.0 |
| `reconcile()` | Connects to verify an unconfirmed step (when the player clicks "Check progress"; the bar also does this by itself, see `autoCheck`). Once it is confirmed, the turn's later steps that were certainly never sent run by themselves, and each is charged as usual; with any doubt it stops and shows Retry |
| `refresh()` | Recomputes status from local game state without making network calls |
| `setInvalid(message?)`, `clearInvalid()` | Shows or clears a card-specific incomplete-input notice |
| `dismiss()` | Closes a failure notice and returns to `ready` |
| `getState()`, `getRunLog()` | Returns the current status object or run history |
| `dispose()` | Stops countdown timers and removes listeners |
| `reportText()` | The error report for the current failure ('' when nothing failed), for the card's own report form |
| `createTurnUxCore`, `STATUSES`, `chargeOf`, `stepChargeOf`, `TURN_TEXT`, `turnLocale`, `TURN_ERRORS`, `errorCode`, `VERSION` | Headless core and helpers |

## Error codes

On a failure the bar adds a line "Error code HR-…"; opening it shows the error details and "Copy error report". The report holds only the code, the failing step and seat label, the code the platform returned, the exception message (shortened), the chat model name, the component version and the time: no game state, inputs or model replies. `errorPrefix` replaces `HR` with your own prefix (A–Z, 0–9, up to 8). `community/game-barrier` panels use the same codes. While the bar shows a failure, `getState().error` is `{ key, code, step, actorLabel, raw, reason, sent, name, message, attempts }`.

| Code | Meaning | Retry button |
|---|---|---|
| `HR-SAVE-FULL` | The game's save has no room for the next step | No |
| `HR-SAVE-WRITE` | The save before sending failed (rate limit, network) | Yes |
| `HR-SLOTS-FULL` | Every save slot is in use | Yes, with "View saves"; tried again once a save is deleted |
| `HR-SLOT-BUSY` | The slot has a step waiting to settle | No |
| `HR-SLOT-UNREADABLE` | The slot can't be read (damaged, or saved by a newer version) | No |
| `HR-SAVE-OFF` | Saving is not available | Yes |
| `HR-AI-OFF` | The AI capability (contexts) is not available | Yes |
| `HR-NOT-READY` | No game loaded yet, or an unfinished turn comes first | Yes |
| `HR-BUSY` | Another turn or a restore is running | Yes |
| `HR-SWITCHED` | The player switched chats before sending | No |
| `HR-NOT-SENT` | Stopped before sending for another reason | Yes |
| `HR-NO-CREDITS` | Not enough credits | Yes |
| `HR-STEP-COST` | The step costs more than the card's per-turn setting | No |
| `HR-CHATS-FULL` | This chat has no room for more AI characters or history | Yes |
| `HR-CONTEXT-FULL` | An AI seat's record is longer than the chosen model reads (channel history) | No; Switch model, and View saves to start over |
| `HR-RATE` | Too many calls; retried after the countdown | Yes |
| `HR-MODEL-TOOLS` | The current model can't use tools | Yes |
| `HR-AI-UNAVAILABLE` | The platform cannot find or has disabled this AI context | Yes |
| `HR-CONFLICT` | The step doesn't match the platform's record of it | Yes |
| `HR-EXPIRED` | This round's batch closed or expired | Yes |
| `HR-SIGNED-OUT` | Signed out | No |
| `HR-MSG-NOT-SENT` | The main-chat step wasn't sent | Yes |
| `HR-AI-NO-MOVE` | The model didn't call the required tool | Yes |
| `HR-AI-BAD-MOVE` | Wrong tool, bad arguments, or the rules rejected the move | Yes |
| `HR-AI-TOO-LONG` | The output hit its length and was cut off | Yes |
| `HR-AI-FAILED` | The call ended with no reply (the platform doesn't say whether it timed out) | Yes |
| `HR-LINE-DOWN` | The AI model's lane is unavailable right now and no reply came; Switch model comes first | Yes |
| `HR-AI-CUT-OFF` | Part of a reply had arrived when the call ended | Yes |
| `HR-AI-STOPPED` | The call was stopped, by the player in the AI call panel or by the platform when the chat goes back or branches; it is never sent again on its own | Yes |
| `HR-AI-BLOCKED` | Content rules stopped the reply | Yes |
| `HR-NO-RECORD` | The platform has no record of this step (no proof it went out) | Yes |
| `HR-NETWORK` | The server did not answer; Retry first checks the step, then sends it again only if it did not go through | Yes |
| `HR-UNKNOWN` | Sent, outcome unknown | Yes |
| `HR-CARD-UPDATED` | The card changed this step after it failed | No |
| `HR-CARD-ERROR` | The card's plan or arguments were rejected | No |
| `HR-NEWER-SAVE` | Another page has newer progress | No |
| `HR-SAVE-UNCHECKED` | Progress can't be confirmed right now | No |
| `HR-SLOT-CHANGED` | Another page saved this slot since it was read | No |
| `HR-UNSAVED` | Paid turns after the last save could not be brought back | No; "Continue from save" instead |
| `HR-OTHER` | Any code not listed (the report carries the raw code) | Yes |

## FAQ

**Does the status bar hit the network on load to check unfinished turns?**
Yes, when a step was on its way as the page went. The check itself is never charged. If the step went through, the rest of that turn, which was never sent, runs and is charged as usual. It is left to the player when the result stays unclear, a step failed or was stopped, the next step is a message to the main chat, another tab of this browser is playing the turn, or the turn was started on another device. `autoCheck: false` turns it off.

**Will it overlap with `community/game-barrier` banners?**
No. Pass `barrier: true` so startup lock and reconcile prompts aren't duplicated. As long as the status bar's container sits inside `game-barrier`'s `root`, the bar automatically shifts below any `game-barrier` strip.

**Do failure notices disappear on their own?**
No. Failure messages stay visible until the player clicks the close button or starts the next action.

**Does the status bar play a fallback move automatically when the player clicks "Skip"?**
No. The component never invents a fallback move. If you omit `onSkip`, the Skip button is not shown at all; when you provide `onSkip`, your card decides how to substitute or advance the failed step.

**Why doesn't the status bar show credit amounts?**
Actual spending is shown exclusively in the top Records panel. The bar only states when nothing was charged, and points players to Records otherwise. A failure is judged by the failed step's own charge: in a turn of several seats (a vote round), seats applied before the failed one do not make it a charged failure. Those are reported as `turn some` in the copyable report, and as `state.turnCharge` when it differs from `state.charge`.

**Does the bar retry a failed AI turn by itself?**
Yes. On an upstream error, a timeout or a dropped connection, the bar shows "Retrying (attempt 1)…" and retries on its own, up to 2 times by default. Only then does it show Retry, Switch model and Skip. An AI that still made no valid move after game-core's repairs (game-core 1.6.0 or later) stops on the bar right away, since each try is charged. A card that runs without anyone watching can allow automatic tries with `autoRetry: { toolFailures: n }`. When the same step stops twice in a row, Switch model comes first and the line says how many times it failed. Retries go through `game.turn.retry()`, so an applied result is never applied twice; each attempt is billed for what it actually used. Pass `autoRetry: 0` to turn it off. A call the player stopped is never retried on its own. Stopping during a repair is recognised with game-core 1.6.0 or later.
