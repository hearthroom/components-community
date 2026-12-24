// Restores right after a conversation switch or a page load, against the order the
// play page uses (measured 2026-12-17): a reset without a revision, then
// conversation:switch, then about a second later the new conversation with a reset
// that carries its revision. Before that last reset, history and the archive list
// still describe the old conversation, or history is not available yet.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { createGame } from '../src/index.mjs';
import { definition, fixture } from '../conformance/fixture.mjs';

function host({ lag = 40, ready = true, unavailableFirst = false } = {}) {
  const f = fixture();
  const chats = { a: [{ id: 'a1', role: 'ai', complete: true }], b: [{ id: 'b1', role: 'ai', complete: true }] };
  let shown = 'a';
  let revision = 1;
  let caps = ready ? { version: 1, available: true, reason: 'ready' } : { version: 1, available: false, reason: 'no_conversation' };
  const subscribers = new Set();
  const notify = (event) => { for (const fn of [...subscribers]) fn(structuredClone(event)); };
  const settle = () => {
    caps = { version: 1, available: true, reason: 'ready' };
    notify({ conversationKey: 'history-' + shown, previousRevision: null, revision: String(++revision), kind: 'reset', changes: [], part: 0, final: true });
  };
  f.sdk.history = {
    capabilities: () => ({ ...caps }),
    async list() {
      if (!caps.available) throw Object.assign(new Error('HISTORY_UNAVAILABLE'), { code: 'HISTORY_UNAVAILABLE' });
      return { conversationKey: 'history-' + shown, revision: String(revision), complete: true, cursor: null, items: structuredClone(chats[shown]) };
    },
    onChange(fn) {
      subscribers.add(fn);
      // A new subscription receives the current conversation once the host has it.
      // Without a conversation the play page first reports unavailable, then a reset
      // without a revision once the conversation exists, then one with its revision.
      if (!caps.available && unavailableFirst) {
        queueMicrotask(() => fn({ conversationKey: null, previousRevision: null, revision: null, kind: 'unavailable', changes: [], part: 0, final: true }));
        setTimeout(() => notify({ conversationKey: null, previousRevision: null, revision: null, kind: 'reset', changes: [], part: 0, final: true }), lag / 2);
      }
      if (!caps.available) setTimeout(settle, lag);
      return () => subscribers.delete(fn);
    },
  };
  f.sdk.archive = { async list() { return { items: Object.keys(chats).map((id) => ({ id, isCurrent: id === shown, messageCount: chats[id].length })) }; } };
  return {
    f,
    switchTo(id) {
      notify({ conversationKey: null, previousRevision: String(revision), revision: null, kind: 'reset', changes: [], part: 0, final: true });
      f.emit('conversation:switch', { conversationId: id });
      setTimeout(() => { shown = id; settle(); }, lag);
    },
  };
}

function events(game, type) {
  const seen = [];
  game.on(type, (event) => seen.push(event));
  return seen;
}

test('switching back to a conversation with a save restores it once the host has switched', async () => {
  const h = host();
  const game = createGame(definition(), h.f.sdk, { seed: 'seed' });
  assert.equal(await game.save.restore(), false);
  assert.equal(game.save.startNew(), true);
  assert.equal(game.dispatch('move', { by: 3 }).ok, true);
  assert.equal((await game.save.checkpoint()).ok, true);

  h.switchTo('b');
  await pause(120);
  assert.equal(game.dispatch('move', { by: 1 }).ok, false, 'no moves in a conversation without its save');

  const missing = events(game, 'save:missing');
  const restored = [];
  game.on('state:change', (event) => { if (event.reason === 'restore') restored.push(game.state.value); });
  h.switchTo('a');
  await pause(120);
  assert.deepEqual(missing, []);
  assert.deepEqual(restored, [3]);
  assert.equal(game.dispatch('move', { by: 1 }).ok, true);
});

test('a restore called right after the switch waits for the host instead of reporting no save', async () => {
  const h = host();
  const game = createGame(definition(), h.f.sdk, { seed: 'seed' });
  await game.save.restore();
  game.save.startNew();
  game.dispatch('move', { by: 2 });
  await game.save.checkpoint();
  h.switchTo('b');
  await pause(120);
  h.switchTo('a');
  assert.equal(await game.save.restore(), true);
  assert.equal(game.state.value, 2);
});

test('a page load restores the save even when history is not ready yet', async () => {
  const first = host();
  const game = createGame(definition(), first.f.sdk, { seed: 'seed' });
  await game.save.restore();
  game.save.startNew();
  game.dispatch('move', { by: 4 });
  await game.save.checkpoint();

  const h = host({ ready: false });
  for (const [key, value] of first.f.stored) h.f.stored.set(key, value);
  const reopened = createGame(definition(), h.f.sdk, { seed: 'other' });
  const missing = events(reopened, 'save:missing');
  assert.equal(await reopened.save.restore(), true);
  assert.equal(reopened.state.value, 4);
  assert.deepEqual(missing, []);
});

test('a host that never reports history keeps the old answer after a bounded wait', { timeout: 10000 }, async () => {
  const h = host({ lag: 3500, ready: false });
  const game = createGame(definition(), h.f.sdk, { seed: 'seed' });
  const started = Date.now();
  assert.equal(await game.save.restore(), false);
  assert.ok(Date.now() - started < 4500);
});

test('a history read refused because other readers are busy is retried', async () => {
  const first = host();
  const game = createGame(definition(), first.f.sdk, { seed: 'seed' });
  await game.save.restore();
  game.save.startNew();
  game.dispatch('move', { by: 5 });
  await game.save.checkpoint();

  // The play page allows two history reads at a time per card; another component
  // reading at load makes the third fail with HISTORY_LIMIT.
  const h = host();
  for (const [key, value] of first.f.stored) h.f.stored.set(key, value);
  const list = h.f.sdk.history.list;
  let refused = 0;
  h.f.sdk.history.list = async (options) => {
    if (refused < 2) { refused++; throw Object.assign(new Error('HISTORY_LIMIT'), { code: 'HISTORY_LIMIT' }); }
    return list(options);
  };
  const reopened = createGame(definition(), h.f.sdk, { seed: 'other' });
  assert.equal(await reopened.save.restore(), true);
  assert.equal(reopened.state.value, 5);
});

test('a page opened before its conversation exists waits past the first unavailable notice', async () => {
  const first = host();
  const game = createGame(definition(), first.f.sdk, { seed: 'seed' });
  await game.save.restore();
  game.save.startNew();
  game.dispatch('move', { by: 21 });
  await game.save.checkpoint();

  const h = host({ ready: false, unavailableFirst: true, lag: 60 });
  for (const [key, value] of first.f.stored) h.f.stored.set(key, value);
  const reopened = createGame(definition(), h.f.sdk, { seed: 'other' });
  const missing = events(reopened, 'save:missing');
  assert.equal(await reopened.save.restore(), true);
  assert.equal(reopened.state.value, 21);
  assert.deepEqual(missing, []);
});
