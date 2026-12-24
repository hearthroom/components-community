// What a role is, for a player who has never met it: the same words whoever holds it this match.
import test from 'node:test';
import assert from 'node:assert/strict';
import { draw, match } from './support/wolf6-pages-drawn.mjs';
import { guideOf } from '../cards/wolf6/view.mjs';
import { ROLES, boardOf, isWolf } from '../cards/wolf6/rules.mjs';
import { TEXT } from '../cards/wolf6/text.mjs';

const plain = (html) => html.replace(/<[^>]*>/g, '');
const page = (opts, want) => { let got = null; match(opts, (s, p) => { if (!got && want(s, p)) got = { s: structuredClone(s), p }; }); assert.ok(got); return got; };

test('every role is explained in every language: side, what it does, how it wins, what to try first', () => {
  const { s, p } = page({ players: 12, level: 'advanced', prefer: 'villager', seed: 'guide' }, (s) => s.phase === 'night');
  for (const lang of Object.keys(TEXT)) {
    const T = TEXT[lang], { m } = draw(s, p, { lang });
    for (const r of ROLES) {
      const text = plain(guideOf(m, r)), camp = T[isWolf(r) ? 'role.campWolf' : 'role.campGood'];
      for (const want of [T['role.name.' + r], camp, T['role.howToWin'], T['role.advice.' + r]]) assert.ok(text.includes(want), `${lang} ${r}: ${want}`);
      assert.equal(text.split(camp).length, 2, `${lang} ${r} names its side once`);
      assert.equal(text.includes(T['role.notInGame']), !boardOf(12, 'advanced')[r], `${lang} ${r}`);
    }
  }
});

test('an explanation says nothing about this match', () => {
  const at = (seed, prefer) => { const { s, p } = page({ players: 9, level: 'standard', prefer, seed }, (s) => s.phase === 'day' && s.day === 2); return draw(s, p).m; };
  const a = at('one', 'villager'), b = at('two', 'seer');
  for (const r of ROLES) assert.equal(guideOf(a, r), guideOf(b, r), r);
});

test('role cards and the role words in a speech open it; the words of the page itself do not', () => {
  const { s, p } = page({ players: 9, level: 'standard', prefer: 'villager', seed: 'guide' }, (s, p) => p.at !== 'live' && s.table.events.some((e) => e.seq === p.at && e.kind === 'speech'));
  s.table.events.find((e) => e.seq === p.at).text = '我是預言家，昨晚查了3號，是狼人。';
  const { cur } = draw(s, p);
  assert.match(cur.h, /<button class="rw gw rc-seer" data-a="guide" data-k="seer">預言家<\/button>/);
  assert.match(cur.h, /data-a="guide" data-k="wolf">狼人</);
  const night = page({ players: 9, level: 'standard', prefer: 'villager', seed: 'guide' }, (s) => s.phase === 'night'), cards = draw(night.s, night.p).cur.h;
  for (const r of Object.keys(boardOf(9, 'standard'))) assert.ok(cards.includes(`data-a="guide" data-k="${r}"`) || !boardOf(9, 'standard')[r], r);
});
