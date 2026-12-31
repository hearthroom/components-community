# Walking pixel sprites

Move a sprite through a 3D world. It walks as it moves and stays sharp when the camera follows.

three.js only. No platform API required. Your card owns the world, clock, state and render loop.

**When to use it**　For a grid sheet. Use AnimationMixer for skeletons. Provides a sprite mesh with an optional label. Only labels need Canvas 2D.

![Walking pixel sprites](media/preview.webp)

*community/three-pixel-actor · Walking pixel sprites*

## Install

```sh
hearthroom component add community/three-pixel-actor --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-pixel-actor@0.2.0/` → `use('three-pixel-actor')`

Use your own three.js r187 objects. Map the manifest entry to a short key. After asset changes rerun `hearthroom media manifest my-game`.

## Minimal example

[examples/only.mjs](examples/only.mjs) · [HD-2D](../../templates/hd2d/README.md)

```js
const use = name => import(url(`components/community/${name}@0.2.0/dist/index.mjs`))
const { createPixelActor } = await use('three-pixel-actor')
const actor = createPixelActor(THREE, { texture, frame: [16, 16], walk: [0, 1], sizing: 'world' })
scene.add(actor.mesh)
const size = new THREE.Vector2()
function update(position, dt) {
  camera.updateMatrixWorld()
  actor.update(position, camera, renderer.getDrawingBufferSize(size), dt)
}
```

## API

| API | → |
|---|---|
| `createPixelActor(THREE, {texture, frame, walk?, fps?, height?, sizing?, label?})` | `{ mesh, caster, texture, labelTexture, setHeight, update, reset, dispose }` |
| `setHeight(height)` | `number > 0` |
| `update(position, camera, size, dt, depth?, frame?)` | `Vector3 / [x,y,z], Camera, Vector2 (px), Δs, DepthTexture, 0…N−1` |

`sizing: 'snap' (default) | 'world' · 32×16 PNG → 2 × 16×16 · walk [0, 1] · dt = 1/60 · depth = null → WebGL`

## FAQ

- How do I walk? Create once. Before each draw, call update with a new foot position and elapsed seconds. The first cell is at the top left.
- Snap vs world sizing? Default `'snap'` locks the sprite to whole pixel multiples—keep it when crisp pixel edges matter most and camera distance stays steady. Pass `sizing: 'world'` when zooming the camera, matching 3D heights, or changing render scale smoothly; pixels are not integer-locked, so distant sprites can look less sharp. Call `setHeight(h)` to resize in place.
- Where are the samples? Run the source fixture in an empty art directory with Node 24 after npm ci. [fixture.mjs](../../templates/hd2d/fixture.mjs)
- Which depth? In the world, omit it. In an overlay, pass the original depth from the same frame, camera and size. Call actor.dispose() when done. You keep the sheet.
