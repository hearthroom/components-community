// official/game-turn-ux: runs AI turns straight through game-core and shows one status
// line for "can the player act now". No prices, limits or confirmation step; money is
// only in the host's record. The status line sits at the top of the card's content,
// under its own top bar, and steps below the game-barrier strip when that shows.

import { createTurnUxCore, STATUSES, chargeOf } from './core.mjs';
import { TURN_TEXT, turnLocale, sentence } from './copy.mjs';

export { createTurnUxCore, STATUSES, chargeOf, TURN_TEXT, turnLocale };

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
.hr-turn-btn{flex:none;box-sizing:border-box;min-height:44px;padding:0 16px;border-radius:999px;border:1px solid color-mix(in srgb,var(--chat-accent,#ff6d97) 55%,transparent);background:color-mix(in srgb,var(--chat-accent,#ff6d97) 14%,transparent);color:var(--chat-text,#fff);font:inherit;font-size:14px;font-weight:600;line-height:1.2;white-space:nowrap;cursor:pointer}
.hr-turn-btn--secondary{border-color:var(--chat-border,#333);background:var(--chat-bg,#17181a)}
.hr-turn-close{position:relative;flex:none;display:flex;align-items:center;justify-content:center;width:36px;height:36px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--chat-text,#fff);cursor:pointer}
.hr-turn-close::before{content:'';position:absolute;inset:-4px}
.hr-turn-close svg{width:18px;height:18px}
.hr-turn-btn:focus-visible,.hr-turn-close:focus-visible{outline:2px solid var(--chat-accent,#ff6d97);outline-offset:2px}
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
  style.textContent = CSS;
  doc.head.appendChild(style);
}

/**
 * @param {{ game: object, sdk?: object, onStatusChange?: (state: object) => void,
 *   onSwitchModel?: (state: object) => void | Promise<void>,
 *   onSkip?: (state: object) => boolean | void | Promise<boolean | void>, barrier?: boolean,
 *   dismissible?: boolean, locale?: string, copy?: Record<string, string> }} options
 */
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

    function paint(state) {
      bar.dataset.status = state.status;
      if (state.status === 'ready') { bar.hidden = true; spoken = ''; return; }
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
      const makeBtn = (label, actionName, secondary, onClick) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = secondary ? 'hr-turn-btn hr-turn-btn--secondary' : 'hr-turn-btn';
        b.dataset.action = actionName;
        b.textContent = label;
        b.addEventListener('click', onClick);
        return b;
      };
      if (state.status === 'needs_reconcile') {
        action = doc.createElement('div');
        action.className = 'hr-turn-actions';
        action.append(makeBtn(text.reconcile, 'reconcile', false, () => { core.reconcile().catch(() => {}); }));
      } else if (['failed_uncharged', 'failed_charged', 'insufficient', 'tool_unsupported'].includes(state.status)) {
        action = doc.createElement('div');
        action.className = 'hr-turn-actions';
        if (state.canRetry) {
          action.append(makeBtn(text.retry, 'retry', false, () => { core.retry().catch(() => {}); }));
        }
        if (state.canSwitchModel) {
          action.append(makeBtn(text.switchModel, 'switch-model', true, () => { core.switchModel().catch(() => {}); }));
        }
        if (state.canSkip) {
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
    }
    listeners.add(paint);
    paint(core.getState());
    return () => { listeners.delete(paint); bar.remove(); };
  }

  return Object.freeze({ ...core, renderBanner, text: Object.freeze(text), locale: lang });
}
