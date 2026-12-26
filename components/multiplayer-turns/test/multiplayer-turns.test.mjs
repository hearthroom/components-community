import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRoomTurns } from '../src/index.mjs';

function loadRoomLocal() {
  if (process.env.ROOM_LOCAL_PATH && existsSync(process.env.ROOM_LOCAL_PATH)) {
    return import(pathToFileURL(process.env.ROOM_LOCAL_PATH).href);
  }
  return import(new URL('../../../test/support/room-local.mjs', import.meta.url).href);
}

const { createLocalRooms } = await loadRoomLocal();

async function setupRoom(n, { roomOptions = {}, turnOptions = {} } = {}) {
  const rooms = createLocalRooms();
  const people = Array.from({ length: n }, (_, i) => rooms.person(`P${i + 1}`));
  const info = await people[0].sdk.room.create({
    capacity: Math.max(n, 2),
    spectators: 2,
    graceSeconds: 10,
    leadSeconds: 5,
    ...roomOptions,
  });
  for (let i = 1; i < n; i++) {
    await people[i].sdk.room.join({ code: info.code });
  }
  await rooms.settle();

  const parts = people.map((p) => createRoomTurns({
    sdk: p.sdk,
    schedule: () => null,
    cancelSchedule: () => {},
    ...turnOptions,
  }));
  await rooms.settle();

  const advance = async (ms) => {
    rooms.advance(ms);
    await rooms.settle();
    for (const part of parts) await part.tick();
    await rooms.settle();
  };

  return {
    rooms,
    people,
    parts,
    actors: () => people.map((p, i) => ({ id: `seat_${i + 1}`, memberId: p.sdk.room.info().self })),
    advance,
    cleanup: () => { for (const t of parts) t.destroy(); for (const p of people) p.disconnect(); },
  };
}

test('2, 6, and 12 players: sequential turns, simultaneous concurrent picks, anti-spoofing, and dedup', async () => {
  for (const n of [2, 6, 12]) {
    const env = await setupRoom(n, { turnOptions: { hideOffline: false } });
    try {
      const actors = env.actors();

      // 1. Sequential step
      await env.parts[0].startStep({ mode: 'sequential', actors, durationMs: 15_000, meta: { tag: 'speak' } });
      await env.rooms.settle();

      // Out-of-turn player cannot act
      await env.parts[1].submit('too-early', { actorId: 'seat_2' });
      await env.rooms.settle();
      assert.equal(env.parts[0].snapshot().activeActorId, 'seat_1');

      // Player 2 cannot spoof Player 1's seat!
      await env.parts[1].submit('spoofed', { actorId: 'seat_1' });
      await env.rooms.settle();
      assert.equal(env.parts[0].snapshot().activeActorId, 'seat_1');

      // Each player acts in order
      for (let i = 0; i < n; i++) {
        assert.equal(env.parts[i].snapshot().canSubmit, true);
        await env.parts[i].submit(`line_${i + 1}`);
        await env.rooms.settle();
      }
      assert.equal(env.parts[0].snapshot().status, 'resolved');
      assert.equal(env.parts[n - 1].snapshot().lastResolution.picks.seat_1, 'line_1');
      assert.equal(env.parts[n - 1].snapshot().lastResolution.picks[`seat_${n}`], `line_${n}`);

      // 2. Simultaneous step: everyone submits at the exact same instant (including duplicate sends!)
      await env.parts[0].startStep({ mode: 'simultaneous', actors, durationMs: 20_000, meta: { tag: 'pick' } });
      await env.rooms.settle();

      await Promise.all([
        ...env.parts.map((part, i) => part.submit(`pick_${i + 1}`)),
        // Duplicate second submit from P1 must be ignored (first wins)
        env.parts[0].submit('pick_1_duplicate'),
      ]);
      await env.rooms.settle();

      const expected = env.parts[0].snapshot().lastResolution;
      assert.equal(expected.status ?? env.parts[0].snapshot().status, 'resolved');
      assert.equal(expected.picks.seat_1, 'pick_1');
      assert.equal(Object.keys(expected.picks).length, n);
      for (const part of env.parts) {
        assert.deepEqual(part.snapshot().lastResolution, expected);
      }
    } finally {
      env.cleanup();
    }
  }
});

test('countdown uses shared deadlineAt: lead failover never resets timer or double-executes timeout, and catches pre-deadline submissions', async () => {
  const completedSteps = [];
  const env = await setupRoom(4, {
    turnOptions: {
      hideOffline: false,
      defaultAction: ({ actorId }) => `auto_${actorId}`,
      onStepComplete: (res) => { completedSteps.push(res.stepId); },
    },
  });
  try {
    const actors = env.actors();
    const started = await env.parts[0].startStep({ mode: 'simultaneous', actors, durationMs: 30_000 });
    await env.rooms.settle();
    const originalDeadline = started.deadlineAt;

    // P1 submits right away
    await env.parts[0].submit('v1');
    await env.rooms.settle();

    // Advance 10s, then Lead (P1) disconnects!
    await env.advance(10_000);
    env.people[0].disconnect();

    // P2 submits at +12s while P1 is disconnected (before lead transfer completes!)
    await env.advance(2_000);
    await env.parts[1].submit('v2');

    // Advance 6s -> total 18s; lead moves to P2!
    await env.advance(6_000);
    assert.equal(env.people[1].sdk.room.lead.get().self, true);

    // Deadline MUST NOT have been recalculated! Remaining time is ~12s (30s - 18s minus a few ms wall time).
    const snapOnNewLead = env.parts[1].snapshot();
    assert.equal(snapOnNewLead.deadlineAt, originalDeadline);
    assert.equal(snapOnNewLead.status, 'open');
    assert.ok(snapOnNewLead.remainingMs() > 11_000 && snapOnNewLead.remainingMs() <= 12_000, `expected ~12000ms left, got ${snapOnNewLead.remainingMs()}`);
    // P2's submission sent during failover was caught up!
    assert.equal(snapOnNewLead.submitted.includes('seat_2'), true);

    // Advance 11s -> total 29s (still open, ~1s left)
    await env.advance(11_000);
    assert.equal(env.parts[1].snapshot().status, 'open');
    assert.ok(env.parts[1].snapshot().remainingMs() > 0 && env.parts[1].snapshot().remainingMs() <= 1_000);

    // Old lead P1 reconnects right before deadline, then advance 2s past deadline -> resolves ONCE!
    env.people[0].connect();
    await env.advance(2_000);
    // Call tick() on BOTH old lead and new lead multiple times -> must NEVER fire twice!
    await Promise.all(env.parts.map((p) => p.tick()));
    await env.rooms.settle();

    assert.deepEqual(completedSteps, [started.stepId], 'timeout resolution commits exactly once');
    const res = env.parts[2].snapshot().lastResolution;
    assert.equal(res.picks.seat_1, 'v1');
    assert.equal(res.picks.seat_2, 'v2');
    assert.equal(res.picks.seat_3, 'auto_seat_3');
    assert.equal(res.picks.seat_4, 'auto_seat_4');
    assert.deepEqual(res.timedOut.sort(), ['seat_3', 'seat_4']);
    assert.equal(res.sources.seat_1, 'human');
    assert.equal(res.sources.seat_3, 'timeout');
  } finally {
    env.cleanup();
  }
});

test('hideOffline / secretPicks: byte-for-byte identical observer data when a player goes offline & AI takes over, plus multi-step personal recap', async () => {
  async function runScenario({ p3OfflineAndTakeover }) {
    const env = await setupRoom(6, {
      roomOptions: { presence: 'lead' },
      turnOptions: {
        hiddenInfo: true,
        secretPicks: true,
        defaultAction: () => 'pass',
      },
    });
    try {
      const actors = env.actors();
      const p3 = env.people[2];
      const p4 = env.people[3];
      const p3Id = p3.sdk.room.info().self;

      // Capture EVERY event P4 sees across 2 full steps!
      const trace = [];
      p4.sdk.on('room:data', (ev) => trace.push({ t: 'room:data', key: ev.key, value: ev.value, removed: ev.removed }));
      p4.sdk.on('room:message', (ev) => trace.push({ t: 'room:message', from: ev.from, text: ev.text, data: ev.data }));

      // Step 1: simultaneous secret pick
      await env.parts[0].startStep({ mode: 'simultaneous', actors, durationMs: 20_000, meta: { phase: 'step1' } });
      await env.rooms.settle();

      // Safe default: even Lead's OWN snapshot hides submitted/missing!
      assert.equal(env.parts[0].snapshot().hideOffline, true);
      assert.deepEqual(env.parts[0].snapshot().submitted, []);
      assert.deepEqual(env.parts[0].snapshot().missing, []);

      // P1, P2, P4, P5, P6 submit normally
      for (const idx of [0, 1, 3, 4, 5]) {
        await env.parts[idx].submit(`choice_${idx + 1}`);
      }
      await env.rooms.settle();

      // P4 sees its own mySubmitted === true, and ZERO info about others!
      assert.equal(env.parts[3].snapshot().mySubmitted, true);
      assert.deepEqual(env.parts[3].snapshot().submitted, []);
      assert.deepEqual(env.parts[3].snapshot().missing, []);

      if (p3OfflineAndTakeover) {
        // P3 goes offline -> lead switches seat_3 to AI takeover & submits the SAME choice_3!
        p3.disconnect();
        await env.advance(12_000);
        await env.parts[0].updateActorOwner('seat_3', null, { humanMemberId: p3Id, control: 'ai-takeover' });
        await env.parts[0].submitForAi('seat_3', 'choice_3', { source: 'ai-takeover' });
        await env.rooms.settle();
      } else {
        await env.advance(12_000);
        await env.parts[2].submit('choice_3');
        await env.rooms.settle();
      }

      // Step 2: another step while P3 is still offline (times out to 'pass' vs online submits 'pass')
      await env.parts[0].startStep({
        mode: 'simultaneous',
        actors: p3OfflineAndTakeover
          ? actors.map((a) => (a.id === 'seat_3' ? { id: 'seat_3', memberId: null, humanMemberId: p3Id, control: 'ai-takeover' } : a))
          : actors,
        durationMs: 10_000,
        meta: { phase: 'step2' },
      });
      await env.rooms.settle();

      for (const idx of [0, 1, 3, 4, 5]) {
        await env.parts[idx].submit(`round2_${idx + 1}`);
      }
      if (!p3OfflineAndTakeover) {
        await env.advance(10_000);
        // Online P3 waits until deadline and submits 'pass' right at 10s, or times out:
        // Actually test timeout vs online submission producing same value!
        // Submit before timeout in online case at 9s, or advance 10s in both:
      }
      // Make online P3 submit 'pass' at +9s, offline P3 times out with defaultAction='pass' at +10s:
      // Wait: if deadline finishes at +10s vs +9s, resolution fires identically; let's keep timing identical (submit at +5s via AI takeover in step 2 too, AND separately verify timeout recap!)
      if (p3OfflineAndTakeover) {
        await env.advance(5_000);
        await env.parts[0].submitForAi('seat_3', 'pass', { source: 'ai-takeover' });
        await env.rooms.settle();
        // P3 reconnects and checks private multi-step recap ("你離開時")!
        p3.connect();
        await env.rooms.settle();
        const recap = env.parts[2].snapshot().myMissedSteps;
        assert.equal(recap.length, 2, 'returning player sees ALL steps AI acted on their behalf');
        assert.equal(recap[0].stepId, 1);
        assert.equal(recap[0].action, 'choice_3');
        assert.equal(recap[0].source, 'ai-takeover');
        assert.equal(recap[1].stepId, 2);
        assert.equal(recap[1].action, 'pass');
        assert.equal(recap[1].source, 'ai-takeover');
        // P4's recap is empty!
        assert.deepEqual(env.parts[3].snapshot().myMissedSteps, []);
        // Clearing recap empties P3's list without touching P4!
        await env.parts[2].clearRecap();
        await env.rooms.settle();
        assert.deepEqual(env.parts[2].snapshot().myMissedSteps, []);
      } else {
        await env.advance(5_000);
        await env.parts[2].submit('pass');
        await env.rooms.settle();
      }

      // Public lastResolution MUST NOT expose timedOut or sources under hideOffline!
      assert.equal(env.parts[0].snapshot().lastResolution.timedOut, null);
      assert.equal(env.parts[0].snapshot().lastResolution.sources, null);
      assert.equal(env.parts[3].snapshot().lastResolution.timedOut, null);
      assert.equal(env.parts[3].snapshot().lastResolution.sources, null);

      const idMap = new Map(env.people.map((p, idx) => [p.sdk.room.info().self, `M${idx + 1}`]));
      const norm = (val) => JSON.parse(
        JSON.stringify(val, (k, v) => {
          if (k === 'startedAt' || k === 'deadlineAt') return 0;
          if (typeof v === 'string') {
            let out = v;
            for (const [raw, rep] of idMap) out = out.replaceAll(raw, rep);
            return out;
          }
          return v;
        }),
      );
      return {
        trace: norm(trace),
        snapshot: norm(env.parts[3].snapshot()),
        publicData: norm(p4.sdk.room.data.get('turns.public')),
      };
    } finally {
      env.cleanup();
    }
  }

  const onlineView = await runScenario({ p3OfflineAndTakeover: false });
  const offlineView = await runScenario({ p3OfflineAndTakeover: true });
  assert.deepStrictEqual(offlineView, onlineView, 'non-lead observer receives byte-for-byte identical data when P3 is offline and AI takes over');
});

test('hideOffline masks timedOut in public resolution while still recording timeout in player private recap', async () => {
  const env = await setupRoom(3, {
    roomOptions: { presence: 'lead' },
    turnOptions: {
      hiddenInfo: true,
      secretPicks: true,
      defaultAction: () => 'abstain',
    },
  });
  try {
    const actors = env.actors();
    await env.parts[0].startStep({ mode: 'simultaneous', actors, durationMs: 5_000 });
    await env.rooms.settle();
    await env.parts[0].submit('a');
    await env.parts[1].submit('b');
    // P3 does not submit -> times out at +5s
    await env.advance(5_000);

    // Public view has timedOut === null and sources === null (even on lead's snapshot!)
    assert.equal(env.parts[0].snapshot().lastResolution.timedOut, null);
    assert.equal(env.parts[1].snapshot().lastResolution.timedOut, null);
    assert.equal(env.parts[1].snapshot().lastResolution.picks.seat_3, 'abstain');
    // Authoritative leadState() has the real truth
    assert.deepEqual(env.parts[0].leadState().lastResolution.timedOut, ['seat_3']);
    assert.equal(env.parts[0].leadState().lastResolution.sources.seat_3, 'timeout');
    // P3 sees their own timeout in private recap, while P2 does not
    assert.equal(env.parts[2].snapshot().myMissedSteps.length, 1);
    assert.equal(env.parts[2].snapshot().myMissedSteps[0].source, 'timeout');
    assert.deepEqual(env.parts[1].snapshot().myMissedSteps, []);
  } finally {
    env.cleanup();
  }
});

test('sequential timeout after long lead failover gives next actor full durationMs and canSubmit is false when AI-taken-over', async () => {
  const env = await setupRoom(3, { turnOptions: { hideOffline: false, defaultAction: () => 'skip' } });
  try {
    const actors = env.actors();
    const p3Id = env.people[2].sdk.room.info().self;
    // Start sequential step with 5s per actor, actor 3 currently AI-taken-over
    await env.parts[0].startStep({
      mode: 'sequential',
      actors: [
        actors[0],
        actors[1],
        { id: 'seat_3', memberId: null, humanMemberId: p3Id, control: 'ai-takeover' },
      ],
      durationMs: 5_000,
    });
    await env.rooms.settle();

    // P3 is AI-taken-over -> canSubmit MUST be false!
    assert.equal(env.parts[2].snapshot().canSubmit, false);

    // Lead (P1) disconnects for 12s (> durationMs=5s and > leadSeconds=5s) -> P2 becomes lead and times out seat_1
    env.people[0].disconnect();
    await env.advance(12_000);
    assert.equal(env.people[1].sdk.room.lead.get().self, true);

    // Seat 1 timed out, now Seat 2 is active and MUST have full ~5s remaining (NOT cascade-timed-out!)
    const snap = env.parts[1].snapshot();
    assert.equal(snap.status, 'open');
    assert.equal(snap.activeActorId, 'seat_2');
    assert.ok(snap.remainingMs() > 4_000 && snap.remainingMs() <= 5_000, `expected ~5000ms for next sequential actor, got ${snap.remainingMs()}`);
  } finally {
    env.cleanup();
  }
});

test('late submit arriving after disconnect+reconnect past deadline records private missed-deadline reason without leaking to others', async () => {
  const env = await setupRoom(3, {
    roomOptions: { presence: 'lead' },
    turnOptions: {
      hiddenInfo: true,
      secretPicks: true,
      defaultAction: ({ actorId }) => `auto_${actorId}`,
    },
  });
  try {
    const actors = env.actors();
    const s1 = await env.parts[0].startStep({ mode: 'simultaneous', actors, durationMs: 10_000 });
    await env.rooms.settle();

    await env.parts[0].submit('p1_pick');
    await env.parts[1].submit('p2_pick');

    // P3 clicks submit and IMMEDIATELY disconnects before the frame reaches the server!
    const lateSubmitPromise = env.parts[2].submit('p3_late_pick', { stepId: s1.stepId });
    env.people[2].disconnect();
    await env.advance(12_000); // deadline passes -> step 1 resolves with auto_seat_3!

    assert.equal(env.parts[0].snapshot().status, 'resolved');
    assert.equal(env.parts[0].snapshot().lastResolution.picks.seat_3, 'auto_seat_3');

    // Even if a NEW step 2 has already started before P3 reconnects...
    await env.parts[0].startStep({ mode: 'simultaneous', actors, durationMs: 10_000 });
    await env.rooms.settle();

    // P3 reconnects -> queued submit delivers late and resolves, and P3 sees 'missed-deadline' in myMissedSteps!
    env.people[2].connect();
    await env.rooms.settle();
    await lateSubmitPromise;
    await env.advance(100);

    const recapP3 = env.parts[2].snapshot().myMissedSteps;
    assert.equal(recapP3.length, 1);
    assert.equal(recapP3[0].stepId, s1.stepId);
    assert.equal(recapP3[0].action, 'auto_seat_3');
    assert.equal(recapP3[0].source, 'timeout');
    assert.equal(recapP3[0].reason, 'missed-deadline');
    assert.equal(recapP3[0].lateSubmit, true);
    assert.equal(recapP3[0].attemptedAction, 'p3_late_pick');

    // Other players MUST NOT see P3's missed-deadline recap!
    assert.deepEqual(env.parts[1].snapshot().myMissedSteps, []);
    assert.equal(env.parts[1].snapshot().lastResolution.timedOut, null);
  } finally {
    env.cleanup();
  }
});

test('idle-pause safeguard: prompts after N=1 round with zero human actions, pauses if nobody responds, blocks AI while paused, and resumes on any viewer click without leaking who is offline', async () => {
  const idleEvents = [];
  const env = await setupRoom(3, {
    roomOptions: { capacity: 3, spectators: 2, presence: 'lead' },
    turnOptions: {
      hiddenInfo: true,
      secretPicks: true,
      idlePromptMs: 10_000,
      defaultAction: ({ actorId }) => `skip_${actorId}`,
      onIdleChange: (idle) => idleEvents.push(idle.status),
    },
  });
  // Add a spectator (non-acting viewer) who can still click "Continue"
  const spec = env.rooms.person('Spec');
  await spec.sdk.room.join({ code: env.people[0].sdk.room.info().code, spectator: true });
  await env.rooms.settle();
  const specTurns = createRoomTurns({
    sdk: spec.sdk,
    hiddenInfo: true,
    secretPicks: true,
    idlePromptMs: 10_000,
    schedule: () => null,
    cancelSchedule: () => {},
  });

  try {
    // Round 1: all actors time out (zero human actions) -> default N=1 triggers 'prompting'
    const actors = [
      { id: 'seat_1', memberId: env.people[0].sdk.room.info().self },
      { id: 'seat_2', memberId: null, humanMemberId: env.people[1].sdk.room.info().self, control: 'ai-takeover' },
    ];
    await env.parts[0].startStep({ mode: 'simultaneous', actors, durationMs: 5_000 });
    await env.rooms.settle();
    await env.parts[0].submitForAi('seat_2', 'ai_pick', { source: 'ai-takeover' });
    await env.advance(6_000); // seat_1 times out -> zero human actions in round 1!

    // Stage 1: prompting ("目前沒有人操作"), aiPaused=true, paused=false, canResume=true for spectator too!
    const snapP0 = env.parts[0].snapshot();
    const snapSpec = specTurns.snapshot();
    assert.equal(snapP0.idleStatus, 'prompting');
    assert.equal(snapP0.idleReason, 'no_human_action');
    assert.equal(snapP0.paused, false);
    assert.equal(snapP0.aiPaused, true);
    assert.equal(snapSpec.idleStatus, 'prompting');
    assert.equal(snapSpec.canResume, true);
    assert.ok(snapP0.idlePromptRemainingMs() > 8_000 && snapP0.idlePromptRemainingMs() <= 10_000);

    // Public data MUST NOT leak who is offline, who was AI-taken-over, or any member ID!
    const pubJson = JSON.stringify(spec.sdk.room.data.get('turns.public'));
    assert.ok(!pubJson.includes('ai-takeover'), 'public idle state must not mention ai-takeover');
    assert.ok(!pubJson.includes(env.people[1].sdk.room.info().self), 'public idle state must not expose offline member id');

    // Lead disconnects mid-prompt -> new lead preserves exact promptDeadlineAt without resetting!
    const originalPromptDeadline = snapP0.idlePromptDeadlineAt;
    env.people[0].disconnect();
    await env.advance(6_000); // lead hands over; still 4s left on prompt
    const newLead = env.parts.find((p, i) => i > 0 && env.people[i].sdk.room.lead.get().self);
    assert.ok(newLead, 'a new lead must take over');
    assert.equal(newLead.snapshot().idleStatus, 'prompting');
    assert.equal(newLead.snapshot().idlePromptDeadlineAt, originalPromptDeadline);

    // Advance past promptDeadlineAt with no viewer response -> Stage 2: 'paused'!
    await env.advance(5_000);
    assert.equal(newLead.snapshot().idleStatus, 'paused');
    assert.equal(newLead.snapshot().paused, true);
    assert.equal(newLead.snapshot().aiPaused, true);
    assert.equal(specTurns.snapshot().paused, true);
    assert.equal(specTurns.snapshot().canResume, true);

    // While paused, startStep() and submitForAi() MUST refuse with ROOM_PAUSED (zero AI calls while paused!)
    await assert.rejects(
      () => newLead.startStep({ mode: 'simultaneous', actors, durationMs: 5_000 }),
      (err) => err?.code === 'ROOM_PAUSED',
    );
    await assert.rejects(
      () => newLead.submitForAi('seat_2', 'blocked_ai', { source: 'ai-takeover' }),
      (err) => err?.code === 'ROOM_PAUSED',
    );

    // Spectator (who has no seat/action in the game!) clicks resume() -> room returns to 'active'!
    await specTurns.resume();
    await env.rooms.settle();
    await newLead.tick();
    await env.rooms.settle();

    assert.equal(newLead.snapshot().idleStatus, 'active');
    assert.equal(newLead.snapshot().paused, false);
    assert.equal(newLead.snapshot().aiPaused, false);
    assert.equal(specTurns.snapshot().idleStatus, 'active');
    // Public data still does NOT reveal who clicked resume
    assert.ok(!JSON.stringify(newLead.snapshot()).includes(spec.sdk.room.info().self));

    // After resume, lead can immediately start the next step and run AI again!
    const resumedStep = await newLead.startStep({ mode: 'simultaneous', actors, durationMs: 5_000 });
    assert.equal(resumedStep.stepId, 2);
    assert.ok(idleEvents.includes('prompting'));
  } finally {
    specTurns.destroy();
    env.cleanup();
  }
});

test('idle-pause configurable N (idleRoundsBeforePause=2) and multi-step rounds with completeRound()', async () => {
  const env = await setupRoom(2, {
    turnOptions: {
      idleRoundsBeforePause: 2,
      idlePromptMs: 5_000,
      defaultAction: () => 'skip',
    },
  });
  try {
    const actors = [
      { id: 's1', memberId: env.people[0].sdk.room.info().self },
      { id: 's2', memberId: null, control: 'ai-seat' },
    ];
    // Multi-step Round 1: step 1 is AI-only (explicit round: 1), step 2 has a human -> round 1 is NOT idle!
    await env.parts[0].startStep({ mode: 'simultaneous', round: 1, actors: [actors[1]], durationMs: 5_000 });
    await env.rooms.settle();
    await env.parts[0].submitForAi('s2', 'ai_step1');
    await env.rooms.settle();
    assert.equal(env.parts[0].snapshot().idleStatus, 'active', 'mid-round AI step must not trigger idle prompt');

    await env.parts[0].startStep({ mode: 'simultaneous', round: 1, actors: [actors[0]], durationMs: 5_000 });
    await env.rooms.settle();
    await env.parts[0].submit('human_step2');
    await env.rooms.settle();
    await env.parts[0].completeRound();
    await env.rooms.settle();
    assert.equal(env.parts[0].snapshot().idleStatus, 'active');

    // Round 2: zero human actions -> consecutiveIdleRounds = 1 (< N=2) -> still active!
    await env.parts[0].startStep({ mode: 'simultaneous', round: 2, actors, durationMs: 3_000 });
    await env.rooms.settle();
    await env.parts[0].submitForAi('s2', 'ai_r2');
    await env.advance(4_000);
    await env.parts[0].completeRound();
    await env.rooms.settle();
    assert.equal(env.parts[0].snapshot().idleStatus, 'active');

    // Round 3: zero human actions -> consecutiveIdleRounds = 2 (>= N=2) -> enters prompting!
    await env.parts[0].startStep({ mode: 'simultaneous', round: 3, actors, durationMs: 3_000 });
    await env.rooms.settle();
    await env.parts[0].submitForAi('s2', 'ai_r3');
    await env.advance(4_000);
    await env.parts[0].completeRound();
    await env.rooms.settle();
    assert.equal(env.parts[0].snapshot().idleStatus, 'prompting');

    // Clicking resume() during prompting cancels pause and resets counter!
    await env.parts[1].resume();
    await env.rooms.settle();
    await env.parts[0].tick();
    await env.rooms.settle();
    assert.equal(env.parts[0].snapshot().idleStatus, 'active');
  } finally {
    env.cleanup();
  }
});

test('mid-write disconnect/reconnect does not drop pending pump or lose countdown timer, and repeated failures back off without spinning', async () => {
  const listeners = new Map();
  const emit = (ev, payload) => {
    for (const fn of [...(listeners.get(ev) ?? [])]) fn(payload);
  };
  const store = new Map();
  const versions = new Map();
  let ver = 0;
  const msgs = [];
  let seq = 0;
  let writeAttempts = 0;
  let failMode = 'ok';
  let triggerRace = null;

  const fakeSdk = {
    on(ev, fn) {
      const list = listeners.get(ev) ?? [];
      list.push(fn);
      listeners.set(ev, list);
      return () => {
        const arr = listeners.get(ev);
        if (arr) {
          const i = arr.indexOf(fn);
          if (i >= 0) arr.splice(i, 1);
        }
      };
    },
    room: {
      info: () => ({ code: 'RACE2', self: 'm1', host: 'm1', capacity: 4, spectators: 0, presence: 'everyone' }),
      connection: () => 'online',
      members: () => [
        { id: 'm1', name: 'A', spectator: false, presence: 'online', joinedAt: 1 },
        { id: 'm2', name: 'B', spectator: false, presence: 'online', joinedAt: 2 },
      ],
      lead: { get: () => ({ id: 'm1', term: 1, self: true }) },
      now: () => Date.now(),
      send: async ({ text, data, to }) => {
        const m = { seq: ++seq, from: 'm2', to, text, data, at: Date.now(), lead: false };
        msgs.push(m);
        emit('room:message', m);
        return { seq: m.seq };
      },
      messages: async ({ after = 0 } = {}) => ({ items: msgs.filter((m) => m.seq > after), more: false }),
      data: {
        get: (k) => (store.has(k) ? JSON.parse(JSON.stringify(store.get(k))) : undefined),
        version: (k) => versions.get(k) ?? null,
        write: async (changes) => {
          writeAttempts += 1;
          if (failMode === 'race-next') {
            return new Promise((_resolve, reject) => {
              triggerRace = () => {
                failMode = 'ok';
                const err = new Error('NETWORK');
                err.code = 'NETWORK';
                reject(err);
                emit('room:lead', { id: 'm1', term: 1, self: true });
                emit('room:change', { connection: 'online' });
              };
            });
          }
          if (failMode === 'always-fail') {
            const err = new Error('NETWORK');
            err.code = 'NETWORK';
            throw err;
          }
          const out = {};
          for (const c of changes) {
            if (c.remove) {
              store.delete(c.key);
              versions.delete(c.key);
              out[c.key] = null;
            } else {
              store.set(c.key, JSON.parse(JSON.stringify(c.value)));
              const v = String(++ver);
              versions.set(c.key, v);
              out[c.key] = v;
            }
          }
          return { versions: out };
        },
      },
    },
  };

  let resolvedCount = 0;
  const turns = createRoomTurns({
    sdk: fakeSdk,
    idleRoundsBeforePause: null,
    defaultAction: () => 'timeout_default',
    onStepComplete: () => { resolvedCount += 1; },
  });
  try {
    // Start a simultaneous step with a short 40ms deadline, then arm mid-write race on the timeout write itself!
    await turns.startStep({
      mode: 'simultaneous',
      actors: [
        { id: 's1', memberId: 'm1' },
        { id: 's2', memberId: 'm2' },
      ],
      durationMs: 40,
    });

    // Inject the exact mid-write NETWORK race when the 40ms countdown timer fires (timerHandle is now null!)
    failMode = 'race-next';
    await new Promise((r) => setTimeout(r, 80));
    assert.ok(triggerRace, 'timeout commit write must be in flight after deadline fired');

    // Trigger reject(NETWORK) + synchronous room:lead/room:change (exact room.ts:492-502 ordering)
    triggerRace();

    // Wait for backoff retry -> step MUST recover and resolve without any external nudge!
    await new Promise((r) => setTimeout(r, 320));
    assert.equal(turns.snapshot().status, 'resolved', 'step must not stall forever after mid-write NETWORK race on timeout');
    assert.equal(resolvedCount, 1);
    assert.equal(turns.leadState().step.picks.s1, 'timeout_default');
    assert.equal(turns.leadState().step.picks.s2, 'timeout_default');

    // Now verify persistent NETWORK failures back off instead of hot-spinning
    await turns.startStep({
      mode: 'simultaneous',
      actors: [{ id: 's1', memberId: 'm1' }],
      durationMs: 30,
    });
    failMode = 'always-fail';
    const beforeSpin = writeAttempts;
    await new Promise((r) => setTimeout(r, 320));
    const attemptsIn320ms = writeAttempts - beforeSpin;
    assert.ok(
      attemptsIn320ms >= 2 && attemptsIn320ms <= 4,
      `expected bounded backoff retries in 320ms (2..4), got ${attemptsIn320ms}`,
    );
  } finally {
    turns.destroy();
  }
});
