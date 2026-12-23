import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDlcCore } from '../src/core.mjs';
import { fakeHost, memoryStore, refuse, row } from './fake-dlc.mjs';

const make = (host, more = {}) => createDlcCore({ sdk: host.sdk, store: memoryStore(), beforeReload: async () => {}, retryDelays: [], ...more });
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
  const host = fakeHost([row(1)]), store = memoryStore(), order = [];
  const options = { store, beforeReload: async (change) => { order.push(['save', change]); }, screen: () => ({ page: 'setup' }) };
  const first = make(host, options);
  await first.load();
  await first.set(view(first, 1).id, true);
  assert.deepEqual(order, [['save', { id: row(1).workshopId, on: true }]]);
  assert.deepEqual(first.getState().busy, { id: row(1).workshopId, on: true, reloading: true });

  host.reload();
  const second = make(host, options);
  await second.load();
  assert.deepEqual(second.getState().resumed, { screen: { page: 'setup' } });
  assert.deepEqual(second.getState().notice, { kind: 'changed', id: row(1).workshopId, name: 'DLC 1', on: true, scope: 'chat', lore: false, opening: false, costs: false });
  assert.equal(store.kept.size, 0, 'told once');

  const third = make(host, options);
  await third.load();
  assert.equal(third.getState().notice, null);
  assert.equal(third.getState().resumed, null);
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
  store.set('hr-dlc-manager', JSON.stringify({ id: row(9).workshopId, on: true, screen: 1 }));
  const core = make(host, { store });
  await core.load();
  assert.equal(core.getState().notice, null);
  assert.equal(core.getState().resumed, null);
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
  host.sdk.workshop.dlc.set = async (id, on, options) => { void options.beforeReload(); throw refuse('HOST_DENIED', 'reload'); };
  const core = make(host, { store, beforeReload: () => new Promise((r) => { finish = r; }) });
  await core.load();
  await core.set(view(core, 1).id, true);
  finish();
  await new Promise((r) => setTimeout(r, 5));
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
