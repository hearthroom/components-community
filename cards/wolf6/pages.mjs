// The match as pages the player turns. A page is one public line that matters (beatsOf) or the
// table as it stands now ('live': a question to the player, the night, a wait, the end).
//   seen: the last page read; everything the page shows stops there (facts.mjs)
//   at:   the page on screen, a line's seq or 'live'
// AI seats play one page ahead of the reader and then wait, so a speech is ready when the reader
// turns to it and nothing costs credits that the reader has not caught up with.
import { boardOf, current, isHuman, nightSteps, WOLF_TEAM } from './rules.mjs';
import { beatsOf } from './facts.mjs';

const viewerOf = (s, seat) => (seat !== undefined ? seat : (s.human ?? null));
const ownLine = (s, e, seat) => { const me = viewerOf(s, seat); return Boolean(me) && e.speaker === me; };
const nextOf = (s, seq) => beatsOf(s).find((e) => e.seq > seq);

export const startPages = () => ({ seen: 0, at: 'live' });

/** Pages waiting that the player has not turned to. */
export const unread = (s, p, { seat } = {}) => beatsOf(s).filter((e) => e.seq > p.seen && !ownLine(s, e, seat)).length;

/** After the match moved: what the player said needs no reading, and a player waiting on the live
 * page is taken to what just came. A player reading a page stays on it. fast: follow the newest. */
export function settle(s, p, { fast = false, seat } = {}) {
  let { seen, at } = p;
  if (fast) {
    const last = beatsOf(s).at(-1);
    return last && last.seq > seen ? { seen: last.seq, at: last.seq } : p;
  }
  let e = nextOf(s, seen);
  while (e && ownLine(s, e, seat)) { seen = e.seq; e = nextOf(s, seen); }
  if (e && at === 'live') seen = at = e.seq;
  return seen === p.seen && at === p.at ? p : { seen, at };
}

/** Next: the page after this one, then the next one not read, then the live page. */
export function forward(s, p, { seat } = {}) {
  if (p.at === 'live') return settle(s, p, { seat });
  const e = nextOf(s, p.at);
  if (!e) return { ...p, at: 'live' };
  if (e.seq <= p.seen) return { ...p, at: e.seq };
  return settle(s, { ...p, at: 'live' }, { seat });
}
/** Back: the page before this one. The table's facts stay as they are. */
export function back(s, p) {
  const read = beatsOf(s).filter((e) => e.seq <= p.seen && (p.at === 'live' || e.seq < p.at));
  return read.length ? { ...p, at: read.at(-1).seq } : p;
}
/** Straight to a page already read. */
export const open = (s, p, seq) => (seq <= p.seen && beatsOf(s).some((e) => e.seq === seq) ? { ...p, at: seq } : p);
/** To the newest: every page counts as read. */
export function toLatest(s, p) {
  const last = beatsOf(s).at(-1);
  return { seen: Math.max(p.seen, last?.seq ?? 0), at: 'live' };
}

/** Whether an AI seat may play now. The night waits for its own page: its clock starts there. */
export function mayRun(s, p, { paused = false, fast = false, seat } = {}) {
  const a = current(s);
  if (paused || !a || isHuman(s, a.seat)) return false;
  if (s.phase === 'night') return p.at === 'live' && unread(s, p, { seat }) === 0;
  return fast || unread(s, p, { seat }) === 0;
}

/** Where to open a saved match: the last page read on this device. fresh: this device has no
 * record of the match, so it opens on the newest page and the page says so. */
export function resumePages(s, saved, { seat } = {}) {
  const beats = beatsOf(s);
  const last = beats.at(-1)?.seq ?? 0;
  if (!Number.isFinite(saved?.seen)) return { seen: last, at: last || 'live', fresh: true };
  const seen = Math.min(saved.seen, last);
  // Left waiting for the next one: still waiting, or on it if it has come. A page left open for
  // reading stays open, whatever has come since.
  if (saved.at === 'live') return settle(s, { seen, at: 'live' }, { seat });
  return { seen, at: beats.findLast((e) => e.seq <= seen)?.seq ?? 'live' };
}

/** Where to open a match loaded from a save. The notes are kept per match, so after an older or newer
 * save of it they tell of the one just left: they hold only for a page of the day in the save's name.
 * Otherwise the name says where: its night, or the newest page of its day. name: { day, when }. */
export function loadedPages(s, saved, name, { seat } = {}) {
  const beats = beatsOf(s), upTo = (day) => beats.findLast((e) => e.round <= day)?.seq ?? 0;
  if (!name || (name.when !== 'n' && name.when !== 'd')) return resumePages(s, saved, { seat });
  if (name.when === 'n') return resumePages(s, { seen: upTo(name.day - 1), at: 'live' }, { seat });
  const page = Number.isFinite(saved?.seen) ? beats.findLast((e) => e.seq <= saved.seen) : null;
  const newest = upTo(name.day), r = page?.round === name.day ? resumePages(s, saved, { seat }) : { seen: newest, at: newest || 'live' };
  // Saved before the player went on into the night that has come since: the night waits behind this page.
  return r.at === 'live' && s.phase === 'night' && r.seen ? { ...r, at: r.seen } : r;
}

/** Whether a dealt match has not begun its first night: nobody has done a part of it. A guard's part
 * leaves no line in the record, so this reads the night itself. */
export function notEntered(s) {
  if (s.phase !== 'night' || s.day !== 1 || s.night.step !== nightSteps(s.n, s.level)[0]) return false;
  const board = boardOf(s.n, s.level), { pending, picks, packRound } = s.secret;
  if (s.night.step !== 'wolves') return pending.length === 1 && !Object.keys(picks).length;
  return packRound === 1 && !Object.keys(picks).length && pending.length === WOLF_TEAM.reduce((a, r) => a + (board[r] ?? 0), 0);
}

/** What the live page is. Only the kind of wait is told for an AI seat's choice (a shot, the
 * badge), never whose: a hunter that holds its shot stays unnamed. */
export function livePage(s, { seat } = {}) {
  if (s.phase === 'lobby') return { kind: 'setup' };
  if (s.phase === 'end') return { kind: 'end' };
  if (s.phase === 'night') return { kind: 'night' };
  const a = current(s);
  if (!a) return { kind: 'wait', seat: null };
  const me = viewerOf(s, seat), mine = Boolean(me) && a.seat === me && isHuman(s, me);
  if (a.kind === 'vote') {
    const votes = Boolean(me) && isHuman(s, me) && s.step.order.includes(me);
    return { kind: votes && !s.voted.includes(me) ? 'vote' : 'voting', why: a.why, cands: s.step.cands, mayVote: votes, ready: mine };
  }
  if (a.kind === 'run') {
    const ask = Boolean(me) && isHuman(s, me) && s.step.order.includes(me) && !(me in (s.secret?.runs ?? {}));
    return { kind: ask ? 'ask' : 'askwait', why: a.why };
  }
  if (a.kind === 'speak') return mine ? { kind: 'compose', why: a.why } : { kind: 'wait', seat: a.seat, why: a.why };
  return mine ? { kind: a.why === 'direction' ? 'order' : 'pick', why: a.why } : { kind: 'wait', seat: null };
}

/** The night this device was still showing (its notes), if the match opened goes on with it. The notes
 * are kept per match: for an older or newer save of that match they tell of the one just left, so
 * when a save is opened, its name says whether the player was still in the night (when: 'n'). */
export const nightLeft = (night, s, when) => (night && night.day === s.day && (when === undefined || when === 'n') ? night : null);
