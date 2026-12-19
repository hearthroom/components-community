# Full-page game return and notices

A full-page game covers the entire chat page, including the site's own back button. This component (`community/game-barrier`) gives you five ready-made UI pieces for full-page games: a button back to the chat, a **Back to game** entry after the player closes the game, a dialog when an AI turn does not finish, a prompt to restore progress from chat history, and a notice when an AI feature the game needs is unavailable.

All text comes built in for Traditional Chinese, Simplified Chinese, English, Japanese, and Korean. Most colors follow the chat page's theme and light/dark mode automatically.

**When to use it**: Add this component to any game card built on `official/game-core` that opens a full-page screen. Skip it if your card stays inside a chat message and never expands to full page.

## Install

```sh
hearthroom component add community/game-barrier --dir my-game
hearthroom media manifest my-game
```

This also installs `official/game-core`. After running the second command, give `dist/index.mjs` a short key (such as `barrier`) in your asset manifest so your code can import it easily.

## Minimal example

```js
const { createBarrier } = await import(url('barrier'));

const barrier = createBarrier({
  sdk, game, root,                          // root: a positioned container inside your game screen
  mount: () => adapter.mount(host, game),   // called again when the player clicks "Back to game"
  unmount: () => adapter.unmount(),
  onNewGame: () => startNewGame(),          // enables restoring progress from chat history
});
header.prepend(barrier.closeButton({ onClose: saveDraft }));

await game.save.restore();
await barrier.whenPlayable();               // pauses here if the chat is read-only or extra AI calls are off
await adapter.mount(host, game);
barrier.mounted();
```

Call `createBarrier` before `game.save.restore()` and `game.turn.resume()`. That way, if the player reloads while an AI turn is still in flight, the notice can take over immediately.

## What players see

| Situation | Screen shown |
|---|---|
| Required AI feature is unavailable (for example, an old chat on a card that is private, restricted, or no longer available, or extra AI calls are temporarily paused) | Full-page notice with a back-to-chat button |
| An AI turn fails or its outcome is uncertain | Dialog with **Back to game**; if the step was confirmed unsent and `onRetry` is provided, also shows **Try again** |
| No save exists in this chat | Prompt to **Restore from chat history** or **Start a new run** |
| Earlier progress may exist in chat history | A slim restore strip along the top that does not interrupt play |
| The player closes the full-page game | A **Back to game** entry above the chat composer |

Every full-page notice includes a back-to-chat button in the top-left corner. While a notice covers the game, your own close button is hidden.

!["Can't play right now" notice when the game's AI is unavailable.](media/cant-play.webp)

*"Can't play right now" notice when the game's AI is unavailable.*

!["This step didn't finish" dialog shown after an incomplete AI turn, with Try again and Back to game buttons.](media/not-finished.webp)

*"This step didn't finish" dialog shown after an incomplete AI turn, with Try again and Back to game buttons.*

![Prompt to restore progress from chat history or start a new run when no save exists.](media/restore.webp)

*Prompt to restore progress from chat history or start a new run when no save exists.*

!["Earlier progress found" restore strip along the top of the screen.](media/restore-strip.webp)

*"Earlier progress found" restore strip along the top of the screen.*

!["Back to game" entry above the chat input after closing the full-page game.](media/back-to-game.webp)

*"Back to game" entry above the chat input after closing the full-page game.*

## API

### `createBarrier(options)`

Creates the UI controller, binds it to the game state, and returns a control object.

| Option | Required | Description |
|---|---|---|
| `sdk` | Yes | The SDK object provided by the game environment |
| `game` | Yes | The game instance created by `official/game-core` |
| `root` | Yes | A positioned container element inside your game; notices cover this element |
| `mount()` | Yes | Renders your game UI; called again when the player returns via **Back to game** |
| `unmount()` | Yes | Cleans up and removes your game UI |
| `onNewGame()` | No | Starts a new run in this chat; return `false` if the core refuses to start. Providing this enables chat-history restore |
| `onRetry()` | No | Adds a **Try again** button to the dialog when an AI turn was confirmed unsent |
| `needs` | No | Features the game requires, defaulting to `['contexts']`. Pass `[]` if the card only uses regular chat turns |
| `canRestore()` | No | Custom check before offering restore; return `false` to hold it back |
| `onStripChange(height)` | No | Called with the strip height when the top restore strip appears or hides |
| `text` | No | Overrides any string in the exported `BARRIER_TEXT` map |
| `errorPrefix` | No | Prefix of the short error code each panel shows (default `HR`, the same codes as `community/game-turn-ux`, e.g. `HR-NO-CREDITS`) |

### Returned object

| Member | Description |
|---|---|
| `whenPlayable()` | Resolves once all features in `needs` are available; on first load, also waits up to ~3 seconds for the history restore check |
| `mounted()` | Tells the component your game UI is on screen |
| `closeButton({ className, onClose })` | Returns a back-to-chat button; clicking it runs `onClose`, closes the full-page view, and calls `unmount()` |
| `offerRestore()` | Manually opens the restore / new run dialog |
| `offerHistoryRestore()` | Manually shows the top restore strip |
| `blocked` | Whether a full-page notice is currently covering the game |
| `restoreOffered` | Whether a restore prompt is currently shown |

## FAQ

**Why is the notice misplaced or not filling the screen?**
Check that your `root` element has CSS `position: relative` or `position: absolute`. Notices position themselves against `root`.

**The top restore strip overlaps my game header. How do I offset it?**
Set the CSS variable `--hr-game-strip-top` on `root` (for example, to your header height) so the strip appears right below the header.

**Why didn't "Back to game" appear above the composer after closing?**
Calling `sdk.stage.close()` directly does not fire a `stage:close` event, so the component never learns the game closed. Use `barrier.closeButton()` instead so cleanup runs properly.

**If I pass `onNewGame`, do I still need my own "no save" screen?**
No. Passing `onNewGame` hands restore handling to this component. Do not show your own "no save" panel or auto-restore from chat history in the background.

**Does a failed extra AI call (`contexts`) trigger the error dialog?**
No. The dialog only covers regular chat-driven AI turns. Show extra AI call results in your game's own status line, and only label a step free when it settled at zero credits.

**What should my card do when the core reports `newer_progress` or `progress_unverified`?**
Progress is locked and this component withdraws its restore prompts. Show a plain-text line asking the player to reload the page, without adding a reload button.

**Does this component touch other styles on the page?**
It adds one stylesheet (`#hr-game-barrier-css`) to `document.head`. Most colors come from the chat page's theme variables.
