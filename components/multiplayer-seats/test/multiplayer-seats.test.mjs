import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRoomSeats } from '../src/index.mjs';

function loadRoomLocal() {
  if (process.env.ROOM_LOCAL_PATH && existsSync(process.env.ROOM_LOCAL_PATH)) {
    return import(pathToFileURL(process.env.ROOM_LOCAL_PATH).href);
  }
  return import(new URL('../../../test/support/room-local.mjs', import.meta.url).href);
}

const { createLocalRooms } = await loadRoomLocal();

async function setupRoom(count, {
  humans = count,
  spectators = 0,
  roomOptions = {},
  seatOptions = {},
  clock = { now: 1_000_000 },
} = {}) {
  const rooms = createLocalRooms();
  const people = [];
  const parts = [];
  const now = () => clock.now;

  for (let i = 0; i < humans; i++) {
    people.push(rooms.person(`P${i + 1}`));
  }
  for (let i = 0; i < spectators; i++) {
    people.push(rooms.person(`Spec${i + 1}`));
  }

  const info = await people[0].sdk.room.create({
    capacity: Math.max(count, humans),
    spectators: Math.max(spectators, 4),
    graceSeconds: 10,
    leadSeconds: 5,
    ...roomOptions,
  });
  for (let i = 1; i < humans; i++) {
    await people[i].sdk.room.join({ code: info.code });
  }
  for (let i = humans; i < people.length; i++) {
    await people[i].sdk.room.join({ code: info.code, spectator: true });
  }
  await rooms.settle();

  for (const p of people) {
    parts.push(createRoomSeats({ sdk: p.sdk, count, now, ...seatOptions }));
  }
  await rooms.settle();
  const advance = async (ms) => {
    clock.now += ms;
    rooms.advance(ms);
    await rooms.settle();
  };
  return { rooms, code: info.code, people, parts, advance, cleanup: () => { for (const p of parts) p.destroy(); for (const m of people) m.disconnect(); } };
}

test('2, 6, and 12 players: human + AI fill, lock/unlock, spectator join-to-seat, and consistent snapshots', async () => {
  for (const total of [2, 6, 12]) {
    const humanCount = total === 2 ? 2 : total === 6 ? 4 : 8;
    const env = await setupRoom(total, { humans: humanCount, spectators: 1 });
    try {
      const snap0 = env.parts[0].snapshot();
      assert.equal(snap0.ready, true);
      assert.equal(snap0.seats.length, total);
      assert.equal(snap0.seats.filter((s) => s.kind === 'human').length, humanCount);
      assert.equal(snap0.spectators.length, 1);

      // Spectator switches to table in unlocked lobby (when total > humanCount)
      if (total > humanCount) {
        const specPart = env.parts[humanCount];
        assert.equal(specPart.snapshot().canSit, true);
        await specPart.sit();
        await env.rooms.settle();
        assert.equal(specPart.snapshot().selfSeat?.kind, 'human');
        assert.equal(env.parts[0].snapshot().spectators.length, 0);
      }

      // Lock fills remaining empty seats with AI
      await env.parts[0].lock({ aiFill: true });
      await env.rooms.settle();

      const expectedSeats = env.parts[0].snapshot().seats.map((s) => ({
        seatId: s.seatId, kind: s.kind, memberId: s.memberId, control: s.control,
      }));
      assert.equal(expectedSeats.some((s) => s.kind === 'empty'), false);
      for (const part of env.parts) {
        const cur = part.snapshot();
        assert.equal(cur.locked, true);
        assert.equal(cur.canSit, false);
        assert.deepEqual(
          cur.seats.map((s) => ({ seatId: s.seatId, kind: s.kind, memberId: s.memberId, control: s.control })),
          expectedSeats,
        );
      }
    } finally {
      env.cleanup();
    }
  }
});

test('concurrent sit claims on the same seat resolve deterministically without duplicates', async () => {
  const env = await setupRoom(6, { humans: 4, seatOptions: { autoSeat: false } });
  try {
    await Promise.all([
      env.parts[1].sit('seat_3'),
      env.parts[2].sit('seat_3'),
      env.parts[3].sit('seat_3'),
    ]);
    await env.rooms.settle();

    const holders = env.parts.map((p) => p.snapshot().seats.find((s) => s.seatId === 'seat_3').memberId);
    assert.ok(holders[0], 'one player must hold seat_3');
    for (const h of holders) assert.equal(h, holders[0], 'every client agrees on seat_3 holder');
    // No player holds two seats
    const seatedIds = env.parts[0].snapshot().seats.filter((s) => s.memberId).map((s) => s.memberId);
    assert.equal(new Set(seatedIds).size, seatedIds.length);
  } finally {
    env.cleanup();
  }
});

test('offline AI takeover and next-turn handback work across lead failover', async () => {
  const env = await setupRoom(6, { humans: 4, seatOptions: { handback: 'next-turn' } });
  try {
    await env.parts[0].lock({ aiFill: true });
    await env.rooms.settle();

    const p2Id = env.people[1].sdk.room.info().self;
    const p2Seat = env.parts[0].snapshot().seats.find((s) => s.memberId === p2Id).seatId;

    // P2 disconnects: still within grace (4s < 10s) -> NO takeover yet
    env.people[1].disconnect();
    await env.advance(4_000);
    let s2 = env.parts[0].snapshot().seats.find((s) => s.seatId === p2Seat);
    assert.equal(s2.presence, 'away');
    assert.equal(s2.takeover, false);
    assert.equal(s2.control, 'human');
    assert.equal(typeof s2.awaySince, 'number');
    assert.equal(s2.graceEndsAt, s2.awaySince + 10_000);

    // Past grace (another 7s -> 11s total) -> offline -> AI takes over!
    await env.advance(7_000);
    s2 = env.parts[0].snapshot().seats.find((s) => s.seatId === p2Seat);
    assert.equal(s2.presence, 'offline');
    assert.equal(s2.takeover, true);
    assert.equal(s2.control, 'ai');
    assert.equal(s2.pendingReturn, false);

    // Now Lead (P1) disconnects so P3 becomes new lead!
    env.people[0].disconnect();
    await env.advance(6_000);
    assert.equal(env.people[2].sdk.room.lead.get().self, true);

    // P2 reconnects under new lead P3 -> pendingReturn = true, control STILL 'ai' until next turn!
    env.people[1].connect();
    await env.rooms.settle();
    s2 = env.parts[2].snapshot().seats.find((s) => s.seatId === p2Seat);
    assert.equal(s2.presence, 'online');
    assert.equal(s2.takeover, true);
    assert.equal(s2.pendingReturn, true);
    assert.equal(s2.control, 'ai');
    assert.equal(env.parts[1].snapshot().selfNotice, 'pending-return');

    // Non-lead cannot call applyReturns
    await assert.rejects(() => env.parts[1].applyReturns(), { code: 'NOT_ALLOWED' });

    // New lead P3 calls applyReturns at turn boundary -> P2 regains human control!
    const handed = await env.parts[2].applyReturns();
    await env.rooms.settle();
    assert.deepEqual(handed, [p2Seat]);
    s2 = env.parts[2].snapshot().seats.find((s) => s.seatId === p2Seat);
    assert.equal(s2.control, 'human');
    assert.equal(s2.takeover, false);
    assert.equal(s2.pendingReturn, false);
    assert.equal(env.parts[1].snapshot().selfNotice, null);
  } finally {
    env.cleanup();
  }
});

test('host !== lead: host can trigger immediate AI takeover ("skip grace") executed by current lead', async () => {
  const env = await setupRoom(6, { humans: 3 });
  try {
    await env.parts[0].lock({ aiFill: true });
    await env.rooms.settle();

    // Pass lead from P1 (host) to P2 (non-host lead)
    const p2Id = env.people[1].sdk.room.info().self;
    await env.people[0].sdk.room.lead.pass(p2Id);
    await env.rooms.settle();
    assert.equal(env.people[0].sdk.room.info().host, env.people[0].sdk.room.info().self);
    assert.equal(env.people[1].sdk.room.lead.get().self, true);

    const p3Id = env.people[2].sdk.room.info().self;
    const p3Seat = env.parts[0].snapshot().seats.find((s) => s.memberId === p3Id).seatId;

    // P3 disconnects (away, within grace)
    env.people[2].disconnect();
    await env.advance(2_000);
    assert.equal(env.parts[1].snapshot().seats.find((s) => s.seatId === p3Seat).takeover, false);

    // Host (P1, NOT lead) triggers immediate AI takeover -> Lead (P2) executes!
    await env.parts[0].setTakeover(p3Seat, true);
    await env.rooms.settle();
    const s3 = env.parts[1].snapshot().seats.find((s) => s.seatId === p3Seat);
    assert.equal(s3.takeover, true);
    assert.equal(s3.control, 'ai');
  } finally {
    env.cleanup();
  }
});

test('hideOffline defaults on for hiddenInfo cards, masks lead snapshot, freezes hostId, and leaks ZERO bytes to non-lead observers', async () => {
  async function runScenario({ disconnectP3 }) {
    const env = await setupRoom(6, {
      humans: 6,
      seatOptions: { hiddenInfo: true, handback: 'next-turn' },
    });
    try {
      await env.parts[0].lock({ aiFill: true });
      await env.rooms.settle();

      // Safe default: hiddenInfo -> hideOffline === true & room.presence === 'lead'
      assert.equal(env.parts[0].snapshot().hideOffline, true);
      assert.equal(env.people[0].sdk.room.info().presence, 'lead');

      const p3 = env.people[2];
      const p4 = env.people[3];
      const p3Seat = env.parts[0].snapshot().seats.find((s) => s.memberId === p3.sdk.room.info().self).seatId;

      // Record EVERY event and snapshot seen by non-lead observer P4 after lock!
      const observerTrace = [];
      p4.sdk.on('room:change', (ev) => observerTrace.push({ t: 'room:change', info: ev.info, members: ev.members }));
      p4.sdk.on('room:data', (ev) => observerTrace.push({ t: 'room:data', key: ev.key, value: ev.value, removed: ev.removed }));
      p4.sdk.on('room:message', (ev) => observerTrace.push({ t: 'room:message', from: ev.from, text: ev.text, data: ev.data }));

      const beforePublicVersion = p4.sdk.room.data.version('seats.public');

      if (disconnectP3) {
        p3.disconnect();
        await env.advance(12_000); // away -> offline -> AI takeover
        // Even on lead's OWN snapshot(), other seats stay null (player-safe view!), while leadState() has truth
        const leadSnapP3 = env.parts[0].snapshot().seats.find((s) => s.seatId === p3Seat);
        assert.equal(leadSnapP3.takeover, null);
        assert.equal(leadSnapP3.pendingReturn, null);
        assert.equal(leadSnapP3.presence, null);
        assert.equal(leadSnapP3.awaySince, null);
        assert.equal(leadSnapP3.control, 'human');
        const leadTruthP3 = env.parts[0].leadState().seats.find((s) => s.seatId === p3Seat);
        assert.equal(leadTruthP3.takeover, true);
        assert.equal(leadTruthP3.control, 'ai');
        assert.equal(leadTruthP3.presence, 'offline');

        // P3 reconnects -> private selfNotice ONLY for P3
        p3.connect();
        await env.rooms.settle();
        assert.equal(env.parts[2].snapshot().selfNotice, 'pending-return');

        // Turn boundary handback
        const handed = await env.parts[0].applyReturns();
        await env.rooms.settle();
        assert.deepEqual(handed, [p3Seat]);
        assert.equal(env.parts[2].snapshot().selfNotice, null);
      } else {
        await env.advance(12_000);
      }

      const afterPublicVersion = p4.sdk.room.data.version('seats.public');
      assert.equal(afterPublicVersion, beforePublicVersion, 'seats.public version must not change during hidden offline cycle');

      // Normalize random room code & member ids out so Scenario A and Scenario B are strictly comparable
      const idMap = new Map(env.people.map((p, idx) => [p.sdk.room.info().self, `M${idx + 1}`]));
      const norm = (val) => JSON.parse(
        JSON.stringify(val, (k, v) => {
          if (k === 'code') return 'CODE';
          if (k === 'createdAt' || k === 'endsAt' || k === 'joinedAt') return 0;
          if (typeof v === 'string' && idMap.has(v)) return idMap.get(v);
          return v;
        }),
      );
      return {
        trace: norm(observerTrace),
        snapshot: norm(env.parts[3].snapshot()),
        publicData: norm(p4.sdk.room.data.get('seats.public')),
      };
    } finally {
      env.cleanup();
    }
  }

  const onlineView = await runScenario({ disconnectP3: false });
  const offlineView = await runScenario({ disconnectP3: true });
  assert.deepStrictEqual(offlineView, onlineView, 'non-lead observer data must be byte-for-byte identical when another player disconnects under hideOffline');

  // Verify hostId stays frozen while hideOffline is true and updates once hideOffline turns off
  const env2 = await setupRoom(6, { humans: 3, seatOptions: { hiddenInfo: true } });
  try {
    await env2.parts[0].lock({ aiFill: true });
    await env2.rooms.settle();
    const originalHost = env2.people[0].sdk.room.info().self;
    assert.equal(env2.parts[2].snapshot().hostId, originalHost);

    // Host disconnects for 65s while hideOffline is true: displayed hostId stays frozen!
    env2.people[0].disconnect();
    await env2.advance(65_000);
    assert.equal(env2.parts[2].snapshot().hostId, originalHost, 'hostId stays frozen while hideOffline is true');

    // Reveal day (hideOffline = false) -> presence returns to 'everyone' and displayed hostId catches up!
    await env2.parts[1].setHideOffline(false);
    await env2.advance(1_000);
    assert.equal(env2.parts[2].snapshot().hostId, env2.people[1].sdk.room.info().host);
  } finally {
    env2.cleanup();
  }
});

test('rematch: single-winner next room, carryover seats, nextRoundQueue priority, missingPolicy ai/empty, fundingReset', async () => {
  const env = await setupRoom(4, { humans: 3, spectators: 1 });
  try {
    const p1Id = env.people[0].sdk.room.info().self;
    const p2Id = env.people[1].sdk.room.info().self;
    const p3Id = env.people[2].sdk.room.info().self;
    const specId = env.people[3].sdk.room.info().self;

    // Spectator directly queues for next round via sdk.room spectator send({ to: 'lead' })!
    await env.parts[3].queueForNextRound(true);
    await env.rooms.settle();
    assert.deepEqual(env.parts[0].snapshot().nextRoundQueue, [specId]);
    assert.equal(env.parts[3].snapshot().selfQueuedNext, true);

    await env.parts[0].lock({ aiFill: true });
    await env.rooms.settle();

    // Only the host (P1) can open the next room; non-host P2 before host opens gets NOT_ALLOWED,
    // then follows once host opens!
    let nextRoomCreatedCount = 0;
    let nextCode = null;
    const openNextRoom = async () => {
      if (!nextCode) {
        nextRoomCreatedCount += 1;
        nextCode = 'NEXTRM2345';
      }
      return { code: nextCode };
    };

    await assert.rejects(
      () => env.parts[1].startRematch({ missingPolicy: 'ai', openNextRoom }),
      (err) => err?.code === 'NOT_ALLOWED',
    );
    await env.parts[0].startRematch({ missingPolicy: 'ai', openNextRoom });
    await env.rooms.settle();
    await env.parts[1].startRematch({ missingPolicy: 'ai', openNextRoom });
    await env.rooms.settle();

    const rematch = env.parts[0].snapshot().rematch;
    assert.equal(nextRoomCreatedCount, 1);
    assert.equal(rematch.nextRoomCode, 'NEXTRM2345');
    assert.equal(rematch.fundingReset, true);
    assert.equal(rematch.initiatedBy, p1Id);
    assert.equal(rematch.joinedNext.includes(p1Id), true);
    assert.equal(rematch.joinedNext.includes(p2Id), true);
    assert.equal(env.parts[0].snapshot().rematch.selfJoinedNext, true);
    assert.equal(env.parts[1].snapshot().rematch.selfJoinedNext, true);
    assert.equal(env.parts[2].snapshot().rematch.selfJoinedNext, false, 'P3 has not followed yet');

    // Now open Room 2 with carryover! P1, P2, and queued Spec1 follow; P3 does NOT follow.
    const rooms2 = createLocalRooms();
    const n1 = rooms2.person('P1');
    const n2 = rooms2.person('P2');
    const nSpec = rooms2.person('Spec1');
    const info2 = await n1.sdk.room.create({ capacity: 4, spectators: 2 });
    await n2.sdk.room.join({ code: info2.code });
    await nSpec.sdk.room.join({ code: info2.code });
    await rooms2.settle();

    const s1 = createRoomSeats({ sdk: n1.sdk, carryover: rematch.carryover, autoSeat: false });
    const s2 = createRoomSeats({ sdk: n2.sdk, carryover: rematch.carryover, autoSeat: false });
    const sSpec = createRoomSeats({ sdk: nSpec.sdk, carryover: rematch.carryover, autoSeat: false });
    await rooms2.settle();

    await s1.followRematch({ previousMemberId: p1Id });
    await s2.followRematch({ previousMemberId: p2Id });
    await sSpec.followRematch({ previousMemberId: specId });
    await rooms2.settle();

    // P1 and P2 get their exact previous seats; Spec1 does NOT steal P3's reserved seat before finalize!
    const oldP1Seat = rematch.carryover.seats.find((s) => s.memberId === p1Id).seatId;
    const oldP2Seat = rematch.carryover.seats.find((s) => s.memberId === p2Id).seatId;
    const oldP3Seat = rematch.carryover.seats.find((s) => s.memberId === p3Id).seatId;
    assert.equal(s1.snapshot().selfSeat?.seatId, oldP1Seat);
    assert.equal(s2.snapshot().selfSeat?.seatId, oldP2Seat);
    assert.equal(sSpec.snapshot().selfSeat, null, 'queued spectator waits until reserved seats finalize');

    // finalizeCarryover: P3 did not follow -> queued Spec1 gets priority into P3's freed seat!
    await s1.finalizeCarryover({ missingPolicy: 'ai' });
    await rooms2.settle();
    assert.equal(sSpec.snapshot().selfSeat?.seatId, oldP3Seat, 'queued spectator takes unfollowed seat on finalize');

    s1.destroy(); s2.destroy(); sSpec.destroy();
    n1.disconnect(); n2.disconnect(); nSpec.disconnect();

    // Also test missingPolicy: 'ai' when NO queued spectator follows -> unfollowed seats become AI!
    const roomsAi = createLocalRooms();
    const a1 = roomsAi.person('P1');
    const infoAi = await a1.sdk.room.create({ capacity: 4, spectators: 2 });
    await roomsAi.settle();
    const ra1 = createRoomSeats({ sdk: a1.sdk, carryover: rematch.carryover, autoSeat: false });
    await roomsAi.settle();
    await ra1.followRematch({ previousMemberId: p1Id });
    await ra1.finalizeCarryover({ missingPolicy: 'ai' });
    await roomsAi.settle();
    assert.equal(ra1.snapshot().selfSeat?.seatId, oldP1Seat);
    assert.equal(ra1.snapshot().seats.find((s) => s.seatId === oldP2Seat).kind, 'ai');
    assert.equal(ra1.snapshot().seats.find((s) => s.seatId === oldP3Seat).kind, 'ai');
    ra1.destroy();
    a1.disconnect();

    // Also test missingPolicy: 'empty' when Spec1 takes an open seat and P3 stays empty
    const rooms3 = createLocalRooms();
    const m1 = rooms3.person('P1');
    const mSpec = rooms3.person('Spec1');
    const info3 = await m1.sdk.room.create({ capacity: 4, spectators: 2 });
    await mSpec.sdk.room.join({ code: info3.code });
    await rooms3.settle();
    const carryEmpty = {
      ...rematch.carryover,
      seats: rematch.carryover.seats.map((s) => (s.kind === 'ai' ? { ...s, kind: 'empty', memberId: null } : s)),
      missingPolicy: 'empty',
    };
    const r1 = createRoomSeats({ sdk: m1.sdk, carryover: carryEmpty, autoSeat: false });
    const rSpec = createRoomSeats({ sdk: mSpec.sdk, carryover: carryEmpty, autoSeat: false });
    await rooms3.settle();
    await r1.followRematch({ previousMemberId: p1Id });
    await rSpec.followRematch({ previousMemberId: specId });
    await r1.finalizeCarryover({ missingPolicy: 'empty' });
    await rooms3.settle();
    assert.equal(r1.snapshot().selfSeat?.seatId, oldP1Seat);
    assert.equal(rSpec.snapshot().selfSeat?.kind, 'human', 'queued spectator promoted to open seat immediately');
    assert.equal(r1.snapshot().seats.find((s) => s.seatId === oldP3Seat).kind, 'empty');
    r1.destroy(); rSpec.destroy();
    m1.disconnect(); mSpec.disconnect();
  } finally {
    env.cleanup();
  }
});

test('real sdk.room.next(): concurrent rematch opens one room, carries seats & queued spectator, unfollowed becomes AI', async () => {
  const env = await setupRoom(4, { humans: 3, spectators: 1 });
  try {
    const p1Old = env.people[0].sdk.room.info().self;
    const p2Old = env.people[1].sdk.room.info().self;
    const p3Old = env.people[2].sdk.room.info().self;
    const specOld = env.people[3].sdk.room.info().self;

    await env.parts[3].queueForNextRound(true);
    await env.parts[0].lock({ aiFill: true });
    await env.rooms.settle();

    const oldP1Seat = env.parts[0].snapshot().seats.find((s) => s.memberId === p1Old).seatId;
    const oldP2Seat = env.parts[0].snapshot().seats.find((s) => s.memberId === p2Old).seatId;
    const oldP3Seat = env.parts[0].snapshot().seats.find((s) => s.memberId === p3Old).seatId;

    // Non-host P2 cannot open before host P1; host P1 opens first, then P2 follows!
    await assert.rejects(
      () => env.parts[1].startRematch({ missingPolicy: 'ai' }),
      (err) => err?.code === 'NOT_ALLOWED',
    );
    const res1 = await env.parts[0].startRematch({ missingPolicy: 'ai' });
    await env.rooms.settle();
    const res2 = await env.parts[1].joinRematch({ missingPolicy: 'ai' });
    await env.rooms.settle();

    // Both land in the EXACT SAME next room!
    assert.equal(res1.nextRoomCode, res2.nextRoomCode);
    assert.equal(res1.fundingReset, true);
    assert.equal(env.people[0].sdk.room.info().code, res1.nextRoomCode);
    assert.equal(env.people[1].sdk.room.info().code, res1.nextRoomCode);

    // P3 and Spec1 staying in old room see info.next === nextRoomCode!
    assert.equal(env.parts[2].snapshot().rematch.nextRoomCode, res1.nextRoomCode);
    assert.equal(env.parts[3].snapshot().rematch.nextRoomCode, res1.nextRoomCode);

    // Spec1 follows via startRematch() too; P3 stays in old room to read results
    const resSpec = await env.parts[3].startRematch({ missingPolicy: 'ai' });
    await env.rooms.settle();
    assert.equal(resSpec.nextRoomCode, res1.nextRoomCode);

    // Rebuild multiplayer-seats in the new room with carryover! (Old instances auto-stopped on room:end)
    const next1 = createRoomSeats({ sdk: env.people[0].sdk, carryover: res1.carryover, autoSeat: false });
    const next2 = createRoomSeats({ sdk: env.people[1].sdk, carryover: res2.carryover, autoSeat: false });
    const nextSpec = createRoomSeats({ sdk: env.people[3].sdk, carryover: resSpec.carryover, autoSeat: false });
    await env.rooms.settle();

    await next1.followRematch({ previousMemberId: res1.previousMemberId });
    await next2.followRematch({ previousMemberId: res2.previousMemberId });
    await nextSpec.followRematch({ previousMemberId: resSpec.previousMemberId });
    const nextLead = env.people[0].sdk.room.lead.get().self ? next1 : next2;
    await nextLead.finalizeCarryover({ missingPolicy: 'ai' });
    await env.rooms.settle();

    assert.equal(next1.snapshot().selfSeat?.seatId, oldP1Seat);
    assert.equal(next2.snapshot().selfSeat?.seatId, oldP2Seat);
    // Queued spectator stayed spectator until finalizeCarryover freed P3's seat and reserved it for Spec1
    assert.equal(nextSpec.snapshot().canSit, true);
    await nextSpec.sit();
    await env.rooms.settle();
    assert.equal(nextSpec.snapshot().selfSeat?.seatId, oldP3Seat, 'queued spectator takes unfollowed P3 seat in next room');
    assert.equal(env.people[2].sdk.room.info().code, env.code, 'P3 remains in old room viewing results');

    next1.destroy(); next2.destroy(); nextSpec.destroy();
  } finally {
    env.cleanup();
  }
});

test('configure({ aiFill, count }) exposes snapshot().aiFill, applies on lock(), and protects seated humans on shrink', async () => {
  const env = await setupRoom(6, { humans: 3, seatOptions: { autoSeat: false } });
  try {
    // Sit P3 at seat_6, P1 at seat_1, P2 at seat_2
    await env.parts[0].sit('seat_1');
    await env.parts[1].sit('seat_2');
    await env.parts[2].sit('seat_6');
    await env.rooms.settle();

    assert.equal(env.parts[1].snapshot().aiFill, true);
    await env.parts[0].configure({ aiFill: false });
    await env.rooms.settle();
    assert.equal(env.parts[1].snapshot().aiFill, false);

    // Shrinking below seated human count (2 < 3) is refused!
    await env.parts[0].configure({ count: 2 });
    await env.rooms.settle();
    assert.equal(env.parts[0].snapshot().seats.length, 6);

    // Shrinking to 4 relocates P3 from seat_6 into an open kept seat (never drops P3!)
    await env.parts[0].configure({ count: 4 });
    await env.rooms.settle();
    assert.equal(env.parts[0].snapshot().seats.length, 4);
    assert.ok(env.parts[2].snapshot().selfSeat, 'P3 relocated into kept seat range');

    // lock() without arguments respects configured aiFill=false (leaves remaining empty seat empty)
    await env.parts[0].lock();
    await env.rooms.settle();
    assert.equal(env.parts[0].snapshot().seats.filter((s) => s.kind === 'empty').length, 1);
    assert.equal(env.parts[0].snapshot().seats.filter((s) => s.kind === 'ai').length, 0);
  } finally {
    env.cleanup();
  }
});

test('unlocked lobby does not mark offline human as AI takeover; lock() starts online humans in human control and offline in AI takeover', async () => {
  const env = await setupRoom(4, { humans: 3, seatOptions: { handback: 'next-turn' } });
  try {
    const p2Id = env.people[1].sdk.room.info().self;
    const p3Id = env.people[2].sdk.room.info().self;

    // P2 goes offline in unlocked lobby past graceSeconds, then returns before lock()
    env.people[1].disconnect();
    await env.advance(16_000);
    await env.rooms.settle();

    const p2Mid = env.parts[0].snapshot().seats.find((s) => s.memberId === p2Id);
    assert.equal(p2Mid.control, 'human', 'unlocked lobby must not auto-takeover offline human');
    assert.equal(p2Mid.takeover, false);

    env.people[1].connect();
    await env.rooms.settle();
    const p2Back = env.parts[0].snapshot().seats.find((s) => s.memberId === p2Id);
    assert.equal(p2Back.control, 'human');
    assert.equal(p2Back.pendingReturn, false, 'returned before lock() must not be stuck in pendingReturn');

    // P3 goes offline before lock() and stays offline when lock() runs
    env.people[2].disconnect();
    await env.advance(16_000);
    await env.rooms.settle();

    await env.parts[0].lock();
    await env.rooms.settle();

    const p2Locked = env.parts[0].snapshot().seats.find((s) => s.memberId === p2Id);
    const p3Locked = env.parts[0].snapshot().seats.find((s) => s.memberId === p3Id);
    assert.equal(p2Locked.control, 'human', 'online human starts match under human control');
    assert.equal(p2Locked.takeover, false);
    assert.equal(p3Locked.control, 'ai', 'still-offline human gets AI takeover upon lock()');
    assert.equal(p3Locked.takeover, true);
  } finally {
    env.cleanup();
  }
});

test('rematch rules: host-only next(), private rematch wish with auto-resend on host change, finishRound restores presence by default, and room:end.next rejoin', async () => {
  const env = await setupRoom(4, {
    humans: 3,
    spectators: 1,
    seatOptions: { hiddenInfo: true },
  });
  try {
    const p1Id = env.people[0].sdk.room.info().self;
    const p2Id = env.people[1].sdk.room.info().self;
    const p3Id = env.people[2].sdk.room.info().self;

    // 1. Lock in hidden-info mode -> presence is 'lead'
    await env.parts[0].lock({ aiFill: true });
    await env.rooms.settle();
    assert.equal(env.people[0].sdk.room.info().presence, 'lead');

    // 2. finishRound({ restorePresence: false }) keeps presence hidden when card explicitly opts out
    await env.parts[0].finishRound({ restorePresence: false });
    await env.rooms.settle();
    assert.equal(env.people[0].sdk.room.info().presence, 'lead');

    // 3. finishRound() (default) restores presence to 'everyone' and hideOffline to false so host handover does not wait 10 min!
    await env.parts[0].finishRound();
    await env.rooms.settle();
    assert.equal(env.people[0].sdk.room.info().presence, 'everyone');
    assert.equal(env.parts[0].snapshot().hideOffline, false);

    // 4. Button capabilities: only host canStartRematch; non-host players canRequestRematch; spectator CANNOT!
    assert.equal(env.parts[0].snapshot().rematch.canStartRematch, true);
    assert.equal(env.parts[1].snapshot().rematch.canStartRematch, false);
    assert.equal(env.parts[1].snapshot().rematch.canRequestRematch, true);
    assert.equal(env.parts[3].snapshot().rematch.canRequestRematch, false);
    await assert.rejects(() => env.parts[3].wantRematch(true), (err) => err?.code === 'NOT_ALLOWED');

    // 5. P2 & P3 click "我想再來一局" -> sent ONLY to host P1 (P3 does NOT see P2's wish!)
    await env.parts[1].wantRematch(true);
    await env.rooms.settle();
    assert.deepEqual(env.parts[0].snapshot().rematch.wishes, [p2Id]);
    assert.equal(env.parts[1].snapshot().rematch.selfWantsRematch, true);
    assert.deepEqual(env.parts[2].snapshot().rematch.wishes, []);

    await env.parts[2].wantRematch(true);
    await env.rooms.settle();
    assert.deepEqual(new Set(env.parts[0].snapshot().rematch.wishes), new Set([p2Id, p3Id]));

    // 6. Host P1 leaves -> remaining player becomes new host and AUTOMATICALLY receives the other player's re-sent wish!
    await env.people[0].sdk.room.leave();
    await env.rooms.settle();
    const newHostIdx = env.people.findIndex((p, i) => i > 0 && p.sdk.room.info()?.host === p.sdk.room.info()?.self);
    assert.ok(newHostIdx === 1 || newHostIdx === 2, 'a remaining player must become new host');
    const otherPlayerIdx = newHostIdx === 1 ? 2 : 1;
    const otherPlayerId = env.people[otherPlayerIdx].sdk.room.info().self;
    assert.deepEqual(
      env.parts[newHostIdx].snapshot().rematch.wishes,
      [otherPlayerId],
      'remaining player rematch wish MUST auto-resend to the new host!',
    );

    // 7. New host opens next room -> other player sees latest info.next and follows via joinRematch()
    const otherPerson = env.people[otherPlayerIdx];
    const otherPart = env.parts[otherPlayerIdx];
    const nextRes = await env.parts[newHostIdx].startRematch({ missingPolicy: 'ai' });
    await env.rooms.settle();
    assert.equal(otherPart.snapshot().rematch.nextRoomCode, nextRes.nextRoomCode);
    assert.equal(otherPart.snapshot().rematch.canFollowRematch, true);

    const joinRes = await otherPart.joinRematch({ missingPolicy: 'ai' });
    await env.rooms.settle();
    assert.equal(joinRes.nextRoomCode, nextRes.nextRoomCode);
    assert.equal(otherPerson.sdk.room.info().code, nextRes.nextRoomCode);
    assert.ok(p1Id && p2Id && p3Id);
  } finally {
    env.cleanup();
  }
});

test('room:end { next }: disconnected member returning after old room ends joins via room:end.next', async () => {
  const env = await setupRoom(3, { humans: 2, spectators: 0 });
  try {
    // Host P1 opens next room, P2 is briefly disconnected, host ends old room -> P2 reconnects and gets room:end { next }
    const res1 = await env.parts[0].startRematch({ missingPolicy: 'ai' });
    await env.rooms.settle();
    assert.equal(env.parts[1].snapshot().rematch.nextRoomCode, res1.nextRoomCode);

    // P2 is now alone in old room and becomes host of old room; if old room ends (e.g. host P2 calls end() or room closes),
    // Simulate room:end carrying `next` by ending while disconnected -> check joinRematch uses endedNextCode!
    env.people[1].disconnect();
    await env.advance(10_000);
    // Reconnect P2; if old room still exists, end it as P2 so room:end { next } fires, then call joinRematch()!
    env.people[1].connect();
    await env.rooms.settle();
    if (env.people[1].sdk.room.info()?.code === env.code) {
      await env.people[1].sdk.room.end();
      await env.rooms.settle();
    }
    assert.equal(env.parts[1].snapshot().rematch.nextRoomCode, res1.nextRoomCode);
    assert.equal(env.parts[1].snapshot().rematch.canFollowRematch, true);
    const joined = await env.parts[1].joinRematch({ missingPolicy: 'ai' });
    await env.rooms.settle();
    assert.equal(joined.nextRoomCode, res1.nextRoomCode);
    assert.equal(env.people[1].sdk.room.info().code, res1.nextRoomCode);
  } finally {
    env.cleanup();
  }
});

test('mid-write disconnect/reconnect (room:change/room:lead before microtask NETWORK reject) does not drop pending pump, and repeated failures back off without spinning', async () => {
  // Build a deterministic fake sdk that reproduces the exact room.ts:492-502 ordering:
  // during an in-flight `room.data.write`, sync rejects the write (microtask) AND synchronously
  // emits `room:change` + `room:lead` before the catch microtask runs.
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
  let failMode = 'race-once'; // 'race-once' -> 'ok' -> 'always-fail'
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
      info: () => ({ code: 'RACE1', self: 'm1', host: 'm1', capacity: 4, spectators: 0, presence: 'everyone', next: null }),
      connection: () => 'online',
      members: () => [
        { id: 'm1', name: 'A', spectator: false, presence: 'online', joinedAt: 1 },
        { id: 'm2', name: 'B', spectator: false, presence: 'online', joinedAt: 2 },
      ],
      lead: { get: () => ({ id: 'm1', term: 1, self: true }) },
      now: () => Date.now(),
      update: async () => {},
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
          if (failMode === 'race-once' && writeAttempts === 2) {
            // Pause this in-flight write until we simulate room.ts sync():
            // reject(NETWORK) (microtask) + synchronous room:lead & room:change!
            return new Promise((_resolve, reject) => {
              triggerRace = () => {
                failMode = 'ok';
                const err = new Error('NETWORK');
                err.code = 'NETWORK';
                reject(err); // schedules microtask catch in pump()
                // Synchronously emit room:lead & room:change BEFORE pump()'s catch microtask runs!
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

  const seats = createRoomSeats({ sdk: fakeSdk, count: 4, aiFill: true });
  try {
    // Wait for initial lobby write (writeAttempts === 1)
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(writeAttempts, 1);

    // m2 sends a sit command to move to empty seat_4 -> triggers writeAttempts === 2 (paused mid-write)
    void fakeSdk.room.send({ to: 'lead', data: { $part: 'seats', t: 'sit', seatId: 'seat_4' } });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(writeAttempts, 2);
    assert.ok(triggerRace, 'second write must be in flight');

    // Trigger the exact room.ts disconnect/reconnect race: reject(NETWORK) + sync room:lead/room:change
    triggerRace();
    await new Promise((r) => setTimeout(r, 260));

    // MUST have re-run pump() and committed seat_4 = m2 without any external nudge!
    const seat4 = seats.snapshot().seats.find((s) => s.seatId === 'seat_4');
    assert.equal(seat4?.memberId, 'm2', 'pending pump() after mid-write NETWORK race must not be dropped');

    // Now test persistent NETWORK failures: must back off with intervals (NO hot microtask spin!)
    failMode = 'always-fail';
    const beforeSpin = writeAttempts;
    void fakeSdk.room.send({ to: 'lead', data: { $part: 'seats', t: 'sit', seatId: 'seat_3' } });
    await new Promise((r) => setTimeout(r, 220));
    const attemptsIn220ms = writeAttempts - beforeSpin;
    assert.ok(
      attemptsIn220ms >= 2 && attemptsIn220ms <= 4,
      `expected bounded backoff retries in 220ms (2..4), got ${attemptsIn220ms}`,
    );
  } finally {
    seats.destroy();
  }
});

test('AI-filled seats never expose internal seat_ IDs in default seat.name while preserving explicit labels', async () => {
  const env = await setupRoom(4, { humans: 2, seatOptions: { aiFill: true } });
  try {
    await env.parts[0].setAi('seat_3', true, { label: '學妹' });
    await env.rooms.settle();
    const s3 = env.parts[0].snapshot().seats.find((s) => s.seatId === 'seat_3');
    assert.equal(s3.kind, 'ai');
    assert.equal(s3.name, '學妹');

    await env.parts[0].lock({ aiFill: true });
    await env.rooms.settle();
    const snap = env.parts[0].snapshot();
    const s4 = snap.seats.find((s) => s.seatId === 'seat_4');
    assert.equal(s4.kind, 'ai');
    assert.equal(s4.name, '');
    for (const seat of snap.seats) {
      assert.doesNotMatch(seat.name, /seat_\d+/i, `internal seatId leaked into seat.name: ${seat.name}`);
    }
  } finally {
    env.cleanup();
  }
});
