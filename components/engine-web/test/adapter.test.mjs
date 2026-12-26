import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../../game-core/src/index.mjs';
import { definition, fixture, planSteps } from '../../game-core/conformance/fixture.mjs';
import { createWebAdapter } from '../dist/index.mjs';

function stage() {
  const doc = new EventTarget();
  doc.defaultView = { devicePixelRatio: 3, ResizeObserver: class {
    constructor(fn) { doc.resize = fn; }
    observe() {}
    disconnect() { doc.resize = null; }
  }};
  doc.createElement = () => Object.assign(new EventTarget(), {
    ownerDocument: doc, children: [], style: {},
    append(child) { this.children.push(child); child.remove = () => this.children.splice(this.children.indexOf(child), 1); },
  });
  return Object.assign(doc.createElement(), { clientWidth: 390, clientHeight: 844 });
}

function setup(stored) {
  const f = fixture({ stored });
  const game = createGame(definition(), f.sdk, { seed: 'demo' });
  return { ...f, game, target: stage() };
}

test('player input, a real core turn with simulated AI and cold restore', async () => {
  const a = setup();
  await a.game.save.restore();
  let message;
  const events = [], states = [];
  const loader = ctx => {
    message = ctx.message;
    assert.equal(ctx.sdk, undefined);
    return { onEvents: rows => events.push(...rows), rebuild: state => states.push(state.value) };
  };
  const engine = createWebAdapter({ sdk: a.sdk, loader });
  await engine.mount(a.target, a.game);
  await assert.rejects(message({ type: 'unknown' }), { code: 'invalid_message' });
  await assert.rejects(message({ type: 'turn', steps: {} }), { code: 'invalid_message' });
  assert.equal((await message({ type: 'dispatch', command: 'move', args: { by: 0 } })).ok, false);
  assert.equal((await message({ type: 'dispatch', command: 'move', args: { by: 3 } })).ok, true);
  assert.equal(events[0].type, 'moved');
  const turn = await message({ type: 'turn', steps: planSteps });
  assert.deepEqual(turn.rows, [{ step: 'resolve', status: 'applied' }]);
  assert.equal(turn.state.value, 5);
  assert.equal(a.calls.filter(([k]) => k === 'run').length, 1);
  assert.equal((await message({ type: 'checkpoint' })).ok, true);
  const old = message;
  engine.unmount();
  await assert.rejects(old({ type: 'turn', steps: planSteps }), { code: 'unmounted' });
  const b = setup(a.stored);
  await engine.mount(b.target, b.game);
  const restored = await message({ type: 'restore' });
  assert.equal(restored.ok, true);
  assert.equal(restored.state.value, 5);
  assert.equal(states.at(-1), 5);
  assert.deepEqual(b.game.replay(b.game.log()), b.game.state);
  engine.unmount();
});

test('manifest URLs, progress, resize, independent pause reasons and cleanup', async () => {
  const { target, sdk, game, emit } = setup();
  const doc = target.ownerDocument, progress = [], pauses = [], sizes = [];
  let quits = 0, ctx;
  const engine = createWebAdapter({ sdk, files: { data: 'level' },
    options: { onProgress: n => progress.push(n) }, loader(c) {
      ctx = c;
      c.progress(0.4);
      return { resize: m => sizes.push(m), pause: () => pauses.push(true), resume: () => pauses.push(false),
        dispose() { quits++; } };
    } });
  await engine.mount(target, { ...game, assets: { url: key => '/gh/' + key + '?h=123' } });
  assert.equal(ctx.urls.data, '/gh/level?h=123');
  assert.deepEqual(progress, [0, 0.4, 1]);
  assert.ok(ctx.canvas.id);
  assert.equal(ctx.canvas.width, 780);
  target.clientWidth = 1920;
  doc.resize();
  assert.ok(ctx.canvas.width * ctx.canvas.height <= 2400000);
  assert.equal(sizes.at(-1).cssWidth, 1920);
  engine.pause();
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  engine.resume();
  assert.deepEqual(pauses, [true]);
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(pauses, [true, false]);
  emit('stage:close');
  engine.unmount();
  assert.equal(quits, 1);
  assert.equal(doc.resize, null);
  assert.equal(ctx.signal.aborted, true);
  assert.equal(target.children.length, 0);
});

test('manifest module entry instantiates a real WebAssembly module', async () => {
  const { target, game } = setup();
  const urls = {
    entry: 'data:text/javascript,' + encodeURIComponent('export default async ctx => ({ instance: await ctx.instantiate() })'),
    code: 'data:application/wasm;base64,AGFzbQEAAAA=',
  };
  const engine = createWebAdapter({ files: { entry: 'entry', wasm: 'code' } });
  await engine.mount(target, { ...game, assets: { url: key => urls[key] } });
  assert.ok(engine.engine.instance instanceof WebAssembly.Instance);
  engine.unmount();
});

test('failed loader, missing manifest file and timeout clean up the entire mount', async () => {
  const { target, game } = setup();
  for (const [opts, code] of [
    [{ files: { entry: 'missing' } }, 'asset_missing'],
    [{ loader() { throw Error('failure'); } }, 'load_failed'],
    [{ loader: () => new Promise(() => {}), options: { timeoutMs: 5 } }, 'load_timeout'],
  ]) {
    await assert.rejects(createWebAdapter(opts).mount(target, game), { code });
    assert.equal(target.children.length, 0);
    assert.equal(target.ownerDocument.resize, null);
  }
});

test('late completion cannot replace a new mount or issue a stale request', { timeout: 2000 }, async () => {
  const { target, game } = setup();
  const late = Promise.withResolvers(), started = Promise.withResolvers();
  let count = 0, disposed = 0;
  const adapter = createWebAdapter({ loader(ctx) {
    if (++count === 1) { started.resolve(ctx); return late.promise; }
    return { current: true };
  } });
  const old = adapter.mount(target, game);
  const ctx = await started.promise;
  const check = assert.rejects(old, { code: 'unmounted' });
  await adapter.mount(target, game);
  await check;
  late.resolve({ dispose() { disposed++; } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(disposed, 1);
  assert.equal(adapter.engine.current, true);
  await assert.rejects(ctx.message({ type: 'checkpoint' }), { code: 'unmounted' });
  adapter.unmount();
});

test('pending requests cannot return the new route state or a rejected turn payload', async () => {
  const { target, game } = setup();
  let message, changed;
  const result = Promise.withResolvers();
  const adapter = createWebAdapter({ loader: ctx => { message = ctx.message; return {}; } });
  const turn = { run: () => result.promise };
  await adapter.mount(target, { ...game, turn, on(name, fn) { if (name === 'route:invalidate') changed = fn; } });
  const pending = message({ type: 'turn', steps: planSteps });
  changed({ reason: 'navigation' });
  result.resolve({ rows: [] });
  await assert.rejects(pending, { code: 'route_changed' });
  turn.run = async () => { throw Object.assign(new Error('detail'), { code: 'busy' }); };
  await assert.rejects(message({ type: 'turn', steps: planSteps }), { code: 'busy', message: 'busy' });
  adapter.unmount();
});

test('transient state stops at route and mount boundaries', async () => {
  const { game, target } = setup();
  const received = [];
  let invalidate;
  const core = { ...game, on(name, fn) { if (name === 'route:invalidate') invalidate = fn; } };
  const adapter = createWebAdapter({ loader: () => ({ restoreTransient: value => received.push(value) }) });
  await adapter.mount(target, core);
  adapter.restoreTransient(1);
  invalidate({ reason: 'navigation' });
  assert.equal(adapter.snapshotTransient(), null);
  adapter.restoreTransient(2);
  await adapter.mount(target, core);
  assert.equal(received.at(-1), null);
  adapter.unmount();
});
