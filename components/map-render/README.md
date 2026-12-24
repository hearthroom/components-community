# Interactive map

Draws a map on a `<canvas>` that players can drag, zoom and tap to pick regions. You provide the shape and color of each region. For detailed terrain, you can also lay your own base artwork underneath.

It comes with no map data and does not write place names for you, but it has functions that work out where a name reads most clearly.

**When to use it**: Screens where players pick a region, such as faction maps, town maps and stage select maps. For a scene picture with only a few fixed buttons, ordinary web buttons are enough. For moving characters and collisions, use `official/engine-phaser`.

![A faction map drawn with map-render, with an outline around the selected region](media/cover.webp)

*A faction map drawn with map-render, with an outline around the selected region*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/map-render --dir my-game
hearthroom media manifest my-game
```

Then connect three files. You do this once per card, not once per component.

1. `rules.json`: if the card has none, use the whole file from the minimal example. If it has one, add the `game-launch` rule to `rules` and set `pageMode` to `sandbox`. If it was `classic`, check your existing styles afterwards.
2. `welcome.md`: add a line with `⟦hearthroom-game-launch⟧`. Players do not see it. Add it to each alternate opening too.
3. `assets/game/main.mjs`: your code, written like the minimal example. If the example also has files in `contexts/` or a tool for `card.json`, add those too.

When the files are in place, refresh the asset list and open the preview. Do this again whenever you add, change or remove a file under `assets/`:

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

The error `Cannot read properties of undefined (reading 'url')` means the asset list has not been refreshed. If the opening shows `⟦hearthroom-game-launch⟧`, first make sure `rules.json` has the `game-launch` rule, then refresh the asset list. Check an existing card with `hearthroom card check`; `game check` is only for cards made with `game init`.

New to the `hearthroom` command? See the [install guide](https://cli.hearthroom.club/guides/install/).

## Minimal example

These steps start from an empty folder and give you something running in the local preview. No credits are used.

**1. Create a card and install the component.**

```sh
hearthroom game init my-game --engine dom --language en
hearthroom component add community/map-render --dir my-game
```

**2. Replace the whole of `my-game/rules.json`.** This rule starts your code and only needs to be written once.

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "Launch game",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

**3. Create `my-game/assets/game/main.mjs` with this code.**

```js
export async function start({ sdk, use }) {
  const { createMap, regionLayer } = await use('map-render');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<canvas style="display:block;width:100%;height:60vh;touch-action:none"></canvas><p>Tap a region</p>';
  const [canvas, note] = root.children;

  const names = { north: 'Frostcrag Keep', west: 'Greenfield Plain', east: 'Goldsand Cape' };
  const colors = { north: '#4a7fc1', west: '#2f9d77', east: '#d9793a' };

  createMap({
    canvas,
    background: '#14233c',
    data: {
      viewBox: [0, 0, 200, 120],
      regions: [
        { id: 'north', path: 'M20,10L180,10L150,50L50,50Z' },
        { id: 'west', path: 'M50,50L100,50L100,110L20,110Z' },
        { id: 'east', path: 'M100,50L150,50L180,110L100,110Z' },
      ],
    },
    layers: [regionLayer({ fill: (region) => colors[region.id], stroke: '#fff', width: 1.5 })],
    onPick: (ids) => { note.textContent = names[ids[0]] ?? 'Tap a region'; },
  });
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code. `viewBox` is the extent of the whole map. `path` is the outline of a region, written as `Mx,yLx,y…Z`: separate coordinates with a comma and put `L` before every point, with no space between a letter and its number. When two neighboring regions use the same coordinates, their borders meet exactly.

Be sure to give the `<canvas>` a width and height, and add `touch-action:none` so it can be dragged on phones.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** Three regions in different colors. Tap one and its name appears below. You can drag the map, and zoom with the scroll wheel or two fingers.

## API

### `createMap(options)`

| Option | Default | Description |
|---|---|---|
| `canvas` | Required | The `<canvas>` to draw on. |
| `data` | Required | `{ viewBox: [x, y, width, height], regions: [{ id, path, label }] }`. `label` is the suggested position for the place name and is optional. |
| `layers` | Base artwork only | The layers to draw, from bottom to top. Use `regionLayer()` to color regions, or add `{ draw(view) }` to draw your own. |
| `onPick(ids, { x, y })` | None | The player taps the map. On empty space, `ids` is an empty array. |
| `onHover(ids, point)` | None | The mouse rests on a region. |
| `background` | `'#e7e2d6'` | The color outside the regions. |
| `initialView` | `'all'` | Where to look at first. You can give a set of region IDs. |
| `zoomRange` | `[0.5, 30]` | The zoom limits. At 1, the whole map just fits. |
| `fitPadding` | `1.35` | Margin when framing particular regions. |
| `insets()` | 0 | How much of each edge is covered by other interface. Return `{ top, right, bottom, left }`. |
| `lod(zoom, previous)` | Always 0 | Picks a level of detail from the zoom. Make it with `createLOD()`. |
| `boundaries` | `false` | Set to `true` to draw a shared outline around a group of regions. |
| `artwork`, `assetUrl` | None | Your own base artwork and tiles. |
| `maxDpr`, `maxPixels` | `2`, no limit (about 1.8 million pixels when there is a base image) | Limits the canvas resolution. Lower it if phones struggle. |

| Member | Description |
|---|---|
| `fit('all' or an array of region IDs)` | Moves the camera so that they are just in view. |
| `zoom(factor, x?, y?)` | Zooms. `zoom(0.5)` magnifies to twice the size, and `zoom(2)` shrinks to half. |
| `getCamera()`, `setCamera({ x, y, w })` | Reads or sets the camera position. |
| `pick(x, y)` | Which region is at this position. Returns an array of IDs. |
| `render()` | Redraws once. Call it yourself after colors change. |
| `resize({ width, height })` | Sets the size. Normally it follows the element size on its own. |
| `getState()`, `destroy()` | The current state; removes listeners. |

### `regionLayer(options)`

| Option | Default | Description |
|---|---|---|
| `fill(region, view)` | None | Returns the color of this region. Return nothing to leave it unpainted. |
| `stroke`, `width` | None, `0.55` | Outline color and thickness. |
| `blend` | Translucent overlay | How to mix with base artwork. `null` covers it completely. |

### Your own layers

`draw(view)` receives `ctx`, `camera`, `scale`, `width`, `height`, `lod`, `regions`, `paths`, `boundaries` and these functions:

| Function | Description |
|---|---|
| `view.toScreen([x, y])` | Converts map coordinates to a screen position. |
| `view.screen()`, `view.world()` | Switches between drawing in screen and map coordinates. |
| `view.visible(id)` | Whether this region is in view right now. |
| `view.hit(id, x, y)` | Registers a tappable marker with a radius of 22 pixels. |
| `view.boundaries.update(groupOf).outline(id)` | Gets the outline of a group of regions as a set of `{ path }`; draw each one with `ctx.stroke(path)`. Turn on `boundaries` first. |

### Other functions

| Function | Description |
|---|---|
| `createLOD([{ enter, leave }])` | Makes the `lod` option. |
| `createLabelLayout(options?)` | Works out where place names go: call `prepare()`, then `place()` for each group. When a name doesn’t fit, it tells you why. |
| `createTextMeasure(ctx, font)` | Measures text for the function above. `font` is a function, such as `(size) => size + 'px sans-serif'`. |
| `createBoundaries(options?)` | Computes shared outlines on their own. |
| `ringsOf`, `pointInRing`, `regionContains`, `crossesBox` | Geometry calculations. |
| `createCoordinateTransform(meta, { proj })` | Converts longitude and latitude to map coordinates. You supply `mproj`. |
| `ensureResource(identity, options)`, `sameResource(a, b)` | Downloads and verifies large map data. |

For base artwork there are also `createArtwork`, `validateManifest`, `selectTiles`, `unpackHydro`, `viewportFor`, and the defaults `DEFAULT_LIMITS`, `DEFAULT_LABEL_THRESHOLD` and `DEFAULT_WATER_STYLE`.

## Errors

| Situation | Cause and fix |
|---|---|
| `createMap: canvas and data { viewBox, regions } are required` | The canvas, extent or regions are missing. Check that the `<canvas>` is already on the page. |
| A region does not appear | The coordinates in `path` are separated by spaces instead of commas, or no layer colors it. |
| You can see it but can’t tap it | `path` leaves out `L`, has a space after a letter, or uses `H`, `V` or lowercase letters. Write `Lx,y` for every point. |
| `getState().artwork.status` is `'unavailable'` | The artwork manifest or the first base image failed to load. Regions still show and can be tapped. |
| `ensureResource` throws `MAP_MISMATCH`, `MAP_NETWORK` or `MAP_STALE` | The content does not match what was registered; the download failed; it was no longer needed by the time it loaded. |

Errors inside `draw` and `fill` are passed straight out, and that drawing pass is left unfinished.

## Limits and FAQ

**Can I use curves?**
No, only straight lines. Turn curves into polylines with more points in your drawing software first.

**Why isn’t the map re-framed when a phone is turned sideways?**
It frames automatically only the first time, then keeps the position the player is looking at. To show the whole map again, call `fit('all')` when the orientation changes.

**I passed `layers` and the base artwork disappeared.**
`layers` replaces the default entirely. To keep the artwork, write `['artwork', 'water', regionLayer(…)]`.

**Is there a size limit on base artwork?**
At most 6 tiles are used at a time, and the manifest, base images, water file and tiles together must stay within 1.5 MB, with the tile set at most 1 MB. Beyond that, the artwork is not shown.

**What should I do when leaving?**
Call `destroy()`.
