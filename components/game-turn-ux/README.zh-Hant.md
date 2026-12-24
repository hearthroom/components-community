# AI 回合狀態條

用 `game-core` 做的遊戲裡，AI 行動時顯示一行狀態：誰在思考、還要等幾秒、為什麼失敗，以及重試和換模型的按鈕。沒事的時候它會隱藏。

它也會處理失敗：暫時的問題先自動重試，頁面重新打開時核對上次沒收到結果的回合，不會重複扣積分。AI 要做什麼、輪到誰，由你的遊戲決定。

**什麼時候用**：用 `official/game-core` 跑 AI 回合的遊戲。等待時想顯示短句和小互動，用 `community/wait-stage`。遊戲裡沒有 AI 回合就不需要它。

![用 game-turn-ux 顯示的三種狀態：思考中、倒數、失敗後可以重試或換模型](media/cover.webp)

*用 game-turn-ux 顯示的三種狀態：思考中、倒數、失敗後可以重試或換模型*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/game-turn-ux --dir my-game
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
hearthroom component add community/game-turn-ux --dir my-game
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
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createTurnUx } = await use('game-turn-ux');

  const game = createGame({
    id: 'turn-demo',
    saveVersion: 1,
    initial: () => ({ coins: 10 }),
    commands: {
      collect: {
        description: 'Take one coin',
        sources: ['player', 'model'],
        schema: { type: 'object', additionalProperties: false },
        validate: (state) => (state.coins > 0 ? null : 'No coins left'),
        apply(state) {
          state.coins -= 1;
          return [{ type: 'coin:taken' }];
        },
      },
    },
    steps: {
      slime: { version: 1, channel: 'context', context: 'starter', tool: 'collect', vars: (state) => ({ coins: state.coins }) },
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div></div><button style="min-height:44px"></button>';
  const [slot, button] = root.children;

  const render = () => {
    button.textContent = `拿一枚金幣 · 還剩 ${game.state.coins}`;
    button.disabled = ux.getState().status !== 'ready' || game.state.coins === 0;
  };
  const ux = createTurnUx({ game, sdk, onStatusChange: () => queueMicrotask(render) });
  ux.renderBanner(slot);
  game.on('state:change', render);
  render();

  button.onclick = async () => {
    if (game.dispatch('collect', {}).ok) await game.save.checkpoint();
    if (game.state.coins > 0) await ux.execute([{ step: 'slime', actorLabel: '史萊姆' }]);
  };
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。`manifest` 是素材清單，交給 `game-core` 使用。`game-core` 在建新卡時就已經裝好。

`steps` 登記 AI 可以做的一步：`context` 是 `my-game/contexts/` 裡的 AI 設定檔，`tool` 是它要呼叫的指令，`vars` 是給它看的資料。範例用的 `starter` 和 `collect` 是建新卡時就有的；換成自己的指令時，`card.json` 的 `tools` 和 AI 設定檔的 `tools` 也要寫上同樣的名稱。

AI 回合一定要用 `ux.execute()` 執行。直接呼叫 `game.turn.run()`，狀態列不會有反應。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：一顆按鈕，寫著還剩 10 枚。按一下，你拿一枚，AI 也拿一枚，剩 8 枚。本機預覽的假 AI 回得太快，看不到「思考中」；預覽指令改成 `hearthroom game preview my-game --serve --mode limited-run`，就會看到倒數和自動重試。

## API

### `createTurnUx(options)`

| 選項 | 預設 | 說明 |
|---|---|---|
| `game` | 必填 | `createGame` 建立的遊戲。 |
| `sdk` | 無 | 用來讀玩家的語言。沒給時介面是英文。 |
| `onStatusChange(state)` | 無 | 狀態改變時呼叫，倒數時每秒一次。用來停用操作按鈕。 |
| `onSwitchModel(state)` | 無 | 給了才有「換模型」按鈕。裡面可以呼叫 `community/ai-player-roster` 的 `pickModel()`。 |
| `onSkip(state)` | 無 | 給了才有「跳過」按鈕。在裡面讓遊戲繼續，例如由程式替 AI 走一步。回傳 `false` 會保留失敗訊息。 |
| `onOpenSlots()` | 無 | 給了才有「查看存檔」按鈕，遊戲使用多個存檔格時用。 |
| `autoRetry` | 見右 | 自動重試：`{ attempts: 2, toolFailures: 0, delaysMs: [1000, 3000] }`。`attempts` 是連線這類問題的次數，最多 5；`toolFailures` 是 AI 沒照規則行動時的次數。`false` 是全部關閉。 |
| `autoCheck` | `true` | 打開頁面、切回分頁或恢復連線時，自動核對沒收到結果的回合。 |
| `barrier` | `false` | 同時使用 `community/game-barrier` 時設 `true`，由它顯示進度鎖定和主對話的失敗。沒有裝就不要開，否則這些狀況不會顯示。 |
| `dismissible` | `true` | 失敗訊息能不能關掉。 |
| `locale`、`copy`、`slotsCopy` | 玩家的語言 | 介面語言與文字。 |
| `errorPrefix` | `'HR'` | 錯誤代碼的開頭，大寫英文字母開頭，可含數字，最多 8 個字元。不合規定時會用 `HR`。 |
| `seatModel(state)` | 無 | 回傳這位 AI 的模型名稱，寫進錯誤報告。 |

| 成員 | 說明 |
|---|---|
| `renderBanner(element)` | 把狀態列放在這個元素最上方，回傳移除用的函式。 |
| `await execute(steps)` | 執行 AI 回合，例如 `[{ step: 'slime', actorLabel: '史萊姆' }]`，可以連續好幾步。目前不能執行時回傳 `null`。 |
| `getState()` | 目前狀態，見下表。 |
| `await retry()`、`stop()` | 重試、停止正在跑的回合。 |
| `await switchModel()`、`await skip()`、`dismiss()` | 等同按下對應的按鈕。 |
| `await reconcile()`、`await recheck()`、`await continueFromSave()`、`refresh()` | 核對未確認的回合、重新檢查進度、從存檔接著玩、重新讀取狀態。 |
| `setInvalid(message)`、`clearInvalid()` | 顯示、清除「內容還不完整」這類提示。 |
| `renderSlots(element, { onClose, label })` | 畫出存檔面板。遊戲要用 `{ slots: true }` 建立。 |
| `reportText()`、`getRunLog()` | 錯誤報告的文字、這次執行了哪些步驟。 |
| `text`、`slotsText`、`locale` | 目前語言的文字。 |
| `dispose()` | 停用。畫面要另外用 `renderBanner` 回傳的函式移除。 |

`getState().status`：

| 值 | 意思 |
|---|---|
| `ready` | 可以行動。 |
| `running` | AI 正在行動。 |
| `rate_limited` | 呼叫太頻繁，正在倒數。 |
| `invalid_input` | 顯示你用 `setInvalid()` 給的提示。 |
| `insufficient` | 積分不足。 |
| `tool_unsupported` | 目前的模型不能用卡片工具，要換模型。 |
| `needs_reconcile` | 上一步還不知道結果，按「重試」會先核對。 |
| `locked` | 進度已經在別的頁面更新，要重新整理。 |
| `failed_uncharged`、`failed_charged` | 失敗。前者沒有扣積分；後者有扣，或還不確定有沒有扣。 |

`createTurnUxCore(options)` 是沒有畫面的版本。另外匯出 `STATUSES`、`TURN_ERRORS`、`TURN_TEXT`、`SLOT_TEXT`、`VERSION`，以及 `chargeOf`、`stepChargeOf`、`isToolFailure`、`turnLocale`、`errorCode`、`slotRows`、`slotFailure`。

## 錯誤處理

AI 失敗、積分不足或呼叫太頻繁時，`execute()` 不會丟錯，請看 `getState()`。遊戲設定不對或連線中斷時，它會先更新狀態列，再丟出錯誤，請用 `try` 接住。

| 訊息 | 原因與處理 |
|---|---|
| `game-turn-ux: game with turn.run and turn.pending is required` | 沒有傳 `game`，或傳錯東西。 |
| `renderSlots needs a game created with { slots: true }` | 遊戲沒有開啟多個存檔格。 |

失敗時狀態列會附上錯誤代碼，玩家可以複製錯誤報告給你。報告裡沒有遊戲內容和 AI 的回覆。

**存檔**

| 代碼 | 意思 |
|---|---|
| `HR-SAVE-FULL` | 這局的存檔放不下下一步。 |
| `HR-SAVE-WRITE` | 送出前存檔沒有寫進去。 |
| `HR-SAVE-OFF` | 存檔功能沒有載入。 |
| `HR-SAVE-UNCHECKED` | 暫時無法確認進度。 |
| `HR-NEWER-SAVE` | 別的頁面有更新的進度。 |
| `HR-UNSAVED` | 上次存檔之後的回合接不回來，可以從存檔接著玩。 |
| `HR-SLOTS-FULL` | 存檔格都用完了。 |
| `HR-SLOT-BUSY`、`HR-SLOT-UNREADABLE`、`HR-SLOT-CHANGED` | 這一格還有一步在等結果、讀不出來、被別的頁面改過。 |

**送出之前**

| 代碼 | 意思 |
|---|---|
| `HR-NOT-SENT` | 還沒送出就停下。最常見的是 `steps` 裡沒有這個步驟。 |
| `HR-NOT-READY`、`HR-BUSY` | 遊戲還沒載入完，或另一個回合正在跑。 |
| `HR-SWITCHED` | 玩家在送出前切換了對話。 |
| `HR-NO-CREDITS`、`HR-STEP-COST` | 積分不足、超過卡片設定的單步上限。 |
| `HR-RATE` | 呼叫太頻繁。 |
| `HR-SIGNED-OUT` | 登入已失效。 |
| `HR-MODEL-TOOLS` | 目前的模型不能用卡片工具，換過模型才會出現「重試」。 |
| `HR-AI-OFF`、`HR-AI-UNAVAILABLE` | 額外的 AI 呼叫沒有開啟、找不到這個 AI 設定。 |
| `HR-CHATS-FULL`、`HR-CONTEXT-FULL` | AI 的對話紀錄滿了、超過模型能讀的長度。 |
| `HR-MSG-NOT-SENT` | 主對話的那一步沒有送出。 |

**AI 的回覆**

| 代碼 | 意思 |
|---|---|
| `HR-AI-NO-MOVE` | AI 沒有呼叫指定的指令。 |
| `HR-AI-BAD-MOVE` | AI 呼叫的內容不符合規則。 |
| `HR-AI-TOO-LONG`、`HR-AI-CUT-OFF` | 回覆太長被截斷、中途斷掉。 |
| `HR-AI-FAILED`、`HR-LINE-DOWN` | 沒有收到任何內容、模型暫時不能用。 |
| `HR-AI-STOPPED` | 玩家停止了，或對話被回溯。 |
| `HR-AI-BLOCKED` | 內容規範擋下了回覆。 |

**結果不明與其他**

| 代碼 | 意思 |
|---|---|
| `HR-NETWORK`、`HR-UNKNOWN`、`HR-NO-RECORD` | 沒有收到結果。重試會先核對，沒完成才重新送出。 |
| `HR-CONFLICT`、`HR-EXPIRED` | 和平台上的紀錄對不上、這一輪已經過期。 |
| `HR-CARD-UPDATED`、`HR-CARD-ERROR` | 卡片改過這一步、卡片送出的內容不被接受。 |
| `HR-OTHER` | 其他問題，報告裡有原始代碼。 |

## 限制與常見問題

**AI 沒照規則行動時，會自動重試嗎？**
`game-core` 會先請它修正一次。還是不行就停下來，讓玩家決定。想自動再試，設定 `autoRetry: { toolFailures: 1 }`，每次都會照用量扣積分。

**沒有看到「換模型」按鈕？**
要提供 `onSwitchModel`。失敗訊息裡提到換模型時也是一樣。

**AI 失敗了，狀態列卻沒有顯示？**
步驟有寫 `fallback` 時，會直接改走它，不當成失敗。另外確認是用 `ux.execute()` 執行，也沒有誤開 `barrier`。

**關掉失敗訊息後，為什麼又出現？**
那一步還沒解決，重新整理或讀檔後會再顯示。重試、跳過，或讓遊戲繼續就會消失。

**怎麼讓遊戲自動一直進行？**
每次 `execute()` 之後看 `getState().status`，是 `'ready'` 才開始下一回合。倒數和自動重試時不要再呼叫。
