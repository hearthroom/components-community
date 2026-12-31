// Playing with friends. This file joins the room (community/multiplayer-seats, multiplayer-turns, multiplayer-lobby and
// room.mjs) to the match page: app.mjs asks it for the match as this player may see it and hands it
// the player's moves. Without rooms on the platform none of it is made, and a match alone runs
// exactly as before.
import { BOARDS, isWolf, levelsFor } from './rules.mjs';
import { beatsOf } from './facts.mjs';
import { createWolfRoom, createModelAiDriver } from './room.mjs';
import { createWolfAdvisor } from './advisor-room.mjs';

/** Everyone gets this long to read their role before the first night runs. */
export const DEAL_MS = 20_000;
/** A page that comes up by itself stays this long before the match turns it. */
export const HOLD_MS = 5000;

/** What the night page shows of this player's night. Nothing is said of the others: no order, no
 * count and no hint of who still has to act. acked: the night whose result was put away. */
export function nightOf(v, acked = 0) {
  if (!v || !['night', 'day'].includes(v.phase)) return null;
  const pack = isWolf(v.role), own = pack ? 'wolves' : v.role;
  const told = pack ? v.table.events.some((e) => e.round === v.day && e.channel === 'wolves' && e.action?.kind === 'attack')
    : v.role === 'seer' && v.secret.checks.some((c) => c.night === v.day);
  const alive = Boolean(v.viewer) && !v.out.includes(v.viewer), reading = told && alive && acked !== v.day;
  // The seer acts last and dawn does not wait, so the answer may stay up past it, but never past a turn.
  if (v.phase === 'day' && !(reading && !pack && !v.myTurn)) return null;
  const step = told ? (reading ? own : null) : v.night?.step ?? null;
  return { step, mine: Boolean(step), over: false, order: null, at: 0, wait: null, slow: false, skip: false };
}

const sign = (e) => JSON.stringify([e.round, e.phase, e.speaker, e.kind, e.text, e.action ?? null]);
/** Line numbers are the viewer's own, and they move when lines are dropped or when the end shows the
 * lines that were secret. Gives the new number of a line, by its place among the public pages. */
export function renumber(was, now) {
  const a = beatsOf(was), b = beatsOf(now);
  const from = b.length ? Math.max(0, a.findIndex((e, i) => b.slice(0, 3).every((x, j) => !a[i + j] || sign(a[i + j]) === sign(x)))) : 0;
  return (seq) => {
    if (typeof seq !== 'number' || !seq) return seq;
    const i = a.findLastIndex((e) => e.seq <= seq);
    return i < 0 ? 0 : b[i - from]?.seq ?? 0;
  };
}

/** What this player's seat has done so far, as far as they may know: `id` stays the same when lines are
 * numbered anew. Whoever did it: the player, AI in their place, or the clock. */
export function ownMoves(v) {
  if (!v?.viewer) return [];
  const seat = (id) => (id ? v.seats.indexOf(id) + 1 : 0), many = {}, out = [];
  const add = (k, d, night, x) => { const key = `${k}${d}`, i = many[key] = (many[key] ?? 0) + 1; out.push({ id: `${key}.${i}`, k, d, night, ...x }); };
  for (const e of v.table.events) if (e.speaker === v.viewer && ['speech', 'vote', 'pick'].includes(e.kind)) add({ speech: 'say', vote: 'vote', pick: 'kill' }[e.kind], e.round, e.phase === 'night', e.kind === 'speech' ? { text: e.text } : { n: seat(e.target) });
  for (const c of v.secret.checks ?? []) if (c.seer === v.viewer) add('check', c.night, true, { n: seat(c.target), wolf: c.wolf });
  // The last seat guarded stays there into the next night, so it is told by the seat and not by the night.
  if (v.secret.lastGuard) out.push({ id: `guard${seat(v.secret.lastGuard)}`, k: 'guard', d: v.day, night: true, n: seat(v.secret.lastGuard) });
  for (const k of ['save', 'poison']) if (v.secret.potions?.[k] === false) out.push({ id: k, k, d: v.day, night: true });
  return out;
}

/** What was done for the player while they were not here: the moves of their seat that came between the
 * last page they had and the one they came back to. memo() and keep(x) hold what this device has seen,
 * so a reload counts too. */
export function createMissed({ memo, keep, now }) {
  let away = true, until = 0, items = [], sent = null;
  const mine = (x) => sent && (x.k === 'say' ? x.text.trim() === sent.text?.trim() : 'n' in x ? x.n === sent.n : x.k === sent.use);
  return {
    items: () => items,
    /** Read: also when the page is still filling in, or the same lines would come up again. */
    clear() { items = []; until = 0; },
    /** A move the player made: it may arrive after the line came back. */
    sent(x) { sent = x; until = 0; },
    see(v, online) {
      if (!v?.viewer || v.phase === 'end') { if (v?.phase === 'end') items = []; return; }
      if (!online) { away = true; return; }
      const run = v.table.runId, was = memo(), all = ownMoves(v), first = was?.run !== run;
      // The page fills in over a moment after the line is back.
      if (away) { away = false; until = first ? 0 : now() + BACK_MS; }
      if (first) items = [];
      else if (now() < until) { const fresh = all.filter((x) => !was.ids.includes(x.id) && !mine(x)); if (fresh.length) items = fresh; return; }
      const ids = all.map((x) => x.id);
      if (first || ids.join() !== was.ids.join()) keep({ run, ids });
    },
  };
}
const BACK_MS = 3000;


/**
 * Resolves the player's currently highlighted choice right before a night/hunter countdown expires,
 * so an already-selected option is submitted instead of falling back to an unintended pass.
 * Returns null if the player has not explicitly selected a valid choice yet.
 */
export function autoChoiceForTimeout(s, ui = {}) {
  if (!s || !Array.isArray(s.seats)) return null;
  const seatOf = (n) => (Number.isInteger(n) && n >= 1 && n <= s.seats.length ? s.seats[n - 1] : null);
  if (s.phase === 'night') {
    const step = s.night?.step;
    if (step === 'witch') {
      const use = ui.potion;
      if (use === 'save') {
        const victim = s.secret?.kill ?? null;
        if (!s.secret?.potions?.save || !victim) return null;
        return { cmd: 'night_choice', args: { use: 'save', target: victim } };
      }
      if (use === 'poison') {
        const target = seatOf(ui.sel);
        if (!s.secret?.potions?.poison || !target) return null;
        return { cmd: 'night_choice', args: { use: 'poison', target } };
      }
      if (use === 'none') {
        return { cmd: 'night_choice', args: { use: 'pass', target: null } };
      }
      return null;
    }
    if (step === 'seer' || step === 'guard' || step === 'wolves') {
      const target = seatOf(ui.sel);
      if (!target) return null;
      const use = step === 'seer' ? 'check' : step === 'guard' ? 'guard' : 'kill';
      return { cmd: 'night_choice', args: { use, target } };
    }
    return null;
  }
  if (s.myTurn?.kind === 'choose' && ['shot', 'claw'].includes(s.myTurn.why)) {
    const target = seatOf(ui.sel);
    if (!target) return null;
    return { cmd: 'choose', args: { target } };
  }
  return null;
}

/**
 * @param {object} o
 *   place: the element the lobby covers, strip, hold and again: where the connection line, the bar and
 *   what comes after the result go,
 *   words: { title, intro, level, levels }, look: { art, seatArt, seatName }, onAlone(): the player picked a match alone,
 *   castOf(n): who seat n is, memo() and keep(x): what this device remembers of the match, describe(x): a
 *   move of ownMoves() in words, onView(now, was): the match changed, onChange(): something else to draw changed,
 *   onLeft(): the player is out of the room
 */
export function createParty({ sdk, T, load, lang, place, strip, hold, again: foot, words, look, castOf, memo, keep, describe, getSeen, getTags, onAlone, onView, onChange, onLeft }) {
  const { createRoomSeats } = load('multiplayer-seats'), { createRoomTurns } = load('multiplayer-turns'), { createRoomUi } = load('multiplayer-lobby');
  let parts = null, view = null, inside = false, dealing = false, again = 0, closed = false, alone = false, been = false, going = false;
  // The room these parts belong to, and why the last one is over.
  let code = null, ended = null, level = 'standard';
  const missed = createMissed({ memo, keep, now: () => Date.now() });

  const roomAi = () => sdk.capabilities?.().roomAi === true;

  // Resolves false when the platform payment page did not open.
  const pay = async () => {
    try { await sdk.room.open('payment'); return true; } catch (e) { console.warn('The payment page did not open', e?.code || e?.message || e); return false; }
  };

  function build(aiFill = roomAi()) {
    const box = document.createElement('div');
    box.className = 'room';
    place.replaceChildren(box);
    const seats = createRoomSeats({ sdk, aiFill: Boolean(aiFill && roomAi()), takeoverOnOffline: true });
    // The moves of the players do not pass through multiplayer-turns here, so it cannot tell that nobody plays.
    const turns = createRoomTurns({ sdk, idleRoundsBeforePause: null });
    const wolf = createWolfRoom({ sdk, table: T, seats, turns, aiDriver: createModelAiDriver({ sdk, table: T }) });
    const advisor = createWolfAdvisor({
      sdk,
      table: T,
      getView: () => wolf.view(),
      getSeen: typeof getSeen === 'function' ? getSeen : () => Infinity,
      getTags: typeof getTags === 'function' ? getTags : () => ({}),
      getLang: () => lang,
    });
    const ui = createRoomUi({ sdk, seats, turns, locale: lang, capacity: 6, sizes: Object.keys(BOARDS).map(Number), ai: roomAi,
      choices: [{ key: 'level', label: words.level, value: level, options: (n) => levelsFor(n).map((value) => ({ value, label: words.levels[value] })) }],
      // Locking the table starts the match, and the current room lead deals.
      // `multiplayer-lobby` opens the payment page automatically once on start when AI seats need a payer.
      onStart: () => {
        const snap = seats.snapshot();
        const fill = roomAi() && snap.aiFill;
        if (!fill && snap.seats.some((s) => s.kind !== 'human')) {
          const err = new Error('NOT_ALLOWED');
          err.code = 'NOT_ALLOWED';
          throw err;
        }
        return seats.lock({ aiFill: fill });
      },
      started: () => Boolean(wolf.view() ?? view), over: () => (wolf.view() ?? view)?.phase === 'end', missed });
    parts = { seats, turns, wolf, advisor, ui, offs: [] };
    let recoveredKey = null;
    const see = () => {
      deal();
      refresh();
      advisor.sync();
      const av = advisor.view();
      if (av.needsRecovery && av.canAsk && av.pendingKey !== recoveredKey) {
        recoveredKey = av.pendingKey;
        void advisor.recover();
      }
    };
    const offAi = typeof sdk.on === 'function' ? sdk.on('room:ai', () => { if (!closed) see(); }) : null;
    parts.offs.push(
      wolf.subscribe(() => { see(); parts?.ui.refresh(); }),
      advisor.subscribe(() => onChange()),
      seats.subscribe(see),
      ui.subscribe(() => { deal(); refresh(); }),
      ...(typeof offAi === 'function' ? [offAi] : []),
    );
    // The link stays on the page after the room was left: it brings nobody back in by itself.
    ui.mount(box, { autoJoin: !been, ended, title: words.title, intro: words.intro, art: look.art, seatArt: look.seatArt, seatName: look.seatName, onAlone: () => { alone = true; onAlone(); refresh(); } });
    ui.mountStrip(strip); ui.mountHold(hold); ui.mountWatch(hold); ui.mountRecap(hold, { describe });
    ui.mountRematch(foot, { onLeave: () => { going = true; refresh(); } });
    code = sdk.room.info()?.code ?? null;
    refresh();
  }
  function clear() {
    for (const off of parts?.offs ?? []) off?.();
    parts?.advisor.destroy(); parts?.ui.destroy(); parts?.wolf.destroy(); parts?.turns.destroy(); parts?.seats.destroy();
    parts = null; view = null;
  }

  function lookBack() {
    const had = missed.items().length;
    missed.see(view, Boolean(sdk.room.info()) && sdk.room.connection() === 'online');
    if (missed.items().length !== had) setTimeout(() => parts?.ui.refresh());
  }

  /** Another room than these parts were made for: the next match. They are made anew, with the seats
   * the last room had, and the result goes. */
  function elsewhere() {
    const here = sdk.room.info()?.code ?? null;
    if (here && !code) code = here;
    if (!here || here === code) return false;
    const { aiFill } = parts.seats.snapshot();
    level = view?.level ?? level;
    code = here;
    setTimeout(() => { if (closed || sdk.room.info()?.code !== here) return; ended = null; clear(); build(aiFill && roomAi()); onLeft(); onChange(); });
    return true;
  }

  // The match of this device's member. A finished one stays up when its room is gone.
  function refresh() {
    if (!parts || closed) return;
    if (elsewhere()) return;
    const now = sdk.room.info() ? parts.wolf.view() : view?.phase === 'end' && !going ? view : null;
    const entered = Boolean(sdk.room.info());
    if (JSON.stringify(now) !== JSON.stringify(view)) { const was = view; view = now; if (now) onView(now, was); }
    lookBack();
    if (inside && !entered && !view) {
      inside = false; alone = false; going = false; ended = parts.ui.view().endReason; code = null;
      // Not from inside a call of the parts it takes down.
      setTimeout(() => { if (closed || sdk.room.info()) return; clear(); build(); onLeft(); onChange(); });
    } else if (entered) { inside = been = true; }
    onChange();
  }

  /** The current room lead deals once the table is locked, whoever pressed Start. */
  async function deal() {
    if (!parts || dealing || closed || !sdk.room.info() || sdk.room.connection() !== 'online') return;
    const { seats, wolf } = parts;
    const snap = seats.snapshot();
    if (!sdk.room.lead.get()?.self || !snap.locked || wolf.view() || Date.now() < again) return;
    const allowAiSeats = roomAi();
    if (!allowAiSeats && snap.seats.some((s) => s.kind !== 'human')) return;
    dealing = true;
    const n = snap.seats.length, cast = Object.fromEntries(Array.from({ length: n }, (_, i) => [`seat_${i + 1}`, castOf(i + 1)]));
    try { await wolf.startMatch({ level: parts.ui.choice('level'), cast, lang, seed: crypto.randomUUID(), dealMs: DEAL_MS, allowAiSeats }); } catch (e) {
      console.warn('The match was not dealt', e?.code || e?.message || e); again = Date.now() + 1000;
    } finally { dealing = false; }
    refresh();
  }

  build();
  return {
    /** The room is what is on the page: its lobby or its match. */
    get on() { return Boolean(view) || Boolean(sdk.room.info()) || (!alone && !been && Boolean(sdk.room.pending())); },
    /** The lobby or the opening page covers the match page. */
    get covers() { return !view && !alone; },
    get view() { return view; },
    get ai() { return view?.ai ?? null; },
    /** Public seat check: whether the table has any non-human AI seat (hides AI bars on full-human tables). */
    get hasAiSeats() { return Boolean(parts?.seats.snapshot().seats.some((s) => s.kind !== 'human')); },
    pay: () => pay(),
    /** Who may ask a silent AI again: the current room lead. */
    get holder() { const lead = sdk.room.lead.get(); return { self: Boolean(lead?.self), name: sdk.room.members().find((m) => m.id === lead?.id)?.name ?? '' }; },
    retryAi: () => parts?.wolf.retryAi(),
    stopAi: () => parts?.wolf.stopAi(),
    useFallbackAi: () => parts?.wolf.useFallbackAi(),
    advisor: {
      view: () => parts?.advisor.view() ?? { available: false, canAsk: false, busy: false, slow: false, pendingKey: null, answer: null, error: null },
      ask: (opts) => parts?.advisor.ask(opts),
      recover: () => parts?.advisor.recover(),
      cancel: () => parts?.advisor.cancel(),
      clear: () => parts?.advisor.clear(),
    },
    get online() { return Boolean(sdk.room.info()) && sdk.room.connection() === 'online'; },
    get members() { return parts?.ui.view().members ?? 0; },
    get self() { return sdk.room.info()?.self ?? ''; },
    now: () => sdk.room.now(),
    /** Names of the people at the table, by match seat number (falls back to lobby order for legacy rooms). */
    names() {
      if (view?.seatNames) {
        return Object.fromEntries(
          Object.entries(view.seatNames).flatMap(([id, name]) => {
            const idx = view.seats.indexOf(id);
            return idx >= 0 && name ? [[idx + 1, name]] : [];
          }),
        );
      }
      return Object.fromEntries(parts.seats.snapshot().seats.flatMap((s, i) => (s.kind === 'human' && s.name ? [[i + 1, s.name]] : [])));
    },
    act(cmd, args) {
      const n = args.target ? view.seats.indexOf(args.target) + 1 : 0;
      missed.sent({ text: args.text, n, use: args.use });
      return parts.wolf.act(cmd, args);
    },
    /** From the page before a match alone: straight into a room of this player's own. */
    open() { alone = false; refresh(); void parts?.ui.create(); },
    openMembers: () => parts.ui.members(),
    /** Out is out when the room is gone from here, whatever becomes of the answer. */
    async leave() { going = true; const left = !sdk.room.info() || !parts || await parts.ui.leave(); if (!left) going = false; refresh(); },
    /** Looks again: a deal that did not go through is tried once more. */
    tick() { if (!view) void deal(); else lookBack(); },
    destroy() { closed = true; clear(); },
  };
}
