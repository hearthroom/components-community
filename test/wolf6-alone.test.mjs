// A match alone is the same as it was before friends could join: every page of whole matches is
// compared with a fingerprint taken from the version without rooms.
// A change to these pages that is meant to be: WOLF6_ALONE=write node --test test/wolf6-alone.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import * as V from '../cards/wolf6/view.mjs';
import css from '../cards/wolf6/style.mjs';
import { createGame } from '../components/game-core/src/index.mjs';
import * as T from '../components/multi-context-table/src/index.mjs';
import { levelsFor, makeWolf } from '../cards/wolf6/rules.mjs';
import { startPages, unread } from '../cards/wolf6/pages.mjs';
import { LANGS, LAYOUTS, draw, match, nightOf } from './support/wolf6-pages-drawn.mjs';

const FILE = new URL('./fixtures/wolf6-alone.json', import.meta.url), write = process.env.WOLF6_ALONE === 'write';
const kept = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {}, now = {};
const digest = (x) => createHash('sha256').update(x).digest('hex').slice(0, 16);
const PANELS = [{ k: 'menu' }, { k: 'rec' }, { k: 'models' }, { k: 'seat', n: 2 }, { k: 'saves' }];

// The saves panel shows local time and omits the year for saves from this year.
// Reproduce the original viewer's clock so the full panel stays in the comparison.
test.beforeEach((t) => {
  const previous = process.env.TZ;
  process.env.TZ = 'Asia/Taipei';
  t.after(() => {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  });
  t.mock.method(Date, 'now', () => Date.UTC(2026, 0, 1));
});

for (const [players, level, prefer] of [[6, 'easy', 'seer'], [6, 'easy', 'wolf'], [9, 'standard', 'villager'], [9, 'standard', 'witch'], [9, 'standard', 'wolf'], [12, 'standard', 'hunter'], [12, levelsFor(12).at(-1), 'wolf']]) {
  test(`${players} seats, ${level}, ${prefer}: every page of the match is as it was`, () => {
    const name = `${players}-${level}-${prefer}`, pages = [];
    const keep = (s, p, x) => { const { m, html, at } = draw(s, p, x); pages.push([at, digest(html + PANELS.map((k) => V.panelOf(m, k)).join('\n'))]); };
    match({ players, level, prefer, seed: `alone-${name}` }, (s, p, i) => {
      const x = { lang: LANGS[i % 5], layout: LAYOUTS[i % 3] };
      keep(s, p, x);
      if (s.phase === 'night' && p.at === 'live' && unread(s, p) === 0) for (const night of nightOf(s)) keep(s, p, { ...x, night });
    });
    now[name] = pages.map(([at, x]) => `${at} ${x}`);
    if (!write) {
      const was = kept[name] ?? [], i = now[name].findIndex((x, k) => x !== was[k]);
      assert.equal(i, -1, `page ${i}: ${now[name][i]}, was ${was[i]}`);
      assert.equal(now[name].length, was.length);
    }
  });
}

test('before the deal: every size and board, in every language, is as it was', () => {
  const { state } = createGame(makeWolf(T), { capabilities: () => ({}) }, { seed: 'alone' }), pages = [];
  for (const lang of LANGS) for (const layout of LAYOUTS) for (let players = 6; players <= 12; players++) for (const level of levelsFor(players)) {
    const { m, html } = draw(state, startPages(), { lang, layout, ui: { setup: { players, level, prefer: 'random', advisor: true } } });
    pages.push(html, V.panelOf(m, { k: 'menu' }), V.panelOf(m, { k: 'saves' }));
  }
  now.setup = digest(pages.join('\n'));
  if (!write) assert.equal(now.setup, kept.setup);
});

test('what the styles say of friends reaches nothing of a match alone', () => {
  const alone = css.replace(/\/\*[^]*?\*\//g, '').split('\n').map((x) => x.trim()).filter((x) => x && !/#wf-(room|strip|hold|foot|again)\b(?! \*)|\.party\b|\.friends\b|\.people\b/.test(x));
  now.styles = digest(alone.map((x) => x.replace(':where(:not(#wf-room *,#wf-strip *,#wf-hold *,#wf-again *))', '').replace('.hr-card-wolf :is(button,input,textarea,select)', '.hr-card-wolf button,.hr-card-wolf input,.hr-card-wolf textarea,.hr-card-wolf select')).join('\n'));
  if (!write) assert.equal(now.styles, kept.styles);
});

test.after(() => { if (write) writeFileSync(FILE, JSON.stringify(now, null, 1) + '\n'); });
