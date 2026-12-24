# World map of 1850

In about ten lines of code, you can put an 1850 world map into your card that players can drag, zoom, tap to pick regions and change owners on. It comes with 255 regions, 129 powers, 363 cities, terrain, rivers and lakes, and land and sea adjacency. Region, power and city names are included in five languages—Traditional Chinese, Simplified Chinese, English, Japanese and Korean—and switch automatically to match the player's language. It builds on `community/map-render` (Interactive map), which is installed along with it.

**When to use it**: Strategy games, historical stories, diplomacy or war simulations, and screens for choosing a starting country. It is not suited for modern settings, teaching or research that needs exact borders, or street-level maps; to draw your own map, use `community/map-render`. Turns, economy, AI and saving are up to your card.

On mobile, the first load is about 600 KB and draws in roughly 3 seconds in a simulated phone environment (4× slower CPU, 10 Mbps network). About 750 KB of river and lake data and finer terrain is downloaded only after the player zooms in. If the terrain files fail to load, regions, colors and names still show and can be tapped as normal. For authors: the component has about 250 files, so the first `hearthroom card push` can take several minutes. If it is interrupted, run it again and it uploads only what is left.

Place names follow common usage around 1850, and borders consistently follow 1850 effective control together with suzerainty and tributary relationships. This is a simplification for games: many borders only approximate where they lay at the time and some are plain straight cuts, it is not a study of borders, and it takes no position on present-day questions.

![The 1850 world map zoomed in on Western Europe, with Southern France selected](media/preview.en.webp)

*The 1850 world map zoomed in on Western Europe, with Southern France selected*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/world-map-1850 --dir my-game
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
hearthroom component add community/world-map-1850 --dir my-game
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
export async function start({ sdk, manifest, url, use }) {
  const { createWorldMap } = await use('world-map-1850');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<canvas style="display:block;width:100%;height:80vh;touch-action:none"></canvas><p style="margin:8px 12px">Tap a region</p>';
  const [canvas, note] = root.children;

  const map = await createWorldMap({
    canvas, manifest, url, use, sdk,
    onPick(region, power) {
      map.select(region?.id);
      note.textContent = region ? `${region.name} (${power?.name ?? 'Unclaimed'})` : 'Ocean';
    },
  });
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code. Pass `manifest`, `url` and `use` straight through to `createWorldMap` so it can load the map data and the interactive map component.

Be sure to give the `<canvas>` a width and height, and add `touch-action:none` so it can be dragged on phones.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** An 1850 world map. Tap any region to outline it and show its name and power below; tapping the ocean shows "Ocean". You can drag the map, and zoom with the scroll wheel or two fingers.

## API

### `createWorldMap(options)`

`createWorldMap(options)` is an `async` function. Call it with `await`; it returns the map object once ready.

| Option | Default | Description |
|---|---|---|
| `canvas` | Required | The `<canvas>` to draw on. |
| `manifest`, `url`, `use` | Required | Pass straight through from `start()`. |
| `sdk` | None | Used to follow the player's language. |
| `language` | Follows `sdk` or browser | Display language: `'zh-Hant'`, `'zh-Hans'`, `'en'`, `'ja'` or `'ko'`. Falls back to the browser language when neither `sdk` nor `language` is given. |
| `owners` | None | Starting ownership overrides, as `{ regionId: powerId }`. Also used to restore a save. |
| `powers` | None | Adds or overrides powers, as `{ id: { name, color, capital } }`. `name` can be a string or an object such as `{ 'zh-Hant': …, en: … }`. |
| `layers` | All on | Layers to turn off at startup, such as `{ cities: false }`. Available layers: `powers` (power colors), `terrain` (terrain), `water` (rivers and lakes), `cities` (cities) and `names` (labels). |
| `view` | `'fill'` | Where to look at first. `'fill'` fills the height on portrait screens and shows the whole map on landscape screens; you can also pass `'all'`, a power ID, a region ID or an array of region IDs. |
| `insets()` | None | How many pixels of each edge are covered by other interface. Return `{ top, right, bottom, left }`. |
| `font` | Serif font | Font for labels, written like CSS `font-family`. |
| `onPick(region, power, { x, y, city, hits })` | None | Called when the player taps the map. On sea, `region` and `power` are `null`; near a city, `city` is set. `hits` lists the IDs of your own markers under the finger, the ones `draw` registered with `view.hit(id, x, y)`. |
| `draw(view)` | None | Draws your own graphics on top, such as armies or routes. See "Your own layers" in Interactive map for how to use `view`. |
| `era` | None | Replaces the power data with another era, in the same format as `data/powers-1850.json`. |
| `mapRender` | None | Passes the interactive map module directly when not using `use`. |

| Member | Description |
|---|---|
| `region(id)` | Returns `{ id, name, owner, indirect, areaKm2, land, sea, cities }`. `indirect` indicates whether the region is hatched; `land` and `sea` are the IDs of neighboring regions by land and by sea. |
| `power(id)` | Returns `{ id, name, color, kind, relation, suzerain, capital, regions }`. `kind` is `'state'` or `'group'`; `relation` is `'dependency'`, `'tributary'` or `null`. |
| `city(id)` | Returns `{ id, name, region, rank, port }`. |
| `regionIds()`, `powerIds()` | Returns all region IDs or all power IDs. |
| `neighbors(regionId, { sea })` | Returns neighboring region IDs. Pass `{ sea: false }` for land neighbors only. |
| `owner(regionId)` | Returns the owning power ID, or `null` if unclaimed. |
| `setOwner(region, powerId)` | Changes ownership and redraws. `region` can be one ID, an array of IDs, or a map passed as `setOwner({ regionId: powerId })`; pass `null` as the power to leave it unclaimed. |
| `changes()` | Returns the regions whose owner differs from the start. Save this directly and pass it back in `owners` next time. |
| `select(regionId or array)` | Draws a selection outline. Call with no arguments to clear it. |
| `show({ names: false })` | Turns layers on or off. |
| `setLanguage('ja')` | Switches the display language (`async`). |
| `fit(target)` | Frames `'all'`, `'fill'`, a power, a region or a group of regions. For a power with overseas territories, those are framed as well. |
| `render()` | Redraws the map. Call it when data used by `draw` changes. |
| `map` | The underlying interactive map object, for features such as `zoom` and `getCamera`. |
| `destroy()` | Removes listeners. |

### Changing owners and saving

After changing territory ownership during play, call `changes()` to get the regions that differ from the starting setup. Save that object and pass it into `owners` the next time you create the map to restore progress.

```js
map.setOwner(['korea', 'ryukyu'], 'japan');

const saved = map.changes();

map.destroy();
const restored = await createWorldMap({
  canvas, manifest, url, use, sdk,
  owners: saved,
});
```

## Switching to another era

The built-in geography has no year attached. To make a different era, prepare a new power dataset and pass it through the `era` option, using the same format as `data/powers-1850.json`:

```json
{
  "version": 1,
  "year": 1900,
  "powers": [
    {
      "id": "example",
      "name": "Example Power",
      "color": "#4a7fc1",
      "kind": "state",
      "capital": "city-id",
      "relation": null,
      "suzerain": null
    }
  ],
  "owners": { "region-id": "example" },
  "dependencies": { "region-id": "suzerain-id" }
}
```

Every region must have an owner in `owners`; use `{}` when `dependencies` is empty. `capital`, `relation` and `suzerain` in `powers` are optional. Region and city names still use their 1850 names.

## Errors

| Situation | Cause and fix |
|---|---|
| `… is not in the card's asset list` | The asset list has not been refreshed. Run `hearthroom media manifest`. |
| `there is no region` / `no power` | Typo in an ID; none of the changes in that batch are applied. If it is a custom power, declare it in `powers` first. |
| `could not be downloaded` | A file failed to download and threw an error. You can try calling it again. |
| `pass use from start()…` | `createWorldMap` was called without passing `use`. |
| `map.map.getState().artwork.status` is `'unavailable'` | Terrain files failed to load. Regions, colors and names still show as normal. |
| The map is completely blank | The `<canvas>` has no height. |

## FAQ

**Why are some places hatched?**
A single hatching style is used worldwide for regions not directly ruled by one state: peoples and polities, dependencies, tributaries, and regions held through suzerainty. Dependencies use their suzerain's color, while tributaries use their own. When a region changes owner, its dependency hatching disappears.

**Why do some cities have no names?**
Zoom in and they appear. When the screen gets crowded, capitals are shown first.

**Can I change a power's color?**
Yes. Set the new color in `powers` when creating the map, for example `powers: { qing: { color: '#…' } }`.

**Where do I look up region and power IDs?**
Call `regionIds()` and `powerIds()` to inspect them, or look directly in `data/names.en.json` and `data/powers-1850.json` inside the component.

**Where does the map data come from?**
Physical geography uses public-domain data from Natural Earth, terrain uses NOAA ETOPO 2022 (CC0), and historical sources for cities are listed in `SOURCES.md`. The map must not be used for navigation, and no guarantee of accuracy is made.
