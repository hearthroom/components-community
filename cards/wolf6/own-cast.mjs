// The cast the player picks: anyone of the packs that are on and of the game's own twelve, and who
// the player is. The page draws who sits down (here); the deal checks them again and seats them
// (rules.mjs, readMix() in packs.mjs). The table always wears the game's own look: the colours of
// one work do not go with the people of another.
import { PACK_LIMITS, bytesOf } from './packs.mjs';

const nick = (p) => p.label.toLowerCase();

/** Everyone there is to pick: { id, from, label, person, small }. from: the pack's id, '' for the game's
 * own, who have no person here: the page knows their names and faces. own: PERSONAS. */
export const peopleOf = (packs, own) => [
  ...packs.flatMap((k) => k.people.map((p) => ({ id: `${k.id}:${p.key}`, from: k.id, label: p.label, person: p, small: Boolean(k.small) }))),
  ...Object.keys(own).map((key) => ({ id: key, from: '', label: own[key].label, person: null, small: false })),
];

/** What of the setup counts right now. setup: { picks: ids for the table, mine: id | null }, as it
 * was stored: people of a pack that is off are left out here and stay in the setup.
 * clash: id → the person already picked under the same nickname, which the seats could not tell apart. */
export function pickedNow(people, { picks, mine } = {}) {
  const at = new Map(people.map((p) => [p.id, p])), used = new Map();
  const take = (id) => { const p = at.get(id); if (!p || used.has(nick(p))) return null; used.set(nick(p), p); return p; };
  const me = take(mine), table = (Array.isArray(picks) ? picks : []).map(take).filter(Boolean);
  const clash = new Map(people.flatMap((p) => { const o = used.get(nick(p)); return o && o !== p ? [[p.id, o]] : []; }));
  return { picks: table, mine: me, clash };
}

/** Who sits down: { ids, mine }, n of them. Those picked come first; too many are drawn from, and the
 * seats left go to people of the works picked from, then to anyone. A player who picked nobody to
 * be is one of those drawn, never one picked for the table. */
export function seatTable(people, { picks, mine, n, random = Math.random }) {
  const mixed = (l) => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const now = pickedNow(people, { picks, mine }), works = new Set([now.mine, ...now.picks].filter(Boolean).map((p) => p.from));
  const table = mixed(now.picks).slice(0, n - 1), here = [...(now.mine ? [now.mine] : []), ...table], names = new Set(here.map(nick)), chosen = new Set(now.picks);
  // Those picked but not drawn come last: "8 of 10" does not put a ninth in the player's seat, unless
  // the player picked everyone there is.
  const rest = mixed(people.filter((p) => !chosen.has(p)));
  for (const p of [...rest.filter((x) => works.has(x.from)), ...rest, ...mixed(now.picks)]) if (here.length < n && !names.has(nick(p))) { here.push(p); names.add(nick(p)); }
  return { ids: here.map((p) => p.id), mine: (now.mine ?? here[table.length]).id };
}

/** What the deal is given: the people who sit down and the lines between them, within the size one
 * pack may have. What goes first when it is too much: those lines, then a person's own, the longest
 * first, then the end of the descriptions. The voice always goes along whole. */
export function mixFrom(packs, ids, mine) {
  const people = ids.map((id) => {
    const [from, key] = id.includes(':') ? id.split(':') : ['', id];
    return { from, key, ...packs.find((k) => k.id === from)?.people.find((p) => p.key === key) };
  });
  const bonds = packs.flatMap((k) => k.bonds.map((b) => ({ ...b, who: `${k.id}:${b.who}`, about: `${k.id}:${b.about}` }))).filter((b) => ids.includes(b.who) && ids.includes(b.about)).slice(0, PACK_LIMITS.bonds);
  const mix = { people, bonds, mine: mine ?? null }, over = () => bytesOf(mix) > PACK_LIMITS.bytes;
  while (over() && bonds.length) bonds.pop();
  for (const p of people.filter((x) => x.lines).sort((a, b) => bytesOf(b.lines) - bytesOf(a.lines))) if (over()) delete p.lines;
  // Still too much takes a table of people who all fill every field: then the short descriptions on
  // the page are cut, which is enough for any twelve.
  if (over()) for (const p of people) if (p.style) p.style = Object.fromEntries(Object.entries(p.style).map(([l, t]) => [l, [...t].length > 20 ? [...t].slice(0, 19).join('') + '…' : t]));
  return mix;
}

/** Which work of the list is on screen: the last whose name has reached the bar above it, and at the
 * end of the list the last of all, which may be too short to get there. names: { k, top } in order;
 * scrolled, left: how far the list has gone and how far it can still go. */
export const workOnScreen = (names, edge, { scrolled, left }) => (scrolled > 0 && left < 2 ? names.at(-1) : names.filter((x) => x.top <= edge).at(-1) ?? names[0])?.k;
