// community/dlc-manager: the card author's own DLC, listed and switched inside the game.
// core.mjs holds the state and the switch; render() draws them into a container of the card's.

import { createDlcCore, failureKey } from './core.mjs';
import { DLC_TEXT, dlcLocale } from './copy.mjs';
import { DLC_CSS } from './style.mjs';

export { createDlcCore, failureKey, DLC_TEXT, dlcLocale };

const CSS_ID = 'hr-comp-dlc-manager-css';
const CLOSE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const LOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
const fill = (template, name) => template.replaceAll('{name}', () => name);
const ASK_AGAIN = new Set(['network']);

/** What a finished switch means for the player, one sentence each. */
export function noticeLines(notice, text) {
  if (notice.kind === 'failed') return [fill(text.failed[notice.key] ?? text.failed.other, notice.name || text.confirmName)];
  if (notice.scope === 'new') return [notice.on ? text.newOn : text.newOff, notice.costs && text.costsNow].filter(Boolean);
  return [
    text.chat,
    notice.lore && (notice.on ? text.loreOn : text.loreOff),
    // A switch inside a chat changes that chat alone, and openings belong to new ones.
    notice.opening && text.opening,
    notice.costs && text.costsNow,
  ].filter(Boolean);
}

const joined = (lines, locale) => lines.filter(Boolean).join(/^(zh|ja)/.test(locale) ? '' : ' ');

/** The line under the heading: what a switch changes, and whether the page reloads. */
export function leadLine({ canChange, scope, items }, text, locale) {
  if (!canChange) return text.readOnly;
  const reloading = items.filter((item) => item.reloads).length;
  return joined([scope === 'chat' ? text.scopeChat : text.scopeNew,
    reloading && (reloading === items.length ? text.reloadsAll : text.reloadsSome)], locale);
}

/** The words under a DLC's name: its state, then what there is to know before pressing. */
export function stateLine(item, busy, text) {
  if (busy?.id === item.id) return { state: busy.reloading ? text.reloading : text.saving, more: '' };
  const state = { on: text.on, off: text.off, at_start: text.atStart, reload: text.needsReload }[item.state];
  return { state, more: item.locked === 'default' ? text.byDefault : !item.costs ? '' : item.on ? text.costsOn : text.costsOff };
}

/**
 * @param {Parameters<typeof createDlcCore>[0] & { locale?: string, copy?: object }} options
 */
export function createDlcManager(options = {}) {
  const core = createDlcCore(options);
  const locale = dlcLocale(options.locale ?? options.sdk?.locale ?? globalThis.document?.documentElement?.lang);
  const base = DLC_TEXT[locale];
  const text = { ...base, ...options.copy, failed: { ...base.failed, ...options.copy?.failed } };

  /** Draws the list into `container`; returns the function that takes it away. */
  function render(container, { heading = true } = {}) {
    const doc = container.ownerDocument;
    if (!doc.getElementById(CSS_ID)) {
      const style = doc.createElement('style');
      style.id = CSS_ID;
      style.textContent = DLC_CSS;
      doc.head.append(style);
    }
    const el = (tag, className, content) => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (content !== undefined) node.textContent = content;
      return node;
    };
    const button = (className, label, onclick) => {
      const node = el('button', className, label);
      node.type = 'button';
      node.onclick = onclick;
      return node;
    };
    const root = el('section', 'hr-dlc');
    root.lang = locale;
    root.tabIndex = -1;
    root.setAttribute('aria-label', text.title);
    const title = el('h2', 'hr-dlc-title', text.title);
    title.hidden = !heading;
    const lead = el('p', 'hr-dlc-lead');
    // Read out, not shown: it stays in place and only its words change.
    const spoken = el('p', 'hr-dlc-spoken');
    spoken.setAttribute('role', 'status');
    const top = el('div'), body = el('div');
    root.append(title, lead, spoken, top, body);
    const changedLine = (note) => (note.kind === 'changed' ? fill(note.on ? text.changedOn : text.changedOff, note.name || text.confirmName) : '');
    function speech({ busy, notice: note, items }) {
      if (busy) return `${items.find((item) => item.id === busy.id)?.name || text.confirmName} ${busy.reloading ? text.reloading : text.saving}`;
      return note ? [changedLine(note), joined(noticeLines(note, text), locale)].filter(Boolean).join(' ') : '';
    }

    function notice(note) {
      if (!note) return [];
      const box = el('div', 'hr-dlc-notice'), words = el('div');
      box.dataset.kind = note.kind;
      box.dataset.about = note.id;
      if (note.kind === 'changed') words.append(el('b', '', changedLine(note)));
      words.append(el('p', '', joined(noticeLines(note, text), locale)));
      if (ASK_AGAIN.has(note.key)) words.append(button('hr-dlc-btn', text.retry, () => { void core.load(); }));
      const close = button('hr-dlc-close', undefined, () => core.dismiss());
      close.innerHTML = CLOSE;
      close.setAttribute('aria-label', text.dismiss);
      box.append(words, close);
      return [box];
    }

    function cover(item) {
      const box = el('div', 'hr-dlc-cover');
      box.setAttribute('aria-hidden', 'true');
      const stand = () => { if (item.confirm) box.innerHTML = LOCK; else box.textContent = [...item.name][0] ?? ''; };
      if (!item.coverUrl) { stand(); return box; }
      const img = el('img');
      img.alt = '';
      img.decoding = 'async';
      img.onerror = stand;
      img.src = item.coverUrl;
      box.append(img);
      return box;
    }

    function row(item, busy) {
      const node = el('li', 'hr-dlc-row'), words = el('div');
      node.dataset.id = item.id;
      node.dataset.on = String(item.on);
      const name = item.name || text.confirmName, summary = item.confirm ? text.confirmBody : item.summary;
      const line = stateLine(item, busy, text), state = el('p', 'hr-dlc-state');
      state.append(el('b', '', line.state), line.more ? `${/^(zh|ja)/.test(locale) ? '・' : ' · '}${line.more}` : '');
      words.append(el('div', 'hr-dlc-name', name));
      if (summary) words.append(el('p', 'hr-dlc-summary', summary));
      words.append(state);
      node.append(cover(item), words);
      if (item.locked) return node;
      if (item.state === 'reload' && !busy) {
        const again = button('hr-dlc-btn', text.reload, () => { void core.set(item.id, item.on); });
        again.setAttribute('aria-label', `${text.reload} ${name}`);
        node.append(again);
        return node;
      }
      const toggle = button('hr-dlc-switch', undefined, () => { void core.set(item.id, !item.on); });
      toggle.append(el('i'));
      toggle.setAttribute('role', 'switch');
      toggle.setAttribute('aria-checked', String(item.on));
      toggle.setAttribute('aria-label', name);
      if (busy) toggle.setAttribute('aria-disabled', 'true');
      node.append(toggle);
      return node;
    }

    function blank(heading, words, action) {
      const box = el('div', 'hr-dlc-blank');
      if (heading) box.append(el('b', '', heading));
      if (words) box.append(el('p', '', words));
      if (action) box.append(action);
      return box;
    }

    let shown = null, open = false;
    function draw(state) {
      const from = root.contains(doc.activeElement) ? doc.activeElement : null;
      const about = from?.closest('[data-id]')?.dataset.id ?? from?.closest('[data-about]')?.dataset.about;
      const listed = state.phase === 'ready' && state.items.length > 0;
      lead.hidden = !listed;
      if (listed) lead.textContent = leadLine(state, text, locale);
      if (state.notice !== shown) { shown = state.notice; top.replaceChildren(...notice(shown)); }
      if (open) spoken.textContent = speech(state);
      if (listed) {
        const list = el('ul', 'hr-dlc-list');
        list.append(...state.items.map((item) => row(item, state.busy)));
        body.replaceChildren(list);
      } else if (state.phase === 'ready') body.replaceChildren(blank('', text.empty));
      else if (state.phase === 'unsupported') body.replaceChildren(blank(text.unsupportedTitle, text.unsupported, button('hr-dlc-btn', text.retry, () => { void core.load(); })));
      else if (state.phase === 'error') body.replaceChildren(blank(text.error, '', button('hr-dlc-btn', text.retry, () => { void core.load(); })));
      else body.replaceChildren(blank('', text.loading));
      // Drawing again took the focused button away: its DLC has the focus next, or the list itself.
      if (from && !root.contains(doc.activeElement)) {
        const next = [...body.querySelectorAll('[data-id]')].find((node) => node.dataset.id === about)?.querySelector('button');
        (next ?? root).focus({ preventScroll: true });
      }
    }
    const stop = core.subscribe(draw);
    draw(core.getState());
    container.append(root);
    // A result that was there before the list was drawn is read out only if it arrives after it.
    const speak = setTimeout(() => { open = true; spoken.textContent = speech(core.getState()); }, 150);
    void core.load();
    return () => { clearTimeout(speak); stop(); root.remove(); };
  }

  return Object.freeze({ ...core, render, locale, text: Object.freeze(text) });
}
