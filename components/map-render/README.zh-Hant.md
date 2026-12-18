# 互動地區地圖

這個組件（`community/map-render`）在 `<canvas>` 上畫出可互動的地區地圖（國家、省份、行政區或房間）。玩家可以用手指拖曳、雙指或滾輪縮放、點選地區，在電腦上還能用滑鼠懸停預覽。地區形狀、含意和配色由卡片決定；鏡頭、觸控滑鼠操作、點擊命中判定和分幀繪製（避免頁面卡頓）都由組件代管。

需要更細緻的畫面時，可以鋪上經過驗證的手繪底圖（放大時自動載入更清晰的分塊圖磚與河流湖泊），也能把同一陣營的多個地區合併畫出外框，並計算不互相重疊的名稱標籤位置。

**什麼時候用**：適合策略、領土爭奪、旅行或區域探索類卡片，尤其是需要流暢手機操作的地圖。如果是格子地圖或角色精靈圖遊戲，改用 `official/engine-phaser` 或 `official/engine-three`；只需要一張靜態圖片時，直接用 `<img>` 更簡單。

![使用 community/map-render 繪製的勢力著色、選取外框與地區標籤互動地圖](media/preview.webp)

*使用 `community/map-render` 繪製的勢力著色、選取外框與地區標籤互動地圖*

## 安裝

```sh
hearthroom component add community/map-render --dir my-game
hearthroom media manifest my-game
```

這個組件不依賴 `official/game-core`，可以單獨使用，也能搭配任何遊戲狀態。跑完第二行後，在素材清單裡幫 `dist/index.mjs` 取個短鍵名（例如 `map-render`），方便在程式裡引用。

## 最小範例

```js
const { createMap, regionLayer, createLOD } = await import(url('map-render'));

// 地區資料也可用 ensureResource() 載入並驗證
const data = await (await fetch(url('regions'))).json();
// data = { viewBox: [0, 0, 1000, 600], regions: [{ id: 'north', path: 'M0,0L500,0L500,300L0,300Z' }, ...] }

const owner = { north: 'red' };                       // 卡片狀態，例如來自 game-core
const colours = { red: '#c0392b', blue: '#2e86c1' };

const map = createMap({
  canvas: document.querySelector('#map'),
  data,
  lod: createLOD([{ enter: 2, leave: 1.6 }]),
  layers: [regionLayer({ fill: (r) => colours[owner[r.id]] ?? null, stroke: '#333' })],
  onPick: (ids) => { if (ids[0]) showRegionPanel(ids[0]); },
});
// 之後更新：owner.north = 'blue'; map.render();   離開時清理：map.destroy();
```

## API

### `createMap(options)`

建立畫布地圖、掛上觸控與滑鼠監聽，並以分幀方式建立幾何索引。缺少 `canvas`、`data.viewBox` 或 `data.regions` 會拋出 `TypeError`。

| 參數 | 必填 | 預設值 | 說明 |
|---|---|---|---|
| `canvas` | 是 | — | 目標 `<canvas>` 元素，會自動量測其 CSS 尺寸 |
| `data` | 是 | — | `{ viewBox: [x,y,w,h], regions: [{ id, path, label? }], reference?, adjacency? }`；開啟 `boundaries` 時才需要 `adjacency` |
| `assetUrl` | 否 | — | `(key, purpose) => string`，載入手繪底圖時必填，未傳時忽略 `artwork` |
| `artwork` | 否 | `null` | 手繪底圖設定 `{ descriptor: { key, sha256 }, layout: { bases, scales }, limits?, water? }` |
| `layers` | 否 | `['artwork', 'water']` | 繪製順序，可放 `'artwork'`、`'water'` 或自訂 `{ draw(view) }` 圖層；`draw` 回傳 `false` 會延續到下一幀 |
| `background` | 否 | `'#e7e2d6'` | 畫布底色 |
| `insets` | 否 | 全為 `0` | `() => { top, right, bottom, left }`，卡片介面遮住的 CSS 像素留白 |
| `lod` | 否 | 層級 `0` | `(zoom, previous) => level`，建議傳入 `createLOD()` 的回傳值 |
| `zoomRange` | 否 | `[0.5, 30]` | 相對於全圖顯示倍率的最小與最大縮放範圍 |
| `fitPadding` | 否 | `1.35` | 呼叫 `fit()` 時的邊界留白係數 |
| `initialView` | 否 | `'all'` | 初始視角，可傳 `'all'` 或地區 ID 陣列 |
| `maxDpr` | 否 | `2` | 裝置像素比上限 |
| `maxPixels` | 否 | 底圖模式 180 萬／否則無上限 | 畫布像素預算上限 |
| `boundaries` | 否 | `false` | 設為 `true` 時建立群組外框索引，供 `view.boundaries` 使用 |
| `onPick` | 否 | — | `(ids, { x, y }) => void`，單擊地區或標記點時觸發 |
| `onHover` | 否 | — | `(ids, { x, y } \| null) => void`，滑鼠停駐 300 ms 觸發，移開時帶入 `([], null)` |

### 回傳物件與圖層 `view`

| 成員 | 說明 |
|---|---|
| `setCamera(c)`、`getCamera()` | 設定或讀取目前鏡頭位置與縮放 |
| `fit(target)` | 把視角對準 `'all'` 或指定地區 ID 陣列；手動呼叫後會停止自動重設視角 |
| `zoom(factor, x?, y?)` | 縮放鏡頭，`factor < 1` 為放大 |
| `resize(size?)` | 重新量測或指定畫布尺寸 |
| `pick(x, y)` | 查詢指定畫布座標命中的 ID 陣列 |
| `render()` | 請求重繪畫面 |
| `getState()` | 讀取目前鏡頭、尺寸、DPR、層級、幾何就緒狀態與底圖狀態 |
| `destroy()` | 移除監聽並釋放資源 |

傳給自訂圖層 `draw(view)` 的 `view` 提供：`ctx`、`camera`、`scale`、`dpr`、`width`、`height`、`viewport`、`lod`、`frame`、`artwork`（底圖是否已繪製）、`regions`、`paths`、`boxes`、`boundaries`、`visible(id)`、`toScreen([x, y])`、`world()`、`screen()`、`clipBounds()`，以及 `hit(id, x, y)`（登記半徑 22 CSS px 的可點擊標記點，優先於地區命中）。

### 常用輔助函式與常數

| 匯出 | 說明 |
|---|---|
| `regionLayer(options)` | 建立地區著色與描邊圖層；`fill(region, view)` 回傳顏色或 `null`（略過）。鋪在底圖上預設用 `multiply`（透明度 `0.64`），傳 `blend: null` 可不透明覆蓋 |
| `createLOD(steps)` | 依升序 `{ enter, leave }` 門檻建立縮放細節層級函式 |
| `createLabelLayout(options)` | 計算可見群組的標籤擺放位置（放領地內或拉最長 33 px 引線）；只做計算，由卡片繪製 |
| `createTextMeasure(ctx, font)` | 量測文字寬高並快取；回傳 `(text, size)`，傳進 `place()` 的 `measure` 時包成 `(s) => m(name, s)` |
| `createBoundaries(options)` | 依鄰接表把同群組相鄰地區合併為單一外框路徑 |
| `ensureResource(identity, options)`、`sameResource(a, b)` | 依素材鍵載入並驗證地區 JSON（檢查身分與 SHA-256，上限 1 MiB，並發呼叫共用下載） |
| `createCoordinateTransform(metadata, { proj })` | 搭配注入的投影引擎在經緯度與地圖座標之間換算 |
| `ringsOf`、`pointInRing`、`regionContains`、`crossesBox` | 地區多邊形與線段幾何工具 |
| `DEFAULT_WATER_STYLE`、`DEFAULT_LIMITS`、`DEFAULT_LABEL_THRESHOLD` | 預設水系樣式、底圖預算上限與標籤門檻常數 |

## 常見問題

**地區形狀可以使用曲線（貝茲曲線或圓弧）嗎？**
不行。`path` 字串只解析絕對座標的 `M`／`L` 直線指令與 `Z` 閉合，座標以逗號分隔（`x,y`）。曲線雖然能被畫出來，但點選命中、標籤擺放和群組外框計算都會出錯。

**為什麼地圖剛載入時是空白的？**
為了避免阻塞頁面，幾何索引與繪製每次以約 6 ms 分幀進行。在所有地區完成索引、字型載入完成且畫布尺寸大於 0 之前，地圖會先保持空白。

**手繪底圖載入失敗會讓整個地圖無法使用嗎？**
不會。底圖清單、主底圖或圖磚發生雜湊不符、尺寸錯誤或網路失敗時，組件不會拋出例外；`getState().artwork.status` 會變為 `'unavailable'`，向量地區仍會正常繪製。

**手繪底圖與圖磚有哪些記憶體限制？**
預設最多保留 6 張圖磚（核心 512 px 加 2 px 邊界）、清單上限 96 KiB、初始載入上限 1.5 MB、單組圖磚上限 1 MB、畫布像素上限 180 萬（超過會自動降低 DPR）。鏡頭靜止 90 ms 後才會逐張抓取圖磚。

**為什麼雙擊放大時，`onPick` 也會觸發一次？**
300 ms 內的雙擊會放大畫面，但第一下點擊當下就會送出 `onPick`。另外，透過 `view.hit()` 登記的標記點在每次重繪時都會清空，需要在圖層繪製時重新登記。
