// Music wiring for scene changes: unlock audio on the first user gesture, switch the
// score when the scene changes (with short-lived overlays on top), and release
// everything on dispose. It drives an injected player and composes nothing itself.

/**
 * @typedef {object} MusicPlayer
 * @property {() => void} unlock Resume or create the AudioContext. Called inside a user gesture.
 * @property {(scene: string, mix: object) => void} music Switch to a score scene with a mix.
 * @property {() => void} [stop] Silence and free the player on release.
 */

/**
 * @param {{
 *   doc?: { addEventListener: Function, removeEventListener: Function },
 *   scenes: Record<string, string | null>,
 *   fallback?: string,
 *   mix?: (detail: object) => object,
 *   now?: () => number,
 *   setInterval?: (fn: () => void, ms: number) => unknown,
 *   clearInterval?: (id: unknown) => void,
 *   getGeneration?: () => unknown,
 *   on?: (name: string, cb: (detail: object) => void) => unknown,
 *   onError?: (error: unknown) => void
 * }} options
 *   `scenes` maps a visual scene key to a score scene; null means the key has no score
 *   and the base score keeps playing. Unknown keys use `fallback` when given.
 *   `on` optionally subscribes to `scene` details, for example relayed from the scene
 *   director's hook. It may return nothing, so every callback checks for release itself.
 */
export function createMusicBinding(options) {
  const o = options || {};
  if (!o.scenes || typeof o.scenes !== 'object') throw new TypeError('music scenes');
  const doc = o.doc || (typeof document !== 'undefined' ? document : null);
  const now = o.now || (() => Date.now() / 1000);
  const every = o.setInterval || setInterval, stopEvery = o.clearInterval || clearInterval;
  const generation = o.getGeneration || (() => 0);
  let player = null, disposed = false, unlocked = false, sequence = 0, timer = null;
  const S = { base: '', mix: {}, over: [], lastKey: '' };

  function report(error) { if (o.onError) { try { o.onError(error); } catch (ignored) { /* reporter failed */ } } }
  function top() { return S.over.length ? S.over[S.over.length - 1] : null; }
  // base + topmost overlay -> one music() call, only when the result changed.
  function apply(force) {
    if (!player || disposed) return;
    const t = top(), scene = t ? t.scene : S.base;
    if (!scene) return;
    const m = Object.assign({}, S.mix, t && t.mix || {}), key = scene + '|' + JSON.stringify(m);
    if (!force && key === S.lastKey) return;
    S.lastKey = key;
    try { player.music(scene, m); } catch (error) { report(error); }
  }
  function push(overlay) { S.over = S.over.filter((x) => x.id !== overlay.id); S.over.push(overlay); }
  function drop(id) { S.over = S.over.filter((x) => x.id !== id); }
  // Expire timed overlays and fall back to whatever is underneath.
  function tick() {
    if (disposed) return;
    const t = now();
    let changed = false;
    S.over = S.over.filter((x) => { if (x.until && t > x.until) { changed = true; return false; } return true; });
    if (changed) apply();
  }

  /** A scene became current. Clears overlays and switches the score when mapped. */
  function scene(detail) {
    if (disposed || !detail) return;
    const key = detail.key;
    let target = Object.prototype.hasOwnProperty.call(o.scenes, key) ? o.scenes[key] : o.fallback;
    if (target === undefined) target = null;
    S.over = [];
    if (target !== null) {
      S.base = target;
      S.mix = o.mix ? o.mix(detail) || {} : {};
    }
    apply(target !== null);
  }
  /** Lay a score scene over the base. `ttl` in seconds; none means until removed. */
  function overlay(id, scene, ttl, mix) {
    if (disposed || !id || !scene) return;
    push({ id, scene, mix: mix || null, until: ttl ? now() + ttl : 0 });
    apply();
  }
  function removeOverlay(id) { if (disposed) return; drop(id); apply(); }

  // Browsers only start audio inside a user gesture: the first pointer or key press
  // unlocks once. Before a player exists the listeners stay armed.
  function unlock() {
    if (unlocked || disposed || !player) return;
    unlocked = true;
    try { player.unlock(); } catch (error) { report(error); }
    detach();
  }
  function detach() { if (doc) { doc.removeEventListener('pointerdown', unlock, true); doc.removeEventListener('keydown', unlock, true); } }
  if (doc) { doc.addEventListener('pointerdown', unlock, true); doc.addEventListener('keydown', unlock, true); }
  timer = every(tick, 1000);
  if (typeof o.on === 'function') o.on('scene', (detail) => { if (!disposed) scene(detail); });

  /**
   * Attach a player that may load asynchronously. A load that finishes after
   * release, after a newer connect, or in another conversation generation is
   * stopped instead of attached.
   * @param {() => MusicPlayer | Promise<MusicPlayer>} load
   */
  function connect(load) {
    if (disposed) return Promise.resolve({ status: 'stale', reason: 'disposed' });
    const op = ++sequence, gen = generation();
    const live = () => !disposed && sequence === op && generation() === gen;
    return Promise.resolve().then(load).then((next) => {
      if (!next || typeof next.music !== 'function' || typeof next.unlock !== 'function') return { status: 'unavailable', reason: 'invalid-player' };
      if (!live()) { if (next.stop) { try { next.stop(); } catch (error) { report(error); } } return { status: 'stale', reason: 'expired' }; }
      player = next; S.lastKey = '';
      apply(true);
      return { status: 'ready', reason: null };
    }, (error) => {
      if (!live()) return { status: 'stale', reason: 'expired' };
      report(error);
      return { status: 'unavailable', reason: 'load-failed' };
    });
  }
  /** Drop pending connects, e.g. on conversation switch. The attached player stays. */
  function invalidate() { if (!disposed) sequence++; }
  function dispose() {
    if (disposed) return;
    disposed = true; sequence++;
    detach();
    if (timer != null) stopEvery(timer);
    timer = null;
    const p = player;
    player = null; S.over = []; S.lastKey = '';
    if (p && p.stop) { try { p.stop(); } catch (error) { report(error); } }
  }
  return {
    connect, invalidate, scene, overlay, removeOverlay, tick, unlock, dispose,
    state() { return { base: S.base, overlays: S.over.map((x) => x.id), unlocked, attached: !!player, disposed }; }
  };
}
