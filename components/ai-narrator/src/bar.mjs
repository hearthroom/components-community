// Optional lightweight pure-DOM subtitle bar for official/ai-narrator.
// Uses textContent only (zero innerHTML with model output), single deduplicated <style>,
// --chat-* theme variables, prefers-reduced-motion, and five-language built-in copy.

const STYLE_ID = 'hr-comp-ai-narrator-css';

const BUILTIN_COPY = Object.freeze({
  'zh-Hant': {
    speaker: '旁白',
    live: '播報中',
    mute: '關閉旁白',
    unmute: '開啟旁白',
    mutedHint: '旁白已關閉',
  },
  'zh-Hans': {
    speaker: '旁白',
    live: '播报中',
    mute: '关闭旁白',
    unmute: '开启旁白',
    mutedHint: '旁白已关闭',
  },
  en: {
    speaker: 'Caster',
    live: 'Live',
    mute: 'Mute',
    unmute: 'Unmute',
    mutedHint: 'Commentary muted',
  },
  ja: {
    speaker: '実況',
    live: '実況中',
    mute: '実況オフ',
    unmute: '実況オン',
    mutedHint: '実況はオフです',
  },
  ko: {
    speaker: '해설',
    live: '중계 중',
    mute: '해설 끄기',
    unmute: '해설 켜기',
    mutedHint: '해설이 꺼져 있어요',
  },
});

const CSS = `
.hr-narrator-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 12px;
  background: var(--chat-surface-elevated, rgba(24, 24, 28, 0.88));
  color: var(--chat-text, #f4f4f6);
  border: 1px solid var(--chat-border, rgba(255, 255, 255, 0.14));
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.2);
  font-family: inherit;
  font-size: 14px;
  line-height: 1.45;
  box-sizing: border-box;
  max-width: 100%;
}
[data-theme="light"] .hr-narrator-bar {
  background: var(--chat-surface-elevated, rgba(255, 255, 255, 0.94));
  color: var(--chat-text, #1c1d22);
  border-color: var(--chat-border, rgba(28, 29, 34, 0.12));
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.08);
}
.hr-narrator-bar[data-empty="true"] {
  opacity: 0.72;
}
.hr-narrator-badge {
  flex: 0 0 auto;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  background: var(--chat-accent, #d97706);
  color: var(--chat-accent-contrast, #ffffff);
  white-space: nowrap;
}
.hr-narrator-text {
  flex: 1 1 auto;
  min-width: 0;
  word-break: break-word;
}
.hr-narrator-bar[data-streaming="true"] .hr-narrator-text::after {
  content: "▍";
  margin-left: 2px;
  opacity: 0.75;
  animation: hr-narrator-blink 0.9s steps(2, start) infinite;
}
.hr-narrator-toggle {
  flex: 0 0 auto;
  border: 1px solid currentColor;
  background: transparent;
  color: inherit;
  border-radius: 8px;
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;
  min-height: 30px;
  white-space: nowrap;
}
.hr-narrator-toggle:focus-visible {
  outline: 2px solid var(--chat-accent, #d97706);
  outline-offset: 2px;
}
@keyframes hr-narrator-blink {
  to { opacity: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .hr-narrator-bar[data-streaming="true"] .hr-narrator-text::after {
    animation: none;
  }
}
`;

function resolveLocale(locale) {
  if (!locale || typeof locale !== 'string') return 'zh-Hant';
  const low = locale.toLowerCase();
  if (low.startsWith('zh-tw') || low.startsWith('zh-hk') || low.startsWith('zh-hant')) return 'zh-Hant';
  if (low.startsWith('zh')) return 'zh-Hans';
  if (low.startsWith('ja')) return 'ja';
  if (low.startsWith('ko')) return 'ko';
  return 'en';
}

function ensureStyle(doc) {
  if (!doc || !doc.head) return;
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  doc.head.appendChild(style);
}

/**
 * Mounts a lightweight, accessible, textContent-only commentary bar inside `container`.
 * Safe for cardFormat: "tavern" (deduplicated inline style, zero remote assets).
 */
export function mountNarratorBar({
  container,
  narrator = null,
  speaker = null,
  locale = 'zh-Hant',
  copy = {},
  onToggle = null,
} = {}) {
  if (!container || typeof container.appendChild !== 'function') {
    throw new TypeError('ai-narrator: mountNarratorBar requires a DOM container element');
  }
  const doc = container.ownerDocument;
  ensureStyle(doc);

  const lang = resolveLocale(locale);
  const strings = { ...BUILTIN_COPY[lang], ...copy };
  const speakerLabel = speaker || strings.speaker;

  const root = doc.createElement('div');
  root.className = 'hr-narrator-bar';
  root.setAttribute('role', 'status');
  root.setAttribute('aria-live', 'polite');
  root.dataset.empty = 'true';
  root.dataset.streaming = 'false';

  const badge = doc.createElement('span');
  badge.className = 'hr-narrator-badge';
  badge.textContent = speakerLabel;

  const textEl = doc.createElement('span');
  textEl.className = 'hr-narrator-text';
  textEl.textContent = '';

  const toggleBtn = doc.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'hr-narrator-toggle';

  let enabled = narrator ? Boolean(narrator.enabled) : true;
  const syncToggle = () => {
    toggleBtn.textContent = enabled ? strings.mute : strings.unmute;
    toggleBtn.setAttribute('aria-pressed', String(!enabled));
    if (!enabled) {
      root.dataset.streaming = 'false';
      if (!textEl.textContent) textEl.textContent = strings.mutedHint;
    } else if (textEl.textContent === strings.mutedHint) {
      textEl.textContent = '';
      root.dataset.empty = 'true';
    }
  };
  syncToggle();

  const handleToggle = () => {
    enabled = !enabled;
    narrator?.setEnabled(enabled);
    syncToggle();
    onToggle?.(enabled);
  };
  toggleBtn.addEventListener('click', handleToggle);

  root.appendChild(badge);
  root.appendChild(textEl);
  root.appendChild(toggleBtn);
  container.appendChild(root);

  return {
    element: root,
    setLine(line) {
      const text = typeof line?.text === 'string' ? line.text : '';
      root.dataset.empty = text ? 'false' : 'true';
      root.dataset.streaming = line?.streaming ? 'true' : 'false';
      badge.textContent = line?.streaming ? `${speakerLabel} · ${strings.live}` : speakerLabel;
      textEl.textContent = text;
    },
    setEnabled(next) {
      enabled = Boolean(next);
      narrator?.setEnabled(enabled);
      syncToggle();
    },
    clear() {
      root.dataset.empty = 'true';
      root.dataset.streaming = 'false';
      badge.textContent = speakerLabel;
      textEl.textContent = '';
    },
    destroy() {
      toggleBtn.removeEventListener('click', handleToggle);
      root.remove();
    },
  };
}
