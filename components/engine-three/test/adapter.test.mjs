import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fakeElement, fakeSdk, fakeGame } from '../../../test/support/fake-env.mjs';
import { createThreeAdapter } from '../src/adapter.mjs';

// Stub of the Three.js classes the adapter touches; it records resource disposal.
function fakeThree() {
  const log = { disposed: [], renderers: [] };
  class Disposable { constructor(name) { this.name = name; } dispose() { log.disposed.push(this.name); } }
  class Object3D {
    constructor() { this.children = []; this.userData = {}; }
    add(o) { this.children.push(o); return this; }
    remove(o) { this.children = this.children.filter((c) => c !== o); }
    clear() { this.children = []; }
    traverse(fn) { fn(this); for (const c of this.children) c.traverse ? c.traverse(fn) : fn(c); }
  }
  class WebGLRenderer {
    constructor() {
      this.domElement = new EventTarget();
      this.domElement.style = {};
      this.domElement.remove = () => { this.removed = true; };
      this.domElement.getBoundingClientRect = () => ({ left: 0, top: 0, width: 360, height: 640 });
      this.loop = null;
      log.renderers.push(this);
    }
    setPixelRatio(r) { this.pixelRatio = r; }
    setSize(w, h) { this.size = [w, h]; }
    setAnimationLoop(fn) { this.loop = fn; }
    render() { this.frames = (this.frames || 0) + 1; }
    dispose() { this.disposedRenderer = true; }
  }
  const THREE = {
    WebGLRenderer,
    Scene: Object3D,
    PerspectiveCamera: class extends Object3D { constructor() { super(); this.aspect = 1; } updateProjectionMatrix() {} },
    AudioListener: class extends Object3D { constructor() { super(); this.context = { state: 'running' }; this.volume = 1; } setMasterVolume(v) { this.volume = v; } },
    Raycaster: class { setFromCamera() {} intersectObjects() { return [{ object: { userData: { tile: { x: 1, y: 0 } } } }]; } },
    Vector2: class { set(x, y) { this.x = x; this.y = y; } },
    TextureLoader: class { setCrossOrigin(v) { this.co = v; } loadAsync(url) { const t = new Disposable('tex:' + url); t.isTexture = true; t.userData = {}; return Promise.resolve(t); } },
    AudioLoader: class { loadAsync() { return Promise.resolve({ duration: 1 }); } },
    SRGBColorSpace: 'srgb',
  };
  return { THREE, log, Disposable, Object3D };
}

function setup(sceneExtra = {}) {
  const dom = installDom();
  const f = fakeThree();
  const sdk = fakeSdk();
  const game = fakeGame();
  const calls = { create: 0, events: [], rebuild: 0, picks: [] };
  const scene = {
    create(ctx) {
      calls.create++;
      const mesh = new f.Object3D();
      mesh.geometry = new f.Disposable('geo');
      mesh.material = new f.Disposable('mat');
      ctx.scene.add(mesh);
    },
    onEvents(_ctx, ev) { calls.events.push(...ev); },
    pick(ctx, hits) { calls.picks.push(hits.length); ctx.dispatch('move', { dir: 'e' }); },
    ...sceneExtra,
  };
  const adapter = createThreeAdapter({ THREE: f.THREE, sdk, scene });
  return { dom, f, sdk, game, calls, adapter, el: fakeElement() };
}

test('mount caps the pixel ratio at 2 and starts the animation loop', async () => {
  const t = setup();
  await t.adapter.mount(t.el, t.game);
  const r = t.f.log.renderers[0];
  assert.equal(r.pixelRatio, 2);
  assert.deepEqual(r.size, [360, 640]);
  assert.equal(typeof r.loop, 'function');
  r.loop(16); r.loop(32);
  assert.equal(r.frames, 2);
});

test('hidden page stops rendering; context loss stops it until restored, then rebuilds', async () => {
  const t = setup({ rebuild() { t.calls.rebuild++; } });
  await t.adapter.mount(t.el, t.game);
  const r = t.f.log.renderers[0];
  t.dom.hide(); r.loop(16);
  assert.equal(r.frames, undefined);
  t.dom.show(); r.loop(32);
  assert.equal(r.frames, 1);
  let prevented = false;
  const lost = new Event('webglcontextlost');
  lost.preventDefault = () => { prevented = true; };
  r.domElement.dispatchEvent(lost);
  assert.equal(prevented, true);
  r.loop(48);
  assert.equal(r.frames, 1);
  r.domElement.dispatchEvent(new Event('webglcontextrestored'));
  assert.equal(t.calls.rebuild, 1);
  r.loop(64);
  assert.equal(r.frames, 2);
});

test('a tap raycasts and the scene turns the hit into a player command', async () => {
  const t = setup();
  await t.adapter.mount(t.el, t.game);
  const tap = new Event('pointerdown');
  tap.clientX = 180; tap.clientY = 320;
  t.f.log.renderers[0].domElement.dispatchEvent(tap);
  assert.deepEqual(t.calls.picks, [1]);
  assert.deepEqual(t.game.dispatched, [['move', { dir: 'e' }, 'player']]);
});

test('state:change routes events, restore rebuilds, raw switch is ignored', async () => {
  const t = setup();
  await t.adapter.mount(t.el, t.game);
  t.game.emit('state:change', { events: [{ type: 'crate:picked' }] });
  assert.deepEqual(t.calls.events, [{ type: 'crate:picked' }]);
  t.sdk.emit('conversation:switch', { conversationId: 'x' });
  assert.equal(t.calls.create, 1);
  t.game.emit('state:change', { reason: 'restore', events: [] });
  // Without scene.rebuild the adapter clears the scene and runs create again.
  assert.equal(t.calls.create, 2);
});

test('unmount on stage:close releases geometry, materials, textures and the renderer', async () => {
  const t = setup({
    async create(ctx) {
      t.calls.create++;
      await ctx.texture('crate');
      const m = new t.f.Object3D();
      m.geometry = new t.f.Disposable('geo');
      m.material = new t.f.Disposable('mat');
      ctx.scene.add(m);
    },
  });
  await t.adapter.mount(t.el, t.game);
  t.sdk.emit('stage:close');
  const r = t.f.log.renderers[0];
  assert.equal(r.loop, null);
  assert.equal(r.disposedRenderer, true);
  assert.equal(r.removed, true);
  assert.ok(t.f.log.disposed.includes('geo'));
  assert.ok(t.f.log.disposed.includes('mat'));
  assert.ok(t.f.log.disposed.includes('tex:https://assets.example/crate'));
  assert.equal(t.game.listeners('state:change'), 0);
  assert.equal(t.adapter.renderer, null);
});

test('mute sets the listener master volume', async () => {
  let listener;
  const t = setup({ create(ctx) { listener = ctx.listener; } });
  await t.adapter.mount(t.el, t.game);
  t.adapter.setMuted(true);
  assert.equal(listener.volume, 0);
});

test('stage close during startup disposes late textures and never restarts the loop', async () => {
  let finish;
  const t = setup({ async create(ctx) { await ctx.texture('pier').catch(() => {}); } });
  t.f.THREE.TextureLoader.prototype.loadAsync = () => new Promise(resolve => {
    finish = () => resolve(Object.assign(new t.f.Disposable('late'), { userData: {} }));
  });
  const loading = t.adapter.mount(t.el, t.game);
  t.sdk.emit('stage:close');
  finish();
  await loading;
  assert.equal(t.adapter.renderer, null);
  assert.ok(t.f.log.disposed.includes('late'));
});

test('failed startup removes its canvas and listeners', async () => {
  const t = setup({ create() { throw new Error('broken scene'); } });
  await assert.rejects(t.adapter.mount(t.el, t.game), /broken scene/);
  assert.equal(t.adapter.renderer, null);
  assert.ok(t.f.log.renderers[0].removed);
  assert.equal(t.game.listeners('state:change'), 0);
});

test('ignore lost-context and secondary pointers, route keyboard only while active', async () => {
  const keys = [];
  const t = setup({ key(_ctx, e) { keys.push(e.key); } });
  await t.adapter.mount(t.el, t.game);
  const canvas = t.adapter.renderer.domElement;
  const fire = (name, props = {}) => canvas.dispatchEvent(Object.assign(new Event(name), props));
  fire('pointerdown', { button: 2 });
  fire('pointerdown', { isPrimary: false });
  fire('webglcontextlost');
  fire('pointerdown');
  fire('keydown', { key: 'ArrowRight' });
  fire('webglcontextrestored');
  fire('keydown', { key: 'ArrowLeft' });
  t.dom.hide();
  fire('keydown', { key: 'Enter' });
  assert.deepEqual(t.calls.picks, []);
  assert.deepEqual(keys, ['ArrowLeft']);
});

test('caps framebuffer pixels on high density large screens', async () => {
  const t = setup();
  t.el.clientWidth = 1920; t.el.clientHeight = 1080;
  await t.adapter.mount(t.el, t.game);
  assert.ok(t.adapter.renderer.pixelRatio ** 2 * 1920 * 1080 <= 2400001);
});

test('concurrent requests for the same texture share one allocation and one disposal', async () => {
  let pair;
  const t = setup({ async create(ctx) { pair = await Promise.all([ctx.texture('water'), ctx.texture('water')]); } });
  await t.adapter.mount(t.el, t.game);
  assert.equal(pair[0], pair[1]);
  t.adapter.unmount();
  assert.equal(t.f.log.disposed.filter(x => x.endsWith('/water')).length, 1);
});

test('an error in the optional scene disposer cannot strand the renderer', async () => {
  const t = setup({ dispose() { throw new Error('scene cleanup failed'); } });
  await t.adapter.mount(t.el, t.game);
  t.sdk.emit('stage:close');
  const r = t.f.log.renderers[0];
  assert.ok(r.disposedRenderer && r.removed);
  assert.ok(t.f.log.disposed.includes('geo'));
  assert.equal(t.adapter.renderer, null);
});

test('a navigation key during context loss cannot scroll the board under later touches', async () => {
  const t = setup({ key() { assert.fail('inactive'); } });
  await t.adapter.mount(t.el, t.game);
  const canvas = t.adapter.renderer.domElement;
  canvas.dispatchEvent(new Event('webglcontextlost'));
  const arrow = Object.assign(new Event('keydown', { cancelable: true }), { key: 'ArrowDown' });
  canvas.dispatchEvent(arrow);
  assert.ok(arrow.defaultPrevented);
});

test('touch release retries a suspended audio context without a second move and detaches on close', async () => {
  let ac;
  const t = setup({ create(ctx) { ac = ctx.listener.context; } });
  await t.adapter.mount(t.el, t.game);
  const canvas = t.adapter.renderer.domElement;
  const fire = (type, primary = true) => canvas.dispatchEvent(Object.assign(new Event(type), {
    pointerType: 'touch', button: 0, isPrimary: primary, clientX: 180, clientY: 320,
  }));
  fire('pointerdown');
  let resumes = 0;
  ac.state = 'suspended';
  ac.resume = async () => { resumes++; };
  fire('pointerup', false);
  t.dom.hide(); fire('pointerup'); t.dom.show();
  assert.equal(resumes, 0);
  fire('pointerup');
  assert.equal(resumes, 1);
  assert.equal(t.game.dispatched.length, 1);
  t.sdk.emit('stage:close');
  fire('pointerup');
  assert.equal(resumes, 1);
});

test('first Safari touch resumes an interrupted context before any pickup sound', async () => {
  const resumes = [];
  const t = setup({ create(ctx) {
    const ac = ctx.listener.context;
    ac.state = 'interrupted';
    ac.resume = async () => { resumes.push(ac.state); ac.state = 'running'; };
  } });
  await t.adapter.mount(t.el, t.game);
  const canvas = t.adapter.renderer.domElement;
  for (const type of ['pointerdown', 'pointerup']) {
    canvas.dispatchEvent(Object.assign(new Event(type), {
      pointerType: 'touch', button: 0, isPrimary: true, clientX: 180, clientY: 320,
    }));
  }
  assert.deepEqual(resumes, ['interrupted']);
  assert.equal(t.game.dispatched.length, 1);
  t.adapter.unmount();
});

test('core preload and Three playback share one request per mount and release compressed audio', async t => {
  const { assetApi } = await import('../../game-core/src/assets.mjs');
  const url = 'https://assets.example/pick.mp3';
  const requests = [];
  t.mock.method(globalThis, 'fetch', async address => {
    requests.push(String(address));
    return new Response(new Uint8Array([1, 2, 3]));
  });
  let decodes = 0;
  async function decodeAudioData(bytes) {
    decodes++;
    // Web Audio takes ownership. The core owns its own copy until release.
    const data = structuredClone(bytes, { transfer: [bytes] });
    assert.deepEqual([...new Uint8Array(data)], [1, 2, 3]);
    return { duration: 1 };
  }
  const env = setup({ async create(ctx) {
    ctx.listener.context.decodeAudioData = decodeAudioData;
    await ctx.game.assets.preload('audio');
    const [first, second] = await Promise.all([ctx.audio('pick'), ctx.audio('pick')]);
    assert.equal(first, second);
    assert.equal(await ctx.audio('pick'), first);
  } });
  env.game.assets = assetApi({ version: 1, assets: { pick: { url, kind: 'audio', group: 'audio' } } }, () => {});
  // Count a legacy loader request against the same fetch as the real core.
  env.f.THREE.AudioLoader.prototype.loadAsync = async address =>
    decodeAudioData(await (await fetch(address)).arrayBuffer());
  await env.adapter.mount(env.el, env.game);
  assert.deepEqual(requests, [url]);
  assert.equal(decodes, 1);
  env.sdk.emit('stage:close');
  await env.adapter.mount(env.el, env.game);
  env.adapter.unmount();
  assert.equal(decodes, 2);
  assert.deepEqual(requests, [url, url]);
});

test('a late audio download cannot start a decode after unmount', async () => {
  let complete, load, decodes = 0;
  const released = [];
  const env = setup({ create(ctx) {
    ctx.listener.context.decodeAudioData = async () => { decodes++; };
    load = ctx.audio('pick');
  } });
  env.game.assets.releaseAudio = key => released.push(key);
  env.game.assets.audioBytes = () => new Promise(resolve => { complete = resolve; });
  await env.adapter.mount(env.el, env.game);
  env.adapter.unmount();
  assert.deepEqual(released, ['pick']);
  complete?.(new ArrayBuffer(4));
  await assert.rejects(load, /Scene closed/);
  assert.equal(decodes, 0);
  assert.deepEqual(released, ['pick']);
});

test('older cores without audioBytes still load one sound per mount', async () => {
  const urls = [];
  const env = setup({ async create(ctx) {
    assert.equal(await ctx.audio('pick'), await ctx.audio('pick'));
  } });
  env.f.THREE.AudioLoader.prototype.loadAsync = async url => { urls.push(url); return { duration: 1 }; };
  await env.adapter.mount(env.el, env.game);
  env.adapter.unmount();
  assert.deepEqual(urls, ['https://assets.example/pick']);
});

test('decode failure releases the bytes and rejects without a second URL download', async t => {
  const released = [];
  const warning = t.mock.method(console, 'warn', () => {});
  const error = new Error('invalid audio');
  const env = setup({ async create(ctx) {
    ctx.listener.context.decodeAudioData = async () => { throw error; };
    await assert.rejects(ctx.audio('pick'), error);
    assert.deepEqual(released, ['pick']);
    assert.equal(warning.mock.callCount(), 1);
    ctx.listener.context.decodeAudioData = async () => ({ duration: 1 });
    assert.equal((await ctx.audio('pick')).duration, 1);
    assert.deepEqual(released, ['pick', 'pick']);
  } });
  env.game.assets.audioBytes = async () => new ArrayBuffer(4);
  env.game.assets.releaseAudio = key => released.push(key);
  const legacy = t.mock.method(env.f.THREE.AudioLoader.prototype, 'loadAsync');
  await env.adapter.mount(env.el, env.game);
  env.adapter.unmount();
  assert.equal(legacy.mock.callCount(), 0);
});

test('resize fits a newly playable turn before the observer runs and never clears an unchanged buffer', async () => {
  const sizes = [];
  const t = setup({ resize({ camera }, w, h) { sizes.push([w, h, camera.aspect]); } });
  await t.adapter.mount(t.el, t.game);
  const r = t.adapter.renderer;
  const setSize = r.setSize.bind(r);
  let resets = 0;
  r.setSize = (...args) => { resets++; setSize(...args); };
  t.el.clientWidth = 1920;
  t.el.clientHeight = 1080;
  t.adapter.resize();
  assert.deepEqual(r.size, [1920, 1080]);
  assert.ok(r.pixelRatio ** 2 * 1920 * 1080 <= 2400001);
  assert.deepEqual(sizes.at(-1), [1920, 1080, 1920 / 1080]);
  const count = resets;
  t.adapter.resize();
  assert.equal(resets, count);
  window.devicePixelRatio = 1;
  t.adapter.resize();
  assert.equal(r.pixelRatio, 1);
  t.adapter.unmount();
  t.adapter.resize();
  assert.equal(sizes.length, 3);
});
