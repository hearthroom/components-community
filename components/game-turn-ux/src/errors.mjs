// One table from every way an AI turn can fail to a short code the player can quote
// (HR-SAVE-FULL), the sentence the bar shows, and whether trying again can help.
// game-barrier imports this file too, so both components name a failure the same way.
//
// Inputs, most specific first:
//   - an error game.turn.run()/retry() threw: err.code from game-core (TURN_ERROR_CODES) or
//     the platform SDK, err.sent === false when it never reached the model;
//   - the failing row of a TurnResult: row.reason (the platform's reason for a failed model
//     call), row.error (refusal or game-core code), row.status ('unknown' = sent, no result).

/** kind: before (never sent) | refused (platform said no, nothing charged) | model (the AI call
 * ran and failed) | unknown (sent, outcome not known) | card (the card asked for something the
 * game or platform rejects) | lock (progress must be reloaded).
 * retry: whether Retry can help. id: the code after the prefix. */
export const TURN_ERRORS = Object.freeze({
  save_full: Object.freeze({ id: 'SAVE-FULL', kind: 'before', retry: false }),
  save_write: Object.freeze({ id: 'SAVE-WRITE', kind: 'before', retry: true }),
  // Retry helps once the player deletes a save; the bar also opens the save panel.
  slots_full: Object.freeze({ id: 'SLOTS-FULL', kind: 'before', retry: true }),
  slot_busy: Object.freeze({ id: 'SLOT-BUSY', kind: 'before', retry: false }),
  slot_unreadable: Object.freeze({ id: 'SLOT-UNREADABLE', kind: 'before', retry: false }),
  saves_missing: Object.freeze({ id: 'SAVE-OFF', kind: 'before', retry: true }),
  // Paid turns after the save could not be brought back; the bar offers going on from the save.
  unsaved_progress: Object.freeze({ id: 'UNSAVED', kind: 'before', retry: false }),
  contexts_missing: Object.freeze({ id: 'AI-OFF', kind: 'before', retry: true }),
  not_ready: Object.freeze({ id: 'NOT-READY', kind: 'before', retry: true }),
  busy: Object.freeze({ id: 'BUSY', kind: 'before', retry: true }),
  conversation_changed: Object.freeze({ id: 'SWITCHED', kind: 'before', retry: false }),
  not_sent: Object.freeze({ id: 'NOT-SENT', kind: 'before', retry: true }),
  insufficient: Object.freeze({ id: 'NO-CREDITS', kind: 'refused', retry: true }),
  charge_cap: Object.freeze({ id: 'STEP-COST', kind: 'refused', retry: false }),
  conversations_full: Object.freeze({ id: 'CHATS-FULL', kind: 'refused', retry: true }),
  // A channel-history seat whose record is past what the model reads: the same step is refused
  // again, so no Retry; another model with a longer input, or the save panel to start over.
  context_full: Object.freeze({ id: 'CONTEXT-FULL', kind: 'refused', retry: false }),
  rate_limited: Object.freeze({ id: 'RATE', kind: 'refused', retry: true }),
  model_tools: Object.freeze({ id: 'MODEL-TOOLS', kind: 'refused', retry: true }),
  context_unavailable: Object.freeze({ id: 'AI-UNAVAILABLE', kind: 'refused', retry: true }),
  conflict: Object.freeze({ id: 'CONFLICT', kind: 'refused', retry: true }),
  batch_closed: Object.freeze({ id: 'EXPIRED', kind: 'refused', retry: true }),
  signed_out: Object.freeze({ id: 'SIGNED-OUT', kind: 'refused', retry: false }),
  main_not_sent: Object.freeze({ id: 'MSG-NOT-SENT', kind: 'refused', retry: true }),
  ai_no_action: Object.freeze({ id: 'AI-NO-MOVE', kind: 'model', retry: true }),
  ai_bad_action: Object.freeze({ id: 'AI-BAD-MOVE', kind: 'model', retry: true }),
  ai_too_long: Object.freeze({ id: 'AI-TOO-LONG', kind: 'model', retry: true }),
  // The call ended with no reply at all. The platform does not say whether it was a timeout.
  ai_failed: Object.freeze({ id: 'AI-FAILED', kind: 'model', retry: true }),
  // The platform says the model's line is out of service, and nothing had arrived. Another line or
  // model is the likelier way on.
  line_down: Object.freeze({ id: 'LINE-DOWN', kind: 'model', retry: true }),
  // Part of a reply (perhaps only thinking) had arrived when the call ended.
  ai_interrupted: Object.freeze({ id: 'AI-CUT-OFF', kind: 'model', retry: true }),
  // Stopped: by the player in the platform's AI call panel, or by the platform when the chat
  // branches or goes back while the call runs.
  ai_stopped: Object.freeze({ id: 'AI-STOPPED', kind: 'model', retry: true }),
  ai_moderated: Object.freeze({ id: 'AI-BLOCKED', kind: 'model', retry: true }),
  no_record: Object.freeze({ id: 'NO-RECORD', kind: 'unknown', retry: true }),
  // The server did not answer (a dropped connection or a 5xx). Retry checks the step first, on
  // the same request, so it never charges twice.
  network: Object.freeze({ id: 'NETWORK', kind: 'unknown', retry: true }),
  result_unknown: Object.freeze({ id: 'UNKNOWN', kind: 'unknown', retry: true }),
  card_updated: Object.freeze({ id: 'CARD-UPDATED', kind: 'card', retry: false }),
  card_error: Object.freeze({ id: 'CARD-ERROR', kind: 'card', retry: false }),
  newer_progress: Object.freeze({ id: 'NEWER-SAVE', kind: 'lock', retry: false }),
  progress_unverified: Object.freeze({ id: 'SAVE-UNCHECKED', kind: 'lock', retry: false }),
  slot_conflict: Object.freeze({ id: 'SLOT-CHANGED', kind: 'lock', retry: false }),
  other: Object.freeze({ id: 'OTHER', kind: 'unknown', retry: true }),
});

// Codes as they arrive (game-core, platform SDK, row errors and reasons) → table key.
const BY_CODE = Object.freeze({
  // game-core, thrown before sending
  save_over_budget: 'save_full', save_unavailable: 'saves_missing', not_ready: 'not_ready',
  nothing_to_retry: 'not_ready', disposed: 'not_ready', BUSY: 'busy', conversation_changed: 'conversation_changed',
  invalid_plan: 'card_error', quote_stale: 'card_error', step_version_changed: 'card_updated',
  // save slots
  slots_full: 'slots_full', slot_busy: 'slot_busy', slot_conflict: 'slot_conflict',
  slot_unreadable: 'slot_unreadable', slot_invalid: 'slot_unreadable', unsaved_progress: 'unsaved_progress',
  // platform refusals
  INSUFFICIENT: 'insufficient', CHARGE_LIMIT: 'charge_cap', budget_exceeded: 'charge_cap',
  LIMIT_REACHED: 'conversations_full', context_full: 'context_full', RATE_LIMITED: 'rate_limited', PAUSED: 'rate_limited',
  MODEL_UNSUPPORTED: 'model_tools', tool_mode_unsupported: 'model_tools',
  CONTEXT_UNAVAILABLE: 'context_unavailable', CONFLICT: 'conflict', BATCH_CLOSED: 'batch_closed',
  UNAUTHORIZED: 'signed_out', INVALID_ARGS: 'card_error', NOT_SUPPORTED: 'card_error',
  HOST_DENIED: 'card_error', UNKNOWN_CAPABILITY: 'card_error', invalid_main_text: 'card_error',
  // send_failed alone is unconfirmed; game-core turns a proven refusal into main_not_sent.
  send_failed: 'result_unknown', main_not_sent: 'main_not_sent',
  // the model call
  forced_tool_missing: 'ai_no_action', tool_missing: 'ai_no_action',
  wrong_tool: 'ai_bad_action', invalid_tool_args: 'ai_bad_action', command_rejected: 'ai_bad_action',
  output_limit: 'ai_too_long', service_unavailable: 'line_down', failed: 'ai_failed',
  interrupted: 'ai_interrupted', stopped: 'ai_stopped', moderated: 'ai_moderated',
  // outcome. A dropped call's entry is gone from the platform's record.
  discarded: 'no_record',
  confirmation_required: 'no_record', confirmation_unavailable: 'result_unknown',
  confirmation_timeout: 'result_unknown', NETWORK: 'network',
  newer_progress: 'newer_progress', progress_unverified: 'progress_unverified',
});

/** Codes this table names; the README lists the same set. */
export const KNOWN_CODES = Object.freeze(Object.keys(BY_CODE));

// The SDK reports a full save slot as INVALID_ARGS with these messages (no code of its own yet).
const SAVE_FULL_MESSAGE = /save value is too large|too many save keys|save quota exceeded|saves are full/i;
// Of those, the store itself is full: deleting a save helps. The website's message ("saves are
// full: 10 keys or 1 MB in total") does not tell keys from space.
const STORE_FULL_MESSAGE = /too many save keys|saves are full/i;

/** Table key for an error thrown by game.turn.run()/retry(). */
export function keyOfThrown(error) {
  const code = typeof error?.code === 'string' ? error.code : '';
  const sent = error?.sent === false ? false : undefined;
  if (code === 'capability_missing') return error?.data?.capability === 'saves' ? 'saves_missing' : 'contexts_missing';
  if (code === 'INVALID_ARGS' && sent === false && STORE_FULL_MESSAGE.test(String(error?.message ?? ''))) return 'slots_full';
  if (code === 'INVALID_ARGS' && SAVE_FULL_MESSAGE.test(String(error?.message ?? ''))) return 'save_full';
  if (sent === false) {
    if (BY_CODE[code] && TURN_ERRORS[BY_CODE[code]].kind === 'before') return BY_CODE[code];
    // A platform error while saving before the send (RATE_LIMITED, NETWORK…): the save did not land.
    if (code && !['card_error', 'card_updated'].includes(BY_CODE[code])) return 'save_write';
    return BY_CODE[code] || 'not_sent';
  }
  return BY_CODE[code] && TURN_ERRORS[BY_CODE[code]].kind !== 'before' ? BY_CODE[code] : 'result_unknown';
}

/** Table key for the failing row of a TurnResult. */
export function keyOfRow(row) {
  if (!row || typeof row !== 'object') return 'other';
  if (row.error === 'newer_progress' || row.error === 'progress_unverified') return BY_CODE[row.error];
  // An unknown outcome is never named as a refusal: a main step whose send failed may
  // still have gone out (send_failed stays unknown until the history proves otherwise).
  if (row.status === 'unknown') return row.error === 'NETWORK' ? 'network' : 'result_unknown';
  // game-core 1.6.0 names what the AI got wrong after its repairs; a move the game refused
  // carries the game's own message as the error, so toolError is the reliable name.
  if (typeof row.toolError === 'string' && BY_CODE[row.toolError]) return BY_CODE[row.toolError];
  // The platform gives service_unavailable both when nothing arrived and when a reply was cut
  // off; the row's error tells the two apart.
  if (row.error === 'interrupted' && row.reason === 'service_unavailable') return 'ai_interrupted';
  if (typeof row.reason === 'string' && BY_CODE[row.reason]) return BY_CODE[row.reason];
  if (typeof row.error === 'string' && row.error) return BY_CODE[row.error] ?? 'other';
  // Without an error, the status alone: a stopped row did not run, which is not the player's stop.
  if (typeof row.status === 'string' && row.status !== 'stopped' && BY_CODE[row.status]) return BY_CODE[row.status];
  return 'other';
}

const PREFIX = /^[A-Z][A-Z0-9]{0,7}$/;
/** 'HR-SAVE-FULL' for a table key; a card may use its own prefix (A–Z, 0–9, up to 8). */
export function errorCode(key, prefix = 'HR') {
  const entry = TURN_ERRORS[key] || TURN_ERRORS.other;
  return `${PREFIX.test(String(prefix)) ? prefix : 'HR'}-${entry.id}`;
}

// One line, printable, short: messages from the platform are already scrubbed of content,
// and this keeps anything else (a card's own error text) from carrying a whole prompt.
export function clip(value, max = 160) {
  const text = String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

/** The text the player copies into a bug report: the code, the failing step, what the
 * platform said, versions and time. No game state, inputs, model replies or ids. */
export function errorReport(detail, { prefix = 'HR', version = '', locale = '', model = '', seatModel = '', now = new Date() } = {}) {
  const d = detail || {};
  const lines = [errorCode(d.key, prefix)];
  const at = (() => { try { return now.toISOString(); } catch { return ''; } })();
  if (at) lines.push(`time: ${at}`);
  if (d.step) lines.push(`step: ${clip(d.step, 64)}${d.actorLabel ? ` (${clip(d.actorLabel, 32)})` : ''}`);
  const outcome = [d.status && `status ${clip(d.status, 32)}`, d.charge && `charge ${clip(d.charge, 16)}`, d.turnCharge && `turn ${clip(d.turnCharge, 16)}`,
    Number.isSafeInteger(d.attempts) && d.attempts > 0 ? `retries ${d.attempts}` : ''].filter(Boolean).join(', ');
  if (outcome) lines.push(`outcome: ${outcome}`);
  const said = [d.raw && clip(d.raw, 48), d.reason && clip(d.reason, 48), d.rowStatus && `row ${clip(d.rowStatus, 24)}`,
    d.sent === false ? 'not sent' : ''].filter(Boolean).join(', ');
  if (said) lines.push(`error: ${said}`);
  if (d.name || d.message) lines.push(`exception: ${clip(d.name || 'Error', 40)}: ${clip(d.message)}`);
  // The seat's own model (the card names it) is the one the failed step ran on; the chat's model
  // is a different choice and is labelled as such.
  if (seatModel) lines.push(`seat model: ${clip(seatModel, 64)}`);
  if (model) lines.push(`chat model: ${clip(model, 64)}`);
  lines.push(`component: game-turn-ux ${clip(version, 16)}${locale ? `, ${clip(locale, 16)}` : ''}`);
  return lines.join('\n');
}
