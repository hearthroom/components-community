// The longest matches a card can hold, for the four test/wolf6-long-*.test.mjs. Each takes minutes, so
// each has a file of its own and the checks run them side by side.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGame } from '../../components/game-core/src/index.mjs';
import * as T from '../../components/multi-context-table/src/index.mjs';
import { withChannel, estimateTokens } from '../../components/game-core/test/support/channel-sdk.mjs';
import { makeWolf, AI_CONTEXTS, SEAT_TOOLS, isWolf, aliveIds, current, autoMove, LIMITS, stepFor, chooseOptions } from '../../cards/wolf6/rules.mjs';
import { fill } from './wolf6-answer.mjs';

const ok = (r) => (assert.ok(r.ok, r.error), r);
const roles = (g) => g.state.secret.roles;
const human = (g) => g.state.human;
const taskOf = (vars) => (vars.now ?? vars).task;

// Default human move for whatever is asked.
export function humanStep(g, pick = {}) {
  const s = g.state;
  const a = current(s);
  const others = aliveIds(s).filter((id) => id !== s.human);
  if (a.kind === 'night') {
    const st = s.night.step;
    if (pick.night) return ok(g.dispatch('night_choice', pick.night));
    if (st === 'wolves') return ok(g.dispatch('night_choice', { use: 'kill', target: others.find((id) => !isWolf(s.secret.roles[id])) }));
    if (st === 'seer') return ok(g.dispatch('night_choice', { use: 'check', target: others[0] }));
    if (st === 'guard') return ok(g.dispatch('night_choice', { use: 'pass', target: null }));
    return ok(g.dispatch('night_choice', { use: 'pass', target: null }));
  }
  if (a.kind === 'run') return ok(g.dispatch('run', { join: pick.run ?? false }));
  if (a.kind === 'speak') return ok(g.dispatch('speak', { text: pick.text ?? 'I will listen first.' }));
  if (a.kind === 'vote') return ok(g.dispatch('vote', { target: pick.vote !== undefined ? pick.vote : null }));
  if (a.why === 'direction') return ok(g.dispatch('choose', { target: null, dir: 1 }));
  return ok(g.dispatch('choose', { target: pick.choose ?? (a.why === 'claw' ? chooseOptions(s, s.human, a.why)[0] : null) }));
}

// Plays a twelve-seat match of `days` days on the card stream and returns the largest request a seat
// was sent. runoffs: every day two seats tie, speak again, and tie again, so nobody goes out.
// runners: how many seats run for sheriff, all staying in the race. Twelve is the most speeches; with
// ten the two seats left to vote split, so two candidates speak and are voted on again.
export async function longestRequest({ days, runoffs = false, runners = 12, splitPack = false }) {
  // game-core allows 30 AI calls a minute; a clock that moves 2.1 s on every read keeps the
  // ~340 calls of this match from waiting out real minutes.
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => (clock += 2100);
  try {
  // Every line as long as allowed, nobody voted out, and the wolves always bite the seat the
  // guard covered, so nobody dies at night either.
  const SEED = 'long-1319';
  const cjk = (n, k) => Array.from({ length: n }, (_, i) => '月夜狼人預言女巫守衛獵人村民投票發言懷疑查殺金水'[(i * 7 + k) % 24]).join('');
  const tieVote = (s, me) => {
    const { why, cands, order } = s.step;
    if (why === 'sheriff' || why === 'sheriffpk') return cands[order.indexOf(me) % cands.length];
    if (why !== 'day' && why !== 'pk') return 'none';
    const pair = why === 'pk' ? cands : cands.filter((x) => x !== s.human).slice(0, 2);
    const voters = order.filter((x) => x !== s.human && !pair.includes(x));
    const at = voters.indexOf(me);
    return at >= 0 && at < voters.length - (voters.length % 2) ? pair[at % 2] : 'none';
  };
  const stored = new Map();
  const g0 = {};
  const base = {
    capabilities: () => ({ contexts: true }),
    archive: { list: async () => ({ items: [{ id: 'local', isCurrent: true }] }) },
    history: { capabilities: () => ({ available: true }), list: async () => ({ conversationKey: 'local', revision: '1', complete: true, items: [] }) },
    save: { keys: () => [...stored.keys()], get: (k) => stored.get(k), set: async (k, v) => stored.set(k, v), remove: async (k) => stored.delete(k) },
    batch: { open: async () => ({ batchId: 'local' }), close: async () => ({ settled: true }) },
    context: {
      instances: async () => [], list: async () => ({ entries: [] }), quote: async () => ({ maxCharge: 5 }),
      run: async (id, vars, o) => {
        const s = g0.g.state;
        const k = s.table.nextSeq;
        const me = vars.seatId;
        const role = s.secret.roles[me];
        let args = autoMove(s).args;
        if (taskOf(vars) === 'night' && role === 'guard') {
          const pick = aliveIds(s).find((x) => !isWolf(s.secret.roles[x]) && x !== s.secret.lastGuard);
          args = { target: pick, privateNote: cjk(LIMITS.note, k) };
        } else if (taskOf(vars) === 'night' && s.night.step === 'wolves') {
          // The pack is split every night, so it talks twice: the first wolf stands alone, the rest win.
          const alone = splitPack && !Object.keys(s.secret.picks).length;
          const other = aliveIds(s).find((x) => !isWolf(s.secret.roles[x]) && x !== s.secret.guarded);
          args = { target: alone ? other : s.secret.guarded ?? args.target, packChat: cjk(LIMITS.say, k), privateNote: cjk(LIMITS.note, k) };
        } else if (taskOf(vars) === 'night') args = { ...args, privateNote: cjk(LIMITS.note, k) };
        else if (taskOf(vars) === 'speak') args = { ...args, speech: cjk(s.step.why === 'campaign' || s.step.why === 'sheriffpk' ? LIMITS.campaign : LIMITS.speech, k), privateNote: cjk(LIMITS.note, k) };
        else if (taskOf(vars) === 'run') args = { choice: s.step.why === 'withdraw' || s.step.order.indexOf(me) < runners ? (s.step.why === 'run' ? 'run' : 'stay') : 'stay', privateNote: cjk(LIMITS.note, k) };
        else if (taskOf(vars) === 'vote') args = { target: runoffs || s.step.why.startsWith('sheriff') ? tieVote(s, me) : 'none', privateReason: cjk(LIMITS.reason, k) };
        return { status: 'complete', settled: true, charged: 1, toolCall: { valid: true, name: o.tool, args: fill(o.tool, args) } };
      },
    },
  };
  const read = (f) => JSON.parse(readFileSync(new URL(`../../cards/wolf6/${f}`, import.meta.url), 'utf8'));
  const contexts = AI_CONTEXTS.map((id) => read(`contexts/${id}.json`));
  // The fixed part of every request: the seat's system prompt and every tool it declares.
  const preset = read(contexts[0].preset);
  const overhead = estimateTokens(JSON.stringify(preset)) + Object.entries(SEAT_TOOLS).reduce((n, [name, t]) => n + estimateTokens(JSON.stringify({ name, ...t })), 0);
  const sdk = withChannel(base, { contexts, overhead });
  const host = sdk.channelHost;
  // The stream follows the save slots, so the game runs with slots as the card does.
  const g = createGame(makeWolf(T), sdk, { seed: SEED, slots: true });
  g0.g = g;
  await g.save.restore();
  assert.equal(g.save.startNew(SEED), true);
  ok(g.dispatch('deal', { players: 12, level: 'advanced', prefer: 'villager', lang: 'zh-Hant' }));
  const peak = new Map();
  const lastNote = new Map();
  let ran = 0;
  let sheriffRunoff = false;
  const runoffDays = new Set();
  for (let i = 0; i < 4000 && g.state.phase !== 'end' && g.state.day <= days; i++) {
    const a = current(g.state);
    if (a.why === 'pk') runoffDays.add(g.state.day);
    if (a.why === 'sheriffpk') sheriffRunoff = true;
    ran = Math.max(ran, g.state.campaign?.cands.length ?? 0);
    if (a.seat === human(g)) { humanStep(g, { run: true, text: cjk(LIMITS.playerSpeech, i) }); continue; }
    ok(g.dispatch('begin_turn', { seatId: a.seat }, { source: 'system' }));
    const r = await g.turn.run([T.attachTable(g.state.table).buildTurnStep(a.seat, { step: stepFor(g.state, a.seat) })]);
    assert.equal(r.rows.at(-1).status, 'applied', JSON.stringify(r.rows.at(-1)));
    const run = host.lastRun;
    peak.set(run.id, Math.max(peak.get(run.id) ?? 0, run.used));
    const heard = [...run.history.map((h) => h.content), run.input].join('\n');
    assert.ok(heard.includes(`"seatId":"${a.seat}"`), `${a.seat} is on the stream and has its brief`);
    assert.ok(!/ undefined /.test(heard), 'every line names who acted');
    if (!isWolf(roles(g)[a.seat])) assert.ok(!heard.includes('[wolves]'), `${a.seat} hears no pack talk`);
    // A seat's notes are in its own earlier moves; the stream must not send them a second time.
    if (lastNote.has(a.seat)) assert.ok(run.history.some((h) => h.role === 'assistant' && h.content.includes(lastNote.get(a.seat))), `${a.seat} still reads its last note`);
    assert.ok(!/ thought(:| ->)/.test(heard), `${a.seat} reads each note once`);
    const note = g.state.table.events.findLast((e) => e.kind === 'thought' && e.speaker === a.seat)?.text;
    if (note) lastNote.set(a.seat, note.slice(0, 100));
    assert.ok(!/\[private:seat_\d+\]/.test(heard.replaceAll(`[private:${a.seat}]`, '')), `${a.seat} hears no other seat's private line`);
  }
  assert.ok(g.state.day > days, `the match went past day ${days} (day ${g.state.day}, ${g.state.phase})`);
  assert.equal(runoffDays.size, runoffs ? days : 0);
  assert.equal(aliveIds(g.state).length, 12, 'nobody went out');
  assert.equal(ran, runners);
  assert.equal(sheriffRunoff, runners === 10);
  assert.equal(host.stats.refused + host.stats.refusedQuotes, 0);
  return Math.max(...peak.values());
  } finally { Date.now = realNow; }
}

// Seats follow the player's context tier, and the platform starts summarising a seat at 92% of it.
// These are the worst cases: every line full, nobody ever out. No real match comes near them, and
// one that did would be summarised a little earlier, not stopped: each turn states what the seat may
// not forget. So this only guards against a turn growing unnoticed. They outgrow the default 64K
// tier; the 128K tier must hold them. The deals are fixed; the 1% to spare (1177 tokens) covers how
// much the same match varies from deal to deal (about 1000).
export const TIER_128K_WATERMARK = Math.floor(128000 * 0.92);
export const LONG_LIMIT = Math.floor(TIER_128K_WATERMARK * 0.99);
