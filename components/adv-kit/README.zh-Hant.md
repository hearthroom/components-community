# 視覺小說套件

做視覺小說要用的功能：換場景時的淡入與黑幕、會眨眼說話的立繪、配樂切換、圖鑑解鎖，以及存檔與回溯。每一項都能單獨使用。

它負責決定何時換哪張圖，畫面由你的卡片呈現。背景圖、對話框、存檔畫面、圖片和音樂要自己準備。

**什麼時候用**：有場景、立繪或圖鑑的劇情卡。要把 AI 回覆變成一句一句的對話框，搭配 `community/beat-pager`。只想在一般聊天裡放一張圖時，不需要它。

![用 adv-kit 切換場景的視覺小說畫面，有背景、立繪與對話](media/cover.webp)

*用 adv-kit 切換場景的視覺小說畫面，有背景、立繪與對話*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/adv-kit --dir my-game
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
hearthroom component add community/adv-kit --dir my-game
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
  const { createSceneTable, createSceneDirector } = await use('adv-kit');

  sdk.stage.open('full');
  const root = document.createElement('div');
  root.style.cssText = 'position:relative;height:100dvh;color:#fff;transition:background-color .6s';
  sdk.stage.el().append(root);
  root.innerHTML = '<p id="line" style="padding:24px;font-size:20px"></p>'
    + '<strong id="caption" style="position:absolute;left:24px;bottom:96px;z-index:2;font-size:28px"></strong>'
    + '<div id="black" style="position:absolute;inset:0;background:#000;opacity:0;pointer-events:none"></div>'
    + '<button id="next" style="position:absolute;left:24px;bottom:24px;z-index:3;min-height:44px">下一幕</button>';
  const [line, caption, black, next] = ['line', 'caption', 'black', 'next'].map((id) => root.querySelector('#' + id));

  const director = createSceneDirector({
    table: createSceneTable({
      places: ['cafe', 'park'],
      backgrounds: { 'cafe@day': '#b5793c', 'cafe@night': '#3b2a55', park: '#2f6b40' },
    }),
    paint: (color) => { root.style.backgroundColor = color; },
    veil: (on, ms) => { black.style.transition = `opacity ${ms}ms`; black.style.opacity = on ? 1 : 0; },
    card: (text) => { caption.textContent = text || ''; },
    later: (fn, ms) => setTimeout(fn, ms),
    cancelLater: (id) => clearTimeout(id),
  });

  const pages = [
    { key: 'cafe', place: '咖啡館', time: '14:00', text: '午後的咖啡館，客人不多。' },
    { key: 'cafe', place: '咖啡館', time: '20:00', text: '同一家店，天已經黑了。' },
    { key: 'park', place: '公園', time: '21:00', text: '你們走到公園。' },
  ];
  let i = 0;
  const show = () => {
    const page = pages[i++ % pages.length];
    director.step(
      { pre: [{ t: 'head', head: { day: 1, place: page.place, time: page.time } }, { t: 'scene', key: page.key }] },
      () => { line.textContent = page.text; },
    );
  };
  next.onclick = show;
  show();
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。`paint`、`veil`、`card` 是你要提供的三個函式：換背景、蓋上黑幕、顯示地點名稱。這裡用顏色代替背景圖，換成圖片時，把 `backgrounds` 的值改成圖檔的網址，再在 `paint` 裡設定背景圖。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：棕色背景和第一句話。按「下一幕」，同一家店的背景淡成紫色；再按一次，畫面先全黑並顯示「公園」，再亮成綠色。

## API

### 場景

| 函式 | 說明 |
|---|---|
| `createSceneTable({ places, backgrounds, … })` | 登記有哪些地點和背景。`backgrounds` 的名稱寫成 `地點` 或 `地點@時段`，時段是 `dawn`、`day`、`dusk`、`night`。`places` 用小寫英文。 |
| `createSceneDirector({ table, paint, veil, card, later, cancelLater, … })` | 決定怎麼換場景。前六項必填。 |

`createSceneTable` 選填：`specials`（特殊場景）、`timeWords`（認得「傍晚」這類中文時段，例如 `[['dusk', /傍晚/]]`）、`skipOf`（判斷哪一句代表時間跳過）。

`createSceneDirector` 選填：`load(file)` 預先載入圖片、`cardText(plan)` 決定標題卡寫什麼、`reduced()` 和 `fast()` 回傳 `true` 時縮短轉場、`fallbackFile` 是第一張背景就找不到時的替代圖。

`createSceneDirector` 回傳物件的方法：`step({ pre, b }, body)` 換到下一句，`body` 在適合顯示文字時呼叫；`snap()` 立刻完成轉場；`reset()`、`state()`、`detail()`、`dispose()`。

| 換了什麼 | 轉場 |
|---|---|
| 同一地點，時段或背景不同 | 直接淡入，0.6 秒 |
| 換地點 | 變黑再亮，約 1.3 秒，並顯示地點名稱 |
| 換到更晚的日期，或時間跳過 | 變黑再亮，約 2.6 秒 |

### 遮罩轉場

| 函式 | 說明 |
|---|---|
| `createCoverTransition({ root, label, … })` | 用整片遮罩蓋住畫面，蓋滿時換內容。`label` 是函式，回傳「跳過」按鈕的文字。用 `run(kind, commitAction)` 播放。`kind` 是 `'fade'` 或 `'none'` 時不播動畫。 |
| `transitionCss(config?)` | 回傳遮罩的 CSS 文字，要自己放進 `<style>`。 |

### 立繪、配樂與圖鑑

| 函式 | 說明 |
|---|---|
| `createSpriteDiff({ layers })` | 在立繪上疊眨眼與張嘴的圖。`bind(el, img, key)` 綁定，`talk(el, true)` 開始說話、`talk(el, false)` 停止。 |
| `createMusicBinding({ scenes, fallback, … })` | 場景代號對應到配樂。`connect(load)` 接上你的播放器，播放器要有 `unlock()` 和 `music(scene, mix)`。 |
| `createGallery(store, allowedEntries, { key })` | 記錄解鎖了哪些圖。`store` 可以直接用 `sdk.save`，`allowedEntries` 是 `[{ id, actor }]`。 |
| `createSwitch({ has, load, commit, clear })` | 換立繪或服裝。連續切換時以最後選的為準。 |

### 存檔與回溯

| 函式 | 說明 |
|---|---|
| `createRewindHost({ on, isAllowed, archive })` | 記住目前是哪段對話、哪一句，供圖鑑與存檔使用。 |
| `createViewSync({ read, producer, getContext })` | 把目前畫面交給 `createRewindHost`。 |
| `startIdentitySeed({ archive, producer, host })` | 打開頁面時補上目前對話的編號。 |
| `createArchiveSession(host, { isActive })` | 平台存檔的操作：`list()`、`prepare(動作, 對象)`、`confirm(ticket)`。 |
| `createHistoryReader({ history, reduce })` | 讀完整段對話紀錄，算出目前進度。 |
| `createSlotMeta(store, { key })` | 存檔格的說明文字：日期、地點、最後一句。 |
| `createShardStore({ save, prefix, hash, runOf, turnOf })` | 把每回合的狀態分散存進 `sdk.save`。 |
| `createReadPosition({ store, hash })` | 記住讀到第幾句。 |
| `logRows(list, parse, { decodeUser })`、`latestOf(list, parse)` | 產生回顧清單、找出最後一句。 |
| `onLeave(document, window, fn)` | 玩家離開頁面時呼叫 `fn`，可能連續呼叫兩次。 |

另外匯出 `clockHour(text)`（讀出 `20:00` 的小時）與 `DURATIONS`（預設的轉場時間）。

### 讓圖鑑記錄玩家看過的圖

圖片要照這個順序登記，才會記錄：

1. `createRewindHost` 建立 `host` 和 `producer`，再呼叫 `startIdentitySeed`。
2. `host.on('performed', (event) => gallery.recordPerformed(event, host.getContext()))`。
3. 顯示一句時呼叫 `createViewSync` 的 `await captureBeat()`，拿到 `beat`。
4. 先呼叫 `producer.watch(beat, { image, actor, itemId, isVisible })`，再設定圖片的 `src`。順序反過來就不會記錄。

## 錯誤處理

必填的項目沒給時，建立函式會丟出 `TypeError`：

| 訊息 | 原因與處理 |
|---|---|
| `scene table` | `createSceneTable` 少了 `places` 或 `backgrounds`。 |
| `scene director ports` | `createSceneDirector` 六個必填項目少了一個。 |
| `transition ports`、`transition:kind`、`transition:commit` | 遮罩轉場少了 `root`、`label`，或 `run()` 的參數不對。 |
| `gallery permission entry` | 圖鑑代號要用小寫英文開頭，只能有小寫英文、數字和連字號。 |
| `rewind host ports`、`view sync ports`、`archive session ports` 等 | 那個函式的必填項目沒給齊。 |

存檔操作不丟錯，會回傳 `{ status, code }`：

| `code` | 處理 |
|---|---|
| `LIMIT_REACHED` | 平台存檔格滿了，請玩家刪掉一格。 |
| `BUSY` | 回覆還在生成，或上一個動作還沒完成。等一下再按。 |
| `RATE_LIMITED` | 操作太頻繁，稍後再試。 |
| `INVALID_TARGET` | 開啟、改名、刪除之前要先呼叫 `list()`。 |

## 限制與常見問題

**換地點後畫面一直是黑的？**
`cancelLater` 要寫成 `(id) => clearTimeout(id)`，不能直接傳 `clearTimeout`，瀏覽器會拒絕執行。

**同一地點有白天和晚上的圖，為什麼一直顯示同一張？**
有不帶時段的背景（例如 `cafe`）時，會優先用它。改成只登記 `cafe@day` 和 `cafe@night`。

**找不到背景圖會怎樣？**
維持目前的背景。只有第一張就找不到時，才會用 `fallbackFile`。

**玩家開了「減少動態」，轉場會變短嗎？**
要自己傳 `reduced: () => matchMedia('(prefers-reduced-motion: reduce)').matches`。遮罩轉場 `createCoverTransition` 會自動處理。

**`createShardStore` 用了幾個存檔鍵？**
預設 6 個。每張卡最多 10 個，其他組件也要用，請先算好。

**離開時要做什麼？**
有 `dispose()` 的物件，離開時都要呼叫它。`createShardStore` 和 `createReadPosition` 在離開前先呼叫 `flush()`。
