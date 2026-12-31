# Game top bar

A top bar for full-page games: game name, current phase, settings, sound, and a “Components” button that lists the components the card uses. It can also show control tips and phase banners.

It shows no score or health and plays no sound. When the sound button is pressed, it tells your code to mute.

**When to use it**: Full-page games that want a consistent top bar. For title, pause and result screens, use `community/game-flow-shell`.

![A game top bar shown with game-hud-kit, with the component list open](media/cover.webp)

*A game top bar shown with game-hud-kit, with the component list open*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/game-hud-kit --dir my-game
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
hearthroom component add community/game-hud-kit --dir my-game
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
  const { createGameHud } = await use('game-hud-kit');

  sdk.stage.open('full');
  const root = document.createElement('div');
  root.style.height = '100dvh';
  sdk.stage.el().append(root);

  const hud = createGameHud({
    container: root,
    sdk,
    title: 'Starport Flight Range',
    audio: { muted: false, onToggle: (muted) => console.log(muted) },
    components: [
      { id: 'community/game-hud-kit', name: 'Game top bar', role: 'This top bar and the component list.' },
    ],
  });
  hud.setPhase('Wave 1');
  hud.showTip('Try “Components” at the top right', { autoHideMs: 0 });
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** The top bar shows the game name and “Wave 1”, with a tip below it. “Components” opens the list, where you can copy the install command for each entry.

## API

### `createGameHud(options)`

| Option | Default | Description |
|---|---|---|
| `container` | Required | The bar sits at its top and the component list covers it, so it needs a height. |
| `title` | Empty | Game name. |
| `components` | `[]` | Your own component list: `{ id, name, role }`. Write each `id` in full, such as `community/game-hud-kit`. |
| `barrier` | None | The object made by `createBarrier()` from `community/game-barrier`. The back button appears only when you pass it. |
| `field` | Same as `container` | The element that tips and banners appear in. |
| `settingsAction` | None | `{ onClick, label }`. The settings button appears only when you pass it. |
| `audio` | None | `{ muted, onToggle(muted) }`. The sound button appears only when you pass it. |
| `drawerToggle` | None | A switch at the top of the list: `{ label, checked, onChange }`. |
| `header`, `buttons` | All shown | Set `header` to `false` to hide the whole bar, or use `{ sound: false }` to hide one button. |
| `icons` | Built in | Replace icons with SVG text or an element. |
| `sdk`, `locale`, `copy` | The player’s language | Interface language and text. English if neither `sdk` nor `locale` is given. |

| Member | Description |
|---|---|
| `setTitle(text)`, `setPhase(text)` | Change the name or phase. An empty phase is hidden. |
| `setMuted(on)` | Updates how the sound button looks. |
| `showTip(text, { autoHideMs, dismissOnAction, inline, host })` | Shows a tip, one at a time, up to two lines. It closes after 5 seconds by default; 0 keeps it open. |
| `hideTip()`, `playerActed()` | Close the tip. Call `playerActed()` when the player does something and the tip closes itself. |
| `showBanner(text, subtitle?, ms?)` | Shows a banner, for 1.2 seconds by default. |
| `openComponentsDrawer()`, `closeComponentsDrawer()`, `drawerOpen` | Open or close the list, and check whether it is open. |
| `statusSlot` | A space below the bar for your own status line, such as `community/game-turn-ux`. |
| `destroy()` | Removes it. |

It also exports `guardPointerClick`, `placeCallout`, `installCommand(id)`, `componentUrl(id, options)`, `guideUrl(options)`, `drawerItems`, `copyText`, `siteOf`, `headerButtons`, `iconSource` and `hudLocale`, plus `HUD_TEXT`, `HUD_BUTTONS` and `HUD_CSS_VARS` (color variables you can change, such as `--hr-hud-bg`).

### `guardPointerClick(root, surface?, signal?)`

Prevents a single tap or click from activating two controls when pressing button A mounts a new dialog or button B at the same coordinates. Keyboard, screen-reader and programmatic activations (`detail === 0`) always fire normally.

It works in two modes:

- **One argument — `guardPointerClick(root)` or `guardPointerClick(root, signal)`**: Safe default for pages with ordinary `click` buttons. Touch and mouse clicks on ordinary buttons still fire as usual; only a trailing `click` (`detail > 0`) whose target switched from pressed control A to a newly mounted control B is blocked.
- **Explicit `surface` — `guardPointerClick(root, surface, signal?)`**: For areas whose controls already commit on `pointerup`. Suppresses the trailing synthesized `click` (`detail > 0`) after any primary-button `pointerup` inside `surface`, while clicks outside `surface` are unaffected.

To import only this helper without loading the top bar or HUD styles:

```js
const { guardPointerClick } = await use('game-hud-kit', 'dist/guard-pointer-click.mjs');
// Safe default: keeps ordinary click buttons working, blocks A -> B ghost clicks
const dispose = guardPointerClick(stageRoot, abortController.signal);
// Or pass an explicit pointerup surface:
// const dispose = guardPointerClick(stageRoot, hudLayer, abortController.signal);
```

| Parameter | Default | Description |
|---|---|---|
| `root` | Required | Ancestor element that listens for `pointerdown`, `pointercancel` and `click` in capture phase. |
| `surface` | Omitted (target-switch mode) | Optional element whose buttons commit on `pointerup`, or an `AbortSignal` when omitting `surface`. |
| `signal` | None | Optional `AbortSignal` to remove listeners automatically. |

Returns an idempotent `dispose()` function that removes all listeners.

### `createAndroidFullscreen(options?)`

Automatically activates the host’s own fullscreen button (`[data-lt="fullscreen"]`) on the player’s first tap on Android phones and tablets (including Android tablets requesting Desktop site), so platform dialogs stay inside fullscreen. Does nothing on iOS, desktop browsers, or standalone PWA launches. If the player explicitly exits fullscreen, the preference is remembered and fullscreen is not forced back; switching apps, locking the screen, or header re-renders do not count as opting out.

To import only this helper without loading the top bar or HUD styles:

```js
const { createAndroidFullscreen, fullscreenLabel } = await use('game-hud-kit', 'dist/android-fullscreen.mjs');
const fs = createAndroidFullscreen({ target: stageRoot, onChange: (s) => renderToggle(s) });
// Show a toggle in your settings only when fs.supported() is true, labelled fullscreenLabel(locale)
```

| Option | Default | Description |
|---|---|---|
| `target` | `doc` | Element listened on for the player’s first tap. |
| `storageKey` | `'lt.android.fullscreen.v1'` | `localStorage` key used to remember an explicit exit. |
| `selector` | `'[data-lt="fullscreen"]'` | Host fullscreen control selector. |
| `onChange` | None | Called with `{ supported, enabled, active }` when state changes. |
| `signal` | None | Optional `AbortSignal` to dispose automatically. |

Returns `{ supported(), enabled, isActive(), setEnabled(on), sync(), dispose() }`. The module also exports `isAndroidDevice(win?)`, `isStandaloneDisplay(win?)`, `fullscreenLabel(locale?)` and `FULLSCREEN_LABELS` (and all are re-exported from `dist/index.mjs`).

### `placeCallout(input)`

Finds where one callout box fits without covering faces, controls or boxes already placed. It is a pure function: it does not read the DOM, measure text, or decide which speaker goes first. Measure the box yourself and call it once per box.

To import only this helper without loading the top bar or HUD styles:

```js
const { placeCallout } = await use('game-hud-kit', 'dist/place-callout.mjs');
```

| Input | Default | Description |
|---|---|---|
| `bounds` | Required | Usable rectangle `{ x, y, width, height }` in screen pixels. |
| `anchor` | `null` | Who the box belongs to: a rectangle `{ x, y, width, height }` such as a face, a point `{ x, y }`, or `null`. Off screen counts as not visible; a partly visible rectangle counts only for the part on screen. |
| `size` | Required | Measured box size `{ width, height }`. |
| `avoid` | `[]` | Keep-out rectangles such as faces and controls. |
| `placed` | `[]` | Rectangles already placed on screen. |
| `order` | `['top', 'bottom', 'left', 'right']` | Sides to try in order. |

It tries each side in `order`, clamps the box inward along the screen edge, then rejects the side when the box or its tail hits `avoid` or `placed`. The box sits 8 pixels from the anchor on the chosen side. With a rectangle, that distance starts at its edge, so pass the same face rectangle as both `anchor` and `avoid`: the box moves below or beside the face when there is no room above.

Returns `{ ok: true, side, box, from, tail }` when it fits: `box` is `{ x, y, width, height }`, `from` is where the tail starts on the anchor, and `tail` is the point on the box edge where it attaches (draw from `from` to `tail`). When `anchor` is `null` or off-screen, `from` and `tail` are `null` so it never points at someone outside the picture. When no side fits, it returns `{ ok: false, side: null, box: null, from: null, tail: null, bounds }` with the usable rectangle.

**Detective testimony.** Place witness lines above the witness's face; a short screen drops them below it, and a side is used when neither fits. An off-screen witness gets no tail. When nothing fits, use your reserved reading area with scrolling so required text never disappears.

```js
const pos = placeCallout({
  bounds: readingArea,
  anchor: speakerVisible ? faceRect : null,
  size: measuredLineSize,
  avoid: [faceRect, ...otherFaces, controlsRect],
  placed: placedTestimonies,
});
if (pos.ok) drawCallout(pos.box, pos.from, pos.tail); // pos.tail === null: draw no tail
else showReservedReadingArea(pos.bounds); // keep required text readable by scrolling
```

**Tactical alert.** Place the locked-target alert first, then pass its box in `placed` while placing teammate chatter. If chatter has no solution, hide the chatter, never the alert or controls.

```js
const alert = placeCallout({ bounds: safeArea, anchor: targetPoint, size: alertSize, avoid: [commandBar] });
const chatter = placeCallout({
  bounds: safeArea, anchor: allyPoint, size: chatterSize,
  avoid: [commandBar], placed: alert.ok ? [alert.box] : [],
});
if (alert.ok) drawCallout(alert.box, alert.from, alert.tail);
if (chatter.ok) drawCallout(chatter.box, chatter.from, chatter.tail);
else hideChatter();
```

## Errors

| Message or situation | Cause and fix |
|---|---|
| `createGameHud needs a container` | The container does not exist. |
| `guardPointerClick needs a root target` / `guardPointerClick needs a surface target` | Pass a valid DOM element or `EventTarget`. |
| `placeCallout needs ...` | Pass valid `bounds`, `size`, `anchor` (or `null`) and `order` sides from `top`, `bottom`, `left`, `right`. |
| `Component ids look like official/<name>` | A component’s `id` is missing `official/` or `community/`. This error appears only when “Components” is pressed, so press it once yourself first. |
| `components must be an array` | `components` is not an array. This also appears only when “Components” is pressed. |
| Copying fails | No error is thrown. The screen shows text you can select instead. |

## Limits and FAQ

**Why is there no back button?**
The back button comes from `community/game-barrier`. It is installed along with this component. Create it and pass it to `barrier`.

**Does the list find the card’s installed components by itself?**
No. Fill in `components` yourself.

**Does the game stop while the list is open?**
No. Check `hud.drawerOpen` in your game loop.

**Can I change the language midway?**
Call `destroy()` first, then create it again with the new `locale`.
