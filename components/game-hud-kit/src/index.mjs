// official/game-hud-kit: the card's own 44px header under the host's control row, a slot
// for the game-turn-ux status line, a one-line tip, a phase banner, and the components
// drawer that shows authors which official components the card uses.
// No model key, credits or second record button here: the host's control row has them.

import { siteOf, componentUrl, guideUrl, drawerItems, installCommand, copyText, headerButtons, iconSource, HUD_BUTTONS } from './core.mjs';
import { HUD_TEXT, hudLocale } from './copy.mjs';
import { guardPointerClick } from './guard-pointer-click.mjs';
import { placeCallout } from './place-callout.mjs';
import { createAndroidFullscreen, isAndroidDevice, isStandaloneDisplay, fullscreenLabel, FULLSCREEN_LABELS } from './android-fullscreen.mjs';

export {
  siteOf, componentUrl, guideUrl, drawerItems, installCommand, copyText, headerButtons, iconSource,
  HUD_BUTTONS, HUD_TEXT, hudLocale, guardPointerClick, placeCallout,
  createAndroidFullscreen, isAndroidDevice, isStandaloneDisplay, fullscreenLabel, FULLSCREEN_LABELS,
};

/** CSS custom properties an author may set on the card root (or any ancestor) to restyle the kit.
 * Unset, each one follows the chat page theme in light and dark mode. */
export const HUD_CSS_VARS = Object.freeze(['--hr-hud-bg', '--hr-hud-fg', '--hr-hud-muted', '--hr-hud-border', '--hr-hud-surface',
  '--hr-hud-accent', '--hr-hud-font', '--hr-hud-radius', '--hr-hud-height']);

const CSS_ID = 'hr-comp-game-hud-kit-css';
const CSS = `@layer hr-comp{
.hr-hud-root{position:relative;container-type:inline-size}
.hr-hud{display:flex;align-items:center;gap:6px;box-sizing:border-box;height:var(--hr-hud-height,44px);padding:0 8px 0 6px;border-bottom:1px solid var(--hr-hud-border,var(--chat-border,#333));background:var(--hr-hud-bg,var(--chat-bg,#17181a));color:var(--hr-hud-fg,var(--chat-text,#fff));font-family:var(--hr-hud-font,inherit);font-size:14px}
[data-game-strip="shown"] .hr-hud{margin-top:var(--hr-game-strip-h,0px)}
[data-game-strip="shown"] .hr-hud-status .hr-turn-bar{margin-top:0}
.hr-hud__title{flex:1;min-width:0;margin:0;font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hr-hud__phase{margin-inline-start:6px;font-weight:400;color:var(--hr-hud-muted,var(--chat-text-muted,#c5c5c5))}
.hr-hud__btn,.hr-hud .hr-game-close{position:relative;flex:none;display:inline-flex;align-items:center;justify-content:center;gap:4px;box-sizing:border-box;min-width:36px;height:36px;padding:0 8px;border-radius:var(--hr-hud-radius,10px);border:1px solid var(--hr-hud-border,var(--chat-border,#333));background:var(--hr-hud-surface,var(--chat-surface,#1e1f24));color:var(--hr-hud-fg,var(--chat-text,#fff));font:inherit;font-size:13px;font-weight:600;white-space:nowrap;cursor:pointer}
.hr-hud .hr-game-close{width:36px;padding:0}
.hr-hud__btn::before,.hr-hud .hr-game-close::before{content:'';position:absolute;inset:-4px 0}
.hr-hud__btn svg,.hr-hud .hr-game-close svg,.hr-hud__btn img{width:18px;height:18px;flex:none}
.hr-hud__btn--icon{width:36px;padding:0}
.hr-hud__btn[aria-pressed="true"]{color:var(--hr-hud-muted,var(--chat-text-muted,#c5c5c5))}
.hr-hud__btn:focus-visible,.hr-hud .hr-game-close:focus-visible,.hr-hud-drawer button:focus-visible,.hr-hud-drawer a:focus-visible,.hr-hud-tip button:focus-visible{outline:2px solid var(--hr-hud-accent,var(--chat-accent,#ff6d97));outline-offset:2px}
.hr-hud-field{position:relative}
.hr-hud-tip{font-family:var(--hr-hud-font,inherit);position:absolute;left:50%;top:62px;z-index:15;transform:translateX(-50%);display:flex;align-items:center;gap:6px;box-sizing:border-box;width:max-content;max-width:min(460px,calc(100% - 24px));padding:6px 6px 6px 14px;border-radius:12px;border:1px solid var(--chat-border,#333);background:color-mix(in srgb,var(--chat-surface,#1e1f24) 94%,transparent);box-shadow:0 6px 20px rgba(0,0,0,.25);color:var(--chat-text,#fff);font-size:14px;line-height:1.4}
.hr-hud-tip--inline{position:static;transform:none;width:auto;max-width:none;margin:8px 12px;box-shadow:none}
.hr-hud[hidden],.hr-hud-tip[hidden],.hr-hud-banner[hidden]{display:none}
.hr-hud-tip__text{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-width:0}
.hr-hud-tip__close{position:relative;flex:none;display:flex;align-items:center;justify-content:center;width:36px;height:36px;padding:0;border:0;border-radius:50%;background:none;color:inherit;cursor:pointer}
.hr-hud-tip__close svg{width:16px;height:16px}
.hr-hud-banner{position:absolute;left:50%;top:34%;z-index:16;transform:translate(-50%,-50%);padding:10px 22px;border-radius:999px;border:1px solid var(--chat-border,#333);background:color-mix(in srgb,var(--chat-bg,#17181a) 82%,transparent);color:var(--chat-text,#fff);font-size:20px;font-weight:700;text-align:center;pointer-events:none;animation:hr-hud-banner var(--hr-hud-banner-ms,1200ms) ease forwards}
.hr-hud-banner__sub{display:block;margin-top:2px;font-size:14px;font-weight:400;color:var(--chat-text-muted,#c5c5c5)}
@keyframes hr-hud-banner{0%{opacity:0;transform:translate(-50%,-40%)}15%{opacity:1;transform:translate(-50%,-50%)}75%{opacity:1}100%{opacity:0}}
@media (prefers-reduced-motion:reduce){.hr-hud-banner{animation:hr-hud-banner-still var(--hr-hud-banner-ms,1200ms) step-end forwards}@keyframes hr-hud-banner-still{0%{opacity:1}100%{opacity:0}}}
.hr-hud-layer{position:absolute;inset:0;z-index:30;display:flex;align-items:flex-end;justify-content:center;background:color-mix(in srgb,var(--chat-modal-bg,#17181a) 60%,transparent)}
.hr-hud-layer[hidden]{display:none}
.hr-hud-drawer{display:flex;flex-direction:column;box-sizing:border-box;font-family:var(--hr-hud-font,inherit);width:100%;max-height:90%;border-radius:24px 24px 0 0;background:var(--chat-modal-bg,#17181a);color:var(--chat-modal-text,#fff);box-shadow:0 -8px 32px rgba(0,0,0,.28)}
@container (min-width:600px){.hr-hud-layer{align-items:center}.hr-hud-drawer{width:520px;max-height:85%;border-radius:16px}}
.hr-hud-drawer__head{display:flex;align-items:flex-start;gap:8px;padding:16px 8px 8px 16px}
.hr-hud-drawer__titles{flex:1;min-width:0}
.hr-hud-drawer__title{margin:0;font-size:18px;font-weight:600;outline:none}
.hr-hud-drawer__sub{margin:4px 0 0;font-size:14px;color:var(--chat-modal-text-muted,var(--chat-text-muted,#c5c5c5))}
.hr-hud-drawer__body{flex:1;min-height:0;overflow:auto;padding:0 16px 8px}
.hr-hud-drawer__foot{padding:12px 16px calc(12px + env(safe-area-inset-bottom,0px));border-top:1px solid var(--chat-border,#333)}
.hr-hud-toggle{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-height:48px;margin:4px 0 8px;padding:0 12px;box-sizing:border-box;border:1px solid var(--chat-border,#333);border-radius:12px;background:var(--chat-modal-surface,#2c2e32);color:inherit;font:inherit;font-size:14px;text-align:start;cursor:pointer}
.hr-hud-toggle__track{position:relative;flex:none;width:44px;height:26px;border-radius:999px;background:color-mix(in srgb,var(--chat-modal-text,#fff) 38%,transparent)}
.hr-hud-toggle__track::after{content:'';position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:var(--chat-modal-bg,#17181a);transition:transform .15s}
.hr-hud-toggle[aria-checked="true"] .hr-hud-toggle__track{background:var(--hr-hud-accent,var(--chat-modal-accent,var(--chat-accent,#ff6d97)))}
.hr-hud-toggle[aria-checked="true"] .hr-hud-toggle__track::after{transform:translateX(18px)}
.hr-hud-item{padding:12px 0;border-top:1px solid var(--chat-border,#333)}
.hr-hud-item:first-of-type{border-top:0}
.hr-hud-item__name{margin:0;font-size:15px;font-weight:700}
.hr-hud-item__id{display:block;margin-top:2px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:var(--chat-modal-text-muted,var(--chat-text-muted,#c5c5c5));overflow-wrap:anywhere}
.hr-hud-item__role{margin:6px 0 8px;font-size:14px;line-height:1.45}
.hr-hud-item__actions{display:flex;flex-wrap:wrap;align-items:center;gap:12px}
.hr-hud-item__copy{position:relative;min-height:36px;padding:0 14px;border-radius:999px;border:1px solid var(--chat-modal-btn-border,var(--chat-border,#333));background:var(--chat-modal-surface,var(--chat-surface,#2c2e32));color:var(--chat-modal-text,#fff);font:inherit;font-size:14px;font-weight:600;cursor:pointer}
.hr-hud-item__copy::before{content:'';position:absolute;inset:-4px 0}
.hr-hud-link{display:inline-flex;align-items:center;min-height:44px;color:var(--hr-hud-accent,var(--chat-modal-accent,var(--chat-accent,#ff6d97)));font-size:14px;font-weight:600;text-decoration:none}
.hr-hud-link:hover{text-decoration:underline}
.hr-hud-item__fail{display:flex;flex-direction:column;gap:6px;margin-top:8px;font-size:13px}
.hr-hud-item__fail[hidden]{display:none}
.hr-hud-item__fail p{display:flex;align-items:center;gap:6px;margin:0}
.hr-hud-item__fail p::before{content:'';flex:none;width:8px;height:8px;border-radius:50%;background:var(--chat-danger,#e5484d)}
.hr-hud-item__fail input{box-sizing:border-box;width:100%;min-height:36px;padding:0 10px;border-radius:8px;border:1px solid var(--chat-border,#333);background:var(--chat-modal-surface,#2c2e32);color:inherit;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px}
.hr-hud-drawer__close{position:relative;flex:none;display:flex;align-items:center;justify-content:center;width:36px;height:36px;padding:0;border:0;border-radius:50%;background:none;color:inherit;cursor:pointer}
.hr-hud-drawer__close svg{width:18px;height:18px}
.hr-hud:lang(ja) .hr-hud__title,.hr-hud-drawer:lang(ja) p,.hr-hud-tip:lang(ja) .hr-hud-tip__text{word-break:auto-phrase;line-break:strict}
.hr-hud:lang(ko) .hr-hud__title,.hr-hud-drawer:lang(ko) p,.hr-hud-tip:lang(ko) .hr-hud-tip__text{word-break:keep-all}
}`;

const svg = (path, box = 18) => `<svg viewBox="0 0 ${box} ${box}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
const ICON = {
  gear: svg('<path d="M7.6 1.9h2.8l.4 2a5.2 5.2 0 0 1 1.5.9l1.9-.7 1.4 2.4-1.5 1.3a5.2 5.2 0 0 1 0 1.8l1.5 1.3-1.4 2.4-1.9-.7a5.2 5.2 0 0 1-1.5.9l-.4 2H7.6l-.4-2a5.2 5.2 0 0 1-1.5-.9l-1.9.7-1.4-2.4 1.5-1.3a5.2 5.2 0 0 1 0-1.8L2.4 6.5l1.4-2.4 1.9.7a5.2 5.2 0 0 1 1.5-.9z"/><circle cx="9" cy="9" r="2.3"/>'),
  sound: svg('<path d="M3 7v4h3l4 3V4L6 7H3z"/><path d="M12.5 6.5a3.5 3.5 0 0 1 0 5"/>'),
  muted: svg('<path d="M3 7v4h3l4 3V4L6 7H3z"/><path d="M12.5 7l3.5 4M16 7l-3.5 4"/>'),
  blocks: svg('<rect x="2.5" y="2.5" width="5.5" height="5.5" rx="1.2"/><rect x="10" y="2.5" width="5.5" height="5.5" rx="1.2"/><rect x="2.5" y="10" width="5.5" height="5.5" rx="1.2"/><rect x="10" y="10" width="5.5" height="5.5" rx="1.2"/>'),
  close: svg('<path d="M4.5 4.5l9 9M13.5 4.5l-9 9"/>'),
};

function injectCss(doc) {
  if (doc.getElementById(CSS_ID)) return;
  const style = doc.createElement('style');
  style.id = CSS_ID;
  style.textContent = CSS;
  doc.head.appendChild(style);
}

/**
 * @param {{ container: HTMLElement, barrier?: { closeButton(o?: object): HTMLElement }, title: string,
 *   components: Array<{ id: string, name: string, role: string, installCmd?: string }>,
 *   field?: HTMLElement, settingsAction?: { onClick: () => void, label?: string },
 *   audio?: { muted: boolean, onToggle: (muted: boolean) => void },
 *   drawerToggle?: { label: string, checked: boolean, onChange: (on: boolean) => void },
 *   header?: boolean, buttons?: { settings?: boolean, sound?: boolean, components?: boolean },
 *   icons?: { settings?: string|Element, sound?: string|Element, muted?: string|Element, components?: string|Element },
 *   sdk?: object, locale?: string, copy?: Record<string, string>, hostname?: string }} options
 */
export function createGameHud(options) {
  const { container, title = '', components = [] } = options || {};
  if (!container) throw new TypeError('createGameHud needs a container');
  const doc = container.ownerDocument;
  injectCss(doc);
  const lang = hudLocale(options.locale ?? options.sdk?.user?.get?.()?.locale);
  const t = { ...HUD_TEXT[lang], ...(options.copy || {}) };
  const hostname = options.hostname ?? doc.defaultView?.location?.hostname ?? '';
  const timers = new Set();
  const later = (fn, ms) => {
    const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
    timers.add(id);
    return id;
  };
  const clear = (id) => { if (id) { clearTimeout(id); timers.delete(id); } };
  const el = (tag, cls, text) => {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const button = (cls, label, onClick) => {
    const b = el('button', cls);
    b.type = 'button';
    if (label) b.setAttribute('aria-label', label);
    b.addEventListener('click', onClick);
    return b;
  };

  container.classList.add('hr-hud-root');
  container.lang = container.lang || lang;
  const icons = options.icons || {};
  const setIcon = (btn, name, fallback) => {
    const src = iconSource(icons[name], fallback);
    if (src.node) btn.replaceChildren(src.node.cloneNode(true));
    else btn.innerHTML = src.html;
  };
  const shown = headerButtons(options);
  // header: false leaves the header out; the card places the barrier's back button and
  // calls openComponentsDrawer() from its own controls.
  const showHeader = options.header !== false;
  const bar = el('header', 'hr-hud');
  bar.lang = lang;
  const back = options.header === false ? null : options.barrier?.closeButton?.({ className: 'hr-hud__back' });
  const heading = el('h1', 'hr-hud__title');
  const titleText = doc.createTextNode(title);
  const phase = el('span', 'hr-hud__phase');
  phase.hidden = true;
  heading.append(titleText, phase);
  if (back) bar.append(back);
  bar.append(heading);

  if (shown.includes('settings')) {
    const gear = button('hr-hud__btn hr-hud__btn--icon', options.settingsAction.label || t.controlsAria, () => options.settingsAction.onClick());
    gear.title = options.settingsAction.label || t.controls;
    setIcon(gear, 'settings', ICON.gear);
    bar.append(gear);
  }
  let soundBtn = null;
  let muted = !!options.audio?.muted;
  if (shown.includes('sound')) {
    soundBtn = button('hr-hud__btn hr-hud__btn--icon', '', () => {
      muted = !muted;
      paintSound();
      options.audio.onToggle?.(muted);
    });
    bar.append(soundBtn);
    paintSound();
  }
  function paintSound() {
    setIcon(soundBtn, muted ? 'muted' : 'sound', muted ? ICON.muted : ICON.sound);
    soundBtn.setAttribute('aria-pressed', String(muted));
    const label = muted ? t.unmute : t.mute;
    soundBtn.setAttribute('aria-label', label);
    soundBtn.title = label;
  }
  if (shown.includes('components')) {
    const partsBtn = button('hr-hud__btn', t.componentsAria, () => openComponentsDrawer());
    setIcon(partsBtn, 'components', ICON.blocks);
    partsBtn.append(el('span', '', t.components));
    bar.append(partsBtn);
  }

  const statusSlot = el('div', 'hr-hud-status');
  if (showHeader) container.prepend(bar, statusSlot);
  else container.prepend(statusSlot);

  // Tip and banner live in the play field, under the readouts the card draws there.
  const field = options.field || container;
  field.classList.add('hr-hud-field');
  const tip = el('div', 'hr-hud-tip');
  tip.lang = lang; // the tip may be placed in a host outside the container
  tip.setAttribute('role', 'status');
  tip.hidden = true;
  const tipText = el('span', 'hr-hud-tip__text');
  const tipClose = button('hr-hud-tip__close', t.dismissTip, () => hideTip());
  tipClose.innerHTML = ICON.close;
  tip.append(tipText, tipClose);
  let tipTimer = null, tipHover = false, tipOptions = {};
  tip.addEventListener('pointerenter', () => { tipHover = true; });
  tip.addEventListener('pointerleave', () => { tipHover = false; armTip(); });
  tip.addEventListener('focusin', () => { tipHover = true; });
  tip.addEventListener('focusout', () => { tipHover = false; armTip(); });
  function armTip() {
    clear(tipTimer);
    tipTimer = null;
    const ms = tipOptions.autoHideMs ?? 5000;
    if (!tip.hidden && ms > 0) tipTimer = later(() => (tipHover ? armTip() : hideTip()), ms);
  }
  const banner = el('div', 'hr-hud-banner');
  banner.hidden = true;
  banner.setAttribute('aria-live', 'polite');
  let bannerTimer = null;
  field.append(tip, banner);

  /** One short tip. { inline: true } places it in the flow (a lobby list) instead of over the field. */
  function showTip(text, opts = {}) {
    tipOptions = opts;
    tip.classList.toggle('hr-hud-tip--inline', !!opts.inline);
    if (opts.inline && opts.host) opts.host.prepend(tip);
    else if (tip.parentNode !== field) field.append(tip);
    tipText.textContent = text;
    tip.hidden = false;
    armTip();
  }
  function hideTip() {
    clear(tipTimer);
    tipTimer = null;
    tip.hidden = true;
  }
  /** The player's first action closes a tip shown with { dismissOnAction: true }. */
  function playerActed() {
    if (!tip.hidden && tipOptions.dismissOnAction !== false) hideTip();
  }
  function showBanner(text, subtitle, durationMs = 1200) {
    clear(bannerTimer);
    banner.replaceChildren(text);
    if (subtitle) banner.append(el('span', 'hr-hud-banner__sub', subtitle));
    banner.style.setProperty('--hr-hud-banner-ms', durationMs + 'ms');
    banner.hidden = true;
    void banner.offsetWidth; // restart the animation
    banner.hidden = false;
    bannerTimer = later(() => { banner.hidden = true; }, durationMs);
  }

  // ---- components drawer
  const layer = el('div', 'hr-hud-layer');
  layer.hidden = true;
  container.append(layer);
  let returnFocus = null;
  let inerted = [];
  const onKey = (e) => {
    if (e.key === 'Escape' && !layer.hidden) {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeComponentsDrawer();
    }
  };
  layer.addEventListener('click', (e) => { if (e.target === layer) closeComponentsDrawer(); });
  // Window capture runs before the document and before input components listening there,
  // so Esc closes the drawer and nothing else.
  const win = doc.defaultView;
  win.addEventListener('keydown', onKey, true);

  function renderDrawer() {
    const panel = el('div', 'hr-hud-drawer');
    panel.lang = lang;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    const head = el('div', 'hr-hud-drawer__head');
    const titles = el('div', 'hr-hud-drawer__titles');
    const h = el('h2', 'hr-hud-drawer__title', t.drawerTitle);
    h.id = 'hr-hud-drawer-title';
    h.tabIndex = -1;
    panel.setAttribute('aria-labelledby', h.id);
    titles.append(h, el('p', 'hr-hud-drawer__sub', t.drawerSubtitle));
    const x = button('hr-hud-drawer__close', t.close, () => closeComponentsDrawer());
    x.innerHTML = ICON.close;
    head.append(titles, x);
    const body = el('div', 'hr-hud-drawer__body');
    if (options.drawerToggle) {
      const tg = options.drawerToggle;
      const row = button('hr-hud-toggle', '', () => {
        tg.checked = !tg.checked;
        row.setAttribute('aria-checked', String(tg.checked));
        tg.onChange?.(tg.checked);
      });
      row.removeAttribute('aria-label');
      row.setAttribute('role', 'switch');
      row.setAttribute('aria-checked', String(!!tg.checked));
      row.append(el('span', '', tg.label), el('span', 'hr-hud-toggle__track'));
      body.append(row);
    }
    for (const item of drawerItems(components, { hostname, locale: lang })) body.append(itemRow(item));
    const foot = el('div', 'hr-hud-drawer__foot');
    const guide = el('a', 'hr-hud-link', t.guideLink + ' ↗');
    guide.href = guideUrl({ hostname, locale: lang });
    guide.target = '_blank';
    guide.rel = 'noopener noreferrer';
    foot.append(guide);
    panel.append(head, body, foot);
    return { panel, heading: h };
  }
  function itemRow(item) {
    const row = el('section', 'hr-hud-item');
    const name = el('p', 'hr-hud-item__name', item.name);
    const id = el('span', 'hr-hud-item__id', item.id);
    id.lang = 'en';
    name.append(id);
    const actions = el('div', 'hr-hud-item__actions');
    const copy = el('button', 'hr-hud-item__copy', t.copy);
    copy.type = 'button';
    copy.setAttribute('aria-live', 'polite');
    const fail = el('div', 'hr-hud-item__fail');
    fail.hidden = true;
    let reset = null;
    copy.addEventListener('click', async () => {
      if (await copyText(item.command, doc.defaultView?.navigator?.clipboard)) {
        fail.hidden = true;
        copy.textContent = '✓ ' + t.copied;
        clear(reset);
        reset = later(() => { copy.textContent = t.copy; }, 2000);
        return;
      }
      const input = el('input');
      input.readOnly = true;
      input.value = item.command;
      input.lang = 'en';
      input.addEventListener('focus', () => input.select());
      input.addEventListener('click', () => input.select());
      fail.replaceChildren(el('p', '', t.copyFail), input);
      fail.hidden = false;
      input.focus();
    });
    const link = el('a', 'hr-hud-link', t.viewComponent + ' ↗');
    link.href = item.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    actions.append(copy, link);
    row.append(name, el('p', 'hr-hud-item__role', item.role), actions, fail);
    return row;
  }
  function openComponentsDrawer() {
    if (!layer.hidden) return;
    returnFocus = doc.activeElement;
    const { panel, heading: h } = renderDrawer();
    layer.replaceChildren(panel);
    layer.hidden = false;
    // Everything behind the drawer leaves the tab order and the accessibility tree.
    inerted = [...container.children].filter((n) => n !== layer && !n.inert);
    for (const n of inerted) n.inert = true;
    h.focus();
  }
  function closeComponentsDrawer() {
    if (layer.hidden) return;
    layer.hidden = true;
    layer.replaceChildren();
    for (const n of inerted) n.inert = false;
    inerted = [];
    if (returnFocus?.isConnected) returnFocus.focus();
    returnFocus = null;
  }

  return Object.freeze({
    statusSlot,
    setTitle(text) { titleText.textContent = text; },
    setPhase(text) {
      phase.textContent = text ? '· ' + text : '';
      phase.hidden = !text;
    },
    setMuted(on) { if (soundBtn) { muted = !!on; paintSound(); } },
    showBanner,
    showTip,
    hideTip,
    playerActed,
    openComponentsDrawer,
    closeComponentsDrawer,
    get drawerOpen() { return !layer.hidden; },
    destroy() {
      closeComponentsDrawer();
      for (const id of timers) clearTimeout(id);
      timers.clear();
      win.removeEventListener('keydown', onKey, true);
      bar.remove();
      statusSlot.remove();
      tip.remove();
      banner.remove();
      layer.remove();
      container.classList.remove('hr-hud-root');
      field.classList.remove('hr-hud-field');
    },
  });
}
