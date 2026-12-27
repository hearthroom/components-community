# GLB and KTX2 loader

Load a GLB into your scene or use a compressed texture on its own.

For compressed geometry, export a self-contained GLB with meshopt (EXT_meshopt_compression). Draco models return `UNSUPPORTED_EXTENSION`. Re-export with meshopt or turn mesh compression off.

three.js only. No platform API required. Your card owns the world, clock, state and render loop.

**When to use it**　For embedded assets. Pack external files into the GLB first. No built-in visuals. Both loaders need local asset URLs and a WebGL renderer. Compressed files may need Workers and WebAssembly.

![GLB and KTX2 loader](media/preview.webp)

*community/three-assets · GLB and KTX2 loader*

## Install

```sh
hearthroom component add community/three-assets --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-assets@0.1.0/` → `use('three-assets')`

Use your own three.js r187 objects. Map the manifest entry to a short key. After asset changes rerun `hearthroom media manifest my-game`.

## Minimal example

[examples/only.mjs](examples/only.mjs) · [HD-2D](../../templates/hd2d/README.md)

```js
const entries = Object.keys(manifest.assets).filter(key =>
  key.startsWith('components/community/three-assets@') && key.endsWith('/dist/index.mjs'))
if (entries.length !== 1) throw Error('Expected one three-assets entry')
const assetDir = entries[0].slice(0, -'index.mjs'.length)
const { loadModel, loadKTX2 } = await import(url(entries[0]))
const controller = new AbortController()
const { signal } = controller
const env = { THREE, renderer, url, active: () => !signal.aborted,
  decoderURL: file => url(assetDir + 'decoders/' + file) }
const model = await loadModel(env, 'art/scene.glb', signal)
if (signal.aborted) model.dispose()
else scene.add(model.root)
```

## API

| API | → |
|---|---|
| `loadModel(env, key, signal)` | `Promise<{ root: Object3D, animations: AnimationClip[], warnings, dispose() }>` |
| `loadKTX2(env, key, signal)` | `Promise<{ texture: Texture, dispose() }>` |
| `env` | `{ THREE, renderer, url(key), decoderURL(file), active() }` |

`GLB, KTX2 → dispose() · AbortController → abort() · TRANSMISSION_DISABLED → warnings`

## FAQ

- No image? Verify inputs and call the example once during setup.
- Only a texture? Use loadKTX2(env, key, signal) and assign its texture to your material.
- Where are the samples? Run the source fixture in an empty art directory with Node 24 after npm ci. [fixture.mjs](../../templates/hd2d/fixture.mjs)
- Leaving during loading? Abort the controller. Dispose each loaded handle when done.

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
