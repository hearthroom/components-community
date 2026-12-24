import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDlcCore } from '../src/core.mjs';
import { fakeHost, memoryStore, refuse, row } from './fake-dlc.mjs';

// Every core made here stands for a page of its own unless the test says which page it is on.
let pages = 0;
const make = (host, more = {}) => createDlcCore({ sdk: host.sdk, store: memoryStore(), beforeReload: async () => {}, retryDelays: [], page: `page ${pages += 1}`, ...more });
const tick = (ms = 5) => new Promise((resolve) => { setTimeout(resolve, ms); });
/** Holds the next list() answer as it was when asked, until the returned function is called. */
const holdList = (host) => {
  const list = host.sdk.workshop.dlc.list;
  let release;
  host.sdk.workshop.dlc.list = async () => { host.sdk.workshop.dlc.list = list; const answer = await list(); await new Promise((r) => { release = r; }); return answer; };
  return () => release();
};
const view = (core, n) => core.getState().items.find((i) => i.id.endsWith(String(n)));

test('the card must say how it saves before a reload', () => {
  assert.throws(() => createDlcCore({ sdk: fakeHost([]).sdk }), /beforeReload/);
});

test('list: on is this chat when there is one, new chats when there is none', async () => {
  const inChat = make(fakeHost([row(1, { enabled: true, loaded: true }), row(2, { enabledForNew: true })]));
  await inChat.load();
  assert.equal(inChat.getState().phase, 'ready');
  assert.equal(inChat.getState().scope, 'chat');
  assert.deepEqual([view(inChat, 1).on, view(inChat, 2).on], [true, false]);

  const before = make(fakeHost([row(1), row(2, { enabledForNew: true, loaded: true })], { chat: false }));
  await before.load();
  assert.equal(before.getState().scope, 'new');
  assert.deepEqual([view(before, 1).on, view(before, 2).on], [false, true]);
});

test('set is called in the same turn as the click', async () => {
  const host = fakeHost([row(1)]);
  const core = make(host);
  await core.load();
  host.calls.length = 0;
  core.set(view(core, 1).id, true);
  assert.deepEqual(host.calls, [['set', row(1).workshopId, true]]);
});

test('display content: the card saves first, then the next page tells the result and gives the screen back', async () => {
  const host = fakeHost([row(1)]), store = memoryStore(), order = [], back = [];
  const options = { store, beforeReload: async (change) => { order.push(['save', change]); }, screen: () => ({ page: 'setup' }), onResume: (screen) => { back.push(screen); } };
  const first = make(host, options);
  await first.load();
  await first.set(view(first, 1).id, true);
  assert.deepEqual(order, [['save', { id: row(1).workshopId, on: true }]]);
  assert.deepEqual(first.getState().busy, { id: row(1).workshopId, on: true, reloading: true });

  host.reload();
  const second = make(host, options);
  await second.load();
  assert.deepEqual(back, [{ page: 'setup' }]);
  assert.deepEqual(second.getState().notice, { kind: 'changed', id: row(1).workshopId, name: 'DLC 1', on: true, scope: 'chat', lore: false, opening: false, costs: false });
  assert.equal(store.kept.size, 0, 'told once');

  const third = make(host, options);
  await third.load();
  assert.equal(third.getState().notice, null);
  assert.equal(back.length, 1);
});

test('the result after a reload comes from the list, not from what was pressed', async () => {
  const host = fakeHost([row(1)]), store = memoryStore();
  const first = make(host, { store });
  await first.load();
  await first.set(view(first, 1).id, true);
  host.rows[0].enabled = false; // the switch did not hold
  host.reload();
  const second = make(host, { store });
  await second.load();
  assert.deepEqual(second.getState().notice, { kind: 'failed', key: 'unchanged', id: row(1).workshopId, name: 'DLC 1', on: true });
});

test('a note about a DLC this card does not have says nothing', async () => {
  const host = fakeHost([row(1)]), store = memoryStore();
  store.set('hr-dlc-manager', JSON.stringify({ id: row(9).workshopId, on: true, screen: 1, page: 'before', at: Date.now() }));
  let back = 0;
  const core = make(host, { store, onResume: () => { back += 1; } });
  await core.load();
  assert.equal(core.getState().notice, null);
  assert.equal(back, 0);
});

test('a card that cannot save keeps the DLC as it was, and leaves no note', async () => {
  const host = fakeHost([row(1)]), store = memoryStore();
  const core = make(host, { store, beforeReload: async () => { throw new Error('full'); } });
  await core.load();
  await core.set(view(core, 1).id, true);
  assert.equal(core.getState().notice.key, 'save');
  assert.equal(view(core, 1).on, false);
  assert.equal(core.getState().busy, null);
  assert.equal(store.kept.size, 0);
});

test("a save that answers it was not made counts as failed, as the game core's checkpoint() does", async () => {
  for (const [answer, key] of [[{ ok: false, reason: 'over-budget' }, 'save'], [false, 'save'], [{ ok: true }, null], [undefined, null]]) {
    const host = fakeHost([row(1)]);
    const core = make(host, { beforeReload: async () => answer });
    await core.load();
    await core.set(view(core, 1).id, true);
    assert.equal(core.getState().notice?.key ?? null, key, JSON.stringify(answer));
    assert.equal(host.rows[0].enabled, key === null);
  }
});

test('a save that ends after the platform gave up leaves no note', async () => {
  const host = fakeHost([row(1)]), store = memoryStore();
  let finish;
  const set = host.sdk.workshop.dlc.set;
  let late;
  host.sdk.workshop.dlc.set = async (id, on, options) => { late = options.beforeReload(); throw refuse('HOST_DENIED', 'reload'); };
  const core = make(host, { store, beforeReload: () => new Promise((r) => { finish = r; }) });
  await core.load();
  await core.set(view(core, 1).id, true);
  finish();
  await assert.rejects(late);
  assert.equal(store.kept.size, 0);
  host.sdk.workshop.dlc.set = set;
});

test('a store that is closed does not stand in the way of the switch', async () => {
  const host = fakeHost([row(1)]);
  const closed = () => { throw new Error('denied'); };
  const core = make(host, { store: { get: closed, set: closed, remove: closed } });
  await core.load();
  await core.set(view(core, 1).id, true);
  assert.equal(core.getState().busy.reloading, true);
});

test('lore and openings change without a reload and say when they take effect', async () => {
  const host = fakeHost([row(1, { kinds: ['lore', 'opening'], residentChars: 300 })]);
  let saved = 0;
  const core = make(host, { beforeReload: async () => { saved += 1; } });
  await core.load();
  await core.set(view(core, 1).id, true);
  assert.equal(saved, 0);
  assert.equal(core.getState().busy, null);
  assert.equal(view(core, 1).on, true);
  assert.deepEqual(core.getState().notice, { kind: 'changed', id: row(1).workshopId, name: 'DLC 1', on: true, scope: 'chat', lore: true, opening: true, costs: true });
  await core.set(view(core, 1).id, false);
  assert.equal(core.getState().notice.costs, false);
});

test('a host that installs without a reload is taken at its word', async () => {
  const host = fakeHost([row(1)]);
  const set = host.sdk.workshop.dlc.set;
  host.sdk.workshop.dlc.set = async (...args) => { const r = await set(...args); r.items[0].loaded = true; r.applied.display = 'now'; return r; };
  const core = make(host, { store: memoryStore() });
  await core.load();
  await core.set(view(core, 1).id, true);
  assert.equal(core.getState().busy, null);
  assert.equal(core.getState().notice.kind, 'changed');
  assert.equal(view(core, 1).state, 'on');
});

test('every refusal has its own key', async () => {
  for (const [error, key] of [
    [refuse('UNAUTHORIZED', 'gesture'), 'gesture'], [refuse('UNAUTHORIZED', 'login'), 'login'], [refuse('UNAUTHORIZED', 'adult'), 'adult'],
    [refuse('HOST_DENIED', 'reload'), 'save'], [refuse('HOST_DENIED', 'default'), 'default'], [refuse('HOST_DENIED'), 'unavailable'],
    [refuse('BUSY', 'set'), 'busy_set'], [refuse('BUSY', 'reply'), 'busy_reply'], [refuse('BUSY', 'calls'), 'busy_calls'], [refuse('BUSY'), 'busy_set'],
    [refuse('NETWORK'), 'other'], [refuse('SESSION_TAKEN'), 'other'], [new Error('?'), 'other'],
  ]) {
    const host = fakeHost([row(1)]);
    const core = make(host);
    await core.load();
    host.setError = error;
    await core.set(view(core, 1).id, true);
    assert.deepEqual([core.getState().notice.kind, core.getState().notice.key, core.getState().busy], ['failed', key, null], `${error.code} ${error.data?.reason}`);
  }
});

test('an answer lost on the way: the list decides what happened', async () => {
  const host = fakeHost([row(1), row(2, { kinds: ['lore'] })]);
  const core = make(host);
  await core.load();
  host.writeThenError = refuse('NETWORK');
  await core.set(view(core, 2).id, true);
  assert.equal(core.getState().notice.kind, 'changed', 'it was saved');
  await core.set(view(core, 1).id, true);
  assert.equal(view(core, 1).state, 'reload', 'saved, but this page does not have it');
  assert.equal(core.getState().notice, null, 'the row says it');

  host.writeThenError = null;
  host.setError = refuse('NETWORK');
  await core.set(view(core, 2).id, false);
  assert.equal(core.getState().notice.key, 'other', 'the list says it did not switch');
  host.listError = refuse('NETWORK');
  await core.set(view(core, 2).id, false);
  assert.equal(core.getState().notice.key, 'network');
  assert.equal(core.getState().phase, 'ready', 'the list on screen stays');
});

test('saved but not on this page: pressing again reloads', async () => {
  const host = fakeHost([row(1, { enabled: true, loaded: false })]);
  const core = make(host);
  await core.load();
  assert.equal(view(core, 1).state, 'reload');
  await core.set(view(core, 1).id, true);
  assert.equal(core.getState().busy.reloading, true);
});

test('added by default: cannot be turned off before a chat, and waits for the chat', async () => {
  const host = fakeHost([row(1, { defaultAttached: true, enabledForNew: true, loaded: false })], { chat: false });
  const core = make(host);
  await core.load();
  assert.deepEqual([view(core, 1).on, view(core, 1).state, view(core, 1).locked], [true, 'at_start', 'default']);
  host.calls.length = 0;
  await core.set(view(core, 1).id, false);
  assert.deepEqual(host.calls, [], 'a switch that cannot work is not sent');

  const chat = make(fakeHost([row(1, { defaultAttached: true, enabled: true, loaded: true })]));
  await chat.load();
  assert.equal(view(chat, 1).locked, null);
});

test('signed out: read only', async () => {
  const host = fakeHost([row(1)], { canChange: false });
  const core = make(host);
  await core.load();
  assert.equal(core.getState().canChange, false);
  assert.equal(view(core, 1).locked, 'login');
});

test('one switch at a time', async () => {
  const host = fakeHost([row(1, { kinds: ['lore'] }), row(2, { kinds: ['lore'] })]);
  const core = make(host);
  await core.load();
  host.calls.length = 0;
  const first = core.set(view(core, 1).id, true);
  await core.set(view(core, 2).id, true);
  await first;
  assert.deepEqual(host.calls.filter((c) => c[0] === 'set').length, 1);
});

test('no such ability: unsupported, never an empty list', async () => {
  const none = createDlcCore({ sdk: { workshop: {} }, store: memoryStore(), beforeReload: async () => {} });
  await none.load();
  assert.equal(none.getState().phase, 'unsupported');
  const host = fakeHost([row(1)]);
  host.listError = refuse('HOST_DENIED');
  const off = make(host);
  await off.load();
  assert.equal(off.getState().phase, 'unsupported');
});

test('the platform may announce the ability after the card has started', async () => {
  const host = fakeHost([row(1)]);
  host.listError = refuse('HOST_DENIED');
  const core = make(host, { retryDelays: [1, 1] });
  core.subscribe((state) => { if (host.calls.length === 2) host.listError = null; assert.notEqual(state.phase, 'unsupported'); });
  setTimeout(() => { host.listError = null; }, 0);
  await core.load();
  assert.equal(core.getState().phase, 'ready');
});

test('a list that could not be read says so and can be read again', async () => {
  const host = fakeHost([row(1)]);
  host.listError = refuse('NETWORK');
  const core = make(host);
  await core.load();
  assert.equal(core.getState().phase, 'error');
  host.listError = null;
  await core.load();
  assert.equal(core.getState().phase, 'ready');
});

test('a reload that never comes gives the switch back', async () => {
  const core = make(fakeHost([row(1)]), { reloadTimeoutMs: 5 });
  await core.load();
  await core.set(view(core, 1).id, true);
  assert.equal(core.getState().busy.reloading, true);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(core.getState().busy, null);
  assert.equal(view(core, 1).state, 'reload');
});

test('a DLC waiting for the age confirmation has no name to show', async () => {
  const core = make(fakeHost([row(1, { name: '', summary: '', rating: '', needsConfirmation: true })]));
  await core.load();
  assert.equal(view(core, 1).confirm, true);
  assert.equal(view(core, 1).name, '');
});

test('a list asked for before a switch never draws over its result', async () => {
  const host = fakeHost([row(1, { kinds: ['lore'] })]);
  const core = make(host);
  await core.load();
  const release = holdList(host), late = core.load();
  await tick();
  await core.set(view(core, 1).id, true);
  release();
  await late;
  assert.equal(view(core, 1).on, true);
});

test('the answer is lost and the page reloads all the same: the next page tells the result', async () => {
  const host = fakeHost([row(1)]), store = memoryStore(), back = [];
  const first = make(host, { store, screen: () => 'settings' });
  await first.load();
  host.writeThenError = refuse('NETWORK');
  await first.set(view(first, 1).id, true);
  host.reload();
  const second = make(host, { store, onResume: (screen) => { back.push(screen); } });
  await second.load();
  assert.deepEqual(back, ['settings']);
  assert.equal(second.getState().notice.kind, 'changed');
});

test('a result nobody knows yet stays on screen until a list tells it', async () => {
  const host = fakeHost([row(1, { kinds: ['lore'] })]);
  const core = make(host);
  await core.load();
  host.writeThenError = host.listError = refuse('NETWORK');
  await core.set(view(core, 1).id, true);
  assert.equal(core.getState().notice.key, 'network');
  await core.load();
  assert.equal(core.getState().notice.key, 'network', 'still not known');
  host.listError = null;
  await core.load();
  assert.equal(core.getState().notice.kind, 'changed');
  assert.equal(view(core, 1).on, true);
});

test('the note is for the next page: not for this one again, not twice, not for ever', async () => {
  const host = fakeHost([row(1)]), store = memoryStore(), back = [];
  const onResume = (screen) => { back.push(screen); };
  const first = make(host, { store, page: 'one', screen: () => 'settings' });
  await first.load();
  await first.set(view(first, 1).id, true);
  first.dispose();
  const again = make(host, { store, page: 'one', onResume });
  await again.load();
  assert.deepEqual([back, again.getState().notice], [[], null], 'the page has not reloaded yet');

  host.reload();
  const both = [make(host, { store, page: 'two', onResume }), make(host, { store, page: 'two', onResume })];
  await Promise.all(both.map((core) => core.load()));
  assert.equal(back.length, 1, 'one of them has it');

  store.set('hr-dlc-manager', JSON.stringify({ id: row(1).workshopId, on: true, screen: 'old', page: 'one', at: Date.now() - 600000 }));
  await make(host, { store, onResume }).load();
  assert.equal(back.length, 1, 'too old to be about this reload');
});

test('a core that was disposed of leaves the note to the one that took its place', async () => {
  const host = fakeHost([row(1, { enabled: true, loaded: true })]), store = memoryStore();
  store.set('hr-dlc-manager', JSON.stringify({ id: row(1).workshopId, on: true, screen: null, page: 'before', at: Date.now() }));
  const release = holdList(host), gone = make(host, { store }), late = gone.load();
  await tick();
  gone.dispose();
  release();
  await late;
  assert.equal(store.kept.size, 1);
});

test("another core's refused switch leaves the note of the one that is reloading", async () => {
  const host = fakeHost([row(1), row(2)]), store = memoryStore();
  const one = make(host, { store, page: 'here' }), two = make(host, { store, page: 'here' });
  await one.load(); await two.load();
  await one.set(view(one, 1).id, true);
  host.setError = refuse('BUSY', 'set');
  await two.set(view(two, 2).id, true);
  assert.equal(store.kept.size, 1);
});

test('refused for want of a sign-in: every switch locks, even when the list cannot be read', async () => {
  const host = fakeHost([row(1), row(2)]);
  const core = make(host);
  await core.load();
  host.setError = refuse('UNAUTHORIZED', 'login');
  host.listError = refuse('NETWORK');
  await core.set(view(core, 1).id, true);
  assert.equal(core.getState().canChange, false);
  assert.deepEqual(core.getState().items.map((item) => item.locked), ['login', 'login']);
});

test('the ability comes late: reading again brings the list', async () => {
  const host = fakeHost([row(1)]);
  host.listError = refuse('HOST_DENIED');
  const core = make(host);
  await core.load();
  assert.equal(core.getState().phase, 'unsupported');
  host.listError = null;
  await core.load();
  assert.equal(core.getState().phase, 'ready');
});

test('the player opens another chat of the card: the list is read again and the old result goes', async () => {
  const host = fakeHost([row(1, { kinds: ['lore'] })]);
  let moved;
  host.sdk.on = (event, run) => { if (event === 'conversation:switch') moved = run; return () => { moved = null; }; };
  const core = make(host);
  await core.load();
  await core.set(view(core, 1).id, true);
  assert.equal(core.getState().notice.kind, 'changed');
  host.rows[0].enabled = false;
  moved({});
  await tick();
  assert.equal(view(core, 1).on, false);
  assert.equal(core.getState().notice, null);
  core.dispose();
  assert.equal(moved, null);
});

/** A host whose player can go to another chat of the card: move(rows) is that chat's list. */
const twoChats = (rows, options) => {
  const host = fakeHost(rows, options);
  let run;
  host.sdk.on = (event, fn) => { if (event === 'conversation:switch') run = fn; return () => {}; };
  host.move = (change) => { change(host.rows); run({}); };
  return host;
};
/** Answers the next set() by hand: finish(value) or finish(null, error). */
const holdSet = (host, { save = false } = {}) => {
  let finish;
  host.sdk.workshop.dlc.set = (id, on, { beforeReload }) => { host.calls.push(['set', id, on]); if (save) host.saving = beforeReload(); return new Promise((yes, no) => { finish = (value, error) => (error ? no(error) : yes(value)); }); };
  return (...args) => finish(...args);
};

test('another chat: nothing can be pressed on the old list while the new one is read', async () => {
  const host = twoChats([row(1, { kinds: ['lore'] })]);
  const core = make(host);
  await core.load();
  const id = view(core, 1).id, release = holdList(host);
  host.move((rows) => { rows[0].enabled = false; });
  await tick();
  host.calls.length = 0;
  await core.set(id, true);
  assert.deepEqual(host.calls.filter((c) => c[0] === 'set'), []);
  release();
  await tick();
  assert.equal(core.getState().phase, 'ready');
});

test('another chat while a switch is under way: its list is read, and the old result says nothing', async () => {
  for (const end of ['reload', refuse('NETWORK'), refuse('UNAUTHORIZED', 'login'), refuse('BUSY', 'reply')]) {
    const host = twoChats([row(1)]), store = memoryStore();
    const core = make(host, { store });
    await core.load();
    const finish = holdSet(host), pressed = core.set(view(core, 1).id, true);
    if (end === 'reload') { finish({ items: structuredClone(host.rows), applied: { display: 'reload', lore: 'none', opening: 'none' } }); await pressed; }
    host.move((rows) => { rows[0].enabled = rows[0].loaded = true; });
    if (end !== 'reload') { finish(null, end); await pressed; }
    await tick();
    assert.deepEqual([view(core, 1)?.on, core.getState().busy, core.getState().notice, core.getState().canChange], [true, null, null, true], String(end.message ?? end));
  }
});

test('another chat while the game is saving: the save that ends later writes no note', async () => {
  const host = twoChats([row(1)]), store = memoryStore();
  let saved;
  const core = make(host, { store, beforeReload: () => new Promise((r) => { saved = r; }) });
  await core.load();
  holdSet(host, { save: true });
  void core.set(view(core, 1).id, true);
  host.move(() => {});
  saved();
  await assert.rejects(host.saving);
  assert.equal(store.kept.size, 0);
});

test('taken away while the lost answer is looked up: the note stays for the page that is coming', async () => {
  const host = fakeHost([row(1)]), store = memoryStore();
  const core = make(host, { store });
  await core.load();
  host.writeThenError = refuse('NETWORK');
  const release = holdList(host), pressed = core.set(view(core, 1).id, true);
  await tick();
  core.dispose();
  release();
  await pressed;
  assert.equal(store.kept.size, 1);
});

test('a refusal that belongs to an older reading does not hide the list', async () => {
  const host = fakeHost([row(1, { kinds: ['lore'] })]);
  const core = make(host);
  await core.load();
  const list = host.sdk.workshop.dlc.list;
  let deny;
  host.sdk.workshop.dlc.list = () => { host.sdk.workshop.dlc.list = list; return new Promise((_, no) => { deny = no; }); };
  const late = core.load();
  await core.set(view(core, 1).id, true);
  deny(refuse('HOST_DENIED'));
  await late;
  assert.equal(core.getState().phase, 'ready');
  assert.equal(view(core, 1).on, true);
});

test('dismissing while the lost answer is looked up does not leave the switch busy', async () => {
  const host = fakeHost([row(1, { kinds: ['lore'] })]);
  const core = make(host);
  await core.load();
  host.writeThenError = refuse('NETWORK');
  const release = holdList(host), pressed = core.set(view(core, 1).id, true);
  await tick();
  core.dismiss();
  release();
  await pressed;
  assert.equal(core.getState().busy, null);
  assert.equal(view(core, 1).on, true);
});

test("another card's note is left for that card", async () => {
  const host = fakeHost([row(1)]), store = memoryStore();
  store.set('hr-dlc-manager', JSON.stringify({ id: row(9).workshopId, on: true, screen: null, page: 'before', at: Date.now() }));
  await make(host, { store }).load();
  assert.equal(store.kept.size, 1);
});

test('a core that was disposed of asks no more', async () => {
  const host = fakeHost([row(1)]);
  host.listError = refuse('HOST_DENIED');
  const core = make(host, { retryDelays: [10] }), reading = core.load();
  await tick(2);
  core.dispose();
  await reading;
  await core.load();
  assert.equal(host.calls.length, 1);
});

test('a chat that starts after the list was read: the first message brings the list of that chat', async () => {
  const host = fakeHost([row(1, { kinds: ['lore'] })], { chat: false }), on = {};
  host.sdk.on = (event, run) => { on[event] = run; return () => {}; };
  const core = make(host);
  await core.load();
  assert.equal(core.getState().scope, 'new');
  host.rows[0].enabled = false;
  on['message:mount']();
  await tick();
  assert.equal(core.getState().scope, 'chat');
  const reads = host.calls.length;
  on['message:mount']();
  await tick();
  assert.equal(host.calls.length, reads, 'in a chat, messages do not ask for the list');
});

/** No chat yet; start() makes one, as the platform does: without a word but its first message. */
const beforeChat = (more) => {
  const host = fakeHost([row(1, { kinds: ['lore'], ...more })], { chat: false }), on = {};
  host.sdk.on = (event, run) => { on[event] = run; return () => {}; };
  host.start = () => { host.rows[0].enabled = false; on['message:mount']?.(); };
  return host;
};

test('a chat that starts while the list is read, or while a switch is under way, is not missed', async () => {
  const early = beforeChat(), first = make(early), release = holdList(early), reading = first.load();
  await tick();
  early.start();
  release();
  await reading;
  assert.equal(first.getState().scope, 'chat', 'while the first list is read');

  const host = beforeChat(), core = make(host);
  await core.load();
  const finish = holdSet(host), old = structuredClone(host.rows), pressed = core.set(view(core, 1).id, true);
  host.start();
  finish({ items: old, applied: { display: 'none', lore: 'none', opening: 'none' } });
  await pressed;
  await tick();
  assert.equal(core.getState().scope, 'chat', 'while a switch is under way');
});

test('a chat has started: the switches of the list without a chat are not sent', async () => {
  const host = beforeChat(), core = make(host);
  await core.load();
  const { id } = view(core, 1), release = holdList(host);
  host.start();
  await tick();
  host.calls.length = 0;
  await core.set(id, true);
  assert.deepEqual(host.calls, []);
  release();
  await tick();
  assert.equal(core.getState().scope, 'chat');
  await core.set(view(core, 1).id, true);
  assert.equal(host.calls.filter((c) => c[0] === 'set').length, 1);
});

test('a switch whose chat or panel is gone does not save, and is refused', async () => {
  for (const leave of ['move', 'dispose']) {
    const host = twoChats([row(1)]), store = memoryStore();
    let saves = 0, ask;
    const core = make(host, { store, beforeReload: async () => { saves += 1; } });
    await core.load();
    host.sdk.workshop.dlc.set = (id, on, options) => { ask = options.beforeReload; return new Promise(() => {}); };
    void core.set(view(core, 1).id, true);
    if (leave === 'move') host.move(() => {}); else core.dispose();
    await assert.rejects(ask(), leave);
    assert.deepEqual([saves, store.kept.size], [0, 0], leave);
  }
});

test('a note left by a lost answer goes when another switch or another chat follows', async () => {
  const host = twoChats([row(1), row(2, { kinds: ['lore'] })]), store = memoryStore();
  const core = make(host, { store });
  await core.load();
  const list = host.sdk.workshop.dlc.list;
  host.writeThenError = host.listError = refuse('NETWORK');
  await core.set(view(core, 1).id, true);
  assert.equal(store.kept.size, 1);
  host.writeThenError = host.listError = null;
  host.sdk.workshop.dlc.list = list;
  await core.set(view(core, 2).id, true);
  host.move(() => {});
  assert.equal(store.kept.size, 0);
});

test('a listener that leaves during an update ends the work behind it', async () => {
  const host = fakeHost([row(1, { enabled: true, loaded: true })]), store = memoryStore();
  store.set('hr-dlc-manager', JSON.stringify({ id: row(1).workshopId, on: true, screen: 's', page: 'before', at: Date.now() }));
  let back = 0;
  const core = make(host, { store, onResume: () => { back += 1; } });
  core.subscribe((state) => { if (state.phase === 'ready') core.dispose(); });
  await core.load();
  assert.deepEqual([back, store.kept.size], [0, 1]);

  const other = twoChats([row(1)]), mover = make(other, { reloadTimeoutMs: 20 });
  await mover.load();
  let moved = false;
  mover.subscribe((state) => { if (state.busy?.reloading && !moved) { moved = true; other.move((rows) => { rows[0].enabled = rows[0].loaded = false; }); } });
  await mover.set(view(mover, 1).id, true);
  await tick();
  holdSet(other);
  void mover.set(view(mover, 1).id, true);
  await tick(40);
  assert.equal(mover.getState().busy?.reloading, false, 'the old timer does not free the new switch');
});

test('a refusal is told at once, not after the list', async () => {
  const host = fakeHost([row(1)]), core = make(host);
  await core.load();
  host.setError = refuse('BUSY', 'reply');
  holdList(host);
  void core.set(view(core, 1).id, true);
  await tick();
  assert.deepEqual([core.getState().busy, core.getState().notice?.key], [null, 'busy_reply']);
});

test('readings of chats left behind ask for nothing more', async () => {
  const host = twoChats([row(1)]), core = make(host), held = [];
  const list = host.sdk.workshop.dlc.list;
  host.sdk.workshop.dlc.list = () => new Promise((yes) => { held.push(async () => yes(await list())); });
  void core.load();
  host.move(() => {}); host.move(() => {});
  assert.equal(held.length, 3);
  for (const go of [...held].reverse()) { await go(); await tick(); }
  assert.equal(held.length, 3);
});

test('a chat starts while a reload is awaited that never comes: the switches work again', async () => {
  const host = beforeChat({ kinds: ['display'] }), core = make(host, { reloadTimeoutMs: 20 });
  await core.load();
  await core.set(view(core, 1).id, true);
  assert.equal(core.getState().busy?.reloading, true);
  host.start();
  await tick(60);
  assert.deepEqual([core.getState().busy, core.getState().scope], [null, 'chat']);
  host.calls.length = 0;
  void core.set(view(core, 1).id, true);
  assert.equal(host.calls.filter((c) => c[0] === 'set').length, 1);
});

test('a chat that starts at any moment around a reading: the switches work on its list', async () => {
  for (let turns = 0; turns < 12; turns += 1) {
    const host = beforeChat(), core = make(host);
    const list = host.sdk.workshop.dlc.list;
    host.sdk.workshop.dlc.list = () => {
      host.sdk.workshop.dlc.list = list;
      const answer = list();
      let wait = answer;
      for (let i = 0; i < turns; i += 1) wait = wait.then(() => {});
      void wait.then(() => host.start());
      return answer;
    };
    await core.load();
    await tick();
    assert.equal(core.getState().scope, 'chat', `after ${turns} turns`);
    host.calls.length = 0;
    void core.set(view(core, 1).id, true);
    assert.equal(host.calls.filter((c) => c[0] === 'set').length, 1, `after ${turns} turns`);
    await tick();
  }
});

test('the list has shown the new chat: an older answer for future chats does not put it back', async () => {
  const host = beforeChat(), core = make(host);
  await core.load();
  const finish = holdSet(host), old = structuredClone(host.rows), pressed = core.set(view(core, 1).id, true);
  host.rows[0].enabled = false; // the chat has started, its first message is still to come
  await core.load();
  assert.equal(core.getState().scope, 'chat');
  old[0].enabledForNew = true;
  finish({ items: old, applied: { display: 'none', lore: 'none', opening: 'none' } });
  await pressed;
  await tick();
  assert.deepEqual([core.getState().scope, view(core, 1).on, core.getState().busy], ['chat', false, null]);
});

test('a lost answer about future chats is not judged by the chat that has started since', async () => {
  for (const kinds of [['lore'], ['display']]) {
    const host = beforeChat({ kinds }), store = memoryStore(), core = make(host, { store, screen: () => 'settings' });
    await core.load();
    host.sdk.workshop.dlc.set = async (id, on, { beforeReload }) => {
      if (kinds[0] === 'display') await beforeReload();
      host.rows[0].enabledForNew = on; host.rows[0].enabled = false;
      throw refuse('NETWORK');
    };
    await core.set(view(core, 1).id, true);
    assert.deepEqual([core.getState().scope, core.getState().busy, core.getState().notice], ['chat', null, null], kinds[0]);
    if (kinds[0] !== 'display') continue;
    const back = [], next = make(host, { store, onResume: (screen) => { back.push(screen); } });
    await next.load();
    assert.deepEqual([back, next.getState().notice], [['settings'], null]);
  }
});

/** beforeChat with both signs: start() makes the first chat, move() goes to another one. */
const firstThenAnother = (more) => {
  const host = beforeChat(more), on = {};
  host.sdk.on = (event, run) => { on[event] = run; return () => {}; };
  host.start = () => { host.rows[0].enabled = false; on['message:mount'](); };
  host.move = () => { on['conversation:switch']({}); };
  return host;
};

test('a switch from before the first chat is refused once that chat, or the panel, is left', async () => {
  for (const exit of ['move', 'dispose']) for (const when of ['before the save', 'during the save']) {
    const host = firstThenAnother({ kinds: ['display'] }), store = memoryStore();
    let saves = 0, ask, saved;
    const core = make(host, { store, beforeReload: () => { saves += 1; return new Promise((r) => { saved = r; }); } });
    await core.load();
    host.sdk.workshop.dlc.set = (id, on, options) => { ask = options.beforeReload; return new Promise(() => {}); };
    void core.set(view(core, 1).id, true);
    const early = when === 'during the save' ? ask() : null;
    host.start();
    await tick();
    if (exit === 'move') host.move(); else core.dispose();
    const answer = early ?? ask();
    saved?.();
    await assert.rejects(answer, `${exit} ${when}`);
    assert.deepEqual([saves, store.kept.size], [early ? 1 : 0, 0], `${exit} ${when}`);
  }
});

test('a reload that never came leaves no note, whichever chat is on screen by then', async () => {
  for (const exit of ['time', 'move']) {
    const host = firstThenAnother({ kinds: ['display'] }), store = memoryStore();
    const core = make(host, { store, reloadTimeoutMs: exit === 'time' ? 20 : 5000 });
    await core.load();
    await core.set(view(core, 1).id, true);
    host.start();
    await tick();
    assert.equal(store.kept.size, 1, 'the reload may still come');
    if (exit === 'move') host.move(); else await tick(40);
    assert.equal(store.kept.size, 0, exit);
    core.dispose();
  }
});

test('the first chat starts while the list cannot be read: the old answer still says nothing about it', async () => {
  for (const order of ['retry first', 'answer first']) {
    const host = beforeChat(), core = make(host);
    await core.load();
    const old = structuredClone(host.rows), finish = holdSet(host), pressed = core.set(view(core, 1).id, true);
    host.listError = refuse('HOST_DENIED');
    await core.load();
    assert.equal(core.getState().phase, 'unsupported');
    host.start();
    await tick();
    host.listError = null;
    old[0].enabledForNew = true;
    const answer = async () => { finish({ items: old, applied: { display: 'none', lore: 'none', opening: 'none' } }); await pressed; };
    if (order === 'retry first') { await core.load(); await answer(); } else { await answer(); await core.load(); }
    await tick();
    assert.deepEqual([core.getState().phase, core.getState().scope, view(core, 1).on, core.getState().busy], ['ready', 'chat', false, null], order);
  }
});

test('a reload is on its way: another switch that is refused leaves its note alone', async () => {
  const host = firstThenAnother({ kinds: ['display'] }), store = memoryStore();
  host.rows.push(row(2, { kinds: ['lore'], enabled: null, enabledForNew: false }));
  const core = make(host, { store, screen: () => 'settings' });
  await core.load();
  await core.set(view(core, 1).id, true);
  const note = [...store.kept.values()][0];
  host.rows[1].enabled = false;
  host.start();
  await tick();
  host.setError = refuse('BUSY', 'reply');
  await core.set(view(core, 2).id, true);
  assert.equal(core.getState().notice?.key, 'busy_reply');
  assert.deepEqual([...store.kept.values()], [note]);
  core.dispose();
});

test('no note outlives the wait for the reload: not after a lost answer, not after dispose', async () => {
  for (const how of ['lost', 'disposed']) {
    const host = fakeHost([row(1)]), store = memoryStore(), core = make(host, { store, reloadTimeoutMs: 20 });
    await core.load();
    if (how === 'lost') host.writeThenError = host.listError = refuse('NETWORK');
    await core.set(view(core, 1).id, true);
    if (how === 'disposed') core.dispose();
    assert.equal(store.kept.size, 1, how);
    await tick(40);
    assert.equal(store.kept.size, 0, how);
  }
});

test('the card may word a DLC its own way; what it leaves out, or a locked one, keeps the platform\'s', async () => {
  const host = fakeHost([row(1, { name: 'Tidewater: North', enabled: true, loaded: true }), row(2), row(3, { name: '', summary: '', needsConfirmation: true })]), asked = [];
  const core = make(host, { words: (item) => { asked.push(item.id.at(-1)); if (item.id.endsWith('2')) throw new Error('mine'); return { name: item.name.split(': ')[1], summary: '' }; } });
  await core.load();
  assert.deepEqual([view(core, 1).name, view(core, 1).summary], ['North', '']);
  assert.deepEqual([view(core, 2).name, view(core, 2).summary], ['DLC 2', 'About 2']);
  assert.equal(view(core, 3).name, ''); assert.ok(!asked.includes('3'));
  for (const odd of [null, { name: '' }, { name: 5, summary: null }]) { const c = make(fakeHost([row(1)]), { words: () => odd }); await c.load(); assert.deepEqual([view(c, 1).name, view(c, 1).summary], ['DLC 1', 'About 1']); }
});
