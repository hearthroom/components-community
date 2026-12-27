# GLB and KTX2 loader

Load a GLB into your scene or use a compressed texture on its own.

Use a self-contained GLB with meshopt (EXT_meshopt_compression) or uncompressed geometry. A Draco declaration or primitive rejects with `UNSUPPORTED_EXTENSION` before decoder requests. Ask the author to re-export with meshopt or disable mesh compression.

three.js only. No platform API required. Your card owns the world, clock, state and render loop.

**When to use it**　For embedded assets. Pack external files into the GLB first. No built-in visuals. Both loaders need local asset URLs and a WebGL renderer. Compressed files may need Workers and WebAssembly.

| API | → |
|---|---|
| `loadModel(env, key, signal)` | `Promise<{ root: Object3D, animations: AnimationClip[], warnings, dispose() }>` |
| `loadKTX2(env, key, signal)` | `Promise<{ texture: Texture, dispose() }>` |
| `env` | `{ THREE, renderer, url(key), decoderURL(file), active() }` |

```js
const entries = Object.keys(manifest.assets).filter(key =>
  key.startsWith('components/community/three-assets@') && key.endsWith('/dist/index.mjs'))
if (entries.length !== 1) throw Error('Expected one three-assets entry')
const assetDir = entries[0].slice(0, -'index.mjs'.length)
const { loadModel, loadKTX2 } = await import(url(entries[0]))
const env = { THREE, renderer, url, active: () => !signal.aborted,
  decoderURL: file => url(assetDir + 'decoders/' + file) }
const model = await loadModel(env, 'art/scene.glb', signal)
if (signal.aborted) model.dispose()
else scene.add(model.root)
```

Both loaders are headless and need three.js r187 from the caller. Resolve installed paths synchronously through the card manifest. Supply a live renderer, a fresh AbortSignal per lifetime and an active() predicate. Await the model once during setup. For an independent texture call `const map = await loadKTX2(env, 'art/a.ktx2', signal)` and use map.texture. Abort pending requests and dispose successful handles on exit. The caller keeps the renderer. Rejections include code and key. ABORTED means the scene closed. A required unsupported extension rejects. Optional transmission produces a TRANSMISSION_DISABLED warning. There are no events, state changes or automatic renders.

## Playing a GLB clip

Clips do not play automatically. A static model returns an empty array. After adding the model, advance the mixer in your existing loop and release it when leaving.

```js
const mixer = new THREE.AnimationMixer(model.root)
const clip = model.animations[0]
if (clip) mixer.clipAction(clip).play()
function updateAnimation(deltaSeconds) {
  mixer.update(deltaSeconds)
}
function disposeModel() {
  mixer.stopAllAction()
  mixer.uncacheRoot(model.root)
  scene.remove(model.root)
  model.dispose()
}
```

## Standalone KTX2 on a box

If a top-left-origin texture appears upside down on a default box, flip V once on your own geometry. Clone shared geometry first. Leave texture.flipY and embedded GLB UVs unchanged.

```js
const geometry = new THREE.BoxGeometry()
const uv = geometry.getAttribute('uv')
for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
uv.needsUpdate = true
```
