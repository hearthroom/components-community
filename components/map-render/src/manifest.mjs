// Artwork manifest validation, tile selection and water unpacking.
// A manifest describes low-resolution global bases plus square tile pyramids
// over the map's world rectangle. The caller's layout fixes the base images and
// tile scales; nothing about a particular map is built in.

export const DEFAULT_LIMITS = Object.freeze({
  pixels: 1_800_000, // canvas backing-store budget
  tiles: 6, // resident detail tiles
  core: 512, // tile core in pixels, without gutter
  gutter: 2,
  initial: 1_500_000, // manifest + bases + water + one tile set, in bytes
  near: 1_000_000, // bytes of one resident tile set
  manifestBytes: 96 * 1024,
});

const hash = /^[a-f0-9]{64}$/;

export const equivalent = (a, b) => a === b || !!a && !!b && typeof a === 'object' &&
  typeof b === 'object' && Array.isArray(a) === Array.isArray(b) &&
  Object.keys(a).length === Object.keys(b).length &&
  Object.keys(a).every((key) => Object.hasOwn(b, key) && equivalent(a[key], b[key]));
export const isRect = (value) => Array.isArray(value) && value.length === 4 && value.every(Number.isFinite);
const overlapArea = ([x, y, w, h], [l, t, r, b]) =>
  Math.max(0, Math.min(x + w, r) - Math.max(x, l)) * Math.max(0, Math.min(y + h, b) - Math.max(y, t));
const withinBudget = (bytes) => Number.isSafeInteger(bytes) && bytes > 0;

// Asset keys are names in the card's asset manifest, resolved by assetUrl(key).
export const isAssetKey = (key) => typeof key === 'string' && key.length > 0 && key.length <= 256 &&
  !/[\u0000-\u001f\u007f]/.test(key);

// raw: parsed manifest JSON.
// map: { reference, viewBox }; reference is an opaque projection identity.
// layout: { bases: [{ kind, width, height }] coarse to fine, scales: [n, ...] ascending }.
export function validateManifest(raw, { map, layout, limits: partial, manifestBytes = 0 }) {
  const limits = { ...DEFAULT_LIMITS, ...partial };
  const { bases: baseLayout, scales } = layout || {};
  if (!Array.isArray(baseLayout) || !baseLayout.length || !Array.isArray(scales) || !scales.length) {
    throw Error('map artwork layout');
  }
  if (raw?.version !== 1 || typeof raw.revision !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(raw.revision) ||
      !equivalent(raw.reference, map.reference) || !equivalent(raw.bounds, map.viewBox) ||
      raw.tileCorePx !== limits.core || raw.gutterPx !== limits.gutter) {
    throw Error('map artwork projection');
  }
  const makeAsset = (entry) => {
    if (!withinBudget(entry?.bytes) || !hash.test(entry.sha256)) throw Error('map artwork digest');
    if (!isAssetKey(entry.key)) throw Error('map artwork key');
    return { ...entry };
  };
  if (!Array.isArray(raw.globalBases) || raw.globalBases.length !== baseLayout.length) throw Error('map artwork bases');
  const bases = baseLayout.map(({ kind, width, height }) => {
    const asset = makeAsset(raw.globalBases.find((item) => item?.kind === kind));
    if (!equivalent(asset.worldRect, raw.bounds) || asset.width !== width ||
        asset.height !== height || asset.decodedRGBABytes !== asset.width * asset.height * 4) {
      throw Error('map artwork base dimensions');
    }
    return asset;
  });
  const [originX, originY, worldWidth, worldHeight] = raw.bounds;
  if (!Array.isArray(raw.levels) || raw.levels.length !== scales.length) throw Error('map artwork levels');
  const levels = scales.map((scale) => {
    const level = raw.levels.find((entry) => entry?.scale === scale);
    const span = limits.core / scale, columns = Math.ceil(worldWidth / span), rows = Math.ceil(worldHeight / span);
    if (!equivalent(level?.gridSize, [columns, rows]) || !Array.isArray(level.tiles) ||
        level.tiles.length !== columns * rows) throw Error('map artwork grid');
    const seen = new Set(), size = limits.core + 2 * limits.gutter;
    const tiles = level.tiles.map((entry) => {
      const item = makeAsset(entry), { column, row, sourceRect, worldRect, width, height } = item;
      if (!Number.isInteger(column) || column < 0 || column >= columns ||
          !Number.isInteger(row) || row < 0 || row >= rows) throw Error('map artwork tile index');
      const key = column + '/' + row;
      const x = originX + column * span, y = originY + row * span;
      const w = Math.min(span, originX + worldWidth - x), h = Math.min(span, originY + worldHeight - y);
      if (seen.has(key) || width !== size || height !== size || item.decodedRGBABytes !== size * size * 4 ||
          !equivalent(sourceRect, [limits.gutter, limits.gutter, w * scale, h * scale]) ||
          !equivalent(worldRect, [x, y, w, h])) throw Error('map artwork tile dimensions');
      seen.add(key);
      return { ...item, scale, id: scale + '/' + key };
    });
    return { scale, tiles };
  });
  const hydro = raw.hydro ? makeAsset(raw.hydro) : null;
  const byKey = new Map();
  for (const entry of [...bases, ...(hydro ? [hydro] : []), ...levels.flatMap((level) => level.tiles)]) {
    const same = byKey.get(entry.key);
    if (same && (same.sha256 !== entry.sha256 || same.bytes !== entry.bytes ||
        same.width !== entry.width || same.height !== entry.height)) throw Error('map artwork key collision');
    byKey.set(entry.key, entry);
  }
  const maximumTiles = Math.max(...levels.map((level) => level.tiles.map((tile) => tile.bytes).sort((a, b) => b - a)
    .slice(0, limits.tiles).reduce((total, bytes) => total + bytes, 0)));
  const initialBytes = bases.reduce((sum, entry) => sum + entry.bytes, manifestBytes + (hydro?.bytes ?? 0) + maximumTiles);
  if (initialBytes > limits.initial || maximumTiles > limits.near) throw Error('map artwork capacity');
  return {
    revision: raw.revision, bounds: [...raw.bounds], bases, levels, hydro,
    clipBounds: isRect(hydro?.clipBounds) ? [...hydro.clipBounds] : null,
    // Device pixels per world unit at which the finest base is sharp.
    baseDensity: bases[bases.length - 1].width / worldWidth,
  };
}

// Pick at most limits.tiles tiles covering the visible world box at the
// device density. Falls back to coarser levels while a level does not fit.
export function selectTiles(manifest, bounds, density, partial) {
  const limits = { ...DEFAULT_LIMITS, ...partial };
  const none = { tiles: [], visible: 0, coverage: 0 };
  if (!bounds || density <= manifest.baseDensity) return none;
  const levels = manifest.levels;
  let target = -1;
  for (let i = 0; i < levels.length; i++) if (levels[i].scale <= density * 1.2) target = i;
  for (let i = Math.max(target, 0); i >= 0; i--) {
    const visible = levels[i].tiles.map((tile) => ({ tile, area: overlapArea(tile.worldRect, bounds) }))
      .filter((entry) => entry.area > 0).sort((a, b) => b.area - a.area);
    if (!visible.length) return none;
    const kept = visible.slice(0, limits.tiles);
    const coverage = kept.reduce((sum, entry) => sum + entry.area, 0) / visible.reduce((sum, entry) => sum + entry.area, 0);
    // On cell boundaries a few narrow strips can stay on the base image.
    // Keep the sharp central view when the resident tiles cover most of it.
    if (kept.length === visible.length || coverage >= 0.88 || i === 0) {
      const tiles = kept.map((entry) => entry.tile);
      if (tiles.reduce((sum, tile) => sum + tile.bytes, 0) <= limits.near) return { tiles, visible: visible.length, coverage };
    }
  }
  return none;
}

// Water JSON: { version: 1, reference, rivers: [feature], lakes: [feature] }
// feature: { rank: 0..7, major?: boolean, parts: [[[x, y, right, bottom], geometry]] }
// River geometry is one line; lake geometry is a list of closed rings.
export function unpackHydro(value, reference) {
  if (value?.version !== 1 || !equivalent(value.reference, reference) ||
      !Array.isArray(value.rivers) || !Array.isArray(value.lakes)) throw Error('map artwork water projection');
  let bytes = 0;
  const points = (line) => {
    const coordinates = new Float32Array(line.length * 2);
    line.forEach(([x, y], i) => { coordinates[i * 2] = x; coordinates[i * 2 + 1] = y; });
    bytes += coordinates.byteLength;
    return coordinates;
  };
  const parts = (water, closed) => water.flatMap((feature) => {
    if (!Number.isInteger(feature?.rank) || feature.rank < 0 || feature.rank > 7 || !Array.isArray(feature.parts)) return [];
    return feature.parts.map(([box, geometry]) => ({
      rank: feature.rank, major: !closed && feature.major === true,
      bounds: box, lines: (closed ? geometry : [geometry]).map(points),
    })).filter((part) => isRect(part.bounds));
  });
  return { rivers: parts(value.rivers, false), lakes: parts(value.lakes, true), bytes };
}

// Level of detail with hysteresis. steps: [{ enter, leave }] ascending zoom;
// a level is entered at `enter` and left below `leave`. Without a previous
// level the midpoint decides.
export function createLOD(steps = []) {
  return (z, previous) => {
    z = Math.round(z * 1e12) / 1e12;
    let level = 0;
    steps.forEach(({ enter, leave }, i) => {
      const limit = previous === undefined || previous === null ? (enter + leave) / 2 : i < previous ? leave : enter;
      if (z >= limit) level = i + 1;
    });
    return level;
  };
}

// The visible frame inside insets, the zoom relative to the whole-world fit,
// and the visible world box [left, top, right, bottom].
export function viewportFor(width, height, insets, viewBox, camera, scale, previous, lod) {
  const { left, top } = insets, right = width - insets.right, bottom = height - insets.bottom;
  const worldFit = Math.min((right - left) / viewBox[2], (bottom - top) / viewBox[3]);
  if (!(worldFit > 0) || !Number.isFinite(worldFit)) return null;
  const z = scale / worldFit;
  return {
    left, top, right, bottom, worldFit, z, lod: lod ? lod(z, previous) : 0,
    world: [camera.x + left / scale, camera.y + top / scale, camera.x + right / scale, camera.y + bottom / scale],
  };
}
