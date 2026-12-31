# Depth of field and bloom

Blur the distant scenery or add a soft glow to highlights. Keep characters outside the effect.

three.js only. No platform API required. Your card owns the world, clock, state and render loop.

**When to use it**　For a WebGL post-processing pass. Returns a full-screen mesh. Bloom uses linear color. Depth blur needs matching perspective depth from the same frame; tilt-shift works without depth.

![Depth of field and bloom](media/preview.webp)

*community/three-lens · Depth of field and bloom*

## Install

```sh
hearthroom component add community/three-lens --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-lens@0.2.0/` → `use('three-lens')`

Use your own three.js r187 objects. Map the manifest entry to a short key. After asset changes rerun `hearthroom media manifest my-game`.

## Minimal example

[examples/only.mjs](examples/only.mjs) · [HD-2D](../../templates/hd2d/README.md)

```js
const use = name => import(url(`components/community/${name}@0.2.0/dist/index.mjs`))
const { createLens } = await use('three-lens')
const screen = new THREE.Scene()
const lens = createLens(THREE)
screen.add(lens.mesh)
function draw(target, focus) {
  lens.setSize(target.width, target.height)
  lens.render(renderer, { camera, focus, color: target.texture, depth: target.depthTexture })
  renderer.render(screen, camera)
}
```

## API

| API | → |
|---|---|
| `createLens(THREE)` | `{ mesh, setSize, render, releaseGPU, dispose }` |
| `setSize(width, height)` | `px × px` |
| `render(renderer, {color, camera, depth?, focus?, nearBand?, farBand?, tilt?, safeZone?, bloom?, downsample?})` | `Texture, Camera, DepthTexture, distance > 0, [nearEnd, nearStart], [farStart, farEnd], {center, band}, {uv, radius}, intensity ≥ 0, integer ≥ 1` |

`focus = null → bloom only · nearBand / farBand → depth ramps · tilt → screen-space blur (no depth) · safeZone → sharp ellipse · downsample = 2 / 4`

## FAQ

- Where does target come from? Render the world once into a WebGLRenderTarget with a DepthTexture. Restore the output target before draw().
- How do nearBand, farBand, tilt and safeZone work? Omit them for 0.1.0 behavior. Pass `nearBand` / `farBand` for foreground/background depth ramps, `tilt: { center, band: [inner, outer] }` for tilt-shift without depth, and `safeZone: { uv: [u, v], radius: [rx, ry] }` to keep a focal subject sharp in a single pass.
- Which way do the numbers run? `tilt.center` and `tilt.band` are fractions of the screen height, measured from the top: 0.2 is near the top. `safeZone` uses UV coordinates, so its `v` runs from the bottom: 0.2 is near the bottom. When `tilt` is set, `focus`, `nearBand` and `farBand` are ignored. `safeZone` keeps the area sharp but does not hold back bloom, which is still added on top.
- Where are the samples? Run the source fixture in an empty art directory with Node 24 after npm ci. [fixture.mjs](../../templates/hd2d/fixture.mjs)
- Bloom only? Set bloom to 1 and omit focus, bands, tilt and depth. On exit dispose the lens and your target separately.
