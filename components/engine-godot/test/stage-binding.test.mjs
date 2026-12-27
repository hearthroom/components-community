import test from 'node:test';
import assert from 'node:assert/strict';
import { createGodotBridge } from '../src/bridge.mjs';

const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture(methods = {}) {
  const received = [], listeners = new Map();
  const sdk = {
    capabilities: () => ({ contexts: true, rooms: false, modelPicker: true }),
    on(name, handler) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(handler);
    },
    room: { info() { throw new Error('rooms off'); } },
    ...methods,
  };
  const game = { state: { day: 1 }, dispatch() {} };
  const bridge = createGodotBridge({ sdk, game, mountGen: 1, isActive: () => true });
  const api = bridge.exposed;
  api.registerCallbacks({ onPlatformJson: raw => received.push(JSON.parse(raw)) });
  return { api, bridge, received, emit(name, value) { listeners.get(name)?.forEach(fn => fn(value)); } };
}

test('Godot handoff starts SDK actions inline, then sends one JSON envelope with the original id', async () => {
  const calls = [];
  const { api, received } = fixture({ context: { pickModel(...args) { calls.push(args); return Promise.resolve(null); } } });
  assert.equal(api.bridgeVersion(), 1);
  assert.equal(api.callPlatformJson('p1', 'context.pickModel', '{"id":"guide"}'), true);
  assert.equal(calls[0][0], 'guide');
  assert.equal(received.length, 0);
  await tick();
  assert.equal(received.length, 1);
  assert.equal(received[0].op, 'done');
  assert.equal(received[0].id, 'p1');
  assert.equal(received[0].ok, true);
  assert.equal(received[0].json, 'null');
});

test('Godot pause holds the terminal reply and clear detaches calls without a paid retry', async () => {
  let finish, signal;
  const { api, bridge, received } = fixture({ context: { run(id, vars, options) {
    signal = options.signal;
    return new Promise(resolve => { finish = resolve; });
  } } });
  api.callPlatformJson('id', 'context.run', '{"id":"guide","vars":{}}', true);
  bridge.deliverPaused(true);
  finish({ status: 'complete', text: '燈塔', settled: false });
  await tick();
  assert.equal(received.length, 0);
  bridge.deliverPaused(false);
  await tick();
  assert.equal(received.length, 1);
  assert.equal(JSON.parse(received[0].json).text, '燈塔');
  api.callPlatformJson('late', 'context.run', '{"id":"guide","vars":{}}', false);
  bridge.clear();
  assert.equal(signal.aborted, false);
  finish({ status: 'complete', text: 'late' });
  await tick();
  assert.equal(received.length, 1);
  assert.equal(api.callPlatformJson('gone', 'capabilities', '{}'), false);
  assert.equal(api.registerCallbacks({}), false);
});

test('Godot subscriptions forward only requested events and survive local resubscription', async () => {
  const { api, received, emit } = fixture();
  assert.equal(api.subscribePlatform('model:change'), true);
  emit('model:change', { name: 'first' });
  await tick();
  api.unsubscribePlatform('model:change');
  emit('model:change', { name: 'old' });
  api.subscribePlatform('model:change');
  emit('model:change', { name: 'last' });
  await tick();
  assert.deepEqual(received.map(e => [e.name, JSON.parse(e.json).name]), [['model:change','first'],['model:change','last']]);
});

test('Godot exposes only the common bridge factory in addition to existing bundle exports', async () => {
  const bundle = await import('../dist/index.mjs');
  assert.equal(typeof bundle.createPlatformBridge, 'function');
});

test('Godot delivers a paused exit once and detaches even after the scene stops listening', () => {
  const listeners = new Map();
  const sdk = { capabilities: () => ({ rooms: false }), on(name, fn) {
    const list = listeners.get(name) ?? [];
    list.push(fn);
    listeners.set(name, list);
  } };
  const seen = [];
  let exits = 0;
  for (let i = 0; i < 3; i++) {
    const b = createGodotBridge({ sdk, game: { dispatch() {} }, onExit: () => exits++ });
    b.exposed.registerCallbacks({ onPlatformJson: raw => seen.push(JSON.parse(raw)) });
    b.exposed.subscribePlatform('stage:close');
    if (i !== 2) b.exposed.unsubscribePlatform('stage:close');
    b.deliverPaused(true);
    listeners.get('stage:close').forEach(fn => fn());
    b.clear();
  }
  assert.equal(listeners.get('stage:close').length, 1);
  assert.equal(exits, 3);
  assert.deepEqual(seen.map(e => e.name), ['stage:close']);
});

test('restoring a save in the same conversation cannot strand a late managed budget', async () => {
  let invalidate, finish;
  const closes = [];
  const sdk = { capabilities: () => ({ contexts: true }), on() {}, batch: {
    open() { return new Promise(resolve => { finish = resolve; }); },
    close(batchId) { closes.push(batchId); return { batchId, status: 'closed', settled: true }; },
  } };
  const game = { dispatch() {}, on(name, handler) { if (name === 'route:invalidate') invalidate = handler; } };
  const bridge = createGodotBridge({ sdk, game });
  const params = { options: { maxCharge: 8, idempotencyKey: 'first' } };
  bridge.exposed.callPlatformJson('id', 'batch.open', JSON.stringify(params), false, true);
  invalidate?.({ reason: 'restore' });
  finish({ batchId: 'batch1', maxCharge: 8 });
  await tick();
  bridge.clear();
  await tick();
  assert.deepEqual(closes, ['batch1']);
});

test('a resume handler can call the SDK and interrupted room replay cannot announce a stale resume', async () => {
  const reads = [], replies = [], pages = [];
  const { api, bridge } = fixture({
    capabilities: () => ({ contexts: true, rooms: true }),
    context: { models(id) { reads.push(id); return []; } },
    room: { info: () => ({ code: 'room', self: 'me' }), messages() {
      return new Promise(resolve => pages.push(resolve));
    } },
  });
  api.registerCallbacks({ onPaused(value) {
    replies.push(value);
    if (!value) api.callPlatformJson('read', 'context.models', '{"id":"guide"}');
  } });
  api.subscribePlatform('room:message');
  bridge.deliverPaused(true);
  bridge.deliverPaused(false);
  await tick();
  bridge.deliverPaused(true);
  bridge.deliverPaused(false);
  pages.shift()({ items: [] });
  await tick();
  assert.deepEqual(replies, [true, true]);
  pages.shift()({ items: [] });
  await tick();
  assert.deepEqual(replies, [true, true, false]);
  assert.deepEqual(reads, ['guide']);
  bridge.clear();
});

test('unsupported calls return their id before sending the terminal packet', async () => {
  const { api, received } = fixture();
  assert.equal(api.callPlatformJson('x', 'context.models', '{"id":"guide"}'), true);
  assert.deepEqual(received, []);
  await tick();
  assert.equal(received[0].id, 'x');
  assert.equal(received[0].code, 'NOT_SUPPORTED');
});

for (const name of ['stage:close', 'dispose', 'back']) {
  test(name + ' blocks legacy writes before the exit handler and in pending microtasks', async () => {
    const listeners = new Map(), calls = [], exits = [];
    const sdk = { on(event, fn) { listeners.set(event, fn); } };
    const game = {
      dispatch() { calls.push('dispatch'); },
      turn: { run() { calls.push('run'); }, resume() { calls.push('resume'); }, cancel() { calls.push('cancel'); } },
      save: { checkpoint() { calls.push('save'); }, restore() { calls.push('restore'); } },
    };
    const bridge = createGodotBridge({ sdk, game, onExit: () => { exits.push('clear'); bridge.clear(); } });
    const api = bridge.exposed;
    function enqueue() {
      api.runTurnJson('id', '[{"step":"resolve"}]');
      api.resumePendingJson('r', true);
      api.checkpointJson('s');
      api.restoreJson('load');
    }
    api.registerCallbacks({ onPlatformJson(raw) {
      exits.push(JSON.parse(raw).name);
      api.dispatchJson('move', '{}');
      api.cancelTurn();
      enqueue();
    } });
    api.subscribePlatform(name);
    enqueue();
    listeners.get(name)();
    await tick();
    assert.deepEqual(exits, [name, 'clear']);
    assert.deepEqual(calls, []);
  });
}
