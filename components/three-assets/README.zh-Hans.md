# 模型与贴图加载器

把 GLB 模型放入场景，也能单独加载压缩纹理。

需要压缩模型时，请用 meshopt（EXT_meshopt_compression）导出自包含 GLB。Draco 模型会返回 `UNSUPPORTED_EXTENSION`。请改用 meshopt 或关闭网格压缩后重新导出。

仅限 three.js，无需平台 API。场景、时钟、状态和渲染循环由卡片管理。

**什么时候用**　适合自包含素材。外部图片请先打包进 GLB。两个入口都没有画面，都需要本地素材地址和 WebGL 渲染器。压缩文件可能需要 Worker 和 WebAssembly。

![模型与贴图加载器](media/preview.webp)

*community/three-assets · 模型与贴图加载器*

## 安装

```sh
hearthroom component add community/three-assets --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-assets@0.1.0/` → `use('three-assets')`

使用自己的 three.js r187 对象。将入口映射到素材清单短键，素材修改后重新运行 `hearthroom media manifest my-game`。

## 最小示例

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

## 接口

| 接口 | → |
|---|---|
| `loadModel(env, key, signal)` | `Promise<{ root: Object3D, animations: AnimationClip[], warnings, dispose() }>` |
| `loadKTX2(env, key, signal)` | `Promise<{ texture: Texture, dispose() }>` |
| `env` | `{ THREE, renderer, url(key), decoderURL(file), active() }` |

`GLB, KTX2 → dispose() · AbortController → abort() · TRANSMISSION_DISABLED → warnings`

## 常见问题

- 没有画面？核对输入，初始化时加载一次。
- 只要纹理？调用 loadKTX2(env, key, signal)，把返回的 texture 指定给材质。
- 素材在哪？在源码仓执行 npm ci，再到空白素材目录用 Node 24 运行生成器。 [fixture.mjs](../../templates/hd2d/fixture.mjs)
- 加载时离开？调用控制器的 abort()。用完每个加载结果后调用 dispose()。

## 播放 GLB 动画

模型不会自动播放，静态模型返回空数组。加入场景后，在原有渲染循环中更新动画，离开时释放。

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

## 将独立 KTX2 贴到方块

左上角为原点的贴图如果在默认方块上颠倒，将自己的几何体 V 坐标翻转一次。共用几何体请先复制。保留 texture.flipY 和 GLB 内置的 UV。

```js
const geometry = new THREE.BoxGeometry()
const uv = geometry.getAttribute('uv')
for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
uv.needsUpdate = true
```
