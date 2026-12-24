# 2D particle effects

Plays particles on screen: explosions, confetti, coins, sparks, or steadily falling snow. All shapes are drawn in code, so you need no images.

It draws on a transparent canvas that does not block clicks. It is 2D only and cannot put particles behind 3D objects.

**When to use it**: Level clear celebrations, hits, treasure pickups, or atmosphere such as snowfall. To play shake and floating text along with it, pair it with `community/game-juice`.

![Confetti, a combo burst, coins and snowfall played together with particle-fx](media/cover.webp)

*Confetti, a combo burst, coins and snowfall played together with particle-fx*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/particle-fx --dir my-game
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
hearthroom component add community/particle-fx --dir my-game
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
  const { createParticleFx } = await use('particle-fx');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div style="height:60vh;background:#141a2c"></div>';
  const field = root.firstChild;

  const fx = createParticleFx({ container: field });
  fx.ambient('snow');
  field.onclick = (event) => {
    const box = field.getBoundingClientRect();
    fx.burst('confetti', event.clientX - box.left, event.clientY - box.top);
  };
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** Snow keeps falling in a dark area. Tap anywhere and confetti bursts from that point.

## API

### `createParticleFx(options)`

| Option | Default | Description |
|---|---|---|
| `container` | Required | Particles are drawn on this element, which needs a width and height. |
| `maxParticles` | `360` | The most particles at once, 16 to 1200. |
| `dprCap` | `2` | Upper limit of canvas resolution. Set 1 if phones struggle. |
| `reducedMotion` | `'auto'` | When the player has reduced motion on, there are fewer particles and they move more slowly. |
| `autoLoop` | `true` | Runs the animation itself. With `false`, call `step()` every frame. |
| `sfx` | None | An object made by `community/sfx-synth`, to play a sound with each burst. |

| Member | Description |
|---|---|
| `burst(name, x?, y?, options?)` | Bursts once. The position is in pixels from the top left of the container; without it, the center. |
| `ambient(name, { rate, colors, scale, speed })` | Keeps emitting and returns `{ stop() }`. `rate` is particles per second. |
| `step(ms)` | Advances one frame. |
| `pause()`, `resume()` | Pause and resume. While paused, `step()` does nothing either. |
| `clear()` | Removes the particles on screen. Call `stop()` separately for continuous emitters. |
| `resize()`, `setSfx()`, `setReducedMotion()` | Measure the size again or change settings. |
| `activeCount`, `maxParticles`, `reducedMotion` | Current number, the limit, and whether motion is reduced. |
| `destroy()` | Removes it. |

Single bursts: `spark`, `explosion`, `confetti`, `coinShower`, `comboBurst`, `smoke`, `hitRing`, `dust`, `heal`, `slash`, `hearts`, `snow`, `embers`, `trail`.

Continuous: `snow`, `embers`, `dust`, `bubbles`.

Options of `burst`:

| Option | Description |
|---|---|
| `count` | How many particles. |
| `scale` | Size multiplier, 0.25 to 4. |
| `speed` | Top speed in pixels per second, such as `400`. It is not a multiplier. |
| `angleDeg`, `spreadDeg` | Direction and spread angle. 0 points right, -90 points up. |
| `gravity`, `drag`, `lifeMs` | Gravity, slowdown and lifetime. |
| `colors`, `shape`, `glyph` | Colors, shape and the text to emit. `glyph` is used only when the shape is `'glyph'`. |
| `sfx` | `false` for no sound, or the name of another sound. |

It also exports `PARTICLE_PRESETS`, `PARTICLE_PRESET_NAMES`, `AMBIENT_PRESETS`, `AMBIENT_PRESET_NAMES`, `PARTICLE_SHAPES`, `PARTICLE_SFX_MAP`.

## Errors

| Message or situation | Cause and fix |
|---|---|
| `createParticleFx requires a container element` | The container does not exist. Make sure it is on the page first. |
| `Unknown particle-fx preset: …` | The name passed to `burst()` is mistyped. |
| `Unknown ambient preset: …` | The name passed to `ambient()` is mistyped. |
| Nothing appears | The container has no width or height, or `destroy()` was already called. Neither raises an error. |

## Limits and FAQ

**The particles barely move?**
`speed` is in pixels per second, so `1.5` leaves them almost in place. For faster motion use `400` or more.

**Hard to see on a light background?**
The built-in colors are light. Pass darker ones in `colors`.

**How do I change the direction of a slash?**
`slash` points up and to the right by default. Change it with `angleDeg`.

**What happens with too many particles?**
Beyond the limit, a new one replaces the one closest to disappearing.

**What should I watch for when using it with `game-juice`?**
To make particles pause along with it, set `autoLoop` to `false` and call `fx.step(juice.step(ms))` every frame.
