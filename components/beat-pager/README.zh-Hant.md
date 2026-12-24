# 逐句對話框

把一段 AI 回覆拆成一句一句，畫成視覺小說那種對話框：有名牌、表情標籤、前面幾句，以及上一句、下一句和自動閱讀按鈕。玩家點一下補完目前這句，再點一下看下一句。

它只管對話框。背景、立繪、選項和音效由你的卡片決定，也不會幫你記住讀到哪裡。

**什麼時候用**：回覆比較長，想讓玩家一句一句讀的劇情卡。要換背景和立繪，搭配 `community/adv-kit`。如果玩家習慣一次看完整段文字，就不需要它。

![用 beat-pager 逐句顯示對話，畫面上有名牌、表情與翻頁按鈕](media/cover.webp)

*用 beat-pager 逐句顯示對話，畫面上有名牌、表情與翻頁按鈕*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/beat-pager --dir my-game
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
hearthroom component add community/beat-pager --dir my-game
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
  const { createBeatPager } = await use('beat-pager');
  const pager = createBeatPager({
    sdk,
    parser: {
      speakers: ['小春'],
      expressions: ['normal', 'smile'],
      expressionAliases: { '微笑': 'smile' },
    },
    onEnd: () => console.log('last line'),
  });

  sdk.stage.open('content');
  pager.mount(sdk.stage.el());

  pager.setPage('demo', [
    '雨還在下。',
    '小春（微笑）：「你來了。」',
    '她把一杯熱茶推到你面前。',
  ].join('\n'));
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。想讓它自動接收 AI 回覆，把最後的 `pager.setPage(...)` 換成 `pager.bindSdk(sdk)`。

AI 照下面的寫法回覆，組件才認得出是誰在說話。請把寫法貼進 `my-game/definition.md`：

| 寫法 | 顯示成 |
|---|---|
| `小春（微笑）：「你來了。」`、`小春：「你來了。」` | 小春的台詞，微笑變成表情標籤 |
| `【第1天・茶館・20:00】` | 場景標頭，不單獨成一句，資料掛在下一句的 `beat.pre` |
| `【系統】…` | 系統訊息 |
| 其他文字 | 旁白 |

回覆裡從 `[status]` 或 `[choices]` 開始的內容不會顯示。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：對話框先打出「雨還在下。」，下方是 1 / 3。打完後點一下，出現小春的名牌、「微笑」標籤和台詞。

## API

### `createBeatPager(options)`

所有選項都可以不填。

| 選項 | 預設 | 說明 |
|---|---|---|
| `sdk` | 無 | 用來讀玩家的語言。接收回覆仍要呼叫 `bindSdk(sdk)`。 |
| `locale` | 玩家的語言 | 介面語言。`sdk` 和 `locale` 都沒給時是繁體中文。 |
| `parser` | `{}` | 認得哪些人物與表情，見下表。 |
| `speakerColors` | `{}` | 名牌顏色，例如 `{ '小春': '#e88' }`。 |
| `showExpressionTag` | `true` | 要不要顯示表情標籤。 |
| `backlogLines` | `2` | 上方保留前面幾句，0 為不顯示。 |
| `charsPerSecond` | `72` | 每秒打出幾個字。 |
| `autoPlayDelayMs` | `1400` | 自動閱讀時每句停多久。 |
| `streamBuffer` | `1` | 回覆還在生成時，先保留最後幾句不顯示。 |
| `keyboard` | `true` | 空白鍵、Enter、→ 往前，← 往回。 |
| `reducedMotion` | `'auto'` | 系統開啟「減少動態效果」時不播打字效果。 |
| `copy` | `{}` | 改按鈕文字：`prev`、`next`、`finish`、`autoOn`、`autoOff` 等。 |
| `onBeat(beat, meta)` | 無 | 每換一句時呼叫，用來換立繪或音效。`meta.isHistory` 為 `true` 表示是舊回覆。 |
| `onEnd(meta)` | 無 | 最後一句顯示完，玩家再點一次時呼叫，適合在這時打開選項。 |
| `onFinish(beat, meta)`、`onTypeTick(visible, full, beat)`、`onStateChange(state)` | 無 | 一句打完、每打出幾個字、狀態改變時呼叫。 |

`parser` 常用的欄位：

| 欄位 | 說明 |
|---|---|
| `speakers` | 人物名單。填了比較不會把旁白誤認成台詞。 |
| `speakerAliases` | 別名，例如 `{ '小春姐': '小春' }`。 |
| `expressions`、`expressionAliases` | 你有的表情，以及 AI 可能寫的說法。名單外的用 `defaultExpression`（預設 `'normal'`）。 |
| `sceneKeys` | 地點名稱對應到場景代號，交給 `adv-kit` 用。 |
| `maxLineLength` | 旁白太長時，大約每幾個字分一段，預設 110。 |

`createBeatPager` 回傳的物件：

| 成員 | 說明 |
|---|---|
| `mount(container)` | 畫出對話框，回傳移除用的函式。 |
| `bindSdk(sdk, options?)` | 開始接收 AI 回覆，回傳停止接收的函式。 |
| `setPage(key, text, { complete, startAt, history })` | 自己放一段文字。`key` 換了才會從頭開始。 |
| `next()`、`prev()`、`goTo(index)`、`skipToEnd()` | 翻頁。 |
| `finishTyping()`、`setAutoPlay(on)`、`toggleAutoPlay()` | 立刻補完、自動閱讀。 |
| `getState()`、`getBeats()` | 目前讀到哪裡、全部的句子。 |
| `reset()`、`dispose()` | 清空、停用。 |

### 其他函式

| 函式 | 說明 |
|---|---|
| `parseBeatScript(text, options?)` | 只拆句子不畫畫面，回傳 `{ beats, tail, sceneHint }`。選項與 `parser` 相同。 |
| `toAdvKitStep(beat)` | 把一句轉成 `adv-kit` 場景導演要的格式，只帶場景標頭與場景代號。 |
| `createBeatPagerCore(options)` | 沒有畫面的版本，想自己畫對話框時用。 |

## 錯誤處理

這個組件沒有自己的錯誤代碼。看不懂的文字會當成旁白，不會中斷。

| 情況 | 處理 |
|---|---|
| `mount()` 丟出 `TypeError` | 傳進去的元素不存在。先確認容器已經在頁面上。 |
| 台詞變成旁白 | 台詞要有引號。名字含空白或 `-` 時認不出來，請改用沒有空白的名字。 |
| `onBeat` 裡丟出的錯誤 | 會直接往外丟，請自己用 `try` 接住。 |

## 限制與常見問題

**回覆還在生成時，為什麼畫面慢一句？**
最後一句可能還沒寫完，所以先保留，等下一句出現或回覆結束才顯示。把 `streamBuffer` 設成 0 可以少等一句。

**重新開啟頁面時會發生什麼？**
平台會重新送出舊訊息，`onBeat` 會對每則舊回覆的第一句各呼叫一次。播音效或換景之前，先看 `meta.isHistory`。

**離開時要做什麼？**
呼叫 `mount` 和 `bindSdk` 回傳的兩個函式，再呼叫 `dispose()`。
