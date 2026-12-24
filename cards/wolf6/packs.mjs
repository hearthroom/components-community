// Character packs: the author's DLCs that put another work's cast at the table. A pack changes who
// sits there and how they sound, never the rules, the guide or what a seat is told about the match.
// A DLC carries one display rule whose replacement is a small script (scripts/build-wolf-pack.mjs
// writes it) that adds the pack to the list window.__wolf6Packs. The platform runs it before the game starts.
// The format is written down in docs/character-packs.md.
//
// The rule goes away when the DLC is turned off and changes when it is updated, so a match never
// reads the pack again after the deal: castFrom() copies what the match uses into its state.
// Written out here, not imported: rules.mjs reads this file, and the build script runs it alone.

export const PACK_FORMAT = 1;
/** A pack has exactly as many people as the game's own cast: the deal then draws the same numbers. */
export const PACK_PEOPLE = 12;
export const PACK_LANGS = ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko'];
export const LINE_KINDS = ['out', 'win', 'voted'];
export const BOND_KINDS = ['out', 'voted', 'win'];
export const PACK_BACKGROUNDS = ['day', 'night', 'daySoft', 'nightSoft'];
/** The cast the player picks (own-cast.mjs), where a pack's id would stand: no pack can have it. */
export const MIX = '*';
// label and play are the only words of a pack an AI seat reads.
// bytes: the whole pack as JSON. A match keeps a copy of it, and all saves share 1 MB (save-name.mjs).
export const PACK_LIMITS = { label: 14, play: 240, name: 24, style: 60, line: 120, bonds: 24, url: 300, bytes: 32 * 1024 };

// The colours a pack may set. The text colours stay the game's own, so the check below can tell
// whether every text still reads on the pack's surfaces.
export const THEME_KEYS = ['bg', 'paper', 'raise', 'field', 'soft', 'line', 'foot', 'bar0', 'bar', 'bar2', 'bar3', 'barl'];
const INK = {
  day: { on: ['paper', 'raise', 'field'], ink: ['#231912', '#523f2d', '#a32413', '#27488f', '#a5162a', '#a01560', '#93310a', '#6a32b4', '#006070', '#4f5a00', '#1b569c', '#4d5268'] },
  night: { on: ['paper', 'raise', 'field'], ink: ['#eceaf0', '#b1b6cc', '#ff9a86', '#a9c3ff', '#ff96a0', '#ff9ed0', '#ffa988', '#ccb0ff', '#74dcec', '#d3dc72', '#96c6ff', '#c3c8d8'] },
};
const BAR_INK = ['#fbf2e2', '#d6c5ab'], BAR_INK_NIGHT = ['#eef0f8', '#b9c0d8'];

const KEY = /^[a-z][a-z0-9_]{0,31}$/, HEX = /^#[0-9a-f]{6}$/i;
// Only the platform's own library: a picture somewhere else can go or change without notice.
// The library has had other names, which matches dealt then still hold.
const LIBRARY = 'https://assets.arkolink.com/', ADDRESS = /^https:\/\/assets\.[\w-]+\.com\/[\w\-./%~]+$/, NAMED = /^https:\/\/assets\.[\w-]+\.com\//;
const lum = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

// A pack with `small` has a second, small picture of everyone beside the portrait: x.webp and
// x-s.webp. The setup page may show a hundred faces at once, and a portrait is ten times as heavy.
const WEBP = /\.webp$/;
export const smallArt = (p, small) => (small ? { ...p, art: p.art.replace(WEBP, '-s.webp') } : p);

class Bad extends Error {}
const why = (e) => (e instanceof Error ? e.message : 'it cannot be read');
const need = (ok, what) => { if (!ok) throw new Bad(what); };
const isObject = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
// One line of plain text: no line breaks or control characters, which a seat's brief could be split by,
// none that hide or turn the text round, and no half of a pair, which cannot be put in an address
// (initialArt). The two joiners stay: emoji and some scripts are written with them.
const UNSEEN = /(?![\u200c\u200d])[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}]/u;
const text = (x, max, at) => { need(typeof x === 'string' && x.replace(/[\p{Default_Ignorable_Code_Point}\u2800]/gu, '').trim() && [...x].length <= max && !UNSEEN.test(x), at); return x.trim(); };
const words = (x, max, at) => { need(isObject(x), at); return Object.fromEntries(PACK_LANGS.map((l) => [l, text(x[l], max, `${at}.${l}`)])); };
const address = (x, at) => { need(typeof x === 'string' && x.length <= PACK_LIMITS.url && ADDRESS.test(x), at); return x; };
const picture = (x, at) => { need(address(x, at).startsWith(LIBRARY), at); return x; };

function theme(raw) {
  if (raw === undefined || raw === null) return null;
  need(isObject(raw), 'theme');
  const out = {};
  for (const time of ['day', 'night']) {
    need(isObject(raw[time]), `theme.${time}`);
    out[time] = {};
    for (const k of THEME_KEYS) if (raw[time][k] !== undefined) { need(HEX.test(raw[time][k]), `theme.${time}.${k}`); out[time][k] = raw[time][k].toLowerCase(); }
    for (const k of INK[time].on) if (out[time][k]) for (const c of INK[time].ink) need(contrast(c, out[time][k]) >= 4.5, `theme.${time}.${k}: ${c} does not read on it`);
    for (const k of ['bar', 'bar2', 'bar3']) if (out[time][k]) for (const c of time === 'day' ? BAR_INK : BAR_INK_NIGHT) need(contrast(c, out[time][k]) >= 4.5, `theme.${time}.${k}: ${c} does not read on it`);
  }
  return out;
}

export const bytesOf = (x) => new TextEncoder().encode(JSON.stringify(x)).length;
const lines = (x, at) => Object.fromEntries(LINE_KINDS.map((k) => [k, words(x?.[k], PACK_LIMITS.line, `${at}.lines.${k}`)]));
function person(p, at, url) {
  need(isObject(p) && typeof p.key === 'string' && KEY.test(p.key), `${at}.key`);
  need(/^[A-Za-z][A-Za-z .'-]*$/.test(p.label ?? ''), `${at}.label`);
  need(HEX.test(p.color ?? ''), `${at}.color`);
  return { key: p.key, label: text(p.label, PACK_LIMITS.label, `${at}.label`), play: text(p.play, PACK_LIMITS.play, `${at}.play`), color: p.color, art: url(p.art, `${at}.art`),
    name: words(p.name, PACK_LIMITS.name, `${at}.name`), style: words(p.style, PACK_LIMITS.style, `${at}.style`) };
}
// Two people under one key or one nickname could not be told apart, by the game or by a seat.
function apart(keys, labels) {
  need(new Set(keys).size === keys.length, 'people: a key is used twice');
  need(new Set(labels.map((l) => l.toLowerCase())).size === labels.length, 'people: a label is used twice');
}
function bondsOf(list, ids) {
  const keys = new Set(ids);
  need(Array.isArray(list) && list.length <= PACK_LIMITS.bonds, 'bonds');
  return list.map((b, i) => {
    const at = `bonds[${i}]`;
    need(isObject(b) && keys.has(b.who) && keys.has(b.about) && b.who !== b.about, at);
    need(BOND_KINDS.includes(b.when), `${at}.when`);
    return { who: b.who, about: b.about, when: b.when, text: words(b.text, PACK_LIMITS.line, `${at}.text`) };
  });
}

/** A pack as the game uses it, with everything it does not know left out: { pack } or
 * { why: 'newer' | 'broken', at }. A theme whose texts would not read is dropped with the
 * backgrounds, not the pack. dealt: the pack is one a match was dealt with. A save may run its deal
 * again, so that one keeps the addresses of its day, wherever the library was then. */
export function readPack(given, { dealt = false } = {}) {
  const url = dealt ? address : picture;
  // Read once, as plain data: what is checked below is then what the page and the deal use. A value
  // that changes between two reads or throws, and a list with holes, end here.
  let raw;
  try { raw = JSON.parse(JSON.stringify(given) ?? 'null'); } catch (e) { return { why: 'broken', at: why(e), id: null }; }
  const id = isObject(raw) && typeof raw.id === 'string' && KEY.test(raw.id) ? raw.id : null;
  try {
    need(isObject(raw), 'pack');
    if (Number.isInteger(raw.format) && raw.format > PACK_FORMAT) return { why: 'newer', at: 'format', id };
    need(raw.format === PACK_FORMAT, 'format');
    need(id, 'id');
    need(typeof raw.version === 'string' && /^\d+\.\d+\.\d+$/.test(raw.version), 'version');
    const work = words(raw.work, PACK_LIMITS.name, 'work'), name = words(raw.name, PACK_LIMITS.name, 'name');
    need(Array.isArray(raw.people) && raw.people.length === PACK_PEOPLE, 'people');
    const people = raw.people.map((p, i) => ({ ...person(p, `people[${i}]`, url), lines: lines(p.lines, `people[${i}]`) }));
    apart(people.map((p) => p.key), people.map((p) => p.label));
    const bonds = bondsOf(raw.bonds ?? [], people.map((p) => p.key));
    let backgrounds = null;
    if (raw.backgrounds !== undefined && raw.backgrounds !== null) {
      need(isObject(raw.backgrounds), 'backgrounds');
      backgrounds = Object.fromEntries(PACK_BACKGROUNDS.map((k) => [k, url(raw.backgrounds[k], `backgrounds.${k}`)]));
    }
    let colours = null, dropped = null;
    try { colours = theme(raw.theme); } catch (e) { if (!(e instanceof Bad)) throw e; dropped = e.message; }
    if (!colours !== !backgrounds) { dropped ??= 'theme and backgrounds: one without the other'; colours = null; backgrounds = null; }
    const small = raw.small === true && people.every((p) => WEBP.test(p.art));
    const pack = { format: PACK_FORMAT, id, version: raw.version, work, name, people, bonds, backgrounds, theme: colours, ...(small ? { small } : {}) };
    need(bytesOf(pack) <= PACK_LIMITS.bytes, 'size');
    return { pack, ...(dropped ? { dropped } : {}) };
  } catch (e) {
    if (e instanceof Bad) return { why: 'broken', at: e.message, id };
    throw e;
  }
}

/** How the list of the author's DLC on the setup page words one. The workshop needs the card's name
 * before the work's; here it is said already, and what a pack does is said once above the list. */
export const dlcWords = ({ name }) => { const work = /^狼人殺大亂鬥：\s*(\S.*)$/.exec(name ?? '')?.[1]; return work ? { name: work, summary: '' } : {}; };

/** Every pack the page was given: the ones that can be played, in order, and what is wrong with the
 * rest. Whatever is in the list, this never throws: a bad pack must not keep the game from starting. */
export function readPacks(list) {
  const packs = [], bad = [];
  if (!Array.isArray(list)) return { packs, bad: list === undefined || list === null ? bad : [{ id: null, why: 'broken', at: 'the list of packs' }] };
  for (let i = 0; i < list.length; i++) {
    let r;
    try { r = readPack(list[i]); } catch (e) { r = { why: 'broken', at: why(e), id: null }; }
    if (!r.pack) bad.push({ id: r.id ?? null, why: r.why, at: r.at });
    else if (!packs.some((p) => p.id === r.pack.id)) packs.push(r.pack);
    if (r.dropped) bad.push({ id: r.pack.id, why: 'theme', at: r.dropped });
  }
  return { packs, bad };
}

/** The pack the setup page starts on: the one last picked while it is still on, else '' for the
 * game's own cast. A pack may come on by itself (a DLC attached for everyone), so being on is no pick. */
export const chosenPack = (packs, was) => (packs.some((p) => p.id === was) ? was : '');

/** The pack that came with the DLC the player has just turned on, or null when that is not certain.
 * was: how it was before the reload: on (which way the switch went) and packs (the ids on that page). */
export function packJustOn(packs, was) {
  const fresh = was?.on === true && Array.isArray(was.packs) ? packs.filter((p) => !was.packs.includes(p.id)) : [];
  return fresh.length === 1 ? fresh[0] : null;
}

/** A pack's colours and backgrounds, both or neither: colours made for one background fight with
 * another. lost: the addresses that did not load. */
export function dressOf(look, lost) {
  const { theme, backgrounds } = look ?? {};
  return theme && backgrounds && !Object.values(backgrounds).some((u) => lost?.has(u)) ? { theme, backgrounds } : null;
}

/** What tells one look on the page from another: the look itself. An author may change a colour and
 * forget the version, and a save dealt before that keeps the old one. '' is the game's own. */
export const dressKey = (dress, time) => (dress ? time + JSON.stringify(dress) : '');

/** The pack a match keeps, as the page shows it: every picture from where the library is now. The
 * match itself is not touched, so a save stays what it was. */
export function asShown(kept) {
  if (!kept) return null;
  const here = (u) => (typeof u === 'string' ? u.replace(NAMED, LIBRARY) : u);
  return { ...kept, backgrounds: kept.backgrounds && Object.fromEntries(Object.entries(kept.backgrounds).map(([k, u]) => [k, here(u)])),
    people: Object.fromEntries(Object.entries(kept.people).map(([k, p]) => [k, { ...p, art: here(p.art) }])) };
}

/** What a match keeps of its pack: the people dealt in, the lines between them and the look. */
export function castFrom(pack, keys) {
  const here = new Set(keys);
  return { id: pack.id, version: pack.version, name: pack.name, theme: pack.theme, backgrounds: pack.backgrounds,
    people: Object.fromEntries(pack.people.filter((p) => here.has(p.key)).map(({ key, ...p }) => [key, p])),
    bonds: pack.bonds.filter((b) => here.has(b.who) && here.has(b.about)) };
}

/** The cast the player picked, as own-cast.mjs mixFrom() writes it, checked like a pack:
 * { mix: { ids, mine, pack } } or { at }. n: the seats; own: PERSONAS. pack is what the match keeps, as
 * castFrom() makes it, or null when nobody comes from a pack. Its keys carry the pack they are from,
 * so two packs may use the same one; the game's own people keep theirs and are not in it. */
export function readMix(given, { n, own }) {
  try {
    const raw = JSON.parse(JSON.stringify(given) ?? 'null');
    need(isObject(raw) && Array.isArray(raw.people) && raw.people.length === n, 'people');
    need(bytesOf(raw) <= PACK_LIMITS.bytes, 'size');
    const people = raw.people.map((p, i) => {
      const at = `people[${i}]`;
      if (p?.from === '') { need(typeof p.key === 'string' && Object.hasOwn(own, p.key), `${at}.key`); return { id: p.key, label: own[p.key].label }; }
      need(typeof p?.from === 'string' && KEY.test(p.from), `${at}.from`);
      const { key, ...kept } = person(p, at, address);
      return { id: `${p.from}:${key}`, label: kept.label, kept: { ...kept, ...(p.lines === undefined ? {} : { lines: lines(p.lines, at) }) } };
    });
    const ids = people.map((p) => p.id), guests = people.filter((p) => p.kept);
    apart(ids, people.map((p) => p.label));
    need(raw.mine === null || ids.includes(raw.mine), 'mine');
    const bonds = bondsOf(raw.bonds, guests.map((p) => p.id));
    return { mix: { ids, mine: raw.mine, pack: guests.length ? { id: MIX, theme: null, backgrounds: null, people: Object.fromEntries(guests.map((p) => [p.id, p.kept])), bonds } : null } };
  } catch (e) { return { at: why(e) }; }
}

/** The line of one page, or null: { n, text }. Read from what the page itself already shows, never
 * from a role. x says what everybody has just seen, by seat number:
 *   voted: who the votes fell on, by(n): who voted for n
 *   out: who left, here: who is still in
 *   won: the winning side, on the last page
 * What one person says to another comes first, then the person's own line. The player's own seat
 * never speaks: those would be words put in the player's mouth. At a picked table some have no lines. */
export function lineFor({ pack, cast, seats, me, lang }, { voted = [], by = () => [], out = [], here = [], won = [] }) {
  if (!pack) return null;
  const key = (n) => cast[seats[n - 1]], say = (n, t) => ({ n, text: t[lang] ?? t['zh-Hant'] });
  const pairs = [...voted.flatMap((n) => by(n).map((k) => ['voted', n, k])), ...out.flatMap((n) => here.map((k) => ['out', k, n])), ...won.flatMap((n) => won.map((k) => ['win', n, k]))];
  for (const [when, who, about] of pairs) {
    const b = who !== me && who !== about && pack.bonds.find((x) => x.when === when && x.who === key(who) && x.about === key(about));
    if (b) return say(who, b.text);
  }
  const [when, list] = out.length ? ['out', out] : won.length ? ['win', won] : ['voted', voted];
  const own = list.find((n) => n !== me && pack.people[key(n)]?.lines);
  return own ? say(own, pack.people[key(own)].lines[when]) : null;
}

/** A picture for a person whose portrait is not there: the colour with the name's first letter.
 * The letter sits where a face does: the smallest crop, 40px at 165%, shows only y 46 to 227. */
export function initialArt(name, color) {
  const letter = ([...String(name).trim()][0] ?? '').replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400"><rect width="300" height="400" fill="${color}"/><text x="150" y="186" font-size="130" font-weight="700" text-anchor="middle" fill="#fff" stroke="#0006" stroke-width="6" paint-order="stroke" font-family="system-ui,sans-serif">${letter}</text></svg>`;
  return `url('data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29')}')`;
}
