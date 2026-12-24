// A save's name is a code, so the list can draw the role, the board and the day in whatever
// language the page is in. It is written from what the player has read, not from where the rules
// are: a save must not say that somebody died before the page does.
//   wf1|12|advanced|wolf|4|2|n|o|k3f9a2c|ks   players, level, role, own seat, day, d day n night e
//   end, state, the thread it was played on, k kept by the game s stopped by the player
// The version before reads the first eight parts and no others.
import { PACK_LIMITS } from './packs.mjs';

const TAG = 'wf1';
const LEVELS = ['easy', 'standard', 'advanced'];
const ROLES = ['wolf', 'wolfking', 'whitewolf', 'seer', 'witch', 'hunter', 'guard', 'villager'];

/** The name before a match is dealt. */
export const LOBBY = `${TAG}|lobby`;
/** state: '' playing, 'o' out, 'w' won, 'l' lost. */
export const saveName = ({ players, level, role, seat, day, when, state = '', thread = '', kept = false, stopped = false }) => [TAG, players, level, role, seat, day, when, state, thread, (kept ? 'k' : '') + (stopped ? 's' : '')].join('|');

export function readSaveName(label) {
  const [tag, players, level, role, seat, day, when, state, thread = '', flags = ''] = String(label ?? '').split('|');
  if (tag !== TAG || !ROLES.includes(role) || !LEVELS.includes(level) || !['d', 'n', 'e'].includes(when)) return null;
  const n = Number(players), me = Number(seat), d = Number(day);
  if (![n, me, d].every(Number.isInteger)) return null;
  return { players: n, level, role, seat: me, day: d, when, state, thread, kept: flags.includes('k'), stopped: flags.includes('s') };
}

/** One way a match was played on: the match, and a mark of its own. Going back to an earlier save
 * starts another, or leaving that one would write over how far the first had come. */
export const newThread = (match) => (match ? `${match.slice(-8)}.${Math.random().toString(36).slice(2, 8)}` : '');
export const sameMatch = (thread, match) => Boolean(thread && match) && thread.split('.')[0] === match.slice(-8);

/** How many slots the game itself uses for one match: with one more each time the player goes back,
 * the saves would soon be full. The player's own saves are not counted and never written over. */
export const KEPT_PER_MATCH = 2;
/** Where the match on the table is kept when the player goes to another: { key, thread }, key null for
 * a free slot. Never the save being opened (except), which goes on as the thread it has. */
export function keepPlan(rows, thread, except = null) {
  if (!thread) return { key: null, thread };
  const [match] = thread.split('.'), name = (x) => readSaveName(x.label);
  const kept = rows.filter((x) => !x.current && !x.unsettled && name(x)?.kept && sameMatch(name(x).thread, match)).sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
  const usable = kept.filter((x) => x.key !== except), own = usable.find((x) => name(x).thread === thread);
  if (own) return { key: own.key, thread };
  return { key: kept.length >= KEPT_PER_MATCH ? usable.at(-1).key : null, thread: kept.some((x) => name(x).thread === thread) ? newThread(match) : thread };
}
/** The match on the table is kept first; what replaces it (then) runs only once that is done. */
export async function keepThen(slots, plan, label, then) {
  await slots.saveAs(plan.key ?? undefined, { label, overwrite: Boolean(plan.key) });
  return then();
}

/** What a whole match may need. A long twelve-seat match with every speech at its limit takes up to
 * 268 KB while a turn is being written, when the old copy and the new one are both kept. */
export const ROOM_FOR_A_MATCH = 270 * 1024;
/** What a match dealt with a character pack needs on top: its copy of the pack, twice for the same
 * reason, and at its full size, since a text may not compress at all. */
export const ROOM_FOR_A_PACK = 2 * PACK_LIMITS.bytes + 8 * 1024;
/** Whether the store may not hold this match to its end. rows: game.slots.list(), key: the slot
 * being played (null before it has one), total: the store's bytes, null when the host does not say;
 * pack: the match keeps a character pack. */
export const lowRoom = (rows, key, total, pack = false) => Number.isFinite(total) && total - rows.reduce((a, r) => a + (r.key === key ? 0 : r.bytes ?? 0), 0) < ROOM_FOR_A_MATCH + (pack ? ROOM_FOR_A_PACK : 0);

/** "Dec 21, 23:08", with the year once it is not this one. */
export function saveTime(at, lang, now = Date.now()) {
  const d = new Date(at), same = d.getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(lang, { ...(same ? {} : { year: 'numeric' }), month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
}
