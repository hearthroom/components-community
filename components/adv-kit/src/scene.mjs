// Scene transitions for visual-novel style cards: plan the next scene from parsed
// beats, preload its backgrounds, play a cut or a fade-through-black timeline, and
// clean up. Scene keys, background files, time words, durations and all DOM work
// are supplied by the caller.

const TIMES = ['dawn', 'day', 'dusk', 'night'];
const ALT = { dawn: ['day', 'night', 'dusk'], day: ['dawn', 'dusk', 'night'], dusk: ['day', 'night', 'dawn'], night: ['dusk', 'day', 'dawn'] };

/** Default fade timings in ms. `fast` replaces T2/T3 under reduced motion or fast-forward. */
export const DURATIONS = Object.freeze({
  T1: { ms: 600 }, T2: { out: 500, hold: 300, in: 500 }, T3: { out: 800, hold: 1000, in: 800 },
  fast: { out: 70, hold: 60, in: 70 }, card: 1000, fastMs: 200
});

function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }

/** Hour of day to time-of-day name. */
export function hourTime(h) { return h >= 5 && h < 7 ? 'dawn' : h >= 7 && h < 17 ? 'day' : h >= 17 && h < 19 ? 'dusk' : 'night'; }

/** Reads an "HH:MM" clock from text; null when absent or out of range. */
export function clockHour(text) {
  const m = /(\d{1,2})\s*:\s*\d{2}/.exec(String(text || ''));
  const h = m ? +m[1] : NaN;
  return isNaN(h) || h > 24 ? null : h;
}

/**
 * Scene table: which backgrounds exist and how a scene key resolves to one.
 *
 * @param {{
 *   backgrounds: Record<string, string>,
 *   places: string[],
 *   specials?: Record<string, { place: string, img?: string, time?: string }>,
 *   alternates?: Record<string, string[]>,
 *   timeWords?: Array<[string, RegExp]>,
 *   hourOf?: (text: string) => number | null,
 *   skipOf?: (beat: object) => ({ text: string, hours?: number, days?: number } | null),
 *   moodOf?: (next: object) => string
 * }} spec
 *   `backgrounds` keys are `place@time`, a bare place, or a special key; values are
 *   files. `timeWords` are checked in order before the clock, so list words that
 *   contain other words first. `skipOf` recognises a time-skip line in the caller's
 *   language. Times are always dawn, day, dusk and night; `alternates` only
 *   reorders the fallback times for a missing image.
 */
export function createSceneTable(spec) {
  const BG = spec && spec.backgrounds, PLACES = spec && spec.places;
  if (!BG || typeof BG !== 'object' || !Array.isArray(PLACES)) throw new TypeError('scene table');
  const SPECIAL = spec.specials || {}, times = TIMES, alt = spec.alternates || ALT;
  const words = spec.timeWords || [], hourOf = spec.hourOf || clockHour;
  const suffix = new RegExp('^([a-z0-9]+)-(' + times.join('|') + ')$');
  function timeOf(text) {
    text = String(text || '');
    for (let i = 0; i < words.length; i++) if (words[i][1].test(text)) return words[i][0];
    const h = hourOf(text);
    return h == null ? '' : hourTime(h);
  }
  // Key -> { place, special, force }. Unknown keys return null and keep the last scene.
  // A `place-time` key forces that time until the next header.
  function keyInfo(k) {
    k = String(k || '').toLowerCase();
    if (has(SPECIAL, k)) return { place: SPECIAL[k].place, special: k, force: '' };
    if (PLACES.indexOf(k) >= 0) return { place: k, special: '', force: '' };
    const m = suffix.exec(k);
    return m && PLACES.indexOf(m[1]) >= 0 ? { place: m[1], special: '', force: m[2] } : null;
  }
  // Special state, then this time, then nearby times, then any image of the place,
  // then '' (the place has no image: keep the background). Known-bad files are skipped.
  function pick(p, sp, t, h, bad) {
    const ok = (k) => has(BG, k) && !(bad && bad[BG[k]]);
    if (sp && ok(sp)) return BG[sp];
    if (sp && has(SPECIAL, sp)) t = SPECIAL[sp].time || SPECIAL[sp].img || t;
    if (ok(p)) return BG[p];
    const first = t || times[1] || times[0];
    // Late dusk leans to night, early dusk to day.
    const order = [first].concat(first === 'dusk' && h != null && h >= 18 ? ['night', 'day', 'dawn'] : alt[first] || []);
    for (let i = 0; i < order.length; i++) if (ok(p + '@' + order[i])) return BG[p + '@' + order[i]];
    for (const k in BG) if (has(BG, k) && k.indexOf(p + '@') === 0 && ok(k)) return BG[k];
    return '';
  }
  /** Every file that may show for a place, for preloading. */
  function filesFor(p) {
    return Object.keys(BG).filter((k) => k === p || k.indexOf(p + '@') === 0 || (has(SPECIAL, k) && SPECIAL[k].place === p)).map((k) => BG[k]);
  }
  function specialTime(sp) { return sp && has(SPECIAL, sp) ? SPECIAL[sp].time || '' : ''; }
  const moodOf = spec.moodOf || ((next) => next.time);
  return Object.freeze({ keyInfo, pick, timeOf, hourOf, filesFor, specialTime, moodOf, skipOf: spec.skipOf || (() => null) });
}

/**
 * Target state and transition tier for one step. Pure.
 * `pre` holds the beats before this step's body: `{ t: 'head', head: { day, place, time } }`
 * and `{ t: 'scene', key }`. Pass `beat` only while its time skip has not played yet.
 * Tiers: `init` (nothing painted yet: cut), `T0` (no visual change), `T1` (same place,
 * crossfade), `T2` (new place, fade through black), `T3` (new day or time skip).
 */
export function planScene(cur, pre, beat, table, bad) {
  let h = null, k = null, info;
  const sk = beat ? table.skipOf(beat) : null;
  for (let i = 0; i < pre.length; i++) {
    const b = pre[i];
    if (b.t === 'head' && b.head) h = b.head;
    else if (b.t === 'scene' && (info = table.keyInfo(b.key))) k = { raw: b.key, info };
  }
  if (!h && !k && !sk) return null;
  cur = cur || {};
  const nx = {
    place: k ? k.info.place : cur.place || '', special: k ? k.info.special : cur.special || '', force: k ? k.info.force : h ? '' : cur.force || '',
    raw: k ? k.raw : cur.raw || '', day: h ? h.day : cur.day, hour: h ? table.hourOf(h.time) : cur.hour, label: h ? h.place : ''
  };
  // The header's time survives an unparsable header; forced and special times do not
  // overwrite it, so leaving a flashback returns to it.
  nx.hdr = (h ? table.timeOf(h.time) : '') || cur.hdr || cur.time || 'day';
  nx.time = table.specialTime(nx.special) || nx.force || nx.hdr;
  if (h && nx.hour != null && table.timeOf(h.time) !== hourTime(nx.hour)) nx.hour = null;
  nx.file = nx.place ? table.pick(nx.place, nx.special, nx.time, nx.hour, bad) : '';
  nx.proxy = !!nx.place && !nx.file;
  let tier = 'T0';
  if (!cur.file) tier = 'init';
  else if (sk || (h && cur.day != null && h.day > cur.day)) tier = 'T3';
  else if (nx.place !== cur.place) tier = 'T2';
  else if (nx.file !== cur.file || nx.time !== cur.time || nx.special !== cur.special) tier = 'T1';
  return { next: nx, tier, head: h, skip: sk, days: h && cur.day != null && h.day > cur.day ? h.day - cur.day : null, top: !!h };
}

/**
 * Drives one scene per story step. The caller renders; this owns timing and order.
 *
 * @param {{
 *   table: ReturnType<typeof createSceneTable>,
 *   later: (fn: () => void, ms: number) => unknown,
 *   cancelLater: (id: unknown) => void,
 *   paint: (file: string, ms: number) => void,
 *   veil: (on: boolean, ms: number) => void,
 *   card: (text: string | null) => void,
 *   load?: (file: string) => Promise<unknown>,
 *   apply?: (next: object, placeChanged: boolean) => void,
 *   cardText?: (plan: object) => string,
 *   hook?: (name: string, detail: object) => void,
 *   reduced?: () => boolean, fast?: () => boolean, hidden?: () => boolean,
 *   durations?: typeof DURATIONS,
 *   fallbackFile?: string
 * }} o
 *   `paint` crossfades the background to a file over ms. `veil` covers or uncovers
 *   the stage. `card` shows a place or day caption (already localised) or hides it.
 *   `load` preloads a file and rejects or resolves false when it is missing.
 *   `apply` mirrors scene state onto the DOM; `placeChanged` means the cast should
 *   leave the stage. `hook` receives `scene-change`, `scene` and `bg-missing`.
 */
export function createSceneDirector(o) {
  if (!o || !o.table || typeof o.later !== 'function' || typeof o.cancelLater !== 'function' || typeof o.paint !== 'function' || typeof o.veil !== 'function' || typeof o.card !== 'function') throw new TypeError('scene director ports');
  const table = o.table, DUR = o.durations || DURATIONS, hook = o.hook || (() => {});
  const reduced = o.reduced || (() => false), fastFwd = o.fast || (() => false), hidden = o.hidden || (() => false);
  const cardText = o.cardText || ((p) => p.tier === 'T3' ? (p.skip ? p.skip.text : '') : p.tier === 'T2' && p.top && p.next.label ? p.next.label : '');
  const skipped = new WeakSet();
  let cur = null, bad = {}, loaded = {}, timers = [], cardT = null, pend = null, disposed = false, veilOn = false, cardOn = '';
  function clear() { while (timers.length) o.cancelLater(timers.pop()); }
  function after(fn, ms) { timers.push(o.later(fn, ms)); }
  function setVeil(on, ms) { veilOn = on; o.veil(on, ms); }
  function hideCard() { if (cardT) o.cancelLater(cardT); cardT = null; if (cardOn) { cardOn = ''; o.card(null); } }
  function preload(place) {
    if (!o.load) return;
    table.filesFor(place).forEach((f) => {
      if (loaded[f]) return;
      loaded[f] = 1;
      Promise.resolve().then(() => o.load(f)).then((ok) => { if (ok === false) throw Error('missing'); }).catch(() => {
        if (disposed) return;
        bad[f] = 1;
        hook('bg-missing', { file: f });
        if (cur && cur.file === f) {
          const n = table.pick(cur.place, cur.special, cur.time, cur.hour, bad);
          if (n && n !== f) { cur.file = n; o.paint(n, 0); }
        }
      });
    });
  }
  function detail(c) {
    const d = { key: c.special || c.place, time: c.time, mood: table.moodOf(c), raw: c.raw };
    if (c.proxy) d.proxy = true;
    return d;
  }
  function apply(p, ms) {
    const was = cur, nx = p.next;
    // Pick again with failures reported during the blackout.
    if (nx.place) { nx.file = table.pick(nx.place, nx.special, nx.time, nx.hour, bad); nx.proxy = !nx.file; }
    cur = nx;
    cur.file = nx.file || (was && was.file) || (nx.place ? o.fallbackFile || '' : '');
    if (nx.place) preload(nx.place);
    if (cur.file) o.paint(cur.file, ms);
    if (o.apply) o.apply(cur, !was || was.place !== nx.place);
  }
  function snapVisual(keepCard) { clear(); setVeil(false, 0); if (!keepCard) hideCard(); }
  /**
   * Run one step. `s.pre` are the step's leading beats, `s.b` its main beat, `s.tail`
   * true when no dialogue follows. `body` renders the rest of the step: at once, or
   * at the black point of a T2/T3 fade.
   */
  function step(s, body) {
    if (disposed) return body();
    if (pend) finish();
    snapVisual();
    const beat = s.b && typeof s.b === 'object' && !skipped.has(s.b) ? s.b : null;
    const p = planScene(cur, s.pre || [], beat, table, bad);
    if (!p) return body();
    if (p.skip && s.b && typeof s.b === 'object') skipped.add(s.b);
    if (p.tier === 'init' || p.tier === 'T0' || hidden()) {
      apply(p, 0);
      if (p.tier !== 'T0') hook('scene', detail(cur));
      return body();
    }
    const f = reduced() || fastFwd(), d = f ? DUR.fast : DUR[p.tier];
    const ms = p.tier === 'T1' ? (f ? DUR.fastMs : DUR.T1.ms) : d.out + d.hold + d.in;
    const ev = { tier: p.tier, ms }, txt = cardText(p);
    if (txt && p.tier === 'T2') ev.place = txt;
    if (p.skip && p.skip.hours != null) ev.hours = p.skip.hours;
    if (p.days || (p.skip && p.skip.days)) ev.days = p.days || p.skip.days;
    if (p.tier !== 'T1') ev.blackAt = d.out;
    hook('scene-change', ev);
    if (p.tier === 'T1') { apply(p, ms); hook('scene', detail(cur)); return body(); }
    pend = { p, body, d, txt, tail: !!s.tail };
    hook('scene', detail(p.next));
    if (p.next.place) preload(p.next.place);
    setVeil(true, d.out);
    after(finish, d.out);
  }
  // Black point: swap the scene, run the body, show the caption, hold, fade back in.
  function finish() {
    const q = pend;
    if (!q) return;
    pend = null; clear();
    apply(q.p, 0); setVeil(true, 0);
    if (q.txt) { hideCard(); cardOn = q.txt; o.card(q.txt); cardT = o.later(hideCard, DUR.card); }
    q.body();
    after(() => setVeil(false, q.d.in), q.d.hold);
  }
  /**
   * Player input during a fade jumps to the black point. Returns true when the input
   * is consumed; a trailing scene line with no dialogue lets the input through.
   * The caption keeps its own timer.
   */
  function snap() {
    if (!pend) return false;
    const eat = !pend.tail;
    finish(); snapVisual(true);
    return eat;
  }
  return {
    step, snap,
    /** Forget the painted scene; the next step cuts in. */
    reset() { pend = null; snapVisual(); cur = null; },
    /** Settle any fade now, e.g. before the page hides. */
    suspend() { if (pend) finish(); snapVisual(); },
    detail() { return cur ? detail(cur) : null; },
    state() {
      return cur ? { place: cur.place, time: cur.time, special: cur.special, file: cur.file, day: cur.day, raw: cur.raw, pending: !!pend, veil: veilOn, card: cardOn } : { pending: !!pend, veil: veilOn, card: cardOn };
    },
    dispose() { disposed = true; pend = null; clear(); hideCard(); }
  };
}

/**
 * Cover-and-reveal overlay for theme or chapter changes: cover, commit the change
 * underneath, reveal. Enter, Space, Escape or a click skips; reduced motion commits
 * at once. The overlay is a button with the caller's class names and styles.
 *
 * @param {{
 *   root: HTMLElement,
 *   label: (key: 'skip') => string,
 *   prefix?: string,
 *   coverMs?: number,
 *   revealMs?: number,
 *   instant?: string[],
 *   media?: { matches: boolean, addEventListener: Function, removeEventListener: Function }
 * }} options
 *   `media` defaults to the `prefers-reduced-motion: reduce` query of the root's window.
 */
export function createCoverTransition(options) {
  const { root, label } = options || {};
  if (!root || typeof label !== 'function') throw new TypeError('transition ports');
  const prefix = options.prefix || 'adv-tr', coverMs = options.coverMs || 400, revealMs = options.revealMs || 400;
  const instant = options.instant || ['none', 'fade'];
  const D = root.ownerDocument, win = D.defaultView;
  const media = options.media || win.matchMedia('(prefers-reduced-motion: reduce)');
  let active = null, disposed = false, last = { kind: null, eventId: '', phase: 'idle', committed: false };
  const held = new Set(), timers = new Set();
  const make = (tag, cls, parent) => { const node = D.createElement(tag); node.className = cls; parent.appendChild(node); return node; };
  function state() {
    const op = active || last;
    return { running: !!active, kind: op.kind, eventId: op.eventId, phase: active ? op.phase : 'idle', outcome: active ? null : op.phase, committed: op.committed, disposed, pendingTimers: timers.size };
  }
  function clear(op, phase) {
    if (active !== op) return;
    for (const id of timers) win.clearTimeout(id);
    timers.clear();
    if (op.overlay) op.overlay.remove();
    last = { kind: op.kind, eventId: op.eventId, phase, committed: op.committed };
    active = null;
  }
  function cancel() { if (active) clear(active, 'cancelled'); }
  function later(op, fn, ms) { const id = win.setTimeout(() => { timers.delete(id); if (!disposed && active === op) fn(); }, ms); timers.add(id); }
  function commit(op) {
    if (disposed || active !== op || op.committed) return;
    op.committed = true;
    try { op.commit(); } catch (error) { clear(op, 'failed'); throw error; }
  }
  function consume(event) { event.preventDefault(); event.stopImmediatePropagation(); }
  function skip(op) { if (active !== op) return; commit(op); clear(op, 'skipped'); }
  function detachKeys() { D.removeEventListener('keydown', keydown, true); D.removeEventListener('keyup', keyup, true); D.removeEventListener('visibilitychange', visibility); win.removeEventListener('blur', releaseHeld); }
  function releaseHeld() { held.clear(); if (disposed) detachKeys(); }
  function visibility() { if (D.hidden) releaseHeld(); }
  // A held skip key must not leak its repeats or keyup into the page underneath.
  function keydown(event) {
    const id = event.code || event.key;
    if (held.has(id)) {
      if (event.repeat) { consume(event); return; }
      // A new physical press proves a missing keyup ended the old gesture.
      held.delete(id);
      if (disposed && !held.size) detachKeys();
    }
    if (disposed || event.isComposing || !['Enter', ' ', 'Escape'].includes(event.key) || !active) return;
    held.add(id); consume(event); skip(active);
  }
  function keyup(event) { if (held.delete(event.code || event.key)) { consume(event); if (disposed && !held.size) detachKeys(); } }
  function motion() { if (media.matches && active) { const op = active; commit(op); clear(op, 'complete'); } }
  D.addEventListener('keydown', keydown, true); D.addEventListener('keyup', keyup, true); D.addEventListener('visibilitychange', visibility); win.addEventListener('blur', releaseHeld);
  media.addEventListener('change', motion);
  /** Play `kind` and call `commitAction` once, at the reveal or on skip. */
  function run(kind, commitAction, eventId) {
    if (disposed) return state();
    if (typeof kind !== 'string' || !kind) throw new TypeError('transition:kind');
    if (typeof commitAction !== 'function') throw new TypeError('transition:commit');
    cancel();
    const op = { kind, eventId: String(eventId || ''), phase: 'cover', committed: false, commit: commitAction };
    active = op;
    if (media.matches || instant.includes(kind)) { commit(op); clear(op, 'complete'); return state(); }
    const overlay = make('button', prefix, root);
    op.overlay = overlay; overlay.type = 'button';
    overlay.dataset.transition = kind; overlay.dataset.event = op.eventId;
    overlay.setAttribute('aria-label', label('skip'));
    make('span', prefix + '-skip', overlay).textContent = label('skip');
    overlay.addEventListener('click', (event) => { consume(event); skip(op); });
    later(op, () => { op.phase = 'reveal'; overlay.classList.add(prefix + '-reveal'); commit(op); }, coverMs);
    later(op, () => clear(op, 'complete'), coverMs + revealMs);
    return state();
  }
  // A consumed press can outlive the instance; keep only its key guard until release,
  // blur, a hidden document or a fresh press. No guard timer.
  function dispose() { if (disposed) return; cancel(); disposed = true; media.removeEventListener('change', motion); if (!held.size) detachKeys(); }
  return { run, cancel, state, dispose };
}

/**
 * CSS for createCoverTransition. Values are inserted as given, so pass trusted
 * card configuration only. `variants` maps an event id to extra declarations.
 *
 * @param {{ scope?: string, prefix?: string, coverMs?: number, revealMs?: number, zIndex?: number,
 *   background?: string, color?: string, accent?: string, surface?: string,
 *   variants?: Record<string, string> }} [config]
 */
export function transitionCss(config) {
  const c = Object.assign({ scope: '', prefix: 'adv-tr', coverMs: 400, revealMs: 400, zIndex: 30, background: '#111', color: '#eee', accent: '#eee', surface: '#222' }, config || {});
  const s = (c.scope ? c.scope + ' ' : '') + '.' + c.prefix, k = c.prefix;
  const rules = [
    `${s}{position:absolute;inset:0;z-index:${c.zIndex};display:block;box-sizing:border-box;width:100%;height:100%;margin:0;padding:0;border:0;border-radius:0;background:${c.background};color:${c.color};cursor:pointer;overflow:hidden;touch-action:manipulation;animation:${k}-cover ${c.coverMs}ms linear both}`,
    `${s}.${k}-reveal{animation:${k}-reveal ${c.revealMs}ms linear both}`,
    `${s}:focus-visible{outline:3px solid ${c.accent};outline-offset:-4px}`,
    `${s} .${k}-skip{position:absolute;right:24px;bottom:24px;display:grid;place-items:center;box-sizing:border-box;min-width:44px;min-height:44px;padding:8px 16px;border:1px solid ${c.accent};border-radius:24px;background:${c.surface};color:${c.accent};font:14px/1.5 sans-serif;pointer-events:none}`
  ];
  Object.keys(c.variants || {}).forEach((id) => { rules.push(`${s}[data-event="${String(id).replace(/["\\]/g, '')}"]{${c.variants[id]}}`); });
  rules.push(`@keyframes ${k}-cover{from{opacity:0}to{opacity:1}}`, `@keyframes ${k}-reveal{from{opacity:1}to{opacity:0}}`, `@media(prefers-reduced-motion:reduce){${s}{animation:none}}`);
  return rules.join('\n');
}
