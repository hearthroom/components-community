// Public-SDK-only multiplayer tests for wolf6: hidden-info ACL isolation, public seq stability,
// atomic end publish, size-limit fallback, daytime slow-AI hints, and DOM ending flows (opening
// spectator Watch sheet + caught-up player typing at end). Uses only a small public `sdk.room` stub.
import test from 'node:test';
import assert from 'node:assert/strict';
import { smallPage } from './support/small-page.mjs';
import { fixture } from '../components/game-core/conformance/fixture.mjs';
import * as core from '../components/game-core/src/index.mjs';
import * as barrier from '../components/game-barrier/src/index.mjs';
import * as table from '../components/multi-context-table/src/index.mjs';
import * as turnUx from '../components/game-turn-ux/src/index.mjs';
import * as roster from '../components/ai-player-roster/src/index.mjs';
import * as dlc from '../components/dlc-manager/src/index.mjs';
import * as seatsMod from '../components/multiplayer-seats/src/index.mjs';
import * as turnsMod from '../components/multiplayer-turns/src/index.mjs';
import * as lobbyMod from '../components/multiplayer-lobby/src/index.mjs';
import {
  createWolfRoom,
  buildPublicSlice,
  buildSeatSlice,
  assembleSeatView,
} from '../cards/wolf6/room.mjs';
import { autoMove, seatView } from '../cards/wolf6/rules.mjs';
import { beatsOf } from '../cards/wolf6/facts.mjs';
import { words } from '../cards/wolf6/model.mjs';
import * as S from '../cards/wolf6/status.mjs';
import { play } from '../cards/wolf6/app.mjs';
import { HOLD_MS } from '../cards/wolf6/party.mjs';

const PARTS = {
  core,
  barrier,
  'multi-context-table': table,
  'game-turn-ux': turnUx,
  'ai-player-roster': roster,
  'dlc-manager': dlc,
  'multiplayer-seats': seatsMod,
  'multiplayer-turns': turnsMod,
  'multiplayer-lobby': lobbyMod,
};

const FAST_NIGHT = {
  guard: 400,
  wolvesRound: 400,
  wolvesPerSeat: 200,
  witch: 400,
  seer: 400,
  firstNightStepMs: 400,
};

const LANGS = ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clone = (v) => (v === undefined ? undefined : structuredClone(v));

/** Minimal in-memory `sdk.room` stub implementing only the public room contract. */
function createPublicRoomStub({ code = 'WOLF000001', now = 1_700_000_000_000 } = {}) {
  let clock = now;
  let verSeq = 1;
  let msgSeq = 1;
  let leadId = null;
  let presence = 'everyone';
  let locked = false;
  const members = new Map();
  const entries = new Map(); // key -> { value, version, readers }
  const messages = [];
  const listeners = new Map(); // memberId -> Map(ev, Set(fn))
  let writeHook = null;

  const canRead = (memberId, readers) => {
    if (readers === 'everyone') return true;
    if (readers === 'lead') return memberId === leadId;
    return Array.isArray(readers) && readers.includes(memberId);
  };

  const emitTo = (memberId, ev, payload) => {
    const map = listeners.get(memberId);
    if (!map) return;
    for (const fn of [...(map.get(ev) ?? [])]) fn(clone(payload));
  };

  const infoFor = (id) => ({
    code,
    self: id,
    host: [...members.values()][0]?.id ?? id,
    capacity: 6,
    spectators: 4,
    locked,
    graceSeconds: 45,
    leadSeconds: 10,
    presence,
    leadMode: 'auto',
    leadPaused: false,
    dataWriters: 'lead',
    createdAt: now,
    endsAt: now + 86_400_000,
    closingAt: null,
    next: null,
  });

  const membersList = () => [...members.values()].map((m) => ({
    id: m.id,
    name: m.name,
    avatarUrl: '',
    spectator: m.spectator,
    presence: m.online ? 'online' : 'offline',
    awayAt: null,
    muted: false,
    joinedAt: m.joinedAt,
  }));

  function addMember(id, name, { spectator = false } = {}) {
    const m = { id, name, spectator, online: true, joinedAt: clock + members.size };
    members.set(id, m);
    if (!spectator && !leadId) leadId = id;
    listeners.set(id, new Map());

    const roomApi = {
      pending: () => null,
      info: () => (m.online ? infoFor(id) : null),
      members: () => membersList(),
      connection: () => (m.online ? 'online' : 'reconnecting'),
      limits: () => ({ valueBytes: 262144, dataBytes: 1048576, changesPerWrite: 64 }),
      link: () => `https://example.invalid/room/${code}`,
      now: () => clock,
      async open() {},
      async update(opts = {}) {
        if (opts.locked !== undefined) locked = Boolean(opts.locked);
        if (opts.presence !== undefined) presence = opts.presence;
        for (const [mid, mem] of members) {
          if (mem.online) emitTo(mid, 'room:change', { connection: 'online', info: infoFor(mid), members: membersList() });
        }
      },
      async leave() { m.online = false; },
      lead: {
        get: () => ({ id: leadId, term: 1, self: m.online && leadId === id }),
      },
      data: {
        get(key) {
          const e = entries.get(key);
          return e && canRead(id, e.readers) ? clone(e.value) : undefined;
        },
        keys() {
          return [...entries.entries()].filter(([, e]) => canRead(id, e.readers)).map(([k]) => k);
        },
        version(key) {
          const e = entries.get(key);
          return e && canRead(id, e.readers) ? e.version : null;
        },
        async set(key, value, opts = {}) {
          const res = await roomApi.data.write([{ key, value, ...opts }]);
          return { version: res.versions[key] };
        },
        async remove(key, opts = {}) {
          await roomApi.data.write([{ key, remove: true, ...opts }]);
        },
        async write(changes = []) {
          if (!m.online) throw Object.assign(new Error('offline'), { code: 'NETWORK' });
          if (m.spectator || id !== leadId) throw Object.assign(new Error('not lead'), { code: 'NOT_ALLOWED' });
          if (typeof writeHook === 'function') await writeHook(changes);

          // Atomic validation phase
          for (const ch of changes) {
            const cur = entries.get(ch.key);
            if (ch.ifVersion !== undefined && !(ch.remove && !cur)) {
              if ((cur?.version ?? null) !== ch.ifVersion) {
                throw Object.assign(new Error('version mismatch'), { code: 'OUTDATED', data: { key: ch.key } });
              }
            }
          }

          // Atomic apply phase
          const versions = {};
          const touched = [];
          for (const ch of changes) {
            const prev = entries.get(ch.key);
            if (ch.remove) {
              entries.delete(ch.key);
              versions[ch.key] = null;
              if (prev) touched.push({ key: ch.key, prev, next: null });
            } else {
              const next = {
                value: clone(ch.value),
                version: `v${verSeq++}`,
                readers: ch.readers ?? prev?.readers ?? 'everyone',
              };
              entries.set(ch.key, next);
              versions[ch.key] = next.version;
              touched.push({ key: ch.key, prev, next });
            }
          }
          for (const { key, prev, next } of touched) {
            for (const [mid, mem] of members) {
              if (!mem.online) continue;
              const nowCan = Boolean(next && canRead(mid, next.readers));
              const prevCan = Boolean(prev && canRead(mid, prev.readers));
              if (!nowCan && !prevCan) continue;
              emitTo(mid, 'room:data', {
                key,
                version: nowCan ? next.version : null,
                value: nowCan ? clone(next.value) : undefined,
              });
            }
          }
          return { versions };
        },
      },
      async send({ text, data, to = 'everyone', keep = true } = {}) {
        const seq = keep ? msgSeq++ : null;
        const msg = { seq, from: id, by: null, to: clone(to), text: text ?? '', data: clone(data) };
        if (keep) messages.push(msg);
        for (const [mid, mem] of members) {
          if (!mem.online) continue;
          const ok = to === 'everyone' || (to === 'lead' && mid === leadId) || (Array.isArray(to) && to.includes(mid));
          if (ok) emitTo(mid, 'room:message', msg);
        }
        return { seq };
      },
      async forward(seq, to) {
        const orig = messages.find((x) => x.seq === seq);
        if (!orig) throw Object.assign(new Error('missing'), { code: 'INVALID_ARGS' });
        const fwd = { ...clone(orig), seq: msgSeq++, by: id, to: clone(to) };
        messages.push(fwd);
        return { seq: fwd.seq };
      },
      async messages({ after = 0, limit = 200 } = {}) {
        const items = messages.filter((msg) => {
          if (msg.seq <= after) return false;
          return msg.to === 'everyone' || (msg.to === 'lead' && id === leadId) || (Array.isArray(msg.to) && msg.to.includes(id));
        }).slice(0, limit);
        return { items: clone(items), more: false };
      },
    };

    const sdk = {
      room: roomApi,
      capabilities: () => ({ contexts: true, saves: true, rooms: true, roomAi: false }),
      on(ev, fn) {
        const map = listeners.get(id);
        if (!map.has(ev)) map.set(ev, new Set());
        map.get(ev).add(fn);
        return () => map.get(ev)?.delete(fn);
      },
    };
    return {
      id,
      sdk,
      disconnect() {
        m.online = false;
        if (leadId === id) {
          leadId = [...members.values()].find((x) => x.online && !x.spectator)?.id ?? null;
        }
      },
    };
  }

  return {
    addMember,
    advance(ms) { clock += ms; },
    setWriteHook(fn) { writeHook = fn; },
    getEntry(key) { return entries.get(key); },
  };
}

function makeThoughtAiDriver() {
  return ({ action, auto, seat }) => {
    if (!auto) return null;
    const args = structuredClone(auto.args);
    if ((action.kind === 'speak' || action.kind === 'night') && typeof args.privateNote === 'string') {
      args.privateNote = `${seat} inner thought`;
    }
    return { name: auto.name, args };
  };
}

function wrapAppSdk(roomSdk, body) {
  const f = fixture({ stored: new Map() });
  const box = document.createElement('div');
  body.append(box);
  const on = (ev, fn) => (ev.startsWith('room:') ? roomSdk.on(ev, fn) : f.sdk.on(ev, fn));
  return {
    ...f.sdk,
    on,
    capabilities: () => ({ contexts: true, saves: true, rooms: true, roomAi: false }),
    user: { get: () => ({ locale: 'zh-Hant' }) },
    stage: { el: () => box, open() {}, close() {}, visible: () => true },
    workshop: { list: async () => ({ items: [] }) },
    context: { ...f.sdk.context, models: async () => [], showRunning: async () => {} },
    room: roomSdk.room,
    emitLocal: f.emit,
  };
}

async function driveSingleHumanMatchToEnd(stub, ctrl, { onStep = null } = {}) {
  for (let i = 0; i < 400; i++) {
    await ctrl.tick();
    const doc = ctrl.leadState();
    if (!doc) break;
    if (onStep) await onStep(doc);
    if (doc.state.phase === 'end' && !doc.nightPlan) break;
    if (doc.nightPlan) {
      stub.advance(500);
      await ctrl.tick();
      const v = ctrl.view();
      if (v?.myTurn?.kind === 'night') {
        const mv = autoMove(doc.state);
        await ctrl.act('night_choice', {
          use: v.myTurn.why === 'wolves' ? 'kill' : 'pass',
          target: mv?.args?.target ?? null,
        });
      }
      continue;
    }
    const v = ctrl.view();
    if (v?.myTurn) {
      if (v.myTurn.kind === 'run') await ctrl.act('run', { join: false });
      else if (v.myTurn.kind === 'speak') await ctrl.act('speak', { text: 'pass' });
      else if (v.myTurn.kind === 'vote') await ctrl.act('vote', { target: v.myTurn.cands?.find((x) => x !== v.viewer) ?? null });
      else if (v.myTurn.kind === 'choose') await ctrl.act('choose', { target: null, dir: 1 });
    } else {
      stub.advance(1000);
    }
  }
}

test('lobby members, AI seats and private views follow the draw across a reload and a new deal', async (t) => {
  const stub = createPublicRoomStub();
  const host = stub.addMember('host', 'Host');
  const guest = stub.addMember('guest', 'Guest');
  const seats = seatsMod.createRoomSeats({ sdk: host.sdk, aiFill: true });
  const game = createWolfRoom({ sdk: host.sdk, table, seats });
  t.after(() => { game.destroy(); seats.destroy(); });
  await seats.lock({ aiFill: true });
  const config = { players: 6, level: 'standard', seed: 'same-role-draw' };
  // Swap the first lobby seat with 6 and the second with 3.
  await game.startMatch({ ...config, seatRng: (n) => n === 6 ? 0 : n === 3 ? 1 : n - 1 });
  const first = game.leadState();
  assert.deepEqual(first.seatMembers, { seat_6: host.id, seat_3: guest.id });
  assert.equal(game.view().viewer, 'seat_6');
  assert.deepEqual(game.view().seatNames, { seat_6: 'Host', seat_3: 'Guest' });
  assert.equal(guest.sdk.room.data.get('wolf.seat.host'), undefined);
  const reload = createWolfRoom({ sdk: guest.sdk, table });
  t.after(() => reload.destroy());
  assert.equal(reload.view().viewer, 'seat_3');
  assert.equal(reload.view().role, first.state.secret.roles.seat_3);
  const observer = stub.addMember('observer', 'Watcher', { spectator: true });
  assert.deepEqual(observer.sdk.room.data.get('wolf.public').seatNames, game.view().seatNames);
  assert.equal(observer.sdk.room.data.get('wolf.seat.guest'), undefined);
  await game.startMatch({ ...config, seatRng: (n) => n - 1 });
  assert.equal(game.view().viewer, 'seat_1');
  assert.equal(reload.view().viewer, 'seat_2');
  assert.deepEqual(game.leadState().state.secret.roles, first.state.secret.roles);
});

test('public-SDK stub: zero pre-end leaks, stable public seq across thought reveal, and atomic end publish for opening spectator', async () => {
  const stub = createPublicRoomStub();
  const host = stub.addMember('m_host', 'Host');
  const spec = stub.addMember('m_spec', 'Spec', { spectator: true });

  const specEvents = [];
  spec.sdk.on('room:data', (ev) => specEvents.push(clone(ev)));

  let disconnectedAtEnd = false;
  let preEndSpecBeats = null;
  const hostCtrl = createWolfRoom({
    sdk: host.sdk,
    table,
    nightTiming: FAST_NIGHT,
    idlePromptMs: null,
    dayStepMs: 5000,
    now: () => host.sdk.room.now(),
    aiDriver: makeThoughtAiDriver(),
    onAfterStateWrite: async ({ doc }) => {
      if (!disconnectedAtEnd && doc.state.phase === 'end' && !doc.nightPlan) {
        disconnectedAtEnd = true;
        host.disconnect();
      }
    },
  });
  const specCtrl = createWolfRoom({
    sdk: spec.sdk,
    table,
    now: () => spec.sdk.room.now(),
  });

  await hostCtrl.startMatch({
    players: 6,
    level: 'standard',
    lang: 'zh-Hant',
    seed: 'public-atomic-1',
    dealMs: 200,
    seatRng: (bound) => bound - 1,
    seatMembers: { seat_1: host.id },
    allowAiSeats: true,
  });

  await driveSingleHumanMatchToEnd(stub, hostCtrl, {
    onStep: (doc) => {
      if (doc.state.phase === 'day' && !doc.nightPlan) {
        const sv = specCtrl.view();
        if (beatsOf(sv).length >= 3) {
          preEndSpecBeats = beatsOf(sv).map((e) => ({ seq: e.seq, kind: e.kind, act: e.action?.kind ?? null }));
        }
      }
    },
  });

  assert.equal(disconnectedAtEnd, true, 'Sole human lead disconnected right after atomic end write');
  assert.ok(preEndSpecBeats && preEndSpecBeats.length >= 3);

  // ACL & pre-end privacy checks
  for (const ev of specEvents) {
    assert.ok(!ev.key.endsWith('.state'), 'Spectator must never receive lead-only state');
    assert.ok(!ev.key.endsWith('.pub'), 'Spectator must never receive lead-only tracker');
    assert.ok(!ev.key.includes('.seat.'), 'Spectator must never receive seat private slice');
    if (ev.key === 'wolf.public' && ev.value && ev.value.phase !== 'end') {
      assert.equal(ev.value.revealed, null);
      assert.equal(ev.value.winner, null);
      assert.equal(ev.value.log, null);
      assert.equal('thoughts' in ev.value, false, 'Pre-end wolf.public must not include thoughts');
      assert.ok(!ev.value.table.events.some((e) => e.kind === 'thought'));
    }
  }
  assert.equal(stub.getEntry('wolf.state').readers, 'lead');
  assert.equal(stub.getEntry('wolf.pub').readers, 'lead');
  assert.equal(stub.getEntry('wolf.public').readers, 'everyone');
  assert.deepEqual(stub.getEntry(`wolf.seat.${host.id}`).readers, [host.id]);

  // Spectator received ending atomically despite immediate lead disconnect, with stable public seqs
  const specEnd = specCtrl.view();
  assert.equal(specEnd.phase, 'end');
  assert.equal(Object.keys(specEnd.revealed ?? {}).length, 6);
  assert.ok(specEnd.table.events.some((e) => e.kind === 'thought'), 'End view reveals AI thoughts');
  const afterSpecBeats = beatsOf(specEnd).slice(0, preEndSpecBeats.length)
    .map((e) => ({ seq: e.seq, kind: e.kind, act: e.action?.kind ?? null }));
  assert.deepEqual(afterSpecBeats, preEndSpecBeats, 'Public beat seqs must stay stable at phase=end');

  // Bit-for-bit parity with seatView()
  const finalState = stub.getEntry('wolf.state').value.state;
  const pub = buildPublicSlice(finalState);
  assert.deepEqual(assembleSeatView(pub, null), seatView(finalState, null));
  assert.deepEqual(assembleSeatView(pub, buildSeatSlice(finalState, 'seat_1')), seatView(finalState, 'seat_1'));

  hostCtrl.destroy();
  specCtrl.destroy();
});

test('public-SDK stub: end-of-match LIMIT_REACHED drops AI thoughts and still publishes ending', async () => {
  const stub = createPublicRoomStub();
  const host = stub.addMember('m_host', 'Host');
  const spec = stub.addMember('m_spec', 'Spec', { spectator: true });

  let rejectedOnce = false;
  stub.setWriteHook((changes) => {
    const hasEndThoughts = changes.some((c) => c.key === 'wolf.public' && c.value?.phase === 'end' && (c.value?.thoughts?.length ?? 0) > 0);
    if (hasEndThoughts) {
      rejectedOnce = true;
      throw Object.assign(new Error('too large'), { code: 'LIMIT_REACHED' });
    }
  });

  const hostCtrl = createWolfRoom({
    sdk: host.sdk,
    table,
    nightTiming: FAST_NIGHT,
    idlePromptMs: null,
    dayStepMs: 5000,
    now: () => host.sdk.room.now(),
    aiDriver: makeThoughtAiDriver(),
  });
  const specCtrl = createWolfRoom({ sdk: spec.sdk, table, now: () => spec.sdk.room.now() });

  await hostCtrl.startMatch({
    players: 6,
    level: 'standard',
    lang: 'zh-Hant',
    seed: 'public-size-fallback-1',
    dealMs: 200,
    seatRng: (bound) => bound - 1,
    seatMembers: { seat_1: host.id },
    allowAiSeats: true,
  });
  await driveSingleHumanMatchToEnd(stub, hostCtrl);

  assert.equal(rejectedOnce, true, 'Simulated LIMIT_REACHED on end write with thoughts');
  assert.equal(specCtrl.view().phase, 'end', 'Ending must still publish after stripping thoughts');
  assert.equal(Object.keys(specCtrl.view().revealed ?? {}).length, 6);
  assert.equal(specCtrl.view().table.events.some((e) => e.kind === 'thought'), false);

  hostCtrl.destroy();
  specCtrl.destroy();
});

test('slowAiDayTarget & roomSlowRow cover daytime steps across all 5 languages without leaking hidden actors', () => {
  const base = {
    phase: 'day',
    seats: ['seat_1', 'seat_2', 'seat_3', 'seat_4', 'seat_5', 'seat_6'],
    humans: ['seat_1', 'seat_2'],
    voted: ['seat_1', 'seat_2'],
    myTurn: null,
  };
  const speaking = { ...base, step: { kind: 'speak', order: ['seat_3'], at: 0 } };
  const reading = { page: { v: 'read' } };
  const ai = { hasAiSeats: true, aiStatus: 'ready' };
  assert.equal(S.slowAiDayTarget(speaking, reading, ai), null);
  assert.deepEqual(S.slowAiDayTarget(speaking, reading, { ...ai, caughtUp: true }), { seat: 3 });
  assert.deepEqual(
    S.slowAiDayTarget({ ...base, step: { kind: 'vote', order: ['seat_1', 'seat_2', 'seat_3'], at: 2 } }, { night: false, page: { v: 'voting' } }, { hasAiSeats: true, aiStatus: 'ready' }),
    { seat: 0 }
  );
  assert.deepEqual(
    S.slowAiDayTarget({ ...base, step: { kind: 'choose', why: null, seat: null } }, { night: false, page: { v: 'wait' }, next: 0 }, { hasAiSeats: true, aiStatus: 'ready' }),
    { seat: 0 }
  );
  assert.equal(
    S.slowAiDayTarget({ ...base, phase: 'night', step: null }, { night: true, page: { v: 'night' } }, { hasAiSeats: true, aiStatus: 'ready' }),
    null
  );
  for (const lang of LANGS) {
    const w = words(lang);
    const leadRow = S.roomSlowRow(45, 0, { self: true, name: 'Host' }, w);
    const specRow = S.roomSlowRow(45, 0, { self: false, name: 'Host' }, w);
    assert.ok(leadRow && !leadRow.title.includes('{seat}'));
    assert.deepEqual(leadRow.main, ['roomstop', 'top.stop']);
    assert.equal(specRow.main, null);
  }
});

test('app.mjs DOM (public-SDK stub): opening spectator Watch sheet auto-closes to ending, and typing during 1-beat end advances after blur', async () => {
  const stub = createPublicRoomStub();
  const host = stub.addMember('m_host', 'Host');
  const p2 = stub.addMember('m_p2', 'P2');
  const spec = stub.addMember('m_spec', 'Spec', { spectator: true });

  const seats0 = seatsMod.createRoomSeats({ sdk: host.sdk, aiFill: true, takeoverOnOffline: true });
  const turns0 = turnsMod.createRoomTurns({ sdk: host.sdk, idleRoundsBeforePause: null });
  const ctrl0 = createWolfRoom({
    sdk: host.sdk,
    table,
    seats: seats0,
    turns: turns0,
    nightTiming: FAST_NIGHT,
    idlePromptMs: null,
    dayStepMs: 60_000,
    now: () => host.sdk.room.now(),
    aiDriver: makeThoughtAiDriver(),
  });

  await seats0.lock({ aiFill: true });
  await ctrl0.startMatch({
    players: 6,
    level: 'standard',
    lang: 'zh-Hant',
    seed: 'public-dom-1',
    dealMs: 200,
    seatRng: (bound) => bound - 1,
    seatMembers: { seat_1: host.id, seat_2: p2.id },
    allowAiSeats: true,
  });

  // Drive to Day 1 speaking
  for (let i = 0; i < 60; i++) {
    await ctrl0.tick();
    const doc = ctrl0.leadState();
    if (doc.state.phase === 'day' && !doc.nightPlan && doc.state.step?.kind === 'speak') break;
    if (doc.nightPlan) {
      stub.advance(500);
      await ctrl0.tick();
      if (ctrl0.view()?.myTurn?.kind === 'night') {
        const mv = autoMove(doc.state);
        await ctrl0.act('night_choice', { use: ctrl0.view().myTurn.why === 'wolves' ? 'kill' : 'pass', target: mv?.args?.target ?? null });
      }
    }
  }

  // 1) Mount opening spectator with Watch sheet open on mobile
  const specPage = smallPage(new Map());
  const specSdk = wrapAppSdk(spec.sdk, specPage.body);
  // 2) Mount caught-up seated player (P2) typing in #wf-ta
  const p2View = assembleSeatView(p2.sdk.room.data.get('wolf.public'), p2.sdk.room.data.get(`wolf.seat.${p2.id}`));
  const lastSeq = beatsOf(p2View).at(-1)?.seq ?? 0;
  const p2Store = new Map([[`wolf6:match:${p2.id}`, JSON.stringify({
    runId: p2View.table.runId, marks: {}, memo: {}, lines: [], draft: 'my draft', guesses: [], peek: false,
    pages: { seen: lastSeq, at: 'live' }, night: null, labels: {}, showMarks: true, pace: [], pack: 0, entered: true,
  })]]);
  const realNow = Date.now;
  let fakeNow = realNow();
  Date.now = () => fakeNow;

  const p2Page = smallPage(p2Store);
  const p2Sdk = wrapAppSdk(p2.sdk, p2Page.body);
  try {
    await play(specSdk, { version: 1, assets: {} }, (k) => PARTS[k]);
    await wait(250);
    const watchBtn = specPage.body.querySelector('[data-a="watch"]');
    assert.ok(watchBtn, 'Spectator sees Watch button on Day 1');
    watchBtn.click();
    await wait(250);
    assert.equal(specPage.body.querySelector('#wf-sheet').hidden, false);

    await play(p2Sdk, { version: 1, assets: {} }, (k) => PARTS[k]);
    await wait(250);
    const ta = p2Page.body.querySelector('#wf-ta');
    ta.focus();
    assert.equal(p2Page.body.ownerDocument.activeElement, ta);

    // Publish a 1-beat end (e.g. final wolf explodes -> phase='end')
    const pub = clone(host.sdk.room.data.get('wolf.public'));
    const maxSeq = pub.table.events.at(-1)?.seq ?? 0;
    pub.phase = 'end';
    pub.winner = 'good';
    pub.step = null;
    pub.revealed = Object.fromEntries(pub.seats.map((id, idx) => [id, idx < 2 ? 'wolf' : 'villager']));
    pub.log = [];
    pub.thoughts = [];
    pub.table.events.push({
      seq: maxSeq + 1, round: pub.day, phase: 'day', channel: 'public',
      speaker: 'seat_5', kind: 'event', text: '', target: 'seat_5',
      action: { kind: 'explode', target: 'seat_5', meta: {} },
    });
    await host.sdk.room.data.write([{ key: 'wolf.public', value: pub, readers: 'everyone' }]);
    await wait(300);

    // Spectator: Watch sheet closed, lands on ending; opening Records shows Table tab and stays open
    assert.equal(specPage.body.querySelector('#wf-sheet').hidden, true);
    assert.ok(specPage.body.querySelector('#wf-roles'), 'Spectator auto-advances to ending');
    specPage.body.querySelector('[data-a="rec"]').click();
    await wait(250);
    assert.equal(specPage.body.querySelector('#wf-sheet').hidden, false);
    assert.doesNotMatch(specPage.body.querySelector('#wf-sheet').textContent, /終局對答案/);

    // Typing player: keeps draft while focused, then blurs -> sees final beat -> auto-advances to ending after HOLD_MS
    assert.equal(ta.value, 'my draft');
    ta.blur();
    await wait(300);
    assert.equal(Boolean(p2Page.body.querySelector('#wf-roles')), false, 'Shows final beat before ending');
    fakeNow += HOLD_MS + 500;
    await wait(350);
    assert.ok(p2Page.body.querySelector('#wf-roles'), 'Advances to ending after blur + HOLD_MS');
  } finally {
    Date.now = realNow;
    p2Sdk.emitLocal('dispose', {});
    specSdk.emitLocal('dispose', {});
    p2Page.undo();
    specPage.undo();
    ctrl0.destroy();
    seats0.destroy();
    turns0.destroy();
  }
});

test('Play with friends creates a room from the opening screen and shows the lobby', async (t) => {
  const page = smallPage(new Map());
  const stub = createPublicRoomStub();
  const host = stub.addMember('host', 'Host');
  const sdk = wrapAppSdk(host.sdk, page.body);
  t.after(() => { sdk.emitLocal('dispose', {}); page.undo(); });
  const room = sdk.room;
  const calls = [];
  sdk.room = {
    ...room, info: () => null, members: () => [], connection: () => 'closed',
    lead: { get: () => ({ id: null, term: 0, self: false }) },
    async create(options) {
      calls.push(options);
      Object.assign(sdk.room, room);
      await room.update();
      return room.info();
    },
  };
  await play(sdk, { version: 1, assets: {} }, (k) => PARTS[k]);
  await wait(250);
  page.body.querySelector('[data-key="together"]').click();
  await wait(250);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].capacity, 6);
  assert.ok(page.body.querySelector('[data-key="invite"]'));
  assert.ok(page.body.querySelector('.hr-room-lobby'));
  stub.addMember('friend', 'Guest');
  await room.update();
  await wait(250);
  assert.ok(page.body.querySelector('[data-key="start"]'));
});
