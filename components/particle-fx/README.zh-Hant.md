# 2D 粒子特效

在畫面上播放粒子：爆炸、彩帶、金幣、火花，或一直飄落的雪。圖形都是程式畫的，不需要準備圖片。

它畫在一層透明的畫布上，不會擋住點擊。它只有 2D，不能讓粒子出現在 3D 物件後面。

**什麼時候用**：過關慶祝、打擊、撿到寶物，或想要下雪這類氣氛。要連震動和飄字一起播，搭配 `community/game-juice`。

![用 particle-fx 同時播放彩帶、連擊、金幣與下雪](media/cover.webp)

*用 particle-fx 同時播放彩帶、連擊、金幣與下雪*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/particle-fx --dir my-game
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
hearthroom component add community/particle-fx --dir my-game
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
  const { createParticleFx } = await use('particle-fx');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div style="height:60vh;background:#141a2c"></div>';
  const field = root.firstChild;

  const fx = createParticleFx({ container: field });
  fx.ambient('snow');
  field.onclick = (event) => {
    const box = field.getBoundingClientRect();
    fx.burst('confetti', event.clientX - box.left, event.clientY - box.top);
  };
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：深色區塊裡一直下雪。點任何地方，會從那一點噴出彩帶。

## API

### `createParticleFx(options)`

| 選項 | 預設 | 說明 |
|---|---|---|
| `container` | 必填 | 粒子畫在這個元素上，它要有寬高。 |
| `maxParticles` | `360` | 同時最多幾顆，16 到 1200。 |
| `dprCap` | `2` | 畫布解析度上限，手機跑不動時設 1。 |
| `reducedMotion` | `'auto'` | 玩家開了減少動態時，數量變少、速度變慢。 |
| `autoLoop` | `true` | 自己跑動畫。設 `false` 就要每一格呼叫 `step()`。 |
| `sfx` | 無 | `community/sfx-synth` 建立的物件，噴發時一起播音效。 |

| 成員 | 說明 |
|---|---|
| `burst(name, x?, y?, options?)` | 噴一次。位置是容器左上角算起的像素，不填就在正中央。 |
| `ambient(name, { rate, colors, scale, speed })` | 持續飄落，回傳 `{ stop() }`。`rate` 是每秒幾顆。 |
| `step(毫秒)` | 推進一格。 |
| `pause()`、`resume()` | 暫停、繼續。暫停時 `step()` 也不會動。 |
| `clear()` | 清掉畫面上的粒子。持續飄落的要另外呼叫 `stop()`。 |
| `resize()`、`setSfx()`、`setReducedMotion()` | 重新量尺寸、更換設定。 |
| `activeCount`、`maxParticles`、`reducedMotion` | 目前幾顆、上限、是否減少動態。 |
| `destroy()` | 移除。 |

一次噴發：`spark`、`explosion`、`confetti`、`coinShower`、`comboBurst`、`smoke`、`hitRing`、`dust`、`heal`、`slash`、`hearts`、`snow`、`embers`、`trail`。

持續飄落：`snow`、`embers`、`dust`、`bubbles`。

`burst` 的選項：

| 選項 | 說明 |
|---|---|
| `count` | 幾顆。 |
| `scale` | 大小倍率，0.25 到 4。 |
| `speed` | 最快速度，單位是每秒像素，例如 `400`。不是倍率。 |
| `angleDeg`、`spreadDeg` | 方向與散開角度，0 是向右，-90 是向上。 |
| `gravity`、`drag`、`lifeMs` | 重力、減速、存在多久。 |
| `colors`、`shape`、`glyph` | 顏色、形狀、要噴的文字。形狀是 `'glyph'` 時才會用 `glyph`。 |
| `sfx` | `false` 不播音效，或指定另一個音效名稱。 |

另外匯出 `PARTICLE_PRESETS`、`PARTICLE_PRESET_NAMES`、`AMBIENT_PRESETS`、`AMBIENT_PRESET_NAMES`、`PARTICLE_SHAPES`、`PARTICLE_SFX_MAP`。

## 錯誤處理

| 訊息或情況 | 原因與處理 |
|---|---|
| `createParticleFx requires a container element` | 容器不存在，先確認它已經在頁面上。 |
| `Unknown particle-fx preset: …` | `burst()` 的名稱打錯。 |
| `Unknown ambient preset: …` | `ambient()` 的名稱打錯。 |
| 什麼都沒出現 | 容器沒有寬高，或已經呼叫 `destroy()`。這種情況不會報錯。 |

## 限制與常見問題

**噴出來幾乎不動？**
`speed` 是每秒幾像素，寫 `1.5` 會幾乎停在原地。想快一點就給 `400` 以上。

**淺色背景看不清楚？**
內建顏色偏淺，用 `colors` 換成深一點的顏色。

**怎麼換斬擊的方向？**
`slash` 預設朝右上，用 `angleDeg` 改。

**粒子太多會怎樣？**
超過上限時，新的會取代最快消失的那顆。

**跟 `game-juice` 一起用要注意什麼？**
想讓粒子跟著停頓，把 `autoLoop` 設成 `false`，每一格呼叫 `fx.step(juice.step(毫秒))`。
