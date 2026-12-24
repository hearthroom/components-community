# community/game-barrier

Player barriers and the "Back to game" entry for game cards. One call wires them to
the game core and the sandbox sdk; the card keeps its own HUD and status line.

## Use

```js
const { createBarrier } = await import(url('barrier'));
const barrier = createBarrier({
  sdk, game, root,                       // root: the card's element inside the stage
  mount: () => adapter.mount(host, game), // called again when the player comes back
  unmount: () => adapter.unmount(),
  onRetry: async () => {                  // optional; enables "Try again" on B1
    await runCurrentTurn();               // run directly on player action; do not show estimate/cap prompts
  },
  onNewGame: () => startNewGame(),        // optional; enables R (restore from chat history)
  needs: ['contexts'],                    // default; pass [] for a main-chat-only card
});
header.prepend(barrier.closeButton({ onClose: saveDraft })); // the way back to the chat
await barrier.whenPlayable();             // waits while A is showing
await game.save.restore();
await adapter.mount(host, game);
barrier.mounted();
```

- The full stage covers the host's back button, so give the player
  `barrier.closeButton({ className, onClose })` in your header. A click runs `onClose`
  (save a draft, clear a half-filled form), closes the stage, unmounts the engine and
  shows the return entry. `sdk.stage.close()` from the card sends no `stage:close`, so
  do not close the stage yourself. The button is icon-only with the signed label
  (zh-Hant「回到對話」); style it through `className`.
- Create the barrier before `game.save.restore()` and `game.turn.resume()`: a reload
  with a main-chat step in flight raises B2 during boot.
- `root` must be positioned (`position: relative` or absolute); panels cover it. The
  barrier makes it focusable if it is not.
- The host can switch a capability on or off while the page is open, so the barrier
  reads `needs` again every two seconds. When one is lost after `mounted()`, it
  unmounts the engine under A; when it comes back, A goes away and the engine is
  mounted again (or the return entry shown if the stage is closed).
- `onRetry` must resolve when the player cancels the cost prompt. A throw shows B2.
- `mount` takes no arguments; close over your own host element.
- With `onNewGame`, the barrier owns the restore entry (R and the strip below). Remove
  your own "no save" panel and do not call `game.save.restore(undefined, { manual: true })`
  or `game.turn.cancel()` from any automatic path; a game is restored
  from the chat history only when the player presses restore. `barrier.offerRestore()` shows R by hand.
- R belongs to the chat it was shown in: switching chats takes it away (the core then
  reads the next chat and says `save:missing` again if that chat has none), and a restore
  still running from the previous chat never changes the next chat's screen. If the site
  panel (A) covers R, R comes back once the card is playable again.
- R closes by itself when any restore lands (`state:change` with `reason: 'restore'`,
  for example the player went back to a chat that has a save). It never shows while
  `game.locked` is set, or when your optional `canRestore()` returns false (use it for
  a card-level lock the core does not know about).
- With game-core 1.9.10 a chat whose records do not come is told apart from one without a save
  (`save:missing` with `unread: true`). From a chat switch until the new chat's save is there, or
  surely is not, the barrier covers the card, so the game of the chat before is never seen; a chat
  that answers within a quarter of a second shows no cover. It asks again by itself, shows a panel with
  Retry and Back to chat after a few failed reads or eight seconds, and goes on asking; a line that comes
  back is enough. After twenty seconds the panel also offers Start a new run, when the card passed
  `onNewGame` and either uses `{ slots: true }` and has a free slot, or has no slots and no save of this
  card on the device: the chat's own save is not touched, no AI is called until the chat can be read, and
  closing the page before that loses the new game. A press while the chat is being read once more holds
  until that read ends. By itself the barrier runs
  `onNewGame()` only once it is sure that there is no save. On the first load
  `whenPlayable()` waits for the same; `restoreOffered` is then true when the save came, so start no
  game of your own (a `startNew()` that comes all the same is refused once by game-core 1.9.10). Do not draw a cover or a panel for this yourself.
- The barrier reads `save:missing` itself; cards do not inspect it:
  - `localSlotMismatch: true` (a save is here but no longer matches this place, as
    after a rewind or a reopen after one): R, also on the first load.
  - no save here: the barrier asks `game.save.historyAvailable()` (read-only). After
    the first mount: earlier progress → `onNewGame()` plus a quiet strip ("Restore from
    chat history"); none → `onNewGame()` only; unknown → R. On the first load the card
    starts its own game and the barrier adds the strip at `mounted()` when the answer
    is earlier progress or unknown (a start reads as a restore, so the strip waits).
  - First load, in order: `await game.save.restore()`; `await barrier.whenPlayable()`
    (it also waits for the history answer, at most `historyWaitMs`, default 3000: a
    `startNew()` before it voids the answer; after the wait the answer counts as unknown
    and a later answer only updates the strip: none takes it back, never the game; a
    read voided by your start is asked once more);
    if restore returned false and `barrier.restoreOffered` is false, start your game
    (`startNew()` and your start command with `{ source: 'system' }`; a player-sourced
    start would close the strip); mount the engine; `barrier.mounted()`. While
    `restoreOffered` is true, R is up and the player chooses.
  - The strip sits at the top of `root`, inside the stage (an open stage covers the
    composer), over your content. Set `--hr-game-strip-top` on `root` so it lands below
    your header, or make room: while it shows, `root` has `data-game-strip="shown"` and
    `--hr-game-strip-h` (its height), and `onStripChange(height)` is called (0 when it
    goes); move your content by that height and resize your engine. An answer that arrives after the player's first command is dropped.
  - `canRestore()` returning false also stops the automatic `onNewGame()`. Under the
    site panel (A) nothing starts by itself; the player gets R once playable.
  - The strip yields to the return entry (the stage is closed then), follows the same locks as R, and goes away
    on a landed restore, a chat switch or the player's first command. A failed restore
    shows a muted one-line notice for about four seconds.
  - `barrier.offerHistoryRestore()` shows the strip by hand.
  - R wins over the strip: showing R takes the strip away, and no strip shows while R
    is up or waiting (a pending or late history answer included).
- `newer_progress` and `progress_unverified` locks take R and the strip away at once,
  also when a manual restore ends in one; the card shows its reload line.
- `onNewGame` starts a new game in this chat (for example `game.save.startNew()` and
  your start command). It does not delete the chat. Return `false` when
  `game.save.startNew()` returns false (the core keeps older progress it cannot verify
  yet): the barrier shows R instead of leaving a game that cannot be played, and once a
  restore in this chat has failed it shows the reload line instead (zh-Hant「暫時無法確認
  遊戲進度，請重新整理網頁，或回到對話後再進入這張卡片。」, with Back to chat, no loop back
  to R); use this line rather than your own. On the
  first load, if your own `startNew()` returns false, call `barrier.offerRestore()`.

## What it shows

| Case | When | Shows |
|---|---|---|
| A | a capability in `needs` is missing at creation, or `capability:missing` names it | Full panel, `role="alert"`: the reason and a primary Back to chat button (focused); the same back button sits top left. |
| B1 | `turn:step` on `channel: 'main'` with `delivery: 'not_sent'`, shown after `turn:done` | Dialog: not charged, Agent hint, Try again (when `onRetry`), Back to game |
| B2 | `turn:needs-attention` on `channel: 'main'`, or a retry that throws | Dialog: check chat history for the charge, Agent hint, Back to game |
| Newer progress | `turn:needs-attention` with `error: 'newer_progress'` (or `'progress_unverified'`, the saved progress cannot be verified), any channel | Takes R and the strip away; the rest is the card's. Another page went further in this game and this one stopped, so the card shows the finalised line (zh-Hant「已有較新的遊戲進度，請重新整理網頁，或離開後再進入這張卡片。」, en "There's newer game progress. Reload the page, or leave and reopen this card.") and disables anything that would start or overwrite the game while `game.locked === 'newer_progress'` (it stays set across chat switches, back and restore until a fresh page). Show text only: no reload button, no `location.reload()` and no `save.restore()` in the card. Inside the sandbox frame a frame reload waits on the host and a restore reads the old cache; the player reloads the browser page or leaves the card and comes back. |
| R | with `onNewGame`: `save:missing` with `localSlotMismatch`, or after `mounted()` when `historyAvailable()` has no answer; or `barrier.offerRestore()` | Dialog: no save for this chat, restoring costs nothing; Restore from chat history (calls `game.save.restore(undefined, { manual: true })`, busy while reading, closes on success) and Start a new run. With game-core 1.9.12 the button waits until the core says that a restore would work; when it would not, and after a failure, only Start a new run is left, as the primary. No close button, no Escape. |
| Reading | after `mounted()`, a chat switch that has not answered yet; or `save:missing` with `unread: true` (also on the first load) | Solid cover with a spinner; after a few failed reads, or eight seconds, a panel: this chat's progress cannot be read yet, Retry, Back to chat; after twenty seconds also Start a new run (see above). Never says that there is no save. Goes by itself once the chat is read. |
| Strip | with `onNewGame`: no save here and `historyAvailable()` is true (first load: true or unknown); or `barrier.offerHistoryRestore()` | Bar at the top of `root` (below `--hr-game-strip-top`): a short hint and Restore from chat history (busy while reading). Gone on a landed restore, a chat switch, the player's first command or a lock; a failure leaves a muted `aria-live="polite"` line for about four seconds. The return entry wins the place. |
| Return | `stage:close` after `mounted()` | Bar above `[data-chat="composer"]`; reopens the stage and calls `mount` |

Context steps never raise a barrier. Show their outcome in the card's own status
line: only a settled zero charge may be called free.

R and the stuck line (a refused new game after a failed restore) also carry the top-left
back button; the stuck line adds a primary Back to chat button. While any panel covers
the card, the card's own close button is hidden (visibility only, layout kept).

Escape closes B1 and B2. A cannot be closed. Focus moves to the primary button of a
dialog or panel, and to the return button after the stage closes; reopening onto a
panel that stayed up focuses that panel's way out.

## Error codes

A (missing capability), B1 (main step not sent), B2 (outcome unknown) and the "cannot
confirm progress" panel each show one muted line "Error code HR-<ID>", the same code
`community/game-turn-ux` shows for that failure (TURN_ERRORS in
`../game-turn-ux/src/errors.mjs`, bundled into this dist): A names the missing
capability (HR-AI-OFF / HR-SAVE-OFF), B1 the refusal (HR-NO-CREDITS, HR-RATE,
HR-MSG-NOT-SENT, ...), B2 HR-UNKNOWN, the progress panel HR-SAVE-UNCHECKED. Pass
`errorPrefix` (A-Z, 0-9, up to 8) to use your own prefix; use the same one for both
components. The line is text the player can select; it holds no ids.

## Language and colour

The copy is the signed wording in zh-Hant, zh-Hans, en, ja and ko, chosen from
`sdk.user.get().locale` with the sandbox shell's mapping. `text` overrides keys of
`BARRIER_TEXT`. Colours read the shell's `--chat-*` and `--chat-modal-*` variables;
the only fixed colours are the primary button label (`#17171c`, no on-accent
variable exists) and the red dot on the return failure line (`#e5484d`, no warning
variable exists).

Global CSS is injected once into `document.head` as `#hr-game-barrier-css`, because
the shell prefixes card `<style>` rules for the message layer.

## Local preview

Run `hearthroom game preview <card-dir>` to preview the full-page game locally
with a synthetic SDK (zero credits), capture phone (`390x844`) and desktop
(`1440x900`) screenshots, and inspect console errors (`--mode no-contexts`
exercises panel A; `--serve` keeps an interactive URL open).
