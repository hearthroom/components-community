import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fakeElement, fakeSdk, fakeGame } from '../../../test/support/fake-env.mjs';
import { createPhaserAdapter } from '../src/adapter.mjs';

// Stub of the parts of Phaser.Game the adapter touches. The scene callbacks run
// synchronously, as Phaser would run preload then create.
function fakePhaser() {
  const games = [];
  class Game {
    constructor(config) {
      this.config = config;
      this.destroyed = false;
      this.loop = { sleeping: false, sleep: () => { this.loop.sleeping = true; }, wake: () => { this.loop.sleeping = false; } };
      this.sound = { mute: false, paused: 0, resumed: 0, pauseAll: () => this.sound.paused++, resumeAll: () => this.sound.resumed++ };
      // Like Phaser's scale manager in RESIZE mode: the parent box is re-read on demand
      // and refresh() sizes the canvas from it.
      this.scale = {
        parent: [0, 0], resized: [],
        getParentBounds: () => {
          const now = [config.parent.clientWidth, config.parent.clientHeight];
          if (now[0] === this.scale.parent[0] && now[1] === this.scale.parent[1]) return false;
          this.scale.parent = now;
          return true;
        },
        refresh: () => this.scale.resized.push([...this.scale.parent]),
      };
      this.canvas = { parentNode: config.parent };
      config.parent.appendChild(this.canvas);
      config.parent.removeChild = (c) => { config.parent.children = config.parent.children.filter((x) => x !== c); c.parentNode = null; };
      games.push(this);
      const scene = { load: { on() {}, image() {}, audio() {}, json() {} }, children: { removeAll() {} }, scale: { width: 360, height: 640 } };
      queueMicrotask(() => { config.scene.preload.call(scene); config.scene.create.call(scene); });
    }
    // Like Phaser, the real teardown only happens on the next step of a running loop.
    destroy(removeCanvas) { this.destroyed = removeCanvas; this.wokenForDestroy = !this.loop.sleeping; }
  }
  return { Phaser: { Game, AUTO: 0, WEBGL: 2, Scale: { RESIZE: 5 } }, games };
}

function setup(sceneExtra = {}) {
  const dom = installDom();
  const { Phaser, games } = fakePhaser();
  const sdk = fakeSdk();
  const game = fakeGame();
  const calls = { create: 0, events: [], rebuild: 0 };
  const scene = {
    create() { calls.create++; },
    onEvents(_ctx, ev) { calls.events.push(...ev); },
    rebuild() { calls.rebuild++; },
    ...sceneExtra,
  };
  const adapter = createPhaserAdapter({ Phaser, sdk, scene, config: { scale: { mode: 99 }, banner: true, loader: { imageLoadType: 'XHR' } } });
  return { dom, games, sdk, game, calls, adapter, el: fakeElement() };
}

test('mount forces the sandbox-safe Phaser settings over author config', async () => {
  const t = setup();
  await t.adapter.mount(t.el, t.game);
  const c = t.games[0].config;
  assert.equal(c.parent, t.el);
  assert.equal(c.banner, false);
  assert.equal(c.scale.mode, 5);
  assert.equal(c.loader.imageLoadType, 'HTMLImageElement');
  assert.equal(c.loader.crossOrigin, 'anonymous');
  assert.equal(c.input.gamepad, false);
  assert.equal(t.calls.create, 1);
});

test('state:change delivers the dispatch events; reason restore rebuilds from state', async () => {
  const t = setup();
  await t.adapter.mount(t.el, t.game);
  t.game.emit('state:change', { type: 'state:change', events: [{ type: 'crate:picked' }] });
  assert.deepEqual(t.calls.events, [{ type: 'crate:picked' }]);
  t.game.emit('state:change', { type: 'state:change', reason: 'restore', events: [] });
  assert.equal(t.calls.rebuild, 1);
  // A raw conversation switch is left to the core.
  t.sdk.emit('conversation:switch', { conversationId: 'c2' });
  assert.equal(t.calls.rebuild, 1);
});

test('stage:close and dispose unmount and release core subscriptions', async () => {
  for (const name of ['stage:close', 'dispose']) {
    const t = setup();
    await t.adapter.mount(t.el, t.game);
    assert.equal(t.game.listeners('state:change'), 1);
    t.sdk.emit(name);
    assert.equal(t.games[0].destroyed, true, name);
    assert.equal(t.adapter.phaser, null);
    assert.equal(t.game.listeners('state:change'), 0);
  }
});

test('handlers from an earlier mount do nothing after a remount', async () => {
  const t = setup();
  await t.adapter.mount(t.el, t.game);
  await t.adapter.mount(t.el, t.game);
  assert.equal(t.games[0].destroyed, true);
  assert.equal(t.games.length, 2);
  // Both mounts registered sdk handlers (sdk.on has no off); only the current one acts.
  t.sdk.emit('stage:close');
  assert.equal(t.games[1].destroyed, true);
  assert.equal(t.adapter.phaser, null);
});

test('hidden page pauses the loop and sound; showing it resumes once', async () => {
  const t = setup();
  await t.adapter.mount(t.el, t.game);
  const g = t.games[0];
  t.dom.hide();
  assert.equal(g.loop.sleeping, true);
  assert.equal(g.sound.paused, 1);
  t.dom.show();
  t.dom.show();
  assert.equal(g.loop.sleeping, false);
  assert.equal(g.sound.resumed, 1);
  t.adapter.unmount();
  t.dom.hide();
  assert.equal(g.sound.paused, 1, 'no listener after unmount');
});

test('mute is applied to the engine sound manager', async () => {
  const t = setup();
  await t.adapter.mount(t.el, t.game);
  t.adapter.setMuted(true);
  assert.equal(t.games[0].sound.mute, true);
});

test('scene input goes through game.dispatch as a player command', async () => {
  let ctx;
  const t = setup({ create(c) { ctx = c; } });
  await t.adapter.mount(t.el, t.game);
  ctx.dispatch('move', { dir: 'e' });
  assert.deepEqual(t.game.dispatched, [['move', { dir: 'e' }, 'player']]);
});

test('unmount while the page is hidden still releases the game and clears the stage', async () => {
  const t = setup();
  await t.adapter.mount(t.el, t.game);
  const g = t.games[0];
  t.dom.hide();
  t.sdk.emit('stage:close');
  assert.equal(g.wokenForDestroy, true, 'loop must be awake for destroy to finish');
  assert.deepEqual(t.el.children, []);
});

// A card can open input for a new turn before the stage's ResizeObserver fires (the
// werewolf map comes back from a hidden meeting at 0×0). resize() aligns Phaser now.
test('resize() sets the canvas to the container size right away, once per change', async () => {
  const t = setup();
  t.adapter.resize();
  t.el.clientWidth = 358; t.el.clientHeight = 358;
  await t.adapter.mount(t.el, t.game);
  const scale = t.games[0].scale;
  scale.getParentBounds();
  scale.resized.length = 0;
  t.el.clientWidth = 575; t.el.clientHeight = 575;
  t.adapter.resize();
  assert.deepEqual(scale.resized, [[575, 575]]);
  t.adapter.resize();
  assert.deepEqual(scale.resized, [[575, 575]], 'no repeat when nothing changed');
  t.adapter.unmount();
  t.el.clientWidth = 600;
  t.adapter.resize();
  assert.deepEqual(scale.resized, [[575, 575]], 'nothing after unmount');
});
