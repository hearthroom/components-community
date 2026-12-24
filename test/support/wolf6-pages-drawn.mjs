// The match page is a pure view, so the whole of it can be drawn here: every page of whole
// matches, for every size, board and role, in every language, with every panel open.
import assert from 'node:assert/strict';
import { createGame } from '../../components/game-core/src/index.mjs';
import * as T from '../../components/multi-context-table/src/index.mjs';
import { makeWolf, current, autoMove, aliveIds, chooseOptions, isWolf, levelsFor, boardOf, nightSteps, ROLES } from '../../cards/wolf6/rules.mjs';
import { startPages, settle, forward, livePage, mayRun, unread } from '../../cards/wolf6/pages.mjs';
import { modelOf, LOOKS } from '../../cards/wolf6/model.mjs';
import * as V from '../../cards/wolf6/view.mjs';
import { saveName, LOBBY } from '../../cards/wolf6/save-name.mjs';

export const LANGS = ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko'];
export const LAYOUTS = [{ strip: true }, { side: true, strip: false }, { side: true, desk: true, big: true, strip: false }];
const ok = (r) => { assert.equal(r?.ok, true, JSON.stringify(r?.error)); return r; };
const notes = () => ({ marks: { 1: 'g', 2: 'w', 3: 's', 4: 'k' }, memo: { 2: 'note' }, lines: [], guesses: [], peek: false, showMarks: true, draft: '' });
export const uiOf = (s, x = {}) => ({
  sel: null, open: new Set(), pin: 'seat', guess: [], setup: { players: 9, level: 'standard', prefer: 'random', advisor: true }, waited: 12, muted: false, full: false,
  slots: { used: 2, total: 8, unsaved: false, rows: [
    { key: 'hg-s0', current: true, label: saveName({ players: 9, level: 'standard', role: 'seer', seat: 2, day: 1, when: 'd', state: '' }), savedAt: 1766400000000 },
    { key: 'hg-s1', label: LOBBY, savedAt: 1766400000000 }, { key: 'hg-s2', old: true, label: '<b>old</b>', savedAt: null }, { key: 'legacy', legacy: true }] },
  modelName: () => 'Model', lobbyModel: () => '', advisorOn: true, canAdvise: true, skipped: [], ...x });

// Fails on what a missing word, value or picture leaves behind in the page.
export function sound(html, at) {
  const text = String(html);
  for (const bad of ['undefined', 'NaN', '[object', 'null']) assert.ok(!text.includes(bad), `${at}: ${bad} … ${text.slice(Math.max(0, text.indexOf(bad) - 160), text.indexOf(bad) + 60)}`);
  const key = text.match(/>[^<]*\b(?:read|vote|night|event|error|saves|setup|role|watch|end|menu|dock|pick|common|advisor|records|chain|wait|compose|pad|kb|next|status|recap)\.[a-zA-Z]{3,}[^<]*</);
  assert.equal(key, null, `${at}: untranslated ${key?.[0]}`);
  const slot = text.match(/>[^<]*\{[a-zA-Z]+\}[^<]*</);
  assert.equal(slot, null, `${at}: unfilled ${slot?.[0]}`);
}
export function draw(s, p, { lang = 'zh-Hant', layout = LAYOUTS[0], night = null, role = false, ui = {}, n = notes(), held = null } = {}) {
  const m = modelOf({ s, p, notes: n, ui: uiOf(s, ui), lang, layout, night, role, held, art: (k) => `url('${k}')`, artUrl: (k) => `${k}.webp` });
  const cur = V.screenOf(m), at = `${lang} ${m.page.v} ${m.page.e?.action?.kind ?? m.page.why ?? ''} n${s.n} ${s.level}`;
  const all = { top: V.topBar(m, cur), h: cur.h, sc: cur.sc?.h ?? '', act: cur.act ?? '', dock: V.dockOf(m, cur).h, next: V.nextOf(m, cur, null).h, zoom: V.zoomOf(m), pad: Object.values(V.padOf(m, cur, { tools: true })).join(' '), typing: V.typingLine(m, cur, null, V.nextOf(m, cur, null)).h, side: layout.side && !cur.wide ? V.sideOf(m, cur) + V.sideTabs(m, 'seat') : '', table: m.role ? V.tableOf(m) : '' };
  for (const [k, h] of Object.entries(all)) sound(h, `${at} [${k}]`);
  return { m, cur, html: Object.values(all).join('\n'), at };
}

function deal({ players, level, prefer = 'random', seed, pack, mix }) {
  const g = createGame(makeWolf(T), { capabilities: () => ({}) }, { seed });
  ok(g.dispatch('deal', { players, level, prefer, lang: 'zh-Hant', ...(pack ? { pack } : {}), ...(mix ? { mix } : {}) }, { source: 'player' }));
  return g;
}
function aiMove(g, i) {
  const s = g.state, a = current(s), m = autoMove(s), args = { ...m.args };
  if (a.kind === 'speak') { args.speech = `我是${Number(a.seat.slice(5))}號。${s.human.slice(5)}號昨天說「我是預言家，查了三號」，我不信。第${i}句，先聽後面。`; args.suspect = aliveIds(s).find((x) => x !== a.seat) ?? 'none'; }
  if (a.kind === 'run') args.choice = a.why === 'run' ? (i % 2 ? 'run' : 'stay') : 'stay';
  if (a.kind === 'vote') args.target = i % 5 === 0 ? 'none' : s.step.cands.filter((x) => x !== a.seat)[i % 2] ?? 'none';
  if (a.kind === 'choose' && a.why !== 'direction') args.target = chooseOptions(s, a.seat, a.why)[0] ?? 'none';
  ok(g.dispatch('begin_turn', { seatId: a.seat }, { source: 'system' }));
  ok(g.dispatch(m.name, args, { source: 'system' }));
}
function myMove(g, i) {
  const s = g.state, a = current(s), me = s.human, act = (c, x) => ok(g.dispatch(c, x, { source: 'player' }));
  if (a.kind === 'run') return act('run', { join: a.why === 'run' });
  if (a.kind === 'speak') return act('speak', { text: `我先說到這裡${i}。` });
  if (a.kind === 'vote') return act('vote', { target: s.step.cands.find((x) => x !== me) ?? null });
  if (a.kind === 'choose') return act('choose', a.why === 'direction' ? { target: null, dir: 1 } : { target: chooseOptions(s, me, a.why)[0] ?? null });
  const alive = aliveIds(s), step = s.night.step;
  if (step === 'wolves') return act('night_choice', { use: 'kill', target: alive.find((x) => !isWolf(s.secret.roles[x])) });
  if (step === 'seer') return act('night_choice', { use: 'check', target: alive.find((x) => x !== me) });
  return act('night_choice', { use: 'pass', target: null });
}
export function match(opts, onPage) {
  const g = deal(opts);
  let p = settle(g.state, startPages());
  for (let i = 0; i < 4000; i++) {
    const s = g.state;
    onPage(s, p, i);
    if (p.at === 'live' && livePage(s, p).kind === 'end') return g;
    const a = current(s), was = p;
    let moved = false;
    if (a && a.seat !== s.human && mayRun(s, p, {})) { aiMove(g, i); moved = true; } else if (a && a.seat === s.human && p.at === 'live') { myMove(g, i); moved = true; }
    p = settle(g.state, p);
    if (p === was && !moved) p = forward(g.state, p);
  }
  assert.fail('the match did not end');
}
export const nightOf = (s) => {
  const plan = nightSteps(s.n, s.level), role = s.secret.roles[s.human], step = !aliveIds(s).includes(s.human) ? null : isWolf(role) ? 'wolves' : plan.includes(role) ? role : null;
  const at = (i, x) => ({ order: plan, at: i, mine: false, over: false, slow: false, wait: null, step: null, ...x }), own = plan.indexOf(step);
  return [...plan.map((x, i) => at(i, { step: x, mine: x === step })), ...(own < 0 ? [] : [at(own, { wait: 'soon' }), at(own, { wait: 'turn' })]), at(plan.length, { wait: 'dawn' }), at(plan.length, { wait: 'dawn', slow: true }), at(plan.length, { wait: 'over', over: true })];
};

/** Every page of whole matches at these table sizes, for each board and role, with a character pack or without. */
export function drawMatches(sizes, { pack, mix } = {}) {
  const seen = new Set();
  for (const players of sizes) for (const level of levelsFor(players)) for (const prefer of ROLES.filter((r) => boardOf(players, level)[r])) {
    match({ players, level, prefer, pack, mix, seed: `v-${players}-${level}-${prefer}` }, (s, p, i) => {
      const lang = LANGS[i % 5], layout = LAYOUTS[i % 3];
      const dark = s.phase === 'night' && p.at === 'live' && unread(s, p) === 0;
      const { m } = draw(s, p, { lang, layout });
      seen.add(m.page.v + ':' + (m.page.e?.action?.kind ?? m.page.why ?? ''));
      if (dark) for (const night of nightOf(s)) draw(s, p, { lang, layout, night });
    });
  }
  for (const want of ['read', 'dawn', 'result', 'vote', 'night', 'end', 'compose']) assert.ok([...seen].some((x) => x.startsWith(want + ':')), `${want} never drawn: ${[...seen]}`);
}
