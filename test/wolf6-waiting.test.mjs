// Whenever the match waits for somebody the page says for what, and at night only what the board
// and the page's own clock already tell.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TEXT } from '../cards/wolf6/text.mjs';
import { nightSteps } from '../cards/wolf6/rules.mjs';
import { unread } from '../cards/wolf6/pages.mjs';
import { sinceSent } from '../cards/wolf6/waiting.mjs';
import * as V from '../cards/wolf6/view.mjs';
import { statusOf, haltOf } from '../cards/wolf6/status.mjs';
import { LANGS, draw, match, nightOf } from './support/wolf6-pages-drawn.mjs';

const T = TEXT['zh-Hant'], dark = (s, p) => s.phase === 'night' && p.at === 'live' && unread(s, p) === 0;
const plain = (html) => html.replace(/<[^>]*>/g, '');
const BOARDS = [[6, 'standard'], [8, 'standard'], [9, 'standard'], [10, 'standard'], [12, 'standard'], [12, 'advanced']];

test('every part of the night says what is going on, on the page, the button and the header', () => {
  for (const [players, level] of BOARDS) {
    let seen = 0;
    match({ players, level, prefer: 'villager', seed: `wait-${players}` }, (s, p) => {
      if (!dark(s, p) || seen++) return;
      for (const lang of LANGS) for (const night of nightOf(s)) {
        const { m, cur } = draw(s, p, { night, lang }), key = night.step ? `night.step.${night.step}` : `night.${night.wait}`, title = TEXT[lang][key];
        assert.ok(title, `${lang} ${key}`);
        assert.ok(plain(cur.h).includes(title) && plain(cur.sc.h).includes(title), `${lang} ${key} on the page`);
        if (night.step) { const short = TEXT[lang][`night.short.${night.step}`]; assert.ok(V.nextOf(m, cur, null).h.includes(TEXT[lang]['night.acting']) && V.headOf(m, cur)[1] === short, `${lang} ${short}`); }
        // The whole order of this board, no more: a role that is not on it is not hinted at.
        assert.equal((cur.h.match(/<ol class="nord".*?<\/ol>/s)?.[0].match(/<li\b/g) ?? []).length, nightSteps(s.n, s.level).length, `${lang} ${key}`);
      }
    });
    assert.ok(seen, `${players} ${level}`);
  }
});

test('a role that is out, a used potion, a small pack or a quick answer changes nothing at night', () => {
  let compared = 0;
  for (const [players, level] of [[9, 'standard'], [12, 'standard']]) match({ players, level, prefer: 'villager', seed: `same-${players}` }, (s, p) => {
    if (!dark(s, p)) return;
    const views = nightOf(s), pages = (x) => views.map((night) => draw(x, p, { night }).html), whole = pages(s);
    const seats = (r) => s.seats.filter((id) => s.secret.roles[id] === r && id !== s.human);
    for (const role of ['guard', 'witch', 'seer', 'wolf']) assert.deepEqual(pages({ ...s, out: [...new Set([...s.out, ...seats(role)])] }), whole, `${role} out`);
    assert.deepEqual(pages({ ...s, secret: { ...s.secret, potions: { save: false, poison: false } } }), whole, 'no potion left');
    for (const step of nightSteps(s.n, s.level)) assert.deepEqual(pages({ ...s, night: { ...s.night, step } }), whole, `the rules are on ${step}`);
    compared++;
  });
  assert.ok(compared);
});

test('by day a wait names who is thinking about what, unless that would tell a secret', () => {
  const seen = {};
  for (const seed of ['d1', 'd2', 'd3']) match({ players: 12, level: 'standard', prefer: 'hunter', seed }, (s, p) => {
    if (p.at !== 'live' || s.phase !== 'day') return;
    const { m, cur, html } = draw(s, p), v = m.page.v, no = (n) => `${n}號`;
    if (v === 'wait' && m.next) { seen.speak = 1; assert.ok(plain(html).includes(T[m.page.why === 'last' ? 'wait.lastWords' : 'wait.thinking'])); }
    if (v === 'wait' && !m.next) { seen.secret = 1; assert.ok(plain(cur.h).includes(T['wait.step'])); assert.doesNotMatch(cur.h.split('class="wrap"')[0], /\d+號/); }
    if (v === 'voting' && m.count.done < m.count.total && m.count.voters[m.count.done] !== m.me) { seen.voting = 1; assert.ok(plain(cur.h).includes(T['vote.thinking'].replace('{seat}', no(m.count.voters[s.step.at])))); }
    if (v === 'askwait') { seen.ask = 1; assert.match(plain(cur.h), /號正在決定/); }
  });
  for (const k of ['speak', 'voting', 'ask']) assert.ok(seen[k], k);
});

test('a wait nobody may be named in says when it takes long', () => {
  let drawn = 0;
  match({ players: 9, level: 'standard', prefer: 'villager', seed: 'slow' }, (s, p) => {
    if (drawn || p.at !== 'live' || s.phase !== 'day') return;
    const gone = { seen: p.seen, at: -1 }; // a page that is no longer there falls back to the unnamed wait
    const quick = draw(s, gone, { ui: { waited: 12 } }), slow = draw(s, gone, { ui: { waited: 50 } });
    assert.equal(quick.m.page.seat, null); drawn++;
    assert.ok(!quick.cur.h.includes(T['wait.slow'])); assert.ok(slow.cur.h.includes(T['wait.slow']));
  });
  assert.ok(drawn);
});

test('what is said while waiting never speaks of credits', () => {
  for (const lang of LANGS) for (const [k, text] of Object.entries(TEXT[lang])) if (/^(night\.|wait\.|vote\.thinking|sheriff\.thinking)/.test(k)) assert.doesNotMatch(text, /積分|积分|扣|credit|ポイント|포인트/i, `${lang} ${k}`);
});

test('a seat is waited for from the moment it is asked', () => {
  let x = sinceSent({ key: '', since: 0 }, 'a', 1000, false);
  x = sinceSent(x, 'a', 90000, false); assert.equal(x.since, 90000, 'not asked yet');
  x = sinceSent(x, 'a', 95000, true); assert.equal(x.since, 90000);
  assert.equal(sinceSent(x, 'b', 99000, true).since, 99000, 'the next seat of the same turn starts over');
});

test('a vote chosen ahead counts as the player\'s own, not as the seat still deciding', () => {
  let seen = 0;
  match({ players: 9, level: 'standard', prefer: 'villager', seed: 'ahead' }, (live, p) => {
    if (live.step?.kind !== 'vote' || p.at !== 'live' || live.voted.includes(live.human) || live.step.order.indexOf(live.human) < 1) return;
    // The same vote as it stood when the first seat was still deciding.
    const s = structuredClone(live); s.step.at = 0; s.voted = []; s.secret.votes = {};
    const n = { marks: {}, memo: {}, lines: [], guesses: [], peek: false, showMarks: true, draft: '', queued: { open: s.step.open, n: 0 } }, { m, cur } = draw(s, p, { n });
    assert.equal(m.page.v, 'voting'); assert.deepEqual([m.count.did, m.count.done], [[m.me], 1]);
    assert.equal(m.count.now, s.seats.indexOf(s.step.order[0]) + 1); assert.ok(plain(cur.h).includes(TEXT['zh-Hant']['vote.thinking'].replace('{seat}', m.count.now + '號')));
    seen++;
  });
  assert.ok(seen);
});

// Every state in which the match waits for the player.
const HELD = { full: { saveFull: true }, credits: { turn: { status: 'insufficient', canRetry: true } }, failed: { turn: { status: 'failed_uncharged', canRetry: true, error: { code: 'X' } } },
  unsure: { turn: { status: 'needs_reconcile' } }, tools: { turn: { status: 'tool_unsupported' } }, stopped: { paused: true }, line: { line: { model: 'M' } } };

test('while only the player can move the match on, no page says that somebody is at work', () => {
  const seen = { night: 0, wait: 0 };
  match({ players: 9, level: 'standard', prefer: 'villager', seed: 'held' }, (s, p) => {
    const night = dark(s, p), base = draw(s, p);
    if (seen[night ? 'night' : 'wait'] || (!night && (base.m.page.v !== 'wait' || !base.m.next))) return;
    seen[night ? 'night' : 'wait'] += 1;
    for (const lang of LANGS) for (const [name, x] of Object.entries(HELD)) for (const at of night ? nightOf(s).filter((n) => n.step).flatMap((n) => [n, { ...n, slow: true }]) : [null]) {
      const bar = statusOf({ turn: { status: 'idle' }, night, seat: night ? 0 : 3, speech: true, ...x }, (k, v) => base.m.w(k, v)), halt = haltOf(bar);
      const { m, cur } = draw(s, p, { lang, ...(at ? { night: at } : {}), ui: { halt } }), said = TEXT[lang][name === 'full' ? 'next.fullSaves' : 'next.halted'], where = `${lang} ${name}`;
      assert.ok(said, where);
      for (const html of [cur.h, cur.sc.h]) { assert.ok(html.includes(said), where); assert.ok(!html.includes('class="dots"') && !html.includes('wf-wt') && !html.includes(TEXT[lang]['night.slow']), `${where}: nothing moves`); }
      assert.ok(V.headOf(m, cur).join(' ').includes(said), `${where} in the header`);
      assert.match(V.topBar(m, cur), /class="stop" data-a="stop" disabled/, `${where}: nothing to stop`);
      const next = V.nextOf(m, cur, bar);
      if (name === 'full') assert.ok(next.a === '' && next.h.includes(said), where); else assert.ok(!next.h.includes(TEXT[lang]['night.acting']), where);
    }
  });
  assert.deepEqual(seen, { night: 1, wait: 1 });
  // What goes on by itself keeps its own words and its Stop.
  for (const night of [true, false]) { const bar = statusOf({ turn: { status: 'running', rejoining: true }, night, seat: 3, checking: true, rejoin: 'R' }, (k) => k); assert.deepEqual([bar.title, bar.info, bar.main, haltOf(bar)], ['R', true, null, '']); }
  const w = (k) => k;
  for (const x of [{ turn: { status: 'rate_limited' } }, { turn: { status: 'idle', stopping: true } }, { turn: { status: 'running' }, checking: true }, { turn: { status: 'running' }, seat: 3, waited: 60 }]) assert.equal(haltOf(statusOf(x, w)), '');
});

test('while a call is on its way Stop can be pressed and nothing says the match is held, whatever the page was showing', () => {
  let seen = 0;
  match({ players: 9, level: 'standard', prefer: 'villager', seed: 'held' }, (s, p) => {
    const night = dark(s, p), base = draw(s, p);
    if (seen & (night ? 1 : 2) || (!night && (base.m.page.v !== 'wait' || !base.m.next))) return;
    seen |= night ? 1 : 2;
    for (const [name, x] of Object.entries(HELD)) {
      const bar = statusOf({ turn: { status: 'idle' }, night, seat: night ? 0 : 3, speech: true, ...x }, base.m.w);
      assert.ok(haltOf(bar), name); assert.equal(haltOf(bar, true), '', name);
      for (const halt of [haltOf(bar), haltOf(bar, true)]) for (const stopped of [true, false]) {
        const { m, cur } = draw(s, p, { ...(night ? { night: nightOf(s).find((n) => n.step) } : {}), ui: { halt, stopped, flying: true } });
        assert.doesNotMatch(V.topBar(m, cur), /data-a="stop" disabled/, `${name}: a call on its way can be stopped`);
      }
      // The bar of a match with no free place goes with the first call, not once it is answered.
      if (name === 'full') assert.equal(statusOf({ turn: { status: 'running' }, night, seat: 3, saveFull: true, flying: true }, base.m.w), null);
    }
  });
  assert.equal(seen, 3);
});
