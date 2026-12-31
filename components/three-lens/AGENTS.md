# Depth of field and bloom

Blur the distant scenery or add a soft glow to highlights. Keep characters outside the effect.

three.js only. No platform API required. Your card owns the world, clock, state and render loop.

**When to use it**　For a WebGL post-processing pass. Returns a full-screen mesh. Bloom uses linear color. Depth blur needs matching perspective depth from the same frame; tilt-shift works without depth.

| API | → |
|---|---|
| `createLens(THREE)` | `{ mesh, setSize, render, releaseGPU, dispose }` |
| `setSize(width, height)` | `px × px` |
| `render(renderer, {color, camera, depth?, focus?, nearBand?, farBand?, tilt?, safeZone?, bloom?, downsample?})` | `Texture, Camera, DepthTexture, distance > 0, [nearEnd, nearStart], [farStart, farEnd], {center, band}, {uv, radius}, intensity ≥ 0, integer ≥ 1` |

```js
const { createLens } = await use('three-lens')
const screen = new THREE.Scene()
const lens = createLens(THREE)
screen.add(lens.mesh)
function draw(target, focus) {
  lens.setSize(target.width, target.height)
  lens.render(renderer, {
    camera, color: target.texture, depth: target.depthTexture,
    focus, nearBand: [10, 14], safeZone: { uv: [0.5, 0.5], radius: [0.12, 0.16] },
  })
  renderer.render(screen, camera)
}
```

Use three.js r187. Capture once into your linear WebGLRenderTarget using a regular perspective camera and forward depth. Restore the output target before calling draw. Passing only `focus` matches 0.1.0 (`farBand` defaults to `[focus + 0.3, focus + 3]`). Pass `nearBand: [nearEnd, nearStart]` and/or `farBand: [farStart, farEnd]` for explicit foreground/background depth ramps, `tilt: { center, band: [inner, outer] }` for depth-free screen-space tilt-shift, and `safeZone: { uv: [u, v], radius: [rx, ry] }` to keep an elliptical region sharp around a focal subject. `tilt.center` and `tilt.band` are fractions of the screen height measured from the top, while `safeZone.uv` is a UV coordinate with v measured from the bottom. When `tilt` is set, focus and both bands are ignored. `safeZone` limits blur only; bloom is still added inside it. For bloom alone omit focus/bands/tilt and pass a positive bloom. Each frame calls setSize with physical pixels, then render, then draws the mesh in the output scene. Missing focus/band depth or mismatched textures throw TypeError. Bad dimensions or effect values throw RangeError. Use releaseGPU on context loss and dispose on exit. Inputs remain caller-owned. Inputs remain caller-owned. No platform events or state writes.
