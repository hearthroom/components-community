// The one bar that says what is wrong or slow: what happened and what a press does. Whether credits
// were charged is told in its details only. Built from the turn component's status; the page draws
// it. At night it never says which seat, what it was doing or how often it failed.

import { LONG_CHECK_S } from './waiting.mjs';

/** Trouble that has a cause to tell: what failed is not the seat's answer. */
export const WHY = ['signed_out', 'charge_cap', 'conversations_full', 'context_full', 'context_unavailable', 'conflict', 'conversation_changed', 'saves_missing', 'contexts_missing', 'save_write', 'unsaved_progress', 'ai_moderated', 'card_updated', 'card_error', 'slot_busy', 'slot_unreadable'];

/**
 * @param {object} x
 *   turn: turnUx.getState(), seat: the failed or awaited seat's number (0 unknown), night,
 *   secret: the step may not be named by day either, speech: the seat was asked to speak,
 *   paused: the player's stop holds, waited: seconds an AI seat has been awaited, sent: a call is
 *   on its way, flying: a call is on its way or about to be, idle: seconds nothing moved with no call on its way, saveFull, switched, resume,
 *   line: the seat that stopped was switched off a line that other seats use too; { model } is
 *   what it was switched to, '' for the chat's own, { down } that the line is out of service
 *   toVote: { left } the player skips to the vote, with that many seats still to speak,
 *   out: the player watches, checking: a check is running, checkedFor: for how many seconds, checked: it came back with nothing,
 *   lost: the match could not be written to the saves, guest: because nobody is signed in,
 *   rejoin: the component's words for asking again after the line gave no answer,
 *   why: the component's sentence for trouble of its own kind (WHY), or for a line out of service
 * @returns null or { info, title, body, more, code, main, side, own, act }
 *   main / side: [action, text key]; own: the bar carries its own button even beside a page's
 */
export function statusOf(x, w) {
  const { turn, night, out } = x;
  // A seat asked for its shot is as secret by day as the night is: naming it would name the hunter.
  const hush = night || x.secret;
  const no = x.seat ? w('common.seatNo', { n: x.seat }) : '';
  const RETRY = ['retry', 'error.retry'], CHECK = ['check', 'error.check'], MODEL = ['model', 'error.switchModel'], RESUME = ['resume', 'error.resume'];
  const WATCHING = { retry: 'error.spectator.retry', check: 'error.spectator.check', model: 'error.spectator.switch', resume: 'error.spectator.resume' };
  const watching = (main) => (out && WATCHING[main?.[0]] ? w(WATCHING[main[0]]) : '');
  // press: what the main button does. For a player who only watches, the line that the game waits for it says that.
  const row = ({ press, ...o }) => { const lead = watching(o.main); return { info: false, own: false, main: null, side: null, more: '', code: '', ...o, lead, body: [o.body, !lead && press && w(press)].filter(Boolean).join(' ') }; };
  const code = turn.error?.code ?? '';
  const st = turn.status;
  // The component gives no charge word when nothing was charged for certain (a refusal), and none
  // while a call is still to be confirmed.
  const charge = turn.charge ?? (st === 'needs_reconcile' ? 'unknown' : 'none');
  const charged = w({ some: 'error.charge.some', unknown: 'error.charge.maybe' }[charge] ?? 'error.charge.none');
  const lines = (...list) => list.filter(Boolean).join(' ');

  if (turn.stopping) return row({ title: w('status.stopping.title'), body: w('status.stopping.body'), stopping: true });
  // With a call on its way the match has found its place, though that is written once the call is settled.
  if (x.saveFull && !x.flying) return row({ own: true, full: true, title: w('status.savefull.title'), body: w('status.savefull.body'), more: w('status.savefull.more'), main: ['saves', 'error.viewSaves'], code });
  // A match without a place among the saves is not played on: no AI is asked before it has one.
  // A visitor's match is never kept, so for them trying again would not help.
  if (x.lost && x.guest && !x.flying) return row({ title: w('status.signin.title'), body: w('status.signin.body') });
  if (x.lost && !x.flying) return row({ title: w('status.lost.title'), body: w('status.lost.body'), more: w('status.savefull.more'), main: ['resave', 'error.retry'] });
  // The line gave no answer and the same step is asked about again: the component's own words, which name no seat.
  if (turn.rejoining && x.rejoin) return row({ info: true, title: x.rejoin });
  if (x.checking) return row({ info: true, title: night ? w('status.nchecking.title') : no ? w('status.checking.title', { seat: no }) : w('status.checkingStep.title'), ...(x.checkedFor >= LONG_CHECK_S ? { own: true, body: w('status.checking.long'), main: ['stop', 'top.stop'] } : { body: w('status.checking.body') }), more: w('status.checking.more') });
  // The seat that stopped has its new model; the others on the line it left are asked about.
  if (x.line) return row({ title: x.line.model ? w('line.title', { model: x.line.model }) : w('line.titleFollow'), body: w(x.line.down ? 'line.body' : 'line.bodyKeep'), main: ['lineall', 'line.all'], side: ['lineone', 'line.one'] });
  if (x.paused) return row({ title: w(night ? 'status.nstopped.title' : 'status.stopped.title'), press: 'press.resume', more: night ? w('error.charge.dawn') : lines(charged, w('status.stopped.more')), main: RESUME, side: MODEL, stopped: true });
  const failed = ['failed_uncharged', 'failed_charged', 'insufficient', 'tool_unsupported', 'needs_reconcile'].includes(st);
  const unsure = st === 'needs_reconcile' || (turn.canRecheck && !turn.canRetry);
  // Retry first, or another model where a plain retry is not offered or not likely to help.
  const again = (modelFirst) => {
    const first = !turn.canRetry || modelFirst;
    return { main: first ? MODEL : RETRY, side: first ? (turn.canRetry ? RETRY : null) : MODEL, press: first ? 'press.model' : 'press.retry' };
  };
  const down = turn.error?.key === 'line_down';
  if (st === 'rate_limited') return row({ title: w('status.rate.title', { seat: night || !no ? w('night.label') : no, n: turn.retryAfterSec ?? 15 }), body: w('press.auto'), more: w('error.charge.none'), wait: true, code });
  // Trouble a plain retry does not mend (signed out, a chat switched, a record too long to read):
  // the component's own sentence says what it is. It names no seat, so the night may show it too.
  if (failed && x.why && !down) {
    const key = turn.error?.key, model = turn.canSwitchModel && ['context_full', 'ai_moderated', 'context_unavailable'].includes(key) ? MODEL : null, retry = turn.canRetry ? RETRY : null;
    const fromSave = key === 'unsaved_progress' ? ['fromsave', 'error.fromSave'] : null, first = fromSave ?? model ?? retry;
    // At night a word on the charge would tell that a seat was at work.
    return row({ title: w(night ? 'status.nerror.title' : 'status.hidden.title'), body: x.why, more: night ? '' : charged, main: first, side: first === retry ? null : retry, code });
  }
  if (failed && hush) {
    const title = w(night ? 'status.nerror.title' : 'status.hidden.title'), hidden = w(night ? 'status.night.noSeat' : 'status.hidden.more');
    // That credits are missing tells nothing of who was asked.
    if (st === 'insufficient') return row({ title: w(night ? 'status.nocredits.night' : 'status.nocredits.hidden'), press: 'press.pay', main: RETRY, side: MODEL, code, more: charged });
    const more = lines(night && charge !== 'none' ? w('error.charge.dawn') : charged, hidden);
    if (st === 'tool_unsupported') return row({ title, ...again(!turn.canRetry), code, more });
    if (unsure) return row({ title, press: 'press.check', main: CHECK, code, more });
    return row({ title: night && x.checked ? w('status.nretry.title') : title, body: down ? x.why : '', ...again(down), code, more });
  }
  if (failed) {
    const seat = no || w('common.you');
    // The step may have no seat left to answer: only its result is still to be written.
    if (unsure) return row({ title: no ? w('status.unconfirmed.title', { seat }) : w('status.unsureStep.title'), press: 'press.check', main: CHECK, code, more: charged });
    if (st === 'insufficient') return row({ title: w('status.nocredits.title', { seat }), press: 'press.pay', main: RETRY, side: MODEL, code, more: lines(charged, w('status.nocredits.more')) });
    if (st === 'tool_unsupported') return row({ title: w('status.tool.title', { seat }), ...again(false), code, more: charged });
    const twice = turn.failedStops >= 2, bad = turn.error?.key === 'ai_bad_action';
    const title = twice ? (x.speech ? 'status.failed2.title' : 'status.step2.title') : bad ? (x.speech ? 'status.bad.title' : 'status.stepBad.title') : x.speech ? 'status.failed.title' : 'status.step.title';
    return row({ title: w(title, { seat }), body: down ? x.why : '', ...again(twice || down), code, more: lines(charged, w(bad ? 'status.bad.more' : 'status.failed.more')) });
  }
  if (x.idle > 60) return row({ title: w('status.stuck.title'), body: w('status.stuck.body'), more: w('error.charge.records'), code: 'WF-STALLED' });
  // Only while that seat is still the one answering: the table may be past it within the 8 seconds.
  if (x.switched && (night || !x.seat || x.switched === true || x.switched === x.seat)) return row({ info: true, own: true, title: night || !no ? w('status.nswitched.title') : w('status.switched.title', { seat: no }), body: '', main: ['clear', 'common.gotIt'] });
  // The night's length says who is at work, so a slow night says nothing.
  if (!night && no && x.waited >= 120) return row({ info: true, title: w('status.slow2.title', { seat: no }), body: w('status.slow2.body'), code: 'WF-WAITING' });
  if (!night && no && x.waited >= 45) return row({ info: true, title: w('status.slow.title', { seat: no }), body: w('status.slow.body') });
  // Skipping to the vote: the speeches still go out one by one, so say how many are left.
  if (x.toVote) return row({ info: true, own: true, title: w('status.tovote.title'), body: x.toVote.left ? w('status.tovote.body', { n: x.toVote.left }) : w('status.tovote.last'), main: ['ffoff', 'status.tovote.off'] });
  if (x.saveLow) return row({ info: true, own: true, title: w('status.savelow.title'), body: w('status.savelow.body'), main: ['saves', 'error.viewSaves'], side: ['roomok', 'status.savelow.later'] });
  return null;
}
/** Whether the bar holds the match: its button takes the place of the page's Next. */
export const holds = (b) => Boolean(b) && !b.info && !b.own;
/** What the page says in place of who is at work while only the player can move the match on, as a
 * text key; '' while a call is on its way (flying), whatever the bar says, a stop is under way or the match goes on by itself. */
export const haltOf = (b, flying = false) => (flying ? '' : b?.full ? 'next.fullSaves' : (holds(b) || b?.halts) && !b.stopping && !b.wait ? 'next.halted' : '');

/** What stops the room's AI players, and who can get them going. `holder` is the member whose device
 * runs the match: only that device may ask again. The page around the game also tells when the payer runs
 * short, but that notice can be closed while the match still waits. */
export function roomAiRow(status, holder, w, failCount = 0) {
  const row = (title, body, main = null, side = null) => ({ info: true, own: true, halts: true, title: w(title), body, lead: '', more: '', code: '', main, side });
  if (status === 'needs_payer' || status === 'payer_short') return row('party.aiPay', w('party.aiPayBody'), ['roompay', 'party.pay']);
  if (status === 'error') {
    const canSkip = failCount >= 2;
    if (holder.self) {
      return row('party.aiError', canSkip ? w('party.aiFallbackNote') : '', ['roomretry', 'error.retry'], canSkip ? ['roomfallback', 'party.aiContinue'] : null);
    }
    const body = !holder.name ? ''
      : canSkip ? w('party.aiErrorFallbackBody', { name: holder.name, retry: w('error.retry'), skip: w('party.aiContinue') })
        : w('party.aiErrorBody', { name: holder.name, retry: w('error.retry') });
    return row('party.aiError', body);
  }
  if (status === 'off' || status === 'card_unavailable') return row('party.aiOff', '');
  return null;
}

const READ_DAY_PAGES = new Set(['read', 'dawn', 'result', 'event', 'cands', 'withdrawn']);

function pendingAiVoteTarget(s) {
  const order = Array.isArray(s.step?.order) ? s.step.order : [];
  const voted = new Set(s.voted ?? []);
  const pending = order.filter((id) => !voted.has(id));
  if (!pending.some((id) => !s.humans.includes(id))) return null;
  const cur = order[s.step.at ?? 0];
  const humansLeft = pending.some((id) => s.humans.includes(id));
  return (!cur || !s.humans.includes(cur) || !humansLeft) ? { seat: 0 } : null;
}

function pendingAiRunTarget(s) {
  const order = Array.isArray(s.step?.order) ? s.step.order : [];
  const at = s.step?.at ?? 0;
  return at < order.length && order.some((id) => !s.humans.includes(id)) ? { seat: 0 } : null;
}

/**
 * Identifies whether a multiplayer daytime screen is currently waiting on an AI step
 * (never triggers on night, full-human tables, ended matches, or when the viewer has their own turn).
 * Covers live wait screens (`wait`, `voting`, `askwait`) as well as caught-up reading pages
 * (`read`, `dawn`, `result`, `event`, `cands`, `withdrawn`) while the next daytime AI step is in flight.
 * Returns `{ seat }` (`seat > 0` for a public AI speech, `seat: 0` for simultaneous vote/run
 * or hidden hunter/badge choice so no hidden actor is ever leaked), or `null`.
 */
export function slowAiDayTarget(s, m, { hasAiSeats, aiStatus, caughtUp = false } = {}) {
  if (!s || !m || m.night || s.phase !== 'day' || !hasAiSeats || aiStatus !== 'ready' || s.myTurn) return null;
  const v = m.page?.v;
  if (v === 'wait') {
    if (m.next) {
      const seatId = s.seats[m.next - 1];
      return seatId && !s.humans.includes(seatId) ? { seat: m.next } : null;
    }
    if (s.step?.kind === 'choose') {
      const actor = s.step.seat;
      return !actor || !s.humans.includes(actor) ? { seat: 0 } : null;
    }
    return null;
  }
  if (v === 'voting' && s.step?.kind === 'vote') return pendingAiVoteTarget(s);
  if (v === 'askwait' && s.step?.kind === 'run') return pendingAiRunTarget(s);
  if (caughtUp && READ_DAY_PAGES.has(v) && s.step) {
    if (s.step.kind === 'speak') {
      const actor = Array.isArray(s.step.order) ? s.step.order[s.step.at ?? 0] : null;
      if (!actor || s.humans.includes(actor)) return null;
      const seat = s.seats.indexOf(actor) + 1;
      return seat > 0 ? { seat } : null;
    }
    if (s.step.kind === 'choose') {
      const actor = s.step.seat;
      return !actor || !s.humans.includes(actor) ? { seat: 0 } : null;
    }
    if (s.step.kind === 'vote') return pendingAiVoteTarget(s);
    if (s.step.kind === 'run') return pendingAiRunTarget(s);
  }
  return null;
}

/** Gentle daytime slow-AI hint bar matching single-player timing (45s / 120s) and copy without halting or auto-aborting.
 * `seat === 0` renders a generic step title (for simultaneous votes/runs and hidden hunter/badge choices). */
export function roomSlowRow(waited, seat, holder, w) {
  if (!(waited >= 45)) return null;
  const over2m = waited >= 120;
  const title = seat
    ? w(over2m ? 'status.slow2.title' : 'status.slow.title', { seat: w('common.seatNo', { n: seat }) })
    : w(over2m ? 'status.slowStep2.title' : 'status.slowStep.title');
  const body = holder?.self ? w(over2m ? 'status.slow2.body' : 'status.slow.body') : '';
  const main = holder?.self ? ['roomstop', 'top.stop'] : null;
  return { info: true, own: true, title, body, lead: '', more: '', code: '', main, side: null };
}
