// What one paint of the page shows: the facts of the page read up to (facts.mjs), the page on
// screen (pages.mjs) and the reader's own notes, with seats as the numbers people say. Pure, so
// tests can ask it what a player at any point of any match would see.
import { TEXT } from './text.mjs';
import { factsOf, beatsOf, suspicion } from './facts.mjs';
import { livePage } from './pages.mjs';
import { current, isHuman, isWolf, GODS, WOLF_TEAM, PERSONAS, bestThought, humanTitle, boardOf } from './rules.mjs';
import { dressOf, initialArt, lineFor, asShown } from './packs.mjs';

// Who a persona is on screen: the portrait and the name share a key; colour backs the portrait.
export const LOOKS = {
  lawyer: ['ojou', '#C83E5B'], auntie: ['senpai', '#7B5EA7'], streamer: ['vtuber', '#E07830'], scholar: ['kuudere', '#3D82B8'],
  rookie: ['gyaru', '#C99A2E'], poet: ['occult', '#2E8068'], idol: ['maid', '#6A6F8E'], nurse: ['nurse', '#D66B88'],
  sleuth: ['chuuni', '#4B58B8'], veteran: ['glasses', '#3B6D7A'], grandpa: ['hotblood', '#C94A38'], gambler: ['trickster', '#9E7638'],
};
// The backgrounds a pack may bring, by the key the page asks for.
const PACK_ART = { 'bg-day': 'day', 'bg-night': 'night', 'bg-day-soft': 'daySoft', 'bg-night-soft': 'nightSoft' };
export const words = (lang) => (k, v) => {
  const s = TEXT[lang]?.[k] ?? TEXT['zh-Hant'][k];
  if (s === undefined) throw new Error(`No text for ${k}`);
  return v ? s.replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '') : s;
};

/** A pack's person on the page. The letter lies under the portrait and shows when it does not come. */
export const faceOf = (p, lang) => { const name = p.name[lang] ?? p.name['zh-Hant']; return { name, img: `url('${p.art}'),${initialArt(name, p.color)}`, color: p.color }; };

const TALK = ['campaign', 'sheriffpk', 'day', 'pk', 'last'];
const ELECTION = ['campaign', 'sheriffpk'];

/** The page on screen, by name, with what only that page needs. night: the page's own view of the
 * night (night.mjs view()) while it plays; it holds the page even after the rules have moved on. */
export function pageOf(s, p, { night = null, role = false, seat } = {}) {
  if (s.phase === 'lobby') return { v: 'setup' };
  if (role) return { v: 'role' };
  if (night) return { v: 'night', night };
  if (p.at === 'live') {
    const l = livePage(s, { seat });
    // Night has fallen but its clock has not started: the same page as a night nobody acts in.
    if (l.kind === 'night') return { v: 'night', live: true, night: { step: null, mine: false, over: false } };
    return { v: { setup: 'setup', compose: 'compose' }[l.kind] ?? l.kind, live: true, ...l };
  }
  const e = beatsOf(s).find((x) => x.seq === p.at);
  if (!e) return { v: 'wait', live: true, kind: 'wait', seat: null };
  const k = e.action?.kind;
  if (e.kind === 'speech' || e.kind === 'pass') return { v: 'read', e };
  if (k === 'dawn') return { v: 'dawn', e };
  if (k === 'campaign') return { v: 'cands', e };
  if (k === 'withdraw') return { v: 'withdrawn', e };
  if (['exile', 'tie', 'sheriff', 'badge-lost'].includes(k) && e.action.meta?.why && e.action.meta.why !== 'alone') return { v: 'result', e };
  return { v: 'event', e, what: k };
}

/**
 * @param {object} x
 *   s: the match state, p: pages, notes: the reader's notes, ui: view choices, lang,
 *   art(key): a css url(), layout: { side, desk, big, strip }, night/role: see pageOf,
 *   held: { page, seat } the live page kept while the player types, though a new one has come,
 *   names: { seat number: name } of the people at the table, when friends play
 */
export function modelOf({ s, p, notes, ui = {}, lang, art: cardArt, artUrl = () => '', layout = {}, night = null, role = false, held = null, seat, names = null }) {
  const w = words(lang);
  const meId = seat !== undefined ? seat : (s.human ?? null);
  // A vote chosen ahead of the player's turn counts for that vote only: a tie opens another.
  const voted = s.step?.kind === 'vote' && Boolean(meId) && s.voted.includes(meId);
  const queued = voted ? (s.secret?.votes?.[meId]?.target ? s.seats.indexOf(s.secret.votes[meId].target) + 1 : 0)
    : notes.queued && notes.queued.open === s.step?.open ? notes.queued.n : undefined;
  // The seat everyone waits for in a round of votes or choices, unless it is the player's own.
  const waitedFor = () => { const a = current(s); return a && a.seat !== meId ? num(a.seat) : 0; };
  let page = held?.page ?? pageOf(s, p, { night, role, seat: meId });
  if (page.v === 'vote' && queued !== undefined) page = { ...page, v: 'voting' };
  const over = page.v === 'end';
  const f = factsOf(s, p.seen, { over, seat: meId });
  const num = (id) => (id ? s.seats.indexOf(id) + 1 : 0);
  const n = s.seats.length;
  const all = Array.from({ length: n }, (_, i) => i + 1);
  const out = f.out.map((d) => ({ n: num(d.seat), how: d.how, day: d.day, i: d.seq, by: num(d.by) }));
  const gone = new Map(out.map((d) => [d.n, d]));
  const rows = f.rows.map((r) => ({ i: r.seq, s: num(r.seat), d: r.day, ph: r.phase, x: r.text, auto: r.auto, sus: num(r.suspect), claim: r.claim,
    check: r.check ? { n: num(r.check.seat), result: r.check.result } : null, same: r.same }));
  const votes = f.votes.map((v) => ({ d: v.day, ph: v.why, i: v.seq, out: num(v.out), tied: v.tied.map(num), ballots: v.ballots.map((b) => [num(b.from), num(b.to)]) }));
  const known = Object.fromEntries(Object.entries(f.known).map(([id, k]) => [num(id), k]));
  const me = num(meId);
  // Out of the match, the reader may choose to see every role.
  const peek = Boolean(notes.peek && gone.has(me)) && !over;
  if (peek) for (const id of s.seats) if (id !== meId && s.secret?.roles?.[id]) known[num(id)] = { side: isWolf(s.secret.roles[id]) ? 'wolf' : 'good', role: s.secret.roles[id], from: 'peek' };
  // During the election the suspicion shown is the candidates' own.
  const phase = page.e?.phase ?? page.why;
  const campaigning = f.day === 1 && (ELECTION.includes(phase) || phase === 'sheriff');
  const press = Object.entries(suspicion(f, f.day, campaigning ? ELECTION : ['day', 'pk'])).map(([id, by]) => [num(id), by.map(num)]).sort((a, b) => b[1].length - a[1].length || a[0] - b[0]);
  // The match's own copy of its pack; before a deal, the pack picked on the setup page.
  const pack = asShown(s.pack), look = s.phase === 'lobby' ? ui.pack ?? null : pack;
  const dress = dressOf(look, ui.lost), packArt = (key) => dress?.backgrounds[PACK_ART[key]] ?? '';
  const art = (key) => { const u = packArt(key); return u ? `url('${u}')` : cardArt(key); };
  const cast = (k) => {
    const own = pack?.people[s.cast[s.seats[k - 1]]];
    if (own) return { ...faceOf(own, lang), style: own.style[lang] ?? own.style['zh-Hant'] };
    const [key, color] = LOOKS[s.cast?.[s.seats[k - 1]]] ?? [null, '#6a6f8e'];
    return { name: key ? w('cast.name.' + key) : '', style: key ? w('cast.style.' + key) : '', img: key ? art('char-' + key) : 'none', color };
  };
  // A friend keeps the portrait of the seat under their own name; its manner of speaking is not theirs.
  const person = (k) => (names?.[k] ? { ...cast(k), name: names[k], style: '' } : cast(k));
  const m = {
    held, w, lang, art, artUrl, look, num, layout, page, notes, ui, person, n, level: s.level, me, all, role: f.role, day: (names && page.v === 'night' ? 0 : f.day) || s.day, over, peek,
    rows, votes, out, known, press, running: f.running?.map(num) ?? [], sheriff: num(f.sheriff), badgeLost: f.badgeLost, winner: f.winner,
    dead: (k) => gone.get(k), alive: all.filter((k) => !gone.has(k)), iAmOut: gone.has(me) || (s.viewer === null && s.phase !== 'lobby'), showMarks: notes.showMarks !== false,
    pressOn: (k) => press.find(([x]) => x === k)?.[1] ?? null,
    dropped: s.table.evictedThroughSeq > 0, night: page.v === 'night', wolfTeam: isWolf(f.role),
  };
  // A line of the pack's people, for a page whose result everyone has just been shown.
  m.line = (x) => lineFor({ pack, cast: s.cast, seats: s.seats, me, lang }, x);
  m.guess = guessOf(m, s);
  if (page.v === 'read' || (page.v === 'wait' && page.seat)) m.talk = talkOf(m, s, page);
  if (page.e) m.row = rows.find((r) => r.i === page.e.seq) ?? null;
  if (page.v === 'result') {
    m.vote = votes.find((v) => v.i === page.e.seq) ?? null;
    // Who held the badge when that vote was counted.
    m.sheriffThen = num(s.badges.findLast((b) => b.seq < page.e.seq)?.seat);
  }
  if (page.v === 'cands') m.speakers = s.step?.kind === 'speak' && s.step.why === 'campaign' ? s.step.order.map(num) : page.e.action.meta.cands;
  if (page.v === 'wait') m.next = num(page.seat);
  m.queued = queued;
  if (page.v === 'vote' || page.v === 'voting') {
    // The votes in, and the player's own where it is chosen ahead of their turn.
    const voters = s.step.order.map(num), did = voters.filter((k, i) => i < s.step.at || s.voted.includes(s.seats[k - 1]) || (k === me && queued !== undefined));
    m.count = { done: did.length, did, total: voters.length, cands: page.cands.map(num), voters, now: waitedFor() };
  }
  if (page.v === 'askwait' || page.v === 'ask') m.count = { done: s.step?.at ?? n, total: s.step?.order?.length ?? n, now: waitedFor() };
  if (page.v === 'night') m.tonight = tonightOf(m, s, page.night);
  if (page.v === 'order') m.order = directions(m);
  if (over) m.end = endOf(m, s);
  return m;
}

// Who speaks after the row on screen. next: a seat, 'me', or 0 when the round is over; ready: the
// next page is there to turn to.
function talkOf(m, s, page) {
  const id = page.e ? page.e.speaker : page.seat;
  const why = page.e ? page.e.phase : page.why;
  const day = page.e ? page.e.round : s.day;
  const round = s.table.events.filter((e) => e.channel === 'public' && e.round === day && e.phase === why && (e.kind === 'speech' || e.kind === 'pass'));
  const now = s.day === day && s.step?.kind === 'speak' && s.step.why === why;
  const seat = (x) => s.seats.indexOf(x) + 1;
  const order = now ? s.step.order.map(seat) : round.map((e) => seat(e.speaker));
  const at = page.e ? round.findIndex((e) => e.seq === page.e.seq) : order.indexOf(seat(id));
  const beats = beatsOf(s);
  const after = page.e ? beats.find((e) => e.seq > page.e.seq) : null;
  const meId = m.me ? s.seats[m.me - 1] : null;
  let next = 0, ready = true;
  if (page.e) {
    if (after) next = TALK.includes(after.phase) && (after.kind === 'speech' || after.kind === 'pass') ? seat(after.speaker) : 0;
    else {
      const a = current(s);
      const mine = Boolean(meId) && a?.seat === meId && isHuman(s, meId);
      if (a?.kind === 'speak') { next = seat(a.seat); ready = mine; }
      else ready = mine || !a || s.phase !== 'day' || a.kind === 'vote' || a.kind === 'run';
    }
  } else { next = seat(id); ready = false; }
  const mine = order.indexOf(m.me);
  const done = page.e ? at + 1 : at;
  return { why, day, next, ready, total: order.length, done, untilMe: mine >= done ? mine - done : -1 };
}

// The night as the player's seat sees it. step: its own part is open now.
function tonightOf(m, s, view) {
  const seat = (id) => (id ? s.seats.indexOf(id) + 1 : 0);
  const meId = m.me ? s.seats[m.me - 1] : null;
  const step = view.mine ? view.step : null;
  const own = s.table.events.filter((e) => e.round === m.day && e.phase === 'night');
  const t = { step, turn: Boolean(step && meId) && s.phase === 'night' && s.night?.step === step && current(s)?.seat === meId && isHuman(s, meId) };
  if (step === 'wolves') {
    const pack = own.filter((e) => e.channel === 'wolves');
    const attack = pack.find((e) => e.action?.kind === 'attack');
    const picks = pack.filter((e) => e.kind === 'pick').map((e) => ({ n: seat(e.speaker), to: seat(e.action.target),
      say: pack.findLast((x) => x.kind === 'chat' && x.speaker === e.speaker && x.seq < e.seq && x.seq > (pack.findLast((y) => y.kind === 'pick' && y.speaker === e.speaker && y.seq < e.seq)?.seq ?? 0))?.text ?? '' }));
    const wolves = s.seats.filter((id) => isWolf(s.secret?.roles?.[id]) && !s.out.includes(id));
    Object.assign(t, { round: s.phase === 'night' ? (s.secret?.packRound ?? 1) : 1, picks: picks.slice(-wolves.length), attack: seat(attack?.action.target),
      mates: wolves.filter((id) => id !== meId).map(seat), signalled: pack.some((e) => e.kind === 'signal' && (!meId || e.speaker === meId)) });
  }
  if (step === 'witch') t.witch = { victim: seat(s.secret?.kill), save: Boolean(s.secret?.potions?.save && s.secret?.kill && (s.secret.kill !== meId || s.day === 1)), poison: Boolean(s.secret?.potions?.poison) };
  if (step === 'seer') { const c = (s.secret?.checks ?? []).find((x) => x.night === m.day && x.seer === meId); t.checked = c ? { n: seat(c.target), wolf: c.wolf } : null; }
  if (step === 'guard') t.last = seat(s.secret?.lastGuard);
  return t;
}

function directions(m) {
  const a = m.alive, i = a.indexOf(m.me);
  const up = [...a.slice(i + 1), ...a.slice(0, i)];
  return [[1, up], [-1, [...up].reverse()]].map(([dir, l]) => ({ dir, from: l[0], seats: [...l, m.me] }));
}

// Guessing from outside the match: a good player looks for wolves, a wolf for the special roles.
function guessOf(m, s) {
  const meId = m.me ? s.seats[m.me - 1] : null;
  const roles = s.revealed ?? s.secret?.roles ?? {};
  const target = (id) => (m.wolfTeam ? GODS.includes(roles[id]) : isWolf(roles[id]));
  const mates = m.wolfTeam ? m.all.filter((k) => m.known[k]?.from === 'pack') : [];
  const board = s.n && s.level ? boardOf(s.n, s.level) : null;
  const full = board ? (m.wolfTeam ? GODS : WOLF_TEAM).reduce((sum, r) => sum + (board[r] ?? 0), 0) : s.seats.filter((id) => target(id) && id !== meId).length;
  return { full, wolves: !m.wolfTeam, can: m.all.filter((k) => k !== m.me && !mates.includes(k)),
    // Read only on the last page: before it, asking would tell.
    hit: (k) => m.over && target(s.seats[k - 1]) };
}

// Built-in internal persona labels (from PERSONAS / LOOKS) that AI seats see in their brief and may echo in privateNote.
const BUILTIN_INTERNAL_LABELS = new Set([
  ...Object.keys(PERSONAS),
  ...Object.values(PERSONAS).map((x) => x.label),
  ...Object.values(LOOKS).map(([key]) => key),
].filter(Boolean).map((x) => x.toLowerCase()));

/**
 * Replaces parenthesized internal persona codes (e.g. `1號(ojou)`, `Seat 3 (streamer)`, `4號（kouhai）`)
 * inside AI settlement thoughts with the seat's displayed name (real player name for human seats,
 * localized character name for AI seats), without modifying the prompts sent to AI.
 */
function displayThought(m, s, raw) {
  if (typeof raw !== 'string' || !raw) return raw ?? '';
  const seatLabels = new Map();
  const labelToSeats = new Map();
  for (let k = 1; k <= m.n; k++) {
    const seatId = s.seats[k - 1];
    const castKey = s.cast?.[seatId];
    const tokens = new Set(
      [castKey, PERSONAS[castKey]?.label, LOOKS[castKey]?.[0], s.pack?.people?.[castKey]?.label]
        .filter((v) => typeof v === 'string' && v.trim())
        .map((v) => v.trim().toLowerCase())
    );
    seatLabels.set(k, tokens);
    for (const tok of tokens) {
      const list = labelToSeats.get(tok) ?? [];
      list.push(k);
      labelToSeats.set(tok, list);
    }
  }
  const show = (k, open, close) => {
    const name = m.person(k)?.name;
    return name ? `${open}${name}${close}` : '';
  };
  // Pass 0: replace any raw internal `seat_N` tokens with the viewer's localized seat number (e.g. `4號`, `Seat 4`).
  let out = raw.replace(/\bseat_(\d{1,2})\b/gi, (full, numStr) => {
    const k = Number(numStr);
    if (k < 1 || k > m.n) return full;
    return m.w('common.seatNo', { n: k });
  });
  // Pass 1: seat-referenced parentheticals like `1號(ojou)`, `Seat 1 (ojou)`, `3號（streamer）`, `2号(senpai)`.
  out = out.replace(
    /((?:Seat\s*|seat_)?(\d{1,2})\s*[號号番번]?)(\s*)([(\uFF08])\s*([^)\uFF09]{1,32})\s*([)\uFF09])/gi,
    (full, prefix, numStr, sp, open, inner, close) => {
      const k = Number(numStr);
      if (k < 1 || k > m.n) return full;
      const tok = inner.trim().toLowerCase();
      if (!BUILTIN_INTERNAL_LABELS.has(tok) && !seatLabels.get(k)?.has(tok)) return full;
      const rep = show(k, open, close);
      return rep ? `${prefix}${sp}${rep}` : prefix;
    }
  );
  // Pass 2: standalone parentheticals matching a unique seat's internal persona label.
  out = out.replace(/([(\uFF08])\s*([^)\uFF09]{1,32})\s*([)\uFF09])/g, (full, open, inner, close) => {
    const tok = inner.trim().toLowerCase();
    const hits = labelToSeats.get(tok);
    if (!hits || hits.length !== 1) return full;
    return show(hits[0], open, close) || full;
  });
  return out;
}

function endOf(m, s) {
  const meId = m.me ? s.seats[m.me - 1] : null;
  const won = m.wolfTeam === (s.winner === 'wolf');
  const count = (f) => s.seats.filter((id) => f(s.revealed[id])).length;
  const left = (f) => s.seats.filter((id) => !s.out.includes(id) && f(s.revealed[id])).length;
  const reason = s.winner === 'good' ? ['end.allWolvesOut', { day: s.day, n: count(isWolf) }]
    : s.n < 9 ? ['end.wolfParity'] : !left((r) => r === 'villager') ? ['end.allVillagersOut', { day: s.day }] : ['end.allSpecialsOut', { day: s.day }];
  const mine = m.dead(m.me);
  let title = null;
  const last = m.votes.at(-1), three = last && last.ballots.length === 3 ? last.ballots.find(([a]) => a === m.me) : null;
  if (mine?.how === 'night' && won && m.role === 'seer' && (s.secret?.checks ?? []).filter((c) => c.seer === meId).length === 2) title = ['earlySeer', 'earlySeer', { day: mine.day }];
  else if (mine?.how === 'night' && won) title = ['earlyExitWin', 'earlyExitWin', { day: mine.day }];
  else if (three && won && three[1] && three[1] === last.out) title = ['lastVote', 'lastVote'];
  else if (three && !won && !m.wolfTeam && last.out !== three[1]) {
    const wolf = m.all.find((k) => isWolf(s.revealed[s.seats[k - 1]]) && !s.out.includes(s.seats[k - 1]));
    if (wolf && three[1] !== wolf) title = [three[1] ? 'wrongLastVote' : 'missingLastVote', 'notVotedOut', { n: wolf }];
  }
  const marked = m.all.find((k) => m.notes.marks[k] === 'w');
  const best = bestThought(s);
  const minds = Object.fromEntries(m.all.map((k) => [k, s.table.events.filter((e) => e.kind === 'thought' && e.speaker === s.seats[k - 1] && e.text).map((e) => ({ d: e.round, night: e.phase === 'night', x: displayThought(m, s, e.text) }))]));
  const seat = (id) => (id ? s.seats.indexOf(id) + 1 : 0);
  const nights = (s.log ?? []).map((x) => ({ d: x.night, guard: seat(x.guard), kill: seat(x.kill), saved: Boolean(x.saved), poison: seat(x.poison), check: x.check ? { n: seat(x.check.target), wolf: x.check.wolf } : null, died: x.died.map(seat) }));
  return { nights, wolf: s.winner === 'wolf', won, reason, title, plain: humanTitle(s, { suspect: marked ? s.seats[marked - 1] : undefined, seat: meId }),
    best: best ? { n: s.seats.indexOf(best.seat) + 1, x: displayThought(m, s, best.text) } : null, minds };
}

export const personaKeys = Object.keys(PERSONAS);
