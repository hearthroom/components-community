// Layered sprite diff: blink and talk frames for a static sprite by swapping
// preloaded overlay images. The host owns the base <img> and its src; this module
// only stacks the overlays and drives the rhythm. Which frames exist for which
// sprite comes from an injected layer table.

const DEFAULT_TIMING = Object.freeze({ blinkMin: 2500, blinkJitter: 3000, blinkMs: 110, talkMs: 115 });

/**
 * @param {{
 *   doc?: Document,
 *   now?: () => number,
 *   raf?: (fn: () => void) => unknown,
 *   rand?: () => number,
 *   layers?: Record<string, { blink?: string, talk?: string }>,
 *   createLayer?: (img: HTMLImageElement, url: string) => HTMLImageElement,
 *   isReady?: (layer: HTMLImageElement) => boolean,
 *   timing?: Partial<typeof DEFAULT_TIMING>
 * }} [env]
 *   `layers` maps a sprite key to its blink and talk frame URLs. `createLayer` is the
 *   image loader: it returns an overlay element already placed after the base image.
 */
export function createSpriteDiff(env) {
  env = env || {};
  const now = env.now || (() => Date.now()), rand = env.rand || Math.random;
  const doc = env.doc || (typeof document !== 'undefined' ? document : null);
  const raf = env.raf || ((f) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(f) : setTimeout(f, 33)));
  const T = Object.assign({}, DEFAULT_TIMING, env.timing || {});
  const table = env.layers || {};
  const items = [];
  let running = false;
  // Hidden overlays stay out of the flow and never take input; only visibility flips,
  // because changing src re-decodes and flashes a frame.
  function defaultLayer(img, url) {
    const o = doc.createElement('img');
    o.className = img.className; o.style.cssText = img.style.cssText; o.alt = ''; o.setAttribute('aria-hidden', 'true');
    o.style.visibility = 'hidden'; o.style.pointerEvents = 'none'; o.style.position = 'absolute'; o.style.left = '0'; o.style.top = '0';
    o.decoding = 'async'; o.src = url;
    img.parentNode.insertBefore(o, img.nextSibling);
    return o;
  }
  const layer = env.createLayer || defaultLayer;
  const ready = env.isReady || ((o) => !!(o && o.complete && o.naturalWidth));
  function find(el) { for (let i = 0; i < items.length; i++) if (items[i].el === el) return items[i]; return null; }
  // Removing overlays mid-blink must not leave the base hidden.
  function drop(it) {
    [it.b, it.t].forEach((o) => { if (o && o.parentNode) o.parentNode.removeChild(o); });
    if (it.shown && it.img) it.img.style.visibility = '';
    it.shown = '';
  }
  function nextBlink(t) { return t + T.blinkMin + rand() * T.blinkJitter; }
  function urls(spec) {
    if (typeof spec === 'string') return Object.prototype.hasOwnProperty.call(table, spec) ? table[spec] || {} : {};
    return spec || {};
  }
  /**
   * Bind overlays to a sprite frame. `spec` is a layer-table key or `{ blink, talk }`
   * URLs. Binding the same URLs again is a no-op; no URLs unbinds.
   */
  function bind(el, img, spec) {
    const u = urls(spec);
    let it = find(el);
    if (!u.blink && !u.talk) { unbind(el); return null; }
    if (it && it.img === img && it.u.blink === (u.blink || '') && it.u.talk === (u.talk || '')) return it;
    if (it) drop(it); else { it = { el, talking: false, off: false }; items.push(it); }
    it.img = img; it.u = { blink: u.blink || '', talk: u.talk || '' };
    it.b = u.blink ? layer(img, u.blink) : null; it.t = u.talk ? layer(img, u.talk) : null;
    it.next = nextBlink(now()); it.until = 0; it.shown = '';
    if (!running) { running = true; raf(tick); }
    return it;
  }
  function unbind(el) { const it = find(el); if (!it) return; drop(it); items.splice(items.indexOf(it), 1); }
  /** Start or stop talking. `mouthOff` keeps the talking state with the mouth closed. */
  function talk(el, on, mouthOff) { const it = find(el); if (!it) return; it.talking = !!on; it.off = !!mouthOff; }
  // Which frame shows now: 'blink', 'talk' or '' for the base. Blink wins over talk,
  // and a frame that has not finished loading never shows.
  function frame(it, t) {
    if (t > it.next) { it.until = t + T.blinkMs; it.next = nextBlink(t); }
    if (t < it.until && ready(it.b)) return 'blink';
    if (it.talking && !it.off && Math.floor(t / T.talkMs) % 2 === 0 && ready(it.t)) return 'talk';
    return '';
  }
  // Overlay takes the base image's current box and joins its running CSS animation.
  function fit(it, o) {
    const im = it.img;
    o.style.position = 'absolute'; o.style.left = im.offsetLeft + 'px'; o.style.top = im.offsetTop + 'px';
    o.style.width = im.offsetWidth + 'px'; o.style.height = im.offsetHeight + 'px'; o.style.maxWidth = 'none';
    if (o.getAnimations && im.getAnimations) {
      const base = im.getAnimations();
      o.getAnimations().forEach((a) => { base.forEach((b) => { if (a.animationName && a.animationName === b.animationName && b.currentTime != null) a.currentTime = b.currentTime; }); });
    }
  }
  function show(it, k) {
    if (k === it.shown) return;
    it.shown = k;
    if (k) fit(it, k === 'blink' ? it.b : it.t);
    if (it.b) it.b.style.visibility = k === 'blink' ? 'visible' : 'hidden';
    if (it.t) it.t.style.visibility = k === 'talk' ? 'visible' : 'hidden';
    it.img.style.visibility = k ? 'hidden' : '';
  }
  function tick() {
    const t = now();
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.el.isConnected === false) { drop(it); items.splice(i, 1); continue; }
      show(it, frame(it, t));
    }
    if (items.length) raf(tick); else running = false;
  }
  /** Remove every overlay and stop the loop. */
  function dispose() { items.splice(0).forEach(drop); }
  return { bind, unbind, talk, dispose, tick, frame: (el) => { const it = find(el); return it ? it.shown : null; } };
}
