# 3D graphics settings

For Three.js game authors who want their own controls and render loop. This library owns no UI, SDK calls, saves or gameplay. Load only the helpers you use with `const quality = await use('three-quality')`. Map the package entry to a manifest key. No remote scripts.

- `createQuality(presets: Record<string, object>)` returns `(name: string, overrides?: object | null) => object`. Declare the same keys in every preset: an override for a key the chosen preset does not declare is dropped. Supply validated scalar values. A null overrides object, omitted fields and undefined values follow the preset. False and zero are explicit. Unknown presets throw. Persist the selected preset and overrides separately from the temporary performance level.
- `createPace({steps=3,warmup=45,frames=60,slow=42,gap=250}?)` returns `{level: number, frame(ms: number): boolean, rest(): void, reset(): void}`. Count steps including the initial level zero. In automatic mode pass elapsed frame milliseconds. Both slow and gap are in milliseconds. A median above slow advances one level and returns true. Reapply the preset with overrides and notify the player of actual changes. A gap above 250 ms by default or rest() discards history and warms up again. reset() also returns to level zero. Do not feed frames in manual mode. By default only medians above 42 ms and frames up to 250 ms can lower the level: a device that always takes longer than `gap` per frame never steps down, and one long stall restarts the warmup. For slower devices raise `gap`, for example to 1000, and call rest() yourself on visibilitychange.
- `createSampling({budget=33554432}?)` returns `(gl: WebGL2RenderingContext, width: number, height: number, requested?: 0|2|4, allowHigher?: boolean) => 0|2|4`. Width and height are positive physical drawing-buffer pixel counts. The budget is in bytes, 32 MiB by default, at width × height × samples × 8. With the default, 1000×1000 gets 4 samples, 1920×1080 gets 2, and a full phone screen such as 1080×2400 or 1290×2796 gets 0. For phones raise the budget (64 MiB allows 2 samples at both sizes) or lower the drawing resolution. Defaults to 2, never rounds up unless explicitly allowed. Counts only extra RGBA8 and depth24 multisample storage in bytes. The resolved textures, canvas, driver and other buffers need separate headroom. Reuse the selector. During context loss it returns zero. Pause drawing, discard invalid targets on webglcontextlost and rebuild them on the first healthy frame, even when the size is unchanged. At size or sample changes dispose the old target and allocate a new one. Check completeness at allocation, retry with fewer samples and fall back to the canvas if needed.
- `createFXAA(FXAAPass, width: number, height: number)` returns an instance of the Three.js addon supplied by the host. Bundle the matching three/addons/postprocessing/FXAAPass.js locally. Add it after OutputPass, resize the composer with the drawing surface and remove and dispose the pass on teardown. Skip zero-sized buffers until layout is ready. See [the example](https://github.com/hearthroom/components-community/blob/main/components/three-quality/examples/only.mjs). FXAA smooths high contrast across the image, including pixel characters. Prefer MSAA for geometry in pixel scenes. Alpha cutouts and internal shader details may still shimmer. No TAA or motion history is provided.

## Composer sizing and scene changes

Three.js r187 EffectComposer uses the renderer pixelRatio. A custom target already sized in physical pixels can have that ratio applied twice when sizing passes or resizing. Use `composer.setPixelRatio(1)` and `composer.setSize(width, height)` for physical pixels. With the renderer ratio, use logical dimensions instead.

`hearthroom component add` downloads only `dist/index.mjs`. Copy [examples/only.mjs](https://github.com/hearthroom/components-community/blob/main/components/three-quality/examples/only.mjs) from the public repository into an `examples` folder next to the component's `dist` directory, and bundle it with the same local Three.js package as your renderer. The example owns its composer. It installs RenderPass, then OutputPass for tone mapping and sRGB output, then FXAAPass. The renderer, camera aspect and frame loop remain yours.

```js
import { install } from './examples/only.mjs'
export function startGraphics(renderer, scene, camera) {
  const view = install({renderer, scene, camera})
  let previous
  renderer.setAnimationLoop(now => {
    view.draw(previous === undefined ? 0 : now - previous)
    previous = now
  })
  return {
    changeScene(nextScene, nextCamera) { view.setScene(nextScene, nextCamera) },
    retryFullQuality() { view.reset() },
    stop() {
      renderer.setAnimationLoop(null)
      view.dispose()
    }
  }
}
```

## Geometry smoothing

```js
const { createSampling } = await use('three-quality')
const pick = createSampling()
function createWorldTarget(renderer) {
  const gl = renderer.getContext()
  const { x: width, y: height } = renderer.getDrawingBufferSize(new THREE.Vector2())
  if (!width || !height || gl.isContextLost()) return null
  return new THREE.WebGLRenderTarget(width, height, {
    samples: pick(gl, width, height, 4),
    depthTexture: new THREE.DepthTexture(width, height)
  })
}
```
