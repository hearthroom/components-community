# 模型與貼圖載入器

把 GLB 模型放進場景，也能單獨載入壓縮貼圖。

需要壓縮模型時，請用 meshopt（EXT_meshopt_compression）匯出自含 GLB。Draco 模型會回傳 `UNSUPPORTED_EXTENSION`。請改用 meshopt 或關閉網格壓縮後重新匯出。

限 three.js，無需平台 API。場景、時鐘、狀態與繪圖迴圈由卡片管理。

**什麼時候用**　適合自含素材。外部圖檔請先打包進 GLB。兩個入口都沒有畫面，都需要本機素材網址和 WebGL 繪圖器。壓縮檔可能需要 Worker 和 WebAssembly。

![模型與貼圖載入器](media/preview.webp)

*community/three-assets · 模型與貼圖載入器*

## 安裝

```sh
hearthroom component add community/three-assets --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-assets@0.1.0/` → `use('three-assets')`

使用自己的 three.js r187 物件。把入口對應到素材清單短鍵，素材變更後重跑 `hearthroom media manifest my-game`。

## 最小範例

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

## 介面

| 介面 | → |
|---|---|
| `loadModel(env, key, signal)` | `Promise<{ root: Object3D, animations: AnimationClip[], warnings, dispose() }>` |
| `loadKTX2(env, key, signal)` | `Promise<{ texture: Texture, dispose() }>` |
| `env` | `{ THREE, renderer, url(key), decoderURL(file), active() }` |

`GLB, KTX2 → dispose() · AbortController → abort() · TRANSMISSION_DISABLED → warnings`

## 常見問題

- 沒畫面？核對輸入，在初始化時載入一次。
- 只要貼圖？呼叫 loadKTX2(env, key, signal)，把回傳的 texture 指定給材質。
- 素材在哪？在原始碼倉執行 npm ci，再到空白素材目錄用 Node 24 執行產生器。 [fixture.mjs](../../templates/hd2d/fixture.mjs)
- 載入時離場？呼叫控制器的 abort()。用完每個載入結果後呼叫 dispose()。

## 播放 GLB 動畫

模型不會自動播放，靜態模型回傳空陣列。加入場景後，在原本的繪製迴圈更新動畫，離場時釋放。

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

## 將獨立 KTX2 貼到方塊

左上角為原點的貼圖若在預設方塊上顛倒，將自己的幾何體 V 座標反轉一次。共用幾何體請先複製。保留 texture.flipY 與 GLB 內建的 UV。

```js
const geometry = new THREE.BoxGeometry()
const uv = geometry.getAttribute('uv')
for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
uv.needsUpdate = true
```
