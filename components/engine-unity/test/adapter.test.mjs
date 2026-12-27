import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createGame } from '../../game-core/src/index.mjs';
import { definition, fixture } from '../../game-core/conformance/fixture.mjs';
import { createUnityAdapter } from '../dist/index.mjs';

const files = { loader: 'a.loader.js', framework: 'a.framework.js', wasm: 'a.wasm', data: 'a.data' };
function setup(options) {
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
  const adapter = createUnityAdapter({ sdk: f.sdk, files, options });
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

test('recognizes allocation failures without exposing raw engine output', async () => {
  for (const reason of ['Cannot enlarge memory arrays', new RangeError('WebAssembly.Memory(): could not allocate memory'),
    'Out of memory', 'Array buffer allocation failed']) {
    const f = setup();
    f.doc.create = async () => { throw reason; };
    await assert.rejects(f.adapter.mount(f.target, f.game), { code: 'out_of_memory' });
    assert.equal(f.adapter.canvas, null);
  }
});

test('a fatal loader banner ends startup even if the player arrives late', async () => {
  const f = setup(), late = Promise.withResolvers();
  f.doc.create = (_, config) => {
    config.showBanner('Optional feature unavailable', 'warning');
    config.showBanner('Failed to load framework', 'error');
    return late.promise;
  };
  const mounting = f.adapter.mount(f.target, f.game);
  setImmediate(() => late.resolve(f.instance));
  await assert.rejects(mounting, { code: 'load_failed' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.quits(), 1);
});

test('quitting one build cancels only its frame callbacks, including recursive scheduling', () => {
  const script = readFileSync(new URL('../templates/Starter/Packages/ai.sukisuki.hearthroom/Runtime/Plugins/WebGL/Frames.jspre', import.meta.url), 'utf8');
  const frames = new Map();
  let serial = 0;
  const page = { requestAnimationFrame(fn) { frames.set(++serial,fn); return serial; },
    cancelAnimationFrame(id) { frames.delete(id); } };
  const boot = vm.runInNewContext('(function(Module) { requestAnimationFrame(function tick(){requestAnimationFrame(tick)});\n'+script+'\n})',page);
  const one = {deinitializers:[]}, two = {deinitializers:[]};
  boot(one); boot(two);
  const fn = frames.get(1); frames.delete(1); fn();
  one.deinitializers.forEach(clean => clean());
  fn();
  assert.deepEqual([...frames.keys()], [2]);
  two.deinitializers.forEach(clean => clean());
  assert.equal(frames.size, 0);
});

test('a suspended Unity audio context closes even if the player never tapped', async () => {
  const script = readFileSync(new URL('../templates/Starter/Packages/ai.sukisuki.hearthroom/Runtime/Plugins/WebGL/Frames.jspre', import.meta.url), 'utf8');
  class Device {
    state = 'suspended';
    async close() { this.state = 'closed'; }
  }
  const boot = vm.runInNewContext('(function(Module){'+script+'\nreturn new AudioContext()})',{AudioContext:Device});
  const one = {deinitializers:[]}, two = {deinitializers:[]};
  const a = boot(one), b = boot(two);
  one.deinitializers.forEach(off=>off());
  assert.equal(a.state,'closed');
  assert.equal(b.state,'suspended');
});

test('release the mounted WebGL surface only after Unity has finished quitting', async () => {
  const f = setup(), stop = Promise.withResolvers();
  let released = 0;
  f.doc.create = canvas => {
    canvas.getContext = () => ({getExtension: name => name === 'WEBGL_lose_context'
      ? {loseContext: () => released++} : null});
    return {...f.instance, Quit:()=>stop.promise};
  };
  await f.adapter.mount(f.target,f.game);
  f.adapter.unmount();
  assert.equal(released,0);
  stop.resolve();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(released,1);
});

test('timeout and leaving during boot detach loader hooks even if startup never resolves', async () => {
  const f = setup();
  let hooks = 0;
  f.doc.create = (_,config) => {
    hooks++;
    config.deinitializers.push(()=>hooks--);
    return new Promise(()=>{});
  };
  const a = createUnityAdapter({files,sdk:f.sdk,options:{timeoutMs:35}});
  for (const cancel of [false,true,false]) {
    const pending = a.mount(f.target,f.game);
    await new Promise(resolve=>setImmediate(resolve));
    if (cancel) a.unmount();
    await assert.rejects(pending,{code:cancel?'unmounted':'load_timeout'});
    assert.equal(hooks,0);
  }
});

test('an existing game without a C# receiver gets no messages or request hooks', async () => {
  const f = setup({ bridge: false });
  let surface;
  f.doc.create = canvas => { surface = canvas; return f.instance; };
  await f.adapter.mount(f.target, f.game);
  try {
    f.adapter.pause();
    f.adapter.resume();
    f.adapter.setMuted(true);
    f.adapter.rebuild({});
    assert.deepEqual(f.sent, []);
    assert.equal(surface.hearthroomRequest, undefined);
  } finally { f.adapter.unmount(); }
  assert.equal(f.quits(), 1);
});

test('cancelling startup also releases resources registered by the late framework', async () => {
  const f = setup(), started = Promise.withResolvers();
  let released = 0;
  f.doc.create = (_, config) => {
    started.resolve(config);
    return new Promise(() => {});
  };
  const pending = f.adapter.mount(f.target, f.game);
  const { deinitializers } = await started.promise;
  f.adapter.unmount();
  await assert.rejects(pending, { code: 'unmounted' });

  deinitializers.push(() => { throw new Error('already removed'); });
  deinitializers.push(() => released++);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(released, 1);
});

test('an abandoned boot releases WebGL even when the late Unity Quit never finishes', async () => {
  const f = setup(), started = Promise.withResolvers(), late = Promise.withResolvers();
  let released = false;
  f.doc.create = canvas => {
    canvas.getContext = () => ({
      isContextLost: () => released,
      getExtension: () => ({loseContext: () => { released = true; }}),
    });
    started.resolve();
    return late.promise;
  };
  const pending = f.adapter.mount(f.target, f.game);
  await started.promise;
  f.adapter.unmount();
  await assert.rejects(pending, { code: 'unmounted' });
  let quits = 0;
  late.resolve({ ...f.instance, Quit() { quits++; return new Promise(() => {}); } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(quits, 1);
  assert.equal(released, true);
});

test('C# can read capabilities and subscribe without the launcher opting into a particular game', async()=>{
  const f=setup();
  await f.game.save.restore();
  await f.adapter.mount(f.target,f.game);
  const lib=plugin(f.adapter.canvas);
  assert.equal(lib.HearthroomStage('version',0,'','',0),1);
  assert.equal(lib.HearthroomStage('call',1,'capabilities','{}',0),1);
  await new Promise(resolve=>setImmediate(resolve));
  const reply=f.sent.find(v=>v.kind==='reply'&&v.id===1);
  assert.equal(reply.ok,true);
  assert.equal(typeof JSON.parse(reply.json).contexts,'boolean');
  assert.equal(lib.HearthroomStage('subscribe',0,'generation:phase','',0),1);
  f.emit('generation:phase',{phase:'idle'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(f.sent.some(p=>p.name==='generation:phase' && JSON.parse(p.json).phase==='idle'));
  assert.equal(lib.HearthroomStage('unsubscribe',0,'generation:phase','',0),1);
  f.adapter.unmount();
  assert.equal(lib.HearthroomStage('version',0,'','',0),0);
});

test('a paused C# client receives teardown once before Unity quits and cannot start more calls',async()=>{
  const f=setup();
  await f.game.save.restore();
  await f.adapter.mount(f.target,f.game);
  const lib=plugin(f.adapter.canvas);
  assert.equal(lib.HearthroomStage('subscribe',0,'stage:close','',0),1);
  const send=f.instance.SendMessage;
  let accepted, legacy, run;
  f.instance.SendMessage=(...args)=>{
    send(...args);
    if(f.sent.at(-1).name==='stage:close') {
      accepted=lib.HearthroomStage('call',3,'capabilities','{}',0);
      legacy=lib.HearthroomRequest(4,JSON.stringify({type:'dispatch',command:'move',args:{by:1}}));
      run=lib.HearthroomRequest(5,JSON.stringify({type:'turn',steps:[{step:'resolve'}]}));
    }
  };
  f.adapter.pause();
  f.emit('stage:close');
  assert.deepEqual([accepted,legacy,run],[0,0,0]);
  assert.equal(f.sent.filter(p=>p.name==='stage:close').length,1);
  await Promise.resolve();
  assert.equal(f.quits(),1);
});

test('a synchronous refusal reaches C# only after the caller can store its id',async()=>{
  const f=setup();
  await f.game.save.restore();
  await f.adapter.mount(f.target,f.game);
  const lib=plugin(f.adapter.canvas);
  const read=()=>f.sent.filter(p=>p.kind==='reply'&&p.id===49);
  assert.equal(lib.HearthroomStage('call',49,'context.setModel','{}',0),1);
  assert.equal(read().length,0);
  await Promise.resolve();
  assert.equal(read().length,1);
  assert.equal(read()[0].code,'NOT_SUPPORTED');
  f.adapter.unmount();
});

test('only the latest resume notifies Unity once the bridge accepts new calls',async()=>{
  const f=setup();
  await f.game.save.restore();
  await f.adapter.mount(f.target,f.game);
  const lib=plugin(f.adapter.canvas), results=[];
  assert.equal(lib.HearthroomStage('version',0,'','',0),1);
  const send=f.instance.SendMessage;
  f.instance.SendMessage=(...args)=>{
    send(...args);
    if(f.sent.at(-1).kind==='pause' && !f.sent.at(-1).flag) {
      results.push(lib.HearthroomStage('call',42,'capabilities','{}',0));
    }
  };
  f.adapter.pause(); f.adapter.resume(); f.adapter.pause(); f.adapter.resume();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(results,[1]);
  assert.equal(f.sent.find(p=>p.kind==='reply' && p.id===42)?.ok,true);
  f.adapter.unmount();
});
