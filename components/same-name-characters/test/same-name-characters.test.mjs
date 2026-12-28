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
