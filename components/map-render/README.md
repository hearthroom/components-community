# Interactive region map

This component (`community/map-render`) renders an interactive map of named areas (countries, provinces, districts, or rooms) on a `<canvas>`. Players can drag to pan, pinch or scroll to zoom, tap to pick an area, and hover on desktop for previews. Your card supplies the shapes and decides what each area means and what color it gets. The component handles camera movement, touch and mouse input, hit testing, and sliced rendering across frames so the page stays responsive.

Optionally, you can place verified painted artwork underneath (sharper tiles, rivers, and lakes load as the player zooms in), merge adjacent areas in the same faction into one outer border, and compute collision-free label placements.

**When to use it**: Best for strategy, conquest, travel, or territory cards where players explore and tap many regions, especially on phones. For tile grids or sprite worlds, use `official/engine-phaser` or `official/engine-three`. For a single static picture, a plain `<img>` is simpler.

![Interactive region map with faction colors, selected region outline, and labels rendered with community/map-render.](media/preview.webp)

*Interactive region map with faction colors, selected region outline, and labels rendered with `community/map-render`.*

## Install

```sh
hearthroom component add community/map-render --dir my-game
hearthroom media manifest my-game
```

This component has no dependency on `official/game-core` and works with any state management. After running the second command, give `dist/index.mjs` a short key (such as `map-render`) in your asset manifest.

## Minimal example

```js
const { createMap, regionLayer, createLOD } = await import(url('map-render'));

// Region data can also be loaded and verified with ensureResource().
const data = await (await fetch(url('regions'))).json();
// data = { viewBox: [0, 0, 1000, 600], regions: [{ id: 'north', path: 'M0,0L500,0L500,300L0,300Z' }, ...] }

const owner = { north: 'red' };                       // card state, e.g. from game-core
const colours = { red: '#c0392b', blue: '#2e86c1' };

const map = createMap({
  canvas: document.querySelector('#map'),
  data,
  lod: createLOD([{ enter: 2, leave: 1.6 }]),
  layers: [regionLayer({ fill: (r) => colours[owner[r.id]] ?? null, stroke: '#333' })],
  onPick: (ids) => { if (ids[0]) showRegionPanel(ids[0]); },
});
// later: owner.north = 'blue'; map.render();   on leave: map.destroy();
```

## API

### `createMap(options)`

Creates the canvas map, attaches pointer and wheel listeners, and builds geometry across frames. Throws `TypeError` if `canvas`, `data.viewBox`, or `data.regions` is missing.

| Parameter | Required | Default | Description |
|---|---|---|---|
| `canvas` | Yes | — | Target `<canvas>`; CSS size is measured automatically |
| `data` | Yes | — | `{ viewBox: [x,y,w,h], regions: [{ id, path, label? }], reference?, adjacency? }`; `adjacency` is only needed for `boundaries` |
| `assetUrl` | No | — | `(key, purpose) => string`; required when using `artwork` (otherwise `artwork` is ignored) |
| `artwork` | No | `null` | Raster underlay config `{ descriptor: { key, sha256 }, layout: { bases, scales }, limits?, water? }` |
| `layers` | No | `['artwork', 'water']` | Draw order using `'artwork'`, `'water'`, or custom `{ draw(view) }` layers; returning `false` continues next frame |
| `background` | No | `'#e7e2d6'` | Canvas background CSS color |
| `insets` | No | zero insets | `() => { top, right, bottom, left }` in CSS px covered by your UI |
| `lod` | No | level `0` | `(zoom, previous) => level`; pass the result of `createLOD()` |
| `zoomRange` | No | `[0.5, 30]` | Min and max zoom relative to whole-map fit |
| `fitPadding` | No | `1.35` | Margin multiplier used by `fit()` |
| `initialView` | No | `'all'` | `'all'` or an array of region IDs |
| `maxDpr` | No | `2` | Maximum device pixel ratio |
| `maxPixels` | No | 1.8M with artwork / unlimited | Canvas backing-store pixel budget |
| `boundaries` | No | `false` | Builds a merged-border index exposed on `view.boundaries` |
| `onPick` | No | — | `(ids, { x, y }) => void`, fired on single tap |
| `onHover` | No | — | `(ids, { x, y } \| null) => void`, mouse only after 300 ms; called with `([], null)` on leave |

### Returned object and layer `view`

| Member | Description |
|---|---|
| `setCamera(c)`, `getCamera()` | Set or read the current camera position and zoom |
| `fit(target)` | Fit `'all'` or a list of region IDs; manual calls stop automatic refits |
| `zoom(factor, x?, y?)` | Zoom the camera (`factor < 1` zooms in) |
| `resize(size?)` | Remeasure or set the canvas size |
| `pick(x, y)` | Return hit IDs at canvas coordinates `(x, y)` |
| `render()` | Schedule a redraw |
| `getState()` | Return camera, dimensions, DPR, LOD, geometry readiness, and artwork status |
| `destroy()` | Remove listeners and clean up resources |

Custom `draw(view)` layers receive `ctx`, `camera`, `scale`, `dpr`, `width`, `height`, `viewport`, `lod`, `frame`, `artwork` (boolean), `regions`, `paths`, `boxes`, `boundaries`, `visible(id)`, `toScreen([x, y])`, `world()`, `screen()`, `clipBounds()`, and `hit(id, x, y)` (registers a 22 CSS px marker target that takes priority over area hits).

### Helper exports and defaults

| Export | Description |
|---|---|
| `regionLayer(options)` | Returns a region fill/stroke layer; `fill(region, view)` returns a color or `null` to skip. Over artwork it blends with `multiply` at alpha `0.64`; pass `blend: null` for opaque fill |
| `createLOD(steps)` | Builds a zoom level function with hysteresis from ascending `{ enter, leave }` thresholds |
| `createLabelLayout(options)` | Computes inside-land or short-leader (up to 33 px) label placements; computation only, your layer draws the text |
| `createTextMeasure(ctx, font)` | Cached text measurer returning `(text, size)`; wrap as `(s) => m(name, s)` for `place()` |
| `createBoundaries(options)` | Drops shared inner edges so adjacent regions in one group draw as a single outline |
| `ensureResource(identity, options)`, `sameResource(a, b)` | Loads and verifies region JSON by asset key (identity + SHA-256, 1 MiB limit, deduplicates concurrent calls) |
| `createCoordinateTransform(metadata, { proj })` | Converts between lon/lat and map points using an injected projection engine |
| `ringsOf`, `pointInRing`, `regionContains`, `crossesBox` | Polygon and segment geometry helpers |
| `DEFAULT_WATER_STYLE`, `DEFAULT_LIMITS`, `DEFAULT_LABEL_THRESHOLD` | Frozen default presets for water styling, artwork budgets, and label thresholds |

## FAQ

**Can region paths use curves or arcs?**
No. Region paths only parse absolute `M` and `L` straight-line commands with comma-separated `x,y` pairs, closed with `Z`. Curves still paint via `Path2D`, but hit testing, labels, and borders will be inaccurate.

**Why is the map blank right after mounting?**
Geometry indexing and rendering run in ~6 ms slices so the page stays responsive. The map waits until all regions are indexed, fonts are ready, and the canvas has a non-zero size.

**Will a broken artwork asset crash the map?**
No. Hash mismatches, wrong dimensions, or HTTP errors never throw to your card. `getState().artwork.status` becomes `'unavailable'` and your vector regions still draw normally.

**What are the memory budgets for tiled artwork?**
Defaults cap resident tiles at 6 (512 px core + 2 px gutter), manifest size at 96 KiB, initial load at 1.5 MB, one tile set at 1 MB, and canvas pixels at 1.8M (lowering DPR automatically). Tiles fetch one at a time after the camera rests for 90 ms.

**Why does double-tapping to zoom also fire `onPick`?**
A double tap within 300 ms zooms in, but the first tap fires `onPick` immediately. Also, marker targets registered via `view.hit()` clear on every redraw and should be re-registered inside your layer's `draw(view)`.
