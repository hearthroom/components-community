// Raster artwork under the vector map: verified download, decode, a small
// resident tile cache and painting. One request runs at a time; a newer tile
// plan cancels an obsolete tile request and closes late decodes.
import { DEFAULT_LIMITS, validateManifest, selectTiles, unpackHydro } from './manifest.mjs';

const hex = /^[a-f0-9]{64}$/;

export const DEFAULT_WATER_STYLE = Object.freeze({
  lake: '#9cb3b8',
  // Rivers up to maxRank, drawn in this order; width in CSS px per LOD (1, 2, ...).
  rivers: [
    { maxRank: 4, stroke: '#5d7a83', width: [0.95, 0.95] },
    { maxRank: 7, stroke: '#7b9095', width: [0.55, 0.55] },
  ],
  // Highest rank shown at each LOD; LOD 0 never shows water.
  lodRank: [-1, 4, 7],
  // Draw rivers marked major with the first group at every LOD.
  promoteMajor: false,
});

// descriptor: { key, sha256 } of the manifest asset.
// assetUrl(key, purpose): URL from the card asset API.
// map: { reference, viewBox }. layout: see validateManifest.
// env: { fetch, crypto, createImageBitmap, setTimeout, clearTimeout } (defaults to globalThis).
export function createArtwork({ map, descriptor, assetUrl, layout, limits: partial, water = DEFAULT_WATER_STYLE,
  onChange = () => {}, env = globalThis, settleDelay = 90 }) {
  const limits = { ...DEFAULT_LIMITS, ...partial };
  let disposed = false, manifest = null, base = null, hydro = null, active = null, timer = null, world = null;
  let requested = { tiles: [], visible: 0, coverage: 0 }, lod = 0, density = 1, status = 'loading', manifestStarted = false;
  let epoch = 0, paintedEpoch = -1, paintedTiles = [], paintedBase = null, paintedWater = 0;
  let lastError = null, errorReason = null, failedAssets = 0;
  let downloadedBytes = 0, decoding = false, inFlightDecodeBytes = 0, canvasPixels = 0, peakEstimateBytes = 0;
  let startedRequests = 0, cancelledRequests = 0, lateDecodesClosed = 0;
  const resident = new Map(), failed = new Set();
  const signalChanged = () => { if (!disposed) onChange(); };
  const current = (job) => !disposed && active === job && !job.controller.signal.aborted;
  const abortError = () => Object.assign(new Error('Obsolete map artwork'), { name: 'AbortError' });
  const bitmapBytes = () => (base?.asset.decodedRGBABytes ?? 0) +
    [...resident.values()].reduce((sum, item) => sum + item.asset.decodedRGBABytes, 0);
  const estimatedBytes = () => 2 * (bitmapBytes() + inFlightDecodeBytes + canvasPixels * 4) + 4 * 1024 * 1024;
  const account = () => { peakEstimateBytes = Math.max(peakEstimateBytes, estimatedBytes()); };

  if (typeof assetUrl !== 'function' || typeof descriptor?.key !== 'string' || !hex.test(descriptor?.sha256)) {
    status = 'unavailable';
    lastError = 'descriptor';
    errorReason = 'map artwork descriptor';
  }

  async function download(job, key, maxBytes, expected, exact = false) {
    startedRequests++;
    const response = await env.fetch(assetUrl(key, 'fetch'), { credentials: 'omit', redirect: 'error', signal: job.controller.signal });
    if (!response.ok) {
      await response.body?.cancel();
      throw Error('map artwork HTTP ' + response.status);
    }
    if (Number(response.headers?.get('content-length')) > maxBytes) {
      await response.body?.cancel();
      throw Error('map artwork byte count');
    }
    const reader = response.body.getReader();
    let total = 0;
    const chunks = [];
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (!current(job)) throw abortError();
        if (done) break;
        total += value.byteLength;
        downloadedBytes += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw Error('map artwork byte count');
        }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    if (!current(job)) throw abortError();
    if (exact && total !== maxBytes) throw Error('map artwork byte count');
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const sum = await env.crypto.subtle.digest('SHA-256', bytes);
    if (!current(job)) throw abortError();
    const actual = Array.from(new Uint8Array(sum), (value) => value.toString(16).padStart(2, '0')).join('');
    if (actual !== expected) throw Error('map artwork hash');
    return bytes;
  }
  const json = (buffer) => JSON.parse(new TextDecoder().decode(buffer));

  function start(kind, asset, run) {
    const job = { kind, asset, controller: new AbortController() };
    active = job;
    run(job).catch((error) => {
      if (!current(job)) return;
      lastError = kind;
      errorReason = error?.message?.startsWith('map artwork ') ? error.message : 'map artwork unavailable';
      failedAssets++;
      if (kind === 'manifest' || kind === 'base' && !base) status = 'unavailable';
      if (asset) failed.add(asset.key);
    }).finally(() => {
      if (active === job) active = null;
      if (disposed) return;
      epoch++;
      signalChanged();
      pump();
    });
  }

  function keepCurrent(job, image) {
    if (current(job)) return;
    image.close?.();
    lateDecodesClosed++;
    throw abortError();
  }

  async function bitmap(job, asset) {
    const buffer = await download(job, asset.key, asset.bytes, asset.sha256, true);
    if (!current(job)) throw abortError();
    decoding = true;
    inFlightDecodeBytes = asset.decodedRGBABytes;
    account();
    try {
      const image = await env.createImageBitmap(new Blob([buffer]));
      keepCurrent(job, image);
      if (image.width !== asset.width || image.height !== asset.height) {
        image.close?.();
        throw Error('map artwork image dimensions');
      }
      return image;
    } finally {
      decoding = false;
      inFlightDecodeBytes = 0;
    }
  }

  function pump() {
    if (disposed || active || status === 'unavailable') return;
    if (!manifest) {
      if (!manifestStarted) {
        manifestStarted = true;
        start('manifest', null, async (job) => {
          const bytes = await download(job, descriptor.key, limits.manifestBytes, descriptor.sha256);
          if (!current(job)) throw abortError();
          manifest = validateManifest(json(bytes), { map, layout, limits, manifestBytes: bytes.byteLength });
          status = 'ready';
          refreshPlan();
        });
      }
      return;
    }
    // Coarsest base first for a fast first paint, then the finest.
    const desiredBase = !base ? manifest.bases[0] : manifest.bases[manifest.bases.length - 1];
    if (base?.asset !== desiredBase && !failed.has(desiredBase.key)) {
      start('base', desiredBase, async (job) => {
        const image = await bitmap(job, desiredBase);
        keepCurrent(job, image);
        base?.image.close?.();
        base = { image, asset: desiredBase };
        account();
      });
      return;
    }
    if (timer !== null) return;
    const wanted = requested.tiles.find((tile) => !resident.has(tile.key) && !failed.has(tile.key));
    if (wanted) {
      start('tile', wanted, async (job) => {
        const image = await bitmap(job, wanted);
        keepCurrent(job, image);
        resident.set(wanted.key, { image, asset: wanted });
        account();
      });
      return;
    }
    if (lod > 0 && manifest.hydro && !hydro && !failed.has(manifest.hydro.key)) {
      const asset = manifest.hydro;
      start('hydro', asset, async (job) => {
        const bytes = await download(job, asset.key, asset.bytes, asset.sha256, true);
        if (!current(job)) throw abortError();
        hydro = unpackHydro(json(bytes), map.reference);
      });
    }
  }

  function cancelActive() {
    if (active && !active.controller.signal.aborted) {
      active.controller.abort();
      cancelledRequests++;
    }
  }

  function refreshPlan() {
    if (!manifest) return;
    const next = selectTiles(manifest, world, density, limits);
    const nextKeys = new Set(next.tiles.map((tile) => tile.key));
    const nextIds = new Set(next.tiles.map((tile) => tile.id));
    const same = next.tiles.length === requested.tiles.length && requested.tiles.every((tile) => nextIds.has(tile.id));
    requested = next;
    if (same) return;
    epoch++;
    for (const [key, { image }] of resident) if (!nextKeys.has(key)) {
      image.close?.();
      resident.delete(key);
    }
    for (const key of failed) if (key !== manifest.hydro?.key &&
        !manifest.bases.some((item) => item.key === key) && !nextKeys.has(key)) failed.delete(key);
    if (active?.kind === 'tile' && !nextKeys.has(active.asset.key)) cancelActive();
    if (timer !== null) env.clearTimeout(timer);
    // Wait for the camera to settle before fetching tiles.
    timer = next.tiles.length ? env.setTimeout(() => { timer = null; pump(); }, settleDelay) : null;
  }

  // view: viewport from viewportFor (world box and lod). nextDensity: device px per world unit.
  function update(view, nextDensity, pixels) {
    world = view?.world ?? null;
    lod = view?.lod ?? 0;
    if (lod === 0 && active?.kind === 'hydro') cancelActive();
    density = nextDensity;
    canvasPixels = pixels;
    account();
    refreshPlan();
    pump();
  }

  // ctx must already carry the world transform.
  function paint(ctx) {
    paintedEpoch = epoch;
    paintedBase = base?.asset.kind ?? null;
    paintedTiles = [];
    paintedWater = 0;
    if (!base) return false;
    ctx.drawImage(base.image, ...base.asset.worldRect);
    for (const tile of requested.tiles) {
      const item = resident.get(tile.key);
      if (!item) continue;
      const [x, y, w, h] = tile.worldRect, gutter = limits.gutter / tile.scale;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.drawImage(item.image, x - gutter, y - gutter, tile.width / tile.scale, tile.height / tile.scale);
      ctx.restore();
      paintedTiles.push(tile);
    }
    return true;
  }

  function paintWater(ctx, scale) {
    if (!hydro || !base || !world || lod === 0) return;
    const rank = water.lodRank[Math.min(lod, water.lodRank.length - 1)];
    const visible = ([x, y, r, b]) => x < world[2] && r > world[0] && y < world[3] && b > world[1];
    const trace = ({ lines }, closed) => {
      for (const line of lines) {
        ctx.moveTo(line[0], line[1]);
        for (let i = 2; i < line.length; i += 2) ctx.lineTo(line[i], line[i + 1]);
        if (closed) ctx.closePath();
      }
    };
    const groupOf = (item) => water.promoteMajor && item.major ? 0
      : water.rivers.findIndex((group) => item.rank <= group.maxRank);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.fillStyle = water.lake;
    for (const item of hydro.lakes) if (item.rank <= rank && visible(item.bounds)) {
      ctx.beginPath(); trace(item, true); ctx.fill('evenodd'); paintedWater++;
    }
    water.rivers.forEach((group, index) => {
      if (group.maxRank > rank) return;
      ctx.beginPath();
      for (const item of hydro.rivers) if (groupOf(item) === index && visible(item.bounds)) {
        trace(item, false);
        paintedWater++;
      }
      ctx.strokeStyle = group.stroke;
      ctx.lineWidth = group.width[Math.min(lod, group.width.length) - 1] / scale;
      ctx.stroke();
    });
    ctx.restore();
  }

  function getState() {
    const pending = timer !== null || !!active;
    return {
      status, revision: manifest?.revision ?? null, base: paintedBase, tileScale: paintedTiles[0]?.scale ?? null,
      visibleTiles: requested.visible, selectedTiles: requested.tiles.length, drawnTiles: paintedTiles.length,
      selectedCoverage: requested.coverage, paintedTileIds: paintedTiles.map((tile) => tile.id),
      settled: !pending && paintedEpoch === epoch && (status === 'ready' || status === 'unavailable'),
      cacheTiles: resident.size, decoding, inFlightDecodeBytes, bitmapBytes: bitmapBytes(), canvasPixels,
      downloadedBytes, waterBytes: hydro?.bytes ?? 0, drawnWater: paintedWater,
      peakEstimateBytes, startedRequests, cancelledRequests, lateDecodesClosed, lastError, errorReason, failedAssets,
    };
  }

  function dispose() {
    disposed = true;
    if (timer !== null) env.clearTimeout(timer);
    timer = null;
    active?.controller.abort();
    base?.image.close?.();
    for (const { image } of resident.values()) image.close?.();
    resident.clear();
    base = hydro = manifest = null;
    requested = { tiles: [], visible: 0, coverage: 0 };
    paintedTiles = [];
    paintedBase = null;
    paintedWater = 0;
    status = 'disposed';
  }

  return { update, paint, paintWater, getState, clipBounds: () => manifest?.clipBounds ? [...manifest.clipBounds] : null, dispose };
}
