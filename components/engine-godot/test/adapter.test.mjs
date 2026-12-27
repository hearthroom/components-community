import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame, hashState } from '../../game-core/src/index.mjs';
import { createGodotAdapter, computeCanvasMetrics } from '../src/adapter.mjs';
import { createGodotBridge } from '../src/bridge.mjs';
import { createGodotUrlRouter } from '../src/url-router.mjs';
import { starterGameDef, mountGodotStarter } from '../templates/starter/index.mjs';

function makeDomFixture({ webgl2 = true, width = 1280, height = 720, dpr = 2 } = {}) {
  const createdCanvases = [];
  const docListeners = new Map();
  const workletCalls = [];

  function createMockCanvas() {
    const canvasListeners = new Map();
    const c = {
      id: '',
      style: {},
      width: 0,
      height: 0,
      tabIndex: -1,
      removed: false,
      getContextCalls: 0,
      contextLost: false,
      addEventListener(type, fn) {
        if (!canvasListeners.has(type)) canvasListeners.set(type, new Set());
        canvasListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        canvasListeners.get(type)?.delete(fn);
      },
      emit(type, ev = {}) {
        let stopped = false;
        const event = { type, preventDefault() {}, stopImmediatePropagation() { stopped = true; }, ...ev };
        for (const fn of [...(canvasListeners.get(type) ?? [])]) { if (stopped) break; fn(event); }
      },
      getContext(kind) {
        c.getContextCalls++;
        if (kind !== 'webgl2' || !webgl2) return null;
        return {
          getExtension(name) {
            if (name === 'WEBGL_lose_context') {
              return { loseContext() { c.contextLost = true; } };
            }
            return null;
          },
        };
      },
      remove() { c.removed = true; },
    };
    createdCanvases.push(c);
    return c;
  }

  const createdScripts = [];
  const doc = {
    hidden: false,
    head: {
      appendChild(node) {
        if (node?.tagName === 'SCRIPT') createdScripts.push(node);
      },
    },
    createElement(tag) {
      if (tag === 'script') {
        const listeners = new Map();
        return {
          tagName: 'SCRIPT',
          src: '',
          async: false,
          crossOrigin: '',
          addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type).add(fn);
          },
          removeEventListener(type, fn) {
            listeners.get(type)?.delete(fn);
          },
          emit(type) {
            for (const fn of [...(listeners.get(type) ?? [])]) fn();
          },
        };
      }
      assert.equal(tag, 'canvas');
      return createMockCanvas();
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    emit(type, ev = {}) {
      for (const fn of [...(docListeners.get(type) ?? [])]) fn(ev);
    },
  };

  const container = {
    clientWidth: width,
    clientHeight: height,
    ownerDocument: doc,
    children: [],
    appendChild(child) { this.children.push(child); },
  };

  class MockAudioWorklet {
    async addModule(url, opts) {
      workletCalls.push({ url, opts });
    }
  }

  const origFetch = async (url, init) => new Response(`fetched:${url}`, { headers: { 'x-cred': String(init?.credentials ?? '') } });
  const env = {
    document: doc,
    devicePixelRatio: dpr,
    innerWidth: width,
    innerHeight: height,
    location: { origin: 'https://c100001.sukisuki.ai' },
    fetch: origFetch,
    AudioWorklet: MockAudioWorklet,
  };

  return { createdCanvases, createdScripts, doc, container, env, workletCalls, origFetch };
}

function makeAssets(mode = 'github', { includeWorklets = true } = {}) {
  const hash = 'a'.repeat(64);
  const sig = 's'.repeat(43);
  const commit = 'b'.repeat(40);
  const base = mode === 'github'
    ? `/gh/author/godot-demo/${commit}/assets/godot`
    : 'https://assets.harperharbor.com/u/author/godot';
  const suffix = mode === 'github' ? `?h=${hash}&n=1024&s=${sig}` : '';
  const manifest = {
    version: 1,
    assets: {
      'godot/game.js': { path: 'godot/game.js', bytes: 1024, sha256: hash, group: 'godot', kind: 'script', aiGenerated: false, url: `${base}/game.js${suffix}` },
      'godot/game.wasm': { path: 'godot/game.wasm', bytes: 2048, sha256: hash, group: 'godot', kind: 'wasm', aiGenerated: false, url: `${base}/game.wasm${suffix}` },
      'godot/game.pck': { path: 'godot/game.pck', bytes: 4096, sha256: hash, group: 'godot', kind: 'pck', aiGenerated: false, url: `${base}/game.pck${suffix}` },
      ...(includeWorklets ? {
        'godot/game.audio.worklet.js': { path: 'godot/game.audio.worklet.js', bytes: 512, sha256: hash, group: 'godot', kind: 'script', aiGenerated: false, url: `${base}/game.audio.worklet.js${suffix}` },
        'godot/game.audio.position.worklet.js': { path: 'godot/game.audio.position.worklet.js', bytes: 256, sha256: hash, group: 'godot', kind: 'script', aiGenerated: false, url: `${base}/game.audio.position.worklet.js${suffix}` },
      } : {}),
    },
  };
  return {
    manifest: () => structuredClone(manifest),
    url(key) {
      const entry = manifest.assets[key];
      if (!entry) throw new Error('missing asset: ' + key);
      return entry.url.startsWith('/gh/') ? `https://c100001.sukisuki.ai${entry.url}` : entry.url;
    },
  };
}

test('bridge enforces SOP §4 content protection and runs unquoted P0 turns without charge caps', async () => {
  const turnCalls = [];
  const state = { day: 1, shards: 0 };
  const fakeSdk = { secretPrompt: 'DO_NOT_LEAK', context: { run() { throw new Error('direct sdk access forbidden'); } } };
  const fakeGame = {
    get state() { return state; },
    get turnNo() { return 2; },
    get locked() { return null; },
    get capabilities() { return { contexts: true, cardTools: true, saves: true, archive: false, shared: false }; },
    dispatch(name, args, opts) {
      assert.equal(opts.source, 'player');
      state.day += 1;
      return { ok: true, events: [{ type: 'moved', name, args }] };
    },
    turn: {
      async run(steps, opts) {
        turnCalls.push({ steps, opts });
        return {
          charged: 12,
          maxCharge: 96,
          expectedCharge: 4,
          rows: [{ step: 'ask_oracle', channel: 'context', status: 'applied', charged: 12, settled: true }],
        };
      },
      pending: () => null,
      resume: async () => null,
      cancel: async () => {},
    },
    save: {
      checkpoint: async () => ({ ok: true, bytes: 128 }),
      restore: async () => false,
    },
    _internalSdk: fakeSdk,
  };

  let active = true;
  const bridge = createGodotBridge({ game: fakeGame, mountGen: 7, isActive: () => active });
  const exposed = bridge.exposed;

  assert.equal(Object.isFrozen(exposed), true);
  assert.equal(Object.getPrototypeOf(exposed), null);
  for (const forbidden of ['sdk', '_internalSdk', 'parent', 'postMessage', 'context', 'message', 'history', 'shared', 'assets']) {
    assert.equal(forbidden in exposed, false, `must not expose ${forbidden}`);
  }

  const turnQueue = [];
  const saveQueue = [];
  const nextFrom = (queue, label) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for ${label}`)), 2000);
    queue.push((val) => { clearTimeout(timer); resolve(val); });
  });
  exposed.registerCallbacks({
    onTurnCompleted(reqId, json) {
      const payload = { reqId, data: JSON.parse(json) };
      turnQueue.shift()?.(payload);
    },
    onSaveResult(reqId, json) {
      const payload = { reqId, data: JSON.parse(json) };
      saveQueue.shift()?.(payload);
    },
  });

  const turnDone = nextFrom(turnQueue, 'onTurnCompleted');
  const ack = JSON.parse(exposed.runTurnJson('turn_1', JSON.stringify([
    { step: 'ask_oracle', input: { prompt: 'listen' }, maxCharge: 999, extra: 'ignored' },
  ])));
  assert.equal(ack.accepted, true);
  const completedPayload = await turnDone;

  assert.equal(turnCalls.length, 1);
  assert.deepEqual(turnCalls[0].steps, [{ step: 'ask_oracle', input: { prompt: 'listen' } }]);
  assert.equal(turnCalls[0].opts, undefined);
  assert.equal(completedPayload.reqId, 'turn_1');
  assert.equal(completedPayload.data.ok, true);
  assert.equal('charged' in completedPayload.data, false);
  assert.equal('maxCharge' in completedPayload.data, false);
  assert.equal('expectedCharge' in completedPayload.data, false);
  assert.equal('charged' in completedPayload.data.rows[0], false);

  // Boolean `false` from game.save.restore() must report ok: false (never true).
  const saveDone = nextFrom(saveQueue, 'onSaveResult');
  exposed.restoreJson('restore_fail');
  const savePayload = await saveDone;
  assert.equal(savePayload.reqId, 'restore_fail');
  assert.equal(savePayload.data.ok, false);

  active = false;
  const stale = JSON.parse(exposed.dispatchJson('step', '{"direction":"north"}'));
  assert.equal(stale.ok, false);
});

test('URL router maps signed /gh/* and library HTTPS AudioWorklet URLs directly without blob: (CSP script-src safe)', async () => {
  const libAssets = makeAssets('library');
  const libRouter = createGodotUrlRouter({
    assets: libAssets,
    files: {
      loader: 'godot/game.js',
      wasm: 'godot/game.wasm',
      pck: 'godot/game.pck',
      worklet: 'godot/game.audio.worklet.js',
      positionWorklet: 'godot/game.audio.position.worklet.js',
    },
  });
  assert.equal(libRouter.resolve('game.wasm'), libAssets.url('godot/game.wasm'));
  assert.equal(libRouter.resolve('./game.pck'), libAssets.url('godot/game.pck'));
  assert.equal(libRouter.resolve('https://evil.example/steal.wasm'), null);
  assert.equal(libRouter.resolveWorkletModuleUrl('game.audio.worklet.js'), libAssets.url('godot/game.audio.worklet.js'));
  assert.equal(libRouter.resolveWorkletModuleUrl('game.audio.position.worklet.js'), libAssets.url('godot/game.audio.position.worklet.js'));

  const dom = makeDomFixture();
  const uninstall = libRouter.installShims(dom.env);
  const worklet = new dom.env.AudioWorklet();
  await worklet.addModule('game.audio.worklet.js');
  await worklet.addModule('game.audio.position.worklet.js');
  assert.deepEqual(dom.workletCalls, [
    { url: libAssets.url('godot/game.audio.worklet.js'), opts: { credentials: 'omit' } },
    { url: libAssets.url('godot/game.audio.position.worklet.js'), opts: { credentials: 'omit' } },
  ]);
  assert.equal(dom.workletCalls.some((c) => c.url.startsWith('blob:')), false);
  uninstall();
  assert.equal(dom.env.fetch, dom.origFetch);
});

test('adapter probes WebGL 2 on a detached canvas, cleans up on loader failure, and isolates overlapping mounts', async () => {
  const assets = makeAssets('github');
  const sdkListeners = new Map();
  const sdk = {
    on(name, fn) {
      sdkListeners.set(name, fn);
      return () => sdkListeners.delete(name);
    },
  };
  const game = {
    state: { day: 1 },
    turnNo: 0,
    locked: null,
    capabilities: {},
    assets,
    dispatch: () => ({ ok: true, events: [] }),
    on: () => () => {},
    turn: { run: async () => ({ rows: [] }), pending: () => null, resume: async () => null, cancel: async () => {} },
    save: { checkpoint: async () => ({ ok: true }), restore: async () => true },
  };

  // 1. WebGL 2 missing -> clean error code.
  const noGl = makeDomFixture({ webgl2: false });
  const badGlAdapter = createGodotAdapter({
    sdk,
    files: { loader: 'godot/game.js', wasm: 'godot/game.wasm', pck: 'godot/game.pck' },
    options: { global: noGl.env },
  });
  await assert.rejects(() => badGlAdapter.mount(noGl.container, game), (err) => err.code === 'webgl2_unsupported');

  // 2. Loader failure cleans up shims, global bridge, and canvas.
  const failDom = makeDomFixture({ webgl2: true });
  const failAdapter = createGodotAdapter({
    sdk,
    files: { loader: 'godot/game.js', wasm: 'godot/game.wasm', pck: 'godot/game.pck' },
    engineFactory: async () => { throw new Error('loader network error'); },
    options: { global: failDom.env },
  });
  await assert.rejects(() => failAdapter.mount(failDom.container, game), /loader network error/);
  assert.equal(failDom.env.fetch, failDom.origFetch);
  assert.equal(failDom.env.__hearthroomGodot, undefined);
  assert.equal(failDom.createdCanvases[0].removed, true);

  // 3. Multi-threaded export failure -> explicit threads_unsupported error code.
  const mt = makeDomFixture({ webgl2: true });
  const mtAdapter = createGodotAdapter({
    sdk,
    files: { loader: 'godot/game.js', wasm: 'godot/game.wasm', pck: 'godot/game.pck' },
    engineFactory: () => class FakeThreadedEngine {
      async startGame() { throw new Error('SharedArrayBuffer is not defined'); }
    },
    options: { global: mt.env },
  });
  await assert.rejects(() => mtAdapter.mount(mt.container, game), (err) => err.code === 'threads_unsupported');
  assert.equal(mt.env.__hearthroomGodot, undefined);
  assert.equal(mt.env.fetch, mt.origFetch);

  // 4. Overlapping mount(): stale mount #1 resolves late and quits only itself, leaving mount #2 alive.
  const race = makeDomFixture({ webgl2: true, width: 2560, height: 1440, dpr: 3 });
  let releaseFirst;
  let quit1 = false;
  let quit2 = false;
  const exitCodes = [];
  let seq = 0;
  const raceAdapter = createGodotAdapter({
    sdk,
    files: { loader: 'godot/game.js', wasm: 'godot/game.wasm', pck: 'godot/game.pck' },
    engineFactory: () => {
      const id = ++seq;
      return class RacyEngine {
        constructor(cfg) { this.cfg = cfg; }
        async startGame() {
          if (id === 1) await new Promise((r) => { releaseFirst = r; });
        }
        requestQuit() {
          if (id === 1) quit1 = true;
          else quit2 = true;
        }
      };
    },
    options: { global: race.env, engineConfig: { onExit: code => exitCodes.push(code) } },
  });
  const p1 = raceAdapter.mount(race.container, game);
  await new Promise((r) => setTimeout(r, 0));
  const p2 = raceAdapter.mount(race.container, game);
  await p2;
  releaseFirst();
  await p1;

  assert.equal(quit1, true, 'stale mount #1 instance must quit');
  assert.equal(quit2, false, 'live mount #2 instance must stay alive');
  assert.ok(raceAdapter.engine !== null);
  // Real canvas was never probed before Godot; only detached probe canvases had getContext called.
  const liveCanvas = raceAdapter.canvas;
  assert.equal(liveCanvas.getContextCalls, 0);
  assert.equal(race.createdCanvases[1].contextLost, true, 'probe canvas released its temporary WebGL context');
  assert.ok(liveCanvas.width * liveCanvas.height <= 2_400_000 + 2000);
  assert.equal(computeCanvasMetrics(390, 844, 3).dpr, 2);

  // requestQuit still needs the render loop until Godot finishes exiting.
  const liveEngine = raceAdapter.engine;
  sdkListeners.get('stage:close')();
  assert.equal(quit2, true);
  assert.equal(liveCanvas.removed, true);
  assert.equal(liveCanvas.contextLost, false);
  liveEngine.cfg.onExit(0);
  assert.equal(liveCanvas.contextLost, true);
  assert.deepEqual(exitCodes, [0]);
  assert.equal(race.env.__hearthroomGodot, undefined);
});

test('real official/game-core@1.0.4 integration: unquoted AI turn, checkpoint/restore, and deterministic replay hash', async () => {
  const store = new Map();
  const contextRuns = [];
  const contextEntries = [];
  const sdk = {
    capabilities: () => ({ contexts: true }),
    archive: { list: async () => ({ items: [{ id: 'conv-1', isCurrent: true, messageCount: 0 }] }) },
    history: {
      capabilities: () => ({ available: true }),
      list: async () => ({ conversationKey: 'conv-1', revision: '1', complete: true, cursor: null, items: [] }),
    },
    batch: {
      open() { throw new Error('unquoted P0 run must not call batch.open'); },
      close() { throw new Error('unquoted P0 run must not call batch.close'); },
    },
    context: {
      quote() { throw new Error('unquoted P0 run must not call context.quote'); },
      instances: async () => (contextEntries.length ? [{ context: 'oracle', instance: '', source: 'card' }] : []),
      list: async (_id, opts) => {
        const after = opts?.afterSeq ?? 0;
        const rows = contextEntries.filter((e) => e.seq > after);
        return { entries: rows, nextAfterSeq: contextEntries.at(-1)?.seq ?? 0 };
      },
      async run(id, vars, opts) {
        contextRuns.push({ id, vars, opts });
        const callId = `call-${contextRuns.length}`;
        contextEntries.push({ seq: contextEntries.length + 1, callId, role: 'assistant', vars, settled: true });
        return {
          status: 'complete',
          text: '',
          charged: 14,
          settled: true,
          callId,
          toolCall: {
            name: 'encounter',
            valid: true,
            args: { caption: 'A harbor gull drops a brass key.', shardDelta: 2, lanternDelta: 0 },
          },
        };
      },
    },
    save: {
      get: (k) => store.get(k),
      set: async (k, v) => { store.set(k, v); },
      keys: () => [...store.keys()],
      remove: async (k) => { store.delete(k); },
    },
    on: () => () => {},
  };

  const game = createGame(starterGameDef, sdk, { seed: 'godot-real-core-seed', assetManifest: makeAssets('github', { includeWorklets: false }).manifest() });
  const bridge = createGodotBridge({ game, mountGen: 1, isActive: () => true });
  const saveEvents = [];
  const turnEvents = [];
  const saveWaiters = [];
  const turnWaiters = [];
  const waitEvent = (waiters, label) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for ${label}`)), 2000);
    waiters.push((val) => { clearTimeout(timer); resolve(val); });
  });
  bridge.exposed.registerCallbacks({
    onSaveResult(reqId, json) {
      const ev = { reqId, data: JSON.parse(json) };
      saveEvents.push(ev);
      saveWaiters.shift()?.(ev);
    },
    onTurnCompleted(reqId, json) {
      const ev = { reqId, data: JSON.parse(json) };
      turnEvents.push(ev);
      turnWaiters.shift()?.(ev);
    },
  });

  // 1. Restore before any checkpoint must report ok: false (real game.save.restore returns false).
  const emptyRestore = waitEvent(saveWaiters, 'r_empty');
  bridge.exposed.restoreJson('r_empty');
  await emptyRestore;
  assert.equal(saveEvents.at(-1).reqId, 'r_empty');
  assert.equal(saveEvents.at(-1).data.ok, false);

  // 2. Player dispatch + real unquoted AI turn via game-core@1.0.5+.
  assert.equal(JSON.parse(bridge.exposed.dispatchJson('step', JSON.stringify({ direction: 'north' }))).ok, true);
  const aiTurn = waitEvent(turnWaiters, 't_ai');
  assert.equal(JSON.parse(bridge.exposed.runTurnJson('t_ai', JSON.stringify([
    { step: 'ask_oracle', input: { prompt: 'listen' } },
  ]))).accepted, true);
  await aiTurn;

  assert.equal(contextRuns.length, 1);
  assert.equal(contextRuns[0].id, 'oracle');
  assert.equal('batch' in contextRuns[0].opts, false, 'unquoted P0 run must not open a batch');
  assert.equal(turnEvents.length, 1);
  assert.equal(turnEvents[0].data.ok, true);
  assert.equal(turnEvents[0].data.rows[0].status, 'applied');
  assert.equal('charged' in turnEvents[0].data, false);
  assert.equal('charged' in turnEvents[0].data.rows[0], false);

  // 3. Checkpoint with string label + local transient, then mutate, then restore back.
  const cpDone = waitEvent(saveWaiters, 'cp_1');
  bridge.exposed.checkpointJson('cp_1', JSON.stringify({ label: 'Pier Gate', transient: { camX: 42 } }));
  await cpDone;
  assert.equal(saveEvents.at(-1).reqId, 'cp_1');
  assert.equal(saveEvents.at(-1).data.ok, true);
  assert.deepEqual(bridge.getTransient(), { camX: 42 });
  const savedRaw = JSON.stringify([...store.values()]);
  assert.equal(savedRaw.includes('[object Object]'), false, 'checkpoint label must not serialize an object');
  assert.equal(savedRaw.includes('Pier Gate'), true);

  const hashAtCheckpoint = await hashState(game.state);
  assert.equal(JSON.parse(bridge.exposed.dispatchJson('finish', '{}')).ok, true);
  assert.equal(game.state.ended, true);

  const okRestore = waitEvent(saveWaiters, 'r_ok');
  bridge.exposed.restoreJson('r_ok');
  await okRestore;
  assert.equal(saveEvents.at(-1).reqId, 'r_ok');
  assert.equal(saveEvents.at(-1).data.ok, true);
  assert.equal(game.state.ended, false);
  assert.equal(await hashState(game.state), hashAtCheckpoint);

  // 4. Deterministic replay hash matches live state.
  assert.equal(await hashState(game.replay(game.log())), hashAtCheckpoint);
});

test('mountGodotStarter skips absent optional audio worklets without throwing', async () => {
  const dom = makeDomFixture({ webgl2: true });
  let opened = null;
  const sdk = {
    stage: { open(mode) { opened = mode; }, el: () => dom.container },
    on: () => () => {},
  };
  const assets = makeAssets('github', { includeWorklets: false });
  const game = {
    state: { day: 1 },
    turnNo: 0,
    locked: null,
    capabilities: {},
    assets,
    dispatch: () => ({ ok: true, events: [] }),
    on: () => () => {},
    turn: { run: async () => ({ rows: [] }), pending: () => null, resume: async () => null, cancel: async () => {} },
    save: { checkpoint: async () => ({ ok: true }), restore: async () => true },
  };

  let started = false;
  dom.env.Engine = class FakeMinimalEngine {
    async startGame() { started = true; }
    requestQuit() {}
  };
  const adapter = await mountGodotStarter({ sdk, game, options: { global: dom.env } });
  assert.equal(opened, 'full');
  assert.equal(started, true);
  adapter.unmount();
});

test('createGodotAdapter assigns a unique valid DOM id to canvas for Godot 4.8 _godot_js_config_canvas_id_get', async () => {
  const dom = makeDomFixture({ webgl2: true });
  const sdk = { on: () => () => {} };
  const assets = makeAssets('github', { includeWorklets: false });
  const game = {
    state: { day: 1 },
    turnNo: 0,
    locked: null,
    capabilities: {},
    assets,
    dispatch: () => ({ ok: true, events: [] }),
    on: () => () => {},
    turn: { run: async () => ({ rows: [] }), pending: () => null, resume: async () => null, cancel: async () => {} },
    save: { checkpoint: async () => ({ ok: true }), restore: async () => true },
  };

  const seenConfigs = [];
  const seenStartArgs = [];
  const engineFactory = () => class StrictGodot48Engine {
    constructor(cfg) {
      // Mirrors Godot 4.8 _godot_js_config_canvas_id_get: returns "#" + canvas.id,
      // which Emscripten passes to document.querySelector(). Empty id -> "#" -> SyntaxError.
      const id = cfg?.canvas?.id;
      if (typeof id !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(id)) {
        throw new SyntaxError(`Failed to execute 'querySelector' on 'Document': '#${id ?? ''}' is not a valid selector.`);
      }
      seenConfigs.push(cfg);
    }
    async startGame(args) {
      seenStartArgs.push(args);
    }
    requestQuit() {}
  };

  const adapter1 = createGodotAdapter({
    sdk,
    files: { loader: 'godot/game.js', wasm: 'godot/game.wasm', pck: 'godot/game.pck' },
    engineFactory,
    options: { global: dom.env },
  });
  await adapter1.mount(dom.container, game);
  const firstId = seenConfigs[0].canvas.id;
  assert.match(firstId, /^hearthroom-godot-canvas-\d+$/);
  assert.equal(seenStartArgs[0].canvas.id, firstId);
  assert.equal(adapter1.canvas.id, firstId);

  // Remount produces a new unique id.
  await adapter1.mount(dom.container, game);
  const secondId = seenConfigs[1].canvas.id;
  assert.match(secondId, /^hearthroom-godot-canvas-\d+$/);
  assert.notEqual(secondId, firstId);

  // Second independent adapter instance in the same document also gets a distinct id.
  const adapter2 = createGodotAdapter({
    sdk,
    files: { loader: 'godot/game.js', wasm: 'godot/game.wasm', pck: 'godot/game.pck' },
    engineFactory,
    options: { global: dom.env },
  });
  await adapter2.mount(dom.container, game);
  const thirdId = seenConfigs[2].canvas.id;
  assert.match(thirdId, /^hearthroom-godot-canvas-\d+$/);
  assert.notEqual(thirdId, firstId);
  assert.notEqual(thirdId, secondId);

  // Custom canvas in options.engineConfig with empty id also gets assigned a valid id.
  const customCanvas = { id: '', style: {}, width: 320, height: 240 };
  const adapter3 = createGodotAdapter({
    sdk,
    files: { loader: 'godot/game.js', wasm: 'godot/game.wasm', pck: 'godot/game.pck' },
    engineFactory,
    options: { global: dom.env, engineConfig: { canvas: customCanvas } },
  });
  await adapter3.mount(dom.container, game);
  assert.match(customCanvas.id, /^hearthroom-godot-canvas-\d+$/);
  assert.equal(seenConfigs[3].canvas, customCanvas);
  assert.equal(seenStartArgs[3].canvas, customCanvas);

  adapter1.unmount();
  adapter2.unmount();
  adapter3.unmount();
});

test('createGodotAdapter deduplicates concurrent loader script injections for the same loaderUrl', async () => {
  const dom = makeDomFixture({ webgl2: true });
  const sdk = { on: () => () => {} };
  const assets = makeAssets('github', { includeWorklets: false });
  const game = {
    state: { day: 1 },
    turnNo: 0,
    locked: null,
    capabilities: {},
    assets,
    dispatch: () => ({ ok: true, events: [] }),
    on: () => () => {},
    turn: { run: async () => ({ rows: [] }), pending: () => null, resume: async () => null, cancel: async () => {} },
    save: { checkpoint: async () => ({ ok: true }), restore: async () => true },
  };

  const a1 = createGodotAdapter({
    sdk,
    files: { loader: 'godot/game.js', wasm: 'godot/game.wasm', pck: 'godot/game.pck' },
    options: { global: dom.env, loadTimeoutMs: 500 },
  });
  const a2 = createGodotAdapter({
    sdk,
    files: { loader: 'godot/game.js', wasm: 'godot/game.wasm', pck: 'godot/game.pck' },
    options: { global: dom.env, loadTimeoutMs: 500 },
  });

  const p1 = a1.mount(dom.container, game);
  const p2 = a2.mount(dom.container, game);
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(dom.createdScripts.length, 1, 'concurrent mounts must only inject one loader <script> tag');
  dom.env.Engine = class LoadedEngine {
    async startGame() {}
    requestQuit() {}
  };
  dom.createdScripts[0].emit('load');
  await Promise.all([p1, p2]);
  a1.unmount();
  a2.unmount();
});

test('mountGodotStarter awaits game.save.restore() before mounting so saved state survives page reload', async () => {
  const store = new Map();
  const makeSdk = (dom) => ({
    stage: { open() {}, el: () => dom.container },
    capabilities: () => ({ saves: true }),
    archive: { list: async () => ({ items: [{ id: 'conv-reload', isCurrent: true, messageCount: 0 }] }) },
    history: {
      capabilities: () => ({ available: true }),
      list: async () => ({ conversationKey: 'conv-reload', revision: '1', complete: true, cursor: null, items: [] }),
    },
    save: {
      get: (k) => store.get(k),
      set: async (k, v) => { store.set(k, v); },
      keys: () => [...store.keys()],
      remove: async (k) => { store.delete(k); },
    },
    on: () => () => {},
  });

  const manifest = makeAssets('library', { includeWorklets: false }).manifest();

  // First session: mutate state and write checkpoint to store.
  const dom1 = makeDomFixture({ webgl2: true });
  const sdk1 = makeSdk(dom1);
  const game1 = createGame(starterGameDef, sdk1, { seed: 'reload-seed', assetManifest: manifest });
  assert.equal(game1.dispatch('step', { direction: 'north' }, { source: 'player' }).ok, true);
  assert.equal(game1.dispatch('encounter', { caption: 'A harbor bell rings.', shardDelta: 2, lanternDelta: 1 }, { source: 'system' }).ok, true);
  assert.equal(game1.state.day, 2);
  assert.equal(game1.state.lantern, 4);
  const cp = await game1.save.checkpoint('Pier Reload');
  assert.equal(cp.ok, true);

  // Second session (simulated page reload with fresh game instance sharing same save store):
  const dom2 = makeDomFixture({ webgl2: true });
  const sdk2 = makeSdk(dom2);
  const game2 = createGame(starterGameDef, sdk2, { seed: 'reload-seed', assetManifest: manifest });
  assert.equal(game2.state.day, 1);

  let stateAtEngineStart = null;
  dom2.env.Engine = class ReloadCheckEngine {
    async startGame() {
      stateAtEngineStart = JSON.parse(dom2.env.__hearthroomGodot.getStateJson());
    }
    requestQuit() {}
  };
  const adapter = await mountGodotStarter({ sdk: sdk2, game: game2, options: { global: dom2.env } });
  assert.equal(game2.state.day, 2, 'game state must be restored on reload');
  assert.equal(game2.state.lantern, 4);
  assert.equal(stateAtEngineStart.day, 2, 'Godot must see restored state on initial boot');
  assert.equal(stateAtEngineStart.lantern, 4);
  adapter.unmount();
});

test('closing the game does not reach the alert Godot shows for a lost WebGL context; a real loss does', async () => {
  // Godot's own loader adds this to the canvas and does not always remove it before the context goes.
  const run = async (close) => {
    const { createdCanvases, container, env } = makeDomFixture();
    let alerts = 0;
    let own = 0;
    const adapter = createGodotAdapter({
      sdk: null,
      files: { loader: 'godot/game.js', wasm: 'godot/game.wasm', pck: 'godot/game.pck' },
      options: { global: env, onContextLost: () => { own++; } },
      engineFactory: async () => class {
        constructor(config) { this.canvas = config.canvas; }
        async startGame() { this.canvas.addEventListener('webglcontextlost', () => { alerts++; }); }
        requestQuit() {}
      },
    });
    const game = { state: {}, capabilities: {}, assets: makeAssets(), dispatch: () => ({ ok: true, events: [] }), on: () => () => {} };
    await adapter.mount(container, game);
    const canvas = createdCanvases.find((c) => container.children.includes(c));
    if (close) adapter.unmount();
    canvas.emit('webglcontextlost'); // the browser tells the canvas a moment later
    return { alerts, own };
  };
  assert.deepEqual(await run(true), { alerts: 0, own: 0 });
  assert.deepEqual(await run(false), { alerts: 1, own: 1 });
});

test('a missing export key identifies the file before mounting a blank canvas', async () => {
  const { env, container } = makeDomFixture();
  const game = { assets: makeAssets(), dispatch() {} };
  const adapter = createGodotAdapter({
    files: { loader: 'godot/game.js', wasm: 'godot/game.wasm', pck: 'godot/missing.pck' },
    options: { global: env },
  });
  await assert.rejects(adapter.mount(container, game), {
    code: 'asset_missing', message: /godot\/missing\.pck/,
  });
  assert.equal(container.children.length, 0);
  assert.equal(adapter.canvas, null);
});
