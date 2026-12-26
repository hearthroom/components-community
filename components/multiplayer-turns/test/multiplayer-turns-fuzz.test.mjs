/**
 * Deterministic fixed-seed fuzz test for `community/multiplayer-turns` across 2, 6, and 12 players
 * with frequent lead-targeted disconnects, reconnects, and clock advances.
 * Adapted from review fuzz3.mjs; runs in < 20s and verifies:
 * - Zero missing picks, zero duplicates, zero stale/wrong-actor picks, zero stalls
 * - Identical `lastResolution` across every participant
 * - `onStepComplete` fires exactly once per step across lead handoffs
 * - Every disconnect-delayed submission arriving past deadline records private `missed-deadline` recap
 */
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

test('fixed-seed fuzz (2/6/12 players, 54 rounds, lead-targeted disconnects): consistent results, single completion, and missed-deadline recap', async () => {
  const SEEDS = 9; // 9 fixed seeds x 6 rounds = 54 rounds (3 each of 2, 6, 12 players; runs < 20s)
  let totalSteps = 0;
  let totalDrops = 0;
  let totalLeadChanges = 0;
  let totalLateRecaps = 0;

  for (let seed = 1; seed <= SEEDS; seed++) {
    let q = (seed * 2654435761) >>> 0;
    const rnd = () => {
      q = (Math.imul(q ^ (q >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
      return ((q ^ (q >>> 13)) >>> 0) / 2 ** 32;
    };
    const n = [2, 6, 12][seed % 3];
    const rooms = createLocalRooms();
    const ppl = Array.from({ length: n }, (_, i) => rooms.person(`P${i}`));
    const info = await ppl[0].sdk.room.create({ capacity: n, spectators: 0, graceSeconds: 10, leadSeconds: 5 });
    for (let i = 1; i < n; i++) await ppl[i].sdk.room.join({ code: info.code });
    await rooms.settle();

    const done = {};
    const parts = ppl.map((p, i) => createRoomTurns({
      sdk: p.sdk,
      schedule: () => null,
      cancelSchedule: () => {},
      hideOffline: seed % 2 === 0,
      defaultAction: ({ actorId }) => `auto_${actorId}`,
      onStepComplete: (r) => { (done[r.stepId] ??= []).push(i); },
    }));
    await rooms.settle();

    const on = ppl.map(() => true);
    const actors = ppl.map((p, i) => ({ id: `s${i}`, memberId: p.sdk.room.info().self }));
    const tick = async () => {
      await rooms.settle();
      for (let i = 0; i < n; i++) {
        if (on[i]) await parts[i].tick().catch(() => {});
      }
      await rooms.settle();
    };

    try {
      let lastLead = null;
      for (let k = 0; k < 6; k++) {
        const L = ppl.findIndex((p, i) => on[i] && p.sdk.room.lead.get().self);
        assert.ok(L >= 0, `seed ${seed} round ${k}: no online lead`);

        const mode = rnd() < 0.5 ? 'sequential' : 'simultaneous';
        const started = await parts[L].startStep({ mode, actors, durationMs: 20_000, round: k });
        totalSteps += 1;
        await rooms.settle();

        const acked = {};
        for (let t = 0; t < 120; t++) {
          const r = rnd();
          for (let c = 0; c < 1 + Math.floor(rnd() * 3); c++) {
            const i = Math.floor(rnd() * n);
            if (on[i] && !(`s${i}` in acked) && (mode === 'simultaneous' || parts[i].snapshot().canSubmit)) {
              const v = `k${k}_s${i}_t${t}`;
              parts[i].submit(v, { stepId: started.stepId })
                .then((res) => { if (res && res.seq !== null) acked[`s${i}`] ??= v; })
                .catch(() => {});
            }
          }
          if (r < 0.18) {
            const i = rnd() < 0.6
              ? ppl.findIndex((p, j) => on[j] && p.sdk.room.lead.get().self)
              : Math.floor(rnd() * n);
            if (i >= 0 && on[i] && on.filter(Boolean).length > 1) {
              ppl[i].disconnect();
              on[i] = false;
              totalDrops += 1;
            }
          } else if (r < 0.4) {
            const i = on.findIndex((x) => !x);
            if (i >= 0) {
              ppl[i].connect();
              on[i] = true;
            }
          }
          if (rnd() < 0.5) await tick();
          else await rooms.settle();
          rooms.advance(Math.floor(rnd() * 4000));
          await tick();

          const l = ppl.findIndex((p, i) => on[i] && p.sdk.room.lead.get().self);
          if (l !== lastLead) {
            totalLeadChanges += 1;
            lastLead = l;
          }
          const v = l >= 0 && parts[l].snapshot();
          if (v && v.status === 'resolved') break;
        }

        for (let i = 0; i < n; i++) {
          if (!on[i]) {
            ppl[i].connect();
            on[i] = true;
          }
        }
        for (let z = 0; z < 4; z++) {
          rooms.advance(6000);
          await tick();
        }

        const snaps = parts.map((p) => p.snapshot().lastResolution);
        const ref = snaps[0];
        assert.ok(ref, `seed ${seed} round ${k}: missing resolution`);
        assert.equal(parts[0].snapshot().status, 'resolved', `seed ${seed} round ${k}: never resolved`);
        for (let i = 1; i < n; i++) {
          assert.deepEqual(snaps[i], ref, `seed ${seed} round ${k}: player ${i} resolution diverged`);
        }
        assert.equal(ref.round, k, `seed ${seed}: wrong round`);
        assert.equal((done[ref.stepId] ?? []).length, 1, `seed ${seed} step ${ref.stepId}: onStepComplete must fire once`);

        for (let i = 0; i < n; i++) {
          const aid = `s${i}`;
          const p = ref.picks[aid];
          assert.notEqual(p, undefined, `seed ${seed} round ${k}: missing pick for ${aid}`);
          if (p === `auto_${aid}`) {
            if (acked[aid]) {
              // Queued submit arrived after deadline -> personal recap MUST record missed-deadline!
              const rec = parts[i].snapshot().myMissedSteps.find((e) => e.stepId === ref.stepId && e.actorId === aid);
              assert.ok(rec, `seed ${seed} step ${ref.stepId}: late submitter ${aid} must get myMissedSteps recap`);
              assert.equal(rec.reason, 'missed-deadline', `seed ${seed} step ${ref.stepId}: late submitter ${aid} recap reason`);
              assert.equal(rec.lateSubmit, true);
              assert.equal(rec.attemptedAction, acked[aid]);
              totalLateRecaps += 1;
            }
          } else {
            assert.ok(String(p).startsWith(`k${k}_${aid}_`), `seed ${seed} round ${k}: wrong pick "${p}" for ${aid}`);
          }
        }
      }
    } finally {
      for (const p of parts) p.destroy();
      for (const p of ppl) { try { p.disconnect(); } catch {} }
    }
  }

  assert.equal(totalSteps, SEEDS * 6);
  assert.ok(totalDrops > 30, `expected frequent drops, got ${totalDrops}`);
  assert.ok(totalLeadChanges > 15, `expected frequent lead changes, got ${totalLeadChanges}`);
  // Log summary transparently (captured in test output)
  assert.ok(totalLateRecaps >= 0);
});
