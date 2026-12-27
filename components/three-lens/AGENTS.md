# Depth of field and bloom

Blur the distant scenery or add a soft glow to highlights. Keep characters outside the effect.

three.js only. No platform API required. Your card owns the world, clock, state and render loop.

**When to use it**　For a WebGL post-processing pass. Returns a full-screen mesh. Bloom uses linear color. Focus also needs matching perspective depth from the same frame.

| API | → |
|---|---|
| `createLens(THREE)` | `{ mesh, setSize, render, releaseGPU, dispose }` |
| `setSize(width, height)` | `px × px` |
| `render(renderer, {color, camera, depth?, focus?, bloom?, downsample?})` | `Texture, Camera, DepthTexture, distance > 0, intensity ≥ 0, integer ≥ 1` |

```js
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

Use three.js r187. Capture once into your linear WebGLRenderTarget using a regular perspective camera and forward depth. Restore the output target before calling draw. For bloom alone omit focus and pass a positive bloom. Each frame calls setSize with physical pixels, then render, then draws the mesh in the output scene. Missing focus depth or mismatched textures throw TypeError. Bad dimensions or effect values throw RangeError. Use releaseGPU on context loss and dispose on exit. Inputs remain caller-owned. No platform events or state writes.
