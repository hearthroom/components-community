import assert from 'node:assert/strict';
import test from 'node:test';

import { createGame, hashState } from '../../game-core/src/index.mjs';
import { createAiJudge } from '../../ai-judge/src/index.mjs';
import { createAiNarrator } from '../src/index.mjs';

function createNarrateOnlySdk(onRun) {
  const stored = new Map();
  const runs = [];
  const sdk = {
    capabilities: () => ({ contexts: true }),
    // Explicitly NO cardTools capability: proves ai-narrator runs on lightweight no-tool models!
    message: { capabilities: () => ({ tools: false }), send: async () => {} },
    archive: { list: async () => ({ items: [{ id: 'c1', isCurrent: true, messageCount: 1 }] }) },
    history: {
      capabilities: () => ({ available: true }),
      list: async () => ({ conversationKey: 'c1', revision: '1', complete: true, cursor: null, items: [] }),
    },
    save: {
      get: (k) => (stored.has(k) ? JSON.parse(JSON.stringify(stored.get(k))) : undefined),
      set: async (k, v) => { stored.set(k, JSON.parse(JSON.stringify(v))); },
      keys: () => [...stored.keys()],
      remove: async (k) => { stored.delete(k); },
    },
    batch: {
      open: async ({ maxCharge }) => ({ batchId: 'b1', maxCharge, expiresAt: new Date(Date.now() + 60000).toISOString() }),
      close: async () => ({ charged: 0, settled: true }),
    },
    context: {
      instances: async () => [],
      list: async () => ({ entries: [], nextAfterSeq: 0 }),
      run: async (id, vars, options) => {
        runs.push({ id, vars: JSON.parse(JSON.stringify(vars)), hasTool: Boolean(options?.tool) });
        return onRun(id, vars, options);
      },
    },
  };
  return { sdk, runs };
}

test('real game-core integration: ai-narrator never mutates game.state, never binds cardTool, and abort() cancels only its own signal', async () => {
  const { sdk, runs } = createNarrateOnlySdk((_id, vars, options) => {
    options?.onDelta?.('漂亮', '漂亮');
    options?.onDelta?.('的連擊！', '漂亮的連擊！');
    return Promise.resolve({
      status: 'complete',
      text: '漂亮的連擊！對手根本反應不及。',
      charged: 1,
      settled: true,
    });
  });

  const def = {
    id: 'arena-demo',
    saveVersion: 1,
    requires: ['contexts'],
    initial: () => ({ hp: 100, combo: 0, bossHp: 50 }),
    commands: {
      strike: {
        description: 'Strike the boss',
        sources: ['player'],
        schema: { type: 'object', properties: { dmg: { type: 'integer', minimum: 1, maximum: 50 } }, required: ['dmg'], additionalProperties: false },
        apply: (draft, args, ctx) => {
          const crit = ctx.rng.int(2) === 1;
          const dealt = crit ? args.dmg * 2 : args.dmg;
          draft.bossHp = Math.max(0, draft.bossHp - dealt);
          draft.combo += 1;
          return [{ type: crit ? 'combat:crit' : 'combat:hit', dealt, bossHp: draft.bossHp }];
        },
      },
    },
  };

  const game = createGame(def, sdk, { seed: 'arena-seed-1' });
  await game.save.restore();

  let turnCancelCalls = 0;
  const origCancel = game.turn.cancel;
  game.turn.cancel = async (...args) => {
    turnCancelCalls += 1;
    return origCancel(...args);
  };

  const lines = [];
  let clock = 1000;
  const narrator = createAiNarrator({
    game,
    context: 'arena_caster',
    project: (s) => ({ hp: s.hp, combo: s.combo, bossHp: s.bossHp }),
    scoreEvent: (ev) => (ev.type === 'combat:crit' ? 90 : 30),
    threshold: 60,
    cooldownMs: 5000,
    cooldownTurns: 0,
    maxCallsPerMatch: 4,
    localFallback: (ev) => `本地戰報：${ev.type}`,
    onLine: (line) => lines.push(line),
    now: () => clock,
  });

  // Dispatch player actions and verify state hash matches pure replay (narrator never touches state or rng)
  for (let i = 0; i < 4; i += 1) {
    clock += 6000;
    const res = game.dispatch('strike', { dmg: 10 });
    assert.equal(res.ok, true);
    await new Promise((r) => setTimeout(r, 15));
  }

  assert.ok(runs.length >= 1, 'at least one crit triggered narration');
  for (const r of runs) {
    assert.equal(r.hasTool, false, 'narrator must NEVER bind a cardTool');
  }
  const hashBefore = await hashState(game.state);
  const replayed = game.replay(game.log());
  assert.equal(await hashState(replayed), hashBefore, 'narrator must never mutate state or consume ctx.rng');

  // Calling abort() and destroy() must NEVER touch game.turn.cancel()
  await narrator.abort();
  narrator.destroy();
  assert.equal(turnCancelCalls, 0, 'narrator must never call game.turn.cancel');
});

test('real game-core integration: upstream error (INSUFFICIENT/RATE_LIMITED) degrades cleanly to localFallback without throwing', async () => {
  const { sdk } = createNarrateOnlySdk(async () => {
    throw Object.assign(new Error('Rate limited'), { code: 'RATE_LIMITED' });
  });

  const game = createGame(
    {
      id: 'err-demo',
      saveVersion: 1,
      requires: ['contexts'],
      initial: () => ({ score: 42 }),
      commands: {},
    },
    sdk,
    { seed: 'err-seed' },
  );
  await game.save.restore();

  const lines = [];
  const narrator = createAiNarrator({
    game,
    context: 'caster',
    project: (s) => ({ score: s.score }),
    scoreEvent: () => 80,
    localFallback: (_ev, s) => `目前 ${s.score} 分，氣氛正熱！`,
    onLine: (l) => lines.push(l),
  });

  const res = await narrator.trigger('match_end');
  assert.equal(res.spoke, true);
  assert.equal(res.source, 'local');
  assert.equal(res.text, '目前 42 分，氣氛正熱！');
  assert.equal(lines.at(-1).source, 'local');
  narrator.destroy();
});

test('regression #1: ai-narrator auto-triggers AI commentary cleanly after game.turn.run() finishes persisting', async () => {
  const stored = new Map();
  const contexts = new Map();
  let seq = 0;
  let narrateCalls = 0;

  const sdk = {
    capabilities: () => ({ contexts: true }),
    message: { capabilities: () => ({ tools: true }), send: async () => {} },
    archive: { list: async () => ({ items: [{ id: 'c1', isCurrent: true, messageCount: 1 }] }) },
    history: {
      capabilities: () => ({ available: true }),
      list: async () => ({ conversationKey: 'c1', revision: '1', complete: true, cursor: null, items: [] }),
    },
    save: {
      get: (k) => (stored.has(k) ? JSON.parse(JSON.stringify(stored.get(k))) : undefined),
      set: async (k, v) => {
        await new Promise((r) => setTimeout(r, 10)); // realistic async persistence
        stored.set(k, JSON.parse(JSON.stringify(v)));
      },
      keys: () => [...stored.keys()],
      remove: async (k) => { stored.delete(k); },
    },
    batch: {
      open: async ({ maxCharge }) => ({ batchId: 'b1', maxCharge, expiresAt: new Date(Date.now() + 60000).toISOString() }),
      close: async () => ({ charged: 0, settled: true }),
    },
    context: {
      instances: async () => [...contexts.keys()].map((id) => ({ context: id, instance: '', source: 'card' })),
      list: async (id) => ({ entries: contexts.get(id) ?? [], nextAfterSeq: (contexts.get(id) ?? []).length }),
      run: async (id, vars, options) => {
        seq += 1;
        const callId = `call-${seq}`;
        const list = contexts.get(id) ?? [];
        list.push({ seq, callId, role: 'user', vars: JSON.parse(JSON.stringify(vars)), settled: true });
        contexts.set(id, list);
        if (id === 'soup_host') {
          return {
            status: 'complete',
            text: '',
            charged: 1,
            settled: true,
            callId,
            toolCall: {
              name: 'judge_soup',
              valid: true,
              args: { verdictTag: 'yes', unlockedClueIds: ['clue_1'], comment: '是的！' },
            },
          };
        }
        narrateCalls += 1;
        options?.onDelta?.('解鎖線索啦！', '解鎖線索啦！');
        return { status: 'complete', text: '解鎖線索啦！真相越來越近。', charged: 1, settled: true, callId };
      },
    },
  };

  const judge = createAiJudge({
    id: 'ask_soup',
    mode: 'qa-secret',
    allowedClueIds: ['clue_1'],
    context: 'soup_host',
    tool: 'judge_soup',
    applyVerdict: (draft, verdict) => {
      draft.clues.push(...verdict.unlockedClueIds);
      return [{ type: 'soup:verdict', unlocked: verdict.unlockedClueIds.length }];
    },
    fallbackVerdict: () => ({ verdictTag: 'irrelevant', unlockedClueIds: [], comment: 'fallback' }),
  });

  const game = createGame(
    {
      id: 'combo-demo',
      saveVersion: 1,
      requires: ['contexts', 'cardTools'],
      initial: () => ({ clues: [] }),
      commands: { ...judge.commands },
      steps: { ...judge.steps },
    },
    sdk,
    { seed: 'combo-seed' },
  );
  await game.save.restore();

  const lines = [];
  const narrator = createAiNarrator({
    game,
    context: 'soup_assistant',
    project: (s) => ({ clueCount: s.clues.length }),
    scoreEvent: (ev) => (ev.type === 'soup:verdict' && ev.unlocked > 0 ? 90 : 0),
    threshold: 60,
    cooldownMs: 0,
    cooldownTurns: 0,
    localFallback: () => '本地備援不該被觸發',
    onLine: (l) => lines.push(l),
  });

  const turnRes = await game.turn.run([{ step: 'ask_soup', input: { text: '他是盲人嗎？' } }]);
  assert.equal(turnRes.rows[0].status, 'applied');
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(narrateCalls, 1, 'ai-narrator must fire AI commentary after turn.run() settles');
  assert.equal(narrator.getStats().callsUsed, 1);
  assert.equal(narrator.getStats().localFallbackCount, 0);
  assert.equal(lines.at(-1)?.source, 'ai');
  assert.equal(lines.at(-1)?.text, '解鎖線索啦！真相越來越近。');

  narrator.destroy();
});

test('regression #2: narrator.abort() never cancels an unrelated in-flight paid game.turn.run()', async () => {
  const stored = new Map();
  const contexts = new Map();
  let seq = 0;
  let paidTurnSignal = null;
  let releasePaidTurn = null;

  const sdk = {
    capabilities: () => ({ contexts: true }),
    message: { capabilities: () => ({ tools: true }), send: async () => {} },
    archive: { list: async () => ({ items: [{ id: 'c1', isCurrent: true, messageCount: 1 }] }) },
    history: {
      capabilities: () => ({ available: true }),
      list: async () => ({ conversationKey: 'c1', revision: '1', complete: true, cursor: null, items: [] }),
    },
    save: {
      get: (k) => (stored.has(k) ? JSON.parse(JSON.stringify(stored.get(k))) : undefined),
      set: async (k, v) => { stored.set(k, JSON.parse(JSON.stringify(v))); },
      keys: () => [...stored.keys()],
      remove: async (k) => { stored.delete(k); },
    },
    batch: {
      open: async ({ maxCharge }) => ({ batchId: 'b1', maxCharge, expiresAt: new Date(Date.now() + 60000).toISOString() }),
      close: async () => ({ charged: 0, settled: true }),
    },
    context: {
      instances: async () => [...contexts.keys()].map((id) => ({ context: id, instance: '', source: 'card' })),
      list: async (id) => ({ entries: contexts.get(id) ?? [], nextAfterSeq: (contexts.get(id) ?? []).length }),
      run: async (id, vars, options) => {
        seq += 1;
        const callId = `call-${seq}`;
        const list = contexts.get(id) ?? [];
        list.push({ seq, callId, role: 'user', vars: JSON.parse(JSON.stringify(vars)), settled: true });
        contexts.set(id, list);
        paidTurnSignal = options?.signal ?? null;
        await new Promise((resolve) => { releasePaidTurn = resolve; });
        return {
          status: 'complete',
          text: '',
          charged: 1,
          settled: true,
          callId,
          toolCall: { name: 'judge_t', valid: true, args: { scores: { logic: 8 }, comment: '好' } },
        };
      },
    },
  };

  const judge = createAiJudge({
    id: 'j1',
    mode: 'rubric',
    criteria: [{ id: 'logic', label: '邏輯', weight: 100 }],
    context: 'judge_ctx',
    tool: 'judge_t',
    applyVerdict: (draft, v) => { draft.last = v; return [{ type: 'j:ok' }]; },
    fallbackVerdict: () => ({ scores: { logic: 5 }, comment: 'fb' }),
  });

  const game = createGame(
    {
      id: 'paid-guard',
      saveVersion: 1,
      requires: ['contexts', 'cardTools'],
      initial: () => ({ last: null }),
      commands: { ...judge.commands },
      steps: { ...judge.steps },
    },
    sdk,
    { seed: 'paid-seed' },
  );
  await game.save.restore();

  const narrator = createAiNarrator({
    game,
    context: 'caster',
    project: () => ({}),
    scoreEvent: () => 0,
    localFallback: () => 'busy fallback',
  });

  const paidPromise = game.turn.run([{ step: 'j1', input: { text: 'test' } }]);
  // Wait for the paid call itself, not a fixed time: reaching it takes about 6 ms on an idle
  // machine and longer while the whole suite runs, which once failed a fixed 10 ms wait.
  for (const until = Date.now() + 2000; !paidTurnSignal && Date.now() < until;) await new Promise((r) => setTimeout(r, 1));
  assert.ok(paidTurnSignal, 'paid turn is in-flight');
  assert.equal(paidTurnSignal.aborted, false);

  // Trigger and immediately abort on the same tick while paid turn owns exclusive()
  const trig = narrator.trigger('x');
  await narrator.abort();
  await trig;

  assert.equal(paidTurnSignal.aborted, false, 'narrator.abort() MUST NOT abort an unrelated paid turn');
  releasePaidTurn();
  const paidRes = await paidPromise;
  assert.equal(paidRes.rows[0].status, 'applied');
  narrator.destroy();
});

test('regression #3: concurrent overlapPolicy abortPrevious calls never clobber inFlight or call game.turn.cancel (1.0.6 signal contract)', async () => {
  const resolvers = [];
  let turnCancelCalls = 0;
  const fakeGame = {
    state: { count: 0 },
    turnNo: 0,
    capabilities: { contexts: true, cardTools: false, saves: true, archive: false, shared: false },
    on: () => () => {},
    turn: {
      pending: () => null,
      cancel: async () => { turnCancelCalls += 1; },
    },
    ai: {
      narrate: (_ctx, vars, options) => {
        const reason = vars.narratorEvent?.reason;
        return new Promise((resolve, reject) => {
          resolvers.push({ reason, resolve });
          options?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('Narration aborted'), { name: 'AbortError', code: 'ABORTED' })), { once: true });
        });
      },
    },
  };

  const lines = [];
  const narrator = createAiNarrator({
    game: fakeGame,
    context: 'caster',
    project: () => ({}),
    scoreEvent: () => 0,
    cooldownMs: 0,
    cooldownTurns: 0,
    overlapPolicy: 'abortPrevious',
    onLine: (l) => lines.push(l),
  });

  const p1 = narrator.trigger('first');
  await new Promise((r) => setTimeout(r, 10));
  // Fire #2 and #3 back-to-back while #1 is aborting
  const p2 = narrator.trigger('second');
  const p3 = narrator.trigger('third');
  await new Promise((r) => setTimeout(r, 20));

  // Only #3 (the latest request) should be active inFlight
  assert.equal(narrator.getStats().inFlight, true);
  const latest = resolvers.at(-1);
  assert.equal(latest.reason, 'third');
  latest.resolve({ text: '第三段最新賽評完成！', charged: 1, settled: true });

  const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
  assert.equal(r1.skippedReason, 'aborted');
  assert.equal(r2.skippedReason, 'overlap_dropped');
  assert.equal(r3.spoke, true);
  assert.equal(r3.text, '第三段最新賽評完成！');
  assert.equal(lines.at(-1)?.text, '第三段最新賽評完成！');
  assert.equal(narrator.getStats().inFlight, false);
  assert.equal(turnCancelCalls, 0, 'abortPrevious must abort only its own signal, never game.turn.cancel');

  narrator.destroy();
});
