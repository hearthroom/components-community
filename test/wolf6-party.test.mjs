// The page of a match with friends: what it says of the night, where the reader is after the lines
// were numbered anew, and names the players gave themselves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMissed, nightOf, ownMoves, renumber } from '../cards/wolf6/party.mjs';
import { beatsOf } from '../cards/wolf6/facts.mjs';
import { modelOf } from '../cards/wolf6/model.mjs';
import { seatView } from '../cards/wolf6/rules.mjs';
import { TEXT } from '../cards/wolf6/text.mjs';
import * as V from '../cards/wolf6/view.mjs';
import { LANGS, LAYOUTS, match, sound, uiOf } from './support/wolf6-pages-drawn.mjs';

const view = (x = {}) => ({ viewer: 'seat_1', phase: 'night', day: 2, role: 'villager', out: [], night: { step: null }, secret: { checks: [] }, table: { events: [] }, ...x });

test('the night page says nothing of the others', () => {
  const idle = nightOf(view());
  assert.deepEqual(idle, { step: null, mine: false, over: false, order: null, at: 0, wait: null, slow: false, skip: false });
  assert.deepEqual(nightOf(view({ viewer: null, role: null })), idle, 'a watcher sees the same night');
  assert.deepEqual(nightOf(view({ out: ['seat_1'] })), idle);
  assert.equal(nightOf(view({ phase: 'lobby' })), null);
  assert.equal(nightOf(view({ phase: 'day' })), null);
});

test('a result stays until it is put away, and past dawn only for the seer', () => {
  const seer = { role: 'seer', secret: { checks: [{ night: 2, seer: 'seat_1', seat: 'seat_3', wolf: false }] } };
  assert.equal(nightOf(view(seer)).step, 'seer');
  assert.equal(nightOf(view(seer), 2).step, null);
  assert.equal(nightOf(view({ ...seer, phase: 'day' })).step, 'seer');
  assert.equal(nightOf(view({ ...seer, phase: 'day', myTurn: { kind: 'speak' } })), null, 'the own turn comes first');
  const pack = { role: 'wolf', table: { events: [{ round: 2, channel: 'wolves', action: { kind: 'attack' } }] } };
  assert.equal(nightOf(view(pack)).step, 'wolves');
  assert.equal(nightOf(view(pack), 2).step, null);
  assert.equal(nightOf(view({ ...pack, phase: 'day' })), null);
});

test('the reader stays on the same line when lines are numbered anew or dropped', () => {
  let last = null;
  match({ players: 12, level: 'standard', prefer: 'villager', seed: 'renumber' }, (s) => { last = structuredClone(s); });
  const was = last, lines = beatsOf(was);
  assert.ok(lines.length > 8);
  const moved = structuredClone(was); // as when the end shows lines that were secret
  for (const e of moved.table.events) e.seq = e.seq * 2 + 5;
  const cut = structuredClone(moved), gone = lines[3].seq;
  cut.table.events = cut.table.events.filter((e) => e.seq > gone * 2 + 5);
  const to = renumber(was, moved), short = renumber(was, cut);
  for (const [i, e] of lines.entries()) {
    assert.equal(to(e.seq), e.seq * 2 + 5);
    assert.equal(short(e.seq), i <= 3 ? 0 : e.seq * 2 + 5, `line ${i}`);
  }
  assert.equal(to('live'), 'live'); assert.equal(to(0), 0);
});

test('names of the players are text on every page, and what only a match alone has is not offered', () => {
  const evil = '<img src=x onerror=alert(1)>', names = { 1: evil, 2: 'Ann', 3: '" onclick="x' };
  let n = 0, drawn = 0;
  match({ players: 9, level: 'standard', prefer: 'random', seed: 'names' }, (s, p) => {
    if (n++ % 3) return;
    for (const human of [s.human, null]) {
      const v = human ? { ...seatView(s, human), viewer: human, takeover: [] } : { ...seatView(s, null), viewer: null, human: null, role: null, takeover: [] };
      for (const lang of LANGS) {
        const ui = { ...uiOf(v, { advisorOn: false, canAdvise: false }), party: { members: 6 }, fast: true };
        const m = modelOf({ s: v, p, notes: { marks: {}, memo: {}, lines: [], guesses: [], peek: false, showMarks: true, draft: '' }, ui, lang, layout: LAYOUTS[0], names, art: (k) => `url('${k}')`, artUrl: (k) => `${k}.webp` });
        const cur = V.screenOf(m), sheets = [{ k: 'menu' }, { k: 'leave' }, { k: 'rec' }, { k: 'seat', n: 1 }].map((x) => V.panelOf(m, x));
        drawn++;
        const html = [V.topBar(m, cur), cur.h, cur.sc?.h ?? '', cur.act ?? '', V.dockOf(m, cur).h, ...sheets].join('\n');
        sound(html, `${lang} ${m.page.v} ${human}`);
        assert.ok(!html.includes('<img src=x') && !/" onclick="x/.test(html), `${lang} ${m.page.v}: a name is markup`);
        assert.ok(!/data-a="(saves|adv|models|deal|stop|ffwd)"/.test(html), `${lang} ${m.page.v}: ${html.match(/data-a="(saves|adv|models|deal|stop|ffwd)"/)?.[0]}`);
      }
    }
  });
  assert.ok(drawn > 100, String(drawn));
});

test('the night is counted right while a line of the day before is still unread', () => {
  let seen = 0;
  match({ players: 9, level: 'standard', prefer: 'villager', seed: 'nights' }, (s, p) => {
    if (s.phase !== 'night' || s.day < 2 || p.at !== 'live') return;
    const v = { ...seatView(s, null), viewer: null, human: null, role: null, takeover: [] }, first = beatsOf(v).filter((e) => e.round === s.day - 1).at(-2);
    const m = modelOf({ s: v, p: { seen: first.seq, at: 'live' }, notes: { marks: {}, memo: {}, lines: [], guesses: [] }, ui: { ...uiOf(v), party: { members: 9 } }, lang: 'en', layout: LAYOUTS[0], names: {}, night: nightOf(v), art: () => '', artUrl: () => '' });
    assert.equal(m.day, s.day); assert.ok(V.topBar(m, V.screenOf(m)).includes(`Night ${s.day}`)); seen++;
  });
  assert.ok(seen > 0);
});

test('the words of the table are there in every language', () => {
  const keys = Object.keys(TEXT['zh-Hant']).filter((k) => k.startsWith('party.'));
  assert.ok(keys.length >= 14);
  for (const lang of LANGS) for (const k of keys) assert.ok(TEXT[lang][k], `${lang} ${k}`);
});

const SEATS = ['seat_1', 'seat_2', 'seat_3', 'seat_4'];
const said = (seq, text, x = {}) => ({ seq, round: 1, phase: 'day', channel: 'public', speaker: 'seat_1', kind: 'speech', text, ...x });
const cast = (seq, target, x = {}) => ({ seq, round: 1, phase: 'day', channel: 'public', speaker: 'seat_1', kind: 'vote', text: '', target, ...x });
const table = (events, x = {}) => view({ phase: 'day', day: 1, seats: SEATS, table: { runId: 'r1', events }, ...x });
/** The page of one player: what this device keeps, and a clock. */
function reader(kept = { was: null }) {
  const t = { at: 0, kept }; t.missed = createMissed({ memo: () => kept.was, keep: (x) => { kept.was = x; }, now: () => t.at });
  return t;
}

test('the moves of the own seat, and nothing of the others', () => {
  const v = table([said(1, 'mine'), said(2, 'theirs', { speaker: 'seat_2' }), cast(3, 'seat_3'), cast(4, null, { phase: 'pk' })], { secret: { checks: [{ night: 1, seer: 'seat_1', target: 'seat_2', wolf: true }], lastGuard: 'seat_4', potions: { save: false, poison: true } } });
  assert.deepEqual(ownMoves(v).map((x) => [x.k, x.n ?? x.text ?? null]), [['say', 'mine'], ['vote', 3], ['vote', 0], ['check', 2], ['guard', 4], ['save', null]]);
  assert.deepEqual(ownMoves({ ...v, viewer: null }), [], 'a watcher has none');
  const again = structuredClone(v); for (const e of again.table.events) e.seq += 40;
  assert.deepEqual(ownMoves(again).map((x) => x.id), ownMoves(v).map((x) => x.id), 'numbered anew they are the same moves');
});

test('who comes back is told what was done in their place, also after a reload', () => {
  const t = reader(), one = said(1, 'by me'), two = said(2, 'by AI'), three = cast(3, 'seat_3');
  t.missed.see(table([one]), true); assert.deepEqual(t.missed.items(), [], 'opening the page is not coming back');
  t.missed.see(table([one]), false); t.at += 60_000;
  t.missed.see(table([one]), true); t.at += 500; t.missed.see(table([one, two, three]), true);
  assert.deepEqual(t.missed.items().map((x) => x.k), ['say', 'vote'], 'the page fills in a moment after the line is back');
  t.at += 10_000; t.missed.see(table([one, two, three, cast(4, 'seat_2', { round: 2 })]), true);
  assert.equal(t.missed.items().length, 2, 'what comes later is seen as it happens');
  t.missed.clear(); assert.deepEqual(t.missed.items(), []);
  const reload = reader(t.kept); reload.missed.see(table([one, two, three, cast(4, 'seat_2', { round: 2 }), said(5, 'AI again', { round: 2 })]), true);
  assert.deepEqual(reload.missed.items().map((x) => x.text), ['AI again']);
  reload.missed.see(table([], { table: { runId: 'r2', events: [] } }), true); assert.deepEqual(reload.missed.items(), [], 'another match');
});

test('closed right after coming back, it stays closed', () => {
  const t = reader(), all = [said(1, 'by AI')];
  t.missed.see(table([]), true); t.missed.see(table([]), false); t.missed.see(table(all), true);
  assert.equal(t.missed.items().length, 1); t.missed.clear(); t.at += 200; t.missed.see(table(all), true);
  assert.deepEqual(t.missed.items(), []);
});

test('a move the player sent just before the line dropped is not told as somebody else\'s', () => {
  const t = reader(); t.missed.see(table([]), true);
  t.missed.sent({ text: 'my words ' }); t.missed.see(table([]), false); t.at += 4000;
  t.missed.see(table([said(1, 'my words')]), true); assert.deepEqual(t.missed.items(), []);
  t.missed.see(table([said(1, 'my words'), cast(2, 'seat_2')]), true); assert.deepEqual(t.missed.items().map((x) => x.k), ['vote']);
});
