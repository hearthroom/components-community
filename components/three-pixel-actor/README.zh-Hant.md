# 像素角色與走路動畫

讓像素角色在 3D 場景裡走動，鏡頭跟拍時輪廓依然清楚。

限 three.js，無需平台 API。場景、時鐘、狀態與繪圖迴圈由卡片管理。

**什麼時候用**　適合等格圖集。骨架動畫用 AnimationMixer。自帶角色網格與選用名牌，只有名牌需要 Canvas 2D。

![像素角色與走路動畫](media/preview.webp)

*community/three-pixel-actor · 像素角色與走路動畫*

## 安裝

```sh
hearthroom component add community/three-pixel-actor --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-pixel-actor@0.2.0/` → `use('three-pixel-actor')`

使用自己的 three.js r187 物件。把入口對應到素材清單短鍵，素材變更後重跑 `hearthroom media manifest my-game`。

## 最小範例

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

## 介面

| 介面 | → |
|---|---|
| `createPixelActor(THREE, {texture, frame, walk?, fps?, height?, sizing?, label?})` | `{ mesh, caster, texture, labelTexture, setHeight, update, reset, dispose }` |
| `setHeight(height)` | `number > 0` |
| `update(position, camera, size, dt, depth?, frame?)` | `Vector3 / [x,y,z], Camera, Vector2 (px), Δs, DepthTexture, 0…N−1` |

`sizing: 'snap'（預設） | 'world' · 32×16 PNG → 2 × 16×16 · walk [0, 1] · dt = 1/60 · depth = null → WebGL`

## 常見問題

- 怎麼走路？建立一次，每幀繪製前呼叫 update，傳入腳底座標與經過秒數。圖格從左上角起算。
- `'snap'` 與 `'world'` 怎麼選？預設 `'snap'` 鎖定整數像素倍數，鏡頭距離固定、重視像素銳利邊緣時用它；需要平滑縮放鏡頭、對齊 3D 物件高度或切換畫質比例時再改用 `sizing: 'world'`（像素不再是整數倍，拉遠時可能不夠銳利）。改身高直接呼叫 `setHeight(h)`，不必重建。
- 素材在哪？在原始碼倉執行 npm ci，再到空白素材目錄用 Node 24 執行產生器。 [fixture.mjs](../../templates/hd2d/fixture.mjs)
- 要給深度圖嗎？在世界內可省略。分層繪製時，傳入同幀、同相機、同尺寸的原始深度圖。離場呼叫 actor.dispose()，原圖集仍可用。
