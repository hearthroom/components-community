# 聊天檢定與視覺擲骰卡片

這個組件（`community/chat-check-roll`）為文字冒險與桌上角色扮演（TRPG）卡片提供可重現的屬性檢定（`d20`、`d100`、`2d6` 與對抗／自訂區間查表）。程式會在資訊防火牆內先算出真實成敗（把隱藏難度與未命中的陷阱留在腳本記憶體裡）、播放擲骰動畫，再把算好的檢定結果送回聊天讓 AI 演出，避免模型自己編造點數或暗中放水。

卡片文字內建五種語言，配色跟隨對話頁深淺色主題，並自動配合系統的減少動態設定。

**什麼時候用**：適合聊天冒險或跑團卡需要視覺擲骰檢定（`d20`、`d100`、`2d6`、對抗表）、優勢／劣勢修正，以及隱藏目標難度的場合。如果只需要無畫面的隨機計算（掉寶權重、保底計數、牌堆、純骰子公式），直接裝 `community/game-rng-kit` 即可。

![使用 community/chat-check-roll 呈現的視覺擲骰檢定卡片與修正明細](media/preview.webp)

*使用 `community/chat-check-roll` 呈現的視覺擲骰檢定卡片與修正明細*

## 安裝

```sh
hearthroom component add community/chat-check-roll --dir my-card
hearthroom media manifest my-card
```

安裝時會一併帶上 `community/game-rng-kit`，不依賴 `official/game-core`。跑完第二行後，在素材清單裡幫 `dist/index.mjs` 取個短鍵名（例如 `chat-check-roll`）。

## 最小範例

```js
const { createCheckRoller } = await import(url('chat-check-roll'));

const roller = createCheckRoller({
  seed: 'antiques-night-1',
  sdk,
  sfx,   // 選填：community/sfx-synth
  juice, // 選填：community/game-juice
});

roller.mount(container, {
  label: '撬鎖',
  system: 'd20',
  stat: 3,
  statLabel: '敏捷',
  modifiers: [{ label: '生鏽開鎖器', value: -1 }],
  dc: 14,
  firewall: true,
  triggers: {
    success: { effect: '門鎖應聲打開', stateDelta: { doorOpen: true } },
    failure: { effect: '未觸發陷阱' },
    critFailure: { effect: '觸發毒針陷阱', stateDelta: { hpDelta: -4 } },
  },
}, {
  onRoll: ({ internal }) => applyLocalState(internal.stateDelta),
});

sdk.on('dispose', () => roller.destroy());
```

## API

### `createCheckRoller(options)` 與 `mountCheckCard(options)`

`createCheckRoller` 統一管理單一確定性隨機數流、公開檢定紀錄與掛載卡片；`mountCheckCard` 則可直接單獨掛載一張擲骰卡。

| 參數 | 適用函式 | 必填 | 說明 |
|---|---|---|---|
| `seed`、`rng` | 兩者皆可 | 否 | 種子字串或隨機數實例，用來保證檢定結果可重現 |
| `sdk` | 兩者皆可 | 否 | 用來偵測語系、填入輸入框草稿，或在點擊時同步送出檢定訊息 |
| `sfx`、`juice` | 兩者皆可 | 否 | 選接 `community/sfx-synth` 與 `community/game-juice`，依成敗檔次同步播放音效與震動 |
| `locale`、`copy` | 兩者皆可 | 否 | 指定語系或覆寫 `CHECK_ROLL_TEXT` 裡的任一字串 |
| `maxHistory` | `createCheckRoller` | 否 | `roller.history` 保留的公開檢定紀錄筆數上限 |
| `container` | `mountCheckCard` | 是 | 掛載擲骰卡片的目標 DOM 容器 |
| `check`、`resolution` | `mountCheckCard` | 是 | 點擊時要擲的檢定設定，或已先算好的檢定結果 |
| `allowReroll`、`fillInput` | `mountCheckCard` | 否 | 是否允許重擲，或改為填入 `sdk.input` 草稿而不直接送出 |
| `onRoll`、`onSend`、`onFill` | `mountCheckCard` | 否 | 事件回呼，接收 `{ publicResult, promptText, internal }` |

### 純函式檢定引擎與支援規則

`resolveCheck(spec, { rng?, seed?, locale?, copy? })` 不碰 DOM，直接回傳 `{ publicResult, promptText, internal }`；`formatCheckPrompt(resolution, { locale?, copy?, marginMode? })` 產生送回聊天的五語檢定摘要（`marginMode` 支援 `'band'`、`'exact'`、`'none'`）。

| `spec.system` | 內建檢定規則 |
|---|---|
| `'d20'` | `1d20`、優勢 `'advantage'`（`2d20kh1`）、劣勢 `'disadvantage'`（`2d20kl1`）、自然 20／1 大成功與大失敗、選填 `partialMargin` |
| `'d100'` | 向下百分骰檢定，支援 `'regular'`、`'hard'`（1/2）、`'extreme'`（1/5）難度門檻、`bonusDice`／`penaltyDice`（`0`–`3` 顆獎勵／懲罰十位骰），以及技能 `<50` 於 `96`–`100` 大失敗、`>=50` 於 `100` 大失敗 |
| `'2d6'` | 區間判定（`6-` 失敗、`7`–`9` 部分成功、`10+` 成功）、優勢（`3d6kh2`）、劣勢（`3d6kl2`）、選填 `12+`／`2` 大成功與大失敗 |
| `'opposed'` | 與隱藏對手的對抗擲骰（`opponentExpr`＋`opponentStat`），或自訂區間查表（`table`） |

### 回傳物件與常數

| 成員／匯出 | 說明 |
|---|---|
| `roller.roll(spec)` | 用共用隨機流結算一次檢定，並把 `publicResult` 記進 `roller.history` |
| `roller.mount(container, spec, cardOptions?)` | 掛載綁定該隨機流的擲骰卡，回傳 `{ element, roll, result, destroy }` |
| `roller.formatPrompt(resolution, options?)` | 依目前語系格式化檢定結果字串 |
| `roller.destroy()` | 卸載並清理該控制器管理的所有擲骰卡 |
| `CHECK_SYSTEMS`、`CHECK_STANCES`、`CHECK_TIERS`、`CHECK_TIER_FEEDBACK`、`CHECK_ROLL_CSS_VARS`、`CHECK_ROLL_TEXT`、`checkRollLocale` | 規則與結果檔次常數（`'critSuccess'`、`'success'`、`'partial'`、`'failure'`、`'critFailure'`）、音效手感對應表、CSS 變數與語系工具 |

## 常見問題

**玩家能不能從擲骰總和與聊天摘要反推出隱藏的 `dc` 難度？**
預設 `firewall: true` 時不會。隱藏的 `dc`、`threshold`、`opponentStat`、自訂 `table` 與未命中的 `triggers` 都只留在 `internal`（不寫入 `publicResult` 與 `promptText`），且 `marginMode` 預設為區間描述 `'band'` 而非精確差值 `'exact'`，無法加減反推目標值。

**骰子滾動動畫會消耗遊戲隨機數、導致重播結果改變嗎？**
不會。滾動動畫使用獨立的視覺狀態，不會讀取遊戲的 `rng`。搭配 `official/game-core` 時，請在指令裡呼叫 `resolveCheck(spec, { rng: ctx.rng })`，再把 `{ resolution }` 傳給 `mountCheckCard` 顯示。

**為什麼建議直接用擲骰卡內建的送出按鈕回傳結果？**
`sdk.message.send(promptText)` 必須在玩家點擊的同步手勢內呼叫（中間不能經過 `await`）。內建送出鈕已處理好同步呼叫；若想讓玩家先補台詞再送出，可傳入 `fillInput: true`。

**這個組件會自己呼叫 AI 或讀取卡片未公開設定嗎？**
不會。它完全在卡片本地端運算，不發起任何 AI 呼叫，也不讀取未公開角色設定或 Lorebook。
