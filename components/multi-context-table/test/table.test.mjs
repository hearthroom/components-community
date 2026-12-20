import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import {
  TABLE_STATE_VERSION,
  DEFAULT_LIMITS,
  createTableState,
  createMultiContextTable,
  attachTable,
  restoreMultiContextTable,
  redactTableState,
  makeInstanceKey,
  deriveRunId,
  seatsFromRoster,
  assertContextConfig,
  assertAllStepsIsolated,
  defineTableStep,
} from '../src/index.mjs';

const makeSeats = () => [
  { seatId: 'seat_1', isHuman: true, channels: ['public'], label: '1 號（你）' },
  { seatId: 'seat_2', isHuman: false, contextId: 'ai_1', channels: ['public', 'private:seat_2'], label: '2 號 預言家' },
  { seatId: 'seat_3', isHuman: false, contextId: 'ai_2', channels: ['public', 'private:seat_3'], label: '3 號 女巫' },
  { seatId: 'seat_4', isHuman: false, contextId: 'ai_3', channels: ['public'], label: '4 號 平民' },
  { seatId: 'seat_5', isHuman: false, contextId: 'ai_4', channels: ['public', 'wolves', 'private:seat_5'], label: '5 號 狼人' },
  { seatId: 'seat_6', isHuman: false, contextId: 'ai_5', channels: ['public', 'wolves', 'private:seat_6'], label: '6 號 狼人' },
];

test('strict privacy isolation: wolves, seer private intel, and thoughts have zero bytes in civilian vars and delta', () => {
  const table = createMultiContextTable({ runId: 'match_1', seats: makeSeats() });
  const wolfSecret = 'WOLF_SECRET_KILL_TARGET_SEAT_4_TOKEN_991';
  const seerSecret = 'SEER_CHECK_RESULT_SEAT_5_IS_WOLF_TOKEN_772';
  const witchSecret = 'WITCH_KNIFE_INFO_SEAT_4_ATTACKED_TOKEN_883';
  const wolfThought = 'PRIVATE_WOLF_BLUFF_PLAN_CLAIM_SEER_TOKEN_664';

  table.pushEvent({
    round: 1, phase: 'night', channel: 'public', speaker: 'system', kind: 'intel',
    text: '第 1 夜開始，天黑請閉眼。',
  });
  table.pushEvent({
    round: 1, phase: 'night', channel: 'wolves', speaker: 'seat_5', kind: 'intel',
    text: wolfSecret, action: { kind: 'kill', target: 'seat_4' },
  });
  table.pushEvent({
    round: 1, phase: 'night', channel: 'private:seat_2', speaker: 'system', kind: 'intel',
    text: seerSecret, target: 'seat_5',
  });
  table.pushEvent({
    round: 1, phase: 'night', channel: 'private:seat_3', speaker: 'system', kind: 'intel',
    text: witchSecret, target: 'seat_4',
  });
  table.pushThought('seat_5', {
    round: 1, phase: 'night', text: wolfThought, target: 'seat_4',
  });

  // Civilian seat_4: zero bytes of any private or group secret.
  const civDelta = table.getVisibleDelta('seat_4');
  const civVars = table.buildVars('seat_4', { currentSpeaker: 'seat_4', spokenSummary: [] });
  const civTranscript = table.getPrivateTranscript('seat_4');
  const civDump = JSON.stringify({ civDelta, civVars, civTranscript });

  assert.equal(civDelta.length, 1);
  assert.equal(civDelta[0].channel, 'public');
  for (const secret of [wolfSecret, seerSecret, witchSecret, wolfThought]) {
    assert.equal(civDump.includes(secret), false, `civilian must not see ${secret}`);
  }

  // Wolf teammate seat_6 sees wolves channel, but NEVER seat_5's private thought or seer/witch intel.
  const wolf6Dump = JSON.stringify({
    delta: table.getVisibleDelta('seat_6'),
    vars: table.buildVars('seat_6'),
    transcript: table.getPrivateTranscript('seat_6'),
  });
  assert.equal(wolf6Dump.includes(wolfSecret), true, 'wolf teammate sees wolves channel');
  for (const secret of [seerSecret, witchSecret, wolfThought]) {
    assert.equal(wolf6Dump.includes(secret), false, `wolf teammate must not see ${secret}`);
  }

  // Wolf seat_5 sees wolves channel AND its own thought, but NEVER seer/witch intel.
  const wolf5Transcript = table.getPrivateTranscript('seat_5');
  assert.equal(wolf5Transcript.some((e) => e.text === wolfThought && e.kind === 'thought'), true);
  assert.equal(JSON.stringify(wolf5Transcript).includes(seerSecret), false);
  assert.equal(JSON.stringify(wolf5Transcript).includes(witchSecret), false);

  // Seer seat_2 sees seerSecret only.
  const seerDump = JSON.stringify(table.getVisibleDelta('seat_2'));
  assert.equal(seerDump.includes(seerSecret), true);
  assert.equal(seerDump.includes(wolfSecret), false);
  assert.equal(seerDump.includes(witchSecret), false);
});

test('write-time audience is frozen: widening channels later does not retroactively expose past private events', () => {
  const table = createMultiContextTable({ runId: 'match_2', seats: makeSeats() });
  const earlyWolfMsg = 'EARLY_WOLF_PLAN_ALPHA';
  const laterWolfMsg = 'LATER_WOLF_PLAN_BETA';

  table.pushEvent({ round: 1, phase: 'night', channel: 'wolves', speaker: 'seat_5', kind: 'intel', text: earlyWolfMsg });
  table.setSeatChannels('seat_4', ['public', 'wolves']);
  table.pushEvent({ round: 2, phase: 'night', channel: 'wolves', speaker: 'seat_5', kind: 'intel', text: laterWolfMsg });

  const delta4 = table.getVisibleDelta('seat_4');
  const transcript4 = table.getPrivateTranscript('seat_4');
  assert.equal(JSON.stringify(delta4).includes(earlyWolfMsg), false, 'past event must not leak retroactively');
  assert.equal(JSON.stringify(transcript4).includes(earlyWolfMsg), false);
  assert.equal(JSON.stringify(delta4).includes(laterWolfMsg), true, 'future event after channel grant is visible');
});

test('explicit visibleTo scopes group/role intel at write time without pre-registering a channel', () => {
  const table = createMultiContextTable({ runId: 'match_3', seats: makeSeats() });
  table.pushEvent({
    round: 1, phase: 'night', channel: 'role:lovers', speaker: 'system', kind: 'intel',
    text: 'LOVERS_LINK_2_AND_3', visibleTo: ['seat_2', 'seat_3'],
  });

  assert.equal(table.getVisibleDelta('seat_2').length, 1);
  assert.equal(table.getVisibleDelta('seat_3').length, 1);
  assert.equal(table.getVisibleDelta('seat_4').length, 0);
  assert.equal(table.getVisibleDelta('seat_5').length, 0);
});

test('fail-closed security guards: cross-seat private channels, public thoughts, and forbidden author secret keys are rejected', () => {
  // Misconfigured seat requesting another seat's private channel.
  assert.throws(() => createMultiContextTable({
    runId: 'bad_1',
    seats: [
      { seatId: 'seat_1', isHuman: true, channels: ['public'] },
      { seatId: 'seat_2', isHuman: false, contextId: 'ai_1', channels: ['public', 'private:seat_1'] },
    ],
  }), /private:/);

  const table = createMultiContextTable({ runId: 'bad_2', seats: makeSeats() });

  // Thought cannot be pushed to public or group channel.
  assert.throws(() => table.pushEvent({
    round: 1, phase: 'night', channel: 'public', speaker: 'seat_5', kind: 'thought', text: 'oops',
  }), /thought/i);
  assert.throws(() => table.pushEvent({
    round: 1, phase: 'night', channel: 'wolves', speaker: 'seat_5', kind: 'thought', text: 'oops',
  }), /thought/i);

  // private:<owner> cannot include another seat in visibleTo.
  assert.throws(() => table.pushEvent({
    round: 1, phase: 'night', channel: 'private:seat_2', speaker: 'system', text: 'secret', visibleTo: ['seat_2', 'seat_4'],
  }), /private:seat_2/);

  // public channel cannot be narrowed with visibleTo (prevents scoped secrets from leaking into publicView).
  assert.throws(() => table.pushEvent({
    round: 1, phase: 'night', channel: 'public', speaker: 'system', text: 'scoped_secret', visibleTo: ['seat_2'],
  }), /public.*visibleTo/i);

  // Author anti-theft: buildVars rejects forbidden secret keys in extra.
  for (const key of ['systemPrompt', 'worldbook', 'lorebook', 'preset', 'cardDefinition', 'definition', 'regexes', 'displayRules']) {
    assert.throws(() => table.buildVars('seat_2', { [key]: 'LEAK' }), /forbidden/i, `must reject ${key}`);
  }

  // Extra cannot spoof reserved table keys.
  const vars = table.buildVars('seat_4', { delta: ['SPOOF'], seatId: 'seat_5', currentSpeaker: 'seat_4', spokenSummary: ['2號先發言'] });
  assert.equal(vars.seatId, 'seat_4');
  assert.deepEqual(vars.delta, []);
  assert.equal(vars.currentSpeaker, 'seat_4');
  assert.deepEqual(vars.spokenSummary, ['2號先發言']);
});

test('incremental delta and monotonic turn cursor protect retries and save tokens', () => {
  const table = createMultiContextTable({ runId: 'cur_1', seats: makeSeats() });
  const e1 = table.pushEvent({ round: 1, phase: 'dawn', channel: 'public', speaker: 'system', kind: 'intel', text: '平安夜' });
  const e2 = table.pushEvent({ round: 1, phase: 'speech', channel: 'public', speaker: 'seat_2', kind: 'speech', text: '我是預言家' });

  // Reading delta twice without advancing cursor yields same delta (retry-safe).
  assert.deepEqual(table.getVisibleDelta('seat_4').map((e) => e.seq), [e1.seq, e2.seq]);
  assert.deepEqual(table.getVisibleDelta('seat_4').map((e) => e.seq), [e1.seq, e2.seq]);

  const vars1 = table.buildVars('seat_4');
  assert.equal(vars1.cursor, 0);
  assert.equal(vars1.lastSeenSeq, e2.seq);

  table.recordTurnCursor('seat_4', vars1.lastSeenSeq, { source: 'model' });
  assert.deepEqual(table.getVisibleDelta('seat_4'), []);

  // Rewinding cursor is ignored (monotonic).
  assert.equal(table.recordTurnCursor('seat_4', 1, { source: 'model' }), e2.seq);

  const e3 = table.pushEvent({ round: 1, phase: 'speech', channel: 'public', speaker: 'seat_3', kind: 'speech', text: '我信 2 號' });
  assert.deepEqual(table.getVisibleDelta('seat_4').map((e) => e.seq), [e3.seq]);
});

test('eliminated seats stop receiving delta and cannot buildTurnStep, while transcript keeps history up to elimination', () => {
  const table = createMultiContextTable({ runId: 'elim_1', seats: makeSeats() });
  table.pushEvent({ round: 1, phase: 'night', channel: 'private:seat_2', speaker: 'system', kind: 'intel', text: '驗 5 號是狼', target: 'seat_5' });
  table.pushThought('seat_2', { round: 1, phase: 'night', text: '白天要跳預言家報查殺', target: 'seat_5' });
  table.pushEvent({ round: 1, phase: 'dawn', channel: 'public', speaker: 'system', kind: 'intel', text: '2 號昨夜倒牌' });

  assert.equal(table.eliminateSeat('seat_2'), true);
  assert.equal(table.eliminateSeat('seat_2'), false, 'second elimination is a no-op');

  // Post-elimination events must NOT reach seat_2 delta or transcript.
  table.pushEvent({ round: 1, phase: 'speech', channel: 'public', speaker: 'seat_3', kind: 'speech', text: 'POST_ELIM_SPEECH' });
  table.pushEvent({ round: 2, phase: 'night', channel: 'private:seat_2', speaker: 'system', kind: 'intel', text: 'POST_ELIM_PRIVATE' });

  assert.deepEqual(table.getVisibleDelta('seat_2'), []);
  assert.throws(() => table.buildTurnStep('seat_2', { step: 'speak' }), /eliminated/i);

  const transcript = table.getPrivateTranscript('seat_2');
  assert.equal(transcript.length, 3);
  assert.equal(JSON.stringify(transcript).includes('POST_ELIM'), false);
  assert.deepEqual(transcript.map((e) => [e.round, e.phase, e.kind, e.target]), [
    [1, 'night', 'intel', 'seat_5'],
    [1, 'night', 'thought', 'seat_5'],
    [1, 'dawn', 'intel', null],
  ]);
});

test('structured public votes per round and private vote reasons stay isolated', () => {
  const table = createMultiContextTable({ runId: 'vote_1', seats: makeSeats() });
  table.recordVote({ round: 1, voter: 'seat_1', target: 'seat_5', text: '投給 5 號' });
  table.recordVote({ round: 1, voter: 'seat_5', target: 'seat_2', text: '投給 2 號', privateReason: 'WOLF_VOTE_SECRET_REASON' });
  table.recordVote({ round: 1, voter: 'seat_4', target: null, text: '棄票' });
  table.recordVote({ round: 2, voter: 'seat_1', target: 'seat_6', text: '第二輪投 6 號' });

  const r1Votes = table.getVotes(1);
  assert.deepEqual(r1Votes.map((v) => [v.voter, v.target]), [
    ['seat_1', 'seat_5'],
    ['seat_5', 'seat_2'],
    ['seat_4', null],
  ]);
  assert.equal(table.getVotes(2).length, 1);
  assert.equal(table.getVotes().length, 4);

  // Private vote reason only in voter's transcript, zero bytes in seat_4.
  assert.equal(JSON.stringify(table.getVisibleDelta('seat_4')).includes('WOLF_VOTE_SECRET_REASON'), false);
  assert.equal(JSON.stringify(table.getPrivateTranscript('seat_5')).includes('WOLF_VOTE_SECRET_REASON'), true);
});

test('resetRun enforces a brand new runId and isolates new-game instanceKeys and history', () => {
  const table = createMultiContextTable({ runId: 'g1', seats: makeSeats() });
  const oldKey = table.getInstanceKey('seat_2');
  assert.equal(oldKey, makeInstanceKey('g1', 'seat_2'));
  assert.equal(table.getInstanceKey('seat_1'), null, 'human seat has no instanceKey');

  table.pushEvent({ round: 1, phase: 'speech', channel: 'public', speaker: 'seat_2', kind: 'speech', text: 'OLD_GAME_MEMORY' });

  // Reusing same runId is refused.
  assert.throws(() => table.resetRun('g1'), /runId/i);

  table.resetRun('g2');
  const newKey = table.getInstanceKey('seat_2');
  assert.notEqual(newKey, oldKey);
  assert.equal(newKey, makeInstanceKey('g2', 'seat_2'));
  assert.deepEqual(table.getVisibleDelta('seat_2'), []);
  assert.deepEqual(table.getPrivateTranscript('seat_2'), []);
});

test('branchRun keeps the table history, rotates every AI instanceKey and re-sends what each seat can see', () => {
  const table = createMultiContextTable({ runId: 'g1', seats: makeSeats() });
  const oldKey = table.getInstanceKey('seat_2');
  table.pushEvent({ round: 1, phase: 'speech', channel: 'public', speaker: 'seat_2', kind: 'speech', text: 'DAY_ONE' });
  table.recordTurnCursor('seat_2', table.getVisibleDelta('seat_2').at(-1).seq, { source: 'model' });
  assert.deepEqual(table.getVisibleDelta('seat_2'), [], 'seat_2 already saw day one in its old instance');
  assert.throws(() => table.branchRun('g1'), /runId/i);
  table.branchRun('g1b');
  assert.equal(table.getRunId(), 'g1b');
  assert.equal(table.getInstanceKey('seat_2'), makeInstanceKey('g1b', 'seat_2'));
  assert.notEqual(table.getInstanceKey('seat_2'), oldKey);
  assert.equal(table.getInstanceKey('seat_1'), null, 'human seat still has no instanceKey');
  assert.equal(table.getCursor('seat_2'), 0);
  assert.deepEqual(table.getVisibleDelta('seat_2').map((event) => event.text), ['DAY_ONE'], 'the new instance hears day one again');
});

test('pure JSON TableState works directly inside draft mutations and snapshot/restore roundtrip', () => {
  const state = createTableState({ runId: 'draft_1', seats: makeSeats() });
  assert.equal(state.version, TABLE_STATE_VERSION);
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state, 'state must be plain JSON');

  // Mutate draft directly via attachTable (simulating game-core command apply(draft)).
  const draft = structuredClone(state);
  const attached = attachTable(draft);
  attached.pushEvent({ round: 1, phase: 'night', channel: 'wolves', speaker: 'seat_5', kind: 'intel', text: '刀 4 號', target: 'seat_4' });
  attached.recordTurnCursor('seat_5', 1, { source: 'model' });

  // Original state untouched; draft holds updated plain JSON.
  assert.equal(state.events.length, 0);
  assert.equal(draft.events.length, 1);
  assert.equal(draft.cursors.seat_5, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(draft)), draft);

  // Restore into a fresh table instance preserves everything including frozen audiences.
  const restored = restoreMultiContextTable(draft);
  assert.deepEqual(restored.snapshot(), draft);
  assert.deepEqual(restored.getVisibleDelta('seat_5'), []);
  assert.equal(restored.getVisibleDelta('seat_6').length, 1);
  assert.equal(restored.getVisibleDelta('seat_4').length, 0);
});

test('size bounds truncate text/thoughts safely (preserving surrogate pairs) and evict oldest events FIFO', () => {
  const table = createMultiContextTable({
    runId: 'cap_1',
    seats: makeSeats(),
    limits: { maxEvents: 3, maxTextChars: 10, maxThoughtChars: 8, maxMetaBytes: 64 },
  });

  // Emoji surrogate pair boundary check.
  const e1 = table.pushEvent({ round: 1, phase: 'speech', channel: 'public', speaker: 'seat_2', text: '12345678🌙後面的字' });
  assert.ok(e1.text.length <= 10);
  assert.equal(e1.text.endsWith('…'), true);
  assert.equal(e1.text.includes('\uD83C'), false, 'must not leave lone high surrogate');

  const th = table.pushThought('seat_2', { round: 1, phase: 'night', text: 'ABCDEFGHIJKLMN' });
  assert.ok(th.text.length <= 8);
  assert.equal(th.text.endsWith('…'), true);

  table.pushEvent({ round: 1, phase: 'speech', channel: 'public', speaker: 'seat_3', text: '第三筆' });
  const e4 = table.pushEvent({ round: 1, phase: 'speech', channel: 'public', speaker: 'seat_4', text: '第四筆' });

  // maxEvents=3 keeps seq 2, 3, 4; seq continues monotonically.
  const snap = table.snapshot();
  assert.equal(snap.events.length, 3);
  assert.deepEqual(snap.events.map((e) => e.seq), [2, 3, 4]);
  assert.equal(e4.seq, 4);

  // Oversized action.meta is rejected.
  assert.throws(() => table.pushEvent({
    round: 1, phase: 'night', channel: 'public', speaker: 'system', text: 'x',
    action: { kind: 'info', meta: { blob: 'a'.repeat(100) } },
  }), /meta/i);
});

test('buildTurnStep aligns with game-turn-ux and seatsFromRoster aligns with ai-player-roster', () => {
  const rosterState = {
    spectating: false,
    seats: [
      { seatId: 'seat_1', kind: 'human', contextId: null, name: '你', modelId: null, modelName: null, personaId: null, error: null },
      { seatId: 'seat_2', kind: 'bot', contextId: 'bot_1', name: 'AI 1', modelId: 'm-a', modelName: 'Model A', personaId: 'p1', error: null },
      { seatId: 'seat_3', kind: 'empty', contextId: null, name: '', modelId: null, modelName: null, personaId: null, error: null },
    ],
  };
  const seats = seatsFromRoster(rosterState, {
    runId: 'r1',
    channelsForSeat: (s) => (s.kind === 'bot' ? ['public', `private:${s.seatId}`] : ['public']),
  });
  assert.equal(seats.length, 2);
  assert.equal(seats[0].isHuman, true);
  assert.equal(seats[1].contextId, 'bot_1');
  assert.equal(seats[1].label, 'AI 1');

  const table = createMultiContextTable({ runId: 'r1', seats });
  const stepCall = table.buildTurnStep('seat_2', { step: 'night_ai_1', input: { round: 1 } });
  assert.deepEqual(stepCall, {
    step: 'night_ai_1',
    input: { round: 1 },
    instance: makeInstanceKey('r1', 'seat_2'),
    actorLabel: 'AI 1',
  });
  assert.throws(() => table.buildTurnStep('seat_1', { step: 'night_1' }), /human/i);
});

test('assertContextConfig and defineTableStep enforce history:append and replay:none', () => {
  assert.doesNotThrow(() => assertContextConfig({ id: 'ai_1', history: 'append' }, { replay: 'none' }));
  assert.throws(() => assertContextConfig({ id: 'ai_1', history: 'none' }), /history.*append/i);
  assert.throws(() => assertContextConfig({ id: 'ai_1', history: 'append' }, { replay: 'commands' }), /replay.*none/i);

  const stepDef = defineTableStep({
    seatId: 'seat_2',
    context: 'ai_1',
    tool: 'night_action',
    purpose: 'seer_night',
    extraVars: (state) => ({ round: state.round }),
    fallback: (_state, _input, { validateSeatTarget }) => {
      const picked = validateSeatTarget(null, ['seat_3', 'seat_4'], { fallback: 'first' });
      return { name: 'apply_night', args: { seatId: 'seat_2', target: picked.target } };
    },
  });

  assert.equal(stepDef.channel, 'context');
  assert.equal(stepDef.context, 'ai_1');
  assert.equal(stepDef.tool, 'night_action');
  assert.equal(stepDef.replay, 'none');

  const gameState = { round: 1, table: createTableState({ runId: 's1', seats: makeSeats() }) };
  const vars = stepDef.vars(gameState, {});
  assert.equal(vars.seatId, 'seat_2');
  assert.equal(vars.round, 1);
  assert.deepEqual(stepDef.fallback(gameState, {}), { name: 'apply_night', args: { seatId: 'seat_2', target: 'seat_3' } });
});

test('eliminated seats cannot pushThought or recordVote and tampered snapshots are rejected', () => {
  const table = createMultiContextTable({ runId: 'guard_1', seats: makeSeats() });
  table.eliminateSeat('seat_2');
  assert.throws(() => table.pushThought('seat_2', { round: 1, phase: 'night', text: 'ghost' }), /eliminated/i);
  assert.throws(() => table.recordVote({ round: 1, voter: 'seat_2', target: 'seat_5' }), /eliminated/i);

  // Tampered snapshot trying to put seat_4 into private:seat_2 audience must be rejected.
  const snap = table.snapshot();
  snap.events.push({
    seq: 99, round: 1, phase: 'night', channel: 'private:seat_2', speaker: 'system',
    kind: 'intel', text: 'tampered', target: null, audience: ['seat_2', 'seat_4'],
  });
  assert.throws(() => restoreMultiContextTable(snap), /private:seat_2/);
});

test('table.validateSeatTarget uses live table seats and defineTableStep supports dynamic seatId', () => {
  const table = createMultiContextTable({ runId: 'dyn_1', seats: makeSeats() });
  table.eliminateSeat('seat_3');
  const res = table.validateSeatTarget('seat_2', 'seat_3', ['seat_2', 'seat_3', 'seat_4'], { excludeSelf: true });
  assert.equal(res.ok, true);
  assert.equal(res.target, 'seat_4');
  assert.equal(res.usedFallback, true);
  assert.equal(res.reason, 'eliminated');

  const dynStep = defineTableStep({
    seatId: (_state, input) => input.seatId,
    context: 'ai_1',
    purpose: 'dynamic_speak',
    fallback: (_state, _input, { seatId }) => ({ name: 'noop', args: { seatId } }),
  });
  const gameState = { table: table.snapshot() };
  assert.equal(dynStep.vars(gameState, { seatId: 'seat_4' }).seatId, 'seat_4');
  assert.deepEqual(dynStep.fallback(gameState, { seatId: 'seat_4' }), { name: 'noop', args: { seatId: 'seat_4' } });
});

test('static invariants: zero network/DOM/nondeterminism in src/dist and zero billing/free wording in manifest', () => {
  const compDir = new URL('../', import.meta.url);
  const srcDir = new URL('../src/', import.meta.url);
  const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const forbiddenCode = [/\bfetch\s*\(/, /\bXMLHttpRequest\b/, /\bWebSocket\b/, /https?:\/\//, /\bDate\.now\b/, /\bMath\.random\b/, /\bdocument\b/, /\bwindow\b/];
  for (const name of readdirSync(srcDir)) {
    if (!name.endsWith('.mjs')) continue;
    const code = stripComments(readFileSync(new URL(name, srcDir), 'utf8'));
    for (const forbidden of forbiddenCode) {
      assert.doesNotMatch(code, forbidden, `${name} must not match ${forbidden}`);
    }
  }
  const distCode = readFileSync(new URL('dist/index.mjs', compDir), 'utf8');
  for (const forbidden of forbiddenCode) {
    assert.doesNotMatch(distCode, forbidden, `dist/index.mjs must not match ${forbidden}`);
  }
  const manifest = JSON.parse(readFileSync(new URL('component.json', compDir), 'utf8'));
  const copyBlob = JSON.stringify({ title: manifest.title, summary: manifest.summary });
  const readmeFiles = ['README.md', 'README.zh-Hant.md', 'README.zh-Hans.md', 'README.ja.md', 'README.ko.md'];
  const forbiddenCopy = ['expectedCharge', 'maxCharge', '預估', '最多扣', '免費', '不扣積分', '预估', '免费', '不扣积分', '見積', '無料', '예상', '무료'];
  for (const word of forbiddenCopy) {
    assert.equal(copyBlob.includes(word), false, `manifest must not contain "${word}"`);
  }
  for (const file of readmeFiles) {
    const body = readFileSync(new URL(file, compDir), 'utf8');
    assert.ok(Buffer.byteLength(body, 'utf8') <= 64 * 1024, `${file} within 64 KiB`);
    for (const word of forbiddenCopy) {
      assert.equal(body.includes(word), false, `${file} must not contain "${word}"`);
    }
  }
});

test('long runId+seatId instanceKeys (>64 chars) and unsafe prototype keys are handled safely', () => {
  const longRun = 'r'.repeat(40);
  const longSeat = 's'.repeat(40);
  const seats = seatsFromRoster({
    spectating: false,
    seats: [{ seatId: longSeat, kind: 'bot', contextId: 'ai_1', name: 'Bot' }],
  }, { runId: longRun });
  const table = createMultiContextTable({ runId: longRun, seats });
  assert.equal(table.getInstanceKey(longSeat), makeInstanceKey(longRun, longSeat));
  assert.match(table.getInstanceKey(longSeat), /^[A-Za-z0-9_-]{1,64}$/);

  const protoPayload = JSON.parse('{"__proto__":{"polluted":true}}');
  assert.throws(() => table.buildVars(longSeat, protoPayload), /unsafe key/i);
  assert.throws(() => table.pushEvent({
    round: 1, phase: 'night', channel: 'public', speaker: 'system', text: 'x',
    action: { kind: 'info', meta: protoPayload },
  }), /unsafe key/i);
});

test('activeSeat turn binding prevents model impersonation and fallback never advances cursor', () => {
  const table = createMultiContextTable({ runId: 'bind_1', seats: makeSeats() });
  table.pushEvent({ round: 1, phase: 'night', channel: 'public', speaker: 'system', kind: 'intel', text: '第 1 夜' });
  table.pushEvent({ round: 1, phase: 'night', channel: 'wolves', speaker: 'system', kind: 'intel', text: 'WOLF_ONLY' });

  // Without beginSeatTurn, requireActiveSeat throws.
  assert.throws(() => table.requireActiveSeat(), /active/i);

  // Human and eliminated seats cannot begin a turn.
  assert.throws(() => table.beginSeatTurn('seat_1'), /human/i);
  table.eliminateSeat('seat_3');
  assert.throws(() => table.beginSeatTurn('seat_3'), /eliminated/i);

  // Fallback ending a turn must NOT advance cursor.
  table.beginSeatTurn('seat_4');
  assert.equal(table.requireActiveSeat(), 'seat_4');
  table.endSeatTurn({ advanceCursor: false });
  assert.equal(table.getActiveSeat(), null);
  assert.equal(table.getCursor('seat_4'), 0, 'fallback must leave cursor unchanged');
  assert.equal(table.getVisibleDelta('seat_4').length, 1, 'retry sees the same delta');

  // recordTurnCursor requires explicit options.source, ignores non-model sources, and clamps to visible ceiling.
  assert.throws(() => table.recordTurnCursor('seat_4', 1), /source/i);
  assert.equal(table.recordTurnCursor('seat_4', 2, { source: 'system' }), 0, 'non-model source does not advance');
  assert.equal(table.recordTurnCursor('seat_4', 2, { source: 'model' }), 1, 'cursor clamped to highest event visible to seat_4');

  // Model commit advances only activeSeat cursor to its visible ceiling.
  table.beginSeatTurn('seat_5');
  table.endSeatTurn({ advanceCursor: true });
  assert.equal(table.getCursor('seat_5'), 2);
  assert.equal(table.getCursor('seat_4'), 1, 'other seat cursor untouched');
});

test('publicView and redactTableState strip all private/group events, channels, and context identifiers', () => {
  const table = createMultiContextTable({ runId: 'pub_1', seats: makeSeats() });
  table.pushEvent({ round: 1, phase: 'night', channel: 'public', speaker: 'system', kind: 'intel', text: 'PUBLIC_LINE' });
  table.pushEvent({ round: 1, phase: 'night', channel: 'wolves', speaker: 'seat_5', kind: 'intel', text: 'WOLF_LINE', target: 'seat_4' });
  table.pushEvent({ round: 1, phase: 'night', channel: 'private:seat_2', speaker: 'system', kind: 'intel', text: 'SEER_LINE', target: 'seat_5' });
  table.pushThought('seat_5', { round: 1, phase: 'night', text: 'THOUGHT_LINE', target: 'seat_4' });
  table.recordVote({ round: 1, voter: 'seat_1', target: 'seat_5', text: 'VOTE_PUBLIC', privateReason: 'VOTE_SECRET' });

  const view = table.publicView();
  const redacted = redactTableState(table.snapshot());
  assert.deepEqual(view, redacted);

  const dump = JSON.stringify(view);
  assert.equal(dump.includes('PUBLIC_LINE'), true);
  assert.equal(dump.includes('VOTE_PUBLIC'), true);
  for (const secret of ['WOLF_LINE', 'SEER_LINE', 'THOUGHT_LINE', 'VOTE_SECRET', 'wolves', 'private:seat_2', 'ai_1']) {
    assert.equal(dump.includes(secret), false, `publicView must not leak ${secret}`);
  }
  assert.equal(view.votes.length, 1);
  assert.equal(view.votes[0].voter, 'seat_1');
  assert.equal(view.votes[0].target, 'seat_5');
});

test('deriveRunId is deterministic per seed+matchNo and collision-free instanceKey matches server regex', () => {
  const r1 = deriveRunId('seed-alpha', 1);
  const r1Again = deriveRunId('seed-alpha', 1);
  const r2 = deriveRunId('seed-beta', 1);
  const r1Match2 = deriveRunId('seed-alpha', 2);
  assert.equal(r1, r1Again);
  assert.notEqual(r1, r2);
  assert.notEqual(r1, r1Match2);

  // Underscore boundary collision check: ('a_b', 'c') !== ('a', 'b_c')
  const k1 = makeInstanceKey('a_b', 'c');
  const k2 = makeInstanceKey('a', 'b_c');
  assert.notEqual(k1, k2);

  // Every generated instanceKey must satisfy server contextKey regex ^[A-Za-z0-9_-]{1,64}$.
  const serverRe = /^[A-Za-z0-9_-]{1,64}$/;
  for (const key of [k1, k2, makeInstanceKey(r1, 'seat_2'), makeInstanceKey('r'.repeat(40), 's'.repeat(40))]) {
    assert.match(key, serverRe, `instanceKey "${key}" must match server regex`);
  }
});

test('byte budget enforces <= maxStateBytes on heavy CJK logs and sets deltaTruncated gap marker', () => {
  const table = createMultiContextTable({ runId: 'cjk_1', seats: makeSeats() });
  const cjk240 = '狼'.repeat(240);
  for (let i = 0; i < 160; i += 1) {
    table.pushEvent({ round: 1, phase: 'speech', channel: 'public', speaker: 'seat_2', text: cjk240 });
  }
  const bytes = Buffer.byteLength(JSON.stringify(table.snapshot()), 'utf8');
  assert.ok(bytes <= DEFAULT_LIMITS.maxStateBytes, `state bytes (${bytes}) must stay within maxStateBytes (${DEFAULT_LIMITS.maxStateBytes})`);
  assert.ok(table.getEvictedThroughSeq() > 0, 'evictedThroughSeq must record dropped events');

  const vars = table.buildVars('seat_4');
  assert.equal(vars.deltaTruncated, true);
  assert.equal(vars.evictedThroughSeq, table.getEvictedThroughSeq());
});

test('length limits and seat checks reject oversized phase/kind/action.kind/label and invalid target', () => {
  const table = createMultiContextTable({ runId: 'len_1', seats: makeSeats() });
  assert.throws(() => table.pushEvent({ round: 1, phase: 'p'.repeat(49), channel: 'public', speaker: 'system', text: 'x' }), /phase/i);
  assert.throws(() => table.pushEvent({ round: 1, phase: 'night', kind: 'k'.repeat(49), channel: 'public', speaker: 'system', text: 'x' }), /kind/i);
  assert.throws(() => table.pushEvent({ round: 1, phase: 'night', channel: 'public', speaker: 'system', text: 'x', target: 'unknown_seat' }), /target/i);
  assert.throws(() => table.pushEvent({
    round: 1, phase: 'night', channel: 'public', speaker: 'system', text: 'x',
    action: { kind: 'a'.repeat(49) },
  }), /action\.kind/i);
  assert.throws(() => table.pushEvent({
    round: 1, phase: 'night', channel: 'public', speaker: 'system', text: 'x',
    action: { kind: 'check', target: 'not_a_seat' },
  }), /action\.target/i);
  assert.throws(() => createMultiContextTable({
    runId: 'len_2',
    seats: [{ seatId: 'seat_1', isHuman: true, channels: ['public'], label: 'x'.repeat(65) }],
  }), /label/i);
});

test('assertAllStepsIsolated rejects any non-table step that leaves default replay commands enabled', () => {
  assert.doesNotThrow(() => assertAllStepsIsolated({
    s1: { channel: 'context', context: 'ai_1', replay: 'none' },
    s2: { channel: 'context', context: 'narrator', replay: 'none' },
  }));
  assert.throws(() => assertAllStepsIsolated({
    s1: { channel: 'context', context: 'ai_1', replay: 'none' },
    narrator: { channel: 'context', context: 'narrator' }, // default replay: 'commands'
  }), /narrator.*replay/i);
});

test('self-elimination during an active turn lets endSeatTurn close quietly without falling back', () => {
  const table = createMultiContextTable({ runId: 'self_elim_1', seats: makeSeats() });
  table.pushEvent({ round: 1, phase: 'night', channel: 'public', speaker: 'system', text: '第 1 夜' });
  table.beginSeatTurn('seat_5');
  assert.equal(table.requireActiveSeat(), 'seat_5');
  assert.equal(table.eliminateSeat('seat_5'), true);

  // endSeatTurn must NOT throw when the active seat eliminated itself during its command.
  const done = table.endSeatTurn({ advanceCursor: true });
  assert.equal(done.seatId, 'seat_5');
  assert.equal(done.eliminated, true);
  assert.equal(table.getActiveSeat(), null);
  assert.throws(() => table.beginSeatTurn('seat_5'), /eliminated/i);
});

test('missing beginSeatTurn throws clearly in vars, degrades safely in fallback, and multi-step explicit seatId works', () => {
  const table = createMultiContextTable({ runId: 'multi_1', seats: makeSeats() });
  const gameState = { table: table.snapshot() };

  // Step without explicit seatId relies on activeSeat: vars throws clearly, fallback never throws.
  const activeStep = defineTableStep({
    context: 'ai_4',
    purpose: 'active_only',
    fallback: (_state, _input, { seatId }) => ({ name: 'safe_fallback', args: { seatId } }),
  });
  assert.throws(() => activeStep.vars(gameState, {}), /beginSeatTurn.*explicit seatId/i);
  assert.deepEqual(activeStep.fallback(gameState, {}), { name: 'safe_fallback', args: { seatId: null } });

  // endSeatTurn({ advanceCursor: false }) degrades quietly when no activeSeat was bound.
  const skipped = table.endSeatTurn({ advanceCursor: false });
  assert.deepEqual(skipped, { seatId: null, cursor: 0, skipped: true });

  // Explicit seatId per step works for multi-step plans without activeSeat.
  const stepA = defineTableStep({ seatId: 'seat_5', context: 'ai_4', purpose: 'a', fallback: () => ({ name: 'fa', args: {} }) });
  const stepB = defineTableStep({ seatId: 'seat_4', context: 'ai_3', purpose: 'b', fallback: () => ({ name: 'fb', args: {} }) });
  assert.equal(stepA.vars(gameState, {}).seatId, 'seat_5');
  assert.equal(stepB.vars(gameState, {}).seatId, 'seat_4');
});

test('AGENTS.md and five-language READMEs default to safe patterns (no args.seatId or hardcoded run_1)', () => {
  const compDir = new URL('../', import.meta.url);
  for (const file of ['AGENTS.md', 'README.md', 'README.zh-Hant.md', 'README.zh-Hans.md', 'README.ja.md', 'README.ko.md']) {
    const body = readFileSync(new URL(file, compDir), 'utf8');
    assert.equal(body.includes('args.seatId'), false, `${file} must not use args.seatId`);
    assert.equal(body.includes("'run_1'"), false, `${file} must not hardcode 'run_1'`);
    assert.equal(body.includes('requireActiveSeat'), true, `${file} must show requireActiveSeat`);
    assert.equal(body.includes('deriveRunId'), true, `${file} must show deriveRunId`);
    assert.equal(body.includes('publicView'), true, `${file} must show publicView`);
  }
});

test("defineTableStep passes the step's repairHint on to game-core", () => {
  const repairHint = () => 'Call move with kind "vote".';
  const step = defineTableStep({ seatId: 'p1', context: 'seat', tool: 'move', purpose: 'act', repairHint });
  assert.equal(step.repairHint, repairHint);
  assert.equal('repairHint' in defineTableStep({ seatId: 'p1', context: 'seat', tool: 'move', purpose: 'act' }), false);
  assert.throws(() => defineTableStep({ seatId: 'p1', context: 'seat', tool: 'move', purpose: 'act', repairHint: 'text' }), /repairHint must be a function/);
});
