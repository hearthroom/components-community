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

It also exports `installCommand(id)`, `componentUrl(id, options)`, `guideUrl(options)`, `drawerItems`, `copyText`, `siteOf`, `headerButtons`, `iconSource` and `hudLocale`, plus `HUD_TEXT`, `HUD_BUTTONS` and `HUD_CSS_VARS` (color variables you can change, such as `--hr-hud-bg`).

## Errors

| Message or situation | Cause and fix |
|---|---|
| `createGameHud needs a container` | The container does not exist. |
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
