# 1850 年世界地圖

只要十行左右的程式，就能在卡片裡放上一張可以拖曳、縮放、點選、換主人的 1850 年世界地圖。組件內含 255 個地區、129 個勢力、363 座城市、地形、河流湖泊，以及陸地與海上的相鄰關係。地區、勢力與城市的名稱都有繁體中文、簡體中文、英文、日文、韓文五種語言，會跟著玩家的語言自動切換。這個組件建立在 `community/map-render`（互動地圖）上，安裝時會一起裝好。

**什麼時候用**：戰略遊戲、歷史劇情、外交或戰爭推演，以及選擇出身國家的畫面。現代題材、需要精確國界的教學或研究，以及街道等級的地圖都不適合；想畫自己的地圖，用 `community/map-render`。回合、經濟、AI 與存檔要由你的卡片負責。

在手機上第一次載入大約 600 KB，於一支手機模擬環境（CPU 降速 4 倍、網速 10 Mbps）實測約 3 秒就能畫完。玩家放大地圖後，才會下載約 750 KB 的河流湖泊資料與更細的地形。如果地形檔載入失敗，地區、顏色與名稱依然會照常顯示，也能正常點選。組件約有 250 個檔案，所以作者第一次執行 `hearthroom card push` 可能要等好幾分鐘；中斷了就再執行一次，只會上傳剩下的檔案。

地圖的名稱採 1850 年前後通行的叫法，邊界則統一遵循 1850 年的實際控制加上宗藩關係。這是為了遊戲做的簡化，很多邊線只是接近當年的位置，有些是直接切出來的直線，不能當成疆界考證，也不代表任何現代立場。

![放大到西歐的 1850 年世界地圖，選中的是法蘭西南部](media/preview.webp)

*放大到西歐的 1850 年世界地圖，選中的是法蘭西南部*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/world-map-1850 --dir my-game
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
hearthroom component add community/world-map-1850 --dir my-game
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
export async function start({ sdk, manifest, url, use }) {
  const { createWorldMap } = await use('world-map-1850');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<canvas style="display:block;width:100%;height:80vh;touch-action:none"></canvas><p style="margin:8px 12px">點一個地區</p>';
  const [canvas, note] = root.children;

  const map = await createWorldMap({
    canvas, manifest, url, use, sdk,
    onPick(region, power) {
      map.select(region?.id);
      note.textContent = region ? `${region.name}（${power?.name ?? '無主'}）` : '海洋';
    },
  });
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。`manifest`、`url` 和 `use` 直接轉交給 `createWorldMap`，讓它讀取地圖資料與互動地圖組件。

`<canvas>` 一定要設定寬高，還要加 `touch-action:none`，手機上才能拖曳。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：一張 1850 年世界地圖。點選任何一個地區，地區會加上選取框，下方會顯示地區名稱和所屬勢力；點到海洋時下方顯示「海洋」。可以拖曳移動，也可以用滾輪或雙指縮放。

## API

### `createWorldMap(options)`

`createWorldMap(options)` 是非同步函式（`async`），呼叫時要加 `await`，完成後會回傳地圖物件。

| 選項 | 預設 | 說明 |
|---|---|---|
| `canvas` | 必填 | 要畫在哪個 `<canvas>`。 |
| `manifest`、`url`、`use` | 必填 | 直接轉交 `start()` 收到的參數。 |
| `sdk` | 無 | 用來跟著玩家的語言。 |
| `language` | 跟著 `sdk` 或瀏覽器 | 指定顯示語言，可用 `'zh-Hant'`、`'zh-Hans'`、`'en'`、`'ja'`、`'ko'`。沒給 `sdk` 也沒指定時跟著瀏覽器。 |
| `owners` | 無 | 開局就要換的主人，格式為 `{ 地區代號: 勢力代號 }`，也用來讀回存檔。 |
| `powers` | 無 | 新增或改寫勢力，格式為 `{ 代號: { name, color, capital } }`。`name` 可以是字串，或是 `{ 'zh-Hant': …, en: … }`。 |
| `layers` | 全部開啟 | 一開始要關掉的圖層，例如 `{ cities: false }`。可用 `powers`（勢力顏色）、`terrain`（地形）、`water`（河流湖泊）、`cities`（城市）、`names`（名稱）。 |
| `view` | `'fill'` | 開場看哪裡。`'fill'` 在直式畫面填滿高度，在橫式畫面看全圖；也可以給 `'all'`、勢力代號、地區代號或地區代號陣列。 |
| `insets()` | 無 | 四邊被介面蓋住多少像素，回傳 `{ top, right, bottom, left }`。 |
| `font` | 襯線字型 | 名稱的字型，寫法同 CSS 的 `font-family`。 |
| `onPick(region, power, { x, y, city, hits })` | 無 | 玩家點地圖時觸發。點到海時 `region` 和 `power` 是 `null`，點到城市附近時 `city` 有值。`hits` 是點到的自訂標記代號，也就是 `draw` 裡用 `view.hit(代號, x, y)` 登記的那些。 |
| `draw(view)` | 無 | 在最上面畫自己的東西，例如軍隊或路線。`view` 的用法見互動地圖的「自己畫的圖層」。 |
| `era` | 無 | 換成別的年代的勢力資料，格式同 `data/powers-1850.json`。 |
| `mapRender` | 無 | 不用 `use` 時，直接傳入互動地圖模組。 |

| 成員 | 說明 |
|---|---|
| `region(代號)` | 回傳 `{ id, name, owner, indirect, areaKm2, land, sea, cities }`。`indirect` 是有沒有畫斜線，`land` 與 `sea` 是陸地與海上相鄰的地區代號。 |
| `power(代號)` | 回傳 `{ id, name, color, kind, relation, suzerain, capital, regions }`。`kind` 是 `'state'` 或 `'group'`，`relation` 是 `'dependency'`、`'tributary'` 或 `null`。 |
| `city(代號)` | 回傳 `{ id, name, region, rank, port }`。 |
| `regionIds()`、`powerIds()` | 回傳全部的地區代號或勢力代號。 |
| `neighbors(地區代號, { sea })` | 回傳相鄰地區代號，`{ sea: false }` 時只算陸地。 |
| `owner(地區代號)` | 回傳所屬的勢力代號，無主時為 `null`。 |
| `setOwner(地區, 勢力代號)` | 換主人並重畫。地區可以是一個代號、一組代號，或寫成 `setOwner({ 地區: 勢力 })`；勢力給 `null` 就是無主。 |
| `changes()` | 回傳和開局不同的地區，可以直接存檔，下次用 `owners` 傳回來。 |
| `select(地區代號或陣列)` | 畫出選取框，不給參數就取消。 |
| `show({ names: false })` | 開關圖層。 |
| `setLanguage('ja')` | 切換語言，是非同步函式（`async`）。 |
| `fit(目標)` | 把鏡頭對準 `'all'`、`'fill'`、勢力、地區或一組地區。勢力有海外領地時會一起框進來。 |
| `render()` | 重畫地圖。`draw` 用到的資料變了就呼叫。 |
| `map` | 底下的互動地圖物件，需要 `zoom`、`getCamera` 等功能時使用。 |
| `destroy()` | 移除監聽。 |

### 換主人與存檔

遊戲進行中更改領土歸屬後，呼叫 `changes()` 就能取得和開局不同的地區清單。把這份資料存起來，下次建立地圖時傳進 `owners` 就能還原進度。

```js
map.setOwner(['korea', 'ryukyu'], 'japan');

const saved = map.changes();

map.destroy();
const restored = await createWorldMap({
  canvas, manifest, url, use, sdk,
  owners: saved,
});
```

## 換成別的年代

內建的地理資料裡沒有年份，想做別的年代只要準備一份新的勢力資料，透過 `era` 選項傳入即可。格式與 `data/powers-1850.json` 相同：

```json
{
  "version": 1,
  "year": 1900,
  "powers": [
    {
      "id": "example",
      "name": "範例勢力",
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

`owners` 裡每個地區都要指定主人；`dependencies` 沒有內容時寫 `{}`。`powers` 中的 `capital`、`relation` 和 `suzerain` 可以不寫。地區與城市的名稱仍是 1850 年的叫法。

## 錯誤處理

| 情況 | 原因與處理 |
|---|---|
| `… is not in the card's asset list` | 素材清單還沒更新，執行 `hearthroom media manifest`。 |
| `there is no region` / `no power` | 代號打錯，這整批操作都不會套用。如果是自訂的新勢力，要先寫在 `powers`。 |
| `could not be downloaded` | 檔案下載失敗並丟出錯誤，可以再呼叫一次。 |
| `pass use from start()…` | 呼叫 `createWorldMap` 時沒有傳入 `use`。 |
| `map.map.getState().artwork.status` 是 `'unavailable'` | 地形檔載入失敗，其餘地區、顏色與名稱照常顯示。 |
| 地圖一片空白 | `<canvas>` 沒有高度。 |

## 常見問題

**為什麼有些地方有斜線？**
全世界統一用同一種斜線表示「沒有一個國家直接統治」的地區，包括諸民族與諸政體、屬國、朝貢國，以及以藩屬方式持有的地區。屬國使用宗主國的顏色，朝貢國使用自己的顏色。地區換了主人之後，藩屬的斜線就會消失。

**為什麼有些城市沒有名字？**
放大地圖就會出現。畫面太擠時，系統會優先顯示首都。

**可以改勢力的顏色嗎？**
可以。建立地圖時在 `powers` 裡指定新顏色即可，例如 `powers: { qing: { color: '#…' } }`。

**地區和勢力的代號要去哪裡查？**
可以呼叫 `regionIds()` 和 `powerIds()` 印出來看，也可以直接查看組件裡的 `data/names.zh-Hant.json` 與 `data/powers-1850.json`。

**地圖的資料來源是什麼？**
自然地理採用 Natural Earth 公有領域資料，地形採用 NOAA ETOPO 2022（CC0），城市的史料來源列在 `SOURCES.md`。地圖不得用於導航，也不擔保準確。
