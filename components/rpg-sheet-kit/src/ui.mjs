// Modern DOM panel for official/rpg-sheet-kit.
// Follows --chat-* sandbox theme variables in light & dark modes, exposes --hr-sheet-*
// overrides inside @layer hr-comp (never uses !important), uses textContent for all
// author/player text, and connects item/quest clicks safely to sdk.input.

import { SHEET_TEXT, sheetLocale, formatCopy } from './copy.mjs';
import { fillInputDraft } from './input-bridge.mjs';
import { normalizeSegments } from './relations.mjs';

export const SHEET_CSS_VARS = Object.freeze([
  '--hr-sheet-bg',
  '--hr-sheet-surface',
  '--hr-sheet-fg',
  '--hr-sheet-muted',
  '--hr-sheet-border',
  '--hr-sheet-accent',
  '--hr-sheet-positive',
  '--hr-sheet-warn',
  '--hr-sheet-danger',
  '--hr-sheet-font',
  '--hr-sheet-radius',
]);

const CSS_ID = 'hr-comp-rpg-sheet-kit-css';
const CSS = `@layer hr-comp{
.hr-sheet{container-type:inline-size;box-sizing:border-box;display:flex;flex-direction:column;gap:10px;padding:12px;border-radius:var(--hr-sheet-radius,12px);border:1px solid var(--hr-sheet-border,var(--chat-border,#333));background:var(--hr-sheet-bg,var(--chat-bg,#17181a));color:var(--hr-sheet-fg,var(--chat-text,#fff));font-family:var(--hr-sheet-font,inherit);font-size:14px;line-height:1.45}
.hr-sheet *{box-sizing:border-box}
.hr-sheet__head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.hr-sheet__title{margin:0;font-size:15px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hr-sheet__feedback{margin:0;padding:6px 10px;border-radius:8px;border:1px solid color-mix(in srgb,var(--hr-sheet-accent,var(--chat-accent,#ff6d97)) 45%,transparent);background:color-mix(in srgb,var(--hr-sheet-accent,var(--chat-accent,#ff6d97)) 12%,transparent);font-size:12.5px;line-height:1.4}
.hr-sheet__feedback[hidden],.hr-sheet__stats[hidden],.hr-sheet__tabs[hidden]{display:none}
.hr-sheet__stats{display:flex;flex-wrap:wrap;gap:6px}
.hr-sheet-stat{flex:1 1 92px;min-width:84px;padding:6px 8px;border-radius:10px;border:1px solid var(--hr-sheet-border,var(--chat-border,#333));background:var(--hr-sheet-surface,var(--chat-surface,#1e1f24))}
.hr-sheet-stat__row{display:flex;align-items:baseline;justify-content:space-between;gap:6px;font-size:12px}
.hr-sheet-stat__label{color:var(--hr-sheet-muted,var(--chat-text-muted,#c5c5c5));overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hr-sheet-stat__val{font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}
.hr-sheet-stat__track{height:4px;margin-top:5px;border-radius:999px;background:color-mix(in srgb,var(--hr-sheet-fg,var(--chat-text,#fff)) 14%,transparent);overflow:hidden}
.hr-sheet-stat__fill{height:100%;border-radius:999px;background:var(--hr-sheet-accent,var(--chat-accent,#ff6d97));transition:width .2s ease}
.hr-sheet-stat[data-tone="positive"] .hr-sheet-stat__fill{background:var(--hr-sheet-positive,#34b37e)}
.hr-sheet-stat[data-tone="warn"] .hr-sheet-stat__fill{background:var(--hr-sheet-warn,#e5a03b)}
.hr-sheet-stat[data-tone="danger"] .hr-sheet-stat__fill{background:var(--hr-sheet-danger,var(--chat-danger,#e5484d))}
.hr-sheet__tabs{display:flex;gap:4px;padding:3px;border-radius:10px;background:var(--hr-sheet-surface,var(--chat-surface,#1e1f24));border:1px solid var(--hr-sheet-border,var(--chat-border,#333))}
.hr-sheet__tab{flex:1;min-height:38px;display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:0 8px;border:0;border-radius:8px;background:transparent;color:var(--hr-sheet-muted,var(--chat-text-muted,#c5c5c5));font:inherit;font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap;min-width:0}
.hr-sheet__tab[aria-selected="true"]{background:var(--hr-sheet-bg,var(--chat-bg,#17181a));color:var(--hr-sheet-fg,var(--chat-text,#fff));box-shadow:0 1px 3px rgba(0,0,0,.2)}
.hr-sheet__tab-badge{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;border-radius:999px;font-size:11px;font-variant-numeric:tabular-nums;background:color-mix(in srgb,var(--hr-sheet-fg,var(--chat-text,#fff)) 12%,transparent);color:inherit}
.hr-sheet__tab[aria-selected="true"] .hr-sheet__tab-badge{background:color-mix(in srgb,var(--hr-sheet-accent,var(--chat-accent,#ff6d97)) 22%,transparent);color:var(--hr-sheet-accent,var(--chat-accent,#ff6d97))}
.hr-sheet__tab:focus-visible,.hr-sheet__btn:focus-visible,.hr-sheet__chip:focus-visible,.hr-sheet__summary:focus-visible{outline:2px solid var(--hr-sheet-accent,var(--chat-accent,#ff6d97));outline-offset:2px}
.hr-sheet__panel{display:flex;flex-direction:column;gap:10px;min-width:0}
.hr-sheet__panel[hidden]{display:none}
.hr-sheet__subbox{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-radius:10px;border:1px solid var(--hr-sheet-border,var(--chat-border,#333));background:var(--hr-sheet-surface,var(--chat-surface,#1e1f24))}
.hr-sheet__subhead{font-size:12px;font-weight:600;color:var(--hr-sheet-muted,var(--chat-text-muted,#c5c5c5))}
.hr-sheet__pills{display:flex;flex-wrap:wrap;gap:6px}
.hr-sheet__pill{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:12px;border:1px solid var(--hr-sheet-border,var(--chat-border,#333));background:var(--hr-sheet-bg,var(--chat-bg,#17181a))}
.hr-sheet__pill--mod{border-color:color-mix(in srgb,var(--hr-sheet-positive,#34b37e) 45%,transparent);color:var(--hr-sheet-positive,#34b37e);font-variant-numeric:tabular-nums;font-weight:600}
.hr-sheet__pill--mod-neg{border-color:color-mix(in srgb,var(--hr-sheet-danger,var(--chat-danger,#e5484d)) 45%,transparent);color:var(--hr-sheet-danger,var(--chat-danger,#e5484d))}
.hr-sheet__filters{display:flex;flex-wrap:wrap;gap:6px}
.hr-sheet__chip{min-height:32px;padding:0 10px;border-radius:999px;border:1px solid var(--hr-sheet-border,var(--chat-border,#333));background:var(--hr-sheet-surface,var(--chat-surface,#1e1f24));color:var(--hr-sheet-muted,var(--chat-text-muted,#c5c5c5));font:inherit;font-size:12.5px;font-weight:600;cursor:pointer}
.hr-sheet__chip[aria-pressed="true"]{border-color:var(--hr-sheet-accent,var(--chat-accent,#ff6d97));color:var(--hr-sheet-fg,var(--chat-text,#fff));background:color-mix(in srgb,var(--hr-sheet-accent,var(--chat-accent,#ff6d97)) 16%,transparent)}
.hr-sheet__grid{display:grid;grid-template-columns:1fr;gap:8px}
@container (min-width:520px){.hr-sheet__grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
.hr-sheet-card{position:relative;display:flex;flex-direction:column;gap:8px;padding:10px 12px;border-radius:10px;border:1px solid var(--hr-sheet-border,var(--chat-border,#333));background:var(--hr-sheet-surface,var(--chat-surface,#1e1f24));overflow:hidden}
.hr-sheet-card::before{content:'';position:absolute;top:0;left:0;right:0;height:3px;background:linear-gradient(90deg,var(--hr-card-tone,var(--hr-sheet-accent,var(--chat-accent,#ff6d97))),transparent 82%);opacity:.75}
.hr-sheet-card[data-tone="positive"]{--hr-card-tone:var(--hr-sheet-positive,#34b37e)}
.hr-sheet-card[data-tone="warn"]{--hr-card-tone:var(--hr-sheet-warn,#e5a03b)}
.hr-sheet-card[data-tone="danger"]{--hr-card-tone:var(--hr-sheet-danger,var(--chat-danger,#e5484d))}
.hr-sheet-card[data-tone="neutral"]{--hr-card-tone:var(--hr-sheet-muted,var(--chat-text-muted,#c5c5c5))}
.hr-sheet-card__top{display:flex;align-items:flex-start;gap:8px;min-width:0}
.hr-sheet-card__avatar{flex:none;width:30px;height:30px;border-radius:8px;display:inline-flex;align-items:center;justify-content:center;font-size:14px;font-weight:700;background:color-mix(in srgb,var(--hr-card-tone,var(--hr-sheet-accent,var(--chat-accent,#ff6d97))) 18%,transparent);color:var(--hr-sheet-fg,var(--chat-text,#fff))}
.hr-sheet-card__meta{flex:1;min-width:0}
.hr-sheet-card__name-row{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.hr-sheet-card__name{font-size:14px;font-weight:700;overflow-wrap:anywhere}
.hr-sheet-card__role{font-size:12px;color:var(--hr-sheet-muted,var(--chat-text-muted,#c5c5c5))}
.hr-sheet-card__desc{margin:0;font-size:12.5px;color:var(--hr-sheet-muted,var(--chat-text-muted,#c5c5c5));overflow-wrap:anywhere}
.hr-sheet-card__qty{margin-inline-start:auto;font-size:12.5px;font-weight:700;font-variant-numeric:tabular-nums;padding:1px 7px;border-radius:999px;background:color-mix(in srgb,var(--hr-sheet-fg,var(--chat-text,#fff)) 10%,transparent)}
.hr-sheet-badge{display:inline-flex;align-items:center;padding:1px 7px;border-radius:999px;font-size:11.5px;font-weight:600;border:1px solid var(--hr-sheet-border,var(--chat-border,#333));color:var(--hr-sheet-muted,var(--chat-text-muted,#c5c5c5))}
.hr-sheet-badge--accent{border-color:color-mix(in srgb,var(--hr-sheet-accent,var(--chat-accent,#ff6d97)) 50%,transparent);color:var(--hr-sheet-accent,var(--chat-accent,#ff6d97))}
.hr-sheet-badge--positive{border-color:color-mix(in srgb,var(--hr-sheet-positive,#34b37e) 50%,transparent);color:var(--hr-sheet-positive,#34b37e)}
.hr-sheet-badge--warn{border-color:color-mix(in srgb,var(--hr-sheet-warn,#e5a03b) 55%,transparent);color:var(--hr-sheet-warn,#e5a03b)}
.hr-sheet-badge--danger{border-color:color-mix(in srgb,var(--hr-sheet-danger,var(--chat-danger,#e5484d)) 55%,transparent);color:var(--hr-sheet-danger,var(--chat-danger,#e5484d))}
.hr-sheet-card__actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:auto}
.hr-sheet__btn{min-height:36px;padding:0 11px;border-radius:8px;border:1px solid var(--hr-sheet-border,var(--chat-border,#333));background:var(--hr-sheet-bg,var(--chat-bg,#17181a));color:var(--hr-sheet-fg,var(--chat-text,#fff));font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;white-space:nowrap}
.hr-sheet__btn--primary{border-color:color-mix(in srgb,var(--hr-sheet-accent,var(--chat-accent,#ff6d97)) 55%,transparent);background:color-mix(in srgb,var(--hr-sheet-accent,var(--chat-accent,#ff6d97)) 16%,transparent)}
.hr-sheet__btn--done{border-color:color-mix(in srgb,var(--hr-sheet-positive,#34b37e) 55%,transparent);color:var(--hr-sheet-positive,#34b37e)}
.hr-sheet-axis{display:flex;flex-direction:column;gap:4px}
.hr-sheet-axis__head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:12.5px}
.hr-sheet-axis__label{font-weight:600}
.hr-sheet-axis__readout{color:var(--hr-sheet-muted,var(--chat-text-muted,#c5c5c5));font-variant-numeric:tabular-nums}
.hr-sheet-axis__bar{position:relative;height:8px;border-radius:999px;background:color-mix(in srgb,var(--hr-sheet-fg,var(--chat-text,#fff)) 12%,transparent);overflow:hidden}
.hr-sheet-axis__fill{height:100%;border-radius:999px;background:var(--hr-axis-tone,var(--hr-sheet-accent,var(--chat-accent,#ff6d97)));transition:width .2s ease}
.hr-sheet-axis__fuzzy{position:absolute;top:0;bottom:0;border-radius:999px;background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--hr-axis-tone,var(--hr-sheet-accent,var(--chat-accent,#ff6d97))) 72%,transparent) 20%,color-mix(in srgb,var(--hr-axis-tone,var(--hr-sheet-accent,var(--chat-accent,#ff6d97))) 72%,transparent) 80%,transparent)}
.hr-sheet-axis__steps{display:flex;gap:4px}
.hr-sheet-axis__step{flex:1;height:7px;border-radius:999px;background:color-mix(in srgb,var(--hr-sheet-fg,var(--chat-text,#fff)) 14%,transparent)}
.hr-sheet-axis__step[data-lit="true"]{background:var(--hr-axis-tone,var(--hr-sheet-accent,var(--chat-accent,#ff6d97)))}
.hr-sheet-axis[data-tone="high"],.hr-sheet-axis[data-tone="positive"]{--hr-axis-tone:var(--hr-sheet-positive,#34b37e)}
.hr-sheet-axis[data-tone="mid"],.hr-sheet-axis[data-tone="warn"]{--hr-axis-tone:var(--hr-sheet-warn,#e5a03b)}
.hr-sheet-axis[data-tone="danger"]{--hr-axis-tone:var(--hr-sheet-danger,var(--chat-danger,#e5484d))}
.hr-sheet-axis[data-tone="low"]{--hr-axis-tone:var(--hr-sheet-muted,var(--chat-text-muted,#c5c5c5))}
.hr-sheet-meter{display:flex;flex-direction:column;gap:5px}
.hr-sheet-meter__title{font-size:12px;font-weight:600;color:var(--hr-sheet-muted,var(--chat-text-muted,#c5c5c5))}
.hr-sheet-meter__track{display:flex;width:100%;min-height:30px;border-radius:8px;overflow:hidden;border:1px solid var(--hr-sheet-border,var(--chat-border,#333))}
.hr-sheet-meter__seg{display:flex;align-items:center;justify-content:center;padding:0 6px;font-size:11.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.55);background:color-mix(in srgb,var(--hr-sheet-muted,#6b7280) 75%,#111)}
.hr-sheet-meter__seg[data-tone="danger"]{background:color-mix(in srgb,var(--hr-sheet-danger,var(--chat-danger,#e5484d)) 82%,#111)}
.hr-sheet-meter__seg[data-tone="warn"]{background:color-mix(in srgb,var(--hr-sheet-warn,#e5a03b) 82%,#111)}
.hr-sheet-meter__seg[data-tone="positive"]{background:color-mix(in srgb,var(--hr-sheet-positive,#34b37e) 82%,#111)}
.hr-sheet-meter__seg[data-tone="accent"]{background:color-mix(in srgb,var(--hr-sheet-accent,var(--chat-accent,#ff6d97)) 82%,#111)}
.hr-sheet-timeline{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-radius:10px;border:1px solid var(--hr-sheet-border,var(--chat-border,#333));background:var(--hr-sheet-surface,var(--chat-surface,#1e1f24))}
.hr-sheet-timeline__title{font-size:12px;font-weight:600;color:var(--hr-sheet-muted,var(--chat-text-muted,#c5c5c5))}
.hr-sheet-timeline__track{position:relative;display:flex;align-items:flex-start;gap:4px}
.hr-sheet-timeline__node{position:relative;flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center}
.hr-sheet-timeline__node::before{content:'';position:absolute;top:7px;left:0;right:0;height:2px;background:var(--hr-sheet-border,var(--chat-border,#333))}
.hr-sheet-timeline__node:first-child::before{left:50%}
.hr-sheet-timeline__node:last-child::before{right:50%}
.hr-sheet-timeline__dot{position:relative;z-index:1;width:14px;height:14px;border-radius:50%;border:2px solid var(--hr-sheet-border,var(--chat-border,#333));background:var(--hr-sheet-bg,var(--chat-bg,#17181a))}
.hr-sheet-timeline__node[data-state="past"] .hr-sheet-timeline__dot{border-color:var(--hr-sheet-positive,#34b37e);background:var(--hr-sheet-positive,#34b37e)}
.hr-sheet-timeline__node[data-state="now"] .hr-sheet-timeline__dot{border-color:var(--hr-sheet-accent,var(--chat-accent,#ff6d97));background:var(--hr-sheet-fg,var(--chat-text,#fff));box-shadow:0 0 0 4px color-mix(in srgb,var(--hr-sheet-accent,var(--chat-accent,#ff6d97)) 30%,transparent)}
.hr-sheet-timeline__label{font-size:11.5px;line-height:1.3;color:var(--hr-sheet-muted,var(--chat-text-muted,#c5c5c5));overflow-wrap:anywhere}
.hr-sheet-timeline__node[data-state="now"] .hr-sheet-timeline__label{color:var(--hr-sheet-fg,var(--chat-text,#fff));font-weight:700}
.hr-sheet-steps{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}
.hr-sheet-steps__item{display:flex;align-items:flex-start;gap:6px;font-size:12.5px}
.hr-sheet-steps__mark{flex:none;width:16px;text-align:center;font-weight:700}
.hr-sheet-steps__item[data-state="past"]{color:var(--hr-sheet-muted,var(--chat-text-muted,#c5c5c5));text-decoration:line-through}
.hr-sheet-steps__item[data-state="now"] .hr-sheet-steps__mark{color:var(--hr-sheet-accent,var(--chat-accent,#ff6d97))}
.hr-sheet-steps__item[data-state="failed"] .hr-sheet-steps__mark{color:var(--hr-sheet-danger,var(--chat-danger,#e5484d))}
.hr-sheet__empty{padding:18px 12px;text-align:center;border-radius:10px;border:1px dashed var(--hr-sheet-border,var(--chat-border,#333));display:flex;flex-direction:column;gap:4px}
.hr-sheet__empty-title{margin:0;font-size:14px;font-weight:600}
.hr-sheet__empty-hint{margin:0;font-size:12.5px;color:var(--hr-sheet-muted,var(--chat-text-muted,#c5c5c5))}
.hr-sheet__details{border-top:1px solid var(--hr-sheet-border,var(--chat-border,#333));padding-top:8px}
.hr-sheet__summary{cursor:pointer;font-size:13px;font-weight:600;color:var(--hr-sheet-muted,var(--chat-text-muted,#c5c5c5));padding:4px 0}
.hr-sheet:lang(ja) p,.hr-sheet:lang(ja) span{word-break:auto-phrase;line-break:strict}
.hr-sheet:lang(ko) p,.hr-sheet:lang(ko) span{word-break:keep-all}
@media (prefers-reduced-motion:reduce){.hr-sheet-stat__fill,.hr-sheet-axis__fill{transition:none}}
}`;

function injectCss(doc) {
  if (!doc?.head || doc.getElementById(CSS_ID)) return;
  const style = doc.createElement('style');
  style.id = CSS_ID;
  style.textContent = CSS;
  doc.head.appendChild(style);
}

function el(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

/**
 * Render a standalone multi-segment crossing-meter DOM element.
 * @param {Document} doc
 * @param {{ title?: string, segments: Array<{ id?: string, label: string, value: number, percent?: number, tone?: string }> }} meter
 */
export function renderCrossingMeter(doc, meter) {
  injectCss(doc);
  const wrap = el(doc, 'div', 'hr-sheet-meter');
  if (meter?.title) wrap.append(el(doc, 'div', 'hr-sheet-meter__title', meter.title));
  const track = el(doc, 'div', 'hr-sheet-meter__track');
  track.setAttribute('role', 'img');
  const segs = Array.isArray(meter?.segments) && meter.segments.length > 0
    ? (meter.segments.every((s) => typeof s?.percent === 'number' && Number.isFinite(s.percent) && s.percent >= 0)
      ? meter.segments
      : normalizeSegments(meter.segments))
    : [];
  track.setAttribute('aria-label', segs.map((s) => `${s.label} ${Math.round(s.percent)}%`).join(', '));
  for (const seg of segs) {
    const node = el(doc, 'div', 'hr-sheet-meter__seg', seg.label);
    node.setAttribute('data-tone', seg.tone || 'neutral');
    node.style.setProperty('width', `${seg.percent}%`);
    node.title = `${seg.label} (${Math.round(seg.percent)}%)`;
    track.append(node);
  }
  wrap.append(track);
  return wrap;
}

/**
 * Render a standalone day-track horizontal timeline DOM element.
 * @param {Document} doc
 * @param {{ title?: string, nodes: Array<{ id?: string, label: string, state: 'past'|'now'|'future', detail?: string }> }} timeline
 */
export function renderTimelineTrack(doc, timeline) {
  injectCss(doc);
  const wrap = el(doc, 'div', 'hr-sheet-timeline');
  if (timeline?.title) wrap.append(el(doc, 'div', 'hr-sheet-timeline__title', timeline.title));
  const track = el(doc, 'div', 'hr-sheet-timeline__track');
  track.setAttribute('role', 'list');
  for (const node of timeline?.nodes || []) {
    const item = el(doc, 'div', 'hr-sheet-timeline__node');
    item.setAttribute('role', 'listitem');
    item.setAttribute('data-state', node.state || 'future');
    if (node.state === 'now') item.setAttribute('aria-current', 'step');
    const dot = el(doc, 'span', 'hr-sheet-timeline__dot');
    dot.setAttribute('aria-hidden', 'true');
    const label = el(doc, 'span', 'hr-sheet-timeline__label', node.label);
    if (node.detail) item.title = node.detail;
    item.append(dot, label);
    track.append(item);
  }
  wrap.append(track);
  return wrap;
}

const ALL_TABS = ['inventory', 'relations', 'quests'];

/**
 * Mount an interactive RPG sheet panel (inventory, relations, quests) into `container`.
 * @param {{
 *   container: HTMLElement,
 *   sheet: ReturnType<import('./sheet.mjs').createRpgSheet>,
 *   sdk?: any,
 *   locale?: string,
 *   copy?: Record<string, string>,
 *   title?: string,
 *   tabs?: Array<'inventory' | 'relations' | 'quests'>,
 *   initialTab?: 'inventory' | 'relations' | 'quests',
 *   showStats?: boolean,
 *   showTimeline?: boolean,
 *   allowEquip?: boolean,
 *   allowUse?: boolean,
 *   slotLabels?: Record<string, string>,
 *   draftMode?: 'set' | 'append' | 'insert',
 *   onDraft?: (draft: string, result: { ok: boolean, reason?: string, text: string }, source: any) => void,
 *   onUseItem?: (result: any) => void,
 *   onEquipChange?: (result: any) => void,
 *   onTabChange?: (tab: string) => void,
 * }} options
 */
export function createRpgSheetPanel(options) {
  const { container, sheet } = options || {};
  if (!container) throw new TypeError('createRpgSheetPanel needs a container');
  if (!sheet) throw new TypeError('createRpgSheetPanel needs a sheet');

  const doc = container.ownerDocument;
  injectCss(doc);

  const lang = sheetLocale(options.locale ?? options.sdk?.user?.get?.()?.locale);
  const t = { ...SHEET_TEXT[lang], ...(options.copy || {}) };
  const slotLabels = options.slotLabels && typeof options.slotLabels === 'object' ? options.slotLabels : {};
  const tabs = Array.isArray(options.tabs) && options.tabs.length > 0
    ? options.tabs.filter((k) => ALL_TABS.includes(k))
    : [...ALL_TABS];
  if (tabs.length === 0) tabs.push('inventory');

  let activeTab = tabs.includes(options.initialTab) ? options.initialTab : tabs[0];
  let invFilter = '__all__';
  let feedbackTimer = null;
  let destroyed = false;
  const timers = new Set();
  const btnTimers = new WeakMap();

  function takeFirstChar(str) {
    return Array.from(String(str || '')).slice(0, 1).join('');
  }

  function later(fn, ms) {
    const id = setTimeout(() => { timers.delete(id); if (!destroyed) fn(); }, ms);
    timers.add(id);
    return id;
  }

  const root = el(doc, 'section', 'hr-sheet');
  root.lang = lang;

  const head = el(doc, 'div', 'hr-sheet__head');
  const heading = el(doc, 'h2', 'hr-sheet__title', options.title ?? t.sheetTitle);
  head.append(heading);
  root.append(head);

  const statsHost = el(doc, 'div', 'hr-sheet__stats');
  root.append(statsHost);

  const feedbackEl = el(doc, 'p', 'hr-sheet__feedback');
  feedbackEl.setAttribute('role', 'status');
  feedbackEl.setAttribute('aria-live', 'polite');
  feedbackEl.hidden = true;
  root.append(feedbackEl);

  const tabList = el(doc, 'div', 'hr-sheet__tabs');
  tabList.setAttribute('role', 'tablist');
  if (tabs.length <= 1) tabList.hidden = true;
  root.append(tabList);

  const panelHost = el(doc, 'div', 'hr-sheet__panel');
  panelHost.setAttribute('role', 'tabpanel');
  root.append(panelHost);

  container.append(root);

  function setFeedback(message, durationMs = 2400) {
    if (destroyed) return;
    if (feedbackTimer) { clearTimeout(feedbackTimer); timers.delete(feedbackTimer); feedbackTimer = null; }
    if (!message) {
      feedbackEl.hidden = true;
      feedbackEl.textContent = '';
      return;
    }
    feedbackEl.textContent = message;
    feedbackEl.hidden = false;
    if (durationMs > 0) {
      feedbackTimer = later(() => {
        feedbackEl.hidden = true;
        feedbackTimer = null;
      }, durationMs);
    }
  }

  function handleDraft(text, source, triggerBtn) {
    if (destroyed) return { ok: false, reason: 'destroyed', text: '' };
    const res = fillInputDraft(options.sdk, text, { mode: options.draftMode || 'set' });
    options.onDraft?.(text, res, source);
    if (res.ok) {
      if (triggerBtn) {
        const prevTimer = btnTimers.get(triggerBtn);
        if (prevTimer) { clearTimeout(prevTimer); timers.delete(prevTimer); }
        triggerBtn.textContent = `✓ ${t.actionFilled}`;
        triggerBtn.classList.add('hr-sheet__btn--done');
        const tid = later(() => {
          btnTimers.delete(triggerBtn);
          triggerBtn.textContent = t.actionFillDraft;
          triggerBtn.classList.remove('hr-sheet__btn--done');
        }, 1400);
        btnTimers.set(triggerBtn, tid);
      }
      setFeedback(t.actionFilled, 1600);
    } else if (res.reason === 'ime_composing') {
      setFeedback(t.draftFallbackIme, 3200);
    } else {
      setFeedback(formatCopy(t.draftFallbackCopied, { text }), 3200);
    }
    return res;
  }

  function setTab(nextTab, focusTab = false) {
    if (destroyed || !tabs.includes(nextTab) || nextTab === activeTab) return;
    activeTab = nextTab;
    render();
    if (focusTab) {
      const activeBtn = Array.from(tabList.children).find((b) => b.dataset?.tab === activeTab);
      activeBtn?.focus?.();
    }
    options.onTabChange?.(activeTab);
  }

  function renderStats() {
    const list = options.showStats === false ? [] : sheet.getStats();
    statsHost.replaceChildren();
    if (list.length === 0) {
      statsHost.hidden = true;
      return;
    }
    statsHost.hidden = false;
    for (const s of list) {
      const box = el(doc, 'div', 'hr-sheet-stat');
      box.setAttribute('data-tone', s.tone || 'accent');
      const row = el(doc, 'div', 'hr-sheet-stat__row');
      row.append(el(doc, 'span', 'hr-sheet-stat__label', s.label));
      const valText = s.max != null
        ? `${s.value}/${s.max}${s.unit ? ' ' + s.unit : ''}`
        : `${s.value}${s.unit ? ' ' + s.unit : ''}`;
      row.append(el(doc, 'span', 'hr-sheet-stat__val', valText));
      box.append(row);
      if (s.max != null && s.max > s.min) {
        const track = el(doc, 'div', 'hr-sheet-stat__track');
        const fill = el(doc, 'div', 'hr-sheet-stat__fill');
        const pct = Math.max(0, Math.min(100, ((s.value - s.min) / (s.max - s.min)) * 100));
        fill.style.setProperty('width', `${pct.toFixed(1)}%`);
        track.append(fill);
        box.append(track);
      }
      statsHost.append(box);
    }
  }

  function renderTabs() {
    tabList.replaceChildren();
    const counts = {
      inventory: sheet.inventory.count(),
      relations: sheet.relations.listPublicViews().length,
      quests: sheet.quests.listQuests({ status: 'active' }).length,
    };
    const labels = {
      inventory: t.tabInventory,
      relations: t.tabRelations,
      quests: t.tabQuests,
    };
    for (let i = 0; i < tabs.length; i++) {
      const key = tabs[i];
      const selected = key === activeTab;
      const btn = el(doc, 'button', 'hr-sheet__tab');
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(selected));
      btn.setAttribute('data-tab', key);
      btn.tabIndex = selected ? 0 : -1;
      btn.append(el(doc, 'span', '', labels[key]));
      btn.append(el(doc, 'span', 'hr-sheet__tab-badge', String(counts[key])));
      btn.addEventListener('click', () => setTab(key));
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          setTab(tabs[(i + 1) % tabs.length], true);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setTab(tabs[(i - 1 + tabs.length) % tabs.length], true);
        } else if (e.key === 'Home') {
          e.preventDefault();
          setTab(tabs[0], true);
        } else if (e.key === 'End') {
          e.preventDefault();
          setTab(tabs[tabs.length - 1], true);
        }
      });
      tabList.append(btn);
    }
  }

  function renderInventory() {
    const allItems = sheet.inventory.list();
    const equippedMap = sheet.inventory.getEquipped();
    const equippedEntries = Object.entries(equippedMap);
    const mods = Object.entries(sheet.inventory.getModifiers());

    if (equippedEntries.length > 0 || mods.length > 0) {
      const sub = el(doc, 'div', 'hr-sheet__subbox');
      if (equippedEntries.length > 0) {
        sub.append(el(doc, 'div', 'hr-sheet__subhead', t.equippedHeading));
        const pills = el(doc, 'div', 'hr-sheet__pills');
        for (const [slot, item] of equippedEntries) {
          const slotLabel = Object.prototype.hasOwnProperty.call(slotLabels, slot) && typeof slotLabels[slot] === 'string'
            ? slotLabels[slot]
            : slot;
          pills.append(el(doc, 'span', 'hr-sheet__pill', `${slotLabel}: ${item.name}`));
        }
        sub.append(pills);
      }
      if (mods.length > 0) {
        sub.append(el(doc, 'div', 'hr-sheet__subhead', t.modifiersHeading));
        const pills = el(doc, 'div', 'hr-sheet__pills');
        for (const [stat, val] of mods) {
          const sign = val >= 0 ? '+' : '';
          const cls = val < 0 ? 'hr-sheet__pill hr-sheet__pill--mod hr-sheet__pill--mod-neg' : 'hr-sheet__pill hr-sheet__pill--mod';
          pills.append(el(doc, 'span', cls, `${stat} ${sign}${val}`));
        }
        sub.append(pills);
      }
      panelHost.append(sub);
    }

    const categories = [...new Set(allItems.map((i) => i.category).filter(Boolean))];
    if (invFilter === '__equipped__' && equippedEntries.length === 0) invFilter = '__all__';
    if (invFilter !== '__all__' && invFilter !== '__equipped__' && !categories.includes(invFilter)) invFilter = '__all__';
    if (allItems.length > 0 && (categories.length > 1 || equippedEntries.length > 0)) {
      const filters = el(doc, 'div', 'hr-sheet__filters');
      const filterSpecs = [{ key: '__all__', label: t.filterAll }];
      if (equippedEntries.length > 0) filterSpecs.push({ key: '__equipped__', label: t.filterEquipped });
      for (const c of categories) filterSpecs.push({ key: c, label: c });
      for (const f of filterSpecs) {
        const chip = el(doc, 'button', 'hr-sheet__chip', f.label);
        chip.type = 'button';
        chip.setAttribute('aria-pressed', String(invFilter === f.key));
        chip.addEventListener('click', () => { invFilter = f.key; render(); });
        filters.append(chip);
      }
      panelHost.append(filters);
    }

    const filtered = invFilter === '__equipped__'
      ? sheet.inventory.list({ equippedOnly: true })
      : (invFilter === '__all__' ? allItems : sheet.inventory.list({ category: invFilter }));

    if (filtered.length === 0) {
      const empty = el(doc, 'div', 'hr-sheet__empty');
      empty.append(el(doc, 'p', 'hr-sheet__empty-title', t.emptyInventoryTitle));
      empty.append(el(doc, 'p', 'hr-sheet__empty-hint', t.emptyInventoryHint));
      panelHost.append(empty);
      return;
    }

    const grid = el(doc, 'div', 'hr-sheet__grid');
    for (const item of filtered) {
      const eq = sheet.inventory.isEquipped(item.id);
      const card = el(doc, 'article', 'hr-sheet-card');
      card.setAttribute('data-tone', eq ? 'positive' : (item.consumable ? 'warn' : 'accent'));

      const top = el(doc, 'div', 'hr-sheet-card__top');
      top.append(el(doc, 'span', 'hr-sheet-card__avatar', item.icon || takeFirstChar(item.name)));
      const meta = el(doc, 'div', 'hr-sheet-card__meta');
      const nameRow = el(doc, 'div', 'hr-sheet-card__name-row');
      nameRow.append(el(doc, 'span', 'hr-sheet-card__name', item.name));
      if (eq) nameRow.append(el(doc, 'span', 'hr-sheet-badge hr-sheet-badge--positive', t.badgeEquipped));
      if (item.category) nameRow.append(el(doc, 'span', 'hr-sheet-badge', item.category));
      meta.append(nameRow);
      top.append(meta);
      top.append(el(doc, 'span', 'hr-sheet-card__qty', `×${item.qty}`));
      card.append(top);

      if (item.description) card.append(el(doc, 'p', 'hr-sheet-card__desc', item.description));

      const modEntries = Object.entries(item.modifiers || {});
      if (modEntries.length > 0) {
        const pills = el(doc, 'div', 'hr-sheet__pills');
        for (const [k, v] of modEntries) {
          const sign = v >= 0 ? '+' : '';
          pills.append(el(doc, 'span', 'hr-sheet__pill', `${k} ${sign}${v}`));
        }
        card.append(pills);
      }

      const actions = el(doc, 'div', 'hr-sheet-card__actions');
      const draftBtn = el(doc, 'button', 'hr-sheet__btn hr-sheet__btn--primary', t.actionFillDraft);
      draftBtn.type = 'button';
      draftBtn.setAttribute('data-action', 'draft');
      draftBtn.setAttribute('data-item-id', item.id);
      draftBtn.addEventListener('click', () => {
        const draft = sheet.inventory.formatActionDraft(item.id);
        handleDraft(draft, { type: 'item', item }, draftBtn);
      });
      actions.append(draftBtn);

      if (item.consumable && options.allowUse !== false) {
        const useBtn = el(doc, 'button', 'hr-sheet__btn', t.actionUse);
        useBtn.type = 'button';
        useBtn.setAttribute('data-action', 'use');
        useBtn.setAttribute('data-item-id', item.id);
        useBtn.addEventListener('click', () => {
          const res = sheet.inventory.consume(item.id, 1);
          if (res.ok) {
            options.onUseItem?.(res);
            if (res.draft) handleDraft(res.draft, { type: 'consume', item: res.item }, null);
          }
        });
        actions.append(useBtn);
      }

      if (item.slot && options.allowEquip !== false) {
        const eqBtn = el(doc, 'button', 'hr-sheet__btn', eq ? t.actionUnequip : t.actionEquip);
        eqBtn.type = 'button';
        eqBtn.setAttribute('data-action', eq ? 'unequip' : 'equip');
        eqBtn.setAttribute('data-item-id', item.id);
        eqBtn.addEventListener('click', () => {
          const res = eq ? sheet.inventory.unequip(item.id) : sheet.inventory.equip(item.id);
          options.onEquipChange?.(res);
        });
        actions.append(eqBtn);
      }

      card.append(actions);
      grid.append(card);
    }
    panelHost.append(grid);
  }

  function renderRelations() {
    const meters = sheet.relations.getMeters();
    for (const m of meters) {
      panelHost.append(renderCrossingMeter(doc, m));
    }

    const chars = sheet.relations.listPublicViews();
    if (chars.length === 0 && meters.length === 0) {
      const empty = el(doc, 'div', 'hr-sheet__empty');
      empty.append(el(doc, 'p', 'hr-sheet__empty-title', t.emptyRelationsTitle));
      empty.append(el(doc, 'p', 'hr-sheet__empty-hint', t.emptyRelationsHint));
      panelHost.append(empty);
      return;
    }

    const grid = el(doc, 'div', 'hr-sheet__grid');
    for (const c of chars) {
      const card = el(doc, 'article', 'hr-sheet-card');
      card.setAttribute('data-tone', c.tone || 'accent');

      const top = el(doc, 'div', 'hr-sheet-card__top');
      top.append(el(doc, 'span', 'hr-sheet-card__avatar', c.avatarText || takeFirstChar(c.name)));
      const meta = el(doc, 'div', 'hr-sheet-card__meta');
      const nameRow = el(doc, 'div', 'hr-sheet-card__name-row');
      nameRow.append(el(doc, 'span', 'hr-sheet-card__name', c.name));
      if (c.role) nameRow.append(el(doc, 'span', 'hr-sheet-card__role', c.role));
      meta.append(nameRow);
      if (c.note) meta.append(el(doc, 'p', 'hr-sheet-card__desc', c.note));
      top.append(meta);
      card.append(top);

      for (const axis of c.axes) {
        const axEl = el(doc, 'div', 'hr-sheet-axis');
        axEl.setAttribute('data-tone', axis.tone || 'accent');
        axEl.setAttribute('data-display', axis.display);

        const row = el(doc, 'div', 'hr-sheet-axis__head');
        row.append(el(doc, 'span', 'hr-sheet-axis__label', axis.label));
        if (axis.display === 'exact') {
          row.append(el(doc, 'span', 'hr-sheet-axis__readout', `${axis.bandLabel ? axis.bandLabel + ' · ' : ''}${axis.value}/${axis.max}`));
        } else if (axis.display === 'fuzzy') {
          row.append(el(doc, 'span', 'hr-sheet-axis__readout', `${axis.bandLabel ? axis.bandLabel + ' · ' : ''}${axis.estimateText}`));
        } else {
          // band mode: only bandLabel, zero numeric leaks
          row.append(el(doc, 'span', 'hr-sheet-axis__readout', axis.bandLabel));
        }
        axEl.append(row);

        if (axis.display === 'band') {
          const steps = el(doc, 'div', 'hr-sheet-axis__steps');
          steps.setAttribute('role', 'img');
          steps.setAttribute('aria-label', `${axis.label}: ${axis.bandLabel}`);
          for (let idx = 0; idx < axis.bandCount; idx++) {
            const seg = el(doc, 'span', 'hr-sheet-axis__step');
            if (idx <= axis.bandIndex) seg.setAttribute('data-lit', 'true');
            steps.append(seg);
          }
          axEl.append(steps);
        } else if (axis.display === 'fuzzy') {
          const bar = el(doc, 'div', 'hr-sheet-axis__bar');
          bar.setAttribute('role', 'img');
          bar.setAttribute('aria-label', `${axis.label}: ${axis.estimateText}`);
          const fuzzyBand = el(doc, 'div', 'hr-sheet-axis__fuzzy');
          const leftPct = (axis.rangeStartRatio * 100).toFixed(1);
          const widthPct = Math.max(8, (axis.rangeEndRatio - axis.rangeStartRatio) * 100).toFixed(1);
          fuzzyBand.style.setProperty('left', `${leftPct}%`);
          fuzzyBand.style.setProperty('width', `${widthPct}%`);
          bar.append(fuzzyBand);
          axEl.append(bar);
        } else {
          const bar = el(doc, 'div', 'hr-sheet-axis__bar');
          bar.setAttribute('role', 'progressbar');
          bar.setAttribute('aria-label', axis.label);
          bar.setAttribute('aria-valuemin', String(axis.min));
          bar.setAttribute('aria-valuemax', String(axis.max));
          bar.setAttribute('aria-valuenow', String(axis.value));
          const fill = el(doc, 'div', 'hr-sheet-axis__fill');
          fill.style.setProperty('width', `${(axis.visualRatio * 100).toFixed(1)}%`);
          bar.append(fill);
          axEl.append(bar);
        }
        card.append(axEl);
      }

      grid.append(card);
    }
    panelHost.append(grid);
  }

  function renderQuestCard(q) {
    const card = el(doc, 'article', 'hr-sheet-card');
    const cardTone = q.status === 'failed' || q.status === 'expired'
      ? 'danger'
      : (q.status === 'completed' ? 'positive' : (q.priority === 'urgent' ? 'warn' : q.tone || 'accent'));
    card.setAttribute('data-tone', cardTone);

    const top = el(doc, 'div', 'hr-sheet-card__top');
    const meta = el(doc, 'div', 'hr-sheet-card__meta');
    const nameRow = el(doc, 'div', 'hr-sheet-card__name-row');

    const priLabel = q.priority === 'urgent' ? t.priorityUrgent : (q.priority === 'main' ? t.priorityMain : t.prioritySide);
    const priCls = q.priority === 'urgent' ? 'hr-sheet-badge hr-sheet-badge--danger' : (q.priority === 'main' ? 'hr-sheet-badge hr-sheet-badge--accent' : 'hr-sheet-badge');
    nameRow.append(el(doc, 'span', priCls, priLabel));
    nameRow.append(el(doc, 'span', 'hr-sheet-card__name', q.title));

    const statusLabel = q.status === 'completed' ? t.statusCompleted
      : (q.status === 'failed' ? t.statusFailed : (q.status === 'expired' ? t.statusExpired : t.statusActive));
    if (q.status !== 'active') {
      const stCls = q.status === 'completed' ? 'hr-sheet-badge hr-sheet-badge--positive' : 'hr-sheet-badge hr-sheet-badge--danger';
      nameRow.append(el(doc, 'span', stCls, statusLabel));
    }

    if (q.countdown && q.status === 'active') {
      const cdText = q.countdown.remaining > 0
        ? formatCopy(t.countdownLeft, { n: q.countdown.remaining, unit: q.countdown.unit })
        : t.countdownZero;
      const cdCls = q.countdown.remaining <= 2 ? 'hr-sheet-badge hr-sheet-badge--danger' : 'hr-sheet-badge hr-sheet-badge--warn';
      nameRow.append(el(doc, 'span', cdCls, cdText));
    }

    meta.append(nameRow);
    if (q.giver) meta.append(el(doc, 'span', 'hr-sheet-card__role', q.giver));
    top.append(meta);
    card.append(top);

    if (q.summary) card.append(el(doc, 'p', 'hr-sheet-card__desc', q.summary));

    if (q.steps.length > 0) {
      const ul = el(doc, 'ul', 'hr-sheet-steps');
      for (const step of q.steps) {
        const li = el(doc, 'li', 'hr-sheet-steps__item');
        li.setAttribute('data-state', step.status);
        const mark = step.status === 'past' ? '✓' : (step.status === 'now' ? '●' : (step.status === 'failed' ? '✕' : '○'));
        li.append(el(doc, 'span', 'hr-sheet-steps__mark', mark), el(doc, 'span', '', step.label));
        ul.append(li);
      }
      card.append(ul);
    }

    if (q.rewardNote) {
      card.append(el(doc, 'p', 'hr-sheet-card__desc', `${t.rewardLabel}: ${q.rewardNote}`));
    }

    if (q.status === 'active') {
      const actions = el(doc, 'div', 'hr-sheet-card__actions');
      const btn = el(doc, 'button', 'hr-sheet__btn hr-sheet__btn--primary', t.actionFillDraft);
      btn.type = 'button';
      btn.setAttribute('data-action', 'quest-draft');
      btn.setAttribute('data-quest-id', q.id);
      btn.addEventListener('click', () => {
        const draft = sheet.quests.formatActionDraft(q.id);
        handleDraft(draft, { type: 'quest', quest: q }, btn);
      });
      actions.append(btn);
      card.append(actions);
    }

    return card;
  }

  function renderQuests() {
    const timeline = options.showTimeline === false ? null : sheet.quests.getTimeline();
    if (timeline) {
      panelHost.append(renderTimelineTrack(doc, timeline));
    }

    const active = sheet.quests.listQuests({ status: 'active' });
    const all = sheet.quests.listQuests();
    const closed = all.filter((q) => q.status !== 'active');

    if (active.length === 0 && closed.length === 0) {
      const empty = el(doc, 'div', 'hr-sheet__empty');
      empty.append(el(doc, 'p', 'hr-sheet__empty-title', t.emptyQuestsTitle));
      empty.append(el(doc, 'p', 'hr-sheet__empty-hint', t.emptyQuestsHint));
      panelHost.append(empty);
      return;
    }

    if (active.length > 0) {
      const grid = el(doc, 'div', 'hr-sheet__grid');
      for (const q of active) grid.append(renderQuestCard(q));
      panelHost.append(grid);
    }

    if (closed.length > 0) {
      const details = el(doc, 'details', 'hr-sheet__details');
      details.append(el(doc, 'summary', 'hr-sheet__summary', formatCopy(t.showClosedQuests, { n: closed.length })));
      const grid = el(doc, 'div', 'hr-sheet__grid');
      for (const q of closed) grid.append(renderQuestCard(q));
      details.append(grid);
      panelHost.append(details);
    }
  }

  function render() {
    if (destroyed) return;
    renderStats();
    renderTabs();
    panelHost.replaceChildren();
    if (activeTab === 'inventory') renderInventory();
    else if (activeTab === 'relations') renderRelations();
    else renderQuests();
  }

  const offChange = sheet.onChange(() => render());
  render();

  return Object.freeze({
    root,
    render,
    setTab: (tab) => setTab(tab, false),
    getTab: () => activeTab,
    setFeedback,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      offChange();
      for (const id of timers) clearTimeout(id);
      timers.clear();
      root.remove();
    },
  });
}
