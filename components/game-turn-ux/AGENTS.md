# AI turn status bar

Load the bundle from the card's asset manifest, give it the game from official/game-core
and run every AI turn through it:

    const { createTurnUx } = await import(url('turn-ux'));
    const turnUx = createTurnUx({ game, sdk, barrier: true,
      onStatusChange: (state) => { button.disabled = ['running', 'needs_reconcile',
        'locked', 'rate_limited'].includes(state.status); } });
    const removeBanner = turnUx.renderBanner(contentElement);
    button.onclick = () => turnUx.execute(steps).catch(() => {});

- execute(steps) calls game.turn.run(steps) directly: no quote, no confirmation dialog.
  Steps use game-core's shape { step, input?, instance?, actorLabel? }. When run throws,
  the bar updates first and execute rethrows, so add .catch.
- getState().status is one of ready, invalid_input, running, insufficient,
  tool_unsupported, rate_limited, needs_reconcile, locked, failed_uncharged,
  failed_charged. Disable your action only for running, needs_reconcile, locked and
  rate_limited. rate_limited returns to ready by itself: it counts down retryAfterSec
  when the platform gives a wait time, otherwise it clears after 15 s without a number.
- state.unsaved ({ reason: 'full' | 'write', saving? }, 1.14.0 with game-core 1.10.0) says the
  last turn counts and is not saved yet. It can come with any status and is not one: do not
  disable play for it. The game saves again by itself; a step that must wait for the save ends as
  failed_uncharged with Retry. The bar shows state.unsaved while the status is ready, with Save again (core.saveAgain()), and View saves (onOpenSlots) when the space is
  full. A store that is full is shown at once; any other write that failed is not, the second
  in a row is. A card with its own status line reads state.unsaved in onStatusChange and calls saveAgain() from its button.
- state.savesWaiting (true, any status): writes wait for the platform's limit of 20 a minute. The bar
  says that leaving now may cost the last few moves.
- The bar never shows prices or amounts. getState().charge is 'none', 'some' or
  'unknown'; spending is in the site's Records panel.
- With community/game-barrier on the card pass barrier: true, so locks and main-chat
  failures show once, in the barrier. Put the banner container inside the barrier
  root so it moves below the barrier strip.
- A step waiting to be checked when the page is opened, shown again or back on line is checked by the
  bar itself, once each time, and the turn that was under way is finished (1.13.2, with game-core 1.9.8;
  autoCheck: false turns it off). The card's next turn is the card's to start: wait for 'ready' as
  after any turn, and do not call reconcile() on load. It stays needs_reconcile, for the player, when
  the call has no record, the answer does not come, the player stopped or cancelled the turn, the step is a message to
  the main chat, the page is hidden, the turn was sent from another browser or device, another page of
  this browser plays it or has seen it end, or the browser has no Web Locks or storage (an opaque frame).
  While it checks the game is busy, as in any turn: dispatch() is refused and startNew() returns false. Then reconcile() is what a press on "Check progress" does; the bar also checks as one of the
  automatic attempts right after a turn this bar ran. After a press on it, the steps of the same turn that
  were certainly never sent (every row after the last applied one is stopped /
  confirmation_required, charged 0, settled) run by themselves (1.13.1, with game-core 1.9.7, whose
  retryable().unsent says each is charged once whichever page sends it); a step that may have been sent, a message to the main chat, a stop or another
  conversation leaves Retry to the player. A card's own check button must
  not promise that nothing more is charged.
- A failed AI step is first retried on its own: autoRetry (default 2 attempts, after 1 s
  then 3 s; a number, { attempts, toolFailures, delaysMs }, or 0 to turn it off).
  An AI that still made no valid move after game-core's repairs (isToolFailure: row.toolError,
  game-core 1.6.0 context steps only) is not retried on its own unless the card sets
  toolFailures (default 0, at most 5; for cards that run without anyone watching): every try
  is charged, so the bar stops with Retry and Switch model (1.10.0). Rows from an older
  game-core, and main-channel steps, keep the automatic tries they always had.
- state.failedStops (≥ 2): tries in a row of the same step, by its place in the turn (seats
  may share a step name), that ended on the bar as a tool failure. Counted when a try's result
  settles, never when a kept failure is shown again; a success, a stop of another kind, a
  model switch (the picker closing), a Skip the card accepted or a new turn starts over; a
  wait or a check keeps it. A reload starts at 0. With it, Switch model comes first and the line
  is e_ai_repeat (a card overriding e_ai_no_action / e_ai_bad_action should override it too). execute() resolves only
  after those attempts, with the last TurnResult; meanwhile getState() is 'running' with
  retryAttempt: n and the bar says which attempt runs. Retries go through
  game.turn.retry(), so nothing applies twice; an answer whose arrival is unknown (a
  timeout after sending, or a reply the platform kept no record of) is first checked with
  game.turn.resume(), once per send and without using up an attempt, so a turn that runs
  out of attempts ends on Retry, not on the check-progress button. Low credits, models without tools, refused
  or changed steps are not retried on their own; a rate limit retries after its countdown.
  A call the player stopped from the platform's AI call panel (HR-AI-STOPPED) is never sent
  again on its own, after a reload included: only Retry sends it (1.12.0). Neither is a call that
  was charged and is gone from the platform's record ('discarded'): when Retry finds one while
  checking, it shows the charge and stops, and the next press sends the step again (1.12.1). A stop during a
  repair needs game-core 1.6.0 or later. Known limit: on a step with a fallback whose fallback
  move the game refuses too, game-core up to 1.6.0 reports the refusal instead of the stop, and
  the bar retries.
- turnUx.stop() is for a stop button the card draws itself (1.13.0, needs game-core 1.7.0). It stops the
  call on its way, the pause before an automatic retry and a countdown alike, and nothing is sent
  again until the player acts. Until the call has settled the state is running with stopping: true
  and the bar says "Stopping…". It then ends as HR-AI-STOPPED with Retry, or as ready when the
  step's default move finished the turn. It returns false when nothing was under way: the card then
  only stops sending its own next turn. The bar hides between turns, so a button that must not show
  whether an AI is answering has to be drawn by the card and stay visible.
- Retry on a step whose result is unknown first checks the earlier call. Stopped during that check,
  by turnUx.stop() or in the platform's call list, the step is not sent again until Retry is pressed
  once more (1.13.0).
- What the bar says about a failed call is only what the platform reported (1.12.0):
  HR-AI-CUT-OFF when part of a reply had arrived, HR-AI-FAILED when nothing had (the platform
  does not say whether that was a timeout), HR-LINE-DOWN when nothing had and the platform says
  the model's line is out of service (1.13.1, error.key line_down; Switch model comes first). An error code the table does not know is HR-OTHER,
  never a guessed cause. state.charge names a step, not a seat: two seats that share one step
  name share it, so the charge line does not say whose charge it was.
- A thrown game.turn.run()/retry() counts as not sent only when game-core marks it
  (err.sent === false, game-core 1.0.12 or later; err.charged is what earlier steps of
  the turn were charged). Then the bar names the cause (HR-SAVE-FULL, HR-AI-OFF, ...)
  and Retry sends the same steps again where that can help. An unmarked throw may have
  gone out: the charge shows as unknown and Retry appears only if game-core kept the
  turn as retryable. execute() still rejects with the error.
- Every failure status carries state.error = { key, code, step, actorLabel, raw, reason,
  sent, name, message, attempts }; code is 'HR-<ID>' (errorPrefix changes HR). The bar
  shows the code and a details box with "Copy error report"; reportText() gives the same
  text to a card that has its own report form. The report never holds game state,
  inputs, model replies or ids. The full table is TURN_ERRORS in src/errors.mjs and in
  the README; game-barrier imports the same file, so both name a failure alike.
- Failures that retrying cannot get past (a full save, a switched chat, a card setup
  error, a changed step, signed out, a per-turn cost over the card's setting) offer no
  Retry button.
- With autoRetry on, execute() may also resolve null (a timed-out step was checked and is
  still unconfirmed: the bar shows the check button) or reject when an automatic retry
  throws; branch on getState(), not on the result alone. A retry after a rate-limit
  countdown runs after execute() has returned, so a card loop that starts the next AI turn
  must wait while getState().status is 'running' as well as when the bar shows a failure.
- When those attempts run out on retryable failures (upstream 5xx, exhausted repair,
  admission refusal, offline before send, or post-reconcile unsubmitted turn), the banner
  automatically shows a Retry button
  wired to retry() -> game.turn.retry() with zero extra card code. Pass onSwitchModel to
  also show a Switch model button (for example calling roster.pickModel(seatId) from
  community/ai-player-roster; or it appears automatically when sdk.model.openPicker is
  available on the host).
- A model that cannot do the step (MODEL_UNSUPPORTED, the platform's "unsupported" refusal,
  HR-MODEL-TOOLS) is refused again on the same model: the bar shows Switch model and no
  Retry; once the picker has closed, Retry appears.
- state.charge is the failed step's own charge (1.9.0): its rows in this result and in the
  turn's earlier automatic attempts. Seats applied before it in the same turn are
  state.turnCharge (set only when it differs) and the report's 'turn' word. A kept failure
  uses game-core's retryable().stepCharge when given (game-core 1.5.0), else its charge.
  The same holds when a wait ends, a check finds nothing, a retry is not sent, or credits run
  out: earlier attempts of the failed step count toward charge, the rest toward turnCharge.
  A step not sent is judged by err.stepCharge (game-core 1.5.1: its own earlier attempts, e.g.
  a charged first call before a refused repair); without it, by err.charged (the turn so far).
- While a seat's call is repaired (a failed attempt sent again), the bar and the run log stay
  on that seat.
- Pass optional seatModel(state) (sync, returns a name) so the copyable report names the model
  the failed seat ran on (`seat model:`); the chat's model is reported as `chat model:`.
- Pass optional onSkip(state) to also show a Skip button in failure states (state.canSkip).
  Without onSkip, no Skip button is rendered and the bar keeps Retry / Switch model only.
  A step that may have gone through never shows Skip, and skip() does nothing: the card's
  move would replace the AI's (1.11.0). That is a failed row whose own status is unknown, or
  a turn that threw after its call may have gone out (not err.sent === false) with its
  charge unknown. A failure whose outcome is known keeps Skip even when its charge is
  unknown. When such a step has nothing left to confirm or retry, state.canRecheck shows
  Continue (text.proceed, core.recheck()). The line says the step may have gone through and
  that the game checks before it sends the next step (failed_recheck). A reason that would
  say the step was not sent gives way to it; a full save says so too (failed_recheck_full);
  a refusal of its own such as signed_out keeps its line. The line does not point to a
  reload: after one, game-core 1.6.0 rebuilds the step as no record with Retry and Skip. A step the game holds is confirmed; a kept failure shows Retry;
  otherwise the bar returns to ready, and the card starts its next turn as it does after
  any ready (game-core reads the seats before it sends anything).
  HR-CONTEXT-FULL (game-core reason context_full: a channel-history seat is past what the
  model reads) shows Switch model, View saves (onOpenSlots) and Skip, never Retry.
  HR-SLOTS-FULL (every save slot taken, or the website refused a write because the saves are
  full, 1.12.2) shows View saves (onOpenSlots) and Retry, no Switch model or Skip, and retries
  once when a slot is freed. No failure in saving the game (HR-SAVE-FULL,
  HR-SAVE-WRITE, HR-SAVE-OFF, HR-SLOT-BUSY, HR-SLOT-UNREADABLE) shows Switch model.
  HR-SAVE-FULL shows no Retry (the same step does not fit again), but View saves
  (onOpenSlots) and Skip (onSkip) when given, so a bar with dismissible: false still has a
  way on (1.6.1). When the full save was hit after the step may have gone through, Continue
  replaces Skip (1.11.0, below).
  The component never applies a fallback move on its own: your onSkip handler decides how
  to advance or substitute the failed seat, and returning false keeps the failure banner
  open. skip() guards against re-entrancy and refuses to run while needs_reconcile or
  locked.
- Use setInvalid(message) for your own input checks before execute, dismiss() to close
  a failure notice, and dispose() plus the remove function when leaving.
- For auto-driven table cards, pass dismissible: false so closing the banner cannot
  reschedule a new turn; judge continuation from execute()'s applied/fallback rows plus
  getState().status === 'ready' (never by whether the active seat changed, since a seat
  may keep its turn). Never pass a secret-phase actorLabel into steps.

## Save panel (1.5.0)

For a game created with { slots: true }, ux.renderSlots(container, { onClose, label })
draws the save panel into a container the card provides and returns a remover.
label(state) names a save the player makes ("Day 2, night"); without it the
list names saves by turn.
The autosave row shows the name from createGame(..., { slots: { label } }); without
one it shows the turn. Pass the same function to both.
Give the card its own button that opens it. Pass onOpenSlots to createTurnUx so
the status bar's one-time "slots running out" line (one free slot or none) can
open the panel. Panel wording can be overridden with slotsCopy; SLOT_TEXT lists
the keys. Failed panel actions show their own sentence and an HR- code.

## When the server stops answering (1.6.0–1.6.1)

- HR-NETWORK: a step sent while the server did not answer. The bar checks it once on
  its own; while it is still unknown the only button is Retry, which checks the step on
  the same request and sends it again only if it did not go through.
- HR-UNSAVED (game-core unsaved_progress): the only button is "Continue from save"
  (ux.continueFromSave()), which goes on from the save and runs the same steps again.
  No Switch model or Skip: either would stop at the same place.
- A turn whose paid steps the platform had already settled ends with rows
  'progress_adopted'; the bar returns to ready so the card plans from the new state.
