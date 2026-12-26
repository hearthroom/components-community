import test, { beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRoomSeats } from '../../multiplayer-seats/src/index.mjs';
import { createRoomTurns } from '../../multiplayer-turns/src/index.mjs';
import { createRoomUiCore } from '../src/core.mjs';
import { createRoomUi } from '../src/index.mjs';
import { ROOM_TEXT } from '../src/copy.mjs';

function loadRoomLocal() {
  if (process.env.ROOM_LOCAL_PATH) return import(pathToFileURL(process.env.ROOM_LOCAL_PATH).href);
  return import(new URL('../../../test/support/room-local.mjs', import.meta.url).href);
}
const { createLocalRooms } = await loadRoomLocal();

// Freeze Date.now() per test so wall-clock jitter under load never drifts simulated room time.
beforeEach(() => mock.timers.enable({ apis: ['Date'], now: 1_700_000_000_000 }));
afterEach(() => mock.timers.reset());

/** People in one room, each with real seats, turns and screen state. Timers only fire through wait(). */
async function table(names, { count = 6, seatOptions = {}, ui = {}, spectators = [], room = {}, rooms: local } = {}) {
  const rooms = createLocalRooms(local);
  const timers = new Set();
  const make = (person) => {
    const { sdk } = person;
    const seats = createRoomSeats({ sdk, count, ...seatOptions });
    const schedule = (fn, ms) => { const t = { fn, at: sdk.room.now() + ms }; timers.add(t); return t; };
    const turns = createRoomTurns({ sdk, hideOffline: false, schedule, cancelSchedule: (t) => timers.delete(t) });
    const core = createRoomUiCore({ sdk, seats, turns, schedule, cancel: (t) => timers.delete(t), ...ui });
    return { person, sdk, seats, turns, core, view: () => core.view() };
  };
  const people = names.map((n) => rooms.person(n));
  const { code } = await people[0].sdk.room.create({ capacity: count, spectators: 4, ...room });
  for (const p of people.slice(1)) await p.sdk.room.join({ code, spectator: spectators.includes(p.name) });
  await rooms.settle();
  const all = people.map(make);
  await rooms.settle();
  const wait = async (ms) => {
    for (let left = ms; left > 0;) {
      const step = Math.min(500, left);
      left -= step;
      rooms.advance(step);
      await rooms.settle();
      const now = people[0].sdk.room.now();
      for (const t of [...timers]) if (t.at <= now) { timers.delete(t); t.fn(); }
      await rooms.settle();
    }
  };
  const by = Object.fromEntries(all.map((x) => [x.person.name, x]));
  return { rooms, code, wait, settle: () => rooms.settle(), timers, make, ...by, close: () => { for (const x of all) { x.core.destroy(); x.seats.destroy(); x.turns.destroy(); x.person.disconnect(); } } };
}
const seatOf = (view, name) => view.seats.find((s) => s.name === name);

test('outside a room there is nothing to draw; the lobby starts once the seats are there', async () => {
  const rooms = createLocalRooms();
  const a = rooms.person('Ann');
  const seats = createRoomSeats({ sdk: a.sdk, count: 4 });
  const core = createRoomUiCore({ sdk: a.sdk, seats });
  assert.equal(core.view().phase, 'none');
  await a.sdk.room.create({ capacity: 4 });
  await rooms.settle();
  assert.equal(core.view().phase, 'lobby');
  assert.deepEqual(core.view().lobby.status, { key: 'lobbyAlone', n: 1, left: 3 });
  assert.equal(core.view().lobby.primary, 'invite');
  core.destroy(); seats.destroy(); a.disconnect();
});

test('host and guest get different buttons, and the status line follows who is seated', async () => {
  const t = await table(['Ann', 'Bo', 'Cy'], { spectators: ['Cy'] });
  try {
    const host = t.Ann.view().lobby, guest = t.Bo.view().lobby, watcher = t.Cy.view().lobby;
    assert.deepEqual(host.status, { key: 'lobbyFill', n: 2, left: 4 });
    assert.equal(host.primary, 'start');
    assert.equal(host.canStart, true);
    assert.equal(guest.primary, null);
    assert.equal(guest.canStand, true);
    assert.equal(guest.hostName, 'Ann');
    assert.equal(watcher.canSit, true);
    assert.deepEqual(host.watching, ['Cy']);
    assert.equal(seatOf(guest, 'Ann').host, true);
    assert.equal(seatOf(guest, 'Bo').self, true);
  } finally { t.close(); }
});

test('without AI in the empty seats a full-table game waits for everyone, an open table does not', async () => {
  const full = await table(['Ann', 'Bo'], { count: 3 });
  assert.equal(full.Ann.view().lobby.fill, true);
  await full.Ann.core.fill(false);
  await full.settle();
  assert.equal(full.Ann.view().lobby.fill, false);
  assert.equal(full.Bo.view().lobby.fill, null, 'only the host can change it');
  assert.equal(full.Bo.view().lobby.status.key, 'lobbyNeed');
  assert.deepEqual(full.Ann.view().lobby.status, { key: 'lobbyNeed', n: 2, left: 1 });
  assert.equal(full.Ann.view().lobby.canStart, false);
  full.close();
  let begun = false;
  const open = await table(['Ann', 'Bo'], { count: 3, ui: { openSeats: true, started: () => begun, onStart: () => { begun = true; } } });
  assert.deepEqual(open.Ann.view().lobby.status, { key: 'lobbyOpen', n: 2, left: 1 });
  assert.equal(open.Ann.view().lobby.canStart, true);
  assert.equal(open.Ann.view().lobby.fill, null);
  await open.Ann.core.start();
  assert.equal(open.Ann.view().phase, 'play');
  assert.equal(open.Ann.seats.snapshot().locked, false, 'the seats stay open');
  open.close();
});

test('starting locks the seats for everyone and leaves the lobby', async () => {
  const t = await table(['Ann', 'Bo']);
  try {
    await t.Ann.core.start();
    await t.settle();
    assert.equal(t.Ann.view().phase, 'play');
    assert.equal(t.Bo.view().phase, 'play');
    assert.equal(t.Bo.seats.snapshot().seats.filter((s) => s.kind === 'ai').length, 4);
  } finally { t.close(); }
});

test('a drop shorter than three seconds is never shown to anyone', async () => {
  const t = await table(['Ann', 'Bo']);
  try {
    t.Bo.person.disconnect();
    await t.settle();
    await t.wait(2500);
    assert.equal(t.Bo.view().strip, null);
    assert.equal(seatOf(t.Ann.view(), 'Bo').dim, false);
    t.Bo.person.connect();
    await t.settle();
    await t.wait(1000);
    assert.equal(t.Bo.view().strip, null, 'nothing was shown, so there is no "back" either');
  } finally { t.close(); }
});

test('after three seconds the dropped player sees a strip, friends only a faded face, then offline', async () => {
  const t = await table(['Ann', 'Bo']);
  try {
    t.Bo.person.disconnect();
    await t.wait(3500);
    assert.deepEqual(t.Bo.view().strip, { kind: 'off', key: 'reconnecting' });
    assert.equal(t.Bo.view().online, false);
    assert.equal(t.Ann.view().strip, null);
    assert.equal(seatOf(t.Ann.view(), 'Bo').dim, true);
    assert.equal(seatOf(t.Ann.view(), 'Bo').offline, false);
    await t.wait(42_500);
    assert.equal(seatOf(t.Ann.view(), 'Bo').offline, true);
    t.Bo.person.connect();
    await t.settle();
    assert.equal(t.Bo.view().strip, null, 'coming back says nothing: the page works again');
    assert.equal(seatOf(t.Ann.view(), 'Bo').dim, false);
  } finally { t.close(); }
});

test('the screen is told to redraw at each threshold without any room event', async () => {
  const t = await table(['Ann', 'Bo']);
  try {
    const seen = [];
    t.Bo.core.subscribe((v) => seen.push(v.strip?.kind ?? null));
    t.Bo.person.disconnect();
    await t.wait(4000);
    assert.equal(seen.at(-1), 'off');
  } finally { t.close(); }
});

test('only the new host is told, since only they can now do more', async () => {
  const t = await table(['Ann', 'Bo', 'Cy']);
  try {
    t.Ann.person.disconnect();
    await t.wait(61_000);
    assert.deepEqual(t.Bo.view().strip, { kind: 'note', key: 'hostSelf' });
    assert.equal(t.Cy.view().strip, null);
    assert.equal(t.Bo.view().lobby.isHost, true);
    await t.wait(6000);
    assert.equal(t.Bo.view().strip, null);
  } finally { t.close(); }
});

const start = async (t, actor = 'seat_2', more = {}) => {
  await t.Ann.core.start();
  await t.settle();
  const order = t.Ann.seats.snapshot().seats.map((s) => ({ id: s.seatId, memberId: s.memberId }));
  const first = order.findIndex((a) => a.id === actor);
  await t.Ann.turns.startStep({ mode: 'sequential', actors: [...order.slice(first), ...order.slice(0, first)], ...more });
  await t.settle();
};

test('waiting for a dropped player counts down to the grace the room really has; only the host can stop waiting', async () => {
  const t = await table(['Ann', 'Bo', 'Cy'], { room: { graceSeconds: 20, leadSeconds: 5 } });
  try {
    await start(t);
    assert.equal(t.Ann.view().hold, null);
    t.Bo.person.disconnect();
    await t.wait(2500);
    assert.equal(t.Ann.view().hold, null);
    await t.wait(2500);
    const hold = t.Ann.view().hold;
    assert.equal(hold.kind, 'away');
    assert.equal(hold.name, 'Bo');
    assert.equal(hold.seconds, 15);
    assert.equal(hold.canSkip, true);
    assert.equal(t.Cy.view().hold.canSkip, false);
    assert.equal(t.Bo.view().hold, null, 'the dropped player has the strip, not a countdown');
    await t.Ann.core.takeOver();
    await t.settle();
    assert.equal(t.Ann.view().hold, null);
    assert.equal(t.Cy.seats.snapshot().seats[1].takeover, true);
  } finally { t.close(); }
});

test('someone who is not up does not make the table wait', async () => {
  const t = await table(['Ann', 'Bo', 'Cy']);
  try {
    await start(t, 'seat_3');
    t.Bo.person.disconnect();
    await t.wait(6000);
    assert.equal(t.Ann.view().hold, null);
  } finally { t.close(); }
});

test('ninety seconds of writing offers the host, and only the host, to let AI play', async () => {
  const t = await table(['Ann', 'Bo', 'Cy']);
  try {
    await start(t);
    await t.wait(89_000);
    assert.equal(t.Ann.view().hold, null);
    await t.wait(2000);
    assert.deepEqual({ ...t.Ann.view().hold }, { kind: 'slow', seatId: 'seat_2', name: 'Bo', canSkip: true, ai: true });
    assert.equal(t.Cy.view().hold, null);
    assert.equal(t.Bo.view().hold, null);
  } finally { t.close(); }
});

test('a step with a deadline shows the shared time left', async () => {
  const t = await table(['Ann', 'Bo']);
  try {
    await start(t, 'seat_2', { durationMs: 20_000 });
    await t.wait(5000);
    const { progress, ...hold } = t.Bo.view().hold;
    assert.deepEqual(hold, { kind: 'deadline', seconds: 15 });
    assert.ok(Math.abs(progress - 0.25) < 0.02, `progress ${progress}`);
  } finally { t.close(); }
});

test('coming back shows what AI did meanwhile, only to that player, until it is closed', async () => {
  const t = await table(['Ann', 'Bo', 'Cy']);
  try {
    await start(t);
    t.Bo.person.disconnect();
    await t.wait(46_000);
    const bo = t.Ann.seats.leadState().seats[1];
    assert.equal(bo.takeover, true);
    await t.Ann.turns.updateActorOwner('seat_2', null, { humanMemberId: bo.memberId });
    await t.Ann.turns.submitForAi('seat_2', { say: 'It is Cy' });
    t.Bo.person.connect();
    await t.settle();
    const recap = t.Bo.view().recap;
    assert.equal(recap.items.length, 1);
    assert.deepEqual(recap.items[0].action, { say: 'It is Cy' });
    assert.equal(recap.returning, true);
    assert.equal(t.Cy.view().recap, null);
    await t.Bo.core.closeRecap();
    await t.settle();
    assert.equal(t.Bo.view().recap, null);
  } finally { t.close(); }
});

test('while presence is hidden nobody can tell from the screen who dropped, was replaced or hosts now', async () => {
  const t = await table(['Ann', 'Bo', 'Cy'], { seatOptions: { hiddenInfo: true } });
  try {
    await start(t, 'seat_2', { hideOffline: true });
    const strip = ({ strip, hold, recap, host }) => JSON.stringify({ strip, hold, recap, host });
    const before = [strip(t.Bo.view()), strip(t.Cy.view())];
    t.Ann.person.disconnect();
    for (let i = 0; i < 63; i++) {
      await t.wait(10_000);
      assert.deepEqual([strip(t.Bo.view()), strip(t.Cy.view())], before, `changed after ${(i + 1) * 10} s`);
    }
    assert.notEqual(t.Bo.sdk.room.info().host, t.Ann.sdk.room.info().self, 'the room itself has a new host by now');
    assert.equal(t.Ann.view().strip.kind, 'off', 'the dropped player still learns about their own line');

    // Someone who starts watching now must not see the news as their seats load.
    const dee = t.rooms.person('Dee');
    await dee.sdk.room.join({ code: t.code, spectator: true });
    const late = t.make(dee), seen = [];
    late.core.subscribe((v) => seen.push(v.strip));
    await t.settle();
    late.core.refresh();
    assert.equal(late.view().host, t.Bo.view().host);
    assert.deepEqual(seen.filter(Boolean), []);
    late.core.destroy(); late.seats.destroy(); late.turns.destroy(); dee.disconnect();
  } finally { t.close(); }
});

test('while presence is hidden, someone who leaves for good changes nothing on anyone else\'s screen, the lead\'s included', async () => {
  for (const begun of [true, false]) {
    const t = await table(['Ann', 'Bo', 'Cy', 'Dee'], { seatOptions: { hiddenInfo: true }, spectators: ['Dee'] });
    try {
      if (begun) await start(t, 'seat_3', { hideOffline: true });
      const shown = () => ['Ann', 'Bo'].map((n) => JSON.stringify(t[n].view()));
      const before = shown();
      await t.Cy.sdk.room.leave();
      await t.settle();
      for (let i = 0; i < 8; i++) { await t.wait(10_000); assert.deepEqual(shown(), before, `${begun ? 'game' : 'lobby'}, ${(i + 1) * 10} s`); }
    } finally { t.close(); }
  }
});

test('hidden presence in the lobby: no fading, no offline mark, no host notice', async () => {
  const t = await table(['Ann', 'Bo', 'Cy'], { seatOptions: { hiddenInfo: true } });
  try {
    t.Ann.person.disconnect();
    await t.wait(70_000);
    const ann = seatOf(t.Cy.view(), 'Ann');
    assert.equal(ann.dim, false);
    assert.equal(ann.offline, false);
    assert.equal(t.Cy.view().strip, null);
  } finally { t.close(); }
});

test('the second window takes over, the first one stops, and can take it back', async () => {
  const t = await table(['Ann', 'Bo']);
  try {
    const other = t.Bo.person.window();
    await other.sdk.room.join({ code: t.code });
    await t.settle();
    assert.equal(t.Bo.view().phase, 'replaced');
    assert.equal(t.Bo.view().strip, null);
    await t.Bo.core.useHere();
    await t.settle();
    assert.equal(t.Bo.view().phase, 'lobby');
    assert.equal(other.sdk.room.connection(), 'replaced');
    other.disconnect();
  } finally { t.close(); }
});

/** A table whose room has shared AI, with the panels each person opened. */
async function aiTable(names, options = {}) {
  const t = await table(names, { count: 4, rooms: { ai: () => 'ok' }, ...options });
  const opened = [];
  for (const n of names) { const { room } = t[n].sdk, open = room.open; t[n].sdk.room.open = (...a) => { opened.push([n, ...a]); return t.refuse ? Promise.reject(Object.assign(new Error(), { code: 'NOT_ALLOWED' })) : open?.(...a); }; }
  return Object.assign(t, { opened, status: async (s) => { t.rooms.ai.setStatus(t.code, s); await t.settle(); }, start: async () => { await t[names[0]].core.start(); await t.settle(); } });
}

test('nobody pays: Start opens the platform page once for the host, and the game says it to everyone', async () => {
  const t = await aiTable(['Ann', 'Bo']);
  try {
    await t.status('needs_payer');
    assert.equal(t.Ann.view().ai, null, 'nothing about paying before the start');
    assert.equal('funding' in t.Ann.view().lobby, false);
    await t.start();
    assert.deepEqual(t.opened, [['Ann', 'payment']]);
    for (const n of ['Ann', 'Bo']) assert.deepEqual(t[n].view().ai, { kind: 'pay' });
    await t.Bo.core.pay();
    assert.deepEqual(t.opened.at(-1), ['Bo', 'payment']);
    await t.status('payer_short');
    assert.deepEqual(t.Bo.view().ai, { kind: 'pay' });
    await t.status('ready');
    assert.equal(t.Bo.view().ai, null);
    await t.status('card_unavailable');
    assert.deepEqual(t.Bo.view().ai, { kind: 'off' });
  } finally { t.close(); }
});

test('somebody pays already, or no AI plays: Start opens nothing', async () => {
  const paid = await aiTable(['Ann', 'Bo']);
  try { await paid.status('ready'); await paid.start(); assert.deepEqual(paid.opened, []); } finally { paid.close(); }
  const full = await aiTable(['Ann', 'Bo'], { count: 2 });
  try {
    await full.status('needs_payer'); await full.start();
    assert.deepEqual(full.opened, []);
    assert.equal(full.Ann.view().ai, null);
    // AI plays for whoever is away, and only then somebody has to pay.
    await full.Ann.seats.setTakeover(seatOf(full.Ann.view(), 'Bo').seatId, true); await full.settle();
    assert.deepEqual(full.Ann.view().ai, { kind: 'pay' });
  } finally { full.close(); }
  const told = await aiTable(['Ann', 'Bo'], { count: 2, ui: { ai: () => 'always' } });
  try { await told.status('needs_payer'); await told.start(); assert.deepEqual(told.opened, [['Ann', 'payment']]); assert.deepEqual(told.Bo.view().ai, { kind: 'pay' }); } finally { told.close(); }
  const none = await table(['Ann', 'Bo'], { count: 4 });
  try { await none.Ann.core.start(); await none.settle(); assert.equal(none.Ann.view().ai, null); } finally { none.close(); }
});

test('a table that hides who dropped: with a person on every seat nothing asks for a payer, not even when AI takes one over', async () => {
  const hidden = { seatOptions: { hiddenInfo: true } };
  const t = await aiTable(['Ann', 'Bo'], { count: 2, ...hidden });
  try {
    await t.status('needs_payer'); await t.start();
    assert.equal(t.Ann.view().phase, 'play');
    assert.deepEqual(t.opened, []);
    const before = JSON.stringify([t.Ann.view().ai, t.Bo.view().ai]);
    assert.equal(before, '[null,null]');
    await t.Ann.seats.setTakeover(seatOf(t.Ann.view(), 'Bo').seatId, true); await t.settle();
    assert.equal(JSON.stringify([t.Ann.view().ai, t.Bo.view().ai]), before, 'a bar now would tell who dropped');
    assert.deepEqual(t.opened, []);
  } finally { t.close(); }
  const mixed = await aiTable(['Ann', 'Bo'], { count: 3, ...hidden });
  try { await mixed.status('needs_payer'); await mixed.start(); assert.deepEqual(mixed.opened, [['Ann', 'payment']]); assert.deepEqual(mixed.Bo.view().ai, { kind: 'pay' }); } finally { mixed.close(); }
});

test('the payment page does not open: the game goes on, and a press says so', async () => {
  const t = await aiTable(['Ann', 'Bo']);
  try {
    t.refuse = true;
    await t.status('needs_payer'); await t.start();
    assert.equal(t.Ann.view().phase, 'play');
    assert.equal(t.Ann.view().ai.error, undefined);
    assert.equal(await t.Ann.core.pay(), false);
    assert.deepEqual(t.Ann.view().ai, { kind: 'pay', error: 'errOther' });
    // Somebody paid, then ran short: the old refusal is not about this any more.
    await t.status('ready'); await t.status('payer_short');
    assert.deepEqual(t.Ann.view().ai, { kind: 'pay' });
  } finally { t.close(); }
});

test('AI gave no answer: only the device that runs the game asks again, the others learn whose it is', async () => {
  let failed = false, asked = 0;
  const t = await aiTable(['Ann', 'Bo'], { ui: { failed: { read: () => failed, retry: () => { asked += 1; failed = false; } } } });
  try {
    await t.status('ready'); await t.start();
    failed = true;
    assert.deepEqual(t.Ann.view().ai, { kind: 'failed', retry: true, name: 'Ann' });
    assert.deepEqual(t.Bo.view().ai, { kind: 'failed', retry: false, name: 'Ann' });
    // Asking again cannot help while nobody pays.
    await t.status('needs_payer');
    assert.deepEqual(t.Bo.view().ai, { kind: 'pay' });
    await t.status('ready');
    await t.Ann.core.askAgain();
    assert.equal(asked, 1);
    assert.equal(t.Ann.view().ai, null);
  } finally { t.close(); }
});

test('after the result, or while nobody plays, nothing is said about AI', async () => {
  let over = false, still = 'active';
  const t = await aiTable(['Ann', 'Bo'], { ui: { over: () => over, idle: { read: () => ({ status: still, promptDeadlineAt: 0 }), resume() {} } } });
  try {
    await t.status('needs_payer'); await t.start();
    still = 'paused';
    assert.equal(t.Ann.view().ai, null);
    still = 'active'; over = true;
    assert.equal(t.Ann.view().ai, null);
  } finally { t.close(); }
});

test('the host picks a table size that never drops a seated player', async () => {
  const t = await table(['Ann', 'Bo', 'Cy'], { count: 4, ui: { sizes: [2, 4, 6] } });
  try {
    assert.deepEqual(t.Ann.view().lobby.sizes, [{ n: 2, on: false, disabled: true }, { n: 4, on: true, disabled: false }, { n: 6, on: false, disabled: false }]);
    assert.equal(t.Bo.view().lobby.sizes, null);
    await t.Ann.core.resize(6);
    await t.settle();
    assert.equal(t.Bo.view().lobby.seats.length, 6);
    assert.equal(t.Bo.sdk.room.info().capacity, 6);
  } finally { t.close(); }
});

test('a press while the line is down is refused at once instead of happening later by itself', async () => {
  const t = await table(['Ann', 'Bo']);
  try {
    t.Bo.person.disconnect();
    await t.settle();
    await t.Bo.core.stand();
    assert.equal(t.Bo.view().busy, null);
    assert.equal(t.Bo.view().error, 'errNetwork');
    t.Bo.person.connect();
    await t.settle();
    assert.equal(t.Bo.view().error, null, 'the message goes away with its cause');
    assert.equal(t.Bo.view().lobby.canStand, true);
    await t.Bo.core.stand();
    await t.settle();
    assert.equal(t.Bo.view().lobby.canSit, true);
  } finally { t.close(); }
});

test('after destroy nothing is scheduled or announced', async () => {
  const t = await table(['Ann', 'Bo']);
  let calls = 0;
  t.Bo.core.subscribe(() => { calls += 1; });
  t.Bo.core.destroy();
  t.Ann.core.destroy();
  t.Bo.person.disconnect();
  await t.wait(5000);
  assert.equal(calls, 0);
  assert.equal(t.timers.size, 0);
  t.close();
});

test('someone who cannot reconnect can still leave', async () => {
  const t = await table(['Ann', 'Bo']);
  try {
    t.Bo.person.disconnect();
    await t.wait(4000);
    assert.equal(await t.Bo.core.leave(), true);
    assert.equal(t.Bo.view().phase, 'none');
    assert.equal(t.Bo.view().error, null);
  } finally { t.close(); }
});

test('leaving works while another press is still being answered', async () => {
  let dealt = false;
  const t = await table(['Ann', 'Ben'], { ui: { started: () => dealt } });
  const starting = t.Ann.core.start();
  await t.settle();
  assert.equal(t.Ann.view().busy, 'start');
  assert.equal(await t.Ann.core.invite(), false, 'any other press waits');
  assert.equal(await t.Ann.core.leave(), true);
  await t.settle();
  assert.equal(t.Ann.sdk.room.info(), null);
  await t.wait(6000);
  await starting;
  assert.equal(t.Ann.view().busy, null);
  t.close();
});

test('a start is over as soon as the card says the game began', async () => {
  let dealt = false;
  const t = await table(['Ann', 'Ben'], { ui: { started: () => dealt } });
  const starting = t.Ann.core.start();
  await t.settle();
  dealt = true; t.Ann.core.refresh();
  assert.equal(await starting, true);
  assert.equal(t.Ann.view().busy, null);
  t.close();
});

const done = { ui: { over: () => true }, room: { spectators: 4 } };
/** A match that was played and is over. */
async function finished(names, extra = {}) {
  const t = await table(names, { ...done, ...extra, ui: { ...done.ui, ...extra.ui } });
  await t[names[0]].seats.lock(); await t.settle();
  return t;
}

test('after the result only the host opens the next room; the others say they want one, and the host sees who', async () => {
  const t = await finished(['Ann', 'Bea', 'Cid']);
  assert.deepEqual(t.Ann.view().rematch, { step: 'open', hostName: 'Ann', wanted: [] });
  assert.equal(t.Bea.view().rematch.step, 'ask');
  await t.Bea.core.wantNext(); await t.settle();
  assert.equal(t.Bea.view().rematch.step, 'asked');
  assert.deepEqual(t.Ann.view().rematch.wanted, ['Bea']);
  assert.deepEqual(t.Cid.view().rematch, { step: 'ask', hostName: 'Ann', wanted: [] }, 'who asked is for the host');
  t.close();
});

test('the others follow into the room the host opened, each when they like', async () => {
  const t = await finished(['Ann', 'Bea', 'Cid']);
  assert.equal(await t.Ann.core.next(), true); await t.settle();
  const code = t.Ann.sdk.room.info().code;
  assert.notEqual(code, t.code);
  assert.equal(t.Ann.sdk.room.info().host, t.Ann.sdk.room.info().self);
  for (const x of [t.Bea, t.Cid]) assert.equal(x.view().rematch.step, 'join');
  assert.equal(t.Bea.view().strip, null, 'who hosts the room that is over is no news');
  await t.Bea.core.next(); await t.settle();
  assert.equal(t.Bea.sdk.room.info().code, code);
  assert.equal(t.Cid.sdk.room.info().code, t.code, 'the result stays for whoever does not follow');
  t.close();
});

test('when the host is gone the next one may open the room', async () => {
  const t = await finished(['Ann', 'Bea', 'Cid']);
  await t.Cid.core.wantNext(); await t.settle();
  t.Ann.person.disconnect(); await t.wait(61_000);
  assert.deepEqual(t.Bea.view().rematch, { step: 'open', hostName: 'Bea', wanted: ['Cid'] });
  t.close();
});

test('someone who watches asks for a seat in the next game and has it there', async () => {
  const t = await table(['Ann', 'Bea', 'Wat'], { spectators: ['Wat'], ui: { over: () => over } }); let over = false;
  await t.Ann.seats.lock(); await t.settle();
  assert.deepEqual(t.Wat.view().watch, { sit: false, asked: false });
  assert.equal(t.Bea.view().watch, null);
  await t.Wat.core.wantNext(true); await t.settle();
  assert.equal(t.Wat.view().watch.asked, true);
  await t.Wat.core.wantNext(false); await t.settle();
  assert.equal(t.Wat.view().watch.asked, false);
  await t.Wat.core.wantNext(true); await t.settle(); over = true;
  assert.equal(t.Wat.view().watch, null);
  assert.equal(t.Wat.view().rematch.step, 'asked');
  await t.Ann.core.next(); await t.settle();
  await t.Wat.core.next(); await t.settle();
  assert.equal(t.Wat.sdk.room.members().find((m) => m.name === 'Wat').spectator, false);
  t.close();
});

test('where friends may sit down after the start, someone who watches takes a free seat at once', async () => {
  const t = await table(['Ann', 'Wat'], { spectators: ['Wat'], ui: { openSeats: true, started: () => true } });
  assert.deepEqual(t.Wat.view().watch, { sit: true, asked: null });
  await t.Wat.core.sit(); await t.settle();
  assert.equal(t.Wat.view().watch, null);
  t.close();
});

test('a room that ends under the result leaves the way out and says why', async () => {
  const t = await finished(['Ann', 'Bea']);
  await t.Ann.sdk.room.end(); await t.settle();
  assert.deepEqual([t.Bea.view().rematch, t.Bea.view().endReason], [{ step: 'gone' }, 'ended']);
  t.close();
});

const LEVEL = { key: 'level', label: 'Level', value: 'mid', options: (size) => ['easy', 'mid', ...(size >= 6 ? ['hard'] : [])].map((value) => ({ value, label: value.toUpperCase() })) };

test('a setting of the card: the host picks, everyone sees it, a smaller table falls back', async () => {
  const t = await table(['Ann', 'Bea'], { ui: { sizes: [4, 6], choices: [LEVEL] } });
  assert.deepEqual(t.Bea.view().lobby.choices, [{ key: 'level', label: 'Level', text: 'MID', options: null }], 'a guest sees it and cannot change it');
  assert.deepEqual(t.Ann.view().lobby.choices[0].options.map((o) => [o.value, o.on]), [['easy', false], ['mid', true], ['hard', false]]);
  let drawn = null; t.Bea.core.subscribe((v) => { drawn = v.lobby.choices[0].text; });
  assert.equal(await t.Ann.core.choose('level', 'hard'), true); await t.settle();
  assert.equal(drawn, 'HARD', 'drawn again for the guest, not only right when asked');
  assert.equal(t.Ann.core.choice('level'), 'hard');
  await t.Ann.core.resize(4); await t.settle();
  assert.equal(t.Bea.core.choice('level'), 'mid', 'the size does not offer it');
  t.close();
});

test('the host picks when another device leads, and nobody else can', async () => {
  const t = await table(['Ann', 'Bea'], { ui: { choices: [LEVEL] } });
  await t.Ann.sdk.room.lead.release(); await t.settle();
  assert.equal(t.Bea.sdk.room.lead.get().self, true);
  const pick = t.Ann.core.choose('level', 'easy'); await t.settle();
  assert.equal(await pick, true);
  assert.equal(t.Bea.core.choice('level'), 'easy'); assert.equal(t.Ann.core.choice('level'), 'easy');
  await t.Ann.sdk.room.send({ to: 'lead', data: { $part: 'ui.choices', set: { key: 'level', value: 'nonsense' } }, keep: true }); await t.settle();
  assert.equal(t.Ann.core.choice('level'), 'easy', 'only what the card offers');
  t.close();
  const u = await table(['Ann', 'Bea'], { ui: { choices: [LEVEL] } });
  await u.Bea.sdk.room.send({ to: 'lead', data: { $part: 'ui.choices', set: { key: 'level', value: 'easy' } }, keep: true }); await u.settle();
  assert.equal(u.Ann.core.choice('level'), 'mid', 'a guest is not heard');
  u.close();
});

test('everyone sees what the room began with, not what their own device would have', async () => {
  const mine = { ...LEVEL }, t = await table(['Ann', 'Bea'], { ui: { choices: [mine] } });
  mine.value = 'easy';
  assert.equal(t.Bea.view().lobby.choices[0].text, 'MID');
  t.close();
});

test('who was away until the room had ended still finds the next game', async () => {
  const t = await finished(['Ann', 'Bea', 'Cid']);
  t.Cid.person.disconnect(); await t.settle();
  await t.Ann.core.next(); await t.settle();
  const { code } = t.Ann.sdk.room.info();
  await t.wait(61_000); await t.Bea.sdk.room.end(); await t.settle();
  t.Cid.person.connect(); await t.settle();
  assert.equal(t.Cid.sdk.room.info(), null);
  assert.equal(t.Cid.view().rematch.step, 'join');
  assert.equal(await t.Cid.core.next(), true); await t.settle();
  assert.equal(t.Cid.sdk.room.info().code, code);
  t.close();
});

test('nobody played for a round: everyone is asked, and anyone may go on', async () => {
  const t = await table(['Ann', 'Bea', 'Wat'], { count: 2, spectators: ['Wat'], clock: true });
  await t.Ann.seats.lock(); await t.settle();
  await t.Ann.turns.startStep({ mode: 'simultaneous', actors: [{ id: 'seat_1', memberId: null, control: 'ai-seat' }], round: 1, roundEnd: true });
  await t.Ann.turns.submitForAi('seat_1', { say: 'x' }); await t.settle();
  assert.equal(t.Wat.view().hold.kind, 'idle'); assert.equal(t.Wat.view().hold.seconds, 15);
  await t.wait(16_000); assert.equal(t.Bea.view().hold.kind, 'paused');
  assert.equal(await t.Wat.core.resume(), true); await t.settle();
  assert.equal(t.Ann.view().hold, null);
  t.close();
});

test('without AI on the host\'s page nothing promises it, and every seat has to be taken', async () => {
  const t = await table(['Ann', 'Bo'], { count: 3, ui: { ai: false } });
  assert.deepEqual(t.Ann.view().lobby.status, { key: 'lobbyNeed', n: 2, left: 1 });
  assert.equal(t.Ann.view().lobby.fill, null); assert.equal(t.Ann.view().lobby.aiFill, null); assert.equal(t.Ann.view().lobby.canStart, false);
  assert.equal(t.Bo.view().lobby.status.key, 'lobbyNeed');
  t.close();
});

test('a guest\'s page without AI shows what the host\'s page decided', async () => {
  const t = await table(['Ann', 'Bo'], { count: 3 });
  t.Bo.core.destroy();
  const old = createRoomUiCore({ sdk: t.Bo.sdk, seats: t.Bo.seats, turns: t.Bo.turns, ai: () => false });
  assert.equal(old.view().lobby.status.key, 'lobbyFill'); assert.equal(t.Ann.view().lobby.canStart, true);
  await t.settle(); assert.equal(t.Ann.view().lobby.fill, true, 'and it changes nothing');
  await t.Ann.core.fill(false); await t.settle();
  assert.equal(old.view().lobby.status.key, 'lobbyNeed');
  old.destroy(); t.close();
});

test('a card that finds out itself that nobody plays', async () => {
  const still = { status: 'active', promptDeadlineAt: null, pressed: 0 };
  const t = await table(['Ann', 'Bo'], { count: 2, ui: { idle: { read: () => still, resume: () => { still.pressed++; still.status = 'active'; } } } });
  await t.Ann.seats.lock(); await t.settle();
  assert.equal(t.Bo.view().hold, null);
  still.status = 'prompting'; still.promptDeadlineAt = t.Bo.sdk.room.now() + 15_000;
  assert.equal(t.Bo.view().hold.kind, 'idle'); assert.equal(t.Bo.view().hold.seconds, 15);
  still.status = 'paused'; assert.deepEqual(t.Bo.view().hold, { kind: 'paused', ai: true });
  assert.equal(await t.Bo.core.resume(), true); assert.equal(still.pressed, 1); assert.equal(t.Bo.view().hold, null);
  t.close();
});

test('while nobody is there to run the match, a watcher reads nothing here: no count down and no button', async () => {
  const still = { status: 'active', promptDeadlineAt: null };
  const t = await table(['Ann', 'Bo', 'Cy'], { count: 2, spectators: ['Cy'], room: { leadSeconds: 3 }, ui: { idle: { read: () => still, resume() {} } } });
  try {
    await t.Ann.core.start();
    await t.settle();
    for (const x of [t.Ann, t.Bo]) { x.person.disconnect(); await t.wait(5000); }
    assert.equal(t.Cy.sdk.room.info().leadPaused, true);
    still.status = 'paused'; await t.wait(500);
    assert.equal(t.Cy.view().hold, null);
    t.Bo.person.connect(); await t.wait(5000);
    assert.equal(t.Cy.sdk.room.info().leadPaused, false);
    assert.equal(t.Cy.view().hold.kind, 'paused');
  } finally { t.close(); }
});

function miniDom() {
  const doc = {
    head: null, activeElement: null, defaultView: {},
    createElement: (tag) => mk(tag),
    getElementById: () => null,
  };
  const mk = (tag) => {
    const el = {
      tagName: tag.toUpperCase(), className: '', textContent: '', hidden: false, ownerDocument: doc,
      attributes: new Map(), dataset: {}, style: { setProperty() {} }, children: [], scrollHeight: 0, clientHeight: 0, scrollTop: 0,
      append(...nodes) { for (const n of nodes) if (n !== null && n !== undefined && n !== false) this.children.push(n); },
      prepend(...nodes) { this.children.unshift(...nodes.filter((n) => n !== null && n !== undefined && n !== false)); },
      replaceChildren(...nodes) { this.children = nodes.filter((n) => n !== null && n !== undefined && n !== false); },
      setAttribute(k, v) { this.attributes.set(k, String(v)); if (k.startsWith('data-')) this.dataset[k.slice(5)] = String(v); },
      toggleAttribute() {},
      addEventListener() {},
      contains() { return false; },
      remove() {},
      querySelector(sel) {
        const cls = sel.startsWith('.') ? sel.slice(1) : null;
        const walk = (n) => {
          if (!n || typeof n !== 'object') return null;
          if (cls && String(n.className || '').split(/\s+/).includes(cls)) return n;
          for (const c of n.children || []) { const hit = walk(c); if (hit) return hit; }
          return null;
        };
        return walk(this);
      },
      querySelectorAll() { return []; },
      get innerText() {
        const parts = [];
        const walk = (n) => {
          if (typeof n === 'string') { parts.push(n); return; }
          if (!n || typeof n !== 'object') return;
          if (n.textContent) parts.push(n.textContent);
          for (const c of n.children || []) walk(c);
        };
        walk(this);
        return parts.join('\n');
      },
      set innerHTML(_v) { this.content = { firstChild: mk('svg') }; },
    };
    return el;
  };
  doc.head = mk('head');
  const container = mk('div');
  return { doc, container };
}

test('lobby AI-filled seats use card seatName without "代打" or internal seat_ IDs across all 5 locales', async () => {
  for (const lang of ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko']) {
    assert.equal(ROOM_TEXT[lang].ai, 'AI', `${lang} default AI-fill seat label must not say 代打`);
    assert.ok(!/代打/.test(ROOM_TEXT[lang].ai), `${lang} ROOM_TEXT.ai must not contain 代打`);
  }
  assert.match(ROOM_TEXT['zh-Hant'].awaySeconds, /代打/, 'offline human takeover wording keeps 代打');
  assert.match(ROOM_TEXT['zh-Hans'].awaySeconds, /代打/, 'offline human takeover wording keeps 代打');

  const t = await table(['Alice', 'Bob', 'Cara'], { count: 6 });
  let ui = null, ui2 = null;
  try {
    await t.Alice.seats.lock({ aiFill: true });
    await t.settle();
    const names = { seat_4: '學妹', seat_5: '辣妹', seat_6: '占星師' };
    // Keep started() false to inspect the locked lobby frame right after pressing Start (before deal finishes).
    const { container } = miniDom();
    ui = createRoomUi({
      sdk: t.Alice.sdk, seats: t.Alice.seats, turns: t.Alice.turns, locale: 'zh-Hant',
      started: () => false, schedule: () => 0, cancel: () => {},
    });
    ui.mount(container, { title: '狼人殺', seatName: (s) => names[s.seatId] ?? '' });
    const rendered = container.innerText;
    assert.ok(rendered.includes('學妹'), `expected 學妹 in lobby, got:\n${rendered}`);
    assert.ok(rendered.includes('辣妹'), `expected 辣妹 in lobby, got:\n${rendered}`);
    assert.ok(rendered.includes('占星師'), `expected 占星師 in lobby, got:\n${rendered}`);
    assert.ok(!rendered.includes('代打'), `AI-filled lobby seats must NOT show 代打, got:\n${rendered}`);
    assert.ok(!/seat_\d+/i.test(rendered), `lobby must NOT expose seat_ IDs, got:\n${rendered}`);

    // Without seatName: falls back to 'AI' (no seat_ ID, no 代打).
    const { container: c2 } = miniDom();
    ui2 = createRoomUi({
      sdk: t.Alice.sdk, seats: t.Alice.seats, turns: t.Alice.turns, locale: 'zh-Hant',
      started: () => false, schedule: () => 0, cancel: () => {},
    });
    ui2.mount(c2, { title: '狼人殺' });
    const rendered2 = c2.innerText;
    assert.ok(rendered2.includes('AI'), `expected fallback AI label, got:\n${rendered2}`);
    assert.ok(!rendered2.includes('代打'), `fallback AI-filled seat must NOT show 代打, got:\n${rendered2}`);
    assert.ok(!/seat_\d+/i.test(rendered2), `fallback AI-filled seat must NOT expose seat_ IDs, got:\n${rendered2}`);
  } finally { ui?.destroy(); ui2?.destroy(); t.close(); }
});
