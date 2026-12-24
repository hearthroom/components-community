// The card once saved matches under another game id, answered with one tool for every step. A player
// who opens the updated card may hold such saves, or have left in the middle of a call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from '../components/multi-context-table/src/index.mjs';
import { createGame } from '../components/game-core/src/index.mjs';
import { withChannel } from '../components/game-core/test/support/channel-sdk.mjs';
import { makeWolf, current, autoMove, stepFor, AI_CONTEXTS } from '../cards/wolf6/rules.mjs';
import { makeWolf as makeOld, autoMove as oldMove } from './fixtures/wolf6-rules-one-tool.mjs';
import { fill } from './support/wolf6-answer.mjs';

const ok = (r) => (assert.ok(r.ok, r.error), r);
const read = (f) => JSON.parse(readFileSync(new URL(`../cards/wolf6/${f}`, import.meta.url), 'utf8'));
const OLD_LINE = 'A line from the old match.';

function world() {
  const stored = new Map(); const w = { stored, calls: [], hold: false, old: true, game: null };
  const sdk = withChannel({
    capabilities: () => ({ contexts: true }),
    archive: { list: async () => ({ items: [{ id: 'local', isCurrent: true }] }) },
    history: { capabilities: () => ({ available: true }), list: async () => ({ conversationKey: 'local', revision: '1', complete: true, items: [] }) },
    save: { limits: () => ({ maxKeys: 10, maxValueBytes: 1048576, maxTotalBytes: 1048576 }),
      keys: () => [...stored.keys()], get: (k) => stored.get(k), set: async (k, v) => stored.set(k, structuredClone(v)), remove: async (k) => stored.delete(k) },
    batch: { open: async () => ({ batchId: 'local' }), close: async () => ({ settled: true }) },
    context: { instances: async () => [], list: async () => ({ entries: [] }), quote: async () => ({ maxCharge: 5 }),
      run: async (id, vars, o) => {
        w.calls.push({ id, tool: o.tool, instance: o.instance });
        if (w.hold) return new Promise(() => {});
        const { args } = (w.old ? oldMove : autoMove)(w.game.state);
        const task = (vars.now ?? vars).task;
        return { status: 'complete', settled: true, charged: 1, toolCall: { valid: true, name: o.tool,
          args: w.old ? { kind: task, ...args, note: '', ...(task === 'speak' ? { speech: OLD_LINE } : {}) } : fill(o.tool, args) } };
      } },
  }, { contexts: AI_CONTEXTS.map((id) => ({ ...read(`contexts/${id}.json`), tools: ['move', ...read(`contexts/${id}.json`).tools] })) });
  return Object.assign(w, { sdk });
}
async function play(g, step, stop) {
  for (let i = 0; i < 400 && !stop(g.state); i += 1) {
    const s = g.state; const a = current(s);
    if (a.seat === s.human) {
      ok(a.kind === 'night' ? g.dispatch('night_choice', { use: 'pass', target: null }) : a.kind === 'run' ? g.dispatch('run', { join: false }) : a.kind === 'speak' ? g.dispatch('speak', { text: OLD_LINE })
        : a.kind === 'vote' ? g.dispatch('vote', { target: null }) : g.dispatch('choose', a.why === 'direction' ? { target: null, dir: 1 } : { target: null }));
      continue;
    }
    ok(g.dispatch('begin_turn', { seatId: a.seat }, { source: 'system' }));
    const r = await g.turn.run([T.attachTable(g.state.table).buildTurnStep(a.seat, { step: step(g.state, a) })]);
    assert.equal(r.rows.at(-1).status, 'applied', JSON.stringify(r.rows.at(-1)));
  }
}
async function until(seen) {
  for (let i = 0; i < 1000 && !seen(); i += 1) await new Promise((r) => setTimeout(r, 5));
  assert.ok(seen(), String(seen));
}
const oldStep = (s, a) => `${a.kind}_${s.ctx[a.seat]}`;
async function inWorld(run) {
  const realNow = Date.now; let clock = realNow(); Date.now = () => (clock += 2100);
  const page = new EventTarget(); const own = Object.fromEntries(['addEventListener', 'removeEventListener'].map((k) => [k, globalThis[k]]));
  for (const k of Object.keys(own)) globalThis[k] = page[k].bind(page);
  try { await run({ leave: async () => { page.dispatchEvent(new Event('pagehide')); await new Promise((r) => setTimeout(r, 20)); clock += 61000; } }); } finally { Date.now = realNow; Object.assign(globalThis, own); }
}
async function oldMatch(w, seed) {
  const g = createGame(makeOld(T), w.sdk, { seed, slots: true }); w.game = g;
  await g.save.restore(); assert.equal(g.save.startNew(seed), true);
  ok(g.dispatch('deal', { players: 9, level: 'standard', prefer: 'villager', lang: 'en' }));
  await play(g, oldStep, (s) => s.day === 1 && s.step?.kind === 'vote');
  return g;
}

test('a player left inside a call of an old match opens to no match and no pending turn, and a new match hears nothing of the old one', () => inWorld(async ({ leave }) => {
  const w = world();
  const g = await oldMatch(w, 'same-seed');
  const a = current(g.state);
  if (a.seat === g.state.human) ok(g.dispatch('vote', { target: null }));
  const { seat } = current(g.state);
  ok(g.dispatch('begin_turn', { seatId: seat }, { source: 'system' }));
  w.hold = true;
  const sent = w.calls.length;
  g.turn.run([T.attachTable(g.state.table).buildTurnStep(seat, { step: `vote_${g.state.ctx[seat]}` })]).catch(() => {});
  // A busy machine can take longer than any fixed wait: the call must be out, and the save of leaving must have landed.
  await until(() => w.calls.length > sent);
  await leave();
  await until(() => w.stored.get('hg-s0')?.h.unsettled);
  // A seat keeps one place on the stream for every match, so the new match must empty it.
  const { history, input } = w.sdk.channelHost.lastRun;
  assert.ok(JSON.stringify([history, input]).includes(OLD_LINE), 'the old match did leave its lines there');
  const kept = structuredClone([...w.stored]);
  assert.ok(kept.length >= 1);
  Object.assign(w, { hold: false, old: false });
  const n = createGame(makeWolf(T), w.sdk, { seed: 'fresh-seed', slots: true }); w.game = n;
  assert.equal(await n.save.restore(), false);
  assert.equal(n.state.phase, 'lobby');
  assert.ok(!n.turn.pending());
  assert.equal(await n.turn.resume({ manual: true }), null);
  assert.equal(n.save.startNew('fresh-seed'), true);
  const before = w.calls.length;
  ok(n.dispatch('deal', { players: 9, level: 'standard', prefer: 'villager', lang: 'en' }));
  await play(n, (s, x) => stepFor(s, x.seat), (s) => {
    const run = w.sdk.channelHost.lastRun;
    if (w.calls.length > before && run) assert.ok(!JSON.stringify([run.history, run.input]).includes(OLD_LINE), 'no line of the old match');
    return s.step?.kind === 'speak';
  });
  assert.ok(w.calls.length > before);
  for (const [k, v] of kept.filter(([key]) => /^hg-s\d/.test(key))) assert.deepEqual(w.stored.get(k), v, `${k}: the old save is left as it was`);
}));

test('with every place taken by old matches the first AI turn is refused before anything is sent; freeing one place lets the match go on and be saved', () => inWorld(async ({ leave }) => {
  const w = world();
  await oldMatch(w, 'full');
  await leave();
  const one = structuredClone(w.stored.get('hg-s0'));
  for (let i = 0; i < 10; i += 1) w.stored.set(`hg-s${i}`, structuredClone(one));
  Object.assign(w, { old: false });
  const n = createGame(makeWolf(T), w.sdk, { seed: 'fresh-seed', slots: true }); w.game = n;
  assert.equal(await n.save.restore(), false);
  assert.equal(n.save.startNew('fresh-seed'), true);
  ok(n.dispatch('deal', { players: 9, level: 'standard', prefer: 'villager', lang: 'en' }));
  const before = w.calls.length;
  const toSpeech = () => play(n, (s, x) => stepFor(s, x.seat), (s) => s.step?.kind === 'speak');
  await assert.rejects(toSpeech(), { code: 'slots_full', sent: false, charged: 0 });
  assert.equal(w.calls.length, before, 'nothing was sent');
  w.stored.delete('hg-s4');
  await toSpeech();
  await leave();
  assert.ok(w.stored.has('hg-s4'));
  const back = createGame(makeWolf(T), w.sdk, { seed: 'later', slots: true });
  assert.equal(await back.save.restore(), true);
  assert.equal(back.state.table.runId, n.state.table.runId);
  for (let i = 0; i < 10; i += 1) if (i !== 4) assert.deepEqual(w.stored.get(`hg-s${i}`), one);
}));

test('with every place taken, a saved match opened in another chat sends nothing on its next AI turn; freeing one place lets it go on and be saved', () => inWorld(async ({ leave }) => {
  const w = world(); w.old = false;
  const speaking = (s) => s.step?.kind === 'speak';
  const next = (g, stop) => play(g, (s, x) => stepFor(s, x.seat), stop);
  const g = createGame(makeWolf(T), w.sdk, { seed: 'saved', slots: true }); w.game = g;
  await g.save.restore(); assert.equal(g.save.startNew('saved'), true);
  ok(g.dispatch('deal', { players: 9, level: 'standard', prefer: 'villager', lang: 'en' }));
  await next(g, speaking);
  assert.ok((await g.save.checkpoint()).ok);
  await leave();
  const one = structuredClone(w.stored.get('hg-s0'));
  // The same match, kept by other chats in every place.
  for (let i = 0; i < 10; i += 1) w.stored.set(`hg-s${i}`, JSON.parse(JSON.stringify(one).replaceAll('"local"', `"chat-${i}"`)));
  const n = createGame(makeWolf(T), w.sdk, { seed: 'fresh', slots: true }); w.game = n;
  await n.save.restore();
  assert.ok(n.slots.list().every((row) => !row.current), 'this chat has no place of its own');
  // It is on the table, though it could not be stored: the page says so and offers the saves.
  await assert.rejects(n.slots.load('hg-s3'), { code: 'save_unavailable' });
  assert.equal(n.state.step?.kind, 'speak', 'the saved match is on the table');
  const before = w.calls.length; const { day } = n.state;
  const onward = () => next(n, (s) => s.day !== day || s.step?.kind === 'vote');
  await assert.rejects(onward(), { code: 'slots_full', sent: false, charged: 0 });
  assert.equal(w.calls.length, before, 'nothing was sent');
  w.stored.delete('hg-s4');
  await onward();
  assert.ok(w.calls.length > before);
  await leave();
  assert.ok(w.stored.has('hg-s4'), 'the match has a place now');
}));
