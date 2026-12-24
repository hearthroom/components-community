# 互动地图

在 `<canvas>` 上画一张地图，玩家可以拖动、缩放、点击地区。每个地区是什么形状、什么颜色由你提供；想要精细的地形，也可以在底下铺自己的底图。

它不附地图数据，也不会帮你写上地名，但有函数帮你算地名放哪里最清楚。

**什么时候用**：势力图、城镇地图、选关地图这类要点击地区的画面。只有几个固定按钮的场景图，用普通网页按钮就好。要会动的角色和碰撞，用 `official/engine-phaser`。

![用 map-render 画的势力地图，选中的地区有外框](media/cover.webp)

*用 map-render 画的势力地图，选中的地区有外框*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/map-render --dir my-game
hearthroom media manifest my-game
```

接着设置三个文件。每张卡片只要做一次，之后再装别的组件不用重做。

1. `rules.json`：没有这个文件，就用最小示例里的整份内容；已经有的话，把 `game-launch` 那条加进 `rules`，并把 `pageMode` 设为 `sandbox`。原来是 `classic` 的话，改完要再看一遍原有的样式。
2. `welcome.md`：加一行 `⟦hearthroom-game-launch⟧`，玩家看不到它。有备选开场白时，每一条都要加。
3. `assets/game/main.mjs`：放你的代码，写法照最小示例。示例里还有 `contexts/` 的文件或 `card.json` 的工具时，也要一起放进来。

三个文件放好后，更新素材清单再打开预览。之后 `assets/` 里的文件有增减或修改，也要重做这一步：

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

出现 `Cannot read properties of undefined (reading 'url')`，就是素材清单还没更新。开场白露出 `⟦hearthroom-game-launch⟧` 时，先看 `rules.json` 有没有 `game-launch` 那条，再更新素材清单。检查现有的卡片用 `hearthroom card check`；`game check` 只适用于 `game init` 建的卡。

还没有 `hearthroom` 命令的话，见[安装说明](https://cli.hearthroom.club/zh-Hans/)。

## 最小示例

照下面四步，从空文件夹做到在本机预览里跑起来，过程不花积分。

**1. 新建一张卡，并安装组件。**

```sh
hearthroom game init my-game --engine dom --language zh-Hans
hearthroom component add community/map-render --dir my-game
```

**2. 把 `my-game/rules.json` 整份换成下面的内容。** 这条规则负责启动你的程序，只要设置一次。

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "Launch game",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

**3. 新建 `my-game/assets/game/main.mjs`，粘贴这段代码。**

```js
export async function start({ sdk, use }) {
  const { createMap, regionLayer } = await use('map-render');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<canvas style="display:block;width:100%;height:60vh;touch-action:none"></canvas><p>点一个地区</p>';
  const [canvas, note] = root.children;

  const names = { north: '霜岩堡', west: '碧林原', east: '金砂岬' };
  const colors = { north: '#4a7fc1', west: '#2f9d77', east: '#d9793a' };

  createMap({
    canvas,
    background: '#14233c',
    data: {
      viewBox: [0, 0, 200, 120],
      regions: [
        { id: 'north', path: 'M20,10L180,10L150,50L50,50Z' },
        { id: 'west', path: 'M50,50L100,50L100,110L20,110Z' },
        { id: 'east', path: 'M100,50L150,50L180,110L100,110Z' },
      ],
    },
    layers: [regionLayer({ fill: (region) => colors[region.id], stroke: '#fff', width: 1.5 })],
    onPick: (ids) => { note.textContent = names[ids[0]] ?? '点一个地区'; },
  });
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。`viewBox` 是整张图的范围，`path` 是地区的外框，写成 `Mx,yLx,y…Z`：坐标用逗号隔开，每一点前面都要有 `L`，字母和数字之间不能有空格。两个相邻地区用同样的坐标，边界就会接得刚好。

`<canvas>` 一定要设置宽高，还要加 `touch-action:none`，手机上才能拖动。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：三块不同颜色的地区。点其中一块，下方显示它的名字；可以拖动，也可以用滚轮或双指缩放。

## API

### `createMap(options)`

| 选项 | 默认 | 说明 |
|---|---|---|
| `canvas` | 必填 | 要画在哪个 `<canvas>`。 |
| `data` | 必填 | `{ viewBox: [x, y, 宽, 高], regions: [{ id, path, label }] }`。`label` 是地名建议位置，选填。 |
| `layers` | 只有底图 | 要画的图层，由下到上。地区上色用 `regionLayer()`，也可以放 `{ draw(view) }` 自己画。 |
| `onPick(ids, { x, y })` | 无 | 玩家点地图。点到空白时 `ids` 是空数组。 |
| `onHover(ids, point)` | 无 | 鼠标停在地区上。 |
| `background` | `'#e7e2d6'` | 地区以外的底色。 |
| `initialView` | `'all'` | 一开始看哪里，可以给一组地区代号。 |
| `zoomRange` | `[0.5, 30]` | 能缩放的范围，1 是整张图刚好放满。 |
| `fitPadding` | `1.35` | 对准某几个地区时的留白。 |
| `insets()` | 0 | 四边被其他界面盖住多少，返回 `{ top, right, bottom, left }`。 |
| `lod(zoom, previous)` | 固定 0 | 根据缩放决定细节等级，用 `createLOD()` 创建。 |
| `boundaries` | `false` | 要画一群地区的共同外框时设 `true`。 |
| `artwork`、`assetUrl` | 无 | 自备的底图与瓦片图。 |
| `maxDpr`、`maxPixels` | `2`、不限（有底图时约 180 万像素） | 限制画布分辨率，手机卡顿时调低。 |

| 成员 | 说明 |
|---|---|
| `fit('all' 或地区代号数组)` | 把镜头移到刚好看得到。 |
| `zoom(倍率, x?, y?)` | 缩放。`zoom(0.5)` 放大到两倍，`zoom(2)` 缩小成一半。 |
| `getCamera()`、`setCamera({ x, y, w })` | 读写镜头位置。 |
| `pick(x, y)` | 这个位置是哪个地区，返回代号数组。 |
| `render()` | 重画一次。颜色改变后要自己调用。 |
| `resize({ width, height })` | 指定尺寸。平常会自动跟着元素大小。 |
| `getState()`、`destroy()` | 当前状态、移除监听。 |

### `regionLayer(options)`

| 选项 | 默认 | 说明 |
|---|---|---|
| `fill(region, view)` | 无 | 返回这个地区的颜色，不返回就不画。 |
| `stroke`、`width` | 无、`0.55` | 外框颜色与粗细。 |
| `blend` | 半透明叠色 | 有底图时怎么混合，`null` 是完全盖住。 |

### 自己画的图层

`draw(view)` 收到：`ctx`、`camera`、`scale`、`width`、`height`、`lod`、`regions`、`paths`、`boundaries`，以及这些函数：

| 函数 | 说明 |
|---|---|
| `view.toScreen([x, y])` | 地图坐标换成画面位置。 |
| `view.screen()`、`view.world()` | 切换成用画面或地图坐标画。 |
| `view.visible(id)` | 这个地区现在看不看得到。 |
| `view.hit(id, x, y)` | 登记一个可以点的标记，半径 22 像素。 |
| `view.boundaries.update(groupOf).outline(id)` | 取得一群地区的外框，是一组 `{ path }`，逐一用 `ctx.stroke(path)` 画出来。要先开启 `boundaries`。 |

### 其他函数

| 函数 | 说明 |
|---|---|
| `createLOD([{ enter, leave }])` | 创建 `lod` 选项。 |
| `createLabelLayout(options?)` | 算地名放哪里：先 `prepare()`，再对每一组调用 `place()`。放不下时会说明原因。 |
| `createTextMeasure(ctx, font)` | 量文字大小给上面用。`font` 是函数，例如 `(size) => size + 'px sans-serif'`。 |
| `createBoundaries(options?)` | 单独计算共同外框。 |
| `ringsOf`、`pointInRing`、`regionContains`、`crossesBox` | 几何计算。 |
| `createCoordinateTransform(meta, { proj })` | 经纬度换成地图坐标，要自备 `mproj`。 |
| `ensureResource(identity, options)`、`sameResource(a, b)` | 下载并核对大型地图数据。 |

底图相关还有 `createArtwork`、`validateManifest`、`selectTiles`、`unpackHydro`、`viewportFor`，以及默认值 `DEFAULT_LIMITS`、`DEFAULT_LABEL_THRESHOLD`、`DEFAULT_WATER_STYLE`。

## 错误处理

| 情况 | 原因与处理 |
|---|---|
| `createMap: canvas and data { viewBox, regions } are required` | 少了画布、范围或地区。先确认 `<canvas>` 已经在页面上。 |
| 地区没有出现 | `path` 的坐标用了空格而不是逗号，或没有任何图层给它上色。 |
| 看得到却点不到 | `path` 省略了 `L`、字母后面多了空格，或用了 `H`、`V`、小写字母。改成每一点都写 `Lx,y`。 |
| `getState().artwork.status` 是 `'unavailable'` | 底图清单或第一张底图加载失败。地区照常显示，可以点。 |
| `ensureResource` 抛出 `MAP_MISMATCH`、`MAP_NETWORK`、`MAP_STALE` | 内容与登记的不符、下载失败、加载完时已经不需要。 |

`draw` 和 `fill` 里的错误会直接往外抛，那一次就不会画完。

## 限制与常见问题

**可以用曲线吗？**
不行，只能用直线。先在绘图软件把曲线转成多一点的折线。

**手机转成横的，为什么没有重新对准？**
它只在第一次自动对准，之后保留玩家看的位置。想重新看全图，在转向时调用 `fit('all')`。

**传了 `layers`，底图就不见了？**
`layers` 会整个替换默认值。要底图就写成 `['artwork', 'water', regionLayer(…)]`。

**底图有大小限制吗？**
一次最多用 6 张瓦片图，清单、底图、水面和瓦片图加起来 1.5 MB 以内，其中瓦片图 1 MB 以内。超过就不显示底图。

**离开时要做什么？**
调用 `destroy()`。
