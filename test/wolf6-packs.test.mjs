// Character packs: what a pack may change (the voice, the nicknames, the look) and what it may not
// (the rules, the draw of the cards, anything else an AI seat reads).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../components/game-core/src/index.mjs';
import * as T from '../components/multi-context-table/src/index.mjs';
import { makeWolf, PERSONAS, SIZES, levelsFor, current, stepFor, advisorVars, playbookFor } from '../cards/wolf6/rules.mjs';
import { readPack, readPacks, chosenPack, dressOf, dressKey, castFrom, lineFor, initialArt, PACK_LIMITS, PACK_PEOPLE, PACK_LANGS } from '../cards/wolf6/packs.mjs';
import { asRead } from '../cards/wolf6/facts.mjs';
import { startPages } from '../cards/wolf6/pages.mjs';
import { panelOf } from '../cards/wolf6/view.mjs';
import { claimIn } from '../cards/wolf6/talk.mjs';
import { packRule, roleWordsIn, mergePack } from '../scripts/build-wolf-pack.mjs';
import { mixFrom } from '../cards/wolf6/own-cast.mjs';
import { fakePack } from './support/wolf6-fake-packs.mjs';
import { compressValue, storedBytes } from '../components/game-core/src/slot-codec.mjs';
import { lowRoom, ROOM_FOR_A_MATCH, ROOM_FOR_A_PACK } from '../cards/wolf6/save-name.mjs';
import { draw, drawMatches, match, nightOf, LANGS, LAYOUTS } from './support/wolf6-pages-drawn.mjs';

const def = makeWolf(T);
const good = (id, x) => { const r = readPack(fakePack(id, x)); assert.ok(r.pack, r.at); return r.pack; };
const A = good('test_a'), B = good('test_b');

// Everything a whole match sends to a model, in order: each AI turn in both layouts, each seat's
// private record, and what the advisor would read there.
function sent(opts) {
  const out = [];
  const g = match(opts, (s) => {
    const a = current(s);
    if (!a || a.seat === s.human) return;
    const at = { ...s, table: { ...s.table, activeSeat: a.seat } };
    for (const channels of [true, false]) out.push(def.steps[stepFor(s, a.seat)].vars(at, undefined, { channels }));
    out.push(advisorVars(T, asRead(s, s.table.nextSeq), {}));
  });
  // h is a checksum of the text beside it, which no model is sent.
  out.push(g.state.table.events.map(({ h: _h, ...e }) => e));
  return { g, out };
}

test('with a pack, an AI seat reads the same words but for its voice and the nicknames', () => {
  for (const players of SIZES) for (const level of levelsFor(players)) {
    const seed = `same-${players}-${level}`, own = sent({ players, level, seed }), pack = sent({ players, level, seed, pack: A });
    const keys = Object.keys(PERSONAS);
    // The draw is the same: the person at a seat has the same place in either cast.
    for (const id of own.g.state.seats) assert.equal(A.people.findIndex((p) => p.key === pack.g.state.cast[id]), keys.indexOf(own.g.state.cast[id]), id);
    let text = JSON.stringify(pack.out);
    assert.notEqual(text, JSON.stringify(own.out));
    for (const [i, p] of A.people.entries()) {
      // Written once inside a JSON text and once inside the text of a record, where it is escaped again.
      for (const wrap of [(x) => JSON.stringify(x).slice(1, -1), (x) => JSON.stringify(JSON.stringify(x).slice(1, -1)).slice(1, -1)]) text = text.replaceAll(wrap(p.play), wrap(PERSONAS[keys[i]].play));
      text = text.replaceAll(`(${p.label})`, `(${PERSONAS[keys[i]].label})`);
    }
    assert.equal(text, JSON.stringify(own.out), `${players} ${level}`);
    // Nothing else a pack holds is anywhere in what is sent.
    for (const secret of ['assets.arkolink', A.id, A.people[0].color, '先退場', 'Carry on', 'Tea is on me', 'You too']) assert.ok(!JSON.stringify(pack.out).includes(secret), secret);
  }
});

test('the match itself runs the same with a pack or without', () => {
  const strip = ({ cast: _c, pack: _p, table: _t, ...s }) => s;
  for (const [players, level] of [[6, 'easy'], [12, 'advanced']]) {
    const own = match({ players, level, seed: 'run' }, () => {}), pack = match({ players, level, seed: 'run', pack: B }, () => {});
    assert.deepEqual(strip(pack.state), strip(own.state));
    assert.equal(own.state.pack, undefined);
  }
});

test('a match keeps its people when the pack is turned off or updated, and the next one starts clean', () => {
  const g = createGame(def, {}, { seed: 'keep' });
  assert.ok(g.dispatch('deal', { players: 9, level: 'advanced', prefer: 'random', lang: 'en', pack: A }).ok);
  const s = structuredClone(g.state), cast = Object.values(s.cast);
  assert.deepEqual([s.pack.id, s.pack.version], ['test_a', '1.0.0']);
  assert.deepEqual(Object.keys(s.pack.people).sort(), [...cast].sort());
  assert.ok(s.pack.bonds.every((b) => cast.includes(b.who) && cast.includes(b.about)));
  // Nothing outside the state is read: a turn of the saved match has no change to report to the seat.
  const seat = s.seats.find((x) => x !== s.human);
  const v = def.steps[`table_speech_${s.ctx[seat]}`].vars({ ...s, table: { ...s.table, activeSeat: seat } }, undefined, { channels: true });
  assert.equal(v.briefUpdate, undefined);
  const end = { ...s, phase: 'end' };
  const again = def.commands.deal.apply(end, { players: 6, level: 'easy', prefer: 'random', lang: 'en' }, { rng: { int: () => 0 } });
  assert.ok(again);
  assert.equal(end.pack, undefined);
  assert.ok(Object.values(end.cast).every((k) => PERSONAS[k]));
});

test('a match saved before packs plays on with the game\'s own cast', () => {
  let pages = 0;
  match({ players: 6, level: 'easy', seed: 'old' }, (s, p) => {
    assert.ok(!('pack' in s));
    const { m } = draw(s, p, {});
    for (const k of m.all) assert.match(m.person(k).img, /^url\('char-[a-z]+'\)$/);
    pages++;
  });
  assert.ok(pages > 10);
});

test('the player\'s own seat has a person of the pack, and no seat can tell which it is', () => {
  const g = createGame(def, {}, { seed: 'human' });
  g.dispatch('deal', { players: 12, level: 'advanced', prefer: 'random', lang: 'en', pack: A });
  const s = g.state, other = s.seats.find((x) => x !== s.human);
  const brief = JSON.parse(s.table.events.find((e) => e.kind === 'brief' && e.channel === `private:${other}`).text);
  assert.ok(s.pack.people[s.cast[s.human]]);
  for (const id of s.seats) assert.match(brief.people[id], /^Seat \d+ \([a-z]+ a\)$/);
  assert.equal(brief.playbook, playbookFor(brief.role));
});

test('a pack that is broken or newer is told apart, and never throws', () => {
  const p = () => fakePack('test_a'), cut = (f) => { const x = p(); f(x); return x; };
  const long = (n) => 'x'.repeat(n);
  const broken = {
    'not an object': 5, null: null, 'no id': cut((x) => { delete x.id; }), 'odd id': cut((x) => { x.id = '../a'; }), 'format 0': cut((x) => { x.format = 0; }), version: cut((x) => { x.version = 'one'; }),
    eleven: cut((x) => { x.people.pop(); }), thirteen: cut((x) => { x.people.push({ ...x.people[0], key: 'z', label: 'zed' }); }), 'same key': cut((x) => { x.people[1].key = x.people[0].key; }), 'same label': cut((x) => { x.people[1].label = x.people[0].label.toUpperCase(); }),
    'long label': cut((x) => { x.people[0].label = long(PACK_LIMITS.label + 1); }), 'label that closes the brackets': cut((x) => { x.people[0].label = 'a) wolf ('; }), 'long play': cut((x) => { x.people[0].play = long(PACK_LIMITS.play + 1); }), 'play over two lines': cut((x) => { x.people[0].play = 'a\nD1 public: b'; }),
    'missing language': cut((x) => { delete x.people[3].name.ko; }), 'empty line': cut((x) => { x.people[3].lines.win.ja = ' '; }), 'no lines': cut((x) => { delete x.people[3].lines; }), 'null person': cut((x) => { x.people[4] = null; }),
    'picture elsewhere': cut((x) => { x.people[0].art = 'https://example.com/a.webp'; }), 'picture out of its url()': cut((x) => { x.people[0].art = "https://assets.arkolink.com/a.webp');color:red"; }), 'one background': cut((x) => { x.backgrounds = { day: x.backgrounds.day }; }),
    'bond with nobody': cut((x) => { x.bonds[0].about = 'nobody'; }), 'bond with oneself': cut((x) => { x.bonds[0].about = x.bonds[0].who; }), 'bond at another time': cut((x) => { x.bonds[0].when = 'night'; }),
  };
  for (const [what, raw] of Object.entries(broken)) { const r = readPack(raw); assert.equal(r.why, 'broken', what); assert.ok(r.at, what); }
  assert.equal(readPack(cut((x) => { x.format = 2; x.people = 'who knows'; })).why, 'newer');
  const r = readPacks([...Object.values(broken), fakePack('test_b'), fakePack('test_b')]);
  assert.deepEqual(r.packs.map((x) => x.id), ['test_b']);
  assert.equal(r.bad.length, Object.keys(broken).length);
  for (const none of [undefined, null, []]) assert.deepEqual(readPacks(none), { packs: [], bad: [] });
  // Something else sits where the packs should be: the player is told, not left to wonder.
  for (const odd of ['x', {}, 5]) { const x = readPacks(odd); assert.deepEqual(x.packs, []); assert.equal(x.bad[0]?.why, 'broken'); }
  // The deal refuses what the reader refuses, so nothing unread gets into a save.
  assert.equal(createGame(def, {}, { seed: 'x' }).dispatch('deal', { players: 6, level: 'easy', prefer: 'random', lang: 'en', pack: broken.eleven }).ok, false);
});

test('a pack comes in with pictures of the platform\'s library alone, and a match dealt with others is still read', () => {
  // A saved match may hold the deal as it was sent, with the addresses of that day: it is run again.
  const old = JSON.parse(JSON.stringify(fakePack('test_a')).replaceAll('https://assets.arkolink.com/', 'https://assets.example.com/'));
  assert.deepEqual(readPacks([old]).bad.map((x) => [x.id, x.why, x.at]), [['test_a', 'broken', 'people[0].art']]);
  const args = { players: 9, level: 'advanced', prefer: 'random', lang: 'en' }, g = createGame(def, {}, { seed: 'old' }), r = g.dispatch('deal', { ...args, pack: old });
  assert.ok(r.ok, r.error?.message);
  assert.ok(Object.values(g.state.pack.people).every((p) => p.art.startsWith('https://assets.example.com/')));
  // It is that library all the same: nothing else gets in through a save's deal, or into a style.
  for (const art of ['https://example.com/a.webp', "https://assets.example.com/a.webp');color:red", 'http://assets.example.com/a.webp', 'javascript:alert(1)']) {
    const bad = structuredClone(old); bad.people[0].art = art;
    assert.equal(createGame(def, {}, { seed: 'old' }).dispatch('deal', { ...args, pack: bad }).ok, false, art);
  }
});

test('a match dealt when the library stood elsewhere shows every picture from where it is now, and its save is left alone', () => {
  const old = (x) => JSON.parse(JSON.stringify(x).replaceAll('https://assets.arkolink.com/', 'https://assets.example.com/'));
  const mix = mixFrom([A, B], [...A.people.slice(0, 3).map((p) => `test_a:${p.key}`), ...B.people.slice(3, 6).map((p) => `test_b:${p.key}`)], null);
  for (const cast of [{ pack: fakePack('test_a') }, { mix }]) {
    const args = { players: 6, level: 'standard', prefer: 'random', lang: 'zh-Hant' }, now = createGame(def, {}, { seed: 'move' }), then = createGame(def, {}, { seed: 'move' });
    assert.ok(now.dispatch('deal', { ...args, ...cast }).ok); assert.ok(then.dispatch('deal', { ...args, ...old(cast) }).ok);
    const before = JSON.stringify(then.state);
    for (const role of [true, false]) {
      const page = draw(then.state, startPages(), { role }), same = draw(now.state, startPages(), { role });
      assert.ok(same.html.includes('https://assets.arkolink.com/')); assert.ok(!page.html.includes('assets.example.com')); assert.equal(page.html, same.html);
      assert.deepEqual(page.m.look, same.m.look, 'the backgrounds too');
    }
    assert.equal(JSON.stringify(then.state), before);
  }
});

test('what is checked is what is used: a pack is read once, as plain data', () => {
  // An id that reads well twice and then turns into HTML.
  let reads = 0;
  const turning = Object.defineProperty(fakePack('test_a'), 'id', { enumerable: true, get: () => (++reads > 2 ? '" data-x="1' : 'test_a') });
  const seen = readPacks([turning]);
  for (const x of seen.packs) assert.match(x.id, /^[a-z][a-z0-9_]*$/);
  // A place in the list that throws, before a good pack.
  const list = [null, fakePack('test_b')];
  Object.defineProperty(list, 0, { enumerable: true, get() { throw new Error('no'); } });
  const r = readPacks(list);
  assert.deepEqual([r.packs.map((x) => x.id), r.bad.length], [['test_b'], 1]);
  // What is thrown need not be an Error, nor anything that can be written out.
  Object.defineProperty(list, 0, { enumerable: true, get() { throw Object.create(null); } });
  assert.deepEqual(readPacks(list).packs.map((x) => x.id), ['test_b']);
  // Lists with holes would be refused by the deal, after the setup page had offered the pack.
  const holes = fakePack('test_a'); holes.bonds = Array(1);
  assert.equal(readPack(holes).why, 'broken');
  const loop = fakePack('test_a'); loop.self = loop;
  assert.equal(readPacks([loop]).bad.length, 1);
});

test('a text of a pack holds no character that cannot be drawn or that hides in a line', () => {
  const at = (f) => { const x = fakePack('test_a'); f(x); return readPack(x); };
  for (const c of ['\ud800', '\u0085', '\u202e', '\u200b', '\ufeff', '\u2028']) {
    assert.equal(at((x) => { x.people[0].name.en = `${c}Ann`; }).why, 'broken', c.charCodeAt(0).toString(16));
    assert.equal(at((x) => { x.people[0].play = `Short${c} sentences.`; }).why, 'broken', c.charCodeAt(0).toString(16));
  }
  for (const c of ['\u2800', '\u3164', '\ufe0f', '\u200d ']) assert.equal(at((x) => { x.work.en = c; }).why, 'broken', 'nothing to see');
  assert.ok(at((x) => { x.people[0].name.en = '\u{1f600} Ann'; x.people[1].lines.win.en = 'Ours \u{1f469}\u200d\u{1f4bb}\ufe0f'; }).pack);
});

test('unknown fields of a pack go no further, and colours that hide the text are dropped', () => {
  const pack = good('test_a', { extra: 'x' });
  assert.ok(!('extra' in pack));
  const dark = fakePack('test_a'); dark.theme.day.paper = '#403020';
  const r = readPack(dark);
  assert.equal(r.pack.theme, null);
  assert.match(r.dropped, /theme\.day\.paper/);
  assert.equal(r.pack.people.length, PACK_PEOPLE);
});

test('a pack has a size, and a match with one asks for the room it takes', () => {
  // Text that does not compress, up to the size a pack may have: the most one can add to a save.
  let n = 0;
  const word = (len) => Array.from({ length: len }, () => String.fromCodePoint(0x4e00 + ((n = (n * 1103515245 + 12345) & 0x7fffffff) >> 8) % 20000)).join('');
  const filled = (len) => { const x = fakePack('test_a'); for (const p of x.people) for (const k of Object.keys(p.lines)) for (const l of PACK_LANGS) p.lines[k][l] = word(len); return x; };
  let len = 1;
  while (readPack(filled(len + 1)).pack) len++;
  assert.equal(readPack(filled(PACK_LIMITS.line)).at, 'size');
  const { pack } = readPack(filled(len)), kept = castFrom(pack, pack.people.map((p) => p.key));
  const bytes = storedBytes(compressValue({ pack: kept }));
  assert.ok(2 * bytes <= ROOM_FOR_A_PACK, `${bytes} bytes in a save`);
  // Letters and signs that do not compress at all: a save then holds the pack at its full size, twice.
  assert.ok(ROOM_FOR_A_PACK >= 2 * PACK_LIMITS.bytes);
  const rows = [{ key: 'a', bytes: 1_000_000 - ROOM_FOR_A_MATCH - 10 }];
  assert.equal(lowRoom(rows, 'b', 1_000_000), false);
  assert.equal(lowRoom(rows, 'b', 1_000_000, true), true);
});

test('the setup page starts on the pack last picked, and on the own cast when there is none', () => {
  assert.equal(chosenPack([A], undefined), '', 'a pack may come on by itself: that is not a pick');
  assert.equal(chosenPack([A, B], undefined), '');
  assert.equal(chosenPack([A, B], 'test_b'), 'test_b');
  assert.equal(chosenPack([A], 'test_b'), '', 'picked, but no longer on');
  assert.equal(chosenPack([A], ''), '');
  assert.equal(chosenPack([A], { use: 'test_a' }), '');
});

test('colours and backgrounds come together or not at all', () => {
  const only = (k) => { const x = fakePack('test_a'); delete x[k]; return readPack(x); };
  for (const k of ['theme', 'backgrounds']) {
    const r = only(k);
    assert.equal(r.pack.theme, null, k); assert.equal(r.pack.backgrounds, null, k);
    assert.equal(r.pack.people.length, PACK_PEOPLE);
    assert.match(r.dropped, /theme.*backgrounds/);
  }
  const plain = fakePack('test_a'); delete plain.theme; delete plain.backgrounds;
  assert.equal(readPack(plain).dropped, undefined, 'a pack with neither is a whole pack');
});

test('a background that does not load takes the colours with it', () => {
  const { theme, backgrounds } = A;
  assert.deepEqual(dressOf(A, new Set()), { theme, backgrounds });
  for (const u of Object.values(backgrounds)) assert.equal(dressOf(A, new Set([u])), null);
  assert.equal(dressOf(null, new Set()), null);
  assert.equal(dressOf({ ...A, theme: null, backgrounds: null }, new Set()), null);
});

test('the look on the page is told apart by what it is, not by the version its author gave it', () => {
  const other = fakePack('test_a'); other.theme.night.bg = '#07130f';
  const B2 = readPack(other).pack, none = new Set();
  assert.deepEqual([B2.id, B2.version], [A.id, A.version]);
  assert.notEqual(dressKey(dressOf(A, none), 'night'), dressKey(dressOf(B2, none), 'night'));
  assert.notEqual(dressKey(dressOf(A, none), 'night'), dressKey(dressOf(A, none), 'day'));
  assert.equal(dressKey(dressOf(A, none), 'day'), dressKey(dressOf(castFrom(A, []), none), 'day'));
  assert.equal(dressKey(dressOf(A, new Set([A.backgrounds.day])), 'day'), dressKey(dressOf(null, none), 'night'));
});

test('the small faces of the setup page come as small pictures when the pack has them, and the match keeps the portraits', () => {
  const S = readPack({ ...fakePack('test_a'), small: true }).pack, lobby = createGame(def, { capabilities: () => ({}) }, { seed: 'l' }), first = S.people[0].art, little = first.replace(/\.webp$/, '-s.webp');
  assert.notEqual(little, first); assert.equal(S.small, true); assert.equal('small' in A, false);
  const page = (pack, ui = {}) => draw(lobby.state, startPages(), { ui: { packs: [pack], pack, ...ui } });
  assert.ok(page(S).html.includes(little) && !page(S).html.includes(first)); assert.ok(page(A).html.includes(first) && !page(A).html.includes('-s.webp'));
  const list = (pack) => panelOf(page(pack, { mix: true }).m, { k: 'cast' }); assert.ok(list(S).includes(little) && !list(S).includes(`${first}'`)); assert.ok(!list(A).includes('-s.webp'));
  assert.equal(castFrom(S, S.people.map((p) => p.key)).people[S.people[0].key].art, first);
  // Only the picture's own name can say where the small one is: one of another kind has none.
  const png = fakePack('test_a'); png.people[3].art = png.people[3].art.replace(/webp$/, 'png'); assert.equal('small' in readPack({ ...png, small: true }).pack, false);
  assert.equal('small' in readPack({ ...fakePack('test_a'), small: 'yes' }).pack, false);
});

test('the setup page names the work on the button and the whole pack under the faces', () => {
  const lobby = createGame(def, { capabilities: () => ({}) }, { seed: 'l' });
  for (const lang of LANGS) {
    const { html } = draw(lobby.state, startPages(), { lang, ui: { packs: [A, B], pack: B } });
    const at = (x) => { const i = html.indexOf(x); assert.ok(i > 0, `${lang}: ${x}`); return i; };
    assert.match(html, new RegExp(`data-a="cast" data-k="test_a"[^>]*>${A.work[lang]}</button>`));
    assert.ok(at('class="cast"') < at(`>${B.name[lang]}</p>`));
    assert.ok(!html.includes(A.name[lang]), 'only the pack picked');
    assert.ok(!draw(lobby.state, startPages(), { lang, ui: { packs: [A, B], pack: null } }).html.includes(B.name[lang]));
  }
});

test('packs that come on during a match with the own cast change nothing on any page of it', () => {
  match({ players: 9, level: 'standard', seed: 'joined' }, (s, p) => {
    if (s.phase === 'lobby') return;
    for (const layout of LAYOUTS) assert.equal(draw(s, p, { layout, ui: { packs: [A, B], pack: null } }).html, draw(s, p, { layout }).html);
  });
});

test('a line between two people comes first, then the person\'s own; the player\'s seat never speaks', () => {
  const seats = ['s1', 's2', 's3', 's4'], k = A.people.map((p) => p.key), cast = { s1: k[0], s2: k[1], s3: k[2], s4: k[3] };
  const x = { pack: castFrom(A, Object.values(cast)), cast, seats, me: 9, lang: 'en' };
  assert.deepEqual(lineFor(x, { out: [2], here: [1, 3, 4] }), { n: 1, text: 'Briar A, I will listen for you.' });
  assert.deepEqual(lineFor(x, { out: [2], here: [3, 4] }), { n: 2, text: 'Briar A is off. Carry on.' });
  assert.deepEqual(lineFor(x, { voted: [3], by: () => [1, 4] }), { n: 3, text: 'You too, Dahlia A?' });
  assert.equal(lineFor(x, { voted: [3], by: () => [1] }).text, 'All on me? Let me say it again, then.');
  assert.equal(lineFor({ ...x, me: 2 }, { out: [2], here: [3, 4] }), null);
  assert.equal(lineFor({ ...x, me: 1 }, { out: [2], here: [1, 3, 4] }).n, 2);
  assert.equal(lineFor({ ...x, pack: undefined }, { out: [2], here: [1] }), null);
});

test('every page draws with a pack, in every language, and shows the pack\'s people', () => {
  drawMatches([6, 9], { pack: A });
  const names = A.people.map((p) => p.name);
  for (const lang of LANGS) match({ players: 6, level: 'easy', seed: 'names', pack: A }, (s, p, i) => {
    if (i % 5) return;
    const { m } = draw(s, p, { lang });
    for (const k of m.all) { assert.ok(names.some((n) => n[lang] === m.person(k).name)); assert.match(m.person(k).img, /^url\('https:\/\/assets\.arkolink\.com[^']+'\),url\('data:image\/svg/); }
  });
});

test('lines show only once the result is on the page, and say nothing at night', () => {
  let shown = 0;
  for (const seed of ['l1', 'l2', 'l3', 'l4']) match({ players: 9, level: 'standard', seed, pack: A }, (s, p) => {
    const { m, html, at } = draw(s, p, {});
    const said = html.includes('class="said"');
    if (said) { shown++; assert.ok(['dawn', 'event', 'result', 'end'].includes(m.page.v), at); assert.ok(!html.includes('data-said="' + m.me + '"'), at); }
    if (s.phase === 'night' && p.at === 'live') for (const night of nightOf(s)) assert.ok(!draw(s, p, { night }).html.includes('class="said"'));
  });
  assert.ok(shown > 8, `${shown} lines`);
});

test('the line on a page is the same whatever the seats secretly are', () => {
  match({ players: 9, level: 'standard', seed: 'blind', pack: A }, (s, p) => {
    if (s.phase === 'end') return;
    const line = (x) => /<div class="said".*?<\/div><\/div>/.exec(draw(x, p, {}).html)?.[0];
    // Every role but the player's own handed to somebody else.
    const ids = s.seats.filter((id) => id !== s.human), roles = { ...s.secret.roles };
    ids.forEach((id, i) => { roles[id] = s.secret.roles[ids[(i + 1) % ids.length]]; });
    assert.equal(line({ ...s, secret: { ...s.secret, roles } }), line(s));
  });
});

test('without a pack no page has anything of a pack', () => {
  match({ players: 9, level: 'advanced', seed: 'plain' }, (s, p) => {
    const { html } = draw(s, p, {});
    assert.ok(!html.includes('class="said"') && !html.includes('data:image/svg'));
  });
});

test('the rule a DLC carries gives back the same pack, whatever its texts hold', () => {
  const raw = fakePack('test_a');
  raw.people[0].lines.out.en = "</script><b>$& $1 \u2019 'quoted' \"twice\" \\ end";
  const rule = packRule(raw), code = /^<script>([\s\S]*)<\/script>$/.exec(rule.replace)[1];
  assert.ok(!/<\/script|[$]/.test(code));
  const window = {};
  new Function('window', code)(window);
  assert.deepEqual(readPack(window.__wolf6Packs[0]).pack, readPack(raw).pack);
  assert.equal('x'.replace(/x/, rule.replace), rule.replace);
  // Something else already sits under the name the packs are kept in: the pack still arrives.
  const taken = { __wolf6Packs: {} };
  new Function('window', code)(taken);
  assert.equal(readPacks(taken.__wolf6Packs).packs.length, 1);
  new Function('window', code)(taken);
  assert.equal(taken.__wolf6Packs.length, 2);
  assert.throws(() => packRule({ ...raw, people: [] }), /people/);
});

test('a pack written in several files is the same pack, and a voice is changed in its own file', () => {
  const raw = fakePack('test_a'), voices = { people: raw.people.map(({ key, play }) => ({ key, play })).reverse() };
  const base = { ...raw, people: raw.people.map(({ play: _p, ...p }) => p) };
  assert.deepEqual(mergePack([base, voices]), raw);
  assert.ok(!('play' in base.people[0]), 'the files read are left as they were');
  assert.equal(mergePack([base, voices, { people: [{ key: raw.people[3].key, play: 'New.' }] }]).people[3].play, 'New.');
  assert.throws(() => mergePack([base, { people: [{ key: 'typo', play: 'x' }] }]), /typo/);
});

test('nobody in a pack is named for a role, and a fixed line is never read as a claim', () => {
  const say = { 'zh-Hant': (x) => `我是${x}。`, 'zh-Hans': (x) => `我是${x}。`, en: (x) => `I'm ${x}.`, ja: (x) => `私は${x}です。`, ko: (x) => `저는 ${x}입니다.` };
  for (const pack of [A, B]) {
    assert.deepEqual(roleWordsIn(pack), []);
    for (const lang of LANGS) {
      for (const p of pack.people) for (const x of [p.name[lang], p.label]) assert.equal(claimIn(say[lang](x), lang), null);
      for (const t of [...pack.people.flatMap((p) => Object.values(p.lines)), ...pack.bonds.map((b) => b.text)]) assert.equal(claimIn(t[lang], lang), null);
    }
  }
  const put = { label: (x) => { x.people[0].label = 'Star Hunter'; }, 'ja name': (x) => { x.people[0].name.ja = '純美の騎士'; }, 'ko line': (x) => { x.people[0].lines.out.ko = '저는 헌터입니다.'; }, play: (x) => { x.people[0].play = 'Talks like a fortune teller.'; }, bond: (x) => { x.bonds[0].text['zh-Hant'] = '獵人先走一步。'; } };
  for (const [what, f] of Object.entries(put)) { const raw = fakePack('test_a'); f(raw); assert.throws(() => packRule(raw), /words for roles/, what); }
  // The two casts settled on 2026-12-23, by the nickname each seat reads.
  for (const label of ['Himeko', 'Dan Heng', 'Kafka', 'Jing Yuan', 'Feixiao', 'Topaz', 'Aventurine', 'Dr. Ratio', 'The Herta', 'Acheron', 'Boothill', 'Argenti', 'Zhongli', 'Tartaglia', 'Ningguang', 'Beidou', 'Diluc', 'Kaeya', 'Alhaitham', 'Kaveh', 'Yae Miko', 'Arataki Itto', 'Navia', 'Dehya']) {
    const raw = fakePack('test_a'); raw.people[0].label = label;
    assert.equal(packRule(raw).enabled, true, label);
  }
});

test('a person without a portrait is the colour and a letter, safely', () => {
  assert.match(initialArt('姬子', '#c93b3b'), /^url\('data:image\/svg\+xml,[^'()"<>]+'\)$/);
  for (const odd of ['<b>', '', '😀x', "'"]) assert.match(initialArt(odd, '#c93b3b'), /^url\('[^'()"<>]+'\)$/);
  assert.deepEqual(PACK_LANGS, LANGS);
});
