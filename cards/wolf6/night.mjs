// How long the page spends on each role at night.
//
// The first night hides nobody: every seat is in, every potion is full. There the page follows the
// rules: a part ends when its answers are in, and stays long enough to be read.
//
// From the second night on the page plays every role on the board in order, for a time worked out
// from the board and from times the player has already seen, whatever the rules are doing. So neither
// the words nor the clock tells who is out, what the witch has left or whether the pack talked twice.
import { SLOW_S } from './waiting.mjs';

// A short answer took 16 s on average in two real twelve-seat matches (6 to 48 s, 2026-12-22).
export const CALL_MS = 16000;
const LEAST_MS = 6000, MOST_MS = 30000, STUCK_MS = 48000;
// The default counts as this many answers, so one odd answer does not set a whole night. Only the
// latest answers count: a seat may have been moved to another model, or its line may have sped up.
const PRIOR = 1, LATEST = 12;
// The pack answers one seat after another, once or twice over. The plan counts a little less than
// the middle: a long night then ends on 'almost dawn' instead of every short one being drawn out.
const TALKS = 1.5, PLANNED = 1.2;
const SWING = 0.12;
/** The least a part of the first night is on the page. */
export const SEEN_MS = 3500;

/** The time of one short answer in this match, from times the player has seen: { n, ms } is n
 *  seats answering one after another (votes, running for sheriff, the parts of the first night). */
export function paceOf(samples) {
  let ms = CALL_MS * PRIOR, n = PRIOR;
  for (const x of [...samples].reverse()) {
    if (n - PRIOR >= LATEST) break;
    ms += Math.min(STUCK_MS * x.n, x.ms); n += x.n; }
  return Math.round(Math.min(MOST_MS, Math.max(LEAST_MS, ms / n)));
}

/** The night's parts. wolves is how many the board was dealt, never how many are left; pack is how
 *  long their part of the first night took. */
export function planNight({ order, wolves, pace, pack = 0, random }) {
  const talk = pace * wolves * PLANNED, ms = (step) => (step !== 'wolves' ? pace : pack ? (Math.min(pack, 2 * talk) + talk) / 2 : talk);
  return order.map((step) => ({ step, ms: Math.round(ms(step) * (1 - SWING + 2 * SWING * random())) }));
}

/** The answers of the seats that are out: parts nobody plays any more, and wolves of the pack. When a
 *  night runs over its plan, dawn comes this much after the rules are done, as it would with those
 *  seats still in. */
export function absentMs({ parts = 0, wolves = 0 }, pace, random) {
  let sum = 0;
  for (let i = parts + (random() < TALKS - 1 ? 2 : 1) * wolves; i > 0; i--) sum += Math.min(STUCK_MS, pace * Math.exp(0.9 * (random() + random() + random() - 1.5) - 0.1));
  return Math.round(sum);
}

/**
 * One night on the page. own is the step the player acts in tonight, or null; its part opens when
 * the rules reach it and closes when they leave it. follow: the first night. absent: see absentMs.
 * at is the part to begin with (a reload, which also says so with resumed).
 */
export function createNight({ plan, at = 0, own = null, now, follow = false, absent = 0, resumed = false }) {
  let since = now, open = false, over = false, slow = false, done = null, whole = !resumed, skipping = false;
  const names = plan.map((x) => x.step), took = [];
  return {
    /** engine: the index of the step the rules are on, or plan.length once their night is done.
     *  holding: the player is still reading their own result. fast: the player skips to dawn, which
     *  drops the planned times. alive: they are still in the match, so the seats that are out are
     *  waited for all the same, or the skip would tell of them. Returns whether the view changed. */
    tick(clock, { engine, holding = false, fast = false, alive = false }) {
      const was = `${at}|${open}|${over}|${slow}|${skipping}`;
      open = false;
      // An older save of the same night was opened: the clock had gone past the player's part, and
      // the rules are back at or before it.
      const mine = names.indexOf(own);
      if (mine >= 0 && at > mine && engine <= mine) { at = mine; since = clock; }
      while (at < plan.length) {
        if (names[at] === own) {
          if (engine < at) break;
          if (engine === at || holding) { open = true; break; }
        } else if (follow) {
          if (engine < at + 1 || clock - since < SEEN_MS) break;
          if (whole) took.push({ step: names[at], ms: clock - since });
        } else if (!fast && clock - since < plan[at].ms) break;
        at++; since = clock; whole = true;
      }
      done = engine >= plan.length ? done ?? clock : null;
      over = at >= plan.length && done !== null && ((fast && !alive) || clock - done >= absent);
      skipping = Boolean(fast) && at >= plan.length;
      // Past the first night, only where nobody is named: a named part lasts as planned. The
      // player's own is as long as they like. A pack takes longer than one seat.
      const waits = follow ? !open : at >= plan.length || (names[at] === own && !open);
      slow = !over && waits && clock - since >= Math.max(SLOW_S * 1000, follow && at < plan.length ? plan[at].ms * 1.5 : 0);
      return was !== `${at}|${open}|${over}|${slow}|${skipping}`;
    },
    /** step: the role whose part is playing, or null while the night just goes on.
     *  mine: it is the player's own part. over: dawn may come. order, at: the board's parts and how
     *  far the page has come. wait: why nobody is named, 'soon' before the player's own part or
     *  'dawn' after the last one, 'fast' when the player skips there: which parts are done is then
     *  not known, so the order is left out. slow: that wait has been a long one. skip: a player who
     *  is still in may skip. Not before their own part: how soon that came would tell who is out. */
    view: () => {
      const step = at < plan.length && (names[at] !== own || open) ? names[at] : null;
      return { step, mine: open, over, order: skipping ? null : names, at, wait: step ? null : skipping ? 'fast' : at >= plan.length ? 'dawn' : 'soon', slow, skip: !follow && at > names.indexOf(own) };
    },
    reached: (step) => names.indexOf(step) < at || (names[at] === step && (step !== own || open)),
    /** What to store so that a reload goes on from the same part. */
    keep: () => ({ plan, at, absent }),
    /** How long the parts of the first night were on the page, the player's own left out. */
    took: () => took,
  };
}
