# Visual novel kit

The building blocks of a visual novel: fades and black screens between scenes, character sprites that blink and talk, music changes, gallery unlocks, and saving and rewinding. Each one works on its own.

It decides when to change which picture, and your card puts it on screen. You supply the backgrounds, the dialogue box, the save screen, the pictures and the music.

**When to use it**: Story cards with scenes, sprites or a gallery. To turn AI replies into a line-by-line dialogue box, pair it with `community/beat-pager`. If you only want to put a picture in an ordinary chat, you don’t need it.

![A visual novel screen switching scenes with adv-kit, with a background, a character sprite and dialogue](media/cover.webp)

*A visual novel screen switching scenes with adv-kit, with a background, a character sprite and dialogue*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/adv-kit --dir my-game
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
hearthroom component add community/adv-kit --dir my-game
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
  const { createSceneTable, createSceneDirector } = await use('adv-kit');

  sdk.stage.open('full');
  const root = document.createElement('div');
  root.style.cssText = 'position:relative;height:100dvh;color:#fff;transition:background-color .6s';
  sdk.stage.el().append(root);
  root.innerHTML = '<p id="line" style="padding:24px;font-size:20px"></p>'
    + '<strong id="caption" style="position:absolute;left:24px;bottom:96px;z-index:2;font-size:28px"></strong>'
    + '<div id="black" style="position:absolute;inset:0;background:#000;opacity:0;pointer-events:none"></div>'
    + '<button id="next" style="position:absolute;left:24px;bottom:24px;z-index:3;min-height:44px">Next scene</button>';
  const [line, caption, black, next] = ['line', 'caption', 'black', 'next'].map((id) => root.querySelector('#' + id));

  const director = createSceneDirector({
    table: createSceneTable({
      places: ['cafe', 'park'],
      backgrounds: { 'cafe@day': '#b5793c', 'cafe@night': '#3b2a55', park: '#2f6b40' },
    }),
    paint: (color) => { root.style.backgroundColor = color; },
    veil: (on, ms) => { black.style.transition = `opacity ${ms}ms`; black.style.opacity = on ? 1 : 0; },
    card: (text) => { caption.textContent = text || ''; },
    later: (fn, ms) => setTimeout(fn, ms),
    cancelLater: (id) => clearTimeout(id),
  });

  const pages = [
    { key: 'cafe', place: 'Café', time: '14:00', text: 'Afternoon at the café. Only a few customers.' },
    { key: 'cafe', place: 'Café', time: '20:00', text: 'The same café, now after dark.' },
    { key: 'park', place: 'Park', time: '21:00', text: 'You walk to the park.' },
  ];
  let i = 0;
  const show = () => {
    const page = pages[i++ % pages.length];
    director.step(
      { pre: [{ t: 'head', head: { day: 1, place: page.place, time: page.time } }, { t: 'scene', key: page.key }] },
      () => { line.textContent = page.text; },
    );
  };
  next.onclick = show;
  show();
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code. `paint`, `veil` and `card` are three functions you provide: change the background, cover the screen with black, and show the place name. Colors stand in for background pictures here. To use pictures, change the values in `backgrounds` to image URLs, then set the background image in `paint`.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** A brown background and the first line. Press “Next scene” and the background of the same café fades to purple. Press it again and the screen goes black, shows “Park”, then lights up green.

## API

### Scenes

| Function | Description |
|---|---|
| `createSceneTable({ places, backgrounds, … })` | Registers your places and backgrounds. Name each background in `backgrounds` as `place` or `place@time`, where the time is `dawn`, `day`, `dusk` or `night`. Write `places` in lowercase letters. |
| `createSceneDirector({ table, paint, veil, card, later, cancelLater, … })` | Decides how to change scenes. The first six are required. |

Optional for `createSceneTable`: `specials` (special scenes), `timeWords` (recognizes time words such as “evening”, for example `[['dusk', /evening/i]]`) and `skipOf` (tells which line means a time skip).

Optional for `createSceneDirector`: `load(file)` preloads pictures, `cardText(plan)` decides what the title card says, `reduced()` and `fast()` shorten transitions when they return `true`, and `fallbackFile` is the substitute picture when even the first background is missing.

Methods of the object `createSceneDirector` returns: `step({ pre, b }, body)` moves to the next line and calls `body` when it is time to show the text; `snap()` finishes a transition at once; also `reset()`, `state()`, `detail()` and `dispose()`.

| What changed | Transition |
|---|---|
| Same place, different time or background | Direct crossfade, 0.6 s |
| New place | Fade through black, about 1.3 s, with the place name |
| A later day, or a time skip | Fade through black, about 2.6 s |

### Cover transitions

| Function | Description |
|---|---|
| `createCoverTransition({ root, label, … })` | Covers the whole screen and swaps the content while it is covered. `label` is a function that returns the text of the Skip button. Play it with `run(kind, commitAction)`. When `kind` is `'fade'` or `'none'`, no animation plays. |
| `transitionCss(config?)` | Returns the CSS for the cover. Put it in a `<style>` yourself. |

### Sprites, music and gallery

| Function | Description |
|---|---|
| `createSpriteDiff({ layers })` | Layers blink and open-mouth pictures over a sprite. Attach them with `bind(el, img, key)`; `talk(el, true)` starts talking and `talk(el, false)` stops. |
| `createMusicBinding({ scenes, fallback, … })` | Maps scene keys to music. Connect your player with `connect(load)`; the player needs `unlock()` and `music(scene, mix)`. |
| `createGallery(store, allowedEntries, { key })` | Records which pictures are unlocked. `sdk.save` works as `store` as it is; `allowedEntries` is `[{ id, actor }]`. |
| `createSwitch({ has, load, commit, clear })` | Changes sprites or outfits. After several quick changes, the last choice wins. |

### Saving and rewinding

| Function | Description |
|---|---|
| `createRewindHost({ on, isAllowed, archive })` | Keeps track of the current conversation and line, for the gallery and saves. |
| `createViewSync({ read, producer, getContext })` | Hands what is on screen to `createRewindHost`. |
| `startIdentitySeed({ archive, producer, host })` | Fills in the current conversation ID when the page opens. |
| `createArchiveSession(host, { isActive })` | Operations on platform saves: `list()`, `prepare(operation, target)`, `confirm(ticket)`. |
| `createHistoryReader({ history, reduce })` | Reads the whole conversation history and works out the current progress. |
| `createSlotMeta(store, { key })` | Descriptions for save slots: date, place, last line. |
| `createShardStore({ save, prefix, hash, runOf, turnOf })` | Spreads each turn’s state across `sdk.save`. |
| `createReadPosition({ store, hash })` | Remembers how many lines have been read. |
| `logRows(list, parse, { decodeUser })`, `latestOf(list, parse)` | Builds a backlog list; finds the last line. |
| `onLeave(document, window, fn)` | Calls `fn` when the player leaves the page, possibly twice in a row. |

Also exported: `clockHour(text)` (reads the hour from `20:00`) and `DURATIONS` (the default transition times).

### Letting the gallery record pictures the player has seen

A picture is recorded only if you register it in this order:

1. `createRewindHost` makes `host` and `producer`; then call `startIdentitySeed`.
2. `host.on('performed', (event) => gallery.recordPerformed(event, host.getContext()))`.
3. When you show a line, call `await captureBeat()` from `createViewSync` to get `beat`.
4. Call `producer.watch(beat, { image, actor, itemId, isVisible })` first, then set the picture’s `src`. The other way round, nothing is recorded.

## Errors

When a required item is missing, the create function throws a `TypeError`:

| Message | Cause and fix |
|---|---|
| `scene table` | `createSceneTable` is missing `places` or `backgrounds`. |
| `scene director ports` | One of the six required items of `createSceneDirector` is missing. |
| `transition ports`, `transition:kind`, `transition:commit` | The cover transition is missing `root` or `label`, or `run()` got wrong arguments. |
| `gallery permission entry` | A gallery ID must start with a lowercase letter and contain only lowercase letters, digits and hyphens. |
| `rewind host ports`, `view sync ports`, `archive session ports` and so on | That function did not get all of its required items. |

Save operations don’t throw. They return `{ status, code }`:

| `code` | What to do |
|---|---|
| `LIMIT_REACHED` | The platform’s save slots are full. Ask the player to delete one. |
| `BUSY` | A reply is still being generated, or the last action has not finished. Press again in a moment. |
| `RATE_LIMITED` | Too many actions. Try again later. |
| `INVALID_TARGET` | Call `list()` before you open, rename or delete. |

## Limits and FAQ

**The screen stays black after changing places. Why?**
Write `cancelLater` as `(id) => clearTimeout(id)`. You can’t pass `clearTimeout` itself, because the browser refuses to run it that way.

**A place has a day picture and a night picture. Why does it always show the same one?**
A background without a time (such as `cafe`) takes priority. Register only `cafe@day` and `cafe@night`.

**What happens when a background picture is missing?**
The current background stays. `fallbackFile` is used only when the very first one is missing.

**If the player turns on reduced motion, do transitions get shorter?**
You have to pass `reduced: () => matchMedia('(prefers-reduced-motion: reduce)').matches` yourself. The cover transition, `createCoverTransition`, handles it on its own.

**How many save keys does `createShardStore` use?**
6 by default. A card has at most 10, and other components need some too, so plan ahead.

**What should I do when leaving?**
Call `dispose()` on every object that has it. For `createShardStore` and `createReadPosition`, call `flush()` before leaving.
