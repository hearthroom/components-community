import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createGame } from '../../game-core/src/index.mjs';
import { definition, fixture } from '../../game-core/conformance/fixture.mjs';
import { createUnityAdapter } from '../dist/index.mjs';

const files = { loader: 'a.loader.js', framework: 'a.framework.js', wasm: 'a.wasm', data: 'a.data' };
function setup() {
  const f = fixture();
  const doc = new EventTarget();
  const scripts = [];
  doc.defaultView = {};
  doc.head = { append(script) {
    scripts.push(script);
    doc.defaultView.createUnityInstance = (...args) => doc.create(...args);
    script.onload();
  } };
  doc.createElement = () => Object.assign(new EventTarget(), {
    ownerDocument: doc, style: {}, append() {}, remove() { this.removed = true; },
  });
  const game = createGame(definition(), f.sdk, { assetManifest: { version: 1,
    assets: Object.fromEntries(Object.values(files).map((name, i) => [name, { url: 'https://assets.invalid/' + name + '?v=' + i }])) } });
  const adapter = createUnityAdapter({ sdk: f.sdk, files });
  const target = doc.createElement();
  const sent = [];
  let quits = 0;
  const instance = {
    SendMessage(obj, method, data) {
      assert.equal(obj, 'Hearthroom');
      assert.equal(method, 'Receive');
      sent.push(JSON.parse(data));
    },
    async Quit() { quits++; },
  };
  doc.create = () => instance;
  return { ...f, target, game, adapter, sent, instance, scripts, doc, quits: () => quits };
}

function plugin(canvas) {
  const lib = {};
  const code = readFileSync(new URL('../templates/Starter/Packages/ai.sukisuki.hearthroom/Runtime/Plugins/WebGL/Hearthroom.jslib', import.meta.url), 'utf8');
  vm.runInNewContext(code, { mergeInto: Object.assign, LibraryManager: { library: lib }, Module: { canvas }, UTF8ToString: s => s });
  return lib;
}

test('the real plugin talks to a fake browser loader, real game core and simulated model', async () => {
  const f = setup();
  let config;
  f.doc.create = (canvas, c, progress) => { config = c; progress(0.5); return f.instance; };
  await f.game.save.restore();
  await f.adapter.mount(f.target, f.game);
  assert.equal(f.scripts[0].src, f.game.assets.url(files.loader));
  for (const [key, slot] of [['dataUrl','data'],['frameworkUrl','framework'],['codeUrl','wasm']]) {
    assert.equal(config[key], f.game.assets.url(files[slot]));
  }
  assert.equal(config.matchWebGLToCanvasSize, false);
  const lib = plugin(f.adapter.canvas);
  let id = 0;
  async function call(req) {
    assert.equal(lib.HearthroomRequest(++id, JSON.stringify(req)), 1);
    for (let i = 0; i < 100; i++) {
      const reply = f.sent.find(e => e.id === id);
      if (reply) return reply;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.fail('request unanswered');
  }
  assert.equal((await call({ type: 'dispatch', command: 'move', args: { by: 1 } })).ok, true);
  const turn = await call({ type: 'turn', steps: [{ step: 'resolve' }] });
  assert.equal(turn.ok, true);
  assert.equal(JSON.parse(turn.state).value, 3);
  assert.equal((await call({ type: 'checkpoint' })).ok, true);
  assert.equal((await call({ type: 'restore' })).ok, true);
  assert.equal((await call({ type: 'other' })).code, 'invalid_message');
  assert.ok(f.sent.some(e => e.kind === 'events'));
  f.adapter.pause();
  f.adapter.resume();
  assert.deepEqual(f.sent.filter(e => e.kind === 'pause').map(e => e.flag), [true, false]);
  f.emit('stage:close');
  assert.equal(f.quits(), 1);
  assert.equal(lib.HearthroomRequest(55, '{}'), 0);
});

test('failed creation and missing files do not leave a bridge behind', async () => {
  const f = setup();
  let canvas;
  f.doc.create = c => { canvas = c; throw Error('load'); };
  await assert.rejects(f.adapter.mount(f.target, f.game), { code: 'load_failed' });
  assert.equal(plugin(canvas).HearthroomRequest(1, '{}'), 0);
  const incomplete = createUnityAdapter({ files: { ...files, data: undefined } });
  await assert.rejects(incomplete.mount(f.target, f.game), { code: 'asset_missing' });
});

test('close during initialization quits a late player exactly once', async () => {
  const f = setup(), start = Promise.withResolvers(), finish = Promise.withResolvers();
  f.doc.create = () => { start.resolve(); return finish.promise; };
  const mounting = f.adapter.mount(f.target, f.game);
  await start.promise;
  f.emit('dispose');
  await assert.rejects(mounting, { code: 'unmounted' });
  finish.resolve(f.instance);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.quits(), 1);
});

test('loader receives direct, uncompressed HTTP files including .data', async t => {
  const { createServer } = await import('node:http');
  const { once } = await import('node:events');
  const data = Buffer.alloc(34);
  data.write('UnityWebData1.0');
  data.writeUInt32LE(33,16);
  data.writeUInt32LE(33,20);
  data.writeUInt32LE(1,24);
  data.writeUInt32LE(1,28);
  data.write('x!',32);
  const server = createServer((req, res) => {
    const type = req.url.endsWith('.data') ? 'application/octet-stream' :
      req.url.endsWith('.wasm') ? 'application/wasm' : 'text/javascript';
    res.writeHead(200, { 'Content-Type': type });
    res.end(req.url.endsWith('.data') ? data : '');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const f = setup();
  f.doc.create = async (canvas, config) => {
    const result = await fetch(config.dataUrl);
    assert.equal(result.headers.get('content-encoding'), null);
    assert.equal(result.headers.get('content-type'), 'application/octet-stream');
    assert.deepEqual(Buffer.from(await result.arrayBuffer()), data);
    assert.equal((await fetch(config.codeUrl)).headers.get('content-type'), 'application/wasm');
    return f.instance;
  };
  await f.adapter.mount(f.target, { ...f.game,
    assets: { url: key => 'http://127.0.0.1:' + server.address().port + '/' + key } });
  f.adapter.unmount();
});

test('queued startup requests cannot reveal a previous conversation after navigation', async () => {
  const f = setup();
  let invalidate;
  const game = { ...f.game, state: { count: 12 }, on(name, fn) {
    if (name === 'route:invalidate') invalidate = fn;
  }};
  f.doc.create = async canvas => {
    plugin(canvas).HearthroomRequest(88, '{"type":"state"}');
    await new Promise(resolve => setImmediate(resolve));
    invalidate({ reason: 'navigation' });
    game.state = { count: 0 };
    return f.instance;
  };
  await f.adapter.mount(f.target, game);
  assert.deepEqual(f.sent.find(e => e.id === 88), { kind: 'reply', id: 88, ok: false, code: 'route_changed' });
  assert.equal(f.sent.find(e => e.kind === 'state').state, '{"count":0}');
  f.adapter.unmount();
});

test('a missing factory cannot silently reuse the previous build', async () => {
  const f = setup();
  await f.adapter.mount(f.target, f.game);
  f.adapter.unmount();
  f.doc.head.append = script => script.onload();
  await assert.rejects(f.adapter.mount(f.target, f.game), { code: 'invalid_loader' });
  assert.equal(f.quits(), 1);
});

test('tap-only games keep browser clicks and release their canvas touch filter on unmount', async () => {
  for (const tapOnly of [true, false]) {
    const { sdk, game, target } = setup();
    const adapter = createUnityAdapter({ sdk, files, options: tapOnly ? { tapOnly } : {} });
    await adapter.mount(target, game);
    const canvas = adapter.canvas;
    const observed = [];
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'click']) {
      canvas.addEventListener(type, () => observed.push(type));
      assert.equal(canvas.dispatchEvent(new Event(type, { cancelable: true })), true);
    }
    assert.deepEqual(observed, tapOnly ? ['click'] : ['touchstart','touchmove','touchend','touchcancel','click']);
    adapter.unmount();
    canvas.dispatchEvent(new Event('touchstart'));
    assert.equal(observed.at(-1), 'touchstart');
  }
});
