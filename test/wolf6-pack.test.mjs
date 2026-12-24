// The pack's night: what each wolf hears of it before its next move, and who opens the talk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGame } from '../components/game-core/src/index.mjs';
import * as T from '../components/multi-context-table/src/index.mjs';
import { withChannel } from '../components/game-core/test/support/channel-sdk.mjs';
import { makeWolf, AI_CONTEXTS, PACK_ROUNDS, aliveIds, autoMove, current, isWolf, stepFor } from '../cards/wolf6/rules.mjs';
import { fill, reply } from './support/wolf6-answer.mjs';

const ok = (r) => (assert.ok(r.ok, r.error), r);
const contexts = AI_CONTEXTS.map((id) => JSON.parse(readFileSync(new URL(`../cards/wolf6/contexts/${id}.json`, import.meta.url), 'utf8')));

// Plays through real seat calls until `nights` nights and the first moves after them are over.
// Returns every AI call in order with all the text that seat was sent. wish: (state, seat) => the
// seat a wolf names, else its rule-book pick. reload: the page is loaded again before every call.
async function played({ prefer, nights = 4, wish = null, reload = false }) {
  const realNow = Date.now; let clock = realNow(); Date.now = () => (clock += 2100);
  try {
    const stored = new Map(); let g;
    const sdk = withChannel({
      capabilities: () => ({ contexts: true }),
      archive: { list: async () => ({ items: [{ id: 'local', isCurrent: true }] }) },
      history: { capabilities: () => ({ available: true }), list: async () => ({ conversationKey: 'local', revision: '1', complete: true, items: [] }) },
      save: { keys: () => [...stored.keys()], get: (k) => stored.get(k), set: async (k, v) => stored.set(k, v), remove: async (k) => stored.delete(k) },
      batch: { open: async () => ({ batchId: 'local' }), close: async () => ({ settled: true }) },
      context: { instances: async () => [], list: async () => ({ entries: [] }), quote: async () => ({ maxCharge: 5 }),
        run: async (_id, vars, o) => {
          const s = g.state; const args = { ...autoMove(s).args };
          if (vars.task === 'night' && s.night.step === 'wolves') { args.packChat = `night ${s.day} from ${vars.seatId}`; if (wish) args.target = wish(s, vars.seatId); }
          if (vars.task === 'run' && s.step.why === 'run') args.choice = Number(vars.seatId.slice(5)) % 3 ? 'stay' : 'run';
          return { status: 'complete', settled: true, charged: 1, toolCall: { valid: true, name: o.tool, args: fill(o.tool, args) } };
        } },
    }, { contexts });
    g = createGame(makeWolf(T), sdk, { seed: 'pack', slots: true });
    await g.save.restore();
    assert.equal(g.save.startNew('pack'), true);
    ok(g.dispatch('deal', { players: 12, level: 'standard', prefer, lang: 'en' }));
    const calls = []; const packs = {};
    for (let i = 0; i < 2000 && g.state.phase !== 'end' && g.state.day <= nights; i++) {
      if (reload) {
        await g.save.checkpoint();
        g = createGame(makeWolf(T), sdk, { seed: 'another page', slots: true });
        assert.ok(await g.save.restore());
      }
      const s = g.state; const a = current(s); const me = a.seat;
      if (a.kind === 'night' && s.night.step === 'wolves') packs[s.day] ??= [...s.secret.pending];
      if (me === s.human) {
        const other = aliveIds(s).find((id) => id !== me && !isWolf(s.secret.roles[id]));
        if (a.kind === 'night') ok(g.dispatch('night_choice', s.night.step === 'wolves' ? { use: 'kill', target: other, say: `night ${s.day} from ${me}` } : { use: 'pass', target: null }));
        else if (a.kind === 'run') ok(g.dispatch('run', { join: false }));
        else if (a.kind === 'speak') ok(g.dispatch('speak', { text: 'Listening.' }));
        else if (a.kind === 'vote') ok(g.dispatch('vote', { target: null }));
        else ok(g.dispatch('choose', a.why === 'direction' ? { target: null, dir: 1 } : { target: null }));
        continue;
      }
      ok(g.dispatch('begin_turn', { seatId: me }, { source: 'system' }));
      const r = await g.turn.run([T.attachTable(g.state.table).buildTurnStep(me, { step: stepFor(s, me) })]);
      assert.equal(r.rows.at(-1).status, 'applied', JSON.stringify(r.rows.at(-1)));
      const run = sdk.channelHost.lastRun;
      calls.push({ seat: me, day: s.day, kind: a.kind, why: a.why, round: s.secret.packRound, heard: [...run.history.map((h) => h.content), run.input].join('\n') });
    }
    return { calls, packs, roles: g.state.secret.roles, human: g.state.human, state: g.state };
  } finally { Date.now = realNow; }
}

test('before its first move after a night, every living wolf has heard the whole night: each line, each wish and the seat attacked; a good seat hears none of it', async () => {
  for (const prefer of ['villager', 'wolf']) {
    const { calls, packs, roles } = await played({ prefer });
    let checked = 0;
    for (const [day, pack] of Object.entries(packs)) {
      for (const seat of pack) {
        const next = calls.find((c) => c.seat === seat && c.day === Number(day) && c.kind !== 'night');
        if (!next) continue; // the player, or a wolf that went out first
        if (day === '1') assert.deepEqual([next.kind, next.why], ['run', 'run'], 'on day 1 that is the choice to run');
        for (const mate of pack) {
          assert.ok(next.heard.includes(`night ${day} from ${mate}`), `${seat} hears ${mate} on night ${day}`);
          if (mate !== seat) assert.match(next.heard, new RegExp(`D${day} night \\[wolves\\] ${mate} pick`), `${seat} hears whom ${mate} wanted`);
        }
        assert.match(next.heard, new RegExp(`D${day} night \\[wolves\\] \\S+ .*The pack attacks `), `${seat} hears the seat attacked on night ${day}`);
        checked++;
      }
    }
    assert.ok(checked >= 9, `${checked} wolf mornings checked`);
    for (const c of calls.filter((x) => !isWolf(roles[x.seat]))) assert.ok(!/\[wolves\]|night \d from seat_|The pack attacks/.test(c.heard), `${c.seat} hears no pack talk`);
  }
});

test('another wolf opens the pack\'s talk each night, in seat order from there; a wolf player still answers last', async () => {
  const ai = await played({ prefer: 'villager' });
  const first = Object.values(ai.packs).map((p) => p[0]);
  assert.equal(new Set(first.slice(0, 4)).size, 4, `four wolves, four nights: ${first}`);
  const { packs, human } = await played({ prefer: 'wolf' });
  const leads = Object.values(packs).map((p) => p[0]);
  assert.equal(new Set(leads.slice(0, 3)).size, 3, `three AI wolves, three nights: ${leads}`);
  for (const pack of Object.values(packs)) assert.equal(pack.at(-1), human);
});

test('when a wolf goes out, the next night opens with the wolf after last night\'s, never the same one twice running', () => {
  const g = createGame(makeWolf(T), {}, { seed: 'out' });
  ok(g.dispatch('deal', { players: 12, level: 'standard', prefer: 'villager', lang: 'en' }));
  let last = null; let seen = 0; let day = 0;
  for (let i = 0; i < 3000 && g.state.phase !== 'end'; i++) {
    const s = g.state; const a = current(s);
    if (a.kind === 'night' && s.night.step === 'wolves' && s.day !== day) {
      day = s.day;
      if (last && aliveIds(s).filter((id) => isWolf(s.secret.roles[id])).length > 1) { assert.notEqual(a.seat, last); seen++; }
      last = a.seat;
    }
    if (a.seat === s.human) {
      if (a.kind === 'night') ok(g.dispatch('night_choice', { use: 'pass', target: null }));
      else if (a.kind === 'run') ok(g.dispatch('run', { join: false }));
      else if (a.kind === 'speak') ok(g.dispatch('speak', { text: 'Listening.' }));
      else if (a.kind === 'vote') ok(g.dispatch('vote', { target: null }));
      else ok(g.dispatch('choose', a.why === 'direction' ? { target: null, dir: 1 } : { target: null }));
      continue;
    }
    ok(g.dispatch('begin_turn', { seatId: a.seat }, { source: 'system' }));
    const wolf = s.day > 1 && a.kind === 'vote' && s.step.cands.find((id) => isWolf(s.secret.roles[id]) && id !== a.seat);
    if (wolf) { ok(reply(g, { target: wolf })); continue; }
    const m = autoMove(s);
    ok(g.dispatch(m.name, m.args, { source: 'system' }));
  }
  assert.ok(seen >= 2, `${seen} nights compared`);
});

// ---- how the pack settles on a seat
const def = makeWolf(T);
function atWolves(seed, { players = 12, level = 'standard', prefer = 'villager', rules = def } = {}) {
  const g = createGame(rules, {}, { seed });
  ok(g.dispatch('deal', { players, level, prefer, lang: 'en' }));
  while (g.state.night?.step === 'guard') step(g);
  return g;
}
const pack = (g) => aliveIds(g.state).filter((id) => isWolf(g.state.secret.roles[id]));
const prey = (g) => aliveIds(g.state).filter((id) => !isWolf(g.state.secret.roles[id]));
// One wolf answers with the seat `want` names for it; other seats play their rule-book move.
function step(g, want, words = '') {
  const a = current(g.state); const wolves = g.state.phase === 'night' && g.state.night.step === 'wolves';
  if (a.seat === g.state.human) {
    ok(g.dispatch('night_choice', wolves ? { use: 'kill', target: want(a.seat), ...(words ? { say: words } : {}) } : { use: g.state.night.step === 'seer' ? 'check' : 'pass', target: g.state.night.step === 'seer' ? prey(g)[0] : null }));
    return a.seat;
  }
  ok(g.dispatch('begin_turn', { seatId: a.seat }, { source: 'system' }));
  if (wolves) ok(reply(g, { target: want(a.seat), packChat: words }));
  else { const m = autoMove(g.state); ok(g.dispatch(m.name, m.args, { source: 'system' })); }
  return a.seat;
}
// Plays the pack's step to its end: rounds[i] says whom each wolf wants in that round.
function settle(g, rounds) {
  const asked = [];
  while (g.state.phase === 'night' && g.state.night.step === 'wolves') asked.push(step(g, rounds[Math.floor(asked.length / pack(g).length)]));
  return asked;
}
const attack = (g) => g.state.table.events.findLast((e) => e.action?.kind === 'attack');

test('a pack that agrees is asked once; one that does not talks once more, in the same order, and no further', () => {
  assert.equal(PACK_ROUNDS, 2);
  const g = atWolves('agree');
  const [x, y] = prey(g);
  const wolves = pack(g);
  assert.equal(settle(g, [() => x]).length, 4);
  assert.equal(attack(g).action.target, x);

  const h = atWolves('agree');
  const order = [...h.state.secret.pending];
  const split = (id) => (id === wolves[0] ? y : x);
  assert.deepEqual(settle(h, [split, split]), [...order, ...order], 'still split after the second round: no third');
  assert.equal(attack(h).action.target, x, 'the most votes decide');
});

test('only the second round\'s votes count, and a wolf may change its mind', () => {
  const g = atWolves('change');
  const [x, y] = prey(g);
  const lead = g.state.secret.pending[0];
  settle(g, [(id) => (id === lead ? y : x), () => y]);
  assert.equal(attack(g).action.target, y);
  assert.deepEqual(attack(g).action.meta.votes.map(([, target]) => target), Array(4).fill(Number(y.slice(5))));
  assert.equal(attack(g).action.meta.tie, false);
});

test('a tie is drawn among the tied seats, the same way when the match is replayed, and not always the first', () => {
  const drawn = new Set();
  for (let i = 0; i < 12; i++) {
    const play = () => {
      const g = atWolves(`tie-${i}`); const [x, y, z] = prey(g); const wolves = pack(g);
      const want = (id) => [x, x, y, y][wolves.indexOf(id)];
      settle(g, [want, want]);
      assert.equal(attack(g).action.meta.tie, true);
      assert.ok([x, y].includes(attack(g).action.target) && attack(g).action.target !== z);
      return [x, y].indexOf(attack(g).action.target);
    };
    const at = play();
    assert.equal(play(), at);
    drawn.add(at);
  }
  assert.equal(drawn.size, 2);
});

test('a wolf player has one vote like the rest: the pack can outvote them, a split with them brings the second round, and they answer last', () => {
  const g = atWolves('player', { prefer: 'wolf' });
  const [x, y] = prey(g); const me = g.state.human;
  const want = (id) => (id === me ? y : x);
  const asked = settle(g, [want, want]);
  assert.deepEqual([asked[3], asked[7]], [me, me]);
  assert.equal(attack(g).action.target, x);
  assert.equal(attack(g).channel, 'wolves');
  assert.ok(attack(g).action.meta.votes.some(([by, target]) => by === Number(me.slice(5)) && target === Number(y.slice(5))), 'the page can show who chose whom');
});

test('a lone wolf decides at once', () => {
  const g = createGame(def, {}, { seed: 'alone' });
  ok(g.dispatch('deal', { players: 6, level: 'easy', prefer: 'villager', lang: 'en' }));
  const s = g.state; const one = pack(g)[0];
  const alone = { ...def, initial: () => { const c = structuredClone(s); for (const id of pack(g)) if (id !== one) c.secret.roles[id] = 'villager'; c.secret.pending = [one]; return c; } };
  const h = createGame(alone, {}, { seed: 'alone' });
  assert.equal(settle(h, [() => prey(h)[0]]).length, 1);
  assert.equal(attack(h).action.target, prey(h)[0]);
});

test('in the second round each wolf has everything said and chosen in the first, and is told which round it is; good seats get no sign of it', () => {
  const g = atWolves('told');
  const [x, y] = prey(g); const order = [...g.state.secret.pending]; const good = prey(g).find((id) => id !== g.state.human);
  const vars = (id) => { const s = g.state; return def.steps[`night_wolves_${s.ctx[id]}`].vars({ ...s, table: { ...s.table, activeSeat: id } }, undefined, { channels: true }); };
  assert.equal(vars(order[0]).packRound, 1);
  const before = { view: def.project(g.state), stream: def.channel.outbox(g.state, 0).events.length };
  for (const id of order) step(g, () => (id === order[0] ? y : x), `words of ${id}`);
  assert.equal(current(g.state).seat, order[0], 'the same wolf opens');
  assert.equal(vars(order[0]).packRound, 2);
  const sent = def.channel.outbox(g.state, 0).events.slice(before.stream);
  for (const id of order) assert.ok(sent.some((e) => e.text.includes(`words of ${id}`) && order.every((w) => w === id || e.audience.includes(g.state.ctx[w]))), id);
  assert.ok(sent.every((e) => !e.audience.includes('public') && !e.audience.includes(g.state.ctx[good])));
  const view = def.project(g.state);
  assert.deepEqual({ ...view, table: null }, { ...before.view, table: null }, 'the public view is the same as in the first round');
  assert.equal(JSON.stringify(vars(good)).includes('packRound'), false);
});

const good = (s) => aliveIds(s).filter((id) => !isWolf(s.secret.roles[id]));

// Everything the card puts in the request. game-core adds hg, its own bookkeeping, whose step count
// does grow with the pack's calls; the card cannot leave it out.
test('the whole request a good seat gets is the same whether the pack talked once or twice', async () => {
  const same = (s) => good(s)[0];
  const split = (s, seat) => (s.secret.packRound === 1 && s.secret.pending.length === 1 ? good(s)[1] : same(s));
  const [once, twice] = [await played({ prefer: 'villager', nights: 1, wish: same }), await played({ prefer: 'villager', nights: 1, wish: split })];
  assert.equal(twice.calls.length, once.calls.length + twice.packs[1].length, 'the pack talked twice');
  const heard = ({ calls, roles }) => calls.filter((c) => c.day === 1 && !isWolf(roles[c.seat])).slice(0, 8).map((c) => [c.seat, c.kind, c.heard.replace(/"hg":\{"base":\{[^}]*\}[^}]*\}/g, '"hg":{}')]);
  assert.deepEqual(heard(twice), heard(once));
});

test('the page loaded again before every answer: nobody is asked twice, and the night and the election end the same, a drawn tie included', async () => {
  const tied = (s, seat) => good(s)[Object.keys(s.secret.picks).length % 2];
  const [through, reloaded] = [await played({ prefer: 'villager', nights: 1, wish: tied }), await played({ prefer: 'villager', nights: 1, wish: tied, reload: true })];
  const asked = ({ calls }) => calls.map((c) => [c.seat, c.kind, c.why, c.round]);
  const told = ({ state }) => state.table.events.filter((e) => ['attack', 'campaign', 'withdraw', 'sheriff', 'badge-lost', 'dawn'].includes(e.action?.kind)).map((e) => [e.text, e.action]);
  assert.ok(told(through).some(([, a]) => a.kind === 'attack' && a.meta.tie), 'the pack tied');
  assert.ok(told(through).some(([, a]) => a.kind === 'campaign'), 'several seats ran');
  assert.deepEqual(asked(reloaded), asked(through));
  assert.deepEqual(told(reloaded), told(through));
});
