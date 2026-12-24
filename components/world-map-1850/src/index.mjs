// The world in 1850, drawn with community/map-render.
import { createWorld, pickLanguage, LANGUAGES } from './world.mjs';
import { placeNames } from './labels.mjs';
import { TERRAIN_SHA256 } from './terrain-hash.mjs';

export { pickLanguage, LANGUAGES };

const FOLDER = '/world-map-1850@';
const SEA = '#b8cdd2', LAND = '#e9dfc8', INK = '#2a241d', PAPER = '#fbf4e4';
// Pixels per map unit at which cities, rivers and region names come in.
const DETAIL = [{ enter: 1.9, leave: 1.7 }, { enter: 4.2, leave: 3.8 }];
const ARTWORK_LAYOUT = { bases: [{ kind: 'world-low', width: 1024, height: 439 }, { kind: 'world-medium', width: 2048, height: 879 }], scales: [2, 4, 8] };
const MARGIN = 3; // room for the outline around a name
const DOT = 3.2, NEAR_DOT = 9, NEAR_DOT_AT_SEA = 18;
const BOLD = { power: '700', region: '500', city: '400' };

/** Turns a file of this component into its address, whatever keys the card's asset list uses. */
export function createResolver({ manifest, url }) {
  if (!manifest?.assets || typeof url !== 'function') throw new TypeError('world-map-1850: pass the manifest and url that start() receives');
  const files = new Map();
  for (const [key, asset] of Object.entries(manifest.assets)) for (const name of [asset?.path, key]) {
    const at = typeof name === 'string' ? ('/' + name).indexOf(FOLDER) : -1;
    if (at >= 0) files.set(name.slice(name.indexOf('/', at) + 1), key);
  }
  return (file) => {
    if (!files.has(file)) throw new Error(`world-map-1850: ${file} is not in the card's asset list. Run "hearthroom media manifest" again.`);
    return url(files.get(file));
  };
}

export async function createWorldMap({
  canvas, manifest, url, use, mapRender, sdk, language, era, owners, powers, layers, view = 'fill', insets, font = 'Georgia, "Noto Serif", "Songti TC", serif',
  onPick, draw, env = globalThis,
}) {
  if (!canvas) throw new TypeError('world-map-1850: canvas is required');
  const file = createResolver({ manifest, url });
  const render = mapRender ?? await use?.('map-render');
  if (!render?.createMap) throw new TypeError('world-map-1850: pass use from start(), or the community/map-render module as mapRender');
  const load = async (name) => {
    const response = await env.fetch(file(name), { credentials: 'omit' });
    if (!response.ok) throw new Error(`world-map-1850: ${name} could not be downloaded (HTTP ${response.status})`);
    return response.json();
  };
  const lang = pickLanguage(language ?? sdk?.user?.get?.()?.locale ?? env.navigator?.language);
  const [map, loadedEra, names] = await Promise.all([load('data/map.json'), era ?? load('data/powers-1850.json'), load(`data/names.${lang}.json`)]);
  const world = createWorld({ map, era: loadedEra, names, language: lang, owners, powers });

  const on = { powers: true, terrain: true, water: true, cities: true, names: true, ...layers };
  const widths = new Map();
  const pictures = new Map(); // names as small images: outlining text is the slowest part of a drag
  let selected = [], labels = null, labelKey = '', capitals = null, capitalsAt = -1, hatch = null;

  let filling = view === 'fill';
  let painted = null; // the last view drawn, for telling which places are too small to see
  const small = (id) => { const b = painted?.boxes[id]; return !!b && Math.max(b.right - b.x, b.bottom - b.y) * painted.scale < 7; };
  const isCapital = (id) => {
    if (capitalsAt !== world.revision) { capitals = world.capitals(); capitalsAt = world.revision; }
    return capitals.has(id);
  };
  let cityList = [], cityKey = '';
  function citiesAt(lod) {
    if (lod === 0 || !on.cities) return [];
    const key = lod + ':' + world.revision;
    if (key !== cityKey) {
      cityKey = key;
      cityList = map.cities.filter((city) => lod > 1 || city.rank === 1 || isCapital(city.id))
        .sort((a, b) => isCapital(b.id) - isCapital(a.id) || a.rank - b.rank);
    }
    return cityList;
  }
  const cssFont = (size, kind) => `${BOLD[kind]} ${size}px ${font}`;

  // The pattern repeats in screen pixels, so hatching looks the same at every zoom.
  function hatching(ctx, scale, dpr) {
    if (!hatch) {
      const tile = env.document.createElement('canvas'), size = 16;
      tile.width = tile.height = size;
      const c = tile.getContext('2d');
      c.strokeStyle = PAPER;
      c.lineWidth = 4;
      c.beginPath();
      for (const x of [-size, 0, size]) { c.moveTo(x - 2, size + 2); c.lineTo(x + size + 2, -2); }
      c.stroke();
      hatch = ctx.createPattern(tile, 'repeat');
    }
    hatch?.setTransform?.(new env.DOMMatrix().scale(Math.min(1, dpr / 2) / (scale * dpr)));
    return hatch;
  }

  const fill = {
    draw(v) {
      const { ctx } = v;
      painted = v;
      if (filling) env.queueMicrotask(openingView); // the canvas was hidden until now
      const shown = v.regions.filter((region) => v.visible(region.id));
      v.world();
      if (v.artwork) { ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = 0.62; }
      if (on.powers || !v.artwork) for (const region of shown) {
        ctx.fillStyle = on.powers && world.colorOf(region.id) || LAND;
        ctx.fill(v.paths[region.id]);
      }
      ctx.globalCompositeOperation = 'source-over';
      if (!on.powers) return;
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = hatching(ctx, v.scale, v.dpr) ?? 'transparent';
      for (const region of shown) if (world.indirect(region.id)) ctx.fill(v.paths[region.id]);
    },
  };

  const borders = {
    draw(v) {
      const { ctx } = v, shown = v.regions.filter((region) => v.visible(region.id));
      v.world();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = INK;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 0.5 / v.scale;
      for (const region of shown) ctx.stroke(v.paths[region.id]);
      if (on.powers) {
        const outlines = v.boundaries.update((id) => world.owner(id) ?? id);
        ctx.globalAlpha = 0.85;
        ctx.lineWidth = (v.lod ? 1.3 : 0.8) / v.scale;
        for (const region of shown) for (const { path } of outlines.outline(region.id)) ctx.stroke(path);
      }
      ctx.globalAlpha = 1;
      for (const [colour, width] of [[PAPER, 5], ['#b3261e', 2.2]]) {
        ctx.strokeStyle = colour;
        ctx.lineWidth = width / v.scale;
        for (const id of selected) if (v.paths[id]) ctx.stroke(v.paths[id]);
      }
    },
  };

  const marks = {
    draw(v) {
      const { ctx, lod } = v, cities = citiesAt(lod);
      const inside = ([x, y], margin = 0) => x > -margin && y > -margin && x < v.width + margin && y < v.height + margin;
      v.screen();
      const dot = (x, y, r, inner) => {
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = inner; ctx.fill(); ctx.stroke();
      };
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1;
      // Places too small to see still need something to tap.
      if (lod) for (const region of map.regions) if (small(region.id)) {
        const at = v.toScreen(region.label);
        if (inside(at)) dot(...at, DOT, on.powers && world.colorOf(region.id) || LAND);
      }
      for (const city of cities) {
        const at = v.toScreen([city.x, city.y]);
        if (!inside(at)) continue;
        dot(...at, isCapital(city.id) ? 3 : 2, isCapital(city.id) ? PAPER : INK);
        if (isCapital(city.id)) { ctx.beginPath(); ctx.arc(...at, 1.2, 0, Math.PI * 2); ctx.fillStyle = INK; ctx.fill(); }
      }
      if (!on.names) return;

      const key = [v.scale.toFixed(4), world.revision, lod, on.powers, on.cities].join();
      if (key !== labelKey) {
        labelKey = key;
        const width = (text, size, kind) => {
          const css = cssFont(size, kind), id = css + text;
          if (!widths.has(id)) { ctx.font = css; widths.set(id, ctx.measureText(text).width); }
          return widths.get(id);
        };
        labels = placeNames({ world, regions: map.regions, boxes: v.boxes, cities, scale: v.scale, width, contains: render.regionContains,
          show: { powers: on.powers, regions: lod > 1 || !on.powers && lod > 0, cities: on.cities && lod > 0, small: lod > 1 } });
      }
      for (const { kind, lines, size, x, y, dx } of labels) {
        const [sx, sy] = v.toScreen([x, y]);
        if (!inside([sx, sy], 160)) continue;
        const { image, w, h } = picture(kind, lines, size, v.dpr);
        // Whole device pixels keep the text sharp.
        const snap = (n) => Math.round(n * v.dpr) / v.dpr;
        ctx.drawImage(image, snap(dx ? sx + dx - MARGIN : sx - w / 2), snap(sy - h / 2), w, h);
      }
    },
  };
  function picture(kind, lines, size, dpr) {
    const key = [kind, size, dpr, ...lines].join('|');
    if (!pictures.has(key)) {
      if (pictures.size > 600) pictures.clear();
      const image = env.document.createElement('canvas'), c = image.getContext('2d');
      c.font = cssFont(size, kind);
      const high = size * 1.15, wide = Math.max(...lines.map((line) => c.measureText(line).width));
      image.width = Math.ceil((wide + MARGIN * 2) * dpr);
      image.height = Math.ceil((high * lines.length + MARGIN * 2) * dpr);
      c.scale(dpr, dpr);
      c.font = cssFont(size, kind);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineJoin = 'round';
      c.lineWidth = kind === 'power' ? 3.5 : 2.5;
      c.strokeStyle = PAPER;
      c.fillStyle = kind === 'region' ? '#5a4d3f' : INK;
      lines.forEach((line, i) => {
        const at = [line, MARGIN + wide / 2, MARGIN + high * (i + 0.5)];
        c.globalAlpha = 0.8;
        c.strokeText(...at);
        c.globalAlpha = 1;
        c.fillText(...at);
      });
      pictures.set(key, { image, w: image.width / dpr, h: image.height / dpr });
    }
    return pictures.get(key);
  }

  // Layers are re-read on every redraw, so switching one off is a change to this list.
  const order = [];
  function arrange() {
    order.splice(0, order.length, ...(on.terrain ? ['artwork'] : []), fill, ...(on.water ? ['water'] : []), borders, marks, ...(draw ? [{ draw }] : []));
  }
  arrange();

  let ready = false, asked = 0;
  function pickAt(ids, { x, y }) {
    if (!ready) return; // the card does not hold the map yet
    const { scale, camera, lod } = base.getState();
    const near = (list, at, limit) => {
      let best = null, distance = limit;
      for (const item of list) {
        const [mx, my] = at(item), d = Math.hypot((mx - camera.x) * scale - x, (my - camera.y) * scale - y);
        if (d < distance) { best = item; distance = d; }
      }
      return best;
    };
    // map-render reports the card's own markers instead of the land below them.
    const hits = ids.filter((id) => !world.region(id));
    const under = () => map.regions.find((item) => render.regionContains(item, camera.x + x / scale, camera.y + y / scale))?.id;
    const land = ids.find((id) => world.region(id)) ?? (hits.length ? under() : null) ?? null;
    const dot = lod ? near(map.regions.filter((region) => small(region.id)), (region) => region.label, land ? NEAR_DOT : NEAR_DOT_AT_SEA) : null;
    const region = world.region(dot?.id ?? land);
    const city = near(citiesAt(lod), (item) => [item.x, item.y], 12);
    onPick(region, region && world.power(region.owner), { x, y, city: city && world.city(city.id), hits });
  }

  const inset = () => ({ top: 0, right: 0, bottom: 0, left: 0, ...insets?.() });
  const size = () => { const i = inset(); return { i, w: Math.max(1, canvas.offsetWidth - i.left - i.right), h: Math.max(1, canvas.offsetHeight - i.top - i.bottom) }; };
  const detail = render.createLOD(DETAIL);
  const idsOf = (target) => {
    if (Array.isArray(target)) return target;
    const held = world.power(target)?.regions;
    return held?.length ? held : [target]; // some regions share their power's ID
  };
  const base = render.createMap({
    canvas, layers: order, background: SEA, boundaries: true, insets: inset, zoomRange: [1, 40],
    data: { viewBox: map.viewBox, regions: map.regions, adjacency: map.land, reference: map.reference },
    // Always given, so a card can switch terrain or water on later.
    artwork: { descriptor: { key: 'terrain/terrain.json', sha256: TERRAIN_SHA256 }, layout: ARTWORK_LAYOUT },
    assetUrl: file,
    lod: (zoom, previous) => { const { w, h } = size(); return detail(zoom * Math.min(w / map.viewBox[2], h / map.viewBox[3]), previous); },
    initialView: view === 'fill' || view === 'all' ? 'all' : idsOf(view),
    onPick: onPick && pickAt, env,
  });
  // On a tall screen the whole world would be a thin strip, so fill the height instead.
  function fillView() {
    const { i, w, h } = size(), [x, y, vw, vh] = map.viewBox;
    if (w >= h) { base.fit('all'); return; }
    const scale = Math.max(w / vw, h / vh);
    base.setCamera({ x: x + vw * 0.53 - (i.left + w / 2) / scale, y: y + vh / 2 - (i.top + h / 2) / scale, w: canvas.offsetWidth / scale });
  }
  function openingView() {
    if (!filling || !(canvas.offsetWidth > 0 && canvas.offsetHeight > 0)) return;
    filling = false;
    fillView();
  }
  // Outlines are measured in slices; a fit before that ends would be lost.
  while (!base.getState().geometryReady) await new Promise((next) => env.setTimeout(next, 0));
  openingView();
  ready = true;

  return {
    region: world.region, power: world.power, city: world.city,
    regionIds: world.regionIds, powerIds: world.powerIds, neighbors: world.neighbors,
    owner: world.owner, changes: world.changes,
    setOwner(target, powerId) { world.setOwner(target, powerId); base.render(); },
    select(ids) { selected = ids == null ? [] : [].concat(ids); base.render(); },
    show(changes) { Object.assign(on, changes); arrange(); base.render(); },
    async setLanguage(tag) {
      const next = pickLanguage(tag), turn = ++asked, words = await load(`data/names.${next}.json`);
      if (turn !== asked) return; // a later call has taken over
      world.setNames(words, next);
      base.render();
    },
    fit(target = 'all') {
      filling = target === 'fill';
      if (filling) openingView(); else base.fit(target === 'all' ? 'all' : idsOf(target));
    },
    render: () => base.render(),
    map: base,
    destroy: () => base.destroy(),
  };
}
