# 1850 年世界地图

只要十行左右的代码，就能在卡片里放进一张可以拖动、缩放、点击、换主人的 1850 年世界地图。组件内置 255 个地区、129 个势力、363 座城市，涵盖地形、河流湖泊，以及陆地和海上的相邻关系。地区、势力和城市的名称均提供繁体中文、简体中文、英文、日文、韩文五种语言，会随玩家的语言自动切换。这个组件基于 `community/map-render`（互动地图）构建，安装时会一并装好。

**什么时候用**：战略游戏、历史剧情、外交或战争推演，以及选择出身国家的画面。现代题材、需要精确国界的教学或研究，以及街道级地图都不适合；想画自己的地图，用 `community/map-render`。回合、经济、AI 和存档由你的卡片负责。

在手机上首次加载大约 600 KB，在手机模拟环境（CPU 降速 4 倍、网速 10 Mbps）下实测约 3 秒就能画完。玩家放大地图后，才会下载约 750 KB 的河流湖泊数据和更精细的地形。即使地形文件加载失败，地区、颜色和名称依然会照常显示，也能正常点击。组件约有 250 个文件，所以作者第一次执行 `hearthroom card push` 可能要等好几分钟；中断了就再执行一次，只会上传剩下的文件。

地图名称采用 1850 年前后通行的叫法，边界统一按 1850 年的实际控制加宗藩关系划分。这是面向游戏做的简化，不少界线只是接近当年位置，有些是直接切出来的直线，不能用作疆界考证，也不代表任何现代立场。

![放大到西欧的 1850 年世界地图，选中的是法兰西南部](media/preview.webp)

*放大到西欧的 1850 年世界地图，选中的是法兰西南部*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/world-map-1850 --dir my-game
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
hearthroom component add community/world-map-1850 --dir my-game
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
export async function start({ sdk, manifest, url, use }) {
  const { createWorldMap } = await use('world-map-1850');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<canvas style="display:block;width:100%;height:80vh;touch-action:none"></canvas><p style="margin:8px 12px">点一个地区</p>';
  const [canvas, note] = root.children;

  const map = await createWorldMap({
    canvas, manifest, url, use, sdk,
    onPick(region, power) {
      map.select(region?.id);
      note.textContent = region ? `${region.name}（${power?.name ?? '无主'}）` : '海洋';
    },
  });
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。`manifest`、`url` 和 `use` 直接转交给 `createWorldMap`，让它读取地图数据和互动地图组件。

`<canvas>` 一定要设置宽高，还要加 `touch-action:none`，手机上才能拖动。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：一张 1850 年世界地图。点击任意一个地区，地区会加上选中框，下方显示地区名称和所属势力；点到海洋时下方显示“海洋”。可以拖动平移，也可以用滚轮或双指缩放。

## API

### `createWorldMap(options)`

`createWorldMap(options)` 是异步函数（`async`），调用时要加 `await`，完成后返回地图对象。

| 选项 | 默认 | 说明 |
|---|---|---|
| `canvas` | 必填 | 要画在哪个 `<canvas>`。 |
| `manifest`、`url`、`use` | 必填 | 直接转交 `start()` 收到的参数。 |
| `sdk` | 无 | 用于跟随玩家的语言。 |
| `language` | 跟随 `sdk` 或浏览器 | 指定显示语言，可选 `'zh-Hant'`、`'zh-Hans'`、`'en'`、`'ja'`、`'ko'`。既没传 `sdk` 也没指定时，跟随浏览器语言。 |
| `owners` | 无 | 开局就要换主人的地区，格式为 `{ 地区代号: 势力代号 }`，也用来读取存档。 |
| `powers` | 无 | 新增或修改势力，格式为 `{ 代号: { name, color, capital } }`。`name` 可以是字符串，也可以是 `{ 'zh-Hant': …, en: … }`。 |
| `layers` | 全部开启 | 开局时要关闭的图层，例如 `{ cities: false }`。可用 `powers`（势力颜色）、`terrain`（地形）、`water`（河流湖泊）、`cities`（城市）、`names`（名称）。 |
| `view` | `'fill'` | 开场视野位置。`'fill'` 在竖屏下填满高度，在横屏下显示全图；也可以传入 `'all'`、势力代号、地区代号或地区代号数组。 |
| `insets()` | 无 | 四边被界面遮挡的像素数，返回 `{ top, right, bottom, left }`。 |
| `font` | 衬线字体 | 名称所用的字体，写法同 CSS 的 `font-family`。 |
| `onPick(region, power, { x, y, city, hits })` | 无 | 玩家点击地图时触发。点到海洋时 `region` 和 `power` 为 `null`，点到城市附近时 `city` 有值。`hits` 是点到的自定义标记代号，也就是 `draw` 里用 `view.hit(代号, x, y)` 登记的那些。 |
| `draw(view)` | 无 | 在最顶层画自己的内容，例如军队或路线。`view` 的用法见互动地图的“自己画的图层”。 |
| `era` | 无 | 换成其他年代的势力数据，格式同 `data/powers-1850.json`。 |
| `mapRender` | 无 | 不用 `use` 时，直接传入互动地图模块。 |

| 成员 | 说明 |
|---|---|
| `region(代号)` | 返回 `{ id, name, owner, indirect, areaKm2, land, sea, cities }`。`indirect` 表示是否画斜线，`land` 和 `sea` 是陆地与海上相邻的地区代号。 |
| `power(代号)` | 返回 `{ id, name, color, kind, relation, suzerain, capital, regions }`。`kind` 为 `'state'` 或 `'group'`，`relation` 为 `'dependency'`、`'tributary'` 或 `null`。 |
| `city(代号)` | 返回 `{ id, name, region, rank, port }`。 |
| `regionIds()`、`powerIds()` | 返回全部地区代号或势力代号。 |
| `neighbors(地区代号, { sea })` | 返回相邻地区代号，传入 `{ sea: false }` 时只算陆地相邻。 |
| `owner(地区代号)` | 返回所属势力代号，无主时为 `null`。 |
| `setOwner(地区, 势力代号)` | 换主人并重绘。地区可以是单个代号、代号数组，或写成 `setOwner({ 地区: 势力 })`；势力传 `null` 表示无主。 |
| `changes()` | 返回与开局不同的地区，可直接存档，下次通过 `owners` 传回。 |
| `select(地区代号或数组)` | 画出选中框，不传参数则取消选中。 |
| `show({ names: false })` | 开关图层。 |
| `setLanguage('ja')` | 切换语言，是异步函数（`async`）。 |
| `fit(目标)` | 将镜头对准 `'all'`、`'fill'`、势力、地区或一组地区。势力有海外领地时会一并框入。 |
| `render()` | 重绘地图。`draw` 用到的数据变化时调用。 |
| `map` | 底层的互动地图对象，需要使用 `zoom`、`getCamera` 等功能时访问。 |
| `destroy()` | 移除监听。 |

### 换主人与存档

游戏进行中更改领土归属后，调用 `changes()` 就能拿到和开局不同的地区列表。把这份数据存下来，下次创建地图时传入 `owners` 即可恢复进度。

```js
map.setOwner(['korea', 'ryukyu'], 'japan');

const saved = map.changes();

map.destroy();
const restored = await createWorldMap({
  canvas, manifest, url, use, sdk,
  owners: saved,
});
```

## 换成别的年代

内置地理数据里不含年份，想做其他年代，只要准备一份新的势力数据并通过 `era` 选项传入即可。格式与 `data/powers-1850.json` 相同：

```json
{
  "version": 1,
  "year": 1900,
  "powers": [
    {
      "id": "example",
      "name": "示例势力",
      "color": "#4a7fc1",
      "kind": "state",
      "capital": "city-id",
      "relation": null,
      "suzerain": null
    }
  ],
  "owners": { "region-id": "example" },
  "dependencies": { "region-id": "suzerain-id" }
}
```

`owners` 里每个地区都要指定主人；`dependencies` 没有内容时写 `{}`。`powers` 中的 `capital`、`relation` 和 `suzerain` 可以省略。地区和城市的名称仍沿用 1850 年的叫法。

## 错误处理

| 情况 | 原因与处理 |
|---|---|
| `… is not in the card's asset list` | 素材清单还没更新，运行 `hearthroom media manifest`。 |
| `there is no region` / `no power` | 代号写错了，整批操作都不会生效。如果是自定义的新势力，要先写进 `powers`。 |
| `could not be downloaded` | 文件下载失败并抛出错误，可以重新调用一次。 |
| `pass use from start()…` | 调用 `createWorldMap` 时没有传入 `use`。 |
| `map.map.getState().artwork.status` 是 `'unavailable'` | 地形文件加载失败，其余地区、颜色和名称照常显示。 |
| 地图一片空白 | `<canvas>` 没有高度。 |

## 常见问题

**为什么有些地方有斜线？**
全球统一用同一种斜线表示“没有单一国家直接统治”的地区，包括诸民族与诸政体、属国、朝贡国，以及以藩属方式持有的地区。属国使用宗主国的颜色，朝贡国使用自己的颜色。地区换主人后，藩属的斜线就会消失。

**为什么有些城市没有名字？**
放大地图就会出现。画面太挤时，会优先显示首都。

**可以改势力的颜色吗？**
可以。创建地图时在 `powers` 里指定新颜色即可，例如 `powers: { qing: { color: '#…' } }`。

**地区和势力的代号去哪里查？**
可以调用 `regionIds()` 和 `powerIds()` 打印出来看，也可以直接查看组件里的 `data/names.zh-Hans.json` 和 `data/powers-1850.json`。

**地图的数据来源是什么？**
自然地理采用 Natural Earth 公有领域数据，地形采用 NOAA ETOPO 2022（CC0），城市的史料来源列在 `SOURCES.md`。地图不得用于导航，也不担保准确。
