# Hearthroom game core

Import createGame and hashState from dist/index.mjs. TypeScript consumers can
use the shared game interface at ../../contracts/game.d.ts. Pass the existing
sandbox sdk and the asset manifest supplied by the card bootstrap.

- Make initial(seed) and command handlers deterministic. Use ctx.rng for random
  choices. Each apply receives a mutable draft of the JSON state. Keep
  recalculated values in derive(state). Read them via game.derived.
- Route moves through game.dispatch. Core validates the same schema for every
  source and emits each command event after it commits. The state:change event
  carries the command events or reason=restore when the adapter should rebuild.
- Await turn.plan and show the player's expected charge and limit. On explicit
  confirmation call turn.run with maxCharge. Keep result rows visible and allow
  turn.resume on page load when the previous run was interrupted. A paid turn
  needs a working save store and a verified conversation position.
  The quoted limit already includes configured repairs. Expected charge counts
  the initial calls. If a repair quote exceeds the remaining confirmed budget,
  use the step's free fallback with a budget_exceeded result when available.
  When a model reply fails adoption, `row.error` reports `tool_missing`,
  `wrong_tool`, `invalid_tool_args`, or the command validation reason, and the
  repair retry injects an actionable `hgRepair` string naming the required tool
  (context input schemas using `additionalProperties: false` must declare
  optional `hgRepair: { type: "string" }`).
- Errors from game.turn.run()/retry()/plan() carry err.code from TURN_ERROR_CODES
  (exported: BUSY, not_ready, nothing_to_retry, disposed, invalid_plan,
  step_version_changed, quote_stale, capability_missing with err.data.capability,
  save_unavailable, save_over_budget, conversation_changed) or the platform SDK's own
  code; messages are unchanged. An error thrown before the call reached the model also
  carries err.sent === false and err.charged: what earlier steps of the same turn were
  charged (0 when nothing went out, null while one of them is unsettled). An error
  without sent: false may have gone out. A failed model call keeps the platform's
  reason on row.reason (output_limit, forced_tool_missing, service_unavailable).
- The final failed row of a context step whose AI answered without a valid move (no call,
  several calls or an undeclared name, the wrong tool, bad arguments, a move the game refused)
  carries row.toolError: the repair code ('tool_missing' | 'wrong_tool' | 'invalid_tool_args' |
  'command_rejected') (1.6.0), only once the step's repairs are spent: an answer recovered
  after a lost reply at a lower attempt is not marked, so a retry sends its repair. The kept
  failure carries it too (retryable().toolError, kept across a reload). A later failure of
  another kind (a timeout after a repair) is named after itself, not after the earlier attempt.
  Main-channel steps are not marked.
  Throw new turn errors through turnError() in src/errors.mjs; a test checks the list.
- A stopped call whose fallback move the game refuses is still named 'stopped' on its row and in
  retryable().error (1.6.1), not after the refusal: a stopped call is not sent again on its own.
- resume() on a turn with a charge limit closes its batch. When the call is not in the list but
  the closed batch charged more than the turn's known steps, the row is 'failed' / 'discarded' with
  that charge (1.6.2): the answer belongs to a record the game is no longer on (another tab went
  back to an earlier save) and is not applied. retry() sends the step again as a new, charged call,
  so call it only from a click made after the charge was shown.
  While that batch is still closing (1.6.3) the row is 'unknown' and pending() keeps the turn:
  call resume() again later; the charge is known once everything the batch admitted has settled.
  The batch total includes summarising a seat's history, so that cost can show on a step whose own
  call never arrived. The charge is real; only the step it is shown on may differ.
- Step `fallback` is optional: omit it by default so AI failures (upstream 5xx,
  network, or exhausted repair) do not silently substitute deterministic rules.
  Inspect `game.turn.retryable()` and call `game.turn.retry()` on a player click
  to safely re-run only the unapplied tail of the same turn with a fresh
  idempotency key (never double-applying or double-charging earlier steps). When
  `turn.pending()` is non-null, call `turn.resume({ manual: true })` first; if
  reconcile proves the call was not admitted or settled as failed, `turn.retry()`
  becomes available. Route invalidation, dispatch, cancel, or a new turn clears
  the retryable tail synchronously.
- Use turn.pending() to read the local step and its not-sent, in-flight or
  finished state after game.save.restore identifies the current conversation.
  On page load, turn.resume() also reads the local journal and makes no Context
  requests. Connect turn.resume({ manual: true }) to the player's check-result
  action. It checks admission before it can fetch the same operation once.
  When evidence conflicts or the settlement remains unclear, keep the turn
  unresolved.
  Recovery can adopt the submitted result or use a free fallback. Ask for a
  fresh quote and confirmation before any later paid step or repair.
  When an operation is paused or rate limited, show retryAfter seconds from
  the quote step or result row if the SDK supplied a delay. Let the player
  confirm again when ready. A rejected batch open emits a stopped turn:step
  with the same hint and rejects with the original SDK error.
  When turn:needs-attention reports newer_progress, ask the player to reload
  to read newer saved progress. When it reports progress_unverified, ask the
  player to reload because the saved progress cannot be verified. Both reasons
  remain visible in game.locked after in-page navigation. Offer reload or
  leaving and re-entering the game. A fresh game instance clears the lock.
  During a live main-chat step, message:done triggers a history check for one
  new player message with the sent text and its one complete AI reply. Set
  mainReplyTimeoutMs on createGame to control the time spent waiting while
  generation is idle. Recovery uses the stored player message ID when known.
  When confirmation is unavailable, tell the player to check chat history.
  Require a fresh quote and confirmation before any paid step after a
  main-chat step.
- Use game.save.restore to identify the current conversation and load the local
  checkpoint. The core reuses the identity recorded with the checkpoint or turn
  when the archive list is temporarily unavailable. If the identity cannot be
  verified, keep existing saves and wait for a verified restore before writing.
  Where the chat has a save, this restore does not query Context history; where it surely has none, the
  core reads the card's Context entries once, read-only (1.9.12). When save:missing has
  localSlotMismatch, offer player-initiated restoration from Context history via
  game.save.restore(undefined, { manual: true }). New listeners receive the
  latest missing-save event for that conversation. For an empty local slot,
  call game.save.historyAvailable() separately and offer the action when it
  returns true. This probe only reads author Context entries. Null means the
  result is unknown or the probe did not apply. Ask before starting a new game. Bind archive and shared
  capabilities to a real SDK read. For shared, pass sharedProbeKey with an
  already declared key.
  save:missing has unread: true when the chat's records did not come (1.9.10): nothing is known
  about its save then, so say neither that there is none nor that it is kept, and start no game. When a
  game of this card is stored on the device it may be this chat's: startNew() is refused then, and the
  core reads the chat again by itself after 2, 4, 8 and then every 15 seconds, until state:change
  (reason restore) or a save:missing without unread. restore() asks at once. Only a host that keeps no
  records (HOST_DENIED, NOT_SUPPORTED) and a page where no chat has begun (nothing to read, an empty
  list of chats) count as read and empty; any other failure is unread, and so is no answer: each read of
  the platform counts as failed (NETWORK) after 18 seconds, the whole restore() after 20. A turn or a
  checkpoint that meets this ends too; the turn is unsent and can be tried again.
  With slots, a player who does not want to wait can start a new game all the same:
  `game.save.stopWaiting() && game.save.startNew()`. It takes a free slot and leaves every save as it is;
  for a chat that is waited for, stopWaiting() is false when there is no free slot, or, without
  { slots: true }, when the device holds a save of this card. It is true when there is nothing to wait
  for, and false while a chat that was read before is restored again: that ends by itself. Call it only
  on the player's own press; stopWaiting({ check: true }) says whether such a game has a place, and
  changes nothing. The new game is lost if the page closes before the chat is read.
  A game started before its chat was read (also on a device with no save) can be played, but nothing is
  sent to the AI and nothing is charged until the chat can be read: turn.run() returns a retryable step
  with charged 0 and error NETWORK. It gets its slot and is saved by itself once the chat is read.
  A save that comes by itself after restore() had resolved to false is not started over by a card that
  still goes by that false: the next startNew() returns false once. A restore() of the card's own that
  resolves to true, anything the player does in the game, a loaded slot, or
  startNew(seed, { replace: true }) ends this (a component that asks on its own passes
  restore(undefined, { byItself: true }), which does not); pass replace for a New game button of
  your own that calls save.startNew(). game.save.opened() says that the card has finished opening
  (game-barrier's mounted() does it).
  game.save.earlier() resolves to 'save', 'some' (earlier progress that the records alone can bring
  back), 'none', 'unread', or 'unknown' where the platform gives this card no records to
  look in; historyAvailable() is true for 'some', false for 'none' and
  null for the rest. game-barrier 1.3.0 does all of this for a card.
- Progress in the records, and no save (1.9.12): a chat whose save was deleted, or a fork.
  - Opening the card and starting a new game deletes none of the records. The new game's first AI
    call leaves them: with a card stream (definition.channel) the platform then deletes the seats'
    earlier questions and answers. A card that calls the AI by itself as it opens does that at once,
    so let the player start the game first. Up to 1.9.11 startNew() deleted them as the card opened.
  - The new game leaves only the calls that were there as the page opened. Any other is another page's:
    the new game then stops at its first AI call (newer_progress, unsent and free) and does not write
    over that page's save. A chat switched to when the page had been open for over two minutes, or
    whose records could not be read in that time, stops the same way; a reload plays on.
  - While a call that was there as the page opened is still being answered, the player can move, and
    a turn rejects with slot_busy, unsent; it goes out once that call is over.
  - Known limitation: calls another page made within two minutes of this page opening count as earlier
    ones when the records could not be read as this page opened, when the page came from another chat
    meanwhile, or with slots.startNew(): the new game then replaces that page's save.
  - 'some' means that the whole game was worked out from the records, so offering
    restore(undefined, { manual: true }) keeps its word. It is 'none' for calls sent with
    replay: 'none' (every AI seat of multi-context-table): they carry none of the game's moves.
    It is also 'none' when a page made moves after its last AI call and only the lost save had them.
    In a chat rewound past its save, ask game.save.restorable() instead; the restored game then
    replaces that save.
  - Moves made after the very last AI call are in no record: the game comes back as it was after that
    call's answer. While a call is still being answered earlier() is 'unread'.
  - Known limitation: with a card stream, the first AI call of a game brought back this way starts the
    stream over, and its calls begin from a state only the save holds. Should that save be lost as
    well, earlier() is 'none': the records cannot bring the game back a second time.
  - game.save.restorable() resolves to true, false, or null when it cannot be said: whether a manual
    restore would bring a game back, also in a chat whose save no longer fits it (a rewind). Offer
    the button on true; game-barrier 1.3.2 asks before it does.
  - A manual restore that cannot bring the game back returns false and locks nothing; a new game can
    be started. Up to 1.9.11 it never succeeded, and ended in progress_unverified.
  - Fixed in 1.9.13: 1.9.12 took a tool answer to ai.narrate for a move when the card has a step in
    that same context, so the restored game was one move off. Each call outside a turn now says in its
    record what its answer does (vars.hg.answer: 'move' for ai.call, 'text' for ai.narrate). Records
    written by 1.9.12 or older do not: the call after it shows which it was, and when such a call with
    a tool answer is the very last one, earlier() is 'none' and no save is written.
- The save writer checks the complete shared journal and snapshot index against
  the highest paid position it knows in every conversation. A settled receipt
  outranks its pending admission. When any conversation cannot be preserved,
  keep the original data. Save storage has no cross-device compare-and-set.
- The automatic turn journal shares one 64 KiB key across conversations. The
  budget counts what is stored: a journal that passes 64 KiB as plain JSON is
  stored deflated ({ jz }), and one that fits stays plain so an older core still
  reads it (1.2.4; a 12-seat table's journal holds the whole state plus where
  each AI context stands, about 65 KB plain and a third of that compressed). In
  a save slot the budget is the whole slot as written (save.measure: the journal
  plain inside it, beside the checkpoint), and every turn, a single step too, is
  measured before it is sent (1.2.5). If a new journal will not fit, the core
  leaves existing data in place and emits save:over-budget before model
  submission. A named checkpoint can move a
  completed journal into the separately indexed snapshot storage. Clean
  unbatched context turns (`maxCharge` unset) coalesce `hg-pending` writes to
  at most one trailing write across consecutive turns, flush automatically on
  player dispatch, idle/max-wait, `checkpoint()`, `conversation:switch`,
  `pagehide`, `visibilitychange` (hidden), and `dispose`, and queue behind the
  stage's save limit. Since 1.9.18 a slot checkpoint publishes its data and index in
  one slot write. The core uses a positive writesPerMinute hint from save.limits()
  when available, paces conservatively otherwise and respects rate-limit replies.
  The platform counts writes per player: every card, tab and device of the same player
  shares the limit, so another one can use up part of it.
  Up to a stated forty-eight, ordinary checkpoints are paced as if it were twenty. Above
  that, twenty-eight stay free for the records of paid calls: at sixty, ordinary
  checkpoints use up to thirty-one.
  Since 1.9.19, await checkpoint(undefined, { critical: true }) before showing
  a committed transition. Freeze input until ok. On refusal or SAVE_TIMEOUT
  (unconfirmed after eight seconds) retry the same state without replaying
  a command. Only unnamed ordinary checkpoints can be replaced, and only by
  a covering checkpoint of the same game. Paid records are never combined.
  When a paid turn begins, ordinary checkpoints still waiting in line answer
  { ok: false, reason: 'denied' }: the turn keeps that progress itself. Do not show
  this as a failed save.
  Since 1.9.20 a first save that fails does not keep its slot, and on a stage with
  capabilities().saveGuard, taking, replacing or removing a slot is refused when another
  page saved there since this page read it: a first save moves on to the next free slot,
  replacing and removing reject with slot_conflict.
- The replay envelope in context vars is model-visible and counts toward input
  cost. Keep secrets, author-only information and private data out of command
  arguments. Only adopted commands are stored in this envelope. Replay stops
  at the last recoverable context record when no matching snapshot is present.
  Steps that need private game state can set replay to 'none' and supply public
  facts with vars. The journal keeps the private checkpoint in save storage.
  The envelope carries the route, checkpoint reference and operation identity.
- Use game.assets.url for URL-based loaders and game.assets.preload for required
  groups. An adapter that decodes audio should pass await game.assets.audioBytes(key)
  to decodeAudioData. This shares the preload download and works before audio
  playback is unlocked. Report decode failures through the adapter and call
  game.assets.releaseAudio(key) once the adapter is done with the compressed
  download. Resume the audio context from the player’s gesture.
  The browser bundle is self-contained. It does not load code from external
  package CDNs.

## Save slots (1.1.0, opt in)

createGame(definition, sdk, { slots: true }) keeps each game in one compressed
save key, hg-s0 to hg-s9; without the option nothing changes. Each conversation
plays one slot, its autosave, written every turn as before. { slots: { label } }
also names the game: label(state) runs at every write, so the autosave and the
copies made from it read "Day 2, night" instead of a turn number.
{ slots: { max } } (1.9.0, a whole number from 1 to 10, default 10; anything else throws
when the game is created): no new slot is taken once the card uses max save keys. Every
key counts, also the card's own, other games' and the 1.x ones, but not hg-live. usage()
gives totalKeys: max, and freeSlots 0 from there on; a new game in a chat without a slot,
saveAs() to a new key and that chat's first turn are refused with slots_full, before
anything is sent. Slots beyond max, saved before it was set, are listed, played,
overwritten and deleted as usual. At most 8 leaves the two free keys hg-live needs (see
below), so a page that goes away during a call can take its answer back even with every
slot taken, unless the 1 MB is used up or an older game-core took more keys. game.slots:
- list() rows: { key, label, turn, conversation, origin, savedAt, unsettled,
  bytes, percent, current }; { key: 'legacy', legacy: true, keys } counts 1.x
  keys; { key, newer: true } is a slot a newer game-core wrote (never read or
  overwritten). usage() gives { usedKeys, totalKeys, legacyKeys, freeSlots }.
- saveAs(key?, { label, overwrite }) copies the playing game into key or the
  first free slot and resolves to the key. Later turns never change a copy.
- load(key) copies a slot into this conversation's autosave; the slot itself is
  unchanged and can be loaded again from any conversation. The loaded game takes
  this conversation's position, like a new game: the next turn is a new call.
  A seat whose input is built from game state sees only what came before the
  save. Things kept outside the save under the old execution, such as an AI
  seat's appended history, are re-keyed by definition.branch(state, { execution }),
  which runs once per load (multi-context-table branchRun does it for seats).
- startNew() restarts in the autosave. Use it for the player's own New game button.
  game.save.startNew() is for the game a card starts by itself when nothing was restored: it
  never passes over what "A conversation that cannot be played on" describes, so it cannot replace a save that way.
- While restore() runs (a chat switch starts one by itself) no new game starts and no save is loaded
  (1.9.9): what is on the screen is then another chat's game, or none. game.save.startNew() returns
  false; game.slots.startNew() and load() reject with not_ready at once and are not kept for later.
  Disable your New game button from route:invalidate until state:change (reason restore) or
  save:missing, or say that the game is still loading and let the player press again.
  game.save.import() resolves to false then too. A read that is not answered within 20 seconds
  (60 for restore from Context history) ends as save:missing.
  Changed for cards that only do `(await game.save.restore()) || game.save.startNew()`: when the
  player turns to another chat while the page is still reading, that line gets false from both and
  no game is there until something starts one. Start it from save:missing (when localSlotMismatch is
  false) as well; that event also follows every chat switch that finds no save.
- A save of this chat that cannot be taken out is reported as save:missing with localSlotMismatch.
  A new game then takes a slot of its own; the unreadable save stays, and restore() tries it again.
- remove(key) deletes a slot; 'legacy' deletes the 1.x keys. The playing slot
  cannot be removed.
All of these run between turns and reject with err.code: BUSY, not_ready,
slot_busy (a step still settling), slots_full, slot_unreadable, slot_conflict,
save_over_budget or invalid_plan. Events: slots:change after each change;
save:usage { key, bytes, percent } when the autosave passes 80% of the room it
has. game-turn-ux renderSlots draws the player-facing panel.
- Several pages of one card: each reads the store once, as it opens. When the stage compares versions
  (sdk.capabilities().saveGuard), taking a free slot, saveAs over another one and remove() name the
  version this page read. A slot another page took first is left alone and the game takes the next free
  one; saveAs and remove reject with slot_conflict, after which slots.list() shows what is stored now,
  so show it and ask again. Without saveGuard these three go by what the page read when it opened, and
  may replace or delete what another page saved since: do not tell the player otherwise.
- A first save that fails takes no slot: the next save looks for a free one again. Without saveGuard, one
  that arrived after all leaves its slot behind as an older save of the same chat. A chat opened next
  on the same page takes another slot, unless that one is the last.
- Known limitation: the playing game's own later saves carry no version. Two pages playing the same
  chat, or a slot deleted elsewhere and taken by another chat, can still replace one another.
- Room comes from sdk.save.limits() ({ maxKeys, maxValueBytes, maxTotalBytes }):
  a slot may hold up to maxValueBytes, less whatever every other key of the
  card already stores of maxTotalBytes (the card's own keys count too). Without
  slots each of the ten save keys keeps to a tenth of what the other keys leave.
  A stage without limits() keeps the old 64 KB a value. A turn that would not
  fit is refused before it is sent with save_over_budget; slots.list() percent
  is against the same room. The check sees the store as it is before the call:
  if the card (or another tab) writes its own keys while a turn is out, the
  save after it can still be refused for room (checkpoint() then returns
  reason 'over-budget'). A card that writes large keys of its own should do it
  between turns.

### A conversation that cannot be played on (1.9.4)

- A paid call no save holds (its page closed before writing it), or a main-chat reply or call the
  save names that was deleted or rewritten since, locks the game (game.locked). In the same
  conversation, game.slots.load(key) of another save or game.slots.startNew() then replaces the
  game and plays on: those calls count as spent, nothing is sent and nothing is charged again.
- Loading the slot being played (current: true) changes nothing, here too: its progress since the
  last copy is lost. Let the player save a copy now and then (saveAs).
- Once game.locked is set these reject with not_ready: tell the player to reload the page, then to
  open the saves. It works in the first two minutes after the page opened. Later, what this page
  has not seen may be another tab's progress, and it is refused; reloading starts the time again.
- A turn played while the calls are read is kept: another save or a new game rejects with BUSY.
- Known limitation, older than 1.9.4: in a game with main-chat moves only, after its last reply was
  deleted and the page reloaded, restore() is false and game.save.startNew() then replaces the save.
- slot_busy: this game waits for a result, or a call in this conversation is still running. Offer
  Retry (game.turn.resume({ manual: true })) first.
- Known limitation, as in 1.9.3: in a game with main-chat moves only, when an ordinary chat reply
  after the last move was deleted or rewritten, the next turn still locks after another save was
  loaded or a new game started. Nothing is sent or charged; the player goes on in a new chat.
- Known limitation: progress another tab made within two minutes of this page opening is replaced
  when the player loads a save or starts a new game here.
- Known limitation: after a deleted or rewritten reply and a reload, playing on without loading
  still locks. An AI seat's history kept outside the save, without the card stream, may start
  afresh after a load.

## Card stream (1.3.0, opt in)

definition.channel = { outbox(state, afterSeq) } (multi-context-table tableChannel()
builds it) with { slots: true } and sdk.capabilities().channels: AI seats whose
contexts declare history from the card stream remember through the platform.
- outbox(state, afterSeq, at) returns null (state does not record into the
  stream, such as an older table) or { events, seqs, through, ids?, tail?,
  stale? }: the events after the game's own seq afterSeq, as sdk.channel.append
  events, each one's seq, and the last seq seen. ids and tail name what the
  state holds at each seq and at through; the core keeps the last one with the
  mark and hands it back as at. stale: true means the state no longer holds that
  line (a new match, an import), and the stream starts over from the kept record.
- Stream moves (restore, append, checkpoint) run one at a time.
- Before each context call (turn steps, game.turn.call, narrate) the core appends
  the outbox in batches of 64. A failed append stops the step unsent and
  uncharged; game.turn.retry() writes it once.
- step.vars(state, input, { channels }) (only when the definition has channel;
  other games' vars get state and input as before) and def.branch(state,
  { execution, channels }) say whether this state's seats hear the stream, so a step can send
  only what changes each turn and a load keeps the seats' instances.
- A saveAs whose copy is not written drops the checkpoint it took.
- How far the stream holds the game is kept in the slot (key hg-channel), not
  in the state. saveAs pins a checkpoint into the copy; load restores it (when
  it is gone, another chat's save or one pushed past 16 pins, the stream starts
  empty and the game's kept record is written again); startNew starts an empty
  stream, at once when it replaces a saved game, else at its first AI call; remove and overwrite unpin. A move the stream cannot make yet (BUSY)
  is kept in the slot and made before the next call.
- After a move the platform lists only the calls on the line it moved to. The game reads the
  seats' records right after its own move, and hg-channel keeps which calls it left behind
  (left, gaps): those no longer lock the game when they are not listed (1.9.1; before it, the
  first turn after a load, a new game or a next match in the same chat ended in
  progress_unverified, or was charged once without its answer, and a reload did not help).
  Any other call that goes means another page has moved the stream: this page locks instead of
  playing over it. If the records cannot be read right after a load or a new game, the next
  turn locks uncharged and a reload plays on. A game that an older version left locked plays on
  after a reload; one that was charged offers game.save.continueFromSave().
  - Fixed in 1.9.16: a save played on more than one way, then loaded where a seat has newer calls than
    on the way just left, locked the next turn (progress_unverified) after every reload. Nothing was
    charged or lost, and such a save plays on once the card has 1.9.16.
    Known limitation: a save written by an earlier version is read once for such gaps when it is first
    opened; a call that another page took away from the middle, under a newer one the save knows, is
    not noticed that once.
- A refused call with LIMIT_REACHED while the state feeds the stream has
  row.reason 'context_full': the seat's history no longer fits its model. This
  holds at plan, at run and at a confirmed run's own quote (run(plan,
  { maxCharge })), and game.turn.retryable() keeps reason after a reload, so
  the stopped turn is shown the same way. Retrying the same step is refused
  again; offer another model, an earlier save or skipping the step.
- The stream has no idempotency key: if the page closes after an append and
  before the next save, those events are written again on the next call (a
  seat reads them twice); none is skipped.

## Feedback events

The adapter can subscribe to capability:missing and read capability. For main
chat, turn:step with delivery=not_sent has charged=0. Call turn.retryQuote to prepare a fresh quote with that unsent step's
original input and instance. Ask for confirmation before calling turn.run
again. The turn:needs-attention event with channel=main and delivery=unknown
has charged=null. Its error distinguishes send_failed from confirmation_timeout.
Show the history-based charge explanation for an unresolved main-chat step. Context uncertainty
uses channel=context and does not imply anything about Agent mode.

## Runtime conformance

Run the shared checks on the files from a pinned `community/game-core` bundle
with `node conformance/run.mjs`. The command loads the sibling
`dist/index.mjs`. The SDK fixtures use synthetic records and make no network
or paid calls. The component's `npm test` registers the same runtime cases
against source through `registerRuntimeConformance(test, { createGame, hashState })`.

For a demo's browser check, import `capturePlayableCanvas` from
`conformance/canvas.mjs`. Sample the attached canvas and its intended
viewport container with the renderer's effective `pixelRatio` or its configured
`fixedBuffer: { width, height }`. Capture
`before` on the old turn, resize the viewport, then capture `first` at the
point the new turn first accepts input. Do the measurement there, without
waiting for another animation frame. Pass `{ before, first }` as JSON via
`node conformance/run.mjs --canvas <measurements.json>`.

The command reports JSON with `protocol: 1`, stable check `id` strings and
`passed`, `failed` or `skipped` status. A failed check exits 1. Without
browser measurements the canvas check is skipped and `complete` is false.
A static CLI check can reference the runner or read a local report. Run the
official pinned runner explicitly, without loading executable checks from an
arbitrary card or component source into a static inspection.

## Local preview

Run `hearthroom game preview <card-dir>` to render a full-page game card locally
with a synthetic SDK (zero credits, offline), save phone (`390x844`) and desktop
(`1440x900`) screenshots under `preview/game-shots/`, and list console, exception
and asset-request errors. Pass `--serve` to keep a local preview URL open.

## Reading the seats' records (1.4.1)

- Every check before and after a call reads each seat's record. Each seat now keeps what
  it read up to its last settled entry, for this conversation and this game, and the next
  read starts at that entry: a step reads about one entry per seat however long the game
  has run, where it used to read every seat in full (hundreds of KB per request in a
  twelve-seat game). If that entry is gone (a stream move, a new game, another device), or
  the seat is no longer listed, or this page moved the stream, the seat is read from the
  start. The kept entry proves only itself: entries before it can come back or go without
  the listing saying so (another tab moving the stream, the server undoing a reply rewrite),
  so every seat is also read in full once what it keeps is a minute old, and when the page
  comes back into view (the minute's clock may stand still while the device sleeps). A read that fails
  still fails the check; nothing kept is returned in place of a read.
- A read the platform refuses (RATE_LIMITED) waits the time it names and tries again; all
  reads of one check wait on the same clock. Refused for 30 s, the turn stops with error
  'RATE_LIMITED' (in the row and in game.turn.retryable()) and can be run again. It is
  no longer locked as progress_unverified. Cancel, a conversation switch or dispose ends the
  wait at once.

## Repairs: a call failed for a missing tool, and the step's own line (1.5.0)

- A context call that comes back `failed` with reason `forced_tool_missing` (the platform
  required the step's tool and the model answered without it) is repaired like a complete
  reply with no tool call: it is sent again with a repair hint (`vars.hgRepair`), up to the
  step's repair count. The platform does not say whether the model made no call, several calls,
  or a call to an undeclared name, so the generic line (1.5.1) reads right for all three: "Call
  <tool> exactly once, with every argument its schema requires." spec has forced: true. Each attempt is charged what it used. With the repairs used up,
  the row keeps status 'failed', error 'failed' and reason 'forced_tool_missing', and the turn
  can be retried.
- A step may give `repairHint(state, input, spec)`. When a call must be repaired, spec is
  { code: 'tool_missing' | 'wrong_tool' | 'invalid_tool_args' | 'command_rejected', forced?,
  called?, detail?, hint }, where hint is the generic line. A non-empty string it returns, up to 1000
  bytes, is sent as vars.hgRepair in place of the generic line, and is kept in the sent vars.
  A hook that throws or returns no string leaves the generic line.
- game.turn.retryable() also gives stepCharge: the failed step's own charge ('none' | 'some'
  | 'unknown'), beside charge for the whole turn. In a turn of several seats, seats applied
  before the failed one make charge 'some' while the failed step itself may be 'none'
  (game-turn-ux 1.9.0 shows that one).
- An error thrown with sent: false (1.5.1) also names the step it stopped at (err.step) and
  what that step's own earlier attempts were charged (err.stepCharge: 'none' when nothing of
  it went out), with err.stepIndex, its place among the steps the run was given. err.charged stays the whole turn so far.

## A stop button of the card's own (1.7.0)

- game.turn.stop() stops what is on its way: a call of a turn, ai.call or ai.narrate. It does what
  the player's stop in the platform's call list does. The call settles at what it used and nothing
  after it is sent. An answer that arrives all the same is applied.
- run() resolves with that row's error 'stopped'. A step with a fallback plays it, so a turn that
  stopped on its last step is then complete and there is nothing to retry. Without one,
  game.turn.retry() goes on from the stopped step, also after a reload.
- ai.narrate resolves with the text written so far and its charge. Stopped before it was sent, it
  rejects with AbortError.
- True means there was something to stop, and nothing unsent goes out. The call may still be
  running: wait for run() to resolve before saying it has stopped or offering to go on.
- Between turns it returns false: the card itself then sends nothing more.
- Do not use game.turn.cancel() for a stop button: it gives the turn up and leaves nothing to retry.
- A reply in the main chat is stopped with the chat's own stop button, not with this.
- With game-turn-ux call turnUx.stop() instead: it also ends the pause before an automatic retry.
- When the answer of an ai.call is lost (a dropped connection, also at the very moment of a stop) it
  returns status 'unknown' and nothing more is sent. Make the same call again (same step, input,
  instance and batch, no move in between) to get that answer: since 1.8.1 the very same request goes
  out, so it is charged once whether or not the first one arrived. With 1.9.17 this works across a reload for ai.call and
  ai.narrate. Restore the save before asking again. The core records the request before sending it
  (hg-direct, inside the slot when slots are enabled). A failed write prevents the call. A reply
  already listed with its charge is read directly. An admitted call still running returns unsettled:
  check again with the same arguments. If the list has no admission, a repeat uses the original
  request key. No direct calls are made by restore itself. Checkpoint after applying a result,
  especially after narration, which does not itself advance the game. Before that checkpoint,
  replay direct steps in order. Older saves remain readable. A direct request sent by older code
  without a saved key cannot be identified retroactively.

## A page that goes away during a paid call (1.8.0, with { slots: true })

- A turn run without maxCharge used to be stored nowhere until it settled, so a page that simply
  disappeared during the call left a locked game. It is now recorded right before each paid context
  call, in a save key of its own, hg-live. A page opened later takes the turn up: game.turn.pending()
  is set right after restore(), and game.turn.resume({ manual: true }) reads the answer. Nothing is
  sent or charged again for it. The save slot is not written for this.
- hg-live exists only while such a turn is on its way and is removed once the turn is stored. It is
  one of the card's 10 save keys but counts as free: it gives way to a save. A card that keeps keys
  of its own should not use names starting with hg-, and should use at most 7 keys.
- Known limitation: a card with 8 keys of its own that goes back to a game-core before 1.8.0 can
  have one save slot fewer, because the older version counts a left-over hg-live as taken. A page
  with 1.8.0 removes it.
- Since 1.9.17, without a synchronous browser copy, the call waits for the stage record and
  checks the sending seat again before submitting. With neither slots nor browser storage, it
  waits for the pending journal instead. Without slots, working browser storage holds the same
  in-flight data under hg-flat while normal save writes are coalesced.
- With slots the record is best effort. It is left out when fewer than two keys or 64 KB are free, when it
  cannot be written, and past 28 writes a minute; another chat of the card can replace it. When neither copy can be kept the call still goes out after the seat check.
  Recovery then depends on the platform history and later saves as before 1.8.0.
- A turn with maxCharge is stored in the save slot before each call, as before.
- Known limitation, with the game open in two tabs: a turn cancelled before it was sent can show as
  on its way after a reload. resume({ manual: true }) ends it; nothing is sent or charged.
- When the call cannot be found, resume() ends the step with error 'confirmation_required' and
  nothing is sent. Since 1.8.1 retry(), once the player confirms, sends the very same request, so if
  the first one was only late the two count as one and are charged once. Its result was asked for
  with the game as it was then. When that request fails, the next retry() is a new one.
- retry({ maxCharge }) after such a turn is a new request, because a limit works through a batch: if
  the first one was only late, both are charged. A retry without a limit keeps its key also without slots in 1.9.17.
- The steps after the checked one that this page never sent keep their keys (1.9.7), and
  retryable().unsent is true for them. With the game open on two pages, or a call that was still on
  its way when its page went, whoever sends such a step sends the same request and it is charged once.

### Going on without a press (1.9.8)

- game-turn-ux 1.13.2 does this for a card. For a bar of your own:
  `await game.turn.alone(() => game.turn.resume({ manual: true, keep: true }))`. alone(job) waits for a
  restore under way, then runs job() only while no other page of this browser plays a turn of this game;
  it resolves to whether job() ran, and to false as well where the browser has no Web Locks. Another
  device is not seen.
- keep: true ends nothing that is not certain: with no record of the call, or with progress made
  elsewhere, the turn stays pending, and a resume without it does what it always did.
- pending().own is true while the turn is this browser's to go on with: it was sent from here, no page
  here has seen it end, and the player has not stopped or cancelled it. Without it, leave the turn to
  the player: another device may be playing it. The other way round it cannot tell: a page left open
  here does not see that another device has ended the turn, unless a call was made there since. It is kept in localStorage (hg-own:<game id>:<chat>), so
  it is never set in an opaque frame.
- Turning to another chat during a kept check only stops waiting for the answer; the call goes on. The
  player's stop() and cancel() end it.
- const end = game.turn.playing() tells the other pages of this browser that a turn is being played
  here until end() is called. run(), retry() and resume() do it themselves; use it for a pause between
  two tries.
- createGame(definition, sdk, { locks: null }) turns alone() off; locks takes another object with request.

### Reloaded in the moment the call goes out (1.9.5)

- hg-live is written while the call leaves, not before it, and needs about half a second to arrive.
  A page reloaded, closed or switched to another chat within that time lost the record, and the
  game locked as newer_progress. The record is now also put in the browser's localStorage before
  the call is sent. That is done at once and the call does not wait for it.
- It serves the browser the turn was played in, for a day, and is removed there with hg-live. A chat
  played on elsewhere meanwhile leaves it behind: it counts only while it belongs to the save as it
  is, and hg-live comes first unless this browser's is of a later call of the same turns. An opaque
  frame has no localStorage, and another device does not see it: there, and in a browser that keeps
  no data, the game still locks as newer_progress. So does a game an older version left locked. The
  way on is a new chat; the stuck game stays as it is.
- 1.9.5 still locks when the save before the call was on its way too (the next step sent right after
  a turn or after a checkpoint the card did not wait for) and went down with the page. Use 1.9.6.
- createGame(definition, sdk, { storage: null }) turns it off; storage takes another object with
  getItem, setItem and removeItem.
- The key is hg-live:<game id>. A card should not use names starting with hg- there either.

### Reloaded with the save before the call still on its way (1.9.6)

- save.set shows the page the new value at once and the store has it about half a second later. The
  browser's record named only that new value, so with the write lost it matched nothing. It now also
  names the values the store may still hold instead, and the page opened next takes the call up from
  any of them: the record carries the whole game as it was when the call went out. Nothing waits for
  a write. A save another device made meanwhile is none of them and is never written over.
- A page that stays open no longer locks itself when the next answer is there before a checkpoint
  has been written (two or three writes, one after the other). That checkpoint is given up with
  { ok: false, reason: 'denied' }, and the next one, or the turn's own save, holds the game as it
  then is. Progress made by another page still locks.
- The record of a call is removed only by a write that puts the call into the save: its journal, or a
  checkpoint made after its turn had its outcome. Up to 1.9.5 the last write of a checkpoint, which
  clears the journal of the turn before, removed the record of the next call too. A game that did not
  wait for its checkpoint (at daybreak, say) locked when reloaded from then until that call was saved.
- At more than 20 save writes a minute the writes wait in line, for up to a minute. Reloaded in that
  time in the same browser, the game goes back to its last call and takes it up; moves made after that
  call are gone. save:written is sent when a checkpoint has been stored, not when it is asked for.
- The record is in this browser, so a game reloaded here is taken up; one opened on another device
  before hg-live was stored still locks.
- A turn started right after slots.startNew() or slots.load(), without waiting for them, waits until
  the other game has been written, as it does after save.startNew().
- Known limits. A second tab of the same chat, opened in the same browser while a call and its record
  or the save before it are on their way, takes the call up as well. It is not charged twice, but what
  the two tabs play from then on is not one game: the second locks, or saves the older game over free
  moves of the first. Play a game in one tab. A call cancelled in the moment it leaves, within two
  seconds of the answer before it, takes the record of that answer's turn along: a page gone before
  the next save then loses that turn, and the game locks at the next call. A checkpoint made
  while the outcome of a call is unknown and could not be saved locks the open page; reloaded, it goes on.

## When the server stops answering (1.2.0–1.2.2)

- A save write that fails with NETWORK or RATE_LIMITED after a call went out no longer
  throws out of game.turn.run(): the turn stays pending in memory (game.turn.pending())
  with an unknown row, game.turn.resume({ manual: true }) checks it on the same
  idempotency key, and the pending turn is written on pagehide or the next good save.
  A model failure whose save failed stays retryable.
- A call the server did not answer (NETWORK on every attempt) leaves its unknown row with
  error 'NETWORK', not 'confirmation_unavailable', with or without automatic retries in
  game-turn-ux (1.2.2).
- With { slots: true }, paid calls past a save that sat unchanged for a minute are this
  game's own (a tab still playing writes its save within seconds); calls on this page's
  line count only when this page sent them (1.2.1: another tab retrying the same turn is not
  this page). They are adopted when
  their requests carry the commands to replay them (rows report error 'progress_adopted';
  plan again from the new state). A save written moments ago, another page's line, and
  games without slots still lock as newer_progress; reloading a minute later goes on.
- When those calls cannot be replayed (replay: 'none' steps, as every
  multi-context-table seat, or records that do not line up), the next game.turn.run()
  throws unsaved_progress (sent: false, charged: 0) and the game is not locked.
  game.save.continueFromSave() goes on from the save; run the turn again. The moves of
  those calls are lost, and nothing is charged again.
