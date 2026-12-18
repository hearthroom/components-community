// official/wait-stage: turns AI wait periods (preparing/summarizing/thinking/writing)
// into an interactive staging area with a 3s elapsed timer, rotating banters, and
// zero-cost local activities, plus native recovery buttons via sdk.generation.act.

import { createWaitStageCore, WAIT_PHASES } from './core.mjs';
import { WAIT_TEXT, waitLocale, FORBIDDEN_COPY, phaseCopy, mapActionError } from './copy.mjs';

export { createWaitStageCore, WAIT_PHASES, WAIT_TEXT, waitLocale, FORBIDDEN_COPY, phaseCopy, mapActionError };

const CSS_ID = 'hr-comp-wait-stage-css';
const CSS = `@layer hr-comp{
.hr-ws{box-sizing:border-box;display:flex;flex-direction:column;gap:10px;width:100%;padding:12px 14px;border-radius:14px;border:1px solid var(--chat-border,rgba(255,255,255,.14));background:var(--chat-surface,rgba(24,25,32,.94));color:var(--chat-text,#f5f5f7);font-size:14px;line-height:1.5}
.hr-ws *{box-sizing:border-box}
.hr-ws--overlay{position:relative;z-index:20;box-shadow:0 12px 32px rgba(0,0,0,.36)}
[data-game-strip="shown"] .hr-ws--overlay{margin-top:var(--hr-game-strip-h,0px)}
.hr-ws--bar{flex-direction:row;align-items:center;flex-wrap:wrap;padding:8px 12px}
.hr-ws-head{display:flex;align-items:center;gap:8px;min-height:24px}
.hr-ws-dot{flex:none;width:10px;height:10px;border-radius:50%;background:var(--chat-accent,#ff6d97);animation:hr-ws-pulse 1.2s ease-in-out infinite}
.hr-ws[data-mode="outcome"] .hr-ws-dot{background:var(--chat-danger,#e5484d);animation:none}
@keyframes hr-ws-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.38;transform:scale(.82)}}
@media (prefers-reduced-motion:reduce){.hr-ws-dot{animation:none}}
.hr-ws-title{margin:0;flex:1;min-width:0;font-size:14px;font-weight:700;color:var(--chat-text,#f5f5f7);overflow-wrap:anywhere}
.hr-ws-timer{flex:none;padding:2px 8px;border-radius:999px;background:var(--chat-shortcut-bg,color-mix(in srgb,var(--chat-text,#f5f5f7) 8%,transparent));color:var(--chat-text-muted,#b4b8c5);font-size:12px;font-variant-numeric:tabular-nums}
.hr-ws-timer[hidden]{display:none}
.hr-ws-sub{margin:0;font-size:13px;color:var(--chat-text-muted,#b4b8c5);overflow-wrap:anywhere}
.hr-ws-sub[hidden]{display:none}
.hr-ws-slot{min-height:0}
.hr-ws-slot[hidden]{display:none}
.hr-ws-banter-row{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:10px;background:var(--chat-shortcut-bg,color-mix(in srgb,var(--chat-text,#f5f5f7) 6%,transparent))}
.hr-ws-banter-row[hidden]{display:none}
.hr-ws-banter{margin:0;flex:1;min-width:0;font-size:13px;color:var(--chat-text,#f5f5f7);overflow-wrap:anywhere}
.hr-ws-feedback{margin:0;padding:6px 10px;border-left:3px solid var(--chat-accent,#ff6d97);border-radius:0 8px 8px 0;background:color-mix(in srgb,var(--chat-accent,#ff6d97) 10%,transparent);font-size:13px;color:var(--chat-text,#f5f5f7)}
.hr-ws-feedback[hidden]{display:none}
.hr-ws-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.hr-ws-actions[hidden]{display:none}
.hr-ws-btn,.hr-ws-act-btn,.hr-ws-recovery-btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 14px;border-radius:10px;border:1px solid var(--chat-border,rgba(255,255,255,.16));background:transparent;color:var(--chat-text,#f5f5f7);font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.hr-ws-recovery-btn--primary{border-color:color-mix(in srgb,var(--chat-accent,#ff6d97) 60%,transparent);background:color-mix(in srgb,var(--chat-accent,#ff6d97) 16%,transparent)}
.hr-ws-btn--ghost{min-height:44px;padding:0 12px;font-size:13px;color:var(--chat-text,#f5f5f7)}
.hr-ws-btn:disabled,.hr-ws-act-btn:disabled,.hr-ws-recovery-btn:disabled{opacity:.48;cursor:default}
.hr-ws-btn:focus-visible,.hr-ws-act-btn:focus-visible,.hr-ws-recovery-btn:focus-visible{outline:2px solid var(--chat-accent,#ff6d97);outline-offset:2px}
.hr-ws-err{margin:0;font-size:13px;color:var(--chat-danger,#e5484d)}
.hr-ws-err[hidden]{display:none}
.hr-ws:lang(ja) .hr-ws-sub,.hr-ws:lang(ja) .hr-ws-banter{word-break:auto-phrase}
.hr-ws:lang(ko) .hr-ws-sub,.hr-ws:lang(ko) .hr-ws-banter{word-break:keep-all}
.hr-ws[hidden],.hr-ws [hidden]{display:none}
}`;

function injectCss(doc) {
  if (!doc?.head || doc.getElementById(CSS_ID)) return;
  const style = doc.createElement('style');
  style.id = CSS_ID;
  style.textContent = CSS;
  doc.head.appendChild(style);
}

/**
 * Creates a full UI wait-stage & error-recovery component.
 * All text renders strictly via `textContent` (never `innerHTML`).
 *
 * @param {Parameters<typeof createWaitStageCore>[0]} [options]
 */
export function createWaitStage(options = {}) {
  const uiListeners = new Set();
  const core = createWaitStageCore({
    ...options,
    onStateChange: (state) => {
      for (const cb of uiListeners) cb(state);
      if (typeof options.onStateChange === 'function') options.onStateChange(state);
    },
  });

  /**
   * Mounts the wait-stage card/overlay/bar into `container`.
   * Returns an unmount function.
   *
   * @param {HTMLElement} container
   * @param {{ mode?: 'card' | 'overlay' | 'bar', renderSlot?: (slotEl: HTMLElement, state: object) => void }} [mountOpts]
   */
  function mount(container, mountOpts = {}) {
    const doc = container.ownerDocument;
    injectCss(doc);

    const layoutMode = mountOpts.mode === 'overlay' || mountOpts.mode === 'bar' ? mountOpts.mode : 'card';
    const renderSlot = typeof mountOpts.renderSlot === 'function' ? mountOpts.renderSlot : null;

    const root = doc.createElement('section');
    root.className = `hr-ws hr-ws--${layoutMode}`;
    root.lang = core.locale;
    root.setAttribute('role', 'status');
    root.setAttribute('aria-live', 'polite');

    const headEl = doc.createElement('div');
    headEl.className = 'hr-ws-head';
    const dotEl = doc.createElement('span');
    dotEl.className = 'hr-ws-dot';
    dotEl.setAttribute('aria-hidden', 'true');
    const titleEl = doc.createElement('p');
    titleEl.className = 'hr-ws-title';
    const timerEl = doc.createElement('span');
    timerEl.className = 'hr-ws-timer';
    const dismissBtn = doc.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'hr-ws-btn hr-ws-btn--ghost';
    dismissBtn.textContent = core.text.dismiss;
    headEl.append(dotEl, titleEl, timerEl, dismissBtn);

    const subEl = doc.createElement('p');
    subEl.className = 'hr-ws-sub';

    const slotEl = doc.createElement('div');
    slotEl.className = 'hr-ws-slot';
    slotEl.hidden = !renderSlot;

    const banterRow = doc.createElement('div');
    banterRow.className = 'hr-ws-banter-row';
    const banterEl = doc.createElement('p');
    banterEl.className = 'hr-ws-banter';
    const nextBanterBtn = doc.createElement('button');
    nextBanterBtn.type = 'button';
    nextBanterBtn.className = 'hr-ws-btn hr-ws-btn--ghost';
    nextBanterBtn.textContent = core.text.nextBanter;
    banterRow.append(banterEl, nextBanterBtn);

    const feedbackEl = doc.createElement('p');
    feedbackEl.className = 'hr-ws-feedback';

    const actionsEl = doc.createElement('div');
    actionsEl.className = 'hr-ws-actions';

    const errEl = doc.createElement('p');
    errEl.className = 'hr-ws-err';

    root.append(headEl, subEl, slotEl, banterRow, feedbackEl, actionsEl, errEl);
    container.appendChild(root);

    let lastSpoken = '';
    let renderedActionsKey = '';

    function paint(state) {
      const yieldedToTurnUx =
        options.recovery !== true &&
        state.outcome !== null &&
        Boolean(typeof doc.querySelector === 'function' && doc.querySelector('.hr-turn-bar'));
      const effectiveOutcome = yieldedToTurnUx ? null : state.outcome;
      const isOutcome = effectiveOutcome !== null;
      const visible = state.phase !== 'idle' || isOutcome || state.preview.length > 0;
      root.hidden = !visible;
      root.dataset.mode = isOutcome ? 'outcome' : state.phase;
      if (!visible) {
        lastSpoken = '';
        return;
      }

      const headline = isOutcome
        ? effectiveOutcome.label
        : (state.actorLabel ? `${state.actorLabel} · ${state.title}` : state.title);

      // Toggle aria-live BEFORE mutating DOM text so 1s elapsed-timer ticks stay silent.
      const announceKey = `${isOutcome ? effectiveOutcome.kind : state.phase}|${headline}|${state.actionError}`;
      root.setAttribute('aria-live', announceKey === lastSpoken ? 'off' : 'polite');
      lastSpoken = announceKey;

      titleEl.textContent = headline;

      timerEl.hidden = !state.showElapsed;
      timerEl.textContent = state.showElapsed ? `${state.elapsedSec}s` : '';

      dismissBtn.hidden = !isOutcome;

      const subText = isOutcome
        ? (effectiveOutcome.sub || (effectiveOutcome.kind === 'outcome-unconfirmed' ? core.text.unconfirmedSub : ''))
        : state.sub;
      subEl.hidden = !subText;
      subEl.textContent = subText;

      if (renderSlot) {
        slotEl.hidden = isOutcome;
        if (!isOutcome) renderSlot(slotEl, state);
      } else {
        slotEl.hidden = true;
      }

      // Banter or instant preview text (shown while waiting, hidden on failure outcome)
      const lineText = !isOutcome ? (state.preview || state.banter) : '';
      banterRow.hidden = !lineText;
      banterEl.textContent = lineText;
      nextBanterBtn.hidden = !state.hasMultipleBanters || Boolean(state.preview);

      feedbackEl.hidden = isOutcome || !state.interactionFeedback;
      feedbackEl.textContent = state.interactionFeedback;

      // Rebuild action buttons only when the action set changes; update busy state in place to keep keyboard focus.
      const desiredKey = isOutcome
        ? `out:${effectiveOutcome.kind}:${effectiveOutcome.actions.map((a) => `${a.action}=${a.label}`).join('|')}`
        : `int:${state.interactions.map((i) => `${i.id}=${i.label}`).join('|')}`;

      if (desiredKey !== renderedActionsKey) {
        renderedActionsKey = desiredKey;
        while (actionsEl.firstChild) actionsEl.removeChild(actionsEl.firstChild);

        if (isOutcome) {
          effectiveOutcome.actions.forEach((a, idx) => {
            const btn = doc.createElement('button');
            btn.type = 'button';
            btn.className = idx === 0
              ? 'hr-ws-recovery-btn hr-ws-recovery-btn--primary'
              : 'hr-ws-recovery-btn';
            btn.dataset.action = a.action;
            btn.dataset.label = a.label;
            // Synchronous call inside click handler preserves trusted user gesture!
            btn.addEventListener('click', () => {
              core.act(a.action).catch(() => {});
            });
            actionsEl.appendChild(btn);
          });
        } else {
          for (const item of state.interactions) {
            const btn = doc.createElement('button');
            btn.type = 'button';
            btn.className = 'hr-ws-act-btn';
            btn.textContent = item.label;
            btn.addEventListener('click', () => {
              core.triggerInteraction(item.id);
            });
            actionsEl.appendChild(btn);
          }
        }
      }
      if (isOutcome) {
        for (const btn of actionsEl.childNodes) {
          const actName = btn.dataset?.action || '';
          const origLabel = btn.dataset?.label || '';
          btn.disabled = Boolean(state.actingAction);
          btn.textContent = state.actingAction === actName ? core.text.acting : origLabel;
        }
      }
      actionsEl.hidden = actionsEl.childNodes.length === 0;

      errEl.hidden = !isOutcome || !state.actionError;
      errEl.textContent = isOutcome ? state.actionError : '';
    }

    const onDismiss = () => { core.dismissOutcome(); };
    const onNextBanter = () => { core.nextBanter(); };
    dismissBtn.addEventListener('click', onDismiss);
    nextBanterBtn.addEventListener('click', onNextBanter);

    uiListeners.add(paint);
    paint(core.getState());

    return () => {
      uiListeners.delete(paint);
      dismissBtn.removeEventListener('click', onDismiss);
      nextBanterBtn.removeEventListener('click', onNextBanter);
      root.remove();
    };
  }

  return Object.freeze({
    ...core,
    mount,
  });
}
