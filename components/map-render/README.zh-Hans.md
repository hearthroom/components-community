# 互动地区地图

这个组件（`community/map-render`）在 `<canvas>` 上画出可互动的地区地图（国家、省份、行政区或房间）。玩家可以用手指拖拽、双指或滚轮缩放、点选地区，在电脑上还能用鼠标悬停预览。地区形状、含义和配色由卡片决定；镜头、触控鼠标操作、点击命中判定和分帧绘制（避免页面卡顿）都由组件代管。

需要更细致的画面时，可以铺上经过验证的手绘底图（放大时自动加载更清晰的分块图砖与河流湖泊），也能把同一阵营的多个地区合并画出外框，并计算不互相重叠的名称标签位置。

**什么时候用**：适合策略、领土争夺、旅行或区域探索类卡片，尤其是需要流畅手机操作的地图。如果是格子地图或角色精灵图游戏，改用 `official/engine-phaser` 或 `official/engine-three`；只需要一张静态图片时，直接用 `<img>` 更简单。

![使用 community/map-render 绘制的势力着色、选中外框与地区标签互动地图](media/preview.webp)

*使用 `community/map-render` 绘制的势力着色、选中外框与地区标签互动地图*

## 安装

```sh
hearthroom component add community/map-render --dir my-game
hearthroom media manifest my-game
```

这个组件不依赖 `official/game-core`，可以单独使用，也能搭配任何游戏状态。跑完第二行后，在素材清单里给 `dist/index.mjs` 起个短键名（例如 `map-render`），方便在代码里引用。

## 最小示例

```js
const { createMap, regionLayer, createLOD } = await import(url('map-render'));

// 地区数据也可用 ensureResource() 加载并校验
const data = await (await fetch(url('regions'))).json();
// data = { viewBox: [0, 0, 1000, 600], regions: [{ id: 'north', path: 'M0,0L500,0L500,300L0,300Z' }, ...] }

const owner = { north: 'red' };                       // 卡片状态，例如来自 game-core
const colours = { red: '#c0392b', blue: '#2e86c1' };

const map = createMap({
  canvas: document.querySelector('#map'),
  data,
  lod: createLOD([{ enter: 2, leave: 1.6 }]),
  layers: [regionLayer({ fill: (r) => colours[owner[r.id]] ?? null, stroke: '#333' })],
  onPick: (ids) => { if (ids[0]) showRegionPanel(ids[0]); },
});
// 之后更新：owner.north = 'blue'; map.render();   离开时清理：map.destroy();
```

## API

### `createMap(options)`

创建画布地图、挂上触控和鼠标监听，并以分帧方式建立几何索引。缺少 `canvas`、`data.viewBox` 或 `data.regions` 会抛出 `TypeError`。

| 参数 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `canvas` | 是 | — | 目标 `<canvas>` 元素，会自动量测其 CSS 尺寸 |
| `data` | 是 | — | `{ viewBox: [x,y,w,h], regions: [{ id, path, label? }], reference?, adjacency? }`；开启 `boundaries` 时才需要 `adjacency` |
| `assetUrl` | 否 | — | `(key, purpose) => string`，加载手绘底图时必填，未传时忽略 `artwork` |
| `artwork` | 否 | `null` | 手绘底图配置 `{ descriptor: { key, sha256 }, layout: { bases, scales }, limits?, water? }` |
| `layers` | 否 | `['artwork', 'water']` | 绘制顺序，可放 `'artwork'`、`'water'` 或自定义 `{ draw(view) }` 图层；`draw` 返回 `false` 会延续到下一帧 |
| `background` | 否 | `'#e7e2d6'` | 画布底色 |
| `insets` | 否 | 全为 `0` | `() => { top, right, bottom, left }`，卡片界面遮住的 CSS 像素留白 |
| `lod` | 否 | 层级 `0` | `(zoom, previous) => level`，建议传入 `createLOD()` 的返回值 |
| `zoomRange` | 否 | `[0.5, 30]` | 相对于全图显示倍率的最小和最大缩放范围 |
| `fitPadding` | 否 | `1.35` | 调用 `fit()` 时的边界留白系数 |
| `initialView` | 否 | `'all'` | 初始视角，可传 `'all'` 或地区 ID 数组 |
| `maxDpr` | 否 | `2` | 设备像素比上限 |
| `maxPixels` | 否 | 底图模式 180 万 / 否则无上限 | 画布像素预算上限 |
| `boundaries` | 否 | `false` | 设为 `true` 时建立群组外框索引，供 `view.boundaries` 使用 |
| `onPick` | 否 | — | `(ids, { x, y }) => void`，单击地区或标记点时触发 |
| `onHover` | 否 | — | `(ids, { x, y } \| null) => void`，鼠标停驻 300 ms 触发，移开时带入 `([], null)` |

### 返回对象与图层 `view`

| 成员 | 说明 |
|---|---|
| `setCamera(c)`、`getCamera()` | 设置或读取当前镜头位置与缩放 |
| `fit(target)` | 把视角对准 `'all'` 或指定地区 ID 数组；手动调用后会停止自动重设视角 |
| `zoom(factor, x?, y?)` | 缩放镜头，`factor < 1` 为放大 |
| `resize(size?)` | 重新量测或指定画布尺寸 |
| `pick(x, y)` | 查询指定画布坐标命中的 ID 数组 |
| `render()` | 请求重绘画面 |
| `getState()` | 读取当前镜头、尺寸、DPR、层级、几何就绪状态和底图状态 |
| `destroy()` | 移除监听并释放资源 |

传给自定义图层 `draw(view)` 的 `view` 提供：`ctx`、`camera`、`scale`、`dpr`、`width`、`height`、`viewport`、`lod`、`frame`、`artwork`（底图是否已绘制）、`regions`、`paths`、`boxes`、`boundaries`、`visible(id)`、`toScreen([x, y])`、`world()`、`screen()`、`clipBounds()`，以及 `hit(id, x, y)`（登记半径 22 CSS px 的可点击标记点，优先于地区命中）。

### 常用辅助函数与常量

| 导出 | 说明 |
|---|---|
| `regionLayer(options)` | 创建地区着色和描边图层；`fill(region, view)` 返回颜色或 `null`（跳过）。铺在底图上默认用 `multiply`（透明度 `0.64`），传 `blend: null` 可不透明覆盖 |
| `createLOD(steps)` | 按升序 `{ enter, leave }` 门槛创建缩放细节层级函数 |
| `createLabelLayout(options)` | 计算可见群组的标签摆放位置（放领地内或拉最长 33 px 引线）；只做计算，由卡片绘制 |
| `createTextMeasure(ctx, font)` | 量测文字宽高并缓存；返回 `(text, size)`，传进 `place()` 的 `measure` 时包成 `(s) => m(name, s)` |
| `createBoundaries(options)` | 按邻接表把同群组相邻地区合并为单一外框路径 |
| `ensureResource(identity, options)`、`sameResource(a, b)` | 按素材键加载并校验地区 JSON（检查身份和 SHA-256，上限 1 MiB，并发调用共用下载） |
| `createCoordinateTransform(metadata, { proj })` | 搭配注入的投影引擎在经纬度和地图坐标之间换算 |
| `ringsOf`、`pointInRing`、`regionContains`、`crossesBox` | 地区多边形和线段几何工具 |
| `DEFAULT_WATER_STYLE`、`DEFAULT_LIMITS`、`DEFAULT_LABEL_THRESHOLD` | 默认水系样式、底图预算上限和标签门槛常量 |

## 常见问题

**地区形状可以使用曲线（贝塞尔曲线或圆弧）吗？**
不行。`path` 字符串只解析绝对坐标的 `M` / `L` 直线指令和 `Z` 闭合，坐标以逗号分隔（`x,y`）。曲线虽然能被画出来，但点选命中、标签摆放和群组外框计算都会出错。

**为什么地图刚加载时是空白的？**
为了避免阻塞页面，几何索引和绘制每次以约 6 ms 分帧进行。在所有地区完成索引、字体加载完成且画布尺寸大于 0 之前，地图会先保持空白。

**手绘底图加载失败会让整个地图无法使用吗？**
不会。底图清单、主底图或图砖发生哈希不符、尺寸错误或网络失败时，组件不会抛出异常；`getState().artwork.status` 会变为 `'unavailable'`，向量地区仍会正常绘制。

**手绘底图和图砖有哪些内存限制？**
默认最多保留 6 张图砖（核心 512 px 加 2 px 边界）、清单上限 96 KiB、初始加载上限 1.5 MB、单组图砖上限 1 MB、画布像素上限 180 万（超过会自动降低 DPR）。镜头静止 90 ms 后才会逐张抓取图砖。

**为什么双击放大时，`onPick` 也会触发一次？**
300 ms 内的双击会放大画面，但第一下点击当下就会发出 `onPick`。另外，通过 `view.hit()` 登记的标记点在每次重绘时都会清空，需要在图层绘制时重新登记。
