import test from 'node:test';
import assert from 'node:assert/strict';
import { attach, bind, create, fired, groups, note, parseRel, peopleOf, plainName, strip } from '../dist/index.mjs';

const entry = (name, keywords, extra = {}) => ({ name, keywords, content: `about ${name}`, matchOptions: { selective: false, scanDepth: 2, order: 100 }, ...extra });
const BOOK = { name: 'demo', entries: [entry('Ella, captain', ['Ella', 'Captain']), entry('Ella, queen', ['Ella']), entry('Pip', ['Pip']), entry('Harbor', ['harbor']), entry('Harbor history', ['harbor']), entry('Rules', ['Ella'], { constant: true })] };
const OWNER = { 0: 'Star Harbor', 1: 'Frost Court' };
const WORLDS = [{ name: 'Star Harbor' }, { name: 'Frost Court', aka: ['the north'] }];
const cast = (over = {}) => create({ lang: 'en', home: 'Star Harbor', worlds: WORLDS, people: peopleOf(BOOK, OWNER).people, rels: [{ world: 'Frost Court', a: 'Ella', rel: 'mother', b: 'Pip' }], ...over });
const net = cast(), bound = bind(BOOK, OWNER, { lang: 'en' }).lorebook;
const loads = (said, more = {}, from = net) => fired(bound, [attach(from, { said, ...more })]).map(plainName).filter((n) => n.startsWith('Ella'));

test('without the component both entries load', () => assert.equal(fired(BOOK, ['Where is Ella?']).filter((e) => e.name.startsWith('Ella')).length, 2));

test('the home character is the default, and home can change', () => {
  assert.deepEqual(loads('Where is Ella?'), ['Ella, captain']);
  assert.deepEqual(loads('Where is Ella?', {}, cast({ home: 'Frost Court' })), ['Ella, queen']);
});

test('a world, another name of the world, a relative or an own nickname picks the character', () => {
  for (const said of ['Ella of Frost Court', "Frost Court's Ella", 'Ella from the north', "Where is Pip's mother?", "Pip's mother Ella"]) assert.deepEqual(loads(said), ['Ella, queen'], said);
  assert.deepEqual(loads('Ask the captain', {}, cast({ home: 'Frost Court' })), ['Ella, captain']);
});

test('someone in the scene is asked about their own family', () => {
  assert.deepEqual(loads('Where is your mother?', { here: ['Pip'] }), ['Ella, queen']);
  assert.deepEqual(loads('Where is your mother?'), []);
});

test('someone in the scene stays loaded and is preferred', () => {
  assert.deepEqual(loads('Hm.', { here: ['Ella (Frost Court)'] }), ['Ella, queen']);
  assert.deepEqual(loads('Ella, come here', { here: ['Ella (Frost Court)'] }), ['Ella, queen']);
});

test('earlier lines carry over, and naming a world ends that', () => {
  const history = ["Where is Pip's mother?", 'Ella, wait'];
  assert.deepEqual(loads('Ella, come here', { history }), ['Ella, queen']);
  assert.deepEqual(loads('And Ella of Star Harbor?', { history }), ['Ella, captain']);
  assert.deepEqual(loads('Ella, come here', { history: [...history, 'And Ella of Star Harbor?'] }), ['Ella, captain']);
});

test('an unclear name loads nobody and tells the AI to ask', () => {
  const lost = cast({ home: 'Third World', worlds: [{ name: 'Third World' }, ...WORLDS] });
  assert.deepEqual(loads('Where is Ella?', {}, lost), []);
  assert.match(note(lost, { said: 'Where is Ella?' }), /Do not choose/);
});

test('Latin names match whole words only, in any case', () => {
  assert.equal(note(net, { said: 'Umbrellas and pipes' }), '');
  assert.deepEqual(loads('ELLA!'), ['Ella, captain']);
});

test('strip gives back what the player wrote, and attaching twice does not stack', () => {
  for (const lang of ['en', 'zh-Hant', 'zh-Hans']) {
    const from = cast({ lang }), once = attach(from, { said: 'Ella (yes)\nhurry' });
    assert.notEqual(once, 'Ella (yes)\nhurry');
    assert.equal(strip(once), 'Ella (yes)\nhurry');
    assert.equal(attach(from, { said: once }), once);
  }
  assert.equal(attach(net, { said: 'Nice weather' }), 'Nice weather');
});

test('bind changes only shared names, keeps the input and can run again', () => {
  const before = JSON.stringify(BOOK), result = bind(BOOK, OWNER, { lang: 'en' });
  assert.equal(JSON.stringify(BOOK), before);
  assert.deepEqual(result.done, [0, 1]);
  assert.deepEqual(result.lorebook.entries.slice(2), BOOK.entries.slice(2));
  assert.deepEqual(bind(result.lorebook, OWNER, { lang: 'en' }).lorebook, result.lorebook);
  assert.equal(result.lorebook.entries[1].semanticRecall, false);
  assert.match(result.lorebook.entries[1].content, /^【Ella of 〈Frost Court〉, not Ella of 〈Star Harbor〉】\n/);
});

test('bind reports what it leaves alone', () => {
  const own = bind({ entries: [entry('a', ['Ella'], { secondaryKeywords: ['snow'] }), entry('b', ['Ella'])] }, OWNER);
  assert.deepEqual(own.bad, [0]);
  assert.deepEqual(own.lorebook.entries[0].secondaryKeywords, ['snow']);
  const long = bind({ entries: [entry('a', ['Ella'], { content: 'x'.repeat(4000) }), entry('b', ['Ella'])] }, OWNER);
  assert.deepEqual(long.long, [0]);
});

test('groups finds keywords that several entries share', () => assert.deepEqual(groups(BOOK), [{ name: 'Ella', entries: [0, 1] }, { name: 'harbor', entries: [3, 4] }]));

test('Chinese names and sentences', () => {
  const book = { entries: [entry('艾拉船長', ['艾拉']), entry('艾拉女王', ['艾拉'])] }, owner = { 0: '星港', 1: '霜庭' }, after = bind(book, owner).lorebook;
  const zh = create({ home: '星港', worlds: [{ name: '星港' }, { name: '霜庭' }], people: peopleOf(book, owner).people, rels: [parseRel('艾拉是小皮的媽媽')].map((r) => ({ ...r, world: '霜庭' })) });
  const who = (said, here) => fired(after, [attach(zh, { said, here })]).map(plainName);
  assert.deepEqual(who('艾拉在哪'), ['艾拉船長']);
  assert.deepEqual(who('霜庭的艾拉在哪'), ['艾拉女王']);
  assert.deepEqual(who('小皮的媽媽在哪'), ['艾拉女王']);
  assert.deepEqual(who('你媽媽在哪', ['小皮']), ['艾拉女王']);
});

test('odd input does not throw and answers stay fast', () => {
  for (const said of [undefined, null, '', '😀', '((([', '__proto__', 'constructor', 'Ella '.repeat(2000)]) assert.equal(typeof note(net, { said, here: ['nobody', '__proto__', null], history: [null, 5, ''] }), 'string');
  for (const book of [null, {}, [], { entries: [null, 5, {}, { keywords: 'Ella' }] }]) assert.deepEqual(peopleOf(book, {}).people, []);
  const names = Array.from({ length: 400 }, (_, i) => `Hero${i}`), big = create({ lang: 'en', home: 'A', worlds: [{ name: 'A' }, { name: 'B' }], people: names.flatMap((name) => [{ name, world: 'A' }, { name, world: 'B' }]) });
  const start = performance.now();
  for (let i = 0; i < 20; i++) note(big, { said: `Hero${i} of B, please`, history: ['Hero1 of B', 'Hero2', 'Hero3'] });
  assert.ok(performance.now() - start < 2000, 'under 100 ms a line with 800 characters');
});

test('other components can use the decision without the text', async () => {
  const m = await import('../dist/index.mjs');
  const net = m.create({ home: 'A', worlds: [{ name: 'A' }, { name: 'B' }], people: [{ name: 'Ella', world: 'A' }, { name: 'Ella', world: 'B' }, { name: 'Omar', world: 'B' }, { name: 'Omar', world: 'B2' }] });
  const r = m.resolve(net, 'Ella of B');
  assert.equal(r.T.length, 1);
  assert.ok(m.same(r.T[0].picks[0], { name: 'Ella', world: 'B' }));
  assert.ok(!m.same(r.T[0].picks[0], { name: 'Ella', world: 'A' }));
  assert.equal(m.explain(net, r).tags.length, 1);
  assert.equal(m.lostOf(r.T).length, 0);
  assert.equal(m.lostOf(m.resolve(net, 'Omar?').T).length, 1);
});

test('relations are listed without a shared name; with neither, the line comes back alone', async () => {
  const m = await import('../dist/index.mjs');
  const net = m.create({ lang: 'en', home: 'A', worlds: [{ name: 'A' }], people: [{ name: 'Zoe', world: 'A' }], rels: [{ world: 'A', a: 'Tom', rel: 'brother', b: 'Ann' }] });
  assert.match(m.attach(net, { said: 'Hi Ann' }), /Tom is Ann's brother/);
  assert.match(m.attach(net, { said: 'hello', here: ['Ann'] }), /Tom is Ann's brother/);
  assert.equal(m.attach(net, { said: 'Hi Zoe', here: ['Zoe'] }), 'Hi Zoe');
});

test('1.1.0 addRel: a relation added during play works on the next line', async () => {
  const m = await import('../dist/index.mjs');
  const live = cast();
  assert.doesNotMatch(note(live, { said: "Where is Pip's teacher?" }), /teacher/);
  const r = m.addRel(live, { world: 'Frost Court', a: 'Ella', rel: 'teacher', b: 'Pip' });
  assert.ok(r);
  assert.match(note(live, { said: "Where is Pip's teacher?" }), /is Pip of .+'s teacher/);
  assert.deepEqual(loads("Where is Pip's teacher?", {}, live), ['Ella, queen']);
});

test('1.1.0 addRel: declaring the same relation twice keeps one entry and fills call', async () => {
  const m = await import('../dist/index.mjs');
  const live = cast();
  const r1 = m.addRel(live, { world: 'Frost Court', a: 'Ella', rel: 'guardian', b: 'Pip' });
  const r2 = m.addRel(live, { world: 'Frost Court', a: 'Ella', rel: 'guardian', b: 'Pip', call: 'little one' });
  assert.equal(r1, r2);
  assert.equal(r1.call, 'little one');
  assert.equal(live.rels.filter((x) => x.rel === 'guardian').length, 1);
});

test('1.1.0 addRel: new people enter the dictionary; bad input adds nothing', async () => {
  const m = await import('../dist/index.mjs');
  const live = cast();
  const before = live.rels.length;
  assert.ok(m.addRel(live, { world: 'Frost Court', a: 'Momo', rel: 'sister', b: 'Pip' }));
  assert.equal((live.words['Momo'] || []).length, 1);
  assert.equal(m.addRel(live, { a: 'x' }), null);
  assert.equal(m.addRel(live, null), null);
  assert.equal(m.addRel(live, 'not a relation sentence'), null);
  assert.equal(live.rels.length, before + 1);
});

test('1.1.0 addRel: from/to/prog windows are stored and honored by active()', async () => {
  const m = await import('../dist/index.mjs');
  let now = 1;
  const live = cast({ active: (r) => !r.from || r.from.y <= now });
  m.addRel(live, { world: 'Frost Court', a: 'Ella', rel: 'creditor', b: 'Pip', from: { y: 50 } });
  assert.doesNotMatch(note(live, { said: "Where is Pip's creditor?" }), /creditor/);
  now = 51;
  assert.match(note(live, { said: "Where is Pip's creditor?" }), /is Pip of .+'s creditor/);
});
