// official/beat-pager: streaming beat-by-beat dialogue reader and fault-tolerant script
// parser. Complements official/adv-kit (scene table, sprites, gallery, archive) by
// parsing streaming AI replies into speaker/expression/narration beats and drawing an
// accessible, XSS-safe dialogue box with tap-to-finish, history mode, and auto-read.

import {
  parseBeatScript,
  stripBody,
  normalizePunct,
  splitSpeechBody,
  splitLongProse,
  parseSceneHeader,
  toAdvKitStep,
} from './parser.mjs';
import { createBeatPagerCore } from './pager.mjs';
import { BEAT_TEXT, beatLocale, FORBIDDEN_COPY } from './copy.mjs';

export {
  parseBeatScript,
  stripBody,
  normalizePunct,
  splitSpeechBody,
  splitLongProse,
  parseSceneHeader,
  toAdvKitStep,
  createBeatPagerCore,
  BEAT_TEXT,
  beatLocale,
  FORBIDDEN_COPY,
};

const CSS_ID = 'hr-comp-beat-pager-css';
const CSS = `@layer hr-comp{
.hr-bp{box-sizing:border-box;display:flex;flex-direction:column;gap:8px;width:100%;padding:12px 14px;border-radius:14px;border:1px solid var(--chat-border,rgba(255,255,255,.14));background:var(--chat-surface,rgba(24,25,32,.92));color:var(--chat-text,#f5f5f7);font-size:15px;line-height:1.6;user-select:none}
.hr-bp *{box-sizing:border-box}
.hr-bp-backlog{display:flex;flex-direction:column;gap:4px;max-height:72px;overflow:hidden}
.hr-bp-ghost{font-size:13px;line-height:1.45;color:var(--chat-text-muted,#a8abb8);opacity:.55;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hr-bp-stage{display:flex;flex-direction:column;gap:6px;min-height:84px;padding:6px 2px;cursor:pointer;outline:none}
.hr-bp-stage:focus-visible{outline:2px solid var(--chat-accent,#ff6d97);outline-offset:4px;border-radius:8px}
.hr-bp-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-height:22px}
.hr-bp-head[hidden]{display:none}
.hr-bp-speaker{display:inline-flex;align-items:center;padding:2px 10px;border-radius:999px;background:color-mix(in srgb,var(--hr-bp-speaker,var(--chat-accent,#ff6d97)) 18%,transparent);border:1px solid color-mix(in srgb,var(--hr-bp-speaker,var(--chat-accent,#ff6d97)) 50%,transparent);color:var(--chat-text,#f5f5f7);font-size:13px;font-weight:700;line-height:1.35}
.hr-bp-speaker--unknown{--hr-bp-speaker:var(--chat-text-muted,#9aa0b0)}
.hr-bp-expr,.hr-bp-badge{display:inline-flex;align-items:center;padding:1px 8px;border-radius:999px;background:var(--chat-shortcut-bg,color-mix(in srgb,var(--chat-text,#f5f5f7) 8%,transparent));color:var(--chat-text-muted,#b4b8c5);font-size:12px;line-height:1.35}
.hr-bp-body{margin:0;min-height:46px;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--chat-text,#f5f5f7)}
.hr-bp[data-kind="system"] .hr-bp-body{padding:8px 10px;border-left:3px solid var(--chat-accent,#ff6d97);background:color-mix(in srgb,var(--chat-accent,#ff6d97) 9%,transparent);border-radius:0 8px 8px 0;font-size:14px}
.hr-bp[data-kind="ooc"] .hr-bp-body{color:var(--chat-text-muted,#b4b8c5);font-size:13px}
.hr-bp:lang(ja) .hr-bp-body{word-break:auto-phrase}
.hr-bp:lang(ko) .hr-bp-body{word-break:keep-all}
.hr-bp-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:6px;border-top:1px solid var(--chat-border,rgba(255,255,255,.1))}
.hr-bp-btn{flex:none;display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 12px;border-radius:10px;border:1px solid var(--chat-border,rgba(255,255,255,.16));background:transparent;color:var(--chat-text,#f5f5f7);font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.hr-bp-btn:disabled{opacity:.4;cursor:default}
.hr-bp-btn--active{border-color:color-mix(in srgb,var(--chat-accent,#ff6d97) 65%,transparent);background:color-mix(in srgb,var(--chat-accent,#ff6d97) 16%,transparent)}
.hr-bp-btn--primary{margin-left:auto;border-color:color-mix(in srgb,var(--chat-accent,#ff6d97) 60%,transparent);background:color-mix(in srgb,var(--chat-accent,#ff6d97) 16%,transparent)}
.hr-bp-btn:focus-visible{outline:2px solid var(--chat-accent,#ff6d97);outline-offset:2px}
.hr-bp-meta{font-size:12px;color:var(--chat-text-muted,#b4b8c5);font-variant-numeric:tabular-nums}
.hr-bp [hidden]{display:none}
}`;

function injectCss(doc) {
  if (!doc?.head || doc.getElementById(CSS_ID)) return;
  const style = doc.createElement('style');
  style.id = CSS_ID;
  style.textContent = CSS;
  doc.head.appendChild(style);
}

function isEditableTarget(el) {
  if (!el || !el.tagName) return false;
  const tag = String(el.tagName).toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(el.isContentEditable);
}

function isInteractiveTarget(el, stageEl) {
  let cur = el;
  while (cur && cur.tagName) {
    if (cur === stageEl) return false;
    const tag = String(cur.tagName).toUpperCase();
    if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') return true;
    const role = typeof cur.getAttribute === 'function' ? cur.getAttribute('role') : null;
    if (role === 'button' || role === 'link') return true;
    cur = cur.parentNode;
  }
  return false;
}

function quotePair(locale) {
  return locale === 'en' || locale === 'ko' ? ['“', '”'] : ['「', '」'];
}

function hasBlockingOverlay(doc, root) {
  if (typeof root.closest === 'function' && (root.closest('[inert]') || root.closest('[hidden]'))) return true;
  if (typeof doc.querySelector !== 'function') return false;
  const blocker = doc.querySelector('[role="dialog"]:not([hidden]), .hr-game-barrier:not([hidden]), .hr-hud-modal:not([hidden])');
  return Boolean(blocker && blocker !== root && !blocker.contains?.(root));
}

/**
 * Creates a full UI beat-by-beat dialogue reader.
 * All text rendering strictly uses `textContent` (never `innerHTML`).
 *
 * @param {{
 *   sdk?: object,
 *   locale?: string,
 *   copy?: Record<string, string>,
 *   speakerColors?: Record<string, string>,
 *   showExpressionTag?: boolean,
 *   backlogLines?: number,
 *   keyboard?: boolean,
 *   parser?: object,
 *   streamBuffer?: number,
 *   charsPerSecond?: number,
 *   autoPlayDelayMs?: number,
 *   reducedMotion?: boolean | 'auto',
 *   onBeat?: (beat: object, meta: object) => void,
 *   onStateChange?: (state: object) => void,
 *   onTypeTick?: (visibleText: string, fullText: string, beat: object) => void,
 *   onFinish?: (beat: object, meta: object) => void,
 *   onEnd?: (meta: object) => void,
 * }} [options]
 */
export function createBeatPager(options = {}) {
  const lang = beatLocale(options.locale ?? options.sdk?.user?.get?.()?.locale);
  const text = Object.freeze({ ...BEAT_TEXT[lang], ...(options.copy || {}) });
  const speakerColors = options.speakerColors || {};
  const showExpr = options.showExpressionTag !== false;
  const backlogLines = typeof options.backlogLines === 'number' && options.backlogLines >= 0 ? options.backlogLines : 2;
  const enableKeyboard = options.keyboard !== false;

  const uiListeners = new Set();
  const core = createBeatPagerCore({
    ...options,
    onStateChange: (state) => {
      for (const cb of uiListeners) cb(state);
      if (typeof options.onStateChange === 'function') options.onStateChange(state);
    },
  });

  const [qOpen, qClose] = quotePair(lang);
  const colonSep = lang === 'en' || lang === 'ko' ? ': ' : '：';

  function formatBeatPreview(beat) {
    if (!beat) return '';
    if (beat.kind === 'say' && beat.speaker) return `${beat.speaker}${colonSep}${qOpen}${beat.text}${qClose}`;
    return beat.text || '';
  }

  /**
   * Mounts the standard dialogue box and controls into `container`.
   * Returns an unmount function.
   */
  function mount(container) {
    const doc = container.ownerDocument;
    injectCss(doc);

    const root = doc.createElement('section');
    root.className = 'hr-bp';
    root.lang = lang;
    root.setAttribute('aria-label', text.tapHint);

    const backlogEl = doc.createElement('div');
    backlogEl.className = 'hr-bp-backlog';

    const stageEl = doc.createElement('div');
    stageEl.className = 'hr-bp-stage';
    stageEl.setAttribute('role', 'button');
    stageEl.setAttribute('tabindex', '0');

    const headEl = doc.createElement('div');
    headEl.className = 'hr-bp-head';
    const speakerEl = doc.createElement('span');
    speakerEl.className = 'hr-bp-speaker';
    const exprEl = doc.createElement('span');
    exprEl.className = 'hr-bp-expr';
    const histEl = doc.createElement('span');
    histEl.className = 'hr-bp-badge';
    histEl.textContent = text.historyTag;
    headEl.append(speakerEl, exprEl, histEl);

    const bodyEl = doc.createElement('p');
    bodyEl.className = 'hr-bp-body';
    bodyEl.setAttribute('aria-live', 'polite');

    stageEl.append(headEl, bodyEl);

    const barEl = doc.createElement('div');
    barEl.className = 'hr-bp-bar';

    const prevBtn = doc.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'hr-bp-btn';
    prevBtn.textContent = text.prev;

    const autoBtn = doc.createElement('button');
    autoBtn.type = 'button';
    autoBtn.className = 'hr-bp-btn';
    autoBtn.textContent = text.autoOff;

    const metaEl = doc.createElement('span');
    metaEl.className = 'hr-bp-meta';

    const nextBtn = doc.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'hr-bp-btn hr-bp-btn--primary';
    nextBtn.textContent = text.next;

    barEl.append(prevBtn, autoBtn, metaEl, nextBtn);
    root.append(backlogEl, stageEl, barEl);
    container.appendChild(root);

    function paint(state) {
      const beat = state.beat;
      root.dataset.kind = beat ? beat.kind : 'empty';
      root.dataset.state = state.typing ? 'typing' : state.ended ? 'end' : state.waiting ? 'wait' : 'ready';

      // Render faded backlog (plain textContent only)
      while (backlogEl.firstChild) backlogEl.removeChild(backlogEl.firstChild);
      if (backlogLines > 0 && state.index > 0) {
        const allBeats = core.getBeats();
        const start = Math.max(0, state.index - backlogLines);
        for (let i = start; i < state.index; i++) {
          const g = doc.createElement('div');
          g.className = 'hr-bp-ghost';
          g.textContent = formatBeatPreview(allBeats[i]);
          backlogEl.appendChild(g);
        }
      }
      backlogEl.hidden = backlogEl.childNodes.length === 0;

      // Render speaker / badge header
      const hasSpeaker = Boolean(beat && beat.kind === 'say' && beat.speaker);
      const isSys = Boolean(beat && beat.kind === 'system');
      const isOoc = Boolean(beat && beat.kind === 'ooc');
      headEl.hidden = !hasSpeaker && !isSys && !isOoc && !state.isHistory;

      if (hasSpeaker) {
        speakerEl.hidden = false;
        speakerEl.textContent = beat.speaker;
        speakerEl.classList.toggle('hr-bp-speaker--unknown', !beat.knownSpeaker);
        const hasColor = Object.prototype.hasOwnProperty.call(speakerColors, beat.speaker) && speakerColors[beat.speaker];
        if (hasColor) speakerEl.style.setProperty('--hr-bp-speaker', speakerColors[beat.speaker]);
        else speakerEl.style.removeProperty?.('--hr-bp-speaker');
      } else if (isSys) {
        speakerEl.hidden = false;
        speakerEl.textContent = text.systemLabel;
        speakerEl.classList.remove('hr-bp-speaker--unknown');
        speakerEl.style.removeProperty?.('--hr-bp-speaker');
      } else if (isOoc) {
        speakerEl.hidden = false;
        speakerEl.textContent = text.oocLabel;
        speakerEl.classList.add('hr-bp-speaker--unknown');
        speakerEl.style.removeProperty?.('--hr-bp-speaker');
      } else {
        speakerEl.hidden = true;
        speakerEl.style.removeProperty?.('--hr-bp-speaker');
      }

      if (hasSpeaker && showExpr && (beat.rawExpr || (beat.expr && beat.expr !== 'normal'))) {
        exprEl.hidden = false;
        exprEl.textContent = beat.rawExpr || beat.expr;
      } else {
        exprEl.hidden = true;
      }

      histEl.hidden = !state.isHistory;

      // Render body strictly via textContent; pause aria-live during typewriter ticks
      bodyEl.setAttribute('aria-live', state.typing ? 'off' : 'polite');
      if (!beat) {
        bodyEl.textContent = state.waiting ? text.waiting : text.empty;
      } else if (beat.kind === 'say') {
        bodyEl.textContent = `${qOpen}${state.visibleText}${state.typing ? '' : qClose}`;
      } else {
        bodyEl.textContent = state.visibleText;
      }

      // Controls
      prevBtn.disabled = !state.canPrev;
      autoBtn.textContent = state.autoPlay ? text.autoOn : text.autoOff;
      autoBtn.classList.toggle('hr-bp-btn--active', state.autoPlay);
      autoBtn.setAttribute('aria-pressed', state.autoPlay ? 'true' : 'false');

      metaEl.textContent = state.progressText || (state.waiting ? text.waiting : '');

      if (state.typing) {
        nextBtn.textContent = text.finish;
        nextBtn.disabled = false;
      } else if (state.ended) {
        nextBtn.textContent = text.done;
        nextBtn.disabled = true;
      } else if (state.waiting && !state.canNext) {
        nextBtn.textContent = text.waiting;
        nextBtn.disabled = true;
      } else {
        nextBtn.textContent = text.next;
        nextBtn.disabled = !state.canNext;
      }
    }

    const onStageClick = () => { core.next(); };
    const onPrevClick = (e) => { e?.stopPropagation?.(); core.prev(); };
    const onAutoClick = (e) => { e?.stopPropagation?.(); core.toggleAutoPlay(); };
    const onNextClick = (e) => { e?.stopPropagation?.(); core.next(); };
    const onKeyDown = (e) => {
      if (!enableKeyboard || e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (root.hidden || root.isConnected === false || root.parentNode == null) return;
      if (hasBlockingOverlay(doc, root)) return;
      if (isEditableTarget(e.target) || isEditableTarget(doc.activeElement)) return;
      if (e.key === ' ' || e.key === 'Enter') {
        if (isInteractiveTarget(e.target, stageEl) || isInteractiveTarget(doc.activeElement, stageEl)) return;
        if (!core.getState().canNext) return;
        e.preventDefault();
        core.next();
      } else if (e.key === 'ArrowRight') {
        core.next();
      } else if (e.key === 'ArrowLeft') {
        core.prev();
      }
    };

    stageEl.addEventListener('click', onStageClick);
    prevBtn.addEventListener('click', onPrevClick);
    autoBtn.addEventListener('click', onAutoClick);
    nextBtn.addEventListener('click', onNextClick);
    if (enableKeyboard && typeof doc.addEventListener === 'function') {
      doc.addEventListener('keydown', onKeyDown);
    }

    uiListeners.add(paint);
    paint(core.getState());

    return () => {
      uiListeners.delete(paint);
      stageEl.removeEventListener('click', onStageClick);
      prevBtn.removeEventListener('click', onPrevClick);
      autoBtn.removeEventListener('click', onAutoClick);
      nextBtn.removeEventListener('click', onNextClick);
      if (enableKeyboard && typeof doc.removeEventListener === 'function') {
        doc.removeEventListener('keydown', onKeyDown);
      }
      root.remove();
    };
  }

  /**
   * Convenience binding to the Hearthroom sandbox `sdk`.
   * Streams AI messages (`role: 'ai'`, plus `'assistant'` for mocks) into the pager,
   * renders cold-start replayed messages in history mode without replaying animations,
   * and resets cleanly on `conversation:switch`.
   */
  function bindSdk(sdk, bindOpts = {}) {
    if (!sdk || typeof sdk.on !== 'function') return () => {};
    let active = true;
    const allowedRoles = bindOpts.role
      ? new Set(Array.isArray(bindOpts.role) ? bindOpts.role : [bindOpts.role])
      : new Set(['ai', 'assistant']);
    const matchesRole = (msg) => Boolean(msg && allowedRoles.has(msg.role));
    const keyOf = (msg) => String(msg.id ?? msg.serverId ?? 'live-reply');
    const seenIds = new Set();
    const streamedIds = new Set();
    let replaying = false;
    let sawSyncReplay = false;
    let isReady = false;
    let awaitingPostSwitchHistory = false;
    let liveGenerationActive = false;

    const handleStream = (msg) => {
      if (!active || !matchesRole(msg)) return;
      const id = keyOf(msg);
      seenIds.add(id);
      streamedIds.add(id);
      awaitingPostSwitchHistory = false;
      core.setPage(id, msg.content || '', { complete: false, history: false });
    };
    const handleDone = (msg) => {
      if (!active || !matchesRole(msg)) return;
      const id = keyOf(msg);
      if (replaying) sawSyncReplay = true;
      const wasStreamed = streamedIds.has(id);
      const genPhase = sdk.generation?.get?.()?.phase;
      const isColdReplay = replaying || (!sawSyncReplay && !isReady && !wasStreamed && !liveGenerationActive);
      const isPostSwitchReplay =
        awaitingPostSwitchHistory && !wasStreamed && !liveGenerationActive && (!genPhase || genPhase === 'idle');
      const isHistoryReplay = (isColdReplay || isPostSwitchReplay) && bindOpts.coldStartAsHistory !== false;
      seenIds.add(id);
      core.setPage(id, msg.content || '', { complete: true, history: isHistoryReplay });
    };
    const handleSwitch = () => {
      if (!active) return;
      seenIds.clear();
      streamedIds.clear();
      awaitingPostSwitchHistory = true;
      liveGenerationActive = false;
      core.reset();
    };

    const offs = [];
    const on = (ev, fn) => {
      const off = sdk.on(ev, fn);
      if (typeof off === 'function') offs.push(off);
    };

    on('ready', () => {
      if (!active) return;
      isReady = true;
    });
    on('generation:phase', (payload) => {
      if (!active || !payload) return;
      if (payload.phase && payload.phase !== 'idle') {
        liveGenerationActive = true;
        awaitingPostSwitchHistory = false;
      } else {
        liveGenerationActive = false;
      }
    });
    on('message:stream', handleStream);
    replaying = true;
    try {
      on('message:done', handleDone);
      if (bindOpts.includeMount) {
        on('message:mount', (msg) => {
          if (!active || !matchesRole(msg)) return;
          const id = keyOf(msg);
          if (!seenIds.has(id)) {
            seenIds.add(id);
            core.setPage(id, msg.content || '', { complete: true, history: true });
          }
        });
      }
    } finally {
      replaying = false;
    }
    on('conversation:switch', handleSwitch);
    on('dispose', () => {
      if (!active) return;
      active = false;
      core.dispose();
    });

    return () => {
      active = false;
      while (offs.length) {
        const fn = offs.pop();
        try { fn(); } catch { /* ignore */ }
      }
    };
  }

  return Object.freeze({
    ...core,
    mount,
    bindSdk,
    text,
    locale: lang,
  });
}
