# 分层房屋立面

把正面画稿搭成沿街小店。可以开门、点亮窗户，下雪时只换屋顶。

**什么时候用**　适合从街上看店面，也能给室内柜台铺上台面。能不能进门由卡片决定。需要绕到屋后时请用完整模型。

![分层房屋立面](media/preview.webp)

*同一份画稿。左边打烊，中间开门亮灯，右边换上了积雪的屋顶。*

## 安装

```sh
hearthroom component add community/three-facade --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-facade@0.1.0/dist/index.mjs` → `facade`

在素材清单中把入口命名为 `facade`，把图片命名为 `wall`、`door` 和 `roof`。换图后重新生成清单。沿用场景的 Three.js r187 和灯光。

## 最小示例

画一面 64 × 64 的墙。从左上角向右数 24 像素、向下数 32 像素，剪出宽 16、高 32 的门，单独保存。墙上的门洞留透明。底边中点对齐地面，每格 16 像素。屋顶向后延伸 2 格，从 3 格升到 4 格。在接收 `ctx` 的异步函数中创建并保存返回值。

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

## 接口

| API | → |
|---|---|
| `createFacade(T, spec, textures)` | 把图片立起来。裁片的 `rect` 填原画上的左、上、右、下边界。 |
| `root · sockets[id]` | 把整栋房子加到场景中。招牌可以挂在墙上的插座上。 |
| `apply({ open, lights, cut })` | 设置门窗开关、窗灯亮度和要隐藏的前景组。 |
| `hits · occluders` | 只点选可见的实面。用 `blocked(镜头, 脚, 头, 上次是否隐藏)` 判断遮挡。 |
| `replaceLayer(id, texture) · dispose()` | 只换一张图。离场时释放整栋房子，原图还能用。 |

每次传入完整状态。没写的门窗会关上，灯归零，前景恢复。重复传入同一份状态结果相同，重建后再传一次即可。

## 常见问题

**怎样只点亮窗纸？**
给墙加上 `light: { id: "room", mask: "mask" }`，在贴图表中加入同尺寸的黑底白窗纸图。传入 `lights: { room: 1 }`。窗框涂黑。

**为什么点门旁边也有反应？**
只在 `hits` 中标出门洞。用 `raycaster.intersectObjects(shop.hits, false)` 取最近的面。透明像素也会被选中。整栋替换前，先核对门槛插座与地图站位。

**可以从侧面看吗？**
建议先在正面左右各 10° 以内试，效果取决于图层间距。背面没有贴图。前后等高的斜面可以当台面。曲面屋顶才需要 `rows`，见 AGENTS.md。

**每栋画几次？**
主画面每个可见图层一次，纯色屋身另一次。示例关门 3 次、开门 2 次。阴影另算。
