// The match page is a pure view, so the whole of it can be drawn here: every page of whole
// matches (split by table size, so the files run side by side), and every panel in every language.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createGame } from '../components/game-core/src/index.mjs';
import * as T from '../components/multi-context-table/src/index.mjs';
import { makeWolf, levelsFor, nightSteps, SIZES, advisorVars, aliveIds } from '../cards/wolf6/rules.mjs';
import { startPages, unread } from '../cards/wolf6/pages.mjs';
import { LOOKS } from '../cards/wolf6/model.mjs';
import { asRead } from '../cards/wolf6/facts.mjs';
import { TEXT } from '../cards/wolf6/text.mjs';
import * as V from '../cards/wolf6/view.mjs';
import { statusOf } from '../cards/wolf6/status.mjs';
import { saveName, readSaveName, lowRoom, LOBBY } from '../cards/wolf6/save-name.mjs';
import { oldSaves } from '../cards/wolf6/old-saves.mjs';
import { LANGS, LAYOUTS, draw, drawMatches, match, nightOf, sound } from './support/wolf6-pages-drawn.mjs';

test('every page draws at six to eight seats', () => drawMatches([6, 7, 8]));

test('every panel and the page before the deal draw in every language', () => {
  for (const lang of LANGS) {
    const lobby = createGame(makeWolf(T), { capabilities: () => ({}) }, { seed: 'l' });
    for (const layout of LAYOUTS) for (const players of SIZES) for (const level of levelsFor(players)) draw(lobby.state, startPages(), { lang, layout, ui: { setup: { players, level, prefer: 'random', advisor: true }, updated: true } });
    let n = 0;
    match({ players: 12, level: 'advanced', prefer: 'wolfking', seed: 'panels' }, (s, p) => {
      if (n++ % 9) return;
      const { m, cur } = draw(s, p, { lang });
      const speech = m.rows.find((r) => r.x)?.i;
      const sheets = [{ k: 'seat', n: 3 }, { k: 'seat', n: m.me }, { k: 'rec' }, { k: 'menu' }, { k: 'adv' }, { k: 'saves' }, { k: 'saves', del: true }, { k: 'saves', new: true }, { k: 'saves', del: true, ask: 'hg-s1' }, { k: 'saves', load: 'hg-s1' }, { k: 'models' }, { k: 'skip' }, ...(speech !== undefined ? [{ k: 'src', i: speech }] : [])];
      for (const sheet of sheets) sound(V.panelOf(m, sheet), `${lang} panel ${JSON.stringify(sheet)}`);
      for (const rtab of ['t', 's', 'v', 'l', 'w']) { m.ui.rtab = rtab; sound(V.panelOf(m, { k: 'rec' }), `${lang} records ${rtab}`); }
      assert.ok(!V.panelOf(m, { k: 'saves' }).includes('<b>old</b>'), 'a save name is text, never markup');
      for (const status of ['ready', 'running', 'needs_reconcile', 'locked', 'rate_limited', 'failed_uncharged', 'failed_charged', 'insufficient', 'tool_unsupported']) for (const night of [false, true]) for (const out of [false, true])
        for (const x of [{}, { paused: true }, { saveFull: true }, { saveLow: true }, { why: 'the cause' }, { checking: true }, { checked: true }, { switched: true }, { reconnect: true }, { idle: 90 }, { waited: 130 }, { waited: 50 }]) for (const canRetry of [true, false]) {
          const b = statusOf({ turn: { status, charge: 'unknown', canRetry, canSwitchModel: true, canRecheck: true, retryAfterSec: 9, failedStops: canRetry ? 0 : 3, error: { key: 'ai_bad_action', code: 'X-1' } }, seat: night ? 0 : 3, night, out, waited: 0, idle: 0, ...x }, m.w);
          // The bar at night may not name a seat.
          if (b && night) assert.ok(!/3\s?(號|号|番|번)|Seat 3/i.test([b.title, b.body, b.more].join()), `${lang} names a seat at night: ${b.title}`);
          if (b) sound(V.barOf(b, m, { beside: Boolean(cur.nx), open: true }), `${lang} bar ${status} ${JSON.stringify(x)}`);
        }
    });
  }
});

test('the page never tells what the player has not been told', () => {
  for (const [players, level, prefer] of [[12, 'advanced', 'villager'], [9, 'standard', 'seer'], [10, 'standard', 'wolf']]) {
    match({ players, level, prefer, seed: `hide-${players}` }, (s, p) => {
      if (s.phase === 'end') return;
      const { m, html, at } = draw(s, p);
      // A death waits for the page that announces it, and a role shows only for what the reader was told.
      for (const d of s.deaths) if (d.seq > p.seen) assert.equal(m.dead(m.num(d.seat)), undefined, `${at}: ${d.seat} shown out too early`);
      for (const k of m.all) if (k !== m.me && m.known[k]?.role) assert.ok(['pack', 'exploded', 'claw'].includes(m.known[k].from), `${at}: ${k} ${JSON.stringify(m.known[k])}`);
      if (s.phase === 'night' && p.at === 'live' && unread(s, p) === 0) {
        // At night the page is the same whichever seat the engine is waiting for.
        const views = nightOf(s).filter((x) => !x.mine && !x.over).map((night) => draw(s, p, { night }).html);
        const other = { ...s, night: { ...s.night, step: nightSteps(s.n, s.level).at(-1) } };
        const again = nightOf(s).filter((x) => !x.mine && !x.over).map((night) => draw(other, p, { night }).html);
        if (views.length) assert.deepEqual(again, views, at);
      }
      assert.ok(!html.includes('secret'), at);
    });
  }
});

test('texts: the same keys and the same blanks in every language', () => {
  const keys = Object.keys(TEXT['zh-Hant']).sort(), blanks = (x) => [...new Set(String(x).match(/\{\w+\}/g) ?? [])].sort().join();
  for (const lang of LANGS) {
    assert.deepEqual(Object.keys(TEXT[lang]).sort(), keys, lang);
    for (const k of keys) { assert.ok(String(TEXT[lang][k]).trim(), `${lang} ${k} is empty`); assert.equal(blanks(TEXT[lang][k]), blanks(TEXT['zh-Hant'][k]), `${lang} ${k}`); }
  }
  const src = ['view', 'view-parts', 'model', 'status', 'app', 'save-name'].map((f) => readFileSync(new URL(`../cards/wolf6/${f}.mjs`, import.meta.url), 'utf8')).join('\n');
  const used = [...src.matchAll(/\b(?:w|h)\('([a-z]+\.[A-Za-z0-9]+)'/g)].map((x) => x[1]);
  assert.deepEqual([...new Set(used)].filter((k) => !keys.includes(k)), []);
});

test('each persona has the portrait drawn for it', () => {
  const meta = JSON.parse(readFileSync(new URL('../cards/wolf6/art/portraits-meta.json', import.meta.url), 'utf8'));
  for (const [persona, [key]] of Object.entries(LOOKS)) assert.ok(JSON.stringify(meta).includes(key.replace(/^char-/, '')), persona);
});

test('save names carry what the player had read and nothing else', () => {
  const x = { players: 12, level: 'advanced', role: 'wolf', seat: 4, day: 2, when: 'n', state: 'o' };
  const got = readSaveName(saveName(x));
  for (const [k, v] of Object.entries(x)) assert.equal(String(got[k]), String(v), k);
  for (const bad of ['', 'Save 1', 'wf1|', 'wf1|99|x|y', null, undefined, LOBBY]) assert.equal(readSaveName(bad) ?? null, null, String(bad));
  assert.equal(lowRoom([{ key: 'a', bytes: 1000 }], 'a', 1_000_000), false);
  assert.equal(lowRoom([{ key: 'a', bytes: 950_000 }], 'b', 1_000_000), true);
});

test('saves of the version before are listed apart and leave this version\'s alone', () => {
  const rows = { 'hg-s0': { h: { game: 'wolf-table', label: '9 seats', savedAt: 5, conversation: 'c1' }, z: 'x' }, 'hg-s1': { h: { game: 'new', label: 'n' } }, 'hg-s9': 'broken', 'hg-live': {}, other: {} };
  const save = { keys: () => Object.keys(rows), get: (k) => rows[k] };
  assert.deepEqual(oldSaves(save, 'new').map((r) => [r.key, r.label, r.savedAt]), [['hg-s0', '9 seats', 5], ['hg-s9', '', null]]);
  assert.deepEqual(oldSaves({ keys() { throw new Error('off'); } }, 'new'), []);
  assert.deepEqual(oldSaves(undefined, 'new'), []);
});

test('a failed step names its seat only when that gives nothing away', () => {
  const w = (k, v = {}) => TEXT['zh-Hant'][k].replace(/\{(\w+)\}/g, (_, x) => v[x]), turn = { status: 'failed_charged', charge: 'unknown', canRetry: true, error: { code: 'X' } };
  assert.match(statusOf({ turn, seat: 3, speech: true }, w).title, /3號.*發言/);
  assert.match(statusOf({ turn, seat: 3 }, w).title, /3號.*這一步/);
  const shot = statusOf({ turn, seat: 0, secret: true }, w);
  assert.ok(!/號|你/.test(shot.title + shot.more), shot.title);
  // Said beside a Retry button, so it may not speak of the other button.
  assert.match(statusOf({ turn, seat: 3 }, w).body, /「重試」/);
  assert.match(statusOf({ turn, seat: 3 }, w).more, /可能已扣積分/);
});

test('the bar says nothing was charged only when that is certain', () => {
  const w = (k, v = {}) => TEXT['zh-Hant'][k].replace(/\{(\w+)\}/g, (_, x) => v[x]), said = (turn, x = {}) => statusOf({ turn: { canRetry: true, error: { code: 'X' }, ...turn }, seat: 3, ...x }, w).more;
  for (const night of [false, true]) {
    assert.match(said({ status: 'insufficient' }, { night }), /沒有扣積分/);
    assert.match(said({ status: 'insufficient', charge: 'some' }, { night }), /已扣積分/);
    assert.match(said({ status: 'insufficient', charge: 'unknown' }, { night }), /可能已扣積分/);
  }
  assert.match(said({ status: 'needs_reconcile' }, { paused: true }), /可能已扣積分/);
  assert.match(said({ status: 'ready' }, { paused: true }), /沒有扣積分/);
});

test('the advisor is told the table as far as the page has told it', () => {
  let ahead = 0;
  for (const prefer of ['villager', 'seer', 'wolf']) match({ players: 12, level: 'advanced', prefer, seed: `advisor-${prefer}` }, (s, p) => {
    const { m } = draw(s, p), v = advisorVars(T, asRead(s, p.seen), {});
    if (s.phase === 'end') return;
    assert.deepEqual(v.living.map(m.num), m.alive); assert.equal(v.count.living, m.alive.length); assert.equal(m.num(v.sheriff), m.sheriff); assert.equal(v.day, m.day);
    assert.ok(v.record.filter((e) => e.kind === 'speech' && e.channel === 'public').length <= m.rows.length);
    ahead += v.living.length !== aliveIds(s).length;
  });
  assert.ok(ahead, 'the rules were never ahead of the page');
});

test('the draft box is there while the player reads and waits, and becomes the speech on their turn', () => {
  const at = {};
  match({ players: 9, level: 'standard', prefer: 'villager', seed: 'pad' }, (s, p) => {
    const { m, cur } = draw(s, p), pad = V.padOf(m, cur), key = m.iAmOut ? `out-${m.page.v}` : m.page.v;
    (at[key] ??= new Set()).add(`${pad.on}|${pad.my}`);
    // Nothing on the page sends before the player's turn, and the turn itself offers one way to send.
    assert.equal(V.nextOf(m, cur, null).a === 'send', false);
    if (pad.my) assert.equal(m.page.v, 'compose');
  });
  assert.deepEqual([...at.read], ['true|false']); assert.deepEqual([...at.compose], ['true|true']);
  assert.deepEqual([...at.vote], ['false|false']);
  if (at['out-read']) assert.deepEqual([...at['out-read']], ['false|false']);
});

test('last words are written in the same box, though the player is already out', () => {
  let found = 0;
  for (const seed of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) match({ players: 9, level: 'standard', prefer: 'villager', seed: `last-${seed}` }, (s, p) => {
    const { m, cur } = draw(s, p);
    if (m.page.v !== 'compose' || m.page.why !== 'last') return;
    found += 1; assert.equal(m.iAmOut !== undefined && Boolean(m.iAmOut), true);
    assert.deepEqual([V.padOf(m, cur).on, V.padOf(m, cur).my], [true, true]);
  });
  assert.ok(found, 'no match reached last words');
});

test('a vote chosen ahead counts for that vote only, never for the one a tie opens', () => {
  let voted = 0;
  match({ players: 9, level: 'standard', prefer: 'villager', seed: 'queue' }, (s, p) => {
    if (s.step?.kind !== 'vote' || p.at !== 'live') return;
    const n = (open) => ({ marks: {}, memo: {}, lines: [], guesses: [], queued: { open, n: 0 }, showMarks: true });
    const now = draw(s, p, { n: n(s.step.open) }).m, before = draw(s, p, { n: n(s.step.open - 1) }).m;
    voted += 1; if (!s.voted.includes(s.human)) { assert.equal(now.queued, 0); assert.equal(before.queued, undefined); }
    // Chosen ahead, the page says so at once instead of asking again.
    if (s.step.order.includes(s.human) && !s.voted.includes(s.human)) { assert.equal(now.page.v, 'voting'); assert.equal(before.page.v, 'vote'); }
    if (s.voted.includes(s.human)) assert.equal(before.queued, s.secret.votes[s.human].target ? before.num(s.secret.votes[s.human].target) : 0, 'the ballot cast is the one shown');
  });
  assert.ok(voted);
});

test('what comes while the player types waits behind Next, and trouble keeps its button above the keyboard', () => {
  let waits = 0;
  match({ players: 9, level: 'standard', prefer: 'villager', seed: 'typing' }, (s, p) => {
    if (s.phase === 'end' || p.at !== 'live') return;
    const free = draw(s, p);
    if (free.m.page.v !== 'wait' || !free.m.next) return;
    waits += 1;
    const { m, cur } = draw(s, p, { held: { page: free.m.page, seat: free.m.next } }), next = V.nextOf(m, cur, null);
    assert.equal(cur.h, free.cur.h); assert.equal(next.a, 'next'); assert.equal(V.nextOf(free.m, free.cur, null).a, '');
    const line = V.typingLine(m, cur, null, next); assert.match(line.h, /data-a="next"/); assert.ok(line.go);
    const bar = statusOf({ turn: { status: 'failed_uncharged', charge: 'none', canRetry: true, error: { code: 'X' } }, seat: 3, speech: true }, m.w);
    assert.match(V.typingLine(m, cur, bar, V.nextOf(m, cur, bar)).h, /data-a="retry"/);
  });
  assert.ok(waits);
});

test('trouble a retry cannot mend says its cause and offers only what helps', () => {
  const w = (k, v = {}) => TEXT['zh-Hant'][k].replace(/\{(\w+)\}/g, (_, x) => v[x]);
  const of = (key, x = {}, night = false) => statusOf({ turn: { status: 'failed_uncharged', charge: 'none', canRetry: false, canSwitchModel: true, error: { key, code: 'X' }, ...x }, why: '原因', seat: night ? 0 : 3, night }, w);
  assert.equal(of('signed_out').main, null); assert.match(of('signed_out').body, /^原因/);
  assert.equal(of('context_full').main[0], 'model'); assert.equal(of('unsaved_progress').main[0], 'fromsave');
  assert.deepEqual([of('ai_moderated', { canRetry: true }).main[0], of('ai_moderated', { canRetry: true }).side[0]], ['model', 'retry']);
  // At night a charge would say that somebody was at work.
  assert.equal(of('conflict', { canRetry: true }, true).body, '原因'); assert.equal(of('conflict', { canRetry: true }, true).main[0], 'retry');
});

test('the last page tells every night: who was guarded, attacked, poisoned and checked, and who went out', () => {
  let nights = 0, checks = 0;
  match({ players: 12, level: 'standard', prefer: 'seer', seed: 'recap' }, (s, p) => {
    if (p.at !== 'live' || s.phase !== 'end') return;
    const page = draw(s, p); if (page.m.page.v !== 'end') return;
    const w = page.m.w, no = (id) => w('common.seatNo', { n: s.seats.indexOf(id) + 1 });
    for (const x of s.log) {
      nights += 1;
      if (x.kill) assert.ok(page.html.includes(w('recap.kill', { seat: no(x.kill) })), `night ${x.night} attack`);
      if (x.check) { checks += 1; assert.ok(page.html.includes(w('recap.check', { seat: no(x.check.target), result: w(x.check.wolf ? 'mark.wolf' : 'mark.good') })), `night ${x.night} check`); }
      assert.ok(page.html.includes(x.died.length ? w('recap.died', { list: x.died.map(no).join(w('common.listSep')) }) : w('dawn.nobodyOut')), `night ${x.night} result`);
    }
  });
  assert.ok(nights > 0 && checks > 0);
});

test('a wolf player sees its own pack on every vote, and may still vote for them', () => {
  const seen = new Set();
  for (const seed of ['p1', 'p2', 'p3']) match({ players: 12, level: 'advanced', prefer: 'wolf', seed }, (s, p) => {
    if (p.at !== 'live' || s.step?.kind !== 'vote') return;
    const { m, html } = draw(s, p);
    if (m.page.v !== 'vote') return;
    const cards = html.match(/<button class="cand".*?<\/button>/gs) ?? [];
    for (const card of cards) {
      const k = Number(/data-n="(\d+)"/.exec(card)[1]), pack = m.known[k]?.from === 'pack' && !m.dead(k);
      assert.equal(card.includes('class="m tm"'), pack, `seat ${k}`);
      if (pack) { assert.ok(!/ disabled/.test(card)); seen.add(m.page.why); }
    }
  });
  assert.ok(seen.has('day') && seen.size > 1, [...seen].join());
});

test('no style or script tag is written in the card: the platform takes them out of its text, strings included', () => {
  const dir = new URL('../cards/wolf6/', import.meta.url);
  for (const file of readdirSync(dir).filter((x) => x.endsWith('.mjs'))) assert.doesNotMatch(readFileSync(new URL(file, dir), 'utf8'), /<\/?(style|script)\b/i, file);
});

test('a chat that did not connect says so before the deal, ahead of the note on old saves', () => {
  for (const lang of LANGS) {
    const lobby = createGame(makeWolf(T), { capabilities: () => ({}) }, { seed: 'l' });
    const page = (x) => draw(lobby.state, startPages(), { lang, ui: { setup: { players: 6, level: 'standard', prefer: 'random', advisor: false }, ...x } }).html;
    const cue = (x) => page(x).match(/<p class="cue">[^<]*<\/p>/g)?.length ?? 0;
    assert.equal(cue({}), 0, lang);
    assert.notEqual(page({ unlinked: true }), page({ updated: true }), lang);
    assert.equal(page({ unlinked: true, updated: true }), page({ unlinked: true }), lang);
    assert.equal(cue({ unlinked: true, updated: true }), 1, lang);
    // The line above says why; a press that only said it again would cover the button.
    const deal = (ui) => page(ui).match(/<button class="btn go" data-a="deal"[^>]*>/)[0];
    assert.match(deal({ unlinked: true }), / disabled>/, lang); assert.doesNotMatch(deal({}), / disabled>/, lang);
  }
});

const firstPage = (lang, check) => { let done = false; match({ players: 6, level: 'standard', prefer: 'villager', seed: 'first' }, (s, p) => { if (done) return; done = true; check(draw(s, p, { lang }).m); }); };

test('the role page goes by the game\'s name: it stands before the first night, not on a day', () => {
  for (const lang of LANGS) firstPage(lang, (m) => {
    const at = { ...m, page: { v: 'role' }, talk: null };
    assert.equal(V.headOf(at, V.screenOf(at))[0], TEXT[lang]['top.title'], lang);
  });
});

test('the 1.x save says how many slots it takes; one slot goes without saying', () => {
  for (const lang of LANGS) firstPage(lang, (m) => {
    const page = (takes) => { m.ui.slots = { ...m.ui.slots, rows: [{ key: 'legacy', legacy: true, takes }] }; return V.panelOf(m, { k: 'saves', del: true }); };
    const says = (n) => TEXT[lang]['saves.takes'].replace('{n}', n);
    assert.ok(page(5).includes(says(5)), lang);
    assert.ok(!page(1).includes(says(1)), lang);
  });
});

test('the lit tab is the panel shown, and Seats opens a seat even while the table came up by itself', () => {
  let seen = 0;
  match({ players: 9, level: 'standard', prefer: 'villager', seed: 'tabs' }, (s, p) => {
    const { m, cur } = draw(s, p, { lang: 'zh-TW' });
    if (m.night || m.layout.big || !m.rows.length) return;
    for (const hold of [false, true]) {
      m.ui.pin = 'seat'; m.ui.hold = hold;
      const html = V.sideOf(m, cur), table = html === `<div class="pb">${V.tableOf(m)}</div>`;
      assert.equal(V.tabOf(m), table ? 'table' : 'seat', m.page.v);
      if (table && ++seen) assert.ok(!hold, 'a pressed Seats tab shows a seat');
    }
    m.ui.hold = false;
  });
  assert.ok(seen, 'the match reached a page where the table comes up by itself');
});

test('leaving a match asks in the save list; with every slot taken it says which match would be lost', () => {
  const name = (x) => saveName({ players: 9, level: 'standard', role: 'seer', seat: 3, day: 2, when: 'd', thread: 'aaa', ...x });
  for (const lang of LANGS) firstPage(lang, (m) => {
    m.ui.canSaveCopy = true;
    m.ui.slots = { ...m.ui.slots, used: 8, total: 8, here: readSaveName(name()), rows: [{ key: 'hg-s0', current: true, label: name({ kept: true }) }, { key: 'hg-s1', label: name({ kept: true }) }, { key: 'hg-s2', label: name() }] };
    const T = TEXT[lang], page = (sheet) => V.panelOf(m, { k: 'saves', ...sheet }), full = T['saves.askFull'].split('{what}');
    const list = page({});
    assert.equal(list.split(T['saves.kept']).length, 2, `${lang}: only the save the game keeps is marked, not the match being played`);
    // Red is for what cannot be undone; a match that stays in the saves is no such thing.
    const red = (sheet) => /class="sv ask lose"/.test(page(sheet));
    assert.deepEqual([{ load: 'hg-s2' }, { new: true }, { load: 'hg-s2', full: true }, { new: true, full: true }, { del: true, ask: 'hg-s2' }].map(red), [false, false, true, true, true]);
    assert.ok(page({ load: 'hg-s2' }).includes(T['saves.askLoad']) && page({ new: true }).includes(T['saves.askNew']), lang);
    for (const [sheet, act, drop] of [[{ load: 'hg-s2', full: true }, 'svload', 'saves.dropLoad'], [{ new: true, full: true }, 'svnew', 'saves.dropNew']]) {
      const html = page(sheet), box = html.slice(html.indexOf('<div class="q">')), at = (k) => box.search(new RegExp(`<button[^>]*data-a="${act}"[^>]*data-k="${k}"`)), del = at('del'), lose = at('drop');
      assert.ok(full.every((x) => html.includes(x)) && html.includes(T['role.name.seer']) && html.includes(T['saves.whenDay'].replace('{day}', 2)), `${lang}: the match that would be lost is named`);
      assert.ok(del >= 0 && del < lose && html.includes(T[drop]), `${lang}: deleting a save comes first`);
      assert.doesNotMatch(box.slice(lose).match(/^<button[^>]*>/)[0], /class="btn[^"]*\bgo\b/, 'going without keeping it is not the main button');
      sound(html, `${lang} full ${act}`);
    }
  });
});

test('old saves can go in one step: asked once, and what the deal waits for is said', () => {
  for (const lang of LANGS) firstPage(lang, (m) => {
    const page = (rows, sheet) => { m.ui.slots = { ...m.ui.slots, used: 10, total: 10, rows }; return V.panelOf(m, { k: 'saves', del: true, ...sheet }); };
    const old = [{ key: 'legacy', legacy: true, takes: 7 }, { key: 'hg-s0', old: true }], fill = (k) => TEXT[lang][k].replace('{n}', 8);
    assert.ok(page(old, { deal: true }).includes(fill('saves.oldFull')), lang);
    assert.ok(page(old, {}).includes(fill('saves.oldSome')), lang);
    assert.ok(!page(old, { deal: true }).includes('data-a="svold"'), 'nothing is deleted by the first tap');
    const sure = page(old, { deal: true, ask: 'old' });
    assert.ok(sure.includes('data-a="svold"') && sure.includes(TEXT[lang]['saves.oldYesDeal']) && sure.includes(TEXT[lang]['saves.oldAsk']), lang);
    assert.ok(!page([], {}).includes(TEXT[lang]['saves.oldAll']), lang);
    sound(sure, `${lang} old saves`);
  });
});

test('no layout hides the panel sheet: the pages with no side column have nowhere else to show one', () => {
  const css = readFileSync(new URL('../cards/wolf6/style.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /#wf-sheet\{[^}]*display:none/);
});

test('a locked page waits for nobody, stops nothing and has a way out', () => {
  let drawn = 0;
  match({ players: 6, level: 'standard', prefer: 'villager', seed: 'lock' }, (s, p) => {
    for (const lang of LANGS) {
      const { m, cur } = draw(s, p, { lang, ui: { locked: 'newer_progress' } }), next = V.nextOf(m, cur, null), lock = V.lockOf(m, 'HR-NEWER-SAVE');
      sound(lock, lang);
      assert.deepEqual([...V.topBar(m, cur).matchAll(/data-a="([^"]*)"/g)].map((x) => x[1]), ['leave']);
      assert.equal(next.a, ''); assert.doesNotMatch(next.h.replace(/<[^>]*>/g, ''), /\d/);
      assert.match(lock, /<button[^>]*data-a="leave"/);
      // The page cannot tell another tab from a reload during a call that was charged.
      assert.doesNotMatch(lock, /沒有送出|没有发送|Nothing was sent|何も送信|아무것도 보내지/);
      drawn++;
    }
  });
  assert.ok(drawn > 50);
});

test('seats go by the name of the person, and only the models panel names a model', () => {
  const ui = { modelName: () => 'Model X9', ownModels: true };
  for (const lang of LANGS) {
    let n = 0, full = 0;
    match({ players: 12, level: 'advanced', prefer: 'villager', seed: 'names' }, (s, p) => {
      if (n++ % 5) return;
      for (const layout of LAYOUTS) {
        const { m, html, at } = draw(s, p, { lang, layout, ui });
        assert.ok(!html.includes('X9'), at);
        for (const sheet of [{ k: 'seat', n: m.me === 3 ? 4 : 3 }, { k: 'rec' }, { k: 'menu' }]) assert.ok(!V.panelOf(m, sheet).includes('X9'), `${at} ${sheet.k}`);
        assert.ok(V.panelOf(m, { k: 'models' }).includes('Model X9'), at);
        const seats = V.dockOf(m, {}).h.split('<button class="seat').slice(1);
        for (const [i, h] of seats.entries()) {
          const k = i + 1;
          if (k === m.me) assert.ok(!h.includes('class="nm"'), `${at} ${k}`);
          else assert.ok(h.includes(`<b class="nm">${m.person(k).name}</b>`), `${at} ${k}: ${h}`);
        }
        // The name takes no room from what a seat claims to be and who suspects it.
        const row = m.rows.find((r) => r.s !== m.me && !m.dead(r.s) && !m.known[r.s]);
        if (!row || layout.strip) continue;
        const h = V.dockOf({ ...m, rows: [...m.rows, { ...row, claim: { role: 'seer', quote: '' } }], pressOn: () => [1, 2] }, {}).h.split('<button class="seat')[row.s];
        assert.match(h, /<span class="lbl two"><b class="nm">[^<]+<\/b><u class="rw rc-seer">[^<]+<\/u><i>/, at);
        full++;
      }
    });
    assert.ok(full, `${lang}: no seat with a claim and a suspicion was drawn`);
  }
});
