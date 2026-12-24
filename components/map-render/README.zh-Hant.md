# 互動地圖

在 `<canvas>` 上畫一張地圖，玩家可以拖曳、縮放、點選地區。每個地區是什麼形狀、什麼顏色由你提供；想要精細的地形，也可以在底下鋪自己的底圖。

它不附地圖資料，也不會替你寫上地名，但有函式幫你算地名放哪裡最清楚。

**什麼時候用**：勢力圖、城鎮地圖、選關地圖這類要點選地區的畫面。只有幾個固定按鈕的場景圖，用一般網頁按鈕就好。要會動的角色和碰撞，用 `official/engine-phaser`。

![用 map-render 畫的勢力地圖，選中的地區有外框](media/cover.webp)

*用 map-render 畫的勢力地圖，選中的地區有外框*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/map-render --dir my-game
hearthroom media manifest my-game
```

接著設定三個檔案。每張卡片只要做一次，之後再裝別的組件不用重做。

1. `rules.json`：沒有這個檔案，就用最小範例裡的整份內容；已經有的話，把 `game-launch` 那條加進 `rules`，並把 `pageMode` 設成 `sandbox`。原本是 `classic` 的話，改完要再看一次原有的樣式。
2. `welcome.md`：加一行 `⟦hearthroom-game-launch⟧`，玩家看不到它。有備選開場白時，每一則都要加。
3. `assets/game/main.mjs`：放你的程式，寫法照最小範例。範例裡還有 `contexts/` 的檔案或 `card.json` 的工具時，也要一起放進來。

三個檔案放好後，更新素材清單再打開預覽。之後 `assets/` 裡的檔案有增減或修改，也要重做這一步：

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

出現 `Cannot read properties of undefined (reading 'url')`，就是素材清單還沒更新。開場白露出 `⟦hearthroom-game-launch⟧` 時，先看 `rules.json` 有沒有 `game-launch` 那條，再更新素材清單。檢查現有的卡片用 `hearthroom card check`；`game check` 只適用 `game init` 建的卡。

還沒有 `hearthroom` 指令的話，見[安裝說明](https://cli.hearthroom.club/zh-Hant/)。

## 最小範例

照下面四步，從空資料夾做到在本機預覽裡跑起來，過程不花積分。

**1. 建一張新卡，並安裝組件。**

```sh
hearthroom game init my-game --engine dom --language zh-Hant
hearthroom component add community/map-render --dir my-game
```

**2. 把 `my-game/rules.json` 整份換成下面的內容。** 這條規則負責啟動你的程式，只要設定一次。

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

**3. 新增 `my-game/assets/game/main.mjs`，貼上這段程式。**

```js
export async function start({ sdk, use }) {
  const { createMap, regionLayer } = await use('map-render');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<canvas style="display:block;width:100%;height:60vh;touch-action:none"></canvas><p>點一個地區</p>';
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
    onPick: (ids) => { note.textContent = names[ids[0]] ?? '點一個地區'; },
  });
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。`viewBox` 是整張圖的範圍，`path` 是地區的外框，寫成 `Mx,yLx,y…Z`：座標用逗號隔開，每一點前面都要有 `L`，字母和數字之間不能有空格。兩個相鄰地區用同樣的座標，邊界就會接得剛好。

`<canvas>` 一定要設定寬高，還要加 `touch-action:none`，手機上才能拖曳。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：三塊不同顏色的地區。點其中一塊，下方顯示它的名字；可以拖曳，也可以用滾輪或雙指縮放。

## API

### `createMap(options)`

| 選項 | 預設 | 說明 |
|---|---|---|
| `canvas` | 必填 | 要畫在哪個 `<canvas>`。 |
| `data` | 必填 | `{ viewBox: [x, y, 寬, 高], regions: [{ id, path, label }] }`。`label` 是地名建議位置，選填。 |
| `layers` | 只有底圖 | 要畫的圖層，由下到上。地區上色用 `regionLayer()`，也可以放 `{ draw(view) }` 自己畫。 |
| `onPick(ids, { x, y })` | 無 | 玩家點地圖。點到空白時 `ids` 是空陣列。 |
| `onHover(ids, point)` | 無 | 滑鼠停在地區上。 |
| `background` | `'#e7e2d6'` | 地區以外的底色。 |
| `initialView` | `'all'` | 一開始看哪裡，可以給一組地區代號。 |
| `zoomRange` | `[0.5, 30]` | 能縮放的範圍，1 是整張圖剛好放滿。 |
| `fitPadding` | `1.35` | 對準某幾個地區時的留白。 |
| `insets()` | 0 | 四邊被其他介面蓋住多少，回傳 `{ top, right, bottom, left }`。 |
| `lod(zoom, previous)` | 固定 0 | 依縮放決定細節等級，用 `createLOD()` 建立。 |
| `boundaries` | `false` | 要畫一群地區的共同外框時設 `true`。 |
| `artwork`、`assetUrl` | 無 | 自備的底圖與圖磚。 |
| `maxDpr`、`maxPixels` | `2`、不限（有底圖時約 180 萬像素） | 限制畫布解析度，手機跑不動時調低。 |

| 成員 | 說明 |
|---|---|
| `fit('all' 或地區代號陣列)` | 把鏡頭移到剛好看得到。 |
| `zoom(倍率, x?, y?)` | 縮放。`zoom(0.5)` 放大成兩倍，`zoom(2)` 縮小成一半。 |
| `getCamera()`、`setCamera({ x, y, w })` | 讀寫鏡頭位置。 |
| `pick(x, y)` | 這個位置是哪個地區，回傳代號陣列。 |
| `render()` | 重畫一次。顏色改變後要自己呼叫。 |
| `resize({ width, height })` | 指定尺寸。平常會自動跟著元素大小。 |
| `getState()`、`destroy()` | 目前狀態、移除監聽。 |

### `regionLayer(options)`

| 選項 | 預設 | 說明 |
|---|---|---|
| `fill(region, view)` | 無 | 回傳這個地區的顏色，不回傳就不畫。 |
| `stroke`、`width` | 無、`0.55` | 外框顏色與粗細。 |
| `blend` | 半透明疊色 | 有底圖時怎麼混合，`null` 是完全蓋住。 |

### 自己畫的圖層

`draw(view)` 收到：`ctx`、`camera`、`scale`、`width`、`height`、`lod`、`regions`、`paths`、`boundaries`，以及這些函式：

| 函式 | 說明 |
|---|---|
| `view.toScreen([x, y])` | 地圖座標換成畫面位置。 |
| `view.screen()`、`view.world()` | 切換成用畫面或地圖座標畫。 |
| `view.visible(id)` | 這個地區現在看不看得到。 |
| `view.hit(id, x, y)` | 登記一個可以點的標記，半徑 22 像素。 |
| `view.boundaries.update(groupOf).outline(id)` | 取得一群地區的外框，是一組 `{ path }`，逐一用 `ctx.stroke(path)` 畫出來。要先開 `boundaries`。 |

### 其他函式

| 函式 | 說明 |
|---|---|
| `createLOD([{ enter, leave }])` | 建立 `lod` 選項。 |
| `createLabelLayout(options?)` | 算地名放哪裡：先 `prepare()`，再對每一組呼叫 `place()`。放不下時會說明原因。 |
| `createTextMeasure(ctx, font)` | 量文字大小給上面用。`font` 是函式，例如 `(size) => size + 'px sans-serif'`。 |
| `createBoundaries(options?)` | 單獨計算共同外框。 |
| `ringsOf`、`pointInRing`、`regionContains`、`crossesBox` | 幾何計算。 |
| `createCoordinateTransform(meta, { proj })` | 經緯度換成地圖座標，要自備 `mproj`。 |
| `ensureResource(identity, options)`、`sameResource(a, b)` | 下載並核對大型地圖資料。 |

底圖相關還有 `createArtwork`、`validateManifest`、`selectTiles`、`unpackHydro`、`viewportFor`，以及預設值 `DEFAULT_LIMITS`、`DEFAULT_LABEL_THRESHOLD`、`DEFAULT_WATER_STYLE`。

## 錯誤處理

| 情況 | 原因與處理 |
|---|---|
| `createMap: canvas and data { viewBox, regions } are required` | 少了畫布、範圍或地區。先確認 `<canvas>` 已經在頁面上。 |
| 地區沒有出現 | `path` 的座標用了空格而不是逗號，或沒有任何圖層替它上色。 |
| 看得到卻點不到 | `path` 省略了 `L`、字母後面多了空格，或用了 `H`、`V`、小寫字母。改成每一點都寫 `Lx,y`。 |
| `getState().artwork.status` 是 `'unavailable'` | 底圖清單或第一張底圖載入失敗。地區照常顯示，可以點。 |
| `ensureResource` 丟出 `MAP_MISMATCH`、`MAP_NETWORK`、`MAP_STALE` | 內容與登記的不符、下載失敗、載完時已經不需要。 |

`draw` 和 `fill` 裡的錯誤會直接往外丟，那一次就不會畫完。

## 限制與常見問題

**可以用曲線嗎？**
不行，只能用直線。先在繪圖軟體把曲線轉成多一點的折線。

**手機轉成橫的，為什麼沒有重新對準？**
它只在第一次自動對準，之後保留玩家看的位置。想重新看全圖，在轉向時呼叫 `fit('all')`。

**傳了 `layers`，底圖就不見了？**
`layers` 會整個取代預設。要底圖就寫成 `['artwork', 'water', regionLayer(…)]`。

**底圖有大小限制嗎？**
一次最多用 6 張圖磚，清單、底圖、水面和圖磚加起來 1.5 MB 以內，其中圖磚 1 MB 以內。超過就不顯示底圖。

**離開時要做什麼？**
呼叫 `destroy()`。
