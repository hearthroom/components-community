import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { createGame, hashState } from '../../game-core/src/index.mjs';
import {
  createAiJudge,
  assertJudgeNoSecretLeak,
  assertJudgeStepSafe,
} from '../src/index.mjs';

function createMockSdk(onContextRun) {
  const stored = new Map();
  const contexts = new Map();
  const sentVars = [];
  let seq = 0;

  const sdk = {
    capabilities: () => ({ contexts: true }),
    message: { capabilities: () => ({ tools: true }), send: async () => {} },
    archive: { list: async () => ({ items: [{ id: 'conv-1', isCurrent: true, messageCount: 1 }] }) },
    history: {
      capabilities: () => ({ available: true }),
      list: async () => ({
        conversationKey: 'conv-1',
        revision: '1',
        complete: true,
        cursor: null,
        items: [],
      }),
    },
    save: {
      get: (k) => (stored.has(k) ? JSON.parse(JSON.stringify(stored.get(k))) : undefined),
      set: async (k, v) => { stored.set(k, JSON.parse(JSON.stringify(v))); },
      keys: () => [...stored.keys()],
      remove: async (k) => { stored.delete(k); },
    },
    batch: {
      open: async ({ maxCharge }) => ({ batchId: 'b-1', maxCharge, expiresAt: new Date(Date.now() + 60000).toISOString() }),
      close: async () => ({ charged: 0, settled: true }),
    },
    context: {
      quoteMany: async (items) => items.map(() => ({ ok: true, quote: { expectedCharge: 1, maxCharge: 2, expiresAt: new Date(Date.now() + 60000).toISOString() } })),
      quote: async () => ({ expectedCharge: 1, maxCharge: 2, expiresAt: new Date(Date.now() + 60000).toISOString() }),
      instances: async () => [...contexts.keys()].map((id) => ({ context: id, instance: '', source: 'card' })),
      list: async (id) => ({ entries: contexts.get(id) ?? [], nextAfterSeq: (contexts.get(id) ?? []).length }),
      run: async (id, vars, options) => {
        sentVars.push({ id, vars: JSON.parse(JSON.stringify(vars)), options: { tool: options?.tool } });
        seq += 1;
        const callId = `call-${seq}`;
        const list = contexts.get(id) ?? [];
        list.push({ seq, callId, role: 'user', vars: JSON.parse(JSON.stringify(vars)), settled: true });
        contexts.set(id, list);
        const reply = await onContextRun(id, vars, options, seq);
        return {
          status: 'complete',
          text: '',
          charged: 1,
          settled: true,
          callId,
          ...reply,
        };
      },
    },
  };
  return { sdk, sentVars, stored };
}

test('qa-secret end-to-end with real game-core: secret truth never enters state, log, save export, or replay envelope', async () => {
  // Secret truth ONLY lives on the "server-side" context handler, never in game definition or state
  const SERVER_SECRET = '主角其實是盲人，停電讓他以為自己剛做完的手術又失敗了';
  let serverCalls = 0;

  const { sdk, sentVars } = createMockSdk(async (_id, vars) => {
    serverCalls += 1;
    const q = vars.playerSubmission?.text ?? '';
    if (q.includes('盲人')) {
      return {
        toolCall: {
          name: 'judge_soup',
          valid: true,
          args: {
            verdictTag: 'yes',
            unlockedClueIds: ['clue_blind'],
            comment: '是，他長年生活在黑暗裡。',
          },
        },
      };
    }
    if (q.includes('手術') && q.includes('停電')) {
      return {
        toolCall: {
          name: 'judge_soup',
          valid: true,
          args: {
            verdictTag: 'solved',
            unlockedClueIds: ['clue_surgery', 'clue_blackout'],
            comment: '真相大白，你完整推導出了湯底。',
          },
        },
      };
    }
    return {
      toolCall: {
        name: 'judge_soup',
        valid: true,
        args: { verdictTag: 'irrelevant', unlockedClueIds: [], comment: '與核心無關。' },
      },
    };
  });

  const judge = createAiJudge({
    id: 'ask_soup',
    mode: 'qa-secret',
    allowedClueIds: ['clue_blind', 'clue_surgery', 'clue_blackout'],
    context: 'turtle_soup_host',
    tool: 'judge_soup',
    projectContext: (state) => ({
      caseId: state.caseId,
      unlockedClueIds: state.unlockedClueIds,
      askedCount: state.qaLog.length,
    }),
    applyVerdict: (draft, verdict) => {
      for (const cid of verdict.unlockedClueIds ?? []) {
        if (!draft.unlockedClueIds.includes(cid)) draft.unlockedClueIds.push(cid);
      }
      draft.qaLog.push({
        q: draft.pendingQuestion,
        tag: verdict.verdictTag,
        comment: verdict.comment,
      });
      draft.pendingQuestion = null;
      if (verdict.passed) draft.solved = true;
      return [{ type: 'soup:verdict', verdictTag: verdict.verdictTag, solved: draft.solved }];
    },
    fallbackVerdict: () => ({
      verdictTag: 'irrelevant',
      unlockedClueIds: [],
      comment: '主持人暫時沒有回應，請換個問題再試。',
    }),
  });

  const def = {
    id: 'soup-demo',
    saveVersion: 1,
    requires: ['contexts', 'cardTools'],
    initial: () => ({
      caseId: 'elevator_01',
      pendingQuestion: null,
      unlockedClueIds: [],
      qaLog: [],
      solved: false,
    }),
    commands: {
      ask_question: {
        description: 'Record player question before AI judge runs',
        sources: ['player'],
        schema: {
          type: 'object',
          properties: { text: { type: 'string', minLength: 1, maxLength: 300 } },
          required: ['text'],
          additionalProperties: false,
        },
        apply: (draft, args) => {
          draft.pendingQuestion = args.text;
          return [{ type: 'soup:asked', text: args.text }];
        },
      },
      ...judge.commands,
    },
    steps: {
      ...judge.steps,
    },
  };

  assertJudgeStepSafe(def.steps.ask_soup, { mode: 'qa-secret' });

  const game = createGame(def, sdk, { seed: 'soup-seed-1' });
  await game.save.restore();

  // Turn 1: Ask yes/no question
  assert.equal(game.dispatch('ask_question', { text: '主角是盲人嗎？' }).ok, true);
  const r1 = await game.turn.run([{ step: 'ask_soup', input: { text: '主角是盲人嗎？' } }]);
  assert.equal(r1.rows[0].status, 'applied');
  assert.deepEqual(game.state.unlockedClueIds, ['clue_blind']);
  assert.equal(game.state.solved, false);

  // Turn 2: Solve the mystery
  assert.equal(game.dispatch('ask_question', { text: '他剛做完眼睛手術遇到停電！' }).ok, true);
  const r2 = await game.turn.run([{ step: 'ask_soup', input: { text: '他剛做完眼睛手術遇到停電！' } }]);
  assert.equal(r2.rows[0].status, 'applied');
  assert.equal(game.state.solved, true);
  assert.equal(serverCalls, 2);

  // Replay envelope must be replay: 'none' (no hg.commands sent to context!)
  for (const call of sentVars) {
    assert.equal('commands' in (call.vars.hg ?? {}), false, 'qa-secret must never send hg.commands');
  }

  // Anti-theft assertion across state, log, save export, and all sent vars
  assertJudgeNoSecretLeak(
    {
      state: game.state,
      log: game.log(),
      saveExport: game.save.export(),
      sentVars: sentVars.map((c) => c.vars),
    },
    [SERVER_SECRET, '盲人，停電讓他以為'],
  );

  // Deterministic replay check
  const replayed = game.replay(game.log());
  assert.equal(await hashState(replayed), await hashState(game.state));
});

test('repair -> success and repair exhaustion -> deterministic fallback with real game-core', async () => {
  const attempts = [];
  const { sdk } = createMockSdk(async (_id, vars) => {
    attempts.push({ hgRepair: vars.hgRepair ?? null });
    const n = attempts.length;
    if (n === 1) {
      // Attempt 1 fails schema: out-of-range score (999) + unauthorized totalScore field
      return {
        toolCall: {
          name: 'score_spell',
          valid: true,
          args: { scores: { power: 999, flair: 5 }, totalScore: 100, comment: '作弊分數' },
        },
      };
    }
    if (n === 2) {
      // Repair attempt succeeds with valid bounded scores
      return {
        toolCall: {
          name: 'score_spell',
          valid: true,
          args: { scores: { power: 8, flair: 6 }, comment: '修訂後的合法評分。' },
        },
      };
    }
    // Turn 2: both initial attempt and repair return invalid tool output -> fallback!
    return {
      toolCall: {
        name: 'score_spell',
        valid: true,
        args: { scores: { power: -5, flair: 99 }, comment: '還是亂填' },
      },
    };
  });

  const judge = createAiJudge({
    id: 'spell_judge',
    mode: 'rubric',
    criteria: [
      { id: 'power', label: '威力', weight: 60, maxScore: 10 },
      { id: 'flair', label: '中二度', weight: 40, maxScore: 10 },
    ],
    passThreshold: 60,
    repair: 1,
    context: 'spell_referee',
    tool: 'score_spell',
    applyVerdict: (draft, verdict) => {
      draft.verdicts.push(verdict);
      return [{ type: 'spell:judged', totalScore: verdict.totalScore, grade: verdict.grade }];
    },
    fallbackVerdict: (_state, _input, rng) => {
      const base = 5 + rng.int(3); // deterministic 5..7
      return {
        scores: { power: base, flair: 6 },
        comment: '裁判暫離，依規則給出保底分數。',
      };
    },
  });

  const def = {
    id: 'spell-demo',
    saveVersion: 1,
    requires: ['contexts', 'cardTools'],
    initial: () => ({ verdicts: [] }),
    commands: { ...judge.commands },
    steps: { ...judge.steps },
  };

  const game = createGame(def, sdk, { seed: 'spell-seed' });
  await game.save.restore();

  // Turn 1: initial bad output -> hgRepair triggered -> repair succeeds!
  const t1 = await game.turn.run([{ step: 'spell_judge', input: { text: '星爆氣流斬！' } }]);
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].hgRepair, null);
  assert.equal(typeof attempts[1].hgRepair, 'string');
  assert.equal(t1.rows.at(-1).status, 'applied');
  // (8/10)*60 + (6/10)*40 = 48 + 24 = 72 -> B, passed: true
  assert.equal(game.state.verdicts[0].totalScore, 72);
  assert.equal(game.state.verdicts[0].grade, 'B');
  assert.equal(game.state.verdicts[0].passed, true);

  // Turn 2: initial + repair both bad -> deterministic fallback applied!
  const t2 = await game.turn.run([{ step: 'spell_judge', input: { text: '亂唸咒語' } }]);
  assert.equal(attempts.length, 4);
  assert.equal(t2.rows.at(-1).status, 'fallback');
  assert.equal(game.state.verdicts.length, 2);
  assert.equal(game.state.verdicts[1].comment, '裁判暫離，依規則給出保底分數。');
  assert.ok(game.state.verdicts[1].totalScore >= 54 && game.state.verdicts[1].totalScore <= 66);

  // Replay hash matches after both repair and fallback turns
  const replayed = game.replay(game.log());
  assert.equal(await hashState(replayed), await hashState(game.state));
});

test('model upstream failure (moderated/failed) triggers deterministic fallback without crashing', async () => {
  const { sdk } = createMockSdk(async () => ({
    status: 'failed',
    toolCall: null,
  }));

  const judge = createAiJudge({
    id: 'fail_judge',
    mode: 'rubric',
    criteria: [{ id: 'wit', label: '機智', weight: 100, maxScore: 10 }],
    context: 'ref_ctx',
    tool: 'ref_tool',
    applyVerdict: (draft, verdict) => {
      draft.last = verdict;
      return [{ type: 'judged', score: verdict.totalScore }];
    },
    fallbackVerdict: () => ({ scores: { wit: 6 }, comment: '系統依基本標準判定通過。' }),
  });

  const game = createGame(
    {
      id: 'fail-demo',
      saveVersion: 1,
      requires: ['contexts', 'cardTools'],
      initial: () => ({ last: null }),
      commands: { ...judge.commands },
      steps: { ...judge.steps },
    },
    sdk,
    { seed: 'fail-seed' },
  );
  await game.save.restore();

  const res = await game.turn.run([{ step: 'fail_judge', input: { text: '放我過關' } }]);
  assert.equal(res.rows[0].status, 'fallback');
  assert.equal(game.state.last.totalScore, 60);
  assert.equal(game.state.last.passed, true);
});
