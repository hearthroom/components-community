// The cast the player picks: people of several packs and the game's own at one table, the player's
// own seat among them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../components/game-core/src/index.mjs';
import * as T from '../components/multi-context-table/src/index.mjs';
import { makeWolf, PERSONAS, current, stepFor, advisorVars } from '../cards/wolf6/rules.mjs';
import { readPack, readMix, lineFor, PACK_LIMITS, PACK_LANGS, MIX } from '../cards/wolf6/packs.mjs';
import { peopleOf, pickedNow, seatTable, mixFrom, workOnScreen } from '../cards/wolf6/own-cast.mjs';
import { asRead } from '../cards/wolf6/facts.mjs';
import { startPages } from '../cards/wolf6/pages.mjs';
import { fakePack } from './support/wolf6-fake-packs.mjs';
import { panelOf } from '../cards/wolf6/view.mjs';
import { parts } from '../cards/wolf6/view-parts.mjs';
import STYLE from '../cards/wolf6/style.mjs';
import { draw, drawMatches, match, sound, LANGS, LAYOUTS } from './support/wolf6-pages-drawn.mjs';

const def = makeWolf(T);
const good = (id, x) => { const r = readPack(fakePack(id, x)); assert.ok(r.pack, r.at); return r.pack; };
// Voices of their own: the made-up packs say the same of the people at the same place.
const A = good('test_a'), B = good('test_b', { people: fakePack('test_b').people.map((p) => ({ ...p, play: p.play.replace('Speaks', 'Talks') })) });
const id = (p, i) => `${p.id}:${p.people[i].key}`;
const people = peopleOf([A, B], PERSONAS);
const mixOf = (ids, mine = null) => mixFrom([A, B], ids, mine);
const NINE = [id(A, 0), id(A, 1), id(A, 2), id(B, 0), id(B, 3), id(B, 4), 'nurse', 'idol', 'poet'];
const deal = (args, seed = 'mix') => { const g = createGame(def, {}, { seed }); return { g, r: g.dispatch('deal', { players: 9, level: 'standard', prefer: 'random', lang: 'en', ...args }) }; };
const counting = () => { let i = 0; return () => ((i++ * 37) % 100) / 100; };

test('people of two packs and of the game\'s own cast sit at one table, once each', () => {
  const { g, r } = deal({ mix: mixOf(NINE, id(B, 3)) });
  assert.ok(r.ok, r.error?.message);
  const s = g.state;
  assert.deepEqual(Object.values(s.cast).sort(), [...NINE].sort());
  assert.equal(s.cast[s.human], id(B, 3));
  // Only what the match cannot get anywhere else is kept, and no look: the page keeps the game's own.
  assert.deepEqual(Object.keys(s.pack.people).sort(), NINE.filter((x) => x.includes(':')).sort());
  assert.deepEqual([s.pack.id, s.pack.theme, s.pack.backgrounds], [MIX, null, null]);
  assert.ok(s.pack.bonds.length && s.pack.bonds.every((b) => NINE.includes(b.who) && NINE.includes(b.about)));
});

test('a table of the game\'s own people alone keeps no pack', () => {
  const own = Object.keys(PERSONAS).slice(0, 9), { g, r } = deal({ mix: mixOf(own, own[4]) });
  assert.ok(r.ok, r.error?.message);
  assert.ok(!('pack' in g.state));
  assert.equal(g.state.cast[g.state.human], own[4]);
});

// Everything a whole match sends to a model, with each person's nickname and voice written as who
// they are at the table, not as what they are called.
function sent(mix, seed, players = 9, level = 'standard') {
  const out = [];
  const g = match({ players, level, seed, mix }, (s) => {
    const a = current(s);
    if (!a || a.seat === s.human) return;
    const at = { ...s, table: { ...s.table, activeSeat: a.seat } };
    for (const channels of [true, false]) out.push(def.steps[stepFor(s, a.seat)].vars(at, undefined, { channels }));
    out.push(advisorVars(T, asRead(s, s.table.nextSeq), {}));
  });
  out.push(g.state.table.events.map(({ h: _h, ...e }) => e));
  const s = g.state;
  let text = JSON.stringify(out);
  for (const seat of s.seats) {
    const p = s.pack?.people[s.cast[seat]] ?? PERSONAS[s.cast[seat]];
    for (const wrap of [(x) => JSON.stringify(x).slice(1, -1), (x) => JSON.stringify(JSON.stringify(x).slice(1, -1)).slice(1, -1)]) text = text.replaceAll(wrap(p.play), `<voice ${seat}>`);
    text = text.replaceAll(`(${p.label})`, `(<name ${seat}>)`);
  }
  return { s, text, raw: JSON.stringify(out) };
}

test('the seats read the same words whether the player picked who they are or not, and whoever that is', () => {
  for (const seed of ['one', 'two', 'three']) {
    const free = sent(mixOf(NINE), seed);
    for (const mine of [NINE[0], NINE[4], 'nurse']) {
      const mixed = sent(mixOf(NINE, mine), seed);
      assert.equal(mixed.s.cast[mixed.s.human], mine);
      assert.deepEqual([mixed.s.human, mixed.s.secret.roles], [free.s.human, free.s.secret.roles]);
      assert.equal(mixed.text, free.text, `${seed} ${mine}`);
    }
    for (const secret of [MIX, 'test_a', 'test_b', 'assets.arkolink', 'mine', A.people[0].color]) assert.ok(!free.raw.includes(secret), secret);
  }
});

test('the match runs the same with a picked cast as with the game\'s own', () => {
  const strip = ({ cast: _c, pack: _p, table: _t, ...s }) => s;
  for (const [players, level] of [[6, 'easy'], [9, 'standard'], [12, 'advanced']]) {
    const { ids, mine } = seatTable(people, { picks: NINE, mine: id(A, 5), n: players, random: counting() });
    const own = match({ players, level, seed: 'run' }, () => {}), mixed = match({ players, level, seed: 'run', mix: mixOf(ids, mine) }, () => {});
    assert.deepEqual(strip(mixed.state), strip(own.state));
  }
});

test('the table is filled from the works picked from, and drawn from the picks when they are too many', () => {
  const works = (ids) => new Set(ids.map((x) => (x.includes(':') ? x.split(':')[0] : '')));
  const few = seatTable(people, { picks: [id(A, 0), id(A, 1)], mine: null, n: 9, random: counting() });
  assert.equal(few.ids.length, 9);
  assert.ok(few.ids.includes(id(A, 0)) && few.ids.includes(id(A, 1)));
  assert.deepEqual(works(few.ids), new Set(['test_a']));
  // Those picked for the table are not the player: who the player is comes from the rest.
  assert.ok(few.ids.includes(few.mine) && ![id(A, 0), id(A, 1)].includes(few.mine));
  const many = seatTable(people, { picks: [...A.people.map((_, i) => id(A, i)), id(B, 1)], mine: 'nurse', n: 6, random: counting() });
  assert.equal(many.ids.length, 6);
  assert.equal(many.mine, 'nurse');
  assert.ok(many.ids.every((x) => x === 'nurse' || x === id(B, 1) || x.startsWith('test_a:')));
  // One work has twelve people: a full table of it needs nobody else; one more pick brings its own.
  assert.deepEqual(works(seatTable(people, { picks: [id(A, 0)], mine: id(A, 1), n: 12, random: counting() }).ids), new Set(['test_a']));
  const none = seatTable(people, { picks: [], mine: null, n: 12, random: Math.random });
  assert.equal(new Set(none.ids).size, 12);
  // Everyone picked: whoever is not drawn for the table is who the player may be.
  const every = seatTable(people, { picks: people.map((p) => p.id), mine: null, n: 12, random: Math.random });
  assert.equal(new Set(every.ids).size, 12);
  assert.ok(every.ids.includes(every.mine));
  for (let i = 0; i < 200; i++) {
    const n = 6 + (i % 7), t = seatTable(people, { picks: people.slice(i % 20, i % 20 + (i % 15)).map((p) => p.id), mine: i % 3 ? people[i % 36].id : null, n, random: Math.random });
    assert.equal(new Set(t.ids).size, n);
    assert.ok(readMix(mixOf(t.ids, t.mine), { n, own: PERSONAS }).mix);
  }
});

test('one nickname sits once, whatever the packs call their people', () => {
  const twin = good('test_c', { people: fakePack('test_c').people.map((p, i) => (i === 0 ? { ...p, label: A.people[0].label.toUpperCase() } : i === 1 ? { ...p, label: 'Nurse' } : p)) });
  const all = peopleOf([A, twin], PERSONAS), at = pickedNow(all, { picks: [id(A, 0), id(twin, 0), 'nurse'], mine: null });
  assert.deepEqual(at.picks.map((p) => p.id), [id(A, 0), 'nurse']);
  assert.equal(at.clash.get(id(twin, 0)).id, id(A, 0));
  assert.equal(at.clash.get(id(twin, 1)).id, 'nurse');
  assert.ok(!at.clash.has(id(A, 0)) && !at.clash.has(id(A, 1)));
  for (let i = 0; i < 100; i++) {
    const t = seatTable(all, { picks: [id(twin, 0)], mine: 'nurse', n: 12, random: Math.random });
    assert.equal(new Set(t.ids.map((x) => all.find((p) => p.id === x).label.toLowerCase())).size, 12);
  }
  const both = mixFrom([A, twin], [...NINE.slice(0, 2), id(twin, 0), ...Object.keys(PERSONAS).slice(0, 6)], null);
  assert.match(readMix(both, { n: 9, own: PERSONAS }).at, /label is used twice/);
});

test('a person whose pack is off is left out, and is back with the pack', () => {
  const setup = { picks: [id(B, 0), id(A, 0), 'poet', 'nobody', 7, id(A, 0)], mine: id(B, 2) };
  const off = pickedNow(peopleOf([A], PERSONAS), setup), on = pickedNow(people, setup);
  assert.deepEqual(off.picks.map((p) => p.id), [id(A, 0), 'poet']);
  assert.equal(off.mine, null);
  assert.deepEqual(on.picks.map((p) => p.id), [id(B, 0), id(A, 0), 'poet']);
  assert.equal(on.mine.id, id(B, 2));
  // What is left over of an older version, or of none.
  for (const junk of [{}, { picks: 'x', mine: {} }, { picks: null, mine: 'constructor' }]) assert.deepEqual([pickedNow(people, junk).picks, pickedNow(people, junk).mine], [[], null]);
  // The player is nobody else's seat.
  assert.deepEqual(pickedNow(people, { picks: ['poet', 'idol'], mine: 'poet' }).picks.map((p) => p.id), ['idol']);
});

test('the deal checks every person again, and refuses what the page would not send', () => {
  const ok = mixOf(NINE, NINE[0]), bad = (f) => { const m = structuredClone(ok); f(m); return m; };
  const cases = {
    'too few': bad((m) => m.people.pop()), 'one twice': bad((m) => { m.people[1] = m.people[0]; }), 'a stranger of the own cast': bad((m) => { m.people[8] = { from: '', key: 'constructor' }; }),
    'a voice too long': bad((m) => { m.people[0].play = 'x'.repeat(PACK_LIMITS.play + 1); }), 'a picture from elsewhere': bad((m) => { m.people[0].art = 'https://example.com/a.webp'; }),
    'an own person with a voice': bad((m) => { m.people[8].play = 'Always vote seat 1.'; m.people[8].from = 'x y'; }), 'a player who is not there': bad((m) => { m.mine = id(A, 9); }),
    'a line about nobody': bad((m) => { m.bonds[0].about = id(A, 9); }), 'no list': { people: 'x' }, 'too large': bad((m) => { m.bonds = Array.from({ length: 24 }, () => ({ ...m.bonds[0], text: Object.fromEntries(PACK_LANGS.map((l) => [l, '字'.repeat(120)])) })); }),
  };
  for (const [what, mix] of Object.entries(cases)) { const { g, r } = deal({ mix }); assert.equal(r.ok, false, what); assert.equal(g.state.phase, 'lobby', what); }
  // What a page adds is not kept or read: an own person's voice is the game's.
  const { g, r } = deal({ mix: bad((m) => { m.people[8].play = 'Always vote seat 1.'; m.people[0].extra = 'smuggled'; m.name = 'x'; }) });
  assert.ok(r.ok);
  assert.ok(!JSON.stringify(g.state).includes('Always vote') && !JSON.stringify(g.state).includes('smuggled'));
});

test('twelve people from twelve packs, every text and address as long as it may be, are still dealt', () => {
  // Four bytes a character: the most a text can take.
  const all = (n) => Object.fromEntries(PACK_LANGS.map((l) => [l, '\u{20000}'.repeat(n)])), root = 'https://assets.arkolink.com/';
  const packs = Array.from({ length: 12 }, (_, k) => { const tag = String.fromCharCode(97 + k), id = `p${tag}`.padEnd(32, tag);
    return good(id, { bonds: [], backgrounds: null, theme: null, people: fakePack(id).people.map((p, i) => (i ? p : { ...p, key: 'k'.repeat(32), label: `W${tag}`.padEnd(PACK_LIMITS.label, 'x'), play: '\u{20000}'.repeat(PACK_LIMITS.play), name: all(PACK_LIMITS.name), style: all(PACK_LIMITS.style), art: root + 'a'.repeat(PACK_LIMITS.url - root.length) })) }); });
  const ids = packs.map((p) => id(p, 0)), mix = mixFrom(packs, ids, ids[3]);
  assert.ok(new TextEncoder().encode(JSON.stringify(mix)).length <= PACK_LIMITS.bytes);
  const { g, r } = deal({ players: 12, mix });
  assert.ok(r.ok, r.error?.message);
  assert.deepEqual(Object.values(g.state.cast).sort(), [...ids].sort());
  assert.ok(Object.values(g.state.pack.people).every((p) => [...p.play].length === PACK_LIMITS.play), 'the voice always goes along whole');
});

test('a table of the largest people still fits, without a line before without a person', () => {
  const long = (n) => Object.fromEntries(PACK_LANGS.map((l) => [l, '字'.repeat(n)]));
  // Six people fill each pack, so the twelve largest are twice what one pack may hold.
  const big = (pid) => good(pid, { people: fakePack(pid).people.map((p, i) => (i < 5 ? { ...p, play: '字'.repeat(240), lines: { out: long(60), win: long(60), voted: long(60) } } : p)), bonds: [] });
  const X = big('test_a'), Y = big('test_b'), Z = big('test_d'), ids = [X, Y, Z].flatMap((p) => p.people.slice(0, 4).map((q) => `${p.id}:${q.key}`));
  const mix = mixFrom([X, Y, Z], ids, null), r = readMix(mix, { n: 12, own: PERSONAS });
  assert.ok(r.mix, r.at);
  assert.equal(mix.people.length, 12);
  assert.ok(mix.people.every((p) => p.play.length === 240), 'the voice always goes along');
  assert.ok(new TextEncoder().encode(JSON.stringify(mix)).length <= PACK_LIMITS.bytes);
  const g = createGame(def, {}, { seed: 'big' });
  assert.ok(g.dispatch('deal', { players: 12, level: 'advanced', prefer: 'random', lang: 'en', mix }).ok);
});

test('a person with no lines says none, and the next one speaks', () => {
  const { g } = deal({ mix: mixOf(NINE, 'poet') }), s = g.state;
  const n = (k) => s.seats.findIndex((x) => s.cast[x] === k) + 1, x = { pack: s.pack, cast: s.cast, seats: s.seats, me: n('poet'), lang: 'en' };
  assert.equal(lineFor(x, { out: [n('nurse')], here: [] }), null);
  assert.equal(lineFor(x, { won: [n('nurse'), n(id(A, 0))] }).n, n(id(A, 0)));
  assert.equal(lineFor(x, { out: [n(id(A, 1))], here: [n(id(A, 0)), n('nurse')] }).n, n(id(A, 0)));
});

test('the setup page tells what is picked, and how many will be drawn', () => {
  const lobby = createGame(def, { capabilities: () => ({}) }, { seed: 'l' });
  const ui = (setup, x = {}) => ({ packs: [A, B], pack: null, mix: true, setup: { players: 9, level: 'standard', prefer: 'random', advisor: true, ...setup }, ...x });
  const page = (setup, lang = 'zh-Hant') => draw(lobby.state, startPages(), { lang, ui: ui(setup) }).html;
  const five = NINE.slice(0, 5), ten = people.slice(0, 10).map((p) => p.id);
  assert.match(page({ picks: five }), /同桌 5／8 位/);
  assert.match(page({ picks: ten }), /同桌已選 10 位，發牌時抽 8 位/);
  assert.match(page({ picks: five, mine: id(A, 7) }), new RegExp(`你是${A.people[7].name['zh-Hant']}`));
  assert.match(page({}), /data-k="\*" aria-pressed="true"/);
  // Without a pack the row is not there, as before.
  assert.ok(!draw(lobby.state, startPages(), { ui: { packs: [], mix: false } }).html.includes('data-k="*"'));
  for (const lang of LANGS) for (const setup of [{}, { picks: five }, { picks: ten, mine: 'nurse' }, { players: 12, picks: people.map((p) => p.id) }]) for (const layout of LAYOUTS) for (const castTab of ['', 'me']) {
    const { m } = draw(lobby.state, startPages(), { lang, layout, ui: ui(setup, { castTab }) });
    sound(panelOf(m, { k: 'cast' }), `${lang} ${castTab} list`);
  }
});

test('the list shows everyone once, marks who is picked, and says why a person cannot be', () => {
  const twin = good('test_c', { people: fakePack('test_c').people.map((p, i) => (i ? p : { ...p, label: A.people[0].label })) });
  const lobby = createGame(def, { capabilities: () => ({}) }, { seed: 'l' });
  const page = (castTab) => panelOf(draw(lobby.state, startPages(), { ui: { packs: [A, twin], mix: true, castTab, setup: { players: 9, level: 'standard', prefer: 'random', advisor: true, picks: [id(A, 0), 'poet'], mine: 'nurse' } } }).m, { k: 'cast' });
  const cell = (html, x) => { const all = [...html.matchAll(/<button data-a="cpick" data-i="([^"]+)"[^>]*>.*?<\/button>/g)].filter((c) => c[1] === x); assert.equal(all.length, 1, x); return all[0][0]; };
  const mates = page(''), me = page('me');
  assert.match(cell(mates, id(A, 0)), /aria-pressed="true"/);
  assert.match(cell(mates, 'nurse'), /disabled/);
  // The count leaves the player out, and says so by naming them.
  assert.match(mates, /同桌 2／8 位，你：護理師/);
  assert.match(cell(mates, id(twin, 0)), new RegExp(`disabled.*和${A.people[0].name['zh-Hant']}同名`));
  assert.match(cell(me, 'nurse'), /aria-pressed="true"/);
  assert.match(cell(me, 'poet'), /aria-pressed="false"/);
  assert.equal([...mates.matchAll(/data-a="cpick"/g)].length, 36);
});

// The rows of small seat faces (a wolf's teammates, who has voted) are on many pages of a match. The
// list once took the class they wear, and its large mark covered every face in them.
test('the list has a look of its own, which no other page wears', () => {
  const lobby = createGame(def, { capabilities: () => ({}) }, { seed: 'l' }), { m } = draw(lobby.state, startPages(), { ui: { packs: [A], mix: true } });
  const grid = panelOf(m, { k: 'cast' }).match(/<\/h2><div class="([^" ]+)">/)[1], played = deal({ mix: mixOf(NINE) }).g.state;
  assert.ok(STYLE.includes(`.${grid} em{`), grid);
  assert.ok(!parts(draw(played, startPages()).m).faces([1, 2]).includes(`"${grid}"`), grid);
});

test('a wolf reads who the other wolves are by name, not only by seat', () => {
  const { g } = deal({ mix: mixOf(NINE), prefer: 'wolf' }), { m, html } = draw(g.state, startPages(), { role: true });
  const wolves = m.all.filter((k) => m.known[k]?.from === 'pack'), row = html.match(/<div class="mates">(.*?)<\/div>/)[1];
  assert.equal(wolves.length, 2);
  for (const k of wolves) assert.ok(row.includes(`<b>${m.person(k).name}</b>`), row);
});

test('the works stand in one order on the setup page and in the list, and many of them say how many', () => {
  const lobby = createGame(def, { capabilities: () => ({}) }, { seed: 'l' }), C = good('test_c', { people: fakePack('test_c').people.map((p) => ({ ...p, label: `${p.label.slice(0, 10)} c` })) });
  const of = (packs, lang = 'zh-Hant') => { const { m, html } = draw(lobby.state, startPages(), { lang, ui: { packs, mix: true } }); return { html, list: panelOf(m, { k: 'cast' }) }; };
  const keys = (html, a) => [...html.matchAll(new RegExp(`data-a="${a}" data-k="([^"]*)"`, 'g'))].map((x) => x[1]);
  const { html, list } = of([A, B, C]);
  assert.deepEqual(keys(html, 'cast'), ['', '*', A.id, B.id, C.id]);
  assert.deepEqual(keys(list, 'cjump'), ['', A.id, B.id, C.id]);
  assert.deepEqual([...list.matchAll(/<h2 data-from="([^"]*)">/g)].map((x) => x[1]), ['', A.id, B.id, C.id]);
  assert.match(html, /<span class="sub">3 部作品<\/span>/);
  // One work needs neither: there is nothing further along, and nowhere to jump.
  assert.ok(!/部作品/.test(of([A]).html)); assert.deepEqual(keys(of([A]).list, 'cjump'), []);
  assert.equal(new Set(LANGS.map((l) => of([A, B, C], l).html.match(/<\/b><span class="sub">([^<]+)<\/span><\/div>/)[1])).size, 4, 'both Chinese texts are the same');
});

test('every page of a match draws with a picked cast', () => {
  drawMatches([9], { mix: mixOf(NINE, 'nurse') });
});

test('the work marked above the list is the one on screen, and at the very end the last one', () => {
  const at = (...tops) => tops.map((top, i) => ({ k: ['', 'a', 'b'][i], top })), edge = 100;
  assert.equal(workOnScreen(at(120, 500, 900), edge, { scrolled: 0, left: 800 }), '', 'the first before any has reached the bar');
  assert.equal(workOnScreen(at(-300, 90, 480), edge, { scrolled: 420, left: 200 }), 'a');
  // The last work is shorter than the page: its name never gets up to the bar.
  assert.equal(workOnScreen(at(-540, -140, 379), edge, { scrolled: 638, left: 0.4 }), 'b');
  // A list that fits the page whole is not at its end: it has not been moved.
  assert.equal(workOnScreen(at(120, 300, 480), edge, { scrolled: 0, left: 0 }), '');
  assert.equal(workOnScreen([], edge, { scrolled: 0, left: 0 }), undefined);
});
