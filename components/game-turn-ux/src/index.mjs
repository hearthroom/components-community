// official/game-turn-ux: runs AI turns straight through game-core and shows one status
// line for "can the player act now". No prices, limits or confirmation step; money is
// only in the host's record. The status line sits at the top of the card's content,
// under its own top bar, and steps below the game-barrier strip when that shows.

import { createTurnUxCore, STATUSES, chargeOf, stepChargeOf, isToolFailure, TOOL_FAILURE_KEYS } from './core.mjs';
import { TURN_TEXT, turnLocale, sentence } from './copy.mjs';
import { TURN_ERRORS, errorCode, errorReport } from './errors.mjs';
import { SLOTS_CSS, drawSlots, slotText, slotsLow, slotRows, slotFailure } from './slots.mjs';
import { SLOT_TEXT } from './slots-copy.mjs';

export { createTurnUxCore, STATUSES, chargeOf, stepChargeOf, isToolFailure, TURN_TEXT, turnLocale, TURN_ERRORS, errorCode, SLOT_TEXT, slotRows, slotFailure };

/** This component's version, written into error reports. */
export const VERSION = '1.14.0';

const CSS_ID = 'hr-comp-game-turn-ux-css';
const CSS = `@layer hr-comp{
.hr-turn-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;box-sizing:border-box;min-height:44px;padding:8px 12px;border-bottom:1px solid var(--chat-border,#333);background:var(--chat-surface,#1e1f24);color:var(--chat-text,#fff);font-size:14px;line-height:1.4}
.hr-turn-bar[hidden]{display:none}
[data-game-strip="shown"] .hr-turn-bar{margin-top:var(--hr-game-strip-h,0px)}
[data-game-strip="shown"] .hr-turn-bar[data-status="needs_reconcile"],[data-game-strip="shown"] .hr-turn-bar[data-status="locked"]{display:none}
.hr-turn-mark{flex:none;display:flex;align-items:center;justify-content:center;width:16px;height:16px;color:var(--chat-text,#fff)}
.hr-turn-mark svg{width:16px;height:16px}
.hr-turn-dot{width:10px;height:10px;border-radius:50%;background:var(--chat-text-muted,#c5c5c5)}
.hr-turn-dot--danger{background:var(--chat-danger,#e5484d)}
.hr-turn-dot--run{background:var(--chat-accent,#ff6d97);animation:hr-turn-pulse 1.2s ease-in-out infinite}
@keyframes hr-turn-pulse{0%,100%{opacity:1}50%{opacity:.35}}
@media (prefers-reduced-motion:reduce){.hr-turn-dot--run{animation:none}}
.hr-turn-text{flex:1 1 160px;min-width:0;margin:0;overflow-wrap:anywhere}
.hr-turn-bar:lang(ja) .hr-turn-text{word-break:auto-phrase}
.hr-turn-bar:lang(ko) .hr-turn-text{word-break:keep-all}
.hr-turn-actions{flex:none;display:inline-flex;flex-wrap:wrap;align-items:center;gap:8px;margin-inline-start:auto}
.hr-turn-btn,.hr-turn-report-btn{flex:none;box-sizing:border-box;min-height:44px;padding:0 16px;border-radius:999px;border:1px solid color-mix(in srgb,var(--chat-accent,#ff6d97) 55%,transparent);background:color-mix(in srgb,var(--chat-accent,#ff6d97) 14%,transparent);color:var(--chat-text,#fff);font:inherit;font-size:14px;font-weight:600;line-height:1.2;white-space:nowrap;cursor:pointer}
.hr-turn-btn--secondary,.hr-turn-report-btn{border-color:var(--chat-border,#333);background:var(--chat-bg,#17181a)}
.hr-turn-btn:disabled{opacity:.45;cursor:default}
.hr-turn-close{position:relative;flex:none;display:flex;align-items:center;justify-content:center;width:36px;height:36px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--chat-text,#fff);cursor:pointer}
.hr-turn-close::before{content:'';position:absolute;inset:-4px}
.hr-turn-close svg{width:18px;height:18px}
.hr-turn-btn:focus-visible,.hr-turn-report-btn:focus-visible,.hr-turn-close:focus-visible{outline:2px solid var(--chat-accent,#ff6d97);outline-offset:2px}
.hr-turn-error{flex:1 0 100%;min-width:0;margin:0;font-size:12px;line-height:1.4;color:var(--chat-text-muted,#c5c5c5)}
.hr-turn-error>summary{display:inline-flex;align-items:center;min-height:32px;padding:0 4px;margin-inline-start:-4px;border-radius:6px;cursor:pointer;list-style:none;font-variant-numeric:tabular-nums}
.hr-turn-error>summary::-webkit-details-marker{display:none}
.hr-turn-error>summary::after{content:'';width:6px;height:6px;margin-inline-start:8px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:translateY(-2px) rotate(45deg)}
.hr-turn-error[open]>summary::after{transform:translateY(1px) rotate(-135deg)}
.hr-turn-error>summary:focus-visible{outline:2px solid var(--chat-accent,#ff6d97);outline-offset:2px}
.hr-turn-report{box-sizing:border-box;max-height:40vh;margin:4px 0 8px;padding:8px 10px;overflow:auto;border:1px solid var(--chat-border,#333);border-radius:8px;background:var(--chat-bg,#17181a);color:var(--chat-text,#fff);font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text}
.hr-turn-copy{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.hr-turn-copied{color:var(--chat-text-muted,#c5c5c5)}
}`;

const ICON = {
  up: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  lock: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  close: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
};

// Which mark each status uses (ui.md §5.2).
function markOf(state) {
  switch (state.status) {
    case 'running': return 'run';
    case 'tool_unsupported': return 'up';
    case 'failed_charged': return 'up';
    case 'locked': return 'lock';
    case 'needs_reconcile': case 'failed_uncharged': return 'danger';
    default: return 'dot';
  }
}

function injectCss(doc) {
  if (doc.getElementById(CSS_ID)) return;
  const style = doc.createElement('style');
  style.id = CSS_ID;
  style.textContent = CSS + SLOTS_CSS;
  doc.head.appendChild(style);
}

/**
 * @param {{ game: object, sdk?: object, onStatusChange?: (state: object) => void,
 *   onSwitchModel?: (state: object) => void | Promise<void>,
 *   onSkip?: (state: object) => boolean | void | Promise<boolean | void>, barrier?: boolean,
 *   dismissible?: boolean, locale?: string, copy?: Record<string, string>,
 *   slotsCopy?: Record<string, string>, onOpenSlots?: () => void }} options
 */
// Failures in saving the game before the send: a different model changes nothing.
const SAVE_KEYS = new Set(['save_full', 'save_write', 'slots_full', 'slot_busy', 'slot_unreadable', 'saves_missing']);

export function createTurnUx(options = {}) {
  const dismissible = options.dismissible !== false;
  const listeners = new Set();
  const core = createTurnUxCore({
    ...options,
    onStatusChange: (state) => {
      for (const cb of listeners) cb(state);
      if (typeof options.onStatusChange === 'function') options.onStatusChange(state);
    },
  });
  const lang = turnLocale(options.locale ?? options.sdk?.user?.get?.()?.locale);
  const text = { ...TURN_TEXT[lang], ...(options.copy || {}) };
  const prefix = options.errorPrefix ?? 'HR';
  const slotWords = Object.freeze(slotText(lang, options.slotsCopy));
  const game = options.game;
  // Slots running out is said once per page: on the status line while the player can act,
  // and at the top of the save panel.
  let lowSaid = false;

  /** Draws the save panel (games created with { slots: true }) into container. Returns a remover. */
  function renderSlots(container, { onClose, label } = {}) {
    if (!game?.slots) throw new TypeError('renderSlots needs a game created with { slots: true }');
    injectCss(container.ownerDocument);
    lowSaid = true;
    for (const cb of listeners) cb(core.getState());
    return drawSlots(container, { game, text: slotWords, lang, prefix, errorLabel: text.errorCode, label, onClose, report: slotReport });
  }

  /** What a failed save-panel action reports: the bar's code, report and copy button. */
  function slotReport(error, key, doc) {
    let model = '';
    try { model = String(options.sdk?.model?.get?.()?.name ?? ''); } catch { /* host gone */ }
    const detail = { key, ...(typeof error?.code === 'string' ? { raw: error.code } : {}),
      ...(error?.message ? { name: error.name, message: String(error.message) } : {}) };
    return reportBlock(doc, errorCode(key, prefix), errorReport(detail, { prefix, version: VERSION, locale: lang, model }));
  }

  /** The bug-report text for the current failure, or '' when nothing failed. */
  function reportText(state = core.getState()) {
    if (!state?.error) return '';
    let model = '';
    try { model = String(options.sdk?.model?.get?.()?.name ?? ''); } catch { /* host gone */ }
    let seatModel = '';
    try { seatModel = typeof options.seatModel === 'function' ? String(options.seatModel(state) ?? '') : ''; } catch { /* card bug */ }
    return errorReport({ ...state.error, status: state.status, charge: state.charge, turnCharge: state.turnCharge }, { prefix, version: VERSION, locale: lang, model, seatModel });
  }

  // Clipboard first; inside a sandboxed frame it may be refused, so fall back to copy-by-selection,
  // and failing that leave the report selected for the player to copy.
  async function copyText(doc, node, value) {
    try {
      if (doc.defaultView?.navigator?.clipboard?.writeText) { await doc.defaultView.navigator.clipboard.writeText(value); return true; }
    } catch { /* refused: try the selection */ }
    try {
      const sel = doc.defaultView?.getSelection?.();
      const range = doc.createRange?.();
      if (sel && range) {
        range.selectNodeContents(node);
        sel.removeAllRanges();
        sel.addRange(range);
        if (doc.execCommand?.('copy')) return true;
      }
    } catch { /* leave it selected */ }
    return false;
  }

  // An error code that opens to its report and a copy button. The bar and the save panel use it.
  function reportBlock(doc, code, value) {
    const details = doc.createElement('details');
    details.className = 'hr-turn-error';
    const summary = doc.createElement('summary');
    summary.textContent = text.errorCode.replace('{code}', code);
    const report = doc.createElement('pre');
    report.className = 'hr-turn-report';
    report.textContent = value;
    const row = doc.createElement('div');
    row.className = 'hr-turn-copy';
    const copy = doc.createElement('button');
    copy.type = 'button';
    // Not a recovery action: its own class keeps it out of .hr-turn-btn counts.
    copy.className = 'hr-turn-report-btn';
    copy.dataset.action = 'copy-report';
    copy.textContent = text.copyReport;
    const note = doc.createElement('span');
    note.className = 'hr-turn-copied';
    note.setAttribute('role', 'status');
    copy.addEventListener('click', async () => {
      const ok = await copyText(doc, report, report.textContent);
      note.textContent = ok ? text.copied : text.copyFailed;
    });
    row.append(copy, note);
    details.append(summary, report, row);
    return details;
  }

  /** Draws the standard status line as the first child of `container`. Returns a remover. */
  function renderBanner(container) {
    const doc = container.ownerDocument;
    injectCss(doc);
    const bar = doc.createElement('div');
    bar.className = 'hr-turn-bar';
    bar.lang = lang;
    bar.setAttribute('role', 'status');
    bar.setAttribute('aria-live', 'polite');
    const mark = doc.createElement('span');
    mark.className = 'hr-turn-mark';
    const line = doc.createElement('p');
    line.className = 'hr-turn-text';
    bar.append(mark, line);
    container.prepend(bar);
    let action = null, spoken = '';
    const makeBtn = (label, actionName, secondary, onClick) => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = secondary ? 'hr-turn-btn hr-turn-btn--secondary' : 'hr-turn-btn';
      b.dataset.action = actionName;
      b.textContent = label;
      b.addEventListener('click', onClick);
      return b;
    };

    function paint(state) {
      // Not sent because the turn before is not saved: once it is, the step is the player's to retry.
      if (state.unsaved && state.error?.key === 'slots_full') retriedFreed = true;
      bar.dataset.status = state.status;
      if (state.savesWaiting && ['ready', 'running'].includes(state.status)) { paintSavesWaiting(); paintError(state); return; }
      if (state.status === 'ready' && state.unsaved) { paintUnsaved(state.unsaved); paintError(state); return; }
      if (state.status === 'ready' && paintLow()) { paintError(state); return; }
      if (state.status === 'ready') { bar.hidden = true; spoken = ''; paintError(state); return; }
      bar.hidden = false;
      const m = markOf(state);
      mark.innerHTML = m === 'up' || m === 'lock' ? ICON[m] : `<span class="hr-turn-dot${m === 'danger' ? ' hr-turn-dot--danger' : m === 'run' ? ' hr-turn-dot--run' : ''}"></span>`;
      const words = sentence(state, text);
      // The countdown changes every second; announce it once, then update the text silently.
      const key = state.status + '|' + (state.status === 'rate_limited' ? '' : words);
      bar.setAttribute('aria-live', key === spoken ? 'off' : 'polite');
      spoken = key;
      line.textContent = words;
      action?.remove(); action = null;
      if (state.status === 'needs_reconcile') {
        action = doc.createElement('div');
        action.className = 'hr-turn-actions';
        // Retry confirms the step first on the same request, then sends it again only if it did
        // not go through: the player always has a way on, never only a check.
        action.append(makeBtn(text.retry, 'retry', false, () => { core.retry().catch(() => {}); }));
      } else if (['failed_uncharged', 'failed_charged', 'insufficient', 'tool_unsupported'].includes(state.status)) {
        action = doc.createElement('div');
        action.className = 'hr-turn-actions';
        // Saving is what failed: another model cannot help. With every slot taken, the way out
        // is the save panel. With no room for this step, Skip still shows when the step was not
        // sent: the card's own move is usually smaller than the step that did not fit, and the
        // game must not stop with no button. When the step may have gone through (canRecheck),
        // Continue shows instead of Skip.
        const key = state.error?.key;
        const slotsFull = key === 'slots_full';
        const saving = SAVE_KEYS.has(key);
        const contextFull = key === 'context_full';
        const savePanel = slotsFull || key === 'save_full' || contextFull;
        // Paid turns past the save are gone: going on from the save is the only way forward.
        const fromSave = key === 'unsaved_progress';
        if (fromSave) action.append(makeBtn(text.continueFromSave, 'continue-from-save', false, () => { core.continueFromSave().catch(() => {}); }));
        // The step may have gone through and nothing is left to confirm or retry: going on lets
        // the next turn check first (recheck() confirms a step the game still holds).
        if (state.canRecheck) action.append(makeBtn(text.proceed, 'recheck', false, () => { core.recheck().catch(() => {}); }));
        // Past the model's input: another model is the way on, the save panel the way to start over.
        if (contextFull && state.canSwitchModel) {
          action.append(makeBtn(text.switchModel, 'switch-model', false, () => { core.switchModel().catch(() => {}); }));
        }
        // The AI failed this step on the bar twice in a row: another model is the likelier way on,
        // so Switch model comes first and Retry follows it. The same for a line out of service.
        const switchFirst = (key === 'line_down' || (state.failedStops >= 2 && TOOL_FAILURE_KEYS.has(key))) && state.canSwitchModel && !saving && !fromSave && !contextFull;
        if (switchFirst) action.append(makeBtn(text.switchModel, 'switch-model', false, () => { core.switchModel().catch(() => {}); }));
        if (savePanel && typeof options.onOpenSlots === 'function') {
          action.append(makeBtn(slotWords.openSlots, 'open-slots', contextFull, () => options.onOpenSlots()));
        }
        if (state.canRetry) {
          action.append(makeBtn(text.retry, 'retry', slotsFull || switchFirst, () => { core.retry().catch(() => {}); }));
        }
        if (state.canSwitchModel && !saving && !fromSave && !contextFull && !switchFirst) {
          action.append(makeBtn(text.switchModel, 'switch-model', true, () => { core.switchModel().catch(() => {}); }));
        }
        if (state.canSkip && !slotsFull && !fromSave) {
          action.append(makeBtn(text.skip, 'skip', true, () => { core.skip().catch(() => {}); }));
        }
        if (dismissible) {
          const close = doc.createElement('button');
          close.type = 'button';
          close.className = 'hr-turn-close';
          close.dataset.action = 'dismiss';
          close.setAttribute('aria-label', text.close);
          close.innerHTML = ICON.close;
          close.addEventListener('click', () => core.dismiss());
          action.append(close);
        }
      }
      if (action) bar.append(action);
      paintError(state);
    }

    // Writes wait for the platform's limit: a step going out waits with them.
    function paintSavesWaiting() {
      bar.hidden = false;
      bar.dataset.status = 'saves_waiting';
      mark.innerHTML = '<span class="hr-turn-dot hr-turn-dot--run"></span>';
      bar.setAttribute('aria-live', spoken === 'saves_waiting' ? 'off' : 'polite');
      spoken = 'saves_waiting';
      line.textContent = text.saves_waiting;
      action?.remove(); action = null;
    }

    // The last turn is not saved yet: said between turns until the store takes it. The game goes on.
    function paintUnsaved({ reason, saving }) {
      bar.hidden = false;
      bar.dataset.status = 'unsaved';
      mark.innerHTML = '<span class="hr-turn-dot hr-turn-dot--danger"></span>';
      bar.setAttribute('aria-live', spoken === `unsaved|${reason}` ? 'off' : 'polite');
      spoken = `unsaved|${reason}`;
      line.textContent = text[`unsaved_${reason}`];
      action?.remove();
      action = doc.createElement('div');
      action.className = 'hr-turn-actions';
      const panel = reason === 'full' && typeof options.onOpenSlots === 'function';
      if (panel) action.append(makeBtn(slotWords.openSlots, 'open-slots', false, () => options.onOpenSlots()));
      const again = makeBtn(saving ? text.saving : text.saveAgain, 'save-again', panel, () => { core.saveAgain().catch(() => {}); });
      again.disabled = Boolean(saving);
      action.append(again);
      bar.append(action);
    }

    // Between turns, a game with slots running out says so until the player opens the save
    // panel or closes the line.
    function paintLow() {
      let usage = null;
      try { usage = game?.slots?.usage(); } catch { /* host gone */ }
      if (lowSaid || !slotsLow(usage)) return false;
      bar.hidden = false;
      bar.dataset.status = 'slots_low';
      mark.innerHTML = '<span class="hr-turn-dot"></span>';
      bar.setAttribute('aria-live', spoken === 'slots_low' ? 'off' : 'polite');
      spoken = 'slots_low';
      line.textContent = slotWords.low;
      action?.remove();
      action = doc.createElement('div');
      action.className = 'hr-turn-actions';
      if (typeof options.onOpenSlots === 'function') {
        action.append(makeBtn(slotWords.openSlots, 'open-slots', true, () => { lowSaid = true; paint(core.getState()); options.onOpenSlots(); }));
      }
      const close = doc.createElement('button');
      close.type = 'button';
      close.className = 'hr-turn-close';
      close.dataset.action = 'dismiss';
      close.setAttribute('aria-label', text.close);
      close.innerHTML = ICON.close;
      close.addEventListener('click', () => { lowSaid = true; paint(core.getState()); });
      action.append(close);
      bar.append(action);
      return true;
    }

    let details = null, openFor = '';
    function paintError(state) {
      const code = state.error && state.status !== 'running' ? errorCode(state.error.key, prefix) : '';
      if (!code) { details?.remove(); details = null; openFor = ''; return; }
      const keepOpen = details?.open && openFor === code;
      details?.remove();
      details = reportBlock(doc, code, reportText(state));
      if (keepOpen) details.open = true;
      openFor = code;
      bar.append(details);
    }
    listeners.add(paint);
    // A turn stopped because every slot was taken is tried again once, as soon as the player
    // frees one in the save panel.
    let retriedFreed = false;
    const stopSlots = game?.slots ? game.on?.('slots:change', () => {
      const now = core.getState();
      if (now.error?.key !== 'slots_full') retriedFreed = false;
      else if (now.canRetry && !retriedFreed) {
        let usage = null;
        try { usage = game.slots.usage(); } catch { /* host gone */ }
        if (usage?.freeSlots > 0) {
          retriedFreed = true;
          core.retry().catch(() => {});
          return;
        }
      }
      paint(now);
    }) : null;
    paint(core.getState());
    return () => { listeners.delete(paint); stopSlots?.(); bar.remove(); };
  }

  return Object.freeze({ ...core, renderBanner, renderSlots, reportText, text: Object.freeze(text), slotsText: slotWords, locale: lang });
}
