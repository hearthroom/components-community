# 3D graphics settings

Choose edge smoothing and graphics presets. Lower effects when frames stay slow while keeping player overrides.

**When to use it**: Three.js games that let players choose graphics quality in their own menu. Skip it for 2D cards or simple scenes that already run smoothly. Your game owns the loop, controls and saves.

![3D graphics settings](media/cover.webp)

*Three.js r187 · MSAA / FXAA*

## Install

```sh
hearthroom component add community/three-quality --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-quality@0.1.0/` → `use('three-quality')`

## Minimal example

```js
const { createQuality, createPace } = await use('three-quality')
const profile = createQuality({ full: { glow: true }, light: { glow: false } })
const pace = createPace({ steps: 2 })
function update(ms, overrides) {
  pace.frame(ms)
  return profile(pace.level ? 'light' : 'full', overrides)
}
```

## API

| API | → |
|---|---|
| createQuality(presets) | (preset, overrides?) → settings |
| createPace({steps, warmup, frames, slow, gap}?) | level, frame(ms), rest(), reset() |
| createSampling({budget}?) | (gl, width, height, requested, allowHigher?) → 0 / 2 / 4 |
| createFXAA(FXAAPass, width, height) | Three.js FXAAPass |

[Complete Three.js example](https://github.com/hearthroom/components-community/blob/main/components/three-quality/examples/only.mjs) with resizing and scene changes. Installing the component does not download this file; copy it from the public repository.

Use physical drawing-buffer pixels for `width` and `height`, bytes for `budget`, and milliseconds for `slow` and `gap`.

## FAQ

- Pixel art? Use MSAA for geometry. FXAA can soften faces.
- After a scene change? Call `rest()` to restart warmup at the current level. Call `reset()` to retry the initial level.
- No shared sample count? Render without MSAA.
- Why does quality not drop on a very slow device? By default only frames between 42 and 250 ms count as slow. Longer gaps are treated as a hidden tab and start the measurement over. For slower devices raise `gap`, for example to 1000, and call `rest()` yourself when the tab is hidden.
- Why are edges still jagged on a phone? `createSampling` returns 0 when smoothing would exceed `budget`, 32 MiB by default. That gives 4 samples at 1000×1000, 2 at 1920×1080, and 0 at a phone's full 1080×2400. Raise it, for example `createSampling({ budget: 64 * 1024 * 1024 })`, or lower the drawing resolution.
