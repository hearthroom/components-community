import test from 'node:test';
import assert from 'node:assert/strict';
import { createGallery, createSwitch, utf8Bytes } from '../src/gallery.mjs';

function memoryStore(initial) {
  const data = Object.assign({}, initial);
  return { data, get: (k, fb) => (k in data ? data[k] : fb), set: (k, v) => { data[k] = JSON.parse(JSON.stringify(v)); } };
}
const ALLOWED = [{ id: 'item-a', actor: 'actor-1' }, { id: 'item-b', actor: 'actor-2' }];
const context = { conversationId: 'conv-1', generation: 2, page: { done: true, beatIndex: 3, serverId: 'srv-9' } };
function event(over) {
  return Object.assign({ conversationId: 'conv-1', generation: 2, beatIndex: 3, serverId: 'srv-9', replayKey: 'k:3:actor-1:item-a', itemId: 'item-a', actor: 'actor-1' }, over);
}

test('utf8Bytes counts surrogate pairs as four bytes', () => {
  assert.equal(utf8Bytes('a' + String.fromCharCode(0xe9, 0x4e2d, 0xd83d, 0xde00)), 1 + 2 + 3 + 4);
});

test('gallery records an eligible item once and reports duplicates', () => {
  const store = memoryStore();
  const c = createGallery(store, ALLOWED, { key: 'gallery' });
  assert.equal(c.read().status, 'empty');
  assert.deepEqual(c.recordPerformed(event(), context).ids, ['item-a']);
  assert.equal(c.recordPerformed(event(), context).status, 'duplicate');
  assert.deepEqual(store.data.gallery, { schemaVersion: 1, items: ['item-a'] });
});

test('gallery ignores events from another page, generation or actor', () => {
  const c = createGallery(memoryStore(), ALLOWED, { key: 'gallery' });
  assert.equal(c.recordPerformed(event({ generation: 1 }), context).status, 'ignored');
  assert.equal(c.recordPerformed(event({ beatIndex: 4 }), context).status, 'ignored');
  assert.equal(c.recordPerformed(event({ actor: 'actor-2' }), context).status, 'ignored');
  assert.equal(c.recordPerformed(event({ serverId: null }), context).status, 'ignored');
  assert.equal(c.recordPerformed(event(), { ...context, page: { ...context.page, done: false } }).status, 'ignored');
});

test('gallery refuses malformed stored ids, oversized data and bad catalogs', () => {
  const bad = createGallery(memoryStore({ gallery: { schemaVersion: 1, items: ['item-a', 'Not An Id'] } }), ALLOWED, { key: 'gallery' });
  assert.deepEqual(bad.read(), { status: 'invalid', ids: ['item-a'], storage: 'unconfirmed', durability: 'unknown' });
  assert.equal(bad.recordPerformed(event({ itemId: 'item-b', actor: 'actor-2', replayKey: 'x' }), context).status, 'invalid');
  const tiny = createGallery(memoryStore(), ALLOWED, { key: 'gallery', maxBytes: 20 });
  assert.equal(tiny.recordPerformed(event(), context).status, 'oversized');
  assert.throws(() => createGallery(memoryStore(), [{ id: 'Bad Id', actor: 'a' }], { key: 'g' }), TypeError);
  assert.throws(() => createGallery(memoryStore(), [ALLOWED[0], ALLOWED[0]], { key: 'g' }), TypeError);
});

function deferred() { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; }
const tick = () => new Promise((r) => setImmediate(r));

test('switch: a newer select wins over a slower earlier load', async () => {
  const loads = { slow: deferred(), fast: deferred() }, commits = [];
  const sw = createSwitch({ has: (id) => id in loads, load: (id) => loads[id].promise, commit: (id) => commits.push(id), clear: () => commits.push('clear') });
  const first = sw.select('slow'), second = sw.select('fast');
  loads.fast.resolve({ ok: 1 }); await second;
  loads.slow.resolve({ ok: 1 }); await first;
  assert.deepEqual(commits, ['fast']);
  assert.equal(sw.state().current, 'fast');
});

test('switch: selection waits for IME composition and hiding cancels a load', async () => {
  const commits = [];
  let pending = null;
  const sw = createSwitch({ has: () => true, load: () => (pending = deferred()).promise, commit: (id) => commits.push(id), clear: () => {} });
  sw.compositionStart();
  await sw.select('theme-a');
  assert.equal(pending, null);
  sw.compositionEnd(); await tick();
  sw.setVisible(false);
  pending.resolve({ ok: 1 }); await tick();
  assert.deepEqual(commits, []);
  sw.setVisible(true); await tick();
  pending.resolve({ ok: 1 }); await tick();
  assert.deepEqual(commits, ['theme-a']);
});

test('switch: a failed load clears and keeps the error', async () => {
  let cleared = 0;
  const sw = createSwitch({ has: () => true, load: () => null, commit: () => {}, clear: () => { cleared++; } });
  await sw.select('theme-a');
  assert.equal(cleared, 1);
  assert.equal(sw.state().error, 'switch:load');
  assert.equal(sw.state().current, null);
});

test('gallery awaits an async store and skips ids no longer in the catalog', async () => {
  const store = memoryStore({ g: { schemaVersion: 1, items: ['retired'] } });
  const set = store.set;
  store.set = (k, v) => { set(k, v); return Promise.resolve(); };
  const gallery = createGallery(store, ALLOWED, { key: 'g' });
  assert.equal(gallery.read().status, 'ok');
  assert.deepEqual(gallery.read().ids, []);
  const recorded = await gallery.recordPerformed(event(), context);
  assert.equal(recorded.status, 'recorded');
  assert.deepEqual(recorded.ids, ['item-a']);
  assert.deepEqual(store.data.g.items, ['retired', 'item-a']);
  store.set = () => Promise.reject(Error('quota'));
  assert.equal((await gallery.recordPerformed(event({ itemId: 'item-b', actor: 'actor-2', replayKey: 'k:3:actor-2:item-b' }), context)).status, 'write-error');
});
