# Depth of field and bloom

Blur the distant scenery or add a soft glow to highlights. Keep characters outside the effect.

three.js only. No platform API required. Your card owns the world, clock, state and render loop.

**When to use it**　For a WebGL post-processing pass. Returns a full-screen mesh. Bloom uses linear color. Focus also needs matching perspective depth from the same frame.

![Depth of field and bloom](media/preview.webp)

*community/three-lens · Depth of field and bloom*

## Install

```sh
hearthroom component add community/three-lens --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-lens@0.1.0/` → `use('three-lens')`

Use your own three.js r187 objects. Map the manifest entry to a short key. After asset changes rerun `hearthroom media manifest my-game`.

## Minimal example

[examples/only.mjs](examples/only.mjs) · [HD-2D](../../templates/hd2d/README.md)

```js
const use = name => import(url(`components/community/${name}@0.1.0/dist/index.mjs`))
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
| `render(renderer, {color, camera, depth?, focus?, bloom?, downsample?})` | `Texture, Camera, DepthTexture, distance > 0, intensity ≥ 0, integer ≥ 1` |

`focus = null → bloom only · bloom = 0 → focus only · downsample = 2 / 4`

## FAQ

- Where does target come from? Render the world once into a WebGLRenderTarget with a DepthTexture. Restore the output target before draw().
- Where are the samples? Run the source fixture in an empty art directory with Node 24 after npm ci. [fixture.mjs](../../templates/hd2d/fixture.mjs)
- Bloom only? Set bloom to 1 and omit focus and depth. On exit dispose the lens and your target separately.
