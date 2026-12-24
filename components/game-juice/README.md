# Hit and impact effects

Makes hits, pickups and level clears feel stronger: screen shake, a brief pause on impact, a flash of light, floating numbers and a bouncing button. Give it a name, such as `crit`, and the whole set of effects plays at once.

It makes no sound and draws no particles. To play those along with it, pass in `community/sfx-synth` and `community/particle-fx`.

**When to use it**: Games with hits, scoring or leveling up, on a web page, in Phaser or in Three.js. A text-only card does not need it.

![A critical hit played with game-juice: flash, floating number and scale-up](media/cover.webp)

*A critical hit played with game-juice: flash, floating number and scale-up*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/game-juice --dir my-game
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
hearthroom component add community/game-juice --dir my-game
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
  const { createJuice } = await use('game-juice');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div style="height:60vh;display:grid;place-items:center;background:#1d2438">'
    + '<button style="width:160px;height:160px;border-radius:24px;font-size:24px">Hit</button></div>';
  const field = root.firstChild;
  const target = field.firstChild;

  const juice = createJuice({ container: field, shakeTarget: field, autoLoop: true });
  target.onclick = () => juice.cue('crit', {
    text: '-42',
    x: field.clientWidth / 2,
    y: field.clientHeight / 2 - 100,
    flashTarget: target,
    punchTarget: target,
  });
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code. `autoLoop: true` lets it run the animation itself. If you already have a game loop, leave it out and call `juice.step(ms)` every frame.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** A large button in the middle of a dark area. Press it and the screen shakes, the button flashes and grows, and “-42” floats up above it.

## API

### `createJuice(options)`

All options can be left out.

| Option | Default | Description |
|---|---|---|
| `container` | None | Floating text goes inside this element, which needs a width and height. Without it there is no floating text. |
| `shakeTarget` | None | The element to shake. |
| `autoLoop` | `false` | Runs the animation itself. With `false`, call `step()` every frame, or the effects stay frozen on screen. |
| `sfx`, `particles` | None | Objects made by `sfx-synth` and `particle-fx`. |
| `reducedMotion` | `'auto'` | When the player has reduced motion on, there is no shake and no pause, and the other effects are gentler. |
| `maxShakePx`, `maxShakeDeg`, `shakeDecay` | `14`, `2.5`, `2.6` | The largest shake distance and angle, and how fast it settles. |
| `maxHitstopMs`, `maxFloatingTexts` | `250`, `40` | The longest pause and the most floating texts at once. |
| `onCue(cue)` | None | Called each time an effect plays, with `{ preset, sfx, particle, … }`. |

| Member | Description |
|---|---|
| `cue(name, options?)` | Plays a whole set of effects, see below. |
| `impact(options)` | Set the strength of each effect yourself. |
| `shake(amount)`, `hitstop(ms)`, `setTimeScale(scale, ms?)` | Shake (0 to 1), pause, slow down or speed up. |
| `flash(element, { color, durationMs, opacity })`, `punch(element, { scale, durationMs })` | Flash and bounce. You can also pass a function and apply the value to a game object yourself. |
| `floatingText({ text, x, y, preset })` | Floating text. The styles are `damage`, `crit`, `heal`, `coin`, `combo` and `info`. |
| `tween({ from, to, durationMs, ease, onUpdate, onDone })` | Changes a value gradually. |
| `step(ms)` | Advances one frame and returns how far the screen animation should advance, which is 0 during a pause. |
| `shakeOffset()`, `applyShake(element?)` | The current shake offset, and applying it to an element. |
| `setSfx`, `setParticles`, `setReducedMotion`, `clear()`, `destroy()` | Change settings, clear the effects, remove it. |

### What `cue()` needs

| Effect you want | What to pass |
|---|---|
| Shake | `shakeTarget` at creation |
| Flash | `flashTarget` |
| Scale-up | `punchTarget` |
| Floating text | `text`, `x`, `y`, and `container` at creation |
| Particles | `x`, `y`, and `particles` at creation |
| Sound | `sfx` at creation |

Built-in names: `hit`, `crit`, `hurt`, `slash`, `explode`, `pickup`, `comboUp`, `powerup`, `heal`, `levelUp`, `victory`, `gameover`, `stamp`, `click`, `reject`. Of these, `heal` and `click` do not shake.

It also exports `JUICE_PRESETS`, `JUICE_PRESET_NAMES`, `FLOATING_TEXT_PRESETS`, `EASINGS`, `JUICE_CSS_VARS`.

## Errors

| Situation | Cause and fix |
|---|---|
| `Unknown game-juice preset: …` | The name passed to `cue()` is mistyped. `JUICE_PRESET_NAMES` lists the valid names. |
| Floating text hangs in place and the button stays enlarged | `autoLoop` is off and `step()` is not being called every frame. |
| One effect is missing | Something from the table above was not passed. This raises no error. |

## Limits and FAQ

**How do I freeze the picture on a hit?**
Advance the screen animation with the time `step()` returns. It returns 0 during a pause, so the picture freezes. Do not use this time for game rules, or a `game-core` replay will give different results.

**Can the pause be longer?**
A single pause is at most 250 ms, about 360 ms in any one second. Any longer and the game looks frozen.

**How do I use it in Phaser or Three.js?**
Pass a function to `flash` and `punch` and apply the value it receives to your object. Read the shake with `shakeOffset()` and add it to the camera position.

**What should I do when leaving?**
Call `destroy()`. The `sfx` and `particles` you passed in are yours to clean up separately.
