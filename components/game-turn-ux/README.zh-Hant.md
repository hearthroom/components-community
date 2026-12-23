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
| `onOpenSlots()` | 否 | — | 使用存檔格時：只剩一格或沒有空格，狀態列會在回合之間提示一次，附「查看存檔」按鈕呼叫這個函式；在這裡打開存檔面板。存檔格全滿而停住的回合也會給同一顆按鈕 |
| `autoRetry` | 否 | `2` | AI 步驟失敗時先自動重試的次數（間隔 1 秒、3 秒）；也可傳 `{ attempts, delaysMs }`，`0` 關閉。積分不足、模型不支援工具、被拒絕的步驟不會自動重試 |
| `autoCheck` | 否 | `true` | 頁面打開、切回前景或恢復連線時，若有一步等著核對，狀態條會自己核對，並把那一回合接著走完；不會替卡片開始下一回合。設為 `false` 則由玩家自己按。需要 game-core 1.9.8 |
| `dismissible` | 否 | `true` | 自動推進的牌桌卡可設為 `false` 隱藏關閉鈕 |
| `locale`、`copy` | 否 | 自動偵測 | 指定語系或覆寫 `TURN_TEXT` 裡的任一字串 |
| `errorPrefix` | 否 | `'HR'` | 錯誤代碼的前綴，例如 `'WG'` 會顯示 `WG-SAVE-FULL` |

### 回傳物件與其他匯出

| 成員 | 說明 |
|---|---|
| `renderBanner(container)` | 把狀態條插入 `container` 最上方並回傳移除函式 |
| `renderSlots(container, { onClose, label })` | 遊戲用 `{ slots: true }` 建立時：把存檔面板（清單、另存、載入、開新局、刪除，取代或刪除前先確認）畫進 `container`，回傳移除函式 |
| `execute(steps)` | 執行一輪 AI 步驟，依進度與結果自動切換狀態條；若 `game.turn.run` 拋錯，會先更新狀態條再把錯誤往外拋 |
| `stop()` | 給卡片自己的停止鍵用（需要 game-core 1.7.0 以上）：停掉送出中的呼叫、自動重試前的等待和倒數。結清前狀態條顯示「停止中…」。玩家操作前不會再送；除非預設動作已把那一步走完，狀態條會顯示「重試」。沒有東西在進行時回傳 `false` |
| `retry()` | 呼叫 `game.turn.retry()` 在同一回合安全重試失敗步驟 |
| `switchModel()` | 執行 `onSwitchModel(state)` 或開啟平台模型選單 |
| `skip()` | 於失敗狀態呼叫 `onSkip(state)`；除非回傳 `false`，執行後自動收起失敗條 |
| `recheck()` | 只在結果不明的步驟有效（`state.canRecheck`）。遊戲還保留著的那一步會被確認；保留的失敗回合會改顯示「重試」。其他情況，狀態條回到 `ready`，由卡片照常開始下一回合，game-core 送出前會先核對座位。結果不明的步驟不提供「跳過」 |
| `saveAgain()` | 用在 `state.unsaved`（`{ reason: 'full' \| 'write', saving? }`，任何狀態都可能帶著）：上一回合算數，但還沒存起來。遊戲會自動再存，狀態條在回合之間顯示提示和「再存一次」。存好時回傳 `true`。存好之前玩家開始的下一步可能不會送出：狀態條會說明，存好後由玩家重試。`state.savesWaiting` 表示寫入正在等平台的次數限制。需要 game-core 1.10.0 |
| `reconcile()` | 連線核對上一輪尚未確認的進度（玩家按下「核對進度」時呼叫；狀態條也會自己做，見 `autoCheck`）。確認後，同一回合後面確定沒送出的步驟會接著進行，照常計費；只要有一步無法確定，就停下並顯示「重試」 |
| `refresh()` | 依本機遊戲狀態重算目前狀態條，不主動發網路請求 |
| `setInvalid(message?)`、`clearInvalid()` | 顯示或清除卡片自訂的輸入未完成提示 |
| `dismiss()` | 關閉目前的失敗提示，回到 `ready` |
| `getState()`、`getRunLog()` | 讀取目前狀態物件或本次執行紀錄 |
| `dispose()` | 停止倒數計時器並移除事件監聽 |
| `reportText()` | 目前失敗的錯誤報告文字（沒有失敗時是空字串），可放進卡片自己的回報表單 |
| `createTurnUxCore`、`STATUSES`、`chargeOf`、`TURN_TEXT`、`turnLocale`、`TURN_ERRORS`、`errorCode`、`VERSION` | 無介面核心與輔助工具 |

## 錯誤代碼

失敗時狀態條會多一行「錯誤代碼 HR-…」，點開是錯誤詳情與「複製錯誤報告」。報告只有代碼、失敗的步驟與座位標籤、平台回的代碼、例外訊息（截短）、對話模型名稱、元件版本與時間，不含遊戲狀態、輸入或模型回覆。`errorPrefix` 可把 `HR` 換成自己的前綴（A–Z、0–9，最多 8 個字）。`community/game-barrier` 的面板用同一套代碼。狀態條顯示失敗時，`getState().error` 是 `{ key, code, step, actorLabel, raw, reason, sent, name, message, attempts }`。

| 代碼 | 意思 | 重試鈕 |
|---|---|---|
| `HR-SAVE-FULL` | 這局的存檔放不下下一步 | 無 |
| `HR-SAVE-WRITE` | 送出前存檔沒寫進去（限頻、網路） | 有 |
| `HR-SLOTS-FULL` | 存檔格都用完了 | 有，另附「查看存檔」；刪掉一格後自動再試一次 |
| `HR-SLOT-BUSY` | 這一格還有一步在等結算 | 無 |
| `HR-SLOT-UNREADABLE` | 這一格讀不出來（損壞，或是較新版本存的） | 無 |
| `HR-SAVE-OFF` | 存檔功能沒有載入 | 有 |
| `HR-AI-OFF` | AI 功能（contexts）沒有載入 | 有 |
| `HR-NOT-READY` | 遊戲還沒載入或要先處理未完成的回合 | 有 |
| `HR-BUSY` | 另一個回合或還原正在進行 | 有 |
| `HR-SWITCHED` | 玩家在送出前切換了對話 | 無 |
| `HR-NOT-SENT` | 其他送出前就停下的原因 | 有 |
| `HR-NO-CREDITS` | 積分不足 | 有 |
| `HR-STEP-COST` | 這一步超過卡片設定的單步積分 | 無 |
| `HR-CHATS-FULL` | 這段對話的 AI 角色或紀錄已滿 | 有 |
| `HR-CONTEXT-FULL` | AI 席位的紀錄超過所選模型能讀的長度（事件流歷史） | 沒有；有「換模型」，以及「查看存檔」可開新局 |
| `HR-RATE` | 呼叫太頻繁，倒數後重試 | 有 |
| `HR-MODEL-TOOLS` | 目前模型不支援工具 | 有 |
| `HR-AI-UNAVAILABLE` | 平台找不到或停用了這個 AI 角色 | 有 |
| `HR-CONFLICT` | 這一步和平台上的紀錄對不上 | 有 |
| `HR-EXPIRED` | 這一輪的組合已關閉或過期 | 有 |
| `HR-SIGNED-OUT` | 登入失效 | 無 |
| `HR-MSG-NOT-SENT` | 主對話那一步沒有送出 | 有 |
| `HR-AI-NO-MOVE` | 模型沒有呼叫指定的工具 | 有 |
| `HR-AI-BAD-MOVE` | 工具名稱、參數或規則檢查不通過 | 有 |
| `HR-AI-TOO-LONG` | 輸出超過長度被截斷 | 有 |
| `HR-AI-FAILED` | 呼叫結束時沒有收到任何內容（平台沒有說是不是逾時） | 有 |
| `HR-LINE-DOWN` | AI 模型的線路暫時不能用，沒有收到任何內容；「換模型」會排在最前面 | 有 |
| `HR-AI-CUT-OFF` | 已經收到一部分內容，呼叫中途中斷 | 有 |
| `HR-AI-STOPPED` | 呼叫被停止：玩家在 AI 呼叫面板按了停止，或對話回溯、分支時由平台停止；不會自動再送 | 有 |
| `HR-AI-BLOCKED` | 內容規範擋下回應 | 有 |
| `HR-NO-RECORD` | 平台沒有這一步的紀錄（無法證明已送出） | 有 |
| `HR-NETWORK` | 伺服器沒有回應；重試會先確認這一步，沒有完成才重新送出 | 有 |
| `HR-UNKNOWN` | 送出了，但結果未知 | 有 |
| `HR-CARD-UPDATED` | 卡片在失敗後改了這一步 | 無 |
| `HR-CARD-ERROR` | 卡片送出的計畫或參數不被接受 | 無 |
| `HR-NEWER-SAVE` | 別的頁面有更新的進度 | 無 |
| `HR-SAVE-UNCHECKED` | 暫時無法確認進度 | 無 |
| `HR-SLOT-CHANGED` | 讀取之後，另一個頁面存過這一格 | 無 |
| `HR-UNSAVED` | 上次存檔之後的付費回合接不回來 | 無，改為「從存檔接著玩」 |
| `HR-OTHER` | 沒列在表上的代碼（報告裡附原始代碼） | 有 |

## 常見問題

**載入頁面時，狀態條會自動連網核對未完成的回合嗎？**
離開頁面時還有一步在等回覆，就會。核對本身不計費；那一步若已完成，同一回合還沒送出的步驟會接著進行，照常計費。結果仍不明、有一步失敗或被停止、下一步是主聊天訊息，同一個瀏覽器有別的分頁正在跑這一回合，或這一回合是在別的裝置開始的，會留給玩家決定。`autoCheck: false` 可關閉。

**和 `community/game-barrier` 同時裝的時候，兩條提示會重疊嗎？**
不會。建立時傳入 `barrier: true` 就不會重複顯示鎖定與開頁核對；只要放狀態條的容器在 `game-barrier` 的 `root` 裡面，提示條出現時狀態條就會自動讓位到下方。

**失敗提示會自動消失嗎？**
不會。失敗訊息會留在狀態條上，直到玩家按右側關閉按鈕，或開始下一次操作才回到 `ready`。

**玩家按下「跳過」時，狀態條會自己幫 AI 代打嗎？**
不會。組件不會自己決定怎麼代打；沒傳 `onSkip` 時不會顯示「跳過」鍵，傳入 `onSkip` 後由卡片自己執行規則代打或略過這一步。

**為什麼狀態條裡不顯示花了多少積分？**
實際花費統一由畫面上方的「紀錄」呈現，狀態條只在確定沒有扣積分時說明未扣積分，已扣或未確認時則引導玩家查看上方「紀錄」。

**AI 失敗時會自動重試嗎？**
會。上游錯誤、逾時、網路中斷或模型修正後仍沒叫對工具時，狀態條先顯示「第 1 次重試中…」並自動重試，預設最多 2 次，都失敗才顯示「重試」「換模型」「跳過」。重試沿用 `game.turn.retry()`，已套用的結果不會重複套用，每次重試照實際用量計費。`autoRetry: 0` 可關閉。玩家按停止的呼叫不會自動重試。修正途中按的停止，game-core 1.6.0 起才認得。
