# AI 回合狀態條

這個組件（`community/game-turn-ux`）把 AI 回合的各種狀態（思考中、輸入未完成、冷卻倒數、積分不足、模型不支援工具、需核對進度、進度鎖定與執行失敗）整理成一條固定放在內容區最上方的狀態條。待命（`ready`）時完全隱藏；出現時只用一句話告訴玩家現在發生了什麼，並自動附上對應操作按鈕（狀態不明時顯示「核對進度」、可重試失敗顯示「重試」、有換模型入口時顯示「換模型」，傳入 `onSkip` 時一併顯示「跳過」）。

狀態條不顯示金額或試算，實際花費以畫面上方的「紀錄」為準。五種語言（繁、簡、英、日、韓）皆已內建，配色自動跟隨對話頁主題。

**什麼時候用**：適合有 AI 步驟、需要把執行中、冷卻倒數與失敗結果清楚呈現給玩家的遊戲卡。搭配 `official/game-core` 使用；如果卡片完全沒有 AI 呼叫步驟，就不需要裝。

![使用 community/game-turn-ux 在內容區上方呈現的 AI 回合狀態條](media/preview.webp)

*使用 `community/game-turn-ux` 在內容區上方呈現的 AI 回合狀態條*

## 安裝

```sh
hearthroom component add community/game-turn-ux --dir my-game
hearthroom media manifest my-game
```

安裝時會一併帶上 `official/game-core`。跑完第二行後，在素材清單裡幫 `dist/index.mjs` 取個短鍵名（例如 `turn-ux`）。

## 最小範例

```js
const { createTurnUx } = await import(url('turn-ux'));

const turnUx = createTurnUx({
  game,
  sdk,
  barrier: true,                                      // 與 community/game-barrier 並用時避免重複顯示鎖定條
  onStatusChange: (state) => {
    playButton.disabled = ['running', 'needs_reconcile', 'locked', 'rate_limited'].includes(state.status);
  },
  onSwitchModel: () => roster.pickModel(currentSeatId), // 選填：只換失敗那一席的模型
  onSkip: () => playRulebookFallback(currentSeatId),    // 選填：不傳就不顯示「跳過」鍵
});

const removeBanner = turnUx.renderBanner(document.querySelector('#content'));

playButton.onclick = async () => {
  await turnUx.execute(steps).catch(() => {});
};

// 離開時清理：removeBanner(); turnUx.dispose();
```

## API

### `createTurnUx(options)`

建立回合狀態控制器並回傳凍結物件。

| 參數 | 必填 | 預設值 | 說明 |
|---|---|---|---|
| `game` | 是 | — | `official/game-core` 建立的遊戲實例 |
| `sdk` | 否 | `null` | 用來自動偵測玩家語系 |
| `barrier` | 否 | `false` | 與 `community/game-barrier` 並用時設為 `true`，開頁鎖定與核對交給 `game-barrier` |
| `onStatusChange(state)` | 否 | — | 狀態切換時呼叫，用來同步停用或啟用卡片主按鈕 |
| `onSwitchModel(state)` | 否 | — | 玩家按下「換模型」時呼叫（例如直接接 `community/ai-player-roster` 的 `roster.pickModel(seatId)`） |
| `onSkip(state)` | 否 | — | 失敗狀態的「跳過」鍵回調；未提供時不顯示「跳過」。回傳 `false` 可保留失敗提示 |
| `autoRetry` | 否 | `2` | AI 步驟失敗時先自動重試的次數（間隔 1 秒、3 秒）；也可傳 `{ attempts, delaysMs }`，`0` 關閉。積分不足、模型不支援工具、被拒絕的步驟不會自動重試 |
| `dismissible` | 否 | `true` | 自動推進的牌桌卡可設為 `false` 隱藏關閉鈕 |
| `locale`、`copy` | 否 | 自動偵測 | 指定語系或覆寫 `TURN_TEXT` 裡的任一字串 |

### 回傳物件與其他匯出

| 成員 | 說明 |
|---|---|
| `renderBanner(container)` | 把狀態條插入 `container` 最上方並回傳移除函式 |
| `execute(steps)` | 執行一輪 AI 步驟，依進度與結果自動切換狀態條；若 `game.turn.run` 拋錯，會先更新狀態條再把錯誤往外拋 |
| `retry()` | 呼叫 `game.turn.retry()` 在同一回合安全重試失敗步驟 |
| `switchModel()` | 執行 `onSwitchModel(state)` 或開啟平台模型選單 |
| `skip()` | 於失敗狀態呼叫 `onSkip(state)`；除非回傳 `false`，執行後自動收起失敗條 |
| `reconcile()` | 連線核對上一輪尚未確認的進度（僅在玩家按下「核對進度」時呼叫） |
| `refresh()` | 依本機遊戲狀態重算目前狀態條，不主動發網路請求 |
| `setInvalid(message?)`、`clearInvalid()` | 顯示或清除卡片自訂的輸入未完成提示 |
| `dismiss()` | 關閉目前的失敗提示，回到 `ready` |
| `getState()`、`getRunLog()` | 讀取目前狀態物件或本次執行紀錄 |
| `dispose()` | 停止倒數計時器並移除事件監聽 |
| `createTurnUxCore`、`STATUSES`、`chargeOf`、`TURN_TEXT`、`turnLocale` | 無介面核心與輔助工具 |

## 常見問題

**載入頁面時，狀態條會自動連網核對未完成的回合嗎？**
不會。載入時只讀取本機狀態，只有在玩家實際按下「核對進度」按鈕時才會連線核對。

**和 `community/game-barrier` 同時裝的時候，兩條提示會重疊嗎？**
不會。建立時傳入 `barrier: true` 就不會重複顯示鎖定與開頁核對；只要放狀態條的容器在 `game-barrier` 的 `root` 裡面，提示條出現時狀態條就會自動讓位到下方。

**失敗提示會自動消失嗎？**
不會。失敗訊息會留在狀態條上，直到玩家按右側關閉按鈕，或開始下一次操作才回到 `ready`。

**玩家按下「跳過」時，狀態條會自己幫 AI 代打嗎？**
不會。組件不會自己決定怎麼代打；沒傳 `onSkip` 時不會顯示「跳過」鍵，傳入 `onSkip` 後由卡片自己執行規則代打或略過這一步。

**為什麼狀態條裡不顯示花了多少積分？**
實際花費統一由畫面上方的「紀錄」呈現，狀態條只在確定沒有扣積分時說明未扣積分，已扣或未確認時則引導玩家查看上方「紀錄」。

**AI 失敗時會自動重試嗎？**
會。上游錯誤、逾時、網路中斷或模型修正後仍沒叫對工具時，狀態條先顯示「第 1 次重試中…」並自動重試，預設最多 2 次，都失敗才顯示「重試」「換模型」「跳過」。重試沿用 `game.turn.retry()`，已套用的結果不會重複套用，每次重試照實際用量計費。`autoRetry: 0` 可關閉。
