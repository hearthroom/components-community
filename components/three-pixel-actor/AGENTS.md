# Walking pixel sprites

Move a sprite through a 3D world. It walks as it moves and stays sharp when the camera follows.

three.js only. No platform API required. Your card owns the world, clock, state and render loop.

**When to use it**　For a grid sheet. Use AnimationMixer for skeletons. Provides a sprite mesh with an optional label. Only labels need Canvas 2D.

| API | → |
|---|---|
| `createPixelActor(THREE, {texture, frame, walk?, fps?, height?, label?})` | `{ mesh, caster, texture, labelTexture, update, reset, dispose }` |
| `update(position, camera, size, dt, depth?, frame?)` | `Vector3 / [x,y,z], Camera, Vector2 (px), Δs, DepthTexture, 0…N−1` |

```js
const { createPixelActor } = await use('three-pixel-actor')
const actor = createPixelActor(THREE, { texture, frame: [16, 16], walk: [0, 1] })
scene.add(actor.mesh)
const size = new THREE.Vector2()
function update(position, dt) {
  camera.updateMatrixWorld()
  actor.update(position, camera, renderer.getDrawingBufferSize(size), dt)
}
```

Use three.js r187, an uncompressed grid texture and the host clock in seconds. Feed the world-space foot position after moving the camera and before drawing. Use normal forward depth. For a separate overlay pass supply the same frame's original full-resolution DepthTexture. Omit depth for a sprite inside the world. Override the absolute cell with the sixth argument, numbered from the top left. Label rendering needs a browser canvas. The optional caster uses layer 1 for the shadow camera. Invalid sheet, frame or delta throws RangeError. A mismatched depth texture throws TypeError. Reset after a replay seek and dispose on exit. The source texture remains yours. No events or game-state writes.
