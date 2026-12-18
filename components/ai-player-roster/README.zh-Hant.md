# AI 玩家席位大廳

這個組件（`community/ai-player-roster`）替多人 AI 對戰或合玩遊戲卡畫出開局大廳：玩家可以在開局前增減 AI 玩家、切換「純觀戰（AI 對戰）」模式，並幫每一位 AI 單獨挑選模型與遊玩風格。未單獨指定的 AI 席位會跟隨畫面上方的全卡模型，切換上方模型時只會更新跟隨席位，玩家單獨挑好的模型會保留原樣。

組件只負責開局大廳的座位與選單，對局中的血量、徽章與「開始遊戲」按鈕仍由卡片自己畫。五種語言（繁、簡、英、日、韓）皆已內建，顏色跟隨對話頁主題。

**什麼時候用**：適合有兩位以上玩家或 AI 對手（例如桌遊、派對推理、棋牌、多角色對戰），而且想讓玩家為各席 AI 指定不同模型或風格的遊戲卡。如果遊戲只有單一 AI 角色、沒有座位概念，就不需要裝。

![使用 community/ai-player-roster 呈現的開局大廳，可為各席 AI 挑選模型與遊玩風格](media/preview.webp)

*使用 `community/ai-player-roster` 呈現的開局大廳，可為各席 AI 挑選模型與遊玩風格*

## 安裝

```sh
hearthroom component add community/ai-player-roster --dir my-game
hearthroom media manifest my-game
```

這個組件不依賴 `official/game-core`，但卡片需要在設定裡宣告各席對應的 `contexts`。跑完第二行後，在素材清單裡幫 `dist/index.mjs` 取個短鍵名（例如 `roster`）。

## 最小範例

```js
const { createRoster } = await import(url('roster'));

const roster = createRoster({
  sdk,
  minPlayers: 2,
  maxPlayers: 4,
  slots: [
    { seatId: 's1', contextId: 'bot-1', allowHuman: true },
    { seatId: 's2', contextId: 'bot-2' },
    { seatId: 's3', contextId: 'bot-3' },
    { seatId: 's4', contextId: 'bot-4' },
  ],
  personas: [
    { id: 'bold', label: '激進', hint: '喜歡冒險搶攻', promptVars: { style: 'aggressive' } },
    { id: 'calm', label: '穩健', hint: '先守後攻', promptVars: { style: 'cautious' } },
  ],
  onChange: (state) => {
    startButton.disabled = state.seats.filter((s) => s.kind !== 'empty').length < 2;
  },
});

await roster.mount(document.querySelector('#lobby'));
// 開局時為每席取得提示詞變數：const vars = roster.seatVars('s2');
// 離開大廳時清理：roster.unmount();
```

## API

### `createRoster(config)`

建立大廳控制器並回傳凍結物件。

| 參數 | 必填 | 預設值 | 說明 |
|---|---|---|---|
| `slots` | 是 | — | 座位清單 `[{ seatId, contextId?, allowHuman? }]` |
| `personas` | 是 | — | 風格清單 `[{ id, label, hint?, promptVars? }]`；只有 `label` 與 `hint` 會顯示給玩家，`promptVars` 不會進畫面或無障礙文字 |
| `minPlayers`、`maxPlayers` | 是 | — | 開局人數下限與上限 |
| `sdk` | 否 | `null` | 用來讀取語系與向環境取得可用模型清單 |
| `allowSpectate` | 否 | `true` | 是否顯示「純觀戰（AI 對戰）」開關 |
| `onChange(state)` | 否 | — | 座位、觀戰、模型或風格變動時呼叫 |
| `locale`、`copy` | 否 | 自動偵測 | 指定語系或覆寫 `ROSTER_TEXT` 裡的任一字串 |

### 回傳物件與其他匯出

| 成員 | 說明 |
|---|---|
| `mount(el)`、`unmount()` | 把大廳畫到容器 `el` 裡，或收起並清理監聽 |
| `getState()` | 回傳 `{ spectating, seats }`；每席包含 `seatId`、`kind`（`'human' \| 'bot' \| 'empty'`）、`contextId`、`name`、`modelId`、`modelName`、`personaId`、`error` |
| `addBot()`、`removeBot(seatId)` | 新增或移除 AI 席位 |
| `setSpectating(on)` | 切換純觀戰模式（開啟時 1 號席會轉成可選模型的 AI 席） |
| `setSeatModel(seatId, modelId \| null)` | 指定某席的模型，傳 `null` 回到跟隨上方模型 |
| `setSeatPersona(seatId, personaId)` | 指定某席的遊玩風格 |
| `markSeatError(seatId, code \| null)` | 標記或清除該席的模型錯誤（例如 `'MODEL_UNSUPPORTED'`） |
| `syncFromHost()` | 與上方全卡模型同步跟隨席位的顯示名稱 |
| `seatVars(seatId)` | 取得該席對應風格的 `promptVars`，供卡片送 AI 呼叫用 |
| `listModels(seatId)` | 讀取該席可選的模型清單 |
| `createRosterCore`、`groupModels`、`rosterView`、`modelMenuView`、`ROSTER_TEXT`、`rosterLocale`、`rosterCopy` | 無介面核心與輔助工具 |

## 常見問題

**玩家從畫面上方換了全卡模型，個別 AI 席位選好的模型會被清掉嗎？**
不會。未單獨指定的「跟隨」席會換成新的模型，玩家單獨挑好的席位會保留原樣。想讓某席回到跟隨，打開該席的模型選單選第一列「跟隨上方模型」即可。

**風格的 `promptVars` 會暴露給玩家看到嗎？**
不會。畫面與無障礙屬性只會顯示你明寫在 `personas` 裡的 `label` 與 `hint`，`promptVars` 只透過 `seatVars(seatId)` 回傳給卡片程式使用。

**某席選的模型在實際呼叫時被拒絕怎麼辦？**
呼叫 `roster.markSeatError(seatId, 'MODEL_UNSUPPORTED')`，該席的模型晶片就會加上紅框與更換提示，玩家換成別的模型成功後會自動清除。
