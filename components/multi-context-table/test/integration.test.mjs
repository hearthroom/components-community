// End-to-end integration test combining official/multi-context-table with real
// official/game-core, community/game-turn-ux and community/ai-player-roster.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createGame, hashState } from '../../game-core/src/index.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const communityRoot = process.env.HEARTHROOM_COMMUNITY_COMPONENTS_DIR || path.resolve(repoRoot, '..', 'components-community');
function resolveCompanion(name, rel) {
  const local = path.join(repoRoot, 'components', name, rel);
  if (existsSync(local)) return pathToFileURL(local).href;
  return pathToFileURL(path.join(communityRoot, 'components', name, rel)).href;
}
const { createTurnUxCore } = await import(resolveCompanion('game-turn-ux', 'src/core.mjs'));
const { createRosterCore } = await import(resolveCompanion('ai-player-roster', 'src/core.mjs'));
import {
  createTableState,
  attachTable,
  defineTableStep,
  deriveRunId,
  makeInstanceKey,
  seatsFromRoster,
  validateSeatTarget,
  assertAllStepsIsolated,
} from '../src/index.mjs';

function makeFakeSdk(responder) {
  const saves = new Map();
  const runs = [];
  let seq = 0;
  return {
    runs,
    capabilities: () => ({ contexts: true }),
    generation: { get: () => ({ phase: 'idle' }) },
    message: { capabilities: () => ({ tools: true }), send: async () => {} },
    history: { capabilities: () => ({ available: true }), list: async () => ({ conversationKey: 'conv-1', revision: 'r1', complete: true, cursor: null, items: [] }) },
    archive: { list: async () => ({ items: [{ id: 'conv-1', isCurrent: true }] }) },
    save: {
      get: (k) => structuredClone(saves.get(k)),
      set: async (k, v) => { saves.set(k, structuredClone(v)); },
      keys: () => [...saves.keys()],
      remove: async (k) => { saves.delete(k); },
    },
    batch: {
      open: async ({ maxCharge }) => ({ batchId: 'b-1', maxCharge, expiresAt: '2099-01-01T00:00:00Z' }),
      close: async () => ({ charged: 0, settled: true }),
    },
    context: {
      quoteMany: async (items) => items.map(() => ({ ok: true, quote: { expectedCharge: 1, maxCharge: 2, expiresAt: '2099-01-01T00:00:00Z' } })),
      quote: async () => ({ expectedCharge: 1, maxCharge: 2, expiresAt: '2099-01-01T00:00:00Z' }),
      instances: async () => [],
      list: async () => ({ entries: [], nextAfterSeq: 0 }),
      run: async (id, vars, opts) => {
        seq += 1;
        runs.push({ id, vars: structuredClone(vars), opts: { instance: opts?.instance, tool: opts?.tool } });
        return responder(id, vars, opts, seq);
      },
      models: async () => ({ models: [{ id: 'm-fast', name: 'Fast', series: 'Fast' }], selected: null }),
      setModel: async (_id, m) => ({ selected: m || null }),
    },
    model: { get: () => ({ name: 'Fast' }) },
    on: () => {},
  };
}

test('full 6-seat Werewolf flow with real game-core: activeSeat binding, fallback cursor preservation, seed-derived runId, publicView, and isolation', async () => {
  const WOLF_SECRET = 'WOLF_NIGHT_CHAT_ONLY_SEAT_5_AND_6';
  const SEER_SECRET = 'SEER_PRIVATE_RESULT_5_IS_WOLF';
  const WOLF_THOUGHT = 'WOLF_5_PRIVATE_DECEPTION_NOTE';

  const seats = [
    { seatId: 'seat_1', isHuman: true, channels: ['public'], label: '1 號（你）' },
    { seatId: 'seat_2', isHuman: false, contextId: 'ai_1', channels: ['public', 'private:seat_2'], label: '2 號' },
    { seatId: 'seat_3', isHuman: false, contextId: 'ai_2', channels: ['public', 'private:seat_3'], label: '3 號' },
    { seatId: 'seat_4', isHuman: false, contextId: 'ai_3', channels: ['public'], label: '4 號' },
    { seatId: 'seat_5', isHuman: false, contextId: 'ai_4', channels: ['public', 'wolves', 'private:seat_5'], label: '5 號' },
    { seatId: 'seat_6', isHuman: false, contextId: 'ai_5', channels: ['public', 'wolves', 'private:seat_6'], label: '6 號' },
  ];

  const def = {
    id: 'werewolf-table-integration',
    saveVersion: 1,
    requires: ['contexts', 'cardTools', 'saves'],
    initial(seed) {
      const runId = deriveRunId(seed, 1);
      const table = createTableState({ runId, seats });
      const t = attachTable(table);
      t.pushEvent({ round: 1, phase: 'night', channel: 'public', speaker: 'system', kind: 'intel', text: '第 1 夜開始' });
      t.pushEvent({ round: 1, phase: 'night', channel: 'wolves', speaker: 'system', kind: 'intel', text: WOLF_SECRET });
      t.pushEvent({ round: 1, phase: 'night', channel: 'private:seat_2', speaker: 'system', kind: 'intel', text: SEER_SECRET, target: 'seat_5' });
      return { round: 1, matchNo: 1, seed, table, lastActor: null };
    },
    project(state) {
      return attachTable(state.table).publicView();
    },
    commands: {
      begin_turn: {
        description: 'System binds the acting AI seat before invoking its context step',
        schema: { type: 'object', required: ['seatId'], additionalProperties: false, properties: { seatId: { type: 'string' } } },
        sources: ['system'],
        apply(draft, args) {
          attachTable(draft.table).beginSeatTurn(args.seatId);
          return [{ type: 'turn:bound', seatId: args.seatId }];
        },
      },
      // Model tool takes ONLY { target, note? }: seatId and cursor are strictly controlled by activeSeat!
      night_act: {
        description: 'Apply the active AI seat night action (never leaks secret target in public events or state)',
        schema: {
          type: 'object',
          required: ['target'],
          additionalProperties: false,
          properties: {
            target: { type: ['string', 'null'] },
            note: { type: 'string' },
          },
        },
        sources: ['model'],
        apply(draft, args, ctx) {
          const t = attachTable(draft.table);
          const actor = t.requireActiveSeat();
          const allowed = t.getAliveSeats().map((s) => s.seatId).filter((id) => id !== actor);
          const checked = validateSeatTarget(args.target, allowed, { rng: ctx.rng });
          if (args.note) {
            t.pushThought(actor, { round: draft.round, phase: 'night', text: args.note, target: checked.target });
          }
          // Model reply committed -> advance ONLY actor's cursor within its visible range.
          t.endSeatTurn({ advanceCursor: true });
          draft.lastActor = { seatId: actor, usedFallback: checked.usedFallback };
          // Public command event omits secret target & private thought!
          return [{ type: 'night:acted', seatId: actor }];
        },
      },
      night_fallback: {
        description: 'Deterministic fallback when an AI turn fails: preserves cursor so retry sees the same delta',
        schema: { type: 'object', additionalProperties: false, properties: {} },
        sources: ['system'],
        apply(draft, _args, ctx) {
          const t = attachTable(draft.table);
          const actor = t.requireActiveSeat();
          const allowed = t.getAliveSeats().map((s) => s.seatId).filter((id) => id !== actor);
          validateSeatTarget(null, allowed, { rng: ctx.rng });
          // Fallback MUST NOT advance cursor!
          t.endSeatTurn({ advanceCursor: false });
          draft.lastActor = { seatId: actor, usedFallback: true };
          return [{ type: 'night:fallback', seatId: actor }];
        },
      },
      eliminate: {
        description: 'Eliminate a seat',
        schema: { type: 'object', required: ['seatId'], additionalProperties: false, properties: { seatId: { type: 'string' } } },
        sources: ['system'],
        apply(draft, args) {
          attachTable(draft.table).eliminateSeat(args.seatId);
          return [{ type: 'seat:eliminated', seatId: args.seatId }];
        },
      },
      new_match: {
        description: 'Start a fresh match with a derived runId',
        schema: { type: 'object', additionalProperties: false, properties: {} },
        sources: ['system'],
        apply(draft) {
          draft.matchNo += 1;
          const nextRunId = deriveRunId(draft.seed, draft.matchNo);
          attachTable(draft.table).resetRun(nextRunId);
          draft.round = 1;
          draft.lastActor = null;
          return [{ type: 'match:reset', runId: nextRunId }];
        },
      },
    },
    steps: {
      wolf_night: defineTableStep({
        context: 'ai_4',
        tool: 'night_act',
        purpose: 'wolf_night',
        extraVars: (state) => ({ round: state.round, currentSpeaker: 'seat_5', spokenSummary: [] }),
        fallback: () => ({ name: 'night_fallback', args: {} }),
      }),
      civilian_day: defineTableStep({
        context: 'ai_3',
        tool: 'night_act',
        purpose: 'civilian_day',
        extraVars: (state) => ({ round: state.round, currentSpeaker: 'seat_4', spokenSummary: ['1 號已發言'] }),
        fallback: () => ({ name: 'night_fallback', args: {} }),
      }),
    },
  };

  assertAllStepsIsolated(def.steps);

  const sdk = makeFakeSdk((contextId) => {
    if (contextId === 'ai_4') {
      // Wolf returns a private thought AND an invalid target -> night_act binds actor=seat_5 and falls back target via ctx.rng.
      return {
        status: 'complete', text: '', charged: 1, settled: true,
        toolCall: {
          name: 'night_act', valid: true,
          args: { target: 'seat_999', note: WOLF_THOUGHT },
        },
      };
    }
    // Civilian returns no valid tool call -> night_fallback fires and preserves seat_4 cursor.
    return { status: 'complete', text: '', charged: 1, settled: true, toolCall: null };
  });

  const game = createGame(def, sdk, { seed: 'werewolf-seed-1' });
  await game.save.restore();

  const expectedRun1 = deriveRunId('werewolf-seed-1', 1);
  const emittedEvents = [];
  game.on('state:change', (ev) => emittedEvents.push(...ev.events));

  // Step 1: System binds seat_5, runs wolf_night.
  assert.equal(game.dispatch('begin_turn', { seatId: 'seat_5' }, { source: 'system' }).ok, true);
  let table = attachTable(game.state.table);
  const step1 = table.buildTurnStep('seat_5', { step: 'wolf_night' });
  const q1 = await game.turn.plan([step1]);
  const r1 = await game.turn.run(q1, { maxCharge: q1.maxCharge });
  assert.equal(r1.rows[0].status, 'applied');
  assert.equal(attachTable(game.state.table).getCursor('seat_5'), 4, 'committed model turn advances seat_5 cursor through its own seq 4 thought');
  assert.deepEqual(attachTable(game.state.table).getVisibleDelta('seat_5'), [], 'seat_5 will not receive its own thought echoed back as unseen delta');

  // Verify public events and publicView contain zero bytes of WOLF_SECRET / SEER_SECRET / WOLF_THOUGHT.
  const publicDump = JSON.stringify({ events: emittedEvents, project: def.project(game.state), lastActor: game.state.lastActor });
  for (const secret of [WOLF_SECRET, SEER_SECRET, WOLF_THOUGHT]) {
    assert.equal(publicDump.includes(secret), false, `public surface must not leak ${secret}`);
  }

  // Step 2: System binds seat_4, runs civilian_day (fails -> fallback MUST NOT advance seat_4 cursor).
  assert.equal(game.dispatch('begin_turn', { seatId: 'seat_4' }, { source: 'system' }).ok, true);
  table = attachTable(game.state.table);
  const step2 = table.buildTurnStep('seat_4', { step: 'civilian_day' });
  const q2 = await game.turn.plan([step2]);
  const r2 = await game.turn.run(q2, { maxCharge: q2.maxCharge });
  assert.equal(r2.rows.at(-1).status, 'fallback');
  assert.equal(attachTable(game.state.table).getCursor('seat_4'), 0, 'fallback must NOT advance seat_4 cursor');
  assert.equal(attachTable(game.state.table).getVisibleDelta('seat_4').length, 1, 'next attempt still sees unseen delta');

  // Verify each context got its own seed-derived, collision-free instanceKey and zero leakage across retries.
  const wolfRuns = sdk.runs.filter((r) => r.id === 'ai_4');
  const civRuns = sdk.runs.filter((r) => r.id === 'ai_3');
  assert.equal(wolfRuns.length, 1);
  assert.ok(civRuns.length >= 1);
  assert.equal(wolfRuns[0].opts.instance, makeInstanceKey(expectedRun1, 'seat_5'));
  assert.equal(wolfRuns[0].vars.hg?.commands, undefined);
  assert.equal(JSON.stringify(wolfRuns[0].vars).includes(WOLF_SECRET), true);
  assert.equal(JSON.stringify(wolfRuns[0].vars).includes(SEER_SECRET), false);

  for (const call of civRuns) {
    assert.equal(call.opts.instance, makeInstanceKey(expectedRun1, 'seat_4'));
    assert.equal(call.vars.hg?.commands, undefined);
    const civCallJson = JSON.stringify(call.vars);
    assert.equal(civCallJson.includes(WOLF_SECRET), false);
    assert.equal(civCallJson.includes(SEER_SECRET), false);
    assert.equal(civCallJson.includes(WOLF_THOUGHT), false);
    assert.equal(call.vars.currentSpeaker, 'seat_4');
    assert.deepEqual(call.vars.spokenSummary, ['1 號已發言']);
  }

  // Replay produces identical deterministic hashState.
  const replayed = game.replay(game.log());
  assert.equal(await hashState(replayed), await hashState(game.state));

  // Eliminate seat_5 and verify transcript preserved, then new_match rotates runId & instanceKey.
  assert.equal(game.dispatch('eliminate', { seatId: 'seat_5' }, { source: 'system' }).ok, true);
  const afterElim = attachTable(game.state.table);
  assert.equal(afterElim.getPrivateTranscript('seat_5').some((e) => e.text === WOLF_THOUGHT), true);
  assert.throws(() => afterElim.buildTurnStep('seat_5', { step: 'wolf_night' }), /eliminated/i);

  assert.equal(game.dispatch('new_match', {}, { source: 'system' }).ok, true);
  const expectedRun2 = deriveRunId('werewolf-seed-1', 2);
  const afterReset = attachTable(game.state.table);
  assert.equal(afterReset.getRunId(), expectedRun2);
  assert.equal(afterReset.getInstanceKey('seat_5'), makeInstanceKey(expectedRun2, 'seat_5'));
  assert.deepEqual(afterReset.getPrivateTranscript('seat_5'), []);
});

test('default-replay non-table step isolation: project uses publicView and secrets kept out of public commands never enter hg', async () => {
  const WOLF_SECRET = 'WOLF_SECRET_NEVER_IN_DEFAULT_REPLAY_HG';
  const seats = [
    { seatId: 'seat_1', isHuman: true, channels: ['public'] },
    { seatId: 'seat_2', isHuman: false, contextId: 'ai_1', channels: ['public', 'wolves', 'private:seat_2'] },
  ];
  const def = {
    id: 'narrator-replay-check',
    saveVersion: 1,
    requires: ['contexts', 'cardTools', 'saves'],
    initial(seed) {
      const table = createTableState({ runId: deriveRunId(seed, 1), seats });
      const t = attachTable(table);
      t.pushEvent({ round: 1, phase: 'night', channel: 'public', speaker: 'system', text: '天黑了' });
      t.pushEvent({ round: 1, phase: 'night', channel: 'wolves', speaker: 'system', text: WOLF_SECRET });
      return { table };
    },
    project(state) {
      // Only publicView() is projected into non-table steps!
      return { table: attachTable(state.table).publicView() };
    },
    commands: {
      announce: {
        description: 'Public announcement only (no private args)',
        schema: { type: 'object', required: ['line'], additionalProperties: false, properties: { line: { type: 'string' } } },
        sources: ['model', 'system'],
        apply(draft, args) {
          attachTable(draft.table).pushEvent({ round: 1, phase: 'dawn', channel: 'public', speaker: 'system', text: args.line });
          return [{ type: 'dawn:announced' }];
        },
      },
    },
    steps: {
      // A non-table public narrator step using default replay ('commands').
      narrator: {
        version: 1,
        channel: 'context',
        context: 'narrator',
        tool: 'announce',
        purpose: 'dawn_narrate',
        fallback: () => ({ name: 'announce', args: { line: '平安夜' } }),
      },
    },
  };

  // assertAllStepsIsolated detects that narrator uses default replay ('commands')!
  assert.throws(() => assertAllStepsIsolated(def.steps), /narrator.*replay/i);

  const sdk = makeFakeSdk(() => ({
    status: 'complete', text: '', charged: 1, settled: true,
    toolCall: { name: 'announce', valid: true, args: { line: '天亮了，平安夜。' } },
  }));
  const game = createGame(def, sdk, { seed: 'seed-narrator-1' });
  await game.save.restore();
  assert.equal(game.dispatch('announce', { line: '準備天亮' }, { source: 'system' }).ok, true);

  const q = await game.turn.plan([{ step: 'narrator' }]);
  await game.turn.run(q, { maxCharge: q.maxCharge });

  assert.equal(sdk.runs.length, 1);
  // Even with default replay ('commands'), publicView() + secret-free public commands leak ZERO bytes of WOLF_SECRET!
  const narratorVars = JSON.stringify(sdk.runs[0].vars);
  assert.equal(narratorVars.includes('天黑了'), true);
  assert.equal(narratorVars.includes(WOLF_SECRET), false, 'default-replay step must never see wolves secret');
});

test('aligns directly with game-turn-ux execute() and ai-player-roster seats', async () => {
  const sdk = makeFakeSdk(() => ({ status: 'complete', text: '', charged: 0, settled: true }));
  const roster = createRosterCore({
    sdk,
    slots: [
      { seatId: 'seat_1', contextId: 'bot_1', allowHuman: true },
      { seatId: 'seat_2', contextId: 'bot_2' },
    ],
    minPlayers: 2,
    maxPlayers: 2,
    personas: [{ id: 'calm', label: 'Calm', promptVars: { style: 'steady' } }],
  });

  const runId = deriveRunId('ux-seed', 1);
  const seats = seatsFromRoster(roster.getState(), {
    runId,
    channelsForSeat: (s) => (s.kind === 'bot' ? ['public', `private:${s.seatId}`] : ['public']),
  });
  const state = createTableState({ runId, seats });
  const table = attachTable(state);
  const stepCall = table.buildTurnStep('seat_2', { step: 'speak_2' });

  const received = [];
  const statuses = [];
  const fakeDirectGame = {
    locked: null,
    turn: {
      pending: () => null,
      run: async (steps) => {
        received.push(steps);
        return { rows: [{ step: steps[0].step, status: 'applied', charged: 0, settled: true }], charged: 0 };
      },
    },
    on: () => () => {},
  };
  const turnUx = createTurnUxCore({ game: fakeDirectGame, onStatusChange: (s) => statuses.push(s) });
  await turnUx.execute([stepCall]);

  assert.deepEqual(received[0], [{ step: 'speak_2', instance: makeInstanceKey(runId, 'seat_2') }]);
  assert.equal(statuses[0].status, 'running');
  assert.equal(statuses[0].actorLabel, 'AI 1');
  assert.equal(turnUx.getState().status, 'ready');
  turnUx.dispose();
  roster.dispose();
});

test('multi-step game.turn.plan([stepA, stepB]) with explicit seatId and self-elimination during activeSeat commit cleanly', async () => {
  const seats = [
    { seatId: 'seat_1', isHuman: true, channels: ['public'] },
    { seatId: 'seat_2', isHuman: false, contextId: 'ai_1', channels: ['public', 'private:seat_2'] },
    { seatId: 'seat_3', isHuman: false, contextId: 'ai_2', channels: ['public', 'private:seat_3'] },
  ];
  const def = {
    id: 'multi-step-and-self-elim',
    saveVersion: 1,
    requires: ['contexts', 'cardTools', 'saves'],
    initial(seed) {
      const table = createTableState({ runId: deriveRunId(seed, 1), seats });
      attachTable(table).pushEvent({ round: 1, phase: 'night', channel: 'public', speaker: 'system', text: '開始' });
      return { table };
    },
    commands: {
      act_seat_2: {
        description: 'Per-seat command bound to seat_2',
        schema: { type: 'object', required: ['line'], additionalProperties: false, properties: { line: { type: 'string' } } },
        sources: ['model'],
        apply(draft, args) {
          const t = attachTable(draft.table);
          t.pushThought('seat_2', { round: 1, phase: 'night', text: args.line });
          t.advanceCursor('seat_2');
          return [{ type: 'acted', seatId: 'seat_2' }];
        },
      },
      act_seat_3: {
        description: 'Per-seat command bound to seat_3',
        schema: { type: 'object', required: ['line'], additionalProperties: false, properties: { line: { type: 'string' } } },
        sources: ['model'],
        apply(draft, args) {
          const t = attachTable(draft.table);
          t.pushThought('seat_3', { round: 1, phase: 'night', text: args.line });
          t.advanceCursor('seat_3');
          return [{ type: 'acted', seatId: 'seat_3' }];
        },
      },
      begin_turn: {
        description: 'Bind activeSeat',
        schema: { type: 'object', required: ['actor'], additionalProperties: false, properties: { actor: { type: 'string' } } },
        sources: ['system'],
        apply(draft, args) {
          attachTable(draft.table).beginSeatTurn(args.actor);
          return [{ type: 'bound', seatId: args.actor }];
        },
      },
      self_sacrifice: {
        description: 'Active seat eliminates itself during its own model turn',
        schema: { type: 'object', additionalProperties: false, properties: {} },
        sources: ['model'],
        apply(draft) {
          const t = attachTable(draft.table);
          const actor = t.requireActiveSeat();
          t.eliminateSeat(actor);
          t.endSeatTurn({ advanceCursor: true });
          return [{ type: 'sacrificed', seatId: actor }];
        },
      },
      noop_fallback: {
        description: 'No-op fallback',
        schema: { type: 'object', additionalProperties: false, properties: {} },
        sources: ['system'],
        apply(draft) {
          attachTable(draft.table).endSeatTurn({ advanceCursor: false });
          return [{ type: 'fallback' }];
        },
      },
    },
    steps: {
      step_2: defineTableStep({ seatId: 'seat_2', context: 'ai_1', tool: 'act_seat_2', purpose: 's2', fallback: () => ({ name: 'noop_fallback', args: {} }) }),
      step_3: defineTableStep({ seatId: 'seat_3', context: 'ai_2', tool: 'act_seat_3', purpose: 's3', fallback: () => ({ name: 'noop_fallback', args: {} }) }),
      sacrifice: defineTableStep({ context: 'ai_1', tool: 'self_sacrifice', purpose: 'sac', fallback: () => ({ name: 'noop_fallback', args: {} }) }),
    },
  };

  assertAllStepsIsolated(def.steps);

  const sdk = makeFakeSdk((contextId, _vars, opts) => {
    if (opts?.tool === 'self_sacrifice') {
      return { status: 'complete', text: '', charged: 1, settled: true, toolCall: { name: 'self_sacrifice', valid: true, args: {} } };
    }
    return {
      status: 'complete', text: '', charged: 1, settled: true,
      toolCall: { name: contextId === 'ai_1' ? 'act_seat_2' : 'act_seat_3', valid: true, args: { line: `note_${contextId}` } },
    };
  });

  const game = createGame(def, sdk, { seed: 'multi-step-seed' });
  await game.save.restore();

  // Multi-step game.turn.plan([stepA, stepB]) executes both seats cleanly.
  const t = attachTable(game.state.table);
  const qMulti = await game.turn.plan([
    t.buildTurnStep('seat_2', { step: 'step_2' }),
    t.buildTurnStep('seat_3', { step: 'step_3' }),
  ]);
  const rMulti = await game.turn.run(qMulti, { maxCharge: qMulti.maxCharge });
  assert.deepEqual(rMulti.rows.map((r) => r.status), ['applied', 'applied']);
  assert.equal(attachTable(game.state.table).getCursor('seat_2'), 2);
  assert.equal(attachTable(game.state.table).getCursor('seat_3'), 3);

  // Self-elimination inside an activeSeat model turn commits cleanly (status === 'applied', NOT fallback!).
  assert.equal(game.dispatch('begin_turn', { actor: 'seat_2' }, { source: 'system' }).ok, true);
  const qSac = await game.turn.plan([attachTable(game.state.table).buildTurnStep('seat_2', { step: 'sacrifice' })]);
  const rSac = await game.turn.run(qSac, { maxCharge: qSac.maxCharge });
  assert.equal(rSac.rows[0].status, 'applied');
  assert.equal(attachTable(game.state.table).getSeat('seat_2').alive, false);
  assert.equal(attachTable(game.state.table).getActiveSeat(), null);
});

test('defineTableStep without fallback keeps activeSeat and cursor untouched on AI failure, and game.turn.retry recovers cleanly', async () => {
  const seats = [
    { seatId: 'seat_1', isHuman: true, channels: ['public'], label: '你' },
    { seatId: 'seat_2', isHuman: false, contextId: 'ai_1', channels: ['public', 'private:seat_2'], label: '2 號' },
  ];
  const def = {
    id: 'table-retry-opt-in',
    saveVersion: 1,
    requires: ['contexts', 'cardTools', 'saves'],
    initial(seed) {
      const table = createTableState({ runId: deriveRunId(seed, 1), seats });
      attachTable(table).pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 'system', kind: 'intel', text: '開局' });
      return { table };
    },
    project: (s) => attachTable(s.table).publicView(),
    commands: {
      begin_turn: {
        description: 'Bind acting seat',
        schema: { type: 'object', required: ['seatId'], additionalProperties: false, properties: { seatId: { type: 'string' } } },
        sources: ['system'],
        apply(draft, { seatId }) { attachTable(draft.table).beginSeatTurn(seatId); return [{ type: 'bound' }]; },
      },
      speak: {
        description: 'Speak',
        schema: { type: 'object', required: ['text'], additionalProperties: false, properties: { text: { type: 'string' } } },
        sources: ['model'],
        apply(draft, { text }) {
          const t = attachTable(draft.table);
          const actor = t.requireActiveSeat();
          t.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: actor, kind: 'speech', text });
          t.endSeatTurn({ advanceCursor: true });
          return [{ type: 'spoke', actor }];
        },
      },
    },
    steps: {
      day_speak: defineTableStep({
        context: 'ai_1',
        tool: 'speak',
        purpose: 'day_speak',
        // No fallback provided: default is player retry, never silent rule substitution.
      }),
    },
  };
  assert.equal(def.steps.day_speak.fallback, undefined);
  assertAllStepsIsolated(def.steps);

  let failOnce = true;
  const sdk = makeFakeSdk((_id, _vars, _opts) => {
    if (failOnce) {
      failOnce = false;
      return { status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
    }
    return { status: 'complete', text: '', charged: 1, settled: true, toolCall: { name: 'speak', valid: true, args: { text: '我不是狼' } } };
  });
  const game = createGame(def, sdk, { seed: 'retry-table-seed' });
  await game.save.restore();
  assert.equal(game.dispatch('begin_turn', { seatId: 'seat_2' }, { source: 'system' }).ok, true);

  const step = attachTable(game.state.table).buildTurnStep('seat_2', { step: 'day_speak' });
  const first = await game.turn.run([{ step: step.step, input: step.input, instance: step.instance }]);
  assert.equal(first.rows[0].status, 'failed');
  assert.ok(game.turn.retryable());
  assert.equal(attachTable(game.state.table).getActiveSeat(), 'seat_2', 'seat stays bound for retry');
  assert.equal(attachTable(game.state.table).getCursor('seat_2'), 0, 'cursor does not advance on failure');

  const retried = await game.turn.retry();
  assert.equal(retried.rows[0].status, 'applied');
  assert.equal(game.turn.retryable(), null);
  assert.equal(attachTable(game.state.table).getActiveSeat(), null);
  assert.equal(attachTable(game.state.table).getCursor('seat_2'), 2);
});
