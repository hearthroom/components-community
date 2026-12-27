// official/engine-phaser: runs a Phaser 4 scene inside the sandbox stage.
// The adapter owns the Phaser lifecycle; the game core owns the state.
// The scene reads game.state and events and turns input into game.dispatch.
//
// Usage:
//   const Phaser = (await import(assets.url('engine/phaser'))).default;
//   const adapter = createPhaserAdapter({ Phaser, sdk, scene });
//   await adapter.mount(sdk.stage.el(), game);
//
// scene: {
//   preload?(ctx)               // ctx.load(key) queues a manifest asset
//   create(ctx)                 // build objects from ctx.game.state
//   update?(ctx, time, delta)
//   onEvents?(ctx, events)      // the events of one dispatch, from state:change
//   rebuild?(ctx, state)        // full redraw after state:change reason 'restore' (load, rewind, switch)
//   snapshotTransient?(ctx) / restoreTransient?(ctx, data)
// }

import { createReturnEntry } from '../../game-barrier/src/return-entry.mjs';

// The core reloads state after a conversation switch or rewind and then emits
// state:change with reason 'restore'; the adapter redraws on that, never on the raw switch.
const LIFECYCLE = ['stage:close', 'dispose'];

export function createPhaserAdapter({ Phaser, sdk, scene, config = {}, returnEntry = true }) {
  if (!Phaser || !Phaser.Game) throw new TypeError('createPhaserAdapter: Phaser is required');
  if (!scene || typeof scene.create !== 'function') throw new TypeError('createPhaserAdapter: scene.create is required');

  let phaser = null;
  let game = null;
  let el = null;
  let mounted = 0; // generation: a mount that was put away meanwhile stops here
  let live = -1; // the generation whose scene is on screen
  let watching = false;
  let ctx = null;
  let muted = false;
  let paused = false;
  let syncSize = null;
  const cleanups = [];
  const pendingEvents = [];

  const unlockAudio = () => {
    const sound = phaser && phaser.sound;
    if (sound && sound.locked && sound.unlock) try { sound.unlock(); } catch (e) { /* retried on next tap */ }
    if (sound && sound.context && sound.context.state === 'suspended') sound.context.resume().catch(() => {});
  };

  function onStateChange(e) {
    if (e && e.reason === 'restore') adapter.rebuild(game.state);
    else adapter.onEvents(e && Array.isArray(e.events) ? e.events : [e]);
  }

  async function mount(target, g, opts = {}) {
    if (phaser) teardown();
    el = target;
    game = g;
    const gen = ++mounted;
    const size = () => ({ w: Math.max(1, el.clientWidth || 1), h: Math.max(1, el.clientHeight || 1) });
    const { w, h } = size();

    await new Promise((resolve, reject) => {
      const sceneConfig = {
        key: 'hearthroom-main',
        preload() {
          ctx = makeContext(this);
          // Every mount is a new Phaser.Game with its sound on: carry the player's mute over
          // before the author's scene can play anything.
          if (muted && this.sound) this.sound.mute = true;
          this.load.on('loaderror', (file) => game.on && emitLocal({ type: 'asset:error', key: file.key }));
          if (scene.preload) scene.preload(ctx);
        },
        create() {
          ctx = ctx || makeContext(this);
          ctx.scene = this;
          try { scene.create(ctx); } catch (e) { reject(e); return; }
          if (pendingEvents.length) adapter.onEvents(pendingEvents.splice(0));
          resolve();
        },
        update(time, delta) {
          if (scene.update && !paused) scene.update(ctx, time, delta);
        },
      };
      phaser = new Phaser.Game({
        type: Phaser.AUTO,
        width: w,
        height: h,
        backgroundColor: config.backgroundColor || '#101820',
        ...config,
        parent: el,
        banner: false,
        scale: { ...(config.scale || {}), mode: Phaser.Scale.RESIZE, width: w, height: h },
        loader: { ...(config.loader || {}), imageLoadType: 'HTMLImageElement', crossOrigin: 'anonymous' },
        input: { ...(config.input || {}), gamepad: false },
        audio: { ...(config.audio || {}) },
        scene: sceneConfig,
      });
    }).catch(error => {
      if (gen === mounted) teardown();
      throw error;
    });
    if (gen !== mounted) return;
    // Back during loading: the scene has only now become something that can be put away.
    if (entry.closed) { teardown(); return; }

    // Container size: the platform sends no resize event, so watch the stage itself.
    // This is the check Phaser's scale manager runs on its own every 500 ms: re-read the
    // parent box and, if it changed, refresh. In RESIZE mode refresh sizes the canvas from
    // that box within the author's scale.min/max (a fixed buffer when min equals max).
    syncSize = () => {
      if (!phaser || gen !== mounted || !phaser.scale.getParentBounds()) return false;
      phaser.scale.refresh();
      return true;
    };
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => syncSize?.());
      ro.observe(el);
      cleanups.push(() => ro.disconnect());
    }

    // Core → screen: one state:change per dispatch carries that dispatch's events.
    cleanups.push(game.on('state:change', onStateChange));

    // Background tabs: pause and resume on return (Phaser resets its clock on resume).
    const onVisibility = () => (document.hidden ? adapter.pause() : adapter.resume());
    document.addEventListener('visibilitychange', onVisibility);
    cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility));

    // First tap unlocks audio.
    el.addEventListener('pointerdown', unlockAudio, { passive: true });
    cleanups.push(() => el.removeEventListener('pointerdown', unlockAudio));

    live = gen;
    // Once per adapter: sdk.on has no off, and the game may be mounted many times. A scene that is
    // still loading is put away by mount() above, when it has something to put away.
    if (!watching && sdk && typeof sdk.on === 'function') {
      watching = true;
      for (const name of LIFECYCLE) sdk.on(name, () => {
        if (name === 'stage:close' && sdk.stage?.visible?.()) return;
        if (phaser && live === mounted) teardown();
      });
    }
  }

  const adapter = {
    get phaser() { return phaser; },
    get muted() { return muted; },

    mount: (target, g, opts = {}) => entry.mount(target, g, opts),

    // A turn can open input before ResizeObserver reports a layout change (a view that
    // comes back from display:none). Call this after the layout change, before input.
    resize() { syncSize?.(); },

    onEvents(events) {
      if (!ctx || !ctx.scene) { pendingEvents.push(...events); return; }
      if (scene.onEvents) scene.onEvents(ctx, events);
    },

    rebuild(state) {
      if (!ctx || !ctx.scene) return;
      if (scene.rebuild) scene.rebuild(ctx, state);
      else { ctx.scene.children.removeAll(true); scene.create(ctx); }
    },

    snapshotTransient() { return scene.snapshotTransient && ctx ? scene.snapshotTransient(ctx) : undefined; },
    restoreTransient(data) { if (scene.restoreTransient && ctx) scene.restoreTransient(ctx, data); },

    pause() {
      if (!phaser || paused) return;
      paused = true;
      phaser.loop.sleep();
      if (phaser.sound && phaser.sound.pauseAll) phaser.sound.pauseAll();
    },

    resume() {
      if (!phaser || !paused) return;
      paused = false;
      phaser.loop.wake(); // wake() resets the step clock, so no catch-up jump
      if (phaser.sound && phaser.sound.resumeAll) phaser.sound.resumeAll();
    },

    setMuted(value) {
      muted = !!value;
      if (phaser && phaser.sound) phaser.sound.mute = muted;
    },

    // The card puts the engine away. After back, stage:close does it and "Back to game" is shown.
    unmount() {
      entry.forget();
      teardown();
    },
  };

  function teardown() {
    mounted++;
    while (cleanups.length) try { cleanups.pop()(); } catch (e) { /* keep tearing down */ }
    if (phaser) {
      // Phaser finishes destroy() on its next step, which never comes while the loop
      // sleeps (hidden page). Wake it so the rest is released, and take the canvas
      // off the stage now so nothing is left on screen either way.
      const canvas = phaser.canvas;
      try { if (phaser.loop && phaser.loop.sleeping) phaser.loop.wake(); phaser.destroy(true); } catch (e) { /* already gone */ }
      if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
    }
    phaser = null;
    ctx = null;
    syncSize = null;
    paused = false;
    pendingEvents.length = 0;
  }

  function emitLocal(event) {
    if (scene.onEvents && ctx && ctx.scene) scene.onEvents(ctx, [event]);
  }

  function makeContext(phaserScene) {
    return {
      scene: phaserScene,
      Phaser,
      game,
      adapter,
      dispatch: (name, args) => game.dispatch(name, args, { source: 'player' }),
      url: (assetKey) => game.assets.url(assetKey),
      // Queue a manifest asset in the Phaser loader under the same key.
      load(assetKey, kind) {
        const entry = (game.assets.manifest().assets || {})[assetKey];
        const type = kind || (entry && entry.kind) || 'image';
        const url = game.assets.url(assetKey);
        if (type === 'image') phaserScene.load.image(assetKey, url);
        else if (type === 'audio') phaserScene.load.audio(assetKey, url);
        else if (type === 'json') phaserScene.load.json(assetKey, url);
        else throw new Error('engine-phaser: unsupported asset kind ' + type);
      },
    };
  }

  const entry = createReturnEntry({ sdk, enabled: returnEntry, mount, unmount: teardown, mounted: () => !!phaser });
  return adapter;
}
