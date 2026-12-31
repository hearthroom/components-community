# 分層房屋立面

把正面畫稿立成街屋。門可以開，窗可以亮，下雪時只要換屋頂。

**什麼時候用**　適合從街上看店面，或替室內櫃檯加上檯面。卡片決定玩家能不能進門。想繞屋走一圈，請用完整模型。

![分層房屋立面](media/preview.webp)

*同一份圖稿。左邊打烊，中間開門亮燈，右邊只換了屋頂的圖。*

## 安裝

```sh
hearthroom component add community/three-facade --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-facade@0.1.0/dist/index.mjs` → `facade`

在素材清單把入口取名為 `facade`，三張圖取名為 `wall`、`door`、`roof`。換圖後重跑素材清單指令。沿用場景的 Three.js r187 和燈光。

## 最小範例

把正面稿拆成牆、門、屋頂。牆用 64 × 64 透明底，從左上角往右數 24 點、往下數 32 點，挖出寬 16、高 32 的門洞。把剪下的門片另存。每格 16 點，底邊中央對準地面。屋簷高 3 格，往後 2 格升到 4 格。在場景的 `create(ctx)` 裡用 `shop = await makeShop(ctx)` 保留整棟，離場時呼叫 `shop?.dispose()`。

```js
async function makeShop(ctx) {
  const { createFacade } = await import(ctx.url('facade'))
  const [wall, door, roof] = await Promise.all(
    ['wall', 'door', 'roof'].map(key => ctx.texture(key))
  )
  if (!ctx.active()) return
  const shop = createFacade(ctx.THREE, {
    canvas: [64, 64], anchor: [32, 64], p: 16,
    layers: [
      { id: 'wall', map: 'wall' },
      { id: 'door', map: 'door', rect: [24, 32, 40, 64],
        z: .02, closed: 'entry', hit: 'leaf' },
      { id: 'roof', map: 'roof', z: .2, hit: 'roof', cut: 'roof',
        slope: { front: 3, back: 4, depth: 2 } }
    ],
    sockets: [{ id: 'entry', at: [32, 64] }],
    hits: [{ id: 'entry', rect: [24, 32, 40, 64] }]
  }, { wall, door, roof })
  ctx.scene.add(shop.root)
  shop.apply({ open: { entry: true } })
  return shop
}
```

[examples/only.mjs](examples/only.mjs) · [AGENTS.md](AGENTS.md)

## 介面

| API | → |
|---|---|
| `createFacade(T, spec, textures)` | 把圖層立起來。裁片的 `rect` 仍填原稿上的左、上、右、下邊界。 |
| `root · sockets[id]` | 把整棟加入場景。招牌可掛在插座上，跟著牆走。 |
| `apply({ open, lights, cut })` | 傳入門窗開關、窗燈亮度與要切掉的前景組。 |
| `hits · occluders` | 只點選可見的實面。用 `blocked(鏡頭, 腳, 頭, 上次有切)` 判斷遮擋。 |
| `replaceLayer(id, texture) · dispose()` | 只換一層的圖。離場釋放整棟，原圖仍可用。 |

每次都送完整狀態。省略的門窗關上，燈歸零，前景恢復。重送同一份結果相同，畫面重建後再送一次即可。

## 常見問題

**怎麼只亮窗紙？**
在牆那層加 `light: { id: "room", mask: "mask" }`，在貼圖表加入同尺寸的黑底白窗紙圖。送 `lights: { room: 1 }`。木格塗黑。

**為什麼點到門旁邊？**
只把門洞登記在 `hits`。用 `raycaster.intersectObjects(shop.hits, false)` 取最近的面。透明處不會自動挖空點選區。換整棟時先對齊同名門檻與地圖站位，再移除舊屋。

**從側面也能看嗎？**
建議從正面左右各 10° 內開始試，實際看圖層間距。背面沒有補圖。俯看可加斜坡，兩邊等高就是檯面。曲屋頂才需要 `rows`，詳見 AGENTS.md。

**一棟畫幾次？**
主畫面每個可見圖層一次，素色屋身另一次。範例關門 3 次、開門 2 次。陰影另計。
