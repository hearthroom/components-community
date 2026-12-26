import { createRoomUiCore } from './core.mjs';
import { ROOM_TEXT, roomLocale, fill } from './copy.mjs';
import { CSS } from './style.mjs';

export { createRoomUiCore, SOFT_MS, SLOW_MS } from './core.mjs';

const ICONS = {
  back: 'M15 5l-7 7 7 7',
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5a6 6 0 0 1 3.5 5.5',
  plus: 'M12 5v14M5 12h14',
  crown: 'M4 18h16M4 15l-1-8 5 4 4-6 4 6 5-4-1 8z',
  go: 'M9 5l7 7-7 7',
  close: 'M6 6l12 12M18 6L6 18',
  tick: 'M5 12.5l4.5 4.5L19 7.5',
};

/** Why a room is over, for the ends the player did not choose. */
const ENDS = { ended: 'endHost', removed: 'endRemoved', expired: 'endOver' };

/**
 * The screens around a multiplayer game: the two opening buttons, the lobby, the connection strip,
 * the waiting bar and "while you were away". Names come from other players, so every word goes in
 * as text, never as markup.
 */
export function createRoomUi({ locale, copy, ...options }) {
  const { sdk, seats } = options;
  const core = createRoomUiCore(options);
  const lang = roomLocale(locale ?? sdk.user?.get?.()?.locale);
  const text = { ...ROOM_TEXT[lang], ...copy };
  const say = (key, values) => fill(text[key], values);
  const unmounts = new Set();
  let make = null;

  function makeDom(doc) {
    const h = (tag, props = {}, ...children) => {
      const el = doc.createElement(tag);
      for (const [k, v] of Object.entries(props)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'on') el.addEventListener('click', v);
        else if (k === 'style') for (const [name, value] of Object.entries(v)) el.style.setProperty(name, value);
        else el.setAttribute(k, v === true ? '' : v);
      }
      el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
      return el;
    };
    // The only markup in this file, and it holds nothing but the constants above.
    const icon = (name) => {
      const box = doc.createElement('template');
      box.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
      return box.content.firstChild;
    };
    const face = ({ name, avatarUrl }) => {
      const letter = [...name.trim()][0] ?? '';
      if (!avatarUrl) return h('span', { class: 'hr-room-face', 'aria-hidden': 'true' }, letter);
      const img = h('img', { src: avatarUrl, alt: '' });
      img.addEventListener('error', () => img.replaceWith(letter));
      return h('span', { class: 'hr-room-face', 'aria-hidden': 'true' }, img);
    };
    /** `key` names the button across redraws, so that the keyboard focus survives one. */
    const button = (key, label, on, { go = false, disabled = false, lead = null } = {}) =>
      h('button', { type: 'button', class: `hr-room-btn${go ? ' hr-room-btn--go' : ''}`, 'data-key': key, disabled, on }, lead, label);
    return { h, icon, face, button };
  }

  /**
   * Draws one piece into `container` and again whenever `pick(view)` changes. `draw` returns the
   * nodes to show. Pieces with a clock return an `update` for the changes between two redraws.
   */
  function piece(container, className, pick, draw) {
    const doc = container.ownerDocument;
    if (!doc.getElementById('hr-comp-multiplayer-lobby-css')) {
      const style = doc.createElement('style');
      style.id = 'hr-comp-multiplayer-lobby-css';
      style.textContent = CSS;
      doc.head.append(style);
    }
    const root = doc.createElement('div');
    root.className = `hr-room ${className}`;
    root.lang = lang;
    container.append(root);
    const dom = makeDom(doc);
    let last = null;
    const render = (view) => {
      const state = pick(view);
      const now = JSON.stringify(state);
      if (now === last) return;
      last = now;
      const focused = root.contains(doc.activeElement) ? doc.activeElement.closest('[data-key]')?.dataset.key : null;
      draw(root, state, dom);
      if (focused) [...root.querySelectorAll('[data-key]')].find((el) => el.dataset.key === focused)?.focus({ preventScroll: true });
    };
    const off = core.subscribe(render);
    render(core.view());
    const unmount = () => { off(); root.remove(); unmounts.delete(unmount); };
    unmounts.add(unmount);
    return unmount;
  }

  const stripNodes = (strip, { h, icon }) => {
    if (!strip) return [];
    const lead = strip.kind === 'off' ? h('i', { class: 'hr-room-spin' }) : null;
    return [h('div', { class: strip.kind === 'off' ? 'hr-room-off' : null }, lead, say(strip.key, strip))];
  };

  /** One line under the top bar: your own connection is down, or you host now. Empty most of the time. */
  function mountStrip(container) {
    return piece(container, 'hr-room-strip', (v) => v.strip, (root, strip, dom) => {
      root.setAttribute('role', 'status');
      root.replaceChildren(...stripNodes(strip, dom));
    });
  }

  /** The bar above the input while the table waits for someone. The clock is not read aloud each second. */
  function mountHold(container) {
    let shown = null, clock = null, dial = null;
    return piece(container, 'hr-room-hold', (v) => v.hold && { ...v.hold, busy: ['takeOver', 'resume'].includes(v.busy) }, (root, hold, { h, button }) => {
      const shape = hold && JSON.stringify([hold.kind, hold.name, hold.canSkip, hold.busy]);
      if (shape !== shown) {
        shown = shape;
        clock = dial = null;
        if (!hold) { root.replaceChildren(); return; }
        if (['idle', 'paused'].includes(hold.kind)) {
          clock = h('span', hold.kind === 'idle' ? { role: 'timer' } : {});
          root.replaceChildren(h('div', {}, h('p', {}, h('b', { role: 'status' }, text[hold.kind === 'paused' ? 'idleOff' : 'idle']), clock), button('resume', text.goOn, () => core.resume(), { go: true, disabled: hold.busy })));
          clock.textContent = hold.kind === 'paused' ? text[hold.ai ? 'idleFree' : 'idleOn'] : say('idleIn', { n: hold.seconds });
          return;
        }
        clock = h('span', { role: 'timer' });
        dial = hold.kind === 'slow' ? null : h('i', { class: 'hr-room-dial', 'aria-hidden': 'true' });
        root.replaceChildren(h('div', {}, dial,
          h('p', {}, hold.name && h('b', { role: 'status' }, say(hold.kind === 'away' ? 'waitAway' : 'stillWriting', hold)), clock),
          hold.canSkip && button('takeOver', text[hold.ai ? 'letAi' : 'skip'], () => core.takeOver(), { disabled: hold.busy })));
      }
      if (!hold) return;
      if (hold.kind === 'paused') return;
      if (hold.kind === 'idle') { clock.textContent = say('idleIn', { n: hold.seconds }); return; }
      clock.textContent = hold.kind === 'slow' ? '' : say(hold.kind === 'away' ? (hold.ai ? 'awaySeconds' : 'awaySkip') : 'seconds', { n: hold.seconds });
      dial?.style.setProperty('--p', hold.progress.toFixed(3));
    });
  }

  /** The bar that says why the AI does not go on, and what a press does about it. Empty while it can play. */
  function mountAi(container) {
    return piece(container, 'hr-room-ai', (v) => v.ai && { ...v.ai, busy: ['pay', 'askAgain'].includes(v.busy) }, (root, ai, { h, button }) => {
      if (!ai) { root.replaceChildren(); return; }
      const line = ai.error ? text[ai.error]
        : ai.kind === 'pay' ? text.aiPayWho
          : ai.kind === 'failed' && !ai.retry && ai.name ? say('aiFailedWho', { name: ai.name, retry: text.retry }) : null;
      root.replaceChildren(h('div', {},
        h('p', {}, h('b', { role: 'status' }, text[{ pay: 'aiPay', failed: 'aiFailed', off: 'aiOff' }[ai.kind]]), line && h('span', ai.error ? { role: 'alert' } : {}, line)),
        ai.kind === 'pay' && button('pay', text.payMe, core.pay, { disabled: ai.busy }),
        ai.kind === 'failed' && ai.retry && button('askAgain', text.retry, core.askAgain, { disabled: ai.busy })));
    });
  }

  /** For someone who watches: what they are, and the way to a seat. */
  function mountWatch(container) {
    return piece(container, 'hr-room-watch', (v) => v.watch && { ...v.watch, off: Boolean(v.busy) || !v.online }, (root, watch, { h, icon, button }) => {
      if (!watch) { root.replaceChildren(); return; }
      const later = watch.asked !== null && button('later', text.nextSeat, () => core.wantNext(!watch.asked), { disabled: watch.off, lead: watch.asked ? icon('tick') : null });
      later?.setAttribute?.('aria-pressed', String(watch.asked));
      root.replaceChildren(h('div', {}, h('p', {}, text.watchingNow), watch.sit ? button('sit', text.sit, core.sit, { go: true, disabled: watch.off }) : later));
    });
  }

  /**
   * Under the result: another match, or out. `onNext()` runs once this player is in the next room,
   * `onLeave()` once they are out: both are the card's turn to take the result away.
   */
  function mountRematch(container, { onNext = null, onLeave = null } = {}) {
    return piece(container, 'hr-room-again', (v) => v.rematch && { ...v.rematch, busy: v.busy, off: Boolean(v.busy) || !v.online, error: v.error, reason: v.endReason }, (root, again, { h, button }) => {
      if (!again) { root.replaceChildren(); return; }
      const { step } = again, go = async () => { if (await core.next()) onNext?.(); };
      const line = step === 'gone' ? text[ENDS[again.reason] ?? 'endOver']
        : step === 'join' ? text.nextOpen
          : step === 'asked' ? say('nextAsked', { name: again.hostName })
            : again.wanted.length ? say('nextWanted', { names: again.wanted.join(text.listJoin) }) : null;
      root.replaceChildren(h('div', {},
        again.error ? h('p', { class: 'hr-room-error', role: 'alert' }, text[again.error]) : h('p', { role: 'status' }, line),
        h('div', { class: 'hr-room-actions' },
          button('leave', text.leaveRoom, async () => { if (!sdk.room.info() || await core.leave()) onLeave?.(); }, { disabled: again.busy === 'leave', go: step === 'gone' }),
          step === 'ask' && button('ask', text.nextAsk, () => core.wantNext(true), { go: true, disabled: again.off }),
          ['open', 'join'].includes(step) && button('next', text[step === 'open' ? 'nextNew' : 'nextJoin'], go, { go: true, disabled: again.off }))));
    });
  }

  /** What AI did for this player. `describe(step)` returns `{ label, text }` in the card's words, or null to leave it out. */
  function mountRecap(container, { describe }) {
    return piece(container, 'hr-room-recap', (v) => v.recap, (root, recap, { h, icon }) => {
      const rows = recap ? recap.items.map(describe).filter(Boolean) : [];
      if (!rows.length) { root.replaceChildren(); return; }
      root.replaceChildren(h('section', { 'aria-label': text.recapTitle },
        h('header', {}, h('h2', {}, text.recapTitle), h('button', { type: 'button', 'data-key': 'close', 'aria-label': text.close, on: () => core.closeRecap() }, icon('close'))),
        h('ul', {}, rows.map((r) => h('li', {}, h('b', {}, r.label), r.text))),
        recap.returning && h('p', {}, text.recapReturn)));
    });
  }

  /**
   * Everything before the game: opening, lobby, and the "open in another window" page. It hides
   * itself while the game runs. An invited or reloaded page goes straight into its room.
   */
  function mount(container, { title, intro = '', art = null, seatArt = null, seatName = null, layout = 'grid', roomOptions = {}, onAlone = null, onLeave = null, autoJoin = true, ended = null }) {
    let entering = false, failed = null, sheetOpen = false, sheet = null;
    const enter = async (open) => {
      entering = true; failed = null;
      core.refresh();
      try { await open(); } catch (e) { failed = { ROOM_FULL: 'errFull', NETWORK: 'errNetwork', ROOM_UNAVAILABLE: 'errGone' }[e?.code] ?? 'errOther'; }
      entering = false;
      core.refresh();
    };
    const create = () => enter(() => sdk.room.create({ capacity: options.capacity, spectators: 8, ...roomOptions }));

    make = create;

    const picture = (doc, source) => {
      if (typeof source !== 'string') return source;
      const img = doc.createElement('img');
      img.src = source; img.alt = '';
      return img;
    };

    function startView({ busy, error, why }, { h, button, icon }, doc) {
      return h('div', { class: 'hr-room-view hr-room-start' },
        h('div', { class: 'hr-room-art', 'aria-hidden': 'true' }, art && picture(doc, typeof art === 'function' ? art(doc) : art)),
        h('div', { class: 'hr-room-intro' }, h('h1', {}, title), intro && h('p', {}, intro)),
        h('div', { class: 'hr-room-actions' },
          onAlone && button('alone', text.playAlone, onAlone, { disabled: busy }),
          button('together', text.playTogether, create, { go: true, disabled: busy, lead: icon('people') })),
        error ? h('p', { class: 'hr-room-error', role: 'alert' }, text[error]) : ENDS[why] && h('p', { class: 'hr-room-ended', role: 'status' }, text[ENDS[why]]));
    }

    function seatNode(s, i, lobby, { h, icon, face }, doc) {
      const pic = seatArt?.(s, doc) ?? null;
      const cls = `hr-room-seat${pic ? ' hr-room-pictured' : ''}${s.dim ? ' hr-room-dim' : ''}${s.kind === 'empty' ? ' hr-room-empty' : ''}`;
      const style = { '--a': `${(i / lobby.seats.length) * 360 - 90 + (lobby.seats.length === 4 ? 45 : 0)}deg` };
      const back = pic && h('span', { class: 'hr-room-pic', 'aria-hidden': 'true' }, picture(doc, pic));
      const who = (name, note, crown) => h('span', { class: 'hr-room-who' }, h('b', {}, name), note && h('small', {}, crown && icon('crown'), note));
      if (s.kind === 'empty') {
        return lobby.canInvite
          ? h('button', { type: 'button', class: cls, style, 'data-key': s.seatId, 'aria-label': text.inviteFriends, on: core.invite }, back, icon('plus'), who(text.invite))
          : h('div', { class: cls, style }, back, who(text.emptySeat));
      }
      if (s.kind === 'ai') {
        const custom = typeof seatName === 'function' ? seatName(s, i) : null;
        const label = (typeof custom === 'string' && custom.trim()) || (typeof s.name === 'string' && s.name.trim()) || text.ai;
        return h('div', { class: cls, style }, back, who(label, null));
      }
      const note = s.offline ? text.offline : s.host ? text.host : s.self ? text.you : null;
      const body = [back, face(s), who(s.name, note, s.host && !s.offline)];
      return s.self
        ? h('div', { class: cls, style }, body)
        : h('button', { type: 'button', class: cls, style, 'data-key': s.seatId, on: () => core.member(s.memberId) }, body);
    }

    function lobbyNode({ lobby, members, strip, busy, error, online }, dom, doc) {
      const { h, icon, button } = dom;
      const row = (key, label, value, on) => (on
        ? h('button', { type: 'button', 'data-key': key, on }, h('span', {}, label), h('span', {}, value), icon('go'))
        : h('div', {}, h('span', {}, label), h('span', {}, value)));
      const setup = [say('playersN', { n: lobby.size }), ...lobby.choices.map((c) => c.text), lobby.aiFill === null ? null : text[lobby.aiFill ? 'aiFill' : 'friendsOnly']].filter(Boolean).join(' · ');
      const off = Boolean(busy) || !online;
      const canSet = lobby.sizes || lobby.fill !== null || lobby.choices.some((c) => c.options);
      const actions = lobby.primary === 'invite'
        ? [button('invite', text.inviteFriends, core.invite, { go: true, disabled: off })]
        : lobby.isHost
          ? [lobby.canInvite && button('invite', text.inviteFriends, core.invite, { go: !lobby.canStart, disabled: off }), button('start', text.start, core.start, { go: !lobby.canInvite || lobby.canStart, disabled: off || !lobby.canStart })]
          : [h('p', { class: 'hr-room-wait' }, say('waitHost', { name: lobby.hostName })),
            lobby.canStand && button('stand', text.watch, core.stand, { disabled: off }),
            lobby.canSit && button('sit', text.sit, core.sit, { go: true, disabled: off })];
      return h('div', { class: 'hr-room-view' },
        h('header', { class: 'hr-room-top' },
          h('button', { type: 'button', 'data-key': 'leave', 'aria-label': text.leave, on: async () => { if (await core.leave()) onLeave?.(); } }, icon('back')),
          h('h2', {}, h('span', {}, title), h('span', {}, text.lobby)),
          h('button', { type: 'button', 'data-key': 'members', 'aria-label': say('membersAria', { n: members }), on: core.members }, icon('people'), String(members))),
        h('div', { class: 'hr-room-strip', role: 'status' }, stripNodes(strip, dom)),
        h('div', { class: 'hr-room-lobby' },
          h('div', { class: `hr-room-table ${layout === 'ring' ? 'hr-room-ring' : `hr-room-grid${lobby.seats.length > 6 ? ' hr-room-many' : ''}`}` }, lobby.seats.map((s, i) => seatNode(s, i, lobby, dom, doc))),
          h('div', { class: 'hr-room-info' },
            h('p', { class: 'hr-room-state', role: 'status' }, say(lobby.status.key, lobby.status)),
            lobby.watching.length > 0 && h('p', { class: 'hr-room-watching' }, say('watching', { names: lobby.watching.join(text.listJoin) })),
            h('div', { class: 'hr-room-rows' },
              row('settings', text.settings, setup, canSet ? () => { sheetOpen = true; core.refresh(); } : null))),
          error && h('p', { class: 'hr-room-error', role: 'alert' }, text[error]),
          h('div', { class: 'hr-room-actions' }, h('i', { class: 'hr-room-more', 'aria-hidden': 'true' }, icon('go')), actions)));
    }

    // When a row of the lobby is under the buttons, an arrow says there is more.
    let sizes = null;
    function markMore(lobby, w) {
      sizes?.disconnect(); sizes = null;
      if (!lobby) return;
      const look = () => lobby.toggleAttribute('data-more', lobby.scrollHeight - lobby.clientHeight - lobby.scrollTop > 28);
      lobby.addEventListener('scroll', look, { passive: true });
      if (w.ResizeObserver) { sizes = new w.ResizeObserver(look); sizes.observe(lobby); }
      look();
    }

    function drawSheet(root, state, { h, icon, button }) {
      const { lobby, busy, online } = state;
      if (!sheetOpen || !lobby?.isHost) { sheet?.close(); return; }
      if (!sheet) {
        sheet = h('dialog', { class: 'hr-room-sheet', 'aria-label': text.settingsTitle });
        sheet.addEventListener('close', () => { sheetOpen = false; sheet.remove(); sheet = null; root.querySelector('[data-key="settings"]')?.focus({ preventScroll: true }); });
        sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
      }
      const off = Boolean(busy) || !online;
      const pickOne = (label, choices) => [h('p', { class: 'hr-room-label' }, label), h('div', { class: 'hr-room-seg', role: 'group', 'aria-label': label },
        choices.map((c) => h('button', { type: 'button', 'data-key': `set-${c.key}`, 'aria-pressed': String(c.on), disabled: c.disabled || off, on: c.pick }, c.label)))];
      sheet.replaceChildren(
        h('header', {}, h('h2', {}, text.settingsTitle), h('button', { type: 'button', 'data-key': 'set-close', 'aria-label': text.close, on: () => sheet.close() }, icon('close'))),
        ...(lobby.sizes ? pickOne(text.players, lobby.sizes.map((s) => ({ key: s.n, label: String(s.n), on: s.on, disabled: s.disabled, pick: () => core.resize(s.n) }))) : []),
        ...lobby.choices.flatMap((c) => (c.options ? pickOne(c.label, c.options.map((o) => ({ key: `${c.key}-${o.value}`, label: o.label, on: o.on, pick: () => core.choose(c.key, o.value) }))) : [])),
        ...(lobby.fill === null ? [] : pickOne(text.emptySeats, [true, false].map((on) => ({ key: on ? 'ai' : 'friends', label: text[on ? 'aiFill' : 'friendsOnly'], on: lobby.fill === on, pick: () => core.fill(on) })))),
        button('set-done', text.done, () => sheet.close(), { go: true }));
      if (!sheet.isConnected) root.append(sheet);
      if (!sheet.open) sheet.showModal();
    }

    const unmount = piece(container, 'hr-room-page', ({ phase, lobby, strip, members, busy, error, online, endReason }) => ({
      phase, lobby, strip, members, busy, error, online: phase === 'none' || online, entering, failed, sheetOpen, reason: endReason ?? ended,
    }), (root, state, dom) => {
      const doc = root.ownerDocument;
      const { h, button } = dom;
      // The container goes too: a full-height one would push the game off the screen.
      root.hidden = container.hidden = state.phase === 'play';
      const scroll = root.querySelector('.hr-room-lobby')?.scrollTop ?? 0;
      const page = state.phase === 'play' ? null
        : state.phase === 'lobby' ? lobbyNode(state, dom, doc)
          : state.phase === 'replaced' ? h('div', { class: 'hr-room-view' }, h('div', { class: 'hr-room-card' }, h('h2', {}, text.replacedTitle), h('p', {}, text.replacedText), button('here', text.useHere, core.useHere, { go: true, disabled: Boolean(state.busy) })))
            : entering && autoJoin && sdk.room.pending() ? h('div', { class: 'hr-room-view' }, h('p', { class: 'hr-room-entering', role: 'status' }, h('i', { class: 'hr-room-spin' }), text.entering))
              : startView({ busy: entering, error: failed ?? state.error, why: entering ? null : state.reason }, dom, doc);
      root.querySelector('.hr-room-view')?.remove();
      if (page) root.prepend(page);
      const lobby = root.querySelector('.hr-room-lobby');
      if (lobby) lobby.scrollTop = scroll;
      markMore(lobby, doc.defaultView);
      drawSheet(root, state, dom);
    });
    if (autoJoin && !sdk.room.info() && sdk.room.pending()) void enter(() => sdk.room.join());
    return () => { markMore(null); unmount(); };
  }

  return Object.freeze({
    ...core,
    locale: lang,
    /** What the "play with friends" button of the opening does, for a button of the card's own. */
    create: async () => { if (!sdk.room.info()) await make?.(); },
    mount,
    mountStrip,
    mountHold,
    mountAi,
    mountRecap,
    mountWatch,
    mountRematch,
    destroy() { for (const un of [...unmounts]) un(); core.destroy(); },
  });
}
