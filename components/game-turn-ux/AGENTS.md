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
- The bar never shows prices or amounts. getState().charge is 'none', 'some' or
  'unknown'; spending is in the site's Records panel.
- With community/game-barrier on the card pass barrier: true, so locks and main-chat
  failures show once, in the barrier. Put the banner container inside the barrier
  root so it moves below the barrier strip.
- The bar reads only local state on load. reconcile() goes to the network and runs only
  when the player presses "Check progress" (the needs_reconcile button).
- On retryable failures (upstream 5xx, exhausted repair, admission refusal, offline before
  send, or post-reconcile unsubmitted turn), the banner automatically shows a Retry button
  wired to retry() -> game.turn.retry() with zero extra card code. Pass onSwitchModel to
  also show a Switch model button (for example calling roster.pickModel(seatId) from
  community/ai-player-roster; or it appears automatically when sdk.model.openPicker is
  available on the host).
- Pass optional onSkip(state) to also show a Skip button in failure states (state.canSkip).
  Without onSkip, no Skip button is rendered and the bar keeps Retry / Switch model only.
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
