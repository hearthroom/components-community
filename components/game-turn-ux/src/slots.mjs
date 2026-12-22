// The save panel for a game created with { slots: true }: one list of slots, a footer for
// saving and starting over, and a confirmation in place of the footer before anything that
// replaces or deletes a game. renderSlots draws it into a container the card provides.

import { SLOT_TEXT } from './slots-copy.mjs';
import { errorCode } from './errors.mjs';

const fill = (template, data) => template.replace(/\{(\w+)\}/g, (_, name) => String(data[name] ?? ''));

/** When the player should hear that slots are running out: one free slot left, or none. */
export function slotsLow(usage) {
  return Boolean(usage) && usage.freeSlots <= 1;
}

/** A save's display name: its own label, else its turn. */
export function slotName(row, text) {
  return row.label ? String(row.label) : fill(text.turnName, { turn: row.turn ?? 0 });
}

/**
 * The rows the panel shows, in order: the game being played, saves (newest first), other
 * conversations' autosaves, then old-format saves. Pure, so it can be tested without a page.
 * @param {object[]} list game.slots.list()
 * @param {{ text: object, time?: (ms: number) => string }} options
 */
export function slotRows(list, { text, time = (ms) => new Date(ms).toLocaleString() }) {
  const playing = list.find((row) => row.current);
  const here = playing?.conversation ?? null;
  const when = (row) => (Number.isFinite(row.savedAt) ? time(row.savedAt) : '');
  const rows = [];
  if (playing) {
    rows.push({ key: playing.key, kind: 'playing', title: text.autoPlaying,
      meta: fill(text.metaHere, { name: slotName(playing, text), time: when(playing) }), actions: [] });
  }
  const others = list.filter((row) => !row.current && !row.legacy);
  const newest = (a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0);
  const saves = others.filter((row) => !row.newer && !row.conversation).sort(newest);
  const autos = others.filter((row) => row.newer || row.conversation).sort(newest);
  for (const row of saves) {
    // The title already names the save (its label, else its turn), so the line says only
    // where and when it was saved.
    const mine = here && row.origin === here;
    const meta = row.unsettled ? text.waiting : fill(mine ? text.savedHere : text.savedElsewhere, { time: when(row) });
    rows.push({ key: row.key, kind: 'save', title: slotName(row, text), name: slotName(row, text), meta,
      actions: ['load', 'remove'], disabled: Boolean(row.unsettled) });
  }
  for (const row of autos) {
    if (row.newer) {
      rows.push({ key: row.key, kind: 'newer', title: row.label ? String(row.label) : text.auto, name: slotName(row, text),
        meta: text.newer, actions: ['remove'] });
      continue;
    }
    const meta = row.unsettled ? text.waiting : fill(text.metaElsewhere, { name: slotName(row, text), time: when(row) });
    rows.push({ key: row.key, kind: 'auto', title: text.auto, name: text.auto, meta,
      actions: ['load', 'remove'], disabled: Boolean(row.unsettled) });
  }
  const legacy = list.find((row) => row.legacy);
  if (legacy) {
    rows.push({ key: 'legacy', kind: 'legacy', title: text.legacy, n: legacy.keys,
      meta: fill(legacy.keys === 1 ? text.legacyMetaOne : text.legacyMeta, { n: legacy.keys }), actions: ['remove'] });
  }
  return rows;
}

/** The line above the list, or '': no slot to start in, no slot to save to, or slots running out. */
export function slotsNotice(list, usage, text) {
  if (!usage) return '';
  const playing = list.some((row) => row.current);
  if (usage.freeSlots === 0) {
    if (playing) return text.failFull;
    return usage.legacyKeys > 0 && usage.usedKeys === usage.legacyKeys ? text.legacyFull : text.fullNew;
  }
  return slotsLow(usage) ? text.low : '';
}

// A failed panel action: the error table key (for its code) and the panel's own sentence.
// The status line's sentences speak of a turn step not sent, which a save never is.
const FAILURES = Object.freeze({
  BUSY: ['busy', 'failBusy'], not_ready: ['not_ready', 'failNotReady'], slot_busy: ['slot_busy', 'failUnsettled'],
  slots_full: ['slots_full', 'failFull'], slot_unreadable: ['slot_unreadable', 'failUnreadable'],
  slot_invalid: ['slot_unreadable', 'failUnreadable'], slot_conflict: ['slot_conflict', 'failChanged'],
  save_over_budget: ['save_full', 'failTooLarge'], invalid_plan: ['card_error', 'failCard'],
});
const TOO_LARGE = /save value is too large|save quota exceeded/i;
// The stage refuses a new key once the card holds as many as it allows: a slot must go first.
// The website says so in its own words when another page or device filled the store first.
const TOO_MANY = /too many save keys|saves are full/i;

/** { key, sentence } for an error a game.slots call rejected with. */
export function slotFailure(error) {
  const code = typeof error?.code === 'string' ? error.code : '';
  if (code === 'INVALID_ARGS' && TOO_LARGE.test(String(error?.message ?? ''))) return { key: 'save_full', sentence: 'failTooLarge' };
  if (code === 'INVALID_ARGS' && TOO_MANY.test(String(error?.message ?? ''))) return { key: 'slots_full', sentence: 'failFull' };
  // Open for too long to replace what another page may have saved: a reload, then at once.
  if (code === 'not_ready' && error.data?.reload) return { key: 'not_ready', sentence: 'failReload' };
  const [key, sentence] = FAILURES[code] ?? ['save_write', 'failSave'];
  return { key, sentence };
}

export function slotText(lang, copy) {
  return { ...(SLOT_TEXT[lang] ?? SLOT_TEXT.en), ...(copy || {}) };
}

/** When a slot was saved, as short as it can be said: the time today, the day this year. */
export function savedTime(lang, now = () => new Date()) {
  const clock = new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit' });
  const day = new Intl.DateTimeFormat(lang, { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const full = new Intl.DateTimeFormat(lang, { dateStyle: 'medium' });
  return (ms) => {
    const at = new Date(ms), today = now();
    if (at.toDateString() === today.toDateString()) return clock.format(at);
    return at.getFullYear() === today.getFullYear() ? day.format(at) : full.format(at);
  };
}

const TRASH = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';
const CLOSE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

export const SLOTS_CSS = `
.hr-slots{display:flex;flex-direction:column;box-sizing:border-box;width:100%;max-width:560px;max-height:100%;margin-inline:auto;background:var(--chat-surface,#1e1f24);color:var(--chat-text,#fff);font-size:14px;line-height:1.4}
.hr-slots-head{display:flex;align-items:center;gap:8px;padding:8px 8px 8px 16px;border-bottom:1px solid var(--chat-border,#333)}
.hr-slots-head h2{flex:1;margin:0;font-size:17px;font-weight:600}
.hr-slots-body{flex:1 1 auto;min-height:0;overflow:auto;padding:12px 16px;display:flex;flex-direction:column;gap:10px}
.hr-slots-use{display:flex;flex-direction:column;gap:6px;color:var(--chat-text-muted,#c5c5c5);font-size:12px}
.hr-slots-track{height:8px;border-radius:4px;background:var(--chat-border,#333);overflow:hidden}
.hr-slots-track>i{display:block;height:100%;background:var(--chat-accent,#ff6d97)}
.hr-slots-note,.hr-slots-error{margin:0;font-size:13px;color:var(--chat-text,#fff)}
.hr-slots-error{color:var(--chat-danger,#e5484d)}
.hr-slots-error small{display:block;color:var(--chat-text-muted,#c5c5c5)}
.hr-slots-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.hr-slot{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 8px;align-items:center;padding:8px 8px 8px 12px;border:1px solid var(--chat-border,#333);border-radius:14px}
.hr-slot[data-kind="playing"]{border-color:color-mix(in srgb,var(--chat-accent,#ff6d97) 55%,transparent);background:color-mix(in srgb,var(--chat-accent,#ff6d97) 9%,transparent);padding-block:10px}
.hr-slot-title{grid-column:1;font-size:15px;font-weight:600;overflow-wrap:anywhere}
.hr-slot-meta{grid-column:1;color:var(--chat-text-muted,#c5c5c5);font-size:12px;overflow-wrap:anywhere}
.hr-slot-actions{grid-column:2;grid-row:1/span 2;display:flex;gap:8px;align-items:center}
.hr-slots:lang(ja) .hr-slot-meta,.hr-slots:lang(ja) .hr-slots-ask p,.hr-slots:lang(ja) .hr-slots-error{word-break:auto-phrase}
.hr-slots:lang(ko) .hr-slot-meta,.hr-slots:lang(ko) .hr-slots-ask p,.hr-slots:lang(ko) .hr-slots-error{word-break:keep-all}
.hr-slots-empty{margin:0;color:var(--chat-text-muted,#c5c5c5)}
.hr-slots-foot,.hr-slots-ask{display:flex;flex-wrap:wrap;gap:8px;padding:12px 16px;border-top:1px solid var(--chat-border,#333)}
.hr-slots-foot>.hr-turn-btn{flex:1 1 auto}
.hr-slots-ask{flex-direction:column}
.hr-slots-ask b{font-size:16px}
.hr-slots-ask p{margin:0;color:var(--chat-text-muted,#c5c5c5)}
.hr-slots-ask>div{display:flex;flex-wrap:wrap;gap:8px}
.hr-slots-ask>div>.hr-turn-btn{flex:1 1 auto}
.hr-slot-icon{flex:none;display:grid;place-items:center;box-sizing:border-box;width:44px;height:44px;padding:0;border-radius:50%;border:1px solid var(--chat-border,#333);background:var(--chat-bg,#17181a);color:var(--chat-text,#fff);cursor:pointer}
.hr-slot-icon svg{width:16px;height:16px}
.hr-slots button:disabled{opacity:.45;cursor:default}
.hr-slot-icon:focus-visible{outline:2px solid var(--chat-accent,#ff6d97);outline-offset:2px}`;

/**
 * Draws the save panel into container. Returns a remover.
 * @param {HTMLElement} container
 * @param {{ game: object, text: object, lang: string, prefix?: string, errorLabel?: string,
 *   label?: (state: object) => string | undefined, onClose?: () => void }} options
 */
export function drawSlots(container, { game, text, lang, prefix = 'HR', errorLabel = '{code}', label, onClose, report }) {
  const doc = container.ownerDocument;
  const time = savedTime(lang);
  const root = doc.createElement('section');
  root.className = 'hr-slots';
  root.lang = lang;
  root.setAttribute('aria-labelledby', 'hr-slots-title');
  container.append(root);
  let asking = null, failure = null, working = false;
  // What the action was doing when it failed: a full set of slots stops a save and a new game
  // with different sentences, the same ones the notice uses.
  let doing = null;
  // The button that opened the question (row key and action), to take the focus back to.
  let returnTo = null;

  const button = (label, action, secondary, onClick, disabled = false) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = secondary ? 'hr-turn-btn hr-turn-btn--secondary' : 'hr-turn-btn';
    b.dataset.action = action;
    b.textContent = label;
    b.disabled = disabled || working;
    b.addEventListener('click', onClick);
    return b;
  };

  async function act(run) {
    if (working) return;
    working = true; failure = null; asking = null; doing = null; paint();
    try { await run(); } catch (error) { failure = error; } finally { working = false; paint(); }
  }

  // The card may name a save after what is happening in the game (day, chapter); otherwise
  // the list names it by its turn.
  let cannotSave = false;
  const saveFirst = async () => {
    let name;
    try { name = typeof label === 'function' ? label(game.state) : undefined; } catch { name = undefined; }
    doing = 'save';
    try {
      await game.slots.saveAs(undefined, typeof name === 'string' && name.trim() ? { label: name.trim() } : {});
      cannotSave = false;
    } catch (error) {
      cannotSave = error?.code === 'save_unavailable';
      throw error;
    }
  };
  const startNew = () => { doing = 'new'; return game.slots.startNew(); };
  const ops = {
    load: (row) => ({ title: fill(text.askLoad, { name: row.name }), body: text.askLoadBody,
      then: text.saveThenLoad, now: text.loadNow, only: text.load, run: () => game.slots.load(row.key) }),
    newGame: () => ({ title: text.askNew, body: text.askNewBody, then: text.saveThenNew, now: text.newNow, only: text.newGame,
      run: startNew }),
    remove: (row) => (row.kind === 'legacy'
      ? { title: text.askLegacy, body: fill(row.n === 1 ? text.askLegacyBodyOne : text.askLegacyBody, { n: row.n }), danger: true, run: () => game.slots.remove('legacy') }
      : { title: fill(text.askRemove, { name: row.name }), body: text.askRemoveBody, danger: true, run: () => game.slots.remove(row.key) }),
  };

  function paint() {
    // Every paint rebuilds the panel; focus that was inside must not fall to the page, or the
    // card's Esc and the keyboard lose their place.
    const focusInside = root.contains(doc.activeElement);
    let list = [], usage = null;
    try { list = game.slots.list(); usage = game.slots.usage(); } catch { /* host gone */ }
    const rows = slotRows(list, { text, time });
    const playing = rows.some((row) => row.kind === 'playing');
    const free = usage?.freeSlots ?? 0;
    root.replaceChildren();

    const head = doc.createElement('div');
    head.className = 'hr-slots-head';
    const h = doc.createElement('h2');
    h.id = 'hr-slots-title';
    h.textContent = text.title;
    head.append(h);
    if (onClose) {
      const x = doc.createElement('button');
      x.type = 'button';
      x.className = 'hr-turn-close';
      x.dataset.action = 'close';
      x.setAttribute('aria-label', text.close);
      x.innerHTML = CLOSE;
      x.addEventListener('click', () => onClose());
      head.append(x);
    }

    const body = doc.createElement('div');
    body.className = 'hr-slots-body';
    if (usage) {
      const use = doc.createElement('div');
      use.className = 'hr-slots-use';
      const track = doc.createElement('div');
      track.className = 'hr-slots-track';
      const bar = doc.createElement('i');
      bar.style.width = Math.round((usage.usedKeys / usage.totalKeys) * 100) + '%';
      track.append(bar);
      const label = doc.createElement('span');
      label.textContent = fill(text.usage, { used: usage.usedKeys, total: usage.totalKeys });
      use.append(track, label);
      body.append(use);
    }
    const notice = slotsNotice(list, usage, text);
    if (notice) {
      const p = doc.createElement('p');
      p.className = 'hr-slots-note';
      p.textContent = notice;
      body.append(p);
    }
    if (failure) {
      let { key, sentence } = slotFailure(failure);
      if (key === 'not_ready' && game.locked) sentence = 'failReload';
      if (key === 'slots_full' && doing === 'new') {
        sentence = usage && usage.legacyKeys > 0 && usage.usedKeys === usage.legacyKeys ? 'legacyFull' : 'fullNew';
      }
      const p = doc.createElement('p');
      p.className = 'hr-slots-error';
      p.setAttribute('role', 'alert');
      p.textContent = text[sentence];
      body.append(p);
      // The same code, report and copy button as the turn bar, so a player can send it to the author.
      const details = report?.(failure, key, doc);
      if (details) body.append(details);
      else {
        const code = doc.createElement('small');
        code.textContent = errorLabel.replace('{code}', errorCode(key, prefix));
        p.append(code);
      }
    }
    if (!rows.length) {
      const p = doc.createElement('p');
      p.className = 'hr-slots-empty';
      p.textContent = text.empty;
      body.append(p);
    } else {
      const ul = doc.createElement('ul');
      ul.className = 'hr-slots-list';
      for (const row of rows) {
        const li = doc.createElement('li');
        li.className = 'hr-slot';
        li.dataset.key = row.key;
        li.dataset.kind = row.kind;
        li.dataset.key = row.key;
        const title = doc.createElement('span');
        title.className = 'hr-slot-title';
        title.textContent = row.title;
        const meta = doc.createElement('span');
        meta.className = 'hr-slot-meta';
        meta.textContent = row.meta;
        li.append(title, meta);
        if (row.actions.length) {
          const actions = doc.createElement('span');
          actions.className = 'hr-slot-actions';
          if (row.actions.includes('load')) {
            actions.append(button(text.load, 'load', true, () => { returnTo = { key: row.key, action: 'load' }; asking = ops.load(row); paint(); }, row.disabled));
          }
          if (row.actions.includes('remove')) {
            if (row.kind === 'legacy') {
              actions.append(button(text.remove, 'remove', true, () => { returnTo = { key: row.key, action: 'remove' }; asking = ops.remove(row); paint(); }));
            } else {
              const del = doc.createElement('button');
              del.type = 'button';
              del.className = 'hr-slot-icon';
              del.dataset.action = 'remove';
              del.setAttribute('aria-label', text.remove + ' ' + row.name);
              del.innerHTML = TRASH;
              del.disabled = Boolean(row.disabled) || working;
              del.addEventListener('click', () => { returnTo = { key: row.key, action: 'remove' }; asking = ops.remove(row); paint(); });
              actions.append(del);
            }
          }
          li.append(actions);
        }
        ul.append(li);
      }
      body.append(ul);
    }
    root.append(head, body);

    if (asking) {
      const ask = doc.createElement('div');
      ask.className = 'hr-slots-ask';
      ask.setAttribute('role', 'alertdialog');
      ask.setAttribute('aria-labelledby', 'hr-slots-ask-title');
      const b = doc.createElement('b');
      b.id = 'hr-slots-ask-title';
      b.textContent = asking.title;
      const p = doc.createElement('p');
      p.textContent = asking.body;
      const choices = doc.createElement('div');
      const op = asking;
      const stuck = game.locked || cannotSave;
      if (op.danger) {
        choices.append(button(text.remove, 'confirm', false, () => act(op.run)),
          button(text.keep, 'cancel', true, () => { asking = null; paint(); }));
      } else {
        // A game that cannot go on cannot be saved first: what is left is replacing it or not.
        const saveToo = playing && free > 0 && !stuck;
        if (saveToo) choices.append(button(op.then, 'save-then', false, () => act(async () => { await saveFirst(); await op.run(); })));
        choices.append(button(stuck ? op.only : op.now, 'confirm', saveToo, () => act(op.run)),
          button(text.cancel, 'cancel', true, () => { asking = null; paint(); }));
      }
      ask.append(b, p, choices);
      // Esc backs out of the question only; the panel stays open.
      ask.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        asking = null;
        paint();
      });
      root.append(ask);
      // Deleting cannot be undone, nor replacing a game that cannot be saved: the safe choice has the focus.
      (op.danger || stuck ? choices.querySelector('[data-action="cancel"]') : choices.querySelector('button'))?.focus?.();
    } else {
      const foot = doc.createElement('div');
      foot.className = 'hr-slots-foot';
      foot.append(button(text.saveNew, 'save-new', false, () => act(saveFirst), !playing || free === 0 || Boolean(game.locked)),
        button(text.newGame, 'new-game', true, () => {
          if (playing || game.locked) { returnTo = { action: 'new-game' }; asking = ops.newGame(); paint(); } else act(startNew);
        }));
      root.append(foot);
    }
    if (!asking && focusInside && !root.contains(doc.activeElement)) {
      const back = returnTo && (returnTo.key
        ? [...root.querySelectorAll('li')].find((li) => li.dataset.key === returnTo.key)?.querySelector(`[data-action="${returnTo.action}"]`)
        : root.querySelector(`[data-action="${returnTo.action}"]`));
      const target = [back, root.querySelector('[data-action="close"]'), root.querySelector('button')].find((b) => b && !b.disabled);
      target?.focus?.();
    }
    if (!asking) returnTo = null;
  }

  const stops = [game.on('slots:change', () => { if (!working) paint(); }), game.on('state:change', () => { if (!working && !asking) paint(); }),
    // A lock takes saving away, also from a question already asked.
    game.on('turn:needs-attention', () => { if (!working) paint(); })];
  paint();
  return () => { for (const stop of stops) stop?.(); root.remove(); };
}
