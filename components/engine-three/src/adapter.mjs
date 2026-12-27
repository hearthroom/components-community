// official/engine-three: a game loop, camera, picking and resource lifecycle for
// Three.js inside the sandbox stage. Three.js draws; the game core owns the state.
//
// Usage (the published dist/index.mjs bundles Three.js r187 with this adapter):
//   const { THREE, createThreeAdapter } = await import(assets.url('engine/three'));
//   const adapter = createThreeAdapter({ THREE, sdk, scene });
//   await adapter.mount(sdk.stage.el(), game);
//
// scene: {
//   create(ctx)                 // ctx.scene, ctx.camera, ctx.texture(key), ctx.audio(key)
//   resize?(ctx, width, height) // CSS pixels
//   key?(ctx, event)            // focused canvas only
//   dispose?(ctx)               // release scene-specific resources
//   update?(ctx, dt)            // seconds since the last frame, clamped to 0.1
//   onEvents?(ctx, events)
//   rebuild?(ctx, state)        // full redraw; default clears ctx.scene and calls create
//   pick?(ctx, hits, event)     // raycast hits under a tap; dispatch commands from here
// }

import { createReturnEntry } from '../../game-barrier/src/return-entry.mjs';

// The core reloads state after a conversation switch or rewind and then emits
// state:change with reason 'restore'; the adapter redraws on that, never on the raw switch.
const LIFECYCLE = ['stage:close', 'dispose'];
const MAX_DPR = 2;
const MAX_PIXELS = 2_400_000;
const pixelRatio = (w, h) => Math.min(window.devicePixelRatio || 1, MAX_DPR, Math.sqrt(MAX_PIXELS / (w * h)));

export function createThreeAdapter({ THREE, sdk, scene, options = {}, returnEntry = true }) {
  if (!THREE || !THREE.WebGLRenderer) throw new TypeError('createThreeAdapter: THREE is required');
  if (!scene || typeof scene.create !== 'function') throw new TypeError('createThreeAdapter: scene.create is required');

  let renderer = null;
  let ctx = null;
  let game = null;
  let el = null;
  let mounted = 0;
  let syncSize = null;
  let paused = false;
  let lost = false;
  let last = 0;
  let muted = false;
  let watching = false;
  const cleanups = [];
  const textures = new Map();

  function size() { return { w: Math.max(1, el.clientWidth || 1), h: Math.max(1, el.clientHeight || 1) }; }

  function frame(now) {
    if (paused || lost || !ctx) return;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    if (scene.update) scene.update(ctx, dt);
    renderer.render(ctx.scene, ctx.camera);
  }

  function disposeScene(root) {
    const handles = new Set();
    root.traverse((obj) => {
      if (obj.geometry) handles.add(obj.geometry);
      const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      for (const m of mats) {
        for (const v of Object.values(m)) if (v && v.isTexture && textures.get(v.userData.hrKey) !== v) handles.add(v);
        handles.add(m);
      }
    });
    for (const handle of handles) handle.dispose();
    root.clear();
  }

  function onStateChange(e) {
    if (e && e.reason === 'restore') adapter.rebuild(game.state);
    else adapter.onEvents(e && Array.isArray(e.events) ? e.events : [e]);
  }

  function teardown() {
    mounted++;
    syncSize = null;
    while (cleanups.length) try { cleanups.pop()(); } catch (e) { /* keep tearing down */ }
    if (renderer) {
      renderer.setAnimationLoop(null);
      if (ctx) {
        try { scene.dispose?.(ctx); } catch { /* still release GPU and audio resources */ }
        disposeScene(ctx.scene);
        ctx.listener.gain?.disconnect();
      }
      for (const tex of textures.values()) tex.dispose();
      textures.clear();
      renderer.dispose();
      renderer.domElement.remove();
    }
    renderer = null;
    ctx = null;
    paused = false;
    lost = false;
  }

  async function mount(target, g, opts = {}) {
    if (renderer) teardown();
    el = target;
    game = g;
    const gen = ++mounted;
    const { w, h } = size();
    renderer = new THREE.WebGLRenderer({ antialias: true, ...(options.renderer || {}) });
    renderer.setPixelRatio(pixelRatio(w, h));
    renderer.setSize(w, h);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';
    el.appendChild(renderer.domElement);

    const canvas = renderer.domElement;
    if (scene.key) canvas.tabIndex = 0;
    // Once per adapter: sdk.on has no off, and the game may be mounted many times.
    if (!watching && sdk && typeof sdk.on === 'function') {
      watching = true;
      for (const name of LIFECYCLE) sdk.on(name, () => {
        if (name === 'stage:close' && sdk.stage?.visible?.()) return;
        if (renderer) teardown();
      });
    }
    const camera = new THREE.PerspectiveCamera(options.fov || 50, w / h, 0.1, 1000);
    const listener = new THREE.AudioListener();
    camera.add(listener);
    if (muted) listener.setMasterVolume(0);
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    // Scope in-flight requests to one mount. A late rejection may not
    // evict a subsequent mount's successful asset.
    const images = new Map(), sounds = new Map();
    // Release unfinished downloads on close. A late decode from this mount
    // must not evict a replacement download from a reopened stage.
    const pendingAudio = new Set();
    function releaseAudio(key) {
      if (pendingAudio.delete(key)) g.assets.releaseAudio?.(key);
    }
    cleanups.push(() => pendingAudio.forEach(releaseAudio));
    function once(cache, key, load) {
      if (gen !== mounted) return Promise.reject(new Error('Scene closed'));
      if (!cache.has(key)) {
        cache.set(key, load().catch(error => {
          cache.delete(key);
          throw error;
        }));
      }
      return cache.get(key);
    }
    ctx = {
      THREE,
      game,
      adapter,
      renderer,
      camera,
      listener,
      scene: new THREE.Scene(),
      active: () => mounted === gen,
      dispatch: (name, args) => gen === mounted && g.dispatch(name, args, { source: 'player' }),
      url: (key) => g.assets.url(key),
      // Image textures load through image elements with CORS, which keeps them usable in WebGL.
      texture(key) {
        return once(images, key, async () => {
          const loader = new THREE.TextureLoader();
          loader.setCrossOrigin('anonymous');
          const tex = await loader.loadAsync(g.assets.url(key));
          if (gen !== mounted) { tex.dispose(); throw new Error('Scene closed'); }
          tex.userData.hrKey = key;
          tex.colorSpace = THREE.SRGBColorSpace;
          textures.set(key, tex);
          return tex;
        });
      },
      audio(key) {
        return once(sounds, key, async () => {
          // Older game cores only provide URL loading. Never issue a second
          // request on an audioBytes failure. The core owns downloads.
          let buf;
          if (typeof g.assets.audioBytes === 'function') {
            pendingAudio.add(key);
            try {
              const bytes = await g.assets.audioBytes(key);
              if (gen !== mounted) throw new Error('Scene closed');
              try {
                buf = await listener.context.decodeAudioData(bytes);
              } catch (error) {
                if (gen === mounted) console.warn('Three.js audio decode failed');
                throw error;
              }
            } finally {
              releaseAudio(key);
            }
          } else {
            buf = await new THREE.AudioLoader().loadAsync(g.assets.url(key));
          }
          if (gen !== mounted) throw new Error('Scene closed');
          return buf;
        });
      },
    };

    let ready = false;
    const onLost = (e) => { e.preventDefault(); lost = true; };
    const onRestored = () => {
      lost = false;
      last = 0;
      if (ready) adapter.rebuild(game.state);
    };
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    cleanups.push(() => {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    });

    try {
      await scene.create(ctx);
      if (gen !== mounted) return;
      ready = true;
      let width, height, ratio;
      const resize = () => {
        if (gen !== mounted) return;
        const { w, h } = size();
        const nextRatio = pixelRatio(w, h);
        if (width === w && height === h && ratio === nextRatio) return;
        width = w;
        height = h;
        ratio = nextRatio;
        renderer.setPixelRatio(ratio);
        renderer.setSize(w, h);
        camera.aspect = w / h;
        scene.resize?.(ctx, w, h);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld?.();
        return true;
      };
      resize();
      syncSize = resize;
      if (typeof ResizeObserver === 'function') {
        const ro = new ResizeObserver(resize);
        ro.observe(el);
        cleanups.push(() => ro.disconnect());
      }
      paused = !!document.hidden;
      last = 0;
      renderer.setAnimationLoop(frame);
    } catch (error) {
      if (gen === mounted) teardown();
      throw error;
    }

    const unlock = () => {
      const ac = listener.context;
      if (ac && (ac.state === 'suspended' || ac.state === 'interrupted')) ac.resume().catch(() => {});
    };
    const onKey = (e) => {
      if (!scene.key || e.ctrlKey || e.altKey || e.metaKey) return;
      if (paused || lost || e.repeat) {
        if (e.key?.startsWith('Arrow') || e.key === ' ') e.preventDefault();
        return;
      }
      unlock();
      scene.key(ctx, e);
    };
    canvas.addEventListener('keydown', onKey);
    cleanups.push(() => canvas.removeEventListener('keydown', onKey));
    const onTap = (e) => {
      if (paused || lost || e.isPrimary === false || e.button > 0) return;
      unlock();
      if (!scene.pick) return;
      const r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      ctx.scene.updateMatrixWorld?.();
      pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      scene.pick(ctx, raycaster.intersectObjects(ctx.scene.children, true), e);
    };
    // Touch activation can begin on release. Only unlock here: the press
    // already performed the raycast and dispatched the player's command.
    const onRelease = (e) => {
      if (paused || lost || e.isPrimary === false || e.button > 0) return;
      unlock();
    };
    canvas.addEventListener('pointerup', onRelease);
    cleanups.push(() => canvas.removeEventListener('pointerup', onRelease));
    canvas.addEventListener('pointerdown', onTap);
    cleanups.push(() => canvas.removeEventListener('pointerdown', onTap));

    const onVisibility = () => (document.hidden ? adapter.pause() : adapter.resume());
    document.addEventListener('visibilitychange', onVisibility);
    cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility));

    // Core → screen: one state:change per dispatch carries that dispatch's events.
    cleanups.push(game.on('state:change', onStateChange));
  }

  const adapter = {
    get renderer() { return renderer; },
    get muted() { return muted; },

    mount: (target, g, opts = {}) => entry.mount(target, g, opts),

    // A turn can become interactive before ResizeObserver delivers its next callback.
    resize() {
      if (syncSize?.() && !paused && !lost) renderer.render(ctx.scene, ctx.camera);
    },

    onEvents(events) { if (ctx && scene.onEvents) scene.onEvents(ctx, events); },

    rebuild(state) {
      if (!ctx) return;
      if (scene.rebuild) { scene.rebuild(ctx, state); return; }
      disposeScene(ctx.scene);
      Promise.resolve(scene.create(ctx)).catch(() => {});
    },

    pause() { paused = true; },
    resume() { if (!paused) return; paused = false; last = 0; },

    setMuted(value) {
      muted = !!value;
      if (ctx) ctx.listener.setMasterVolume(muted ? 0 : 1);
    },

    // The card puts the engine away. After back, stage:close does it and "Back to game" is shown.
    unmount() {
      entry.forget();
      teardown();
    },
  };

  const entry = createReturnEntry({ sdk, enabled: returnEntry, mount, unmount: teardown, mounted: () => !!renderer });
  return adapter;
}
