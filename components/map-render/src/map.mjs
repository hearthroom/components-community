// Canvas map: camera, pointer interaction, geometric hit testing and a layered,
// frame-sliced draw loop over caller-supplied region geometry. Game meaning
// (colours, labels, markers) lives in the caller's layers.
import { DEFAULT_LIMITS, viewportFor } from './manifest.mjs';
import { createArtwork } from './artwork.mjs';
import { regionContains } from './geometry.mjs';
import { createBoundaries } from './boundaries.mjs';

const HIT_RADIUS = 22; // CSS px around a marker hit point
const TAP_SLOP = 8;
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_ZOOM = 0.65;
const HOVER_MS = 300;
const WHEEL_STEP = 1.15;
const SLICE_MS = 6;
const NO_INSETS = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });

// data: { viewBox: [x, y, w, h], regions: [{ id, path, label? }], reference?, adjacency? }
// layers: draw order; 'artwork' and 'water' place the raster artwork, other
//   entries are { draw(view) } and may return false to continue next frame.
// artwork: { descriptor, layout, limits?, water? } or null.
// env: browser globals, injectable for tests.
export function createMap({
  canvas, data, assetUrl, artwork = null, layers = ['artwork', 'water'],
  background = '#e7e2d6', insets = () => NO_INSETS, lod, zoomRange = [0.5, 30], fitPadding = 1.35,
  initialView = 'all', maxDpr = 2, maxPixels, boundaries = false,
  onPick, onHover, env = globalThis,
}) {
  if (!canvas || !data || !Array.isArray(data.viewBox) || !Array.isArray(data.regions)) {
    throw new TypeError('createMap: canvas and data { viewBox, regions } are required');
  }
  const ctx = canvas.getContext('2d');
  const now = () => env.performance?.now() ?? Date.now();
  const paths = {}, boxes = {}, pointers = new Map(), listeners = [];
  const regions = data.regions;
  let camera = { x: data.viewBox[0], y: data.viewBox[1], w: data.viewBox[2], h: data.viewBox[3] };
  let width = 1, height = 1, dpr = 1, scale = 1, raf = 0, disposed = false;
  let fontsReady = !env.document?.fonts, measuredSize = null;
  let moved = false, userMoved = false, pinch = null, gesture = null, hoverTimer = null, lastTap = 0;
  let geometryReady = false, geometryCursor = 0, geometryTimer = null, sealing = null;
  let frame = 0, paintedFrame = -1, cursor = 0, fresh = true, tags = [], viewport = null, lodLevel, paintedWithArt = false;
  let pendingView = initialView, pendingCamera = null;

  const art = artwork && assetUrl ? createArtwork({
    map: { reference: data.reference ?? null, viewBox: data.viewBox }, descriptor: artwork.descriptor, assetUrl,
    layout: artwork.layout, limits: artwork.limits, water: artwork.water,
    onChange: () => request(), env,
  }) : null;
  const pixelBudget = maxPixels ?? (art ? artwork.limits?.pixels ?? DEFAULT_LIMITS.pixels : Infinity);
  const boundaryIndex = boundaries ? createBoundaries({ adjacency: data.adjacency, Path: env.Path2D }) : null;

  function buildGeometry() {
    geometryTimer = null;
    if (disposed) return;
    const begin = now();
    while (geometryCursor < regions.length && now() - begin < SLICE_MS) {
      const region = regions[geometryCursor++];
      paths[region.id] = new env.Path2D(region.path);
      boundaryIndex?.add(region);
      let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity, match;
      const re = /(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g;
      while ((match = re.exec(region.path))) {
        const a = +match[1], b = +match[2];
        x = Math.min(x, a); y = Math.min(y, b); right = Math.max(right, a); bottom = Math.max(bottom, b);
      }
      boxes[region.id] = { x, y, right, bottom };
    }
    if (geometryCursor === regions.length && finishBoundaries(begin)) {
      geometryReady = true;
      resize();
      if (!moved && pendingView !== null) fit(pendingView, true);
      request();
    } else {
      geometryTimer = env.setTimeout(buildGeometry, 0);
    }
  }
  function finishBoundaries(begin) {
    if (!boundaryIndex) return true;
    sealing ??= boundaryIndex.sealSteps();
    while (now() - begin < SLICE_MS) {
      if (sealing.next().done) { sealing = null; return true; }
    }
    return false;
  }

  const visible = (id) => {
    const b = boxes[id];
    return !!b && b.x <= camera.x + camera.w && b.right >= camera.x && b.y <= camera.y + camera.h && b.bottom >= camera.y;
  };
  const toScreen = ([x, y]) => [(x - camera.x) * scale, (y - camera.y) * scale];
  function worldTransform() {
    const k = scale * dpr;
    ctx.setTransform(k, 0, 0, k, Math.round(-camera.x * k), Math.round(-camera.y * k));
  }
  function screenTransform() { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
  function measureViewport() {
    viewport = viewportFor(width, height, insets() || NO_INSETS, data.viewBox, camera, scale, lodLevel, lod);
    if (viewport) lodLevel = viewport.lod;
  }

  const view = {
    get ctx() { return ctx; },
    get camera() { return { ...camera }; },
    get scale() { return scale; },
    get dpr() { return dpr; },
    get width() { return width; },
    get height() { return height; },
    get viewport() { return viewport; },
    get lod() { return lodLevel ?? 0; },
    get frame() { return frame; },
    get artwork() { return paintedWithArt; },
    regions, paths, boxes, boundaries: boundaryIndex,
    visible, toScreen, world: worldTransform, screen: screenTransform,
    clipBounds: () => art?.clipBounds() ?? null,
    hit(id, x, y) { tags.push({ id, x, y }); },
  };

  function request(restart = true) {
    if (restart) { frame++; cursor = 0; fresh = true; tags = []; }
    if (raf || disposed || !geometryReady || !fontsReady || !measuredSize) return;
    canvas.setAttribute?.('aria-busy', 'true');
    raf = env.requestAnimationFrame(() => { raf = 0; draw(); });
  }

  function runLayer(layer) {
    if (layer === 'artwork') {
      worldTransform();
      paintedWithArt = art?.paint(ctx) ?? false;
      return true;
    }
    if (layer === 'water') {
      worldTransform();
      art?.paintWater(ctx, scale);
      return true;
    }
    return layer.draw(view);
  }

  function draw() {
    if (disposed || !fontsReady || !geometryReady) return;
    if (fresh) {
      fresh = false;
      measureViewport();
      art?.update(viewport, scale * dpr, canvas.width * canvas.height);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      paintedWithArt = false;
    }
    const begin = now();
    while (cursor < layers.length) {
      ctx.save();
      let done;
      try { done = runLayer(layers[cursor]); } finally { ctx.restore(); }
      if (done === false) { request(false); return; }
      cursor++;
      if (cursor < layers.length && now() - begin > SLICE_MS) { request(false); return; }
    }
    paintedFrame = frame;
    canvas.setAttribute?.('aria-busy', 'false');
  }

  function applyCamera(c) {
    camera = { x: c.x, y: c.y, w: c.w, h: c.h ?? c.w * height / width };
    scale = width / camera.w;
    request();
  }

  function resize(size) {
    if (disposed) return;
    if (size?.width > 0 && size?.height > 0) measuredSize = { width: size.width, height: size.height };
    if (!measuredSize) {
      const measured = { width: canvas.offsetWidth, height: canvas.offsetHeight };
      if (!(measured.width > 0) || !(measured.height > 0)) return;
      measuredSize = measured;
    }
    const oldScale = scale, cx = camera.x + camera.w / 2, cy = camera.y + camera.h / 2;
    const w = Math.max(1, measuredSize.width), h = Math.max(1, measuredSize.height);
    const displayDpr = Math.min(maxDpr, env.devicePixelRatio || 1);
    const budgeted = Number.isFinite(pixelBudget);
    const nextDpr = budgeted ? Math.min(displayDpr, Math.sqrt(pixelBudget / (w * h))) : displayDpr;
    const round = budgeted ? Math.floor : Math.round;
    const backingWidth = Math.max(1, round(w * nextDpr)), backingHeight = Math.max(1, round(h * nextDpr));
    if (w === width && h === height && nextDpr === dpr && canvas.width === backingWidth && canvas.height === backingHeight) return;
    dpr = nextDpr;
    width = w;
    height = h;
    canvas.width = backingWidth;
    canvas.height = backingHeight;
    if (pendingCamera) {
      const c = pendingCamera;
      pendingCamera = null;
      applyCamera(c);
    } else if (moved) applyCamera({ x: cx - w / oldScale / 2, y: cy - h / oldScale / 2, w: w / oldScale, h: h / oldScale });
    else if (geometryReady) fit(pendingView ?? 'all', true);
  }

  // target: 'all' or a list of region ids. A manual fit stops automatic refits.
  function fit(target = 'all', automatic = false) {
    if (!geometryReady || !measuredSize) { if (!automatic) pendingView = target; return; }
    if (automatic && userMoved) return;
    if (!automatic) userMoved = true;
    measureViewport();
    if (target === 'all' && viewport) {
      const [x, y, w, h] = data.viewBox, { left, top, right, bottom, worldFit: s } = viewport;
      moved = true;
      applyCamera({ x: x + w / 2 - (left + right) / 2 / s, y: y + h / 2 - (top + bottom) / 2 / s, w: width / s, h: height / s });
      return;
    }
    const ids = Array.isArray(target) && target.length ? target : regions.map((r) => r.id);
    const bs = ids.map((id) => boxes[id]).filter(Boolean);
    if (!bs.length) return;
    const box = {
      x: Math.min(...bs.map((b) => b.x)), y: Math.min(...bs.map((b) => b.y)),
      right: Math.max(...bs.map((b) => b.right)), bottom: Math.max(...bs.map((b) => b.bottom)),
    };
    const ins = insets() || NO_INSETS;
    const aw = Math.max(60, width - ins.left - ins.right), ah = Math.max(60, height - ins.top - ins.bottom);
    const minW = data.viewBox[2] / 24, minH = data.viewBox[3] / 24;
    const bw = Math.max(minW, box.right - box.x) * fitPadding, bh = Math.max(minH, box.bottom - box.y) * fitPadding;
    const s = Math.min(aw / bw, ah / bh);
    moved = true;
    applyCamera({
      x: (box.x + box.right) / 2 - (ins.left + aw / 2) / s,
      y: (box.y + box.bottom) / 2 - (ins.top + ah / 2) / s,
      w: width / s, h: height / s,
    });
  }

  // factor < 1 zooms in, around the CSS-pixel point (x, y).
  function zoom(factor, x = width / 2, y = height / 2, from = camera) {
    if (!measuredSize) return;
    measureViewport();
    if (!viewport) return;
    const minWidth = width / (viewport.worldFit * zoomRange[1]);
    const maxWidth = width / (viewport.worldFit * zoomRange[0]);
    const w = Math.min(maxWidth, Math.max(minWidth, from.w * factor)), ratio = w / from.w;
    moved = userMoved = true;
    applyCamera({ x: from.x + (x / width) * from.w * (1 - ratio), y: from.y + (y / height) * from.h * (1 - ratio), w, h: w * height / width });
  }

  // Ids under a CSS-pixel point: layer hit points within HIT_RADIUS nearest
  // first, otherwise the topmost region containing the point.
  function pick(x, y) {
    if (!geometryReady) return [];
    const nearby = tags.filter((t) => Math.hypot(t.x - x, t.y - y) <= HIT_RADIUS)
      .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
    if (nearby.length) return nearby.map((t) => t.id);
    const k = scale * dpr;
    // Match the rounded translation used when painting.
    const wx = (x * dpr - Math.round(-camera.x * k)) / k, wy = (y * dpr - Math.round(-camera.y * k)) / k;
    for (let i = regions.length - 1; i >= 0; i--) {
      const region = regions[i], b = boxes[region.id];
      if (b && wx >= b.x && wx <= b.right && wy >= b.y && wy <= b.bottom && regionContains(region, wx, wy)) return [region.id];
    }
    return [];
  }

  const on = (event, fn, opts) => {
    canvas.addEventListener(event, fn, opts);
    listeners.push([event, fn, opts]);
  };
  const point = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  on('pointerdown', (e) => {
    canvas.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, point(e));
    if (pointers.size === 1) gesture = { start: point(e), distance: 0, multi: false };
    if (pointers.size === 2) {
      gesture.multi = true;
      const [a, b] = [...pointers.values()];
      pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), camera: { ...camera }, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    }
  });
  on('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) {
      if (e.pointerType === 'mouse' && onHover) {
        env.clearTimeout(hoverTimer);
        const p = point(e);
        hoverTimer = env.setTimeout(() => onHover(pick(p.x, p.y), p), HOVER_MS);
      }
      return;
    }
    const old = pointers.get(e.pointerId), p = point(e), dx = p.x - old.x, dy = p.y - old.y;
    pointers.set(e.pointerId, p);
    gesture.distance += Math.abs(dx) + Math.abs(dy);
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      zoom(pinch.distance / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), pinch.mid.x, pinch.mid.y, pinch.camera);
    } else if (gesture.distance > TAP_SLOP) {
      moved = userMoved = true;
      applyCamera({ ...camera, x: camera.x - dx / scale, y: camera.y - dy / scale });
    }
  });
  on('pointerup', (e) => {
    const tap = pointers.size === 1 && gesture && !gesture.multi && gesture.distance < TAP_SLOP, p = point(e);
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (!tap) return;
    const time = Date.now();
    if (time - lastTap < DOUBLE_TAP_MS) {
      zoom(DOUBLE_TAP_ZOOM, p.x, p.y);
      lastTap = 0;
    } else {
      onPick?.(pick(p.x, p.y), p);
      lastTap = time;
    }
  });
  on('pointercancel', (e) => {
    pointers.delete(e.pointerId);
    pinch = null;
    if (gesture) gesture.multi = true;
  });
  on('pointerleave', () => {
    env.clearTimeout(hoverTimer);
    onHover?.([], null);
  });
  on('wheel', (e) => {
    e.preventDefault();
    const p = point(e);
    zoom(e.deltaY > 0 ? WHEEL_STEP : 1 / WHEEL_STEP, p.x, p.y);
  }, { passive: false });

  const observer = env.ResizeObserver ? new env.ResizeObserver((entries) => resize(entries[0]?.contentRect)) : null;
  observer?.observe(canvas);
  geometryTimer = env.setTimeout(buildGeometry, 0);
  if (!fontsReady) Promise.resolve(env.document.fonts.ready).then(() => {
    fontsReady = true;
    if (!disposed) request();
  });

  return {
    // Before the first measurement the camera is kept until the canvas has a size.
    setCamera(c) {
      moved = userMoved = true;
      if (measuredSize) applyCamera(c); else pendingCamera = { ...c };
    },
    getCamera: () => ({ ...(pendingCamera || camera) }),
    fit, zoom, resize, pick,
    render: () => request(),
    getState: () => ({
      camera: { ...camera }, width, height, dpr, scale, lod: lodLevel ?? 0, geometryReady,
      viewport: viewport && { ...viewport, world: [...viewport.world] },
      frame, painted: paintedFrame === frame, hitIds: tags.map((t) => t.id), artwork: art?.getState() ?? null,
    }),
    destroy() {
      disposed = true;
      art?.dispose();
      observer?.disconnect();
      if (raf) env.cancelAnimationFrame(raf);
      raf = 0;
      if (geometryTimer !== null) env.clearTimeout(geometryTimer);
      geometryTimer = null;
      sealing = null;
      env.clearTimeout(hoverTimer);
      for (const [event, fn, opts] of listeners) canvas.removeEventListener(event, fn, opts);
      listeners.length = 0;
    },
  };
}

// Fill and stroke every visible region. fill(region, view) returns a colour or
// null. Over painted artwork the fill is blended so the artwork shows through.
export function regionLayer({ fill, stroke = null, width = 0.55, blend = { alpha: 0.64, mode: 'multiply' } } = {}) {
  return {
    draw(view) {
      const { ctx } = view;
      view.world();
      if (view.artwork && blend) {
        ctx.globalCompositeOperation = blend.mode;
        ctx.globalAlpha = blend.alpha;
      }
      if (fill) for (const region of view.regions) if (view.visible(region.id)) {
        const colour = fill(region, view);
        if (!colour) continue;
        ctx.fillStyle = colour;
        ctx.fill(view.paths[region.id]);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = width / view.scale;
        for (const region of view.regions) if (view.visible(region.id)) ctx.stroke(view.paths[region.id]);
      }
    },
  };
}
