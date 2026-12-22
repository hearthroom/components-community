// Codes on the errors game.turn.run() / retry() / plan() throw, so a status line can name the
// cause instead of matching message text. Messages stay as they were; the code is the contract.

/** Codes game-core puts on thrown errors (err.code). Platform SDK errors keep their own codes. */
export const TURN_ERROR_CODES = Object.freeze([
  'BUSY', // another turn or a restore is running
  'not_ready', // no game loaded yet, or an unfinished turn must be resumed first
  'nothing_to_retry', // retry() with no failed turn left to retry
  'disposed', // the game was torn down
  'invalid_plan', // the card asked for steps the definition does not allow
  'step_version_changed', // the card changed a step since the failed turn
  'quote_stale', // the quote no longer matches the game
  'capability_missing', // err.data.capability: 'contexts' | 'saves' | ...
  'save_unavailable', // save storage cannot be read or written
  'save_over_budget', // the pending journal or checkpoint index would pass its size budget
  'conversation_changed', // the player switched conversation during the call
  'slots_full', // no free save key for a new slot
  'slot_conflict', // another page saved this slot since it was read, or the key is not this game's
  'slot_busy', // the slot has a turn that has not settled
  'slot_unreadable', // game.slots.load: the slot holds no game this version can play
  'reload_first', // game.slots.leave: this page was hidden since it opened, so it must be reloaded before the press
  'unsaved_progress', // paid turns of this game after its save cannot be restored: game.save.continueFromSave()
]);

export function turnError(code, message, data) {
  const error = new Error(message);
  error.code = code;
  if (data) error.data = data;
  return error;
}

// sent: false means this call never reached the model; charged is what earlier steps of the
// same turn were charged (0 when nothing was sent at all, null when not known).
export function markNotSent(error, charged = 0, step = null) {
  if (!error || typeof error !== 'object' || Object.isFrozen(error)) return error;
  if (error.sent === undefined) error.sent = false;
  if (error.charged === undefined) error.charged = charged;
  // charged covers the whole turn; step names the step that was not sent, and stepCharge what
  // its own earlier attempts (a failed call before a repair) were charged.
  if (step && error.step === undefined) Object.assign(error, step);
  return error;
}
