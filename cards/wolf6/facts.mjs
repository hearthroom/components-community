// What the player's seat knows at the page they have read up to. The rules run ahead of the
// reader (the next speech, a vote already counted, a death not yet announced), so every screen,
// save name and warning reads the match from here and never from the state itself: the lines the
// seat may see, up to the first page it has not read.
import { isWolf, VOTE_WHY } from './rules.mjs';
import { claimIn } from './talk.mjs';

const PAGE_ACTIONS = new Set(['campaign', 'withdraw', 'sheriff', 'tie', 'badge-lost', 'dawn', 'exile', 'explode', 'shot', 'claw', 'badge']);
const RESULTS = new Set(['exile', 'tie', 'sheriff', 'badge-lost']);
const isSpeech = (e) => e.kind === 'speech' || e.kind === 'pass';
const isResult = (e) => RESULTS.has(e.action?.kind) && VOTE_WHY.includes(e.action.meta?.why);

/** The public lines that each make a page: a speech, an election step, a result, a death. */
export const beatsOf = (s) => s.table.events.filter((e) => e.channel === 'public' && (isSpeech(e) || PAGE_ACTIONS.has(e.action?.kind)));

/** The last line the reader may know of: the one before the first page not read, or all of them. */
export function limitOf(s, seen) {
  const next = beatsOf(s).find((e) => e.seq > seen);
  return next ? next.seq - 1 : Infinity;
}

/** The match as far as the reader has read it, for the advisor: it may know no death, badge or line
 * that the page has not told yet. */
export function asRead(s, seen, { seat } = {}) {
  const f = factsOf(s, seen, { seat }), gone = new Set(f.out.map((d) => d.seat)), limit = limitOf(s, seen);
  return { ...s, day: f.day || s.day, sheriff: f.sheriff, out: s.out.filter((id) => gone.has(id)), deaths: s.deaths.filter((d) => gone.has(d.seat)),
    table: { ...s.table, events: s.table.events.filter((e) => e.seq <= limit) } };
}

const said = new Map();
function claimOf(text, lang, exploded) {
  const key = `${lang}|${exploded ? 1 : 0}|${text}`;
  if (!said.has(key)) {
    if (said.size > 400) said.clear();
    said.set(key, claimIn(text, lang, { exploded }));
  }
  return said.get(key);
}

// The seats a public line puts out.
function deathsIn(e, seat) {
  const k = e.action?.kind, m = e.action?.meta;
  const base = { day: e.round, seq: e.seq };
  if (k === 'dawn') return m.out.map((n) => ({ seat: seat(n), how: 'night', ...base }));
  if (k === 'exile' && e.action.target) return [{ seat: e.action.target, how: 'vote', ...base }];
  if (k === 'explode') return [{ seat: e.action.target, how: 'explode', ...base }];
  if (k === 'shot' || k === 'claw') return [{ seat: e.action.target, how: k, by: seat(m.by), ...base }];
  return [];
}
// What a public line does to the badge: a holder, nobody (lost), or undefined when it leaves it.
function badgeIn(e) {
  const k = e.action?.kind;
  if (k === 'sheriff' || k === 'badge') return e.action.target ?? null;
  if (k === 'badge-lost' || (k === 'explode' && ['campaign', 'sheriffpk'].includes(e.phase))) return null;
  return undefined;
}

/**
 * @param {object} s the match state
 * @param {number} seen the last page read (its line's seq)
 * @param {{ over?: boolean, seat?: string | null }} [options] over: the reader is on the page that shows the end; seat: the seat viewing the match
 */
export function factsOf(s, seen, { over = false, seat: viewer } = {}) {
  const me = viewer !== undefined ? viewer : (s.human ?? null);
  const seat = (n) => s.seats[n - 1];
  const channels = me ? (s.table.seats.find((x) => x.seatId === me)?.channels ?? ['public']) : ['public'];
  const limit = limitOf(s, seen);
  const mine = s.table.events.filter((e) => e.seq <= limit && channels.includes(e.channel));
  const open = mine.filter((e) => e.channel === 'public');
  const later = s.table.events.filter((e) => e.seq > limit && e.channel === 'public');
  const dropped = s.table.evictedThroughSeq > 0;

  const out = open.flatMap((e) => deathsIn(e, seat));
  if (dropped) {
    // A death whose line the table no longer holds was read long ago.
    const told = new Set([...out, ...later.flatMap((e) => deathsIn(e, seat))].map((d) => d.seat));
    out.unshift(...s.deaths.filter((d) => !told.has(d.seat)).map((d) => ({ seat: d.seat, how: d.how, day: d.day, seq: 0, ...(d.by ? { by: seat(d.by) } : {}) })));
  }
  const gone = new Set(out.map((d) => d.seat));
  const exploded = new Set(out.filter((d) => d.how === 'explode').map((d) => d.seat));

  let sheriff = null, badgeLost = false;
  const badge = open.filter((e) => badgeIn(e) !== undefined).at(-1);
  if (badge) { sheriff = badgeIn(badge); badgeLost = !sheriff; }
  else if (dropped) {
    const next = later.find((e) => badgeIn(e) !== undefined);
    if (!next) ({ sheriff, badgeLost } = s);
    else if (next.action.kind === 'badge') sheriff = seat(next.action.meta.by);
  }
  let running = null;
  for (const e of open) {
    if (e.action?.kind === 'campaign') running = e.action.meta.cands.map(seat);
    else if (e.action?.kind === 'withdraw') running = running?.filter((id) => !e.action.meta.seats.includes(s.seats.indexOf(id) + 1)) ?? null;
    else if (badgeIn(e) !== undefined) running = null;
  }

  const last = {};
  const rows = open.filter(isSpeech).map((e) => {
    const text = e.kind === 'speech' ? e.text : '';
    const meta = e.action?.kind === 'claim' ? e.action.meta : null;
    const row = {
      seq: e.seq, seat: e.speaker, day: e.round, phase: e.phase, text, auto: e.action?.kind === 'auto',
      suspect: e.target ?? null,
      claim: text ? claimOf(text, s.lang, exploded.has(e.speaker)) : null,
      check: meta?.seat ? { seat: meta.seat, result: meta.result } : null,
      // Word for word what the seat said the day before.
      same: Boolean(text) && e.phase === 'day' && last[e.speaker]?.day === e.round - 1 && last[e.speaker].text === text,
    };
    if (e.phase === 'day') last[e.speaker] = { day: e.round, text };
    return row;
  });

  // Every count ends in one result line; the counts whose line is gone are the oldest.
  const unseen = later.filter(isResult).length;
  const counted = s.votes.slice(0, s.votes.length - unseen);
  const lines = open.filter(isResult);
  const votes = counted.map((v, i) => {
    const line = lines[lines.length - counted.length + i];
    return { day: v.day, why: v.why, seq: line?.seq ?? 0, out: v.out ? seat(v.out) : null,
      tied: line?.action.kind === 'tie' ? line.action.meta.tied.map(seat) : [],
      ballots: v.ballots.map(([a, b]) => ({ from: seat(a), to: b ? seat(b) : null })) };
  });

  // Roles this seat is sure of. A side (wolf or good) where only that is certain.
  const known = {};
  const learn = (id, x) => { known[id] = { ...known[id], ...x }; };
  for (const e of mine) if (e.action?.kind === 'check') learn(e.action.target, { side: e.action.meta.result, from: 'check' });
  for (const id of exploded) {
    const claw = out.some((d) => d.how === 'claw' && d.by === id);
    learn(id, { side: 'wolf', ...(claw ? { role: 'whitewolf' } : {}), from: 'explode' });
  }
  const role = me ? (s.secret?.roles?.[me] ?? null) : null;
  if (isWolf(role)) for (const id of s.seats) if (id !== me && isWolf(s.secret?.roles?.[id])) learn(id, { side: 'wolf', role: s.secret.roles[id], from: 'pack' });
  if (role && me) learn(me, { side: isWolf(role) ? 'wolf' : 'good', role, from: 'self' });
  const ended = over && s.phase === 'end' && limit === Infinity;
  if (ended) for (const id of s.seats) learn(id, { side: isWolf(s.revealed[id]) ? 'wolf' : 'good', role: s.revealed[id], from: 'end' });

  return {
    me, role: role ?? null, seats: s.seats, cast: s.cast,
    day: open.at(-1)?.round ?? 0,
    out, alive: s.seats.filter((id) => !gone.has(id)), iAmOut: Boolean(me) && gone.has(me),
    sheriff, badgeLost, running, rows, votes, known,
    winner: ended ? s.winner : null,
  };
}

/** How many seats point at each seat in one day's speeches, a seat counted once by its last word. */
export function suspicion(facts, day = facts.day, phases = ['day', 'pk']) {
  const by = {};
  for (const r of facts.rows) if (r.day === day && phases.includes(r.phase) && r.suspect) by[r.seat] = r.suspect;
  const count = {};
  for (const [from, to] of Object.entries(by)) (count[to] ??= []).push(from);
  return count;
}
