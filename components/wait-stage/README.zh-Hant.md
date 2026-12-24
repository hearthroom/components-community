# AI 等待畫面

等 AI 回覆時，在你指定的位置顯示等待面板：目前在做什麼、等了幾秒、輪流出現的短句，以及可以點著玩的小按鈕。回覆失敗時，換成平台提供的重試、換模型等按鈕。

它不會送出訊息，也不會自動重試。短句和小按鈕的內容由你提供。

**什麼時候用**：會讓玩家等 AI 回覆的全頁卡片。用 `official/game-core` 跑 AI 回合、只需要一行狀態時，用 `community/game-turn-ux`。一般聊天頁平台已經有等待提示，不需要它。

![用 wait-stage 顯示的等待畫面，有秒數、短句與小按鈕](media/cover.webp)

*用 wait-stage 顯示的等待畫面，有秒數、短句與小按鈕*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/wait-stage --dir my-game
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
hearthroom component add community/wait-stage --dir my-game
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
  const { createWaitStage } = await use('wait-stage');
  const waitStage = createWaitStage({
    sdk,
    banters: ['爐火劈啪作響。', '遠處傳來鐘聲。'],
    interactions: [{ id: 'tea', label: '倒一杯茶', reply: '茶香慢慢散開。' }],
  });

  sdk.stage.open('content');
  const root = sdk.stage.el();
  waitStage.mount(root);

  const button = document.createElement('button');
  button.textContent = '模擬等待 8 秒';
  button.style.minHeight = '44px';
  button.onclick = () => {
    waitStage.start('thinking');
    setTimeout(() => waitStage.stop(), 8000);
  };
  root.append(button);
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。正式使用時，傳了 `sdk` 就會在 AI 開始回覆時自動出現、結束時收起，不用自己呼叫 `start()` 和 `stop()`。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：一顆按鈕。按下去，上方出現「AI 正在思考」，三秒後開始顯示秒數，按「倒一杯茶」會出現一句回應，八秒後收起。

## API

### `createWaitStage(options)`

所有選項都可以不填。

| 選項 | 預設 | 說明 |
|---|---|---|
| `sdk` | 無 | 用來得知 AI 什麼時候開始和結束。`sdk` 和 `game` 都沒給時，只能手動 `start()`、`stop()`。 |
| `game` | 無 | `game-core` 的遊戲，跟著它的 AI 回合顯示。 |
| `recovery` | `'auto'` | 失敗時要不要顯示平台的按鈕。`'auto'`：有傳 `game` 時不顯示。 |
| `banters` | `[]` | 輪流顯示的短句。也可以依階段分開：`{ default, preparing, summarizing, thinking, writing }`，該階段有寫就只用那一組。 |
| `interactions` | `[]` | 小按鈕：`{ id, label, reply, onTap }`。`reply` 是點了之後的回應，可以是文字或函式。 |
| `elapsedThresholdSec` | `3` | 等幾秒後才顯示秒數。 |
| `rotateMs` | `3800` | 短句多久換一次。 |
| `locale`、`copy` | 玩家的語言 | 介面語言與文字。 |
| `onStateChange(state)`、`onInteraction(item, ctx)` | 無 | 狀態改變、玩家點了小按鈕。 |

| 成員 | 說明 |
|---|---|
| `mount(container, { mode, renderSlot })` | 畫出等待面板，回傳移除用的函式。`mode` 是 `'card'`（直排）、`'bar'`（橫排）或 `'overlay'`（直排加陰影）。`renderSlot(element, state)` 讓你放自己的內容，等待時每秒呼叫一次。 |
| `start(phase, options?)`、`stop()` | 手動顯示與收起。階段有 `preparing`、`summarizing`、`thinking`、`writing`。 |
| `setPhase(phase)`、`setPreview(text, ms)` | 換階段、短暫顯示一句話。 |
| `setOutcome(outcome)`、`dismissOutcome()` | 顯示或收起失敗畫面。 |
| `nextBanter()`、`triggerInteraction(id)` | 換下一句、觸發小按鈕。 |
| `await act(action)` | 執行失敗畫面上的動作，要在玩家點擊時呼叫。 |
| `getState()`、`dispose()` | 目前狀態、停用。 |

`createWaitStageCore(options)` 是沒有畫面的版本。

## 錯誤處理

`act()` 不丟錯，失敗時回傳 `{ ok: false, code }`。平台回報的失敗也會顯示在畫面上，`RECOVERY_DISABLED` 和 `INVALID_ARGS` 只會回傳：

| `code` | 原因與處理 |
|---|---|
| `BUSY` | 上一個動作還沒完成。 |
| `NOT_SUPPORTED` | 平台沒有提供這個動作。 |
| `RATE_LIMITED` | 按太多次，稍等再試。 |
| `RECOVERY_DISABLED` | 傳了 `game` 或關掉了 `recovery`。需要平台按鈕就設 `recovery: true`。 |
| `INVALID_ARGS` | 沒有指定動作，或組件已經停用。 |

`mount()` 傳入不存在的元素會丟出 `TypeError`。`renderSlot`、`onTap` 裡的錯誤會直接往外丟。

## 限制與常見問題

**掛載後為什麼什麼都看不到？**
沒有在等的時候是隱藏的，AI 開始回覆才會出現。

**等待面板一直不收起來？**
手動 `start()` 之後要自己 `stop()`。送訊息時用 `try { … } finally { waitStage.stop() }`，被擋下來時也會收起。失敗畫面要用 `dismissOutcome()` 收。

**`'overlay'` 為什麼沒有蓋住畫面？**
它只多了陰影和層級。要蓋住整頁，請讓外層容器用 `position: fixed`。

**`renderSlot` 的內容越疊越多？**
它每秒呼叫一次，請覆寫內容，不要一直新增元素。

**離開時要做什麼？**
呼叫 `mount` 回傳的函式，再呼叫 `dispose()`。
