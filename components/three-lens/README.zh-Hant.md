# 景深與光暈

模糊遠景，或讓亮處泛光。角色可以另外畫，保留清晰輪廓。

限 three.js，無需平台 API。場景、時鐘、狀態與繪圖迴圈由卡片管理。

**什麼時候用**　適合 WebGL 後製，自帶全螢幕合成面。光暈只讀線性色圖。景深另需同幀、同尺寸、同透視相機的深度圖；移軸模式免深度圖。

![景深與光暈](media/preview.webp)

*community/three-lens · 景深與光暈*

## 安裝

```sh
hearthroom component add community/three-lens --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-lens@0.2.0/` → `use('three-lens')`

使用自己的 three.js r187 物件。把入口對應到素材清單短鍵，素材變更後重跑 `hearthroom media manifest my-game`。

## 最小範例

[examples/only.mjs](examples/only.mjs) · [HD-2D](../../templates/hd2d/README.md)

```js
const use = name => import(url(`components/community/${name}@0.2.0/dist/index.mjs`))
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

## 介面

| 介面 | → |
|---|---|
| `createLens(THREE)` | `{ mesh, setSize, render, releaseGPU, dispose }` |
| `setSize(width, height)` | `px × px` |
| `render(renderer, {color, camera, depth?, focus?, nearBand?, farBand?, tilt?, safeZone?, bloom?, downsample?})` | `Texture, Camera, DepthTexture, distance > 0, [nearEnd, nearStart], [farStart, farEnd], {center, band}, {uv, radius}, intensity ≥ 0, integer ≥ 1` |

`focus = null → 只做光暈 · nearBand / farBand → 前後景深帶 · tilt → 移軸（免深度圖） · safeZone → 焦點保護圈 · downsample = 2 / 4`

## 常見問題

- target 從哪來？世界畫一次到帶 DepthTexture 的 WebGLRenderTarget，切回輸出目標後再呼叫 draw()。
- 怎麼用 nearBand、farBand、tilt 與 safeZone？都不傳與 0.1.0 完全相同；傳 `nearBand`／`farBand` 可各自控制近景與遠景模糊區間，傳 `tilt: { center, band: [inner, outer] }` 可免深度圖做出移軸景深，傳 `safeZone: { uv: [u, v], radius: [rx, ry] }` 可在單一通道內保留焦點主體清晰。
- 上下怎麼算？`tilt.center` 和 `tilt.band` 是畫面高度的比例，從上方算起，0.2 靠近上緣。`safeZone` 用 UV 座標，`v` 從下方算起，0.2 靠近下緣。設了 `tilt` 時，`focus`、`nearBand`、`farBand` 會被忽略。`safeZone` 只保持清晰，光暈照樣會疊上去。
- 素材在哪？在原始碼倉執行 npm ci，再到空白素材目錄用 Node 24 執行產生器。 [fixture.mjs](../../templates/hd2d/fixture.mjs)
- 只要光暈？設 bloom 為 1，省略 focus、景深帶、tilt 和 depth。離場時分別釋放 lens 和自己的繪圖目標。
