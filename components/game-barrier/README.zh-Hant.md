# 全頁遊戲返回與提示

全頁遊戲展開後會蓋住整個對話頁，網站原本的返回鍵也會被遮住。這個組件（`community/game-barrier`）替全頁遊戲準備好五個常用介面：回到對話的按鈕、離開遊戲後的「回到遊戲」入口、AI 回合沒完成時的提示、找不到存檔時的還原選項，以及遊戲需要的 AI 呼叫暫時不能用時的說明畫面。

所有畫面都內建繁體中文、簡體中文、英文、日文、韓文五種語言，配色大多跟著對話頁的主題和深淺色自動切換。

**什麼時候用**：只要你的遊戲卡會展開成全頁畫面（基於 `official/game-core`），就建議裝這個組件。如果遊戲只在對話訊息裡以小卡片呈現、不展開全頁，就不需要裝。

## 安裝

```sh
hearthroom component add community/game-barrier --dir my-game
hearthroom media manifest my-game
```

安裝時會自動帶上 `official/game-core`。跑完第二行後，可以在素材清單裡幫 `dist/index.mjs` 取個短鍵名（例如 `barrier`），方便在程式裡引用。

## 最小範例

```js
const { createBarrier } = await import(url('barrier'));

const barrier = createBarrier({
  sdk, game, root,                          // root：遊戲畫面裡有設定定位的容器元素
  mount: () => adapter.mount(host, game),   // 玩家點「回到遊戲」時會再呼叫一次
  unmount: () => adapter.unmount(),
  onNewGame: () => startNewGame(),          // 提供這個函式，才會開啟從對話紀錄還原進度
});
header.prepend(barrier.closeButton({ onClose: saveDraft }));

await game.save.restore();
await barrier.whenPlayable();               // 對話變唯讀或額外 AI 呼叫暫停時，會停在這裡顯示說明
await adapter.mount(host, game);
barrier.mounted();
```

`createBarrier` 要在 `game.save.restore()` 與 `game.turn.resume()` 之前呼叫。這樣玩家重新整理頁面時，若上一回合的 AI 步驟還沒跑完，提示畫面才能立刻接手。

## 玩家會看到的畫面

| 情境 | 玩家看到的畫面 |
|---|---|
| 遊戲需要的 AI 呼叫不能用（例如卡片設為私人、受限或已無法使用時打開舊對話，或平台暫時關閉額外 AI 呼叫） | 整頁說明，附回到對話的按鈕 |
| AI 回合失敗或結果未確定 | 對話框提供「回到遊戲」；若該步確定沒送出且有傳 `onRetry`，多一顆「再試一次」 |
| 這段對話找不到存檔 | 選擇「從對話紀錄還原」或「開新的一局」 |
| 對話紀錄裡可能有舊進度 | 畫面頂端出現一條不打斷遊戲的還原提示條 |
| 玩家關掉全頁遊戲 | 對話輸入列上方出現「回到遊戲」入口 |

每種整頁提示畫面的左上角都會自動放上回到對話的按鈕；提示畫面蓋住遊戲時，遊戲原本的關閉鍵會暫時藏起來。

![遊戲裡的 AI 暫時不能用時的「目前無法遊玩」畫面](media/cant-play.webp)

*遊戲裡的 AI 暫時不能用時的「目前無法遊玩」畫面*

![AI 回合未完成時的「這一步沒有完成」提示框（提供「再試一次」與「回到遊戲」）](media/not-finished.webp)

*AI 回合未完成時的「這一步沒有完成」提示框（提供「再試一次」與「回到遊戲」）*

![這段對話找不到存檔時，選擇「從對話紀錄還原」或「開新的一局」](media/restore.webp)

*這段對話找不到存檔時，選擇「從對話紀錄還原」或「開新的一局」*

![畫面頂端的「這段對話有先前的進度」還原提示條](media/restore-strip.webp)

*畫面頂端的「這段對話有先前的進度」還原提示條*

![關掉全頁遊戲後，對話輸入框上方的「回到遊戲」入口](media/back-to-game.webp)

*關掉全頁遊戲後，對話輸入框上方的「回到遊戲」入口*

## API

### `createBarrier(options)`

建立介面控制器，綁定遊戲狀態並回傳控制物件。

| 參數 | 必填 | 說明 |
|---|---|---|
| `sdk` | 是 | 遊戲環境提供的 SDK 物件 |
| `game` | 是 | `official/game-core` 建立的遊戲實例 |
| `root` | 是 | 遊戲畫面裡有設定定位的容器元素，提示畫面會蓋在它上面 |
| `mount()` | 是 | 把遊戲畫面放上頁面的函式，玩家從「回到遊戲」回來時會再呼叫一次 |
| `unmount()` | 是 | 把遊戲畫面從頁面收起的函式 |
| `onNewGame()` | 否 | 在這段對話開新局的函式；遊戲核心拒絕開局時回傳 `false`。傳入後才會啟用從對話紀錄還原 |
| `onRetry()` | 否 | AI 回合確定沒送出時，在對話框多放一顆「再試一次」按鈕 |
| `needs` | 否 | 遊戲需要的功能清單，預設為 `['contexts']`；只用一般 AI 對話、不需要額外 AI 呼叫的卡傳 `[]` |
| `canRestore()` | 否 | 卡片自訂的還原檢查，回傳 `false` 時暫不顯示還原選項 |
| `onStripChange(height)` | 否 | 頂端還原提示條出現或消失時呼叫，傳入提示條高度 |
| `text` | 否 | 覆寫匯出常數 `BARRIER_TEXT` 裡的任何一句文字 |
| `errorPrefix` | 否 | 每個面板顯示的短錯誤代碼前綴（預設 `HR`，代碼與 `community/game-turn-ux` 相同，例如 `HR-NO-CREDITS`） |

### 回傳物件的成員

| 成員 | 說明 |
|---|---|
| `whenPlayable()` | 等目前環境滿足 `needs` 裡的所有功能後才 resolve；首次載入也會等對話紀錄舊進度查詢（最多約 3 秒） |
| `mounted()` | 通知組件你的遊戲畫面已經放上頁面 |
| `closeButton({ className, onClose })` | 回傳一顆回到對話的按鈕；點擊後先跑 `onClose`，再關掉全頁畫面並收起遊戲 |
| `offerRestore()` | 手動打開「從對話紀錄還原／開新的一局」視窗 |
| `offerHistoryRestore()` | 手動顯示頂端的還原提示條 |
| `blocked` | 目前是否有整頁提示畫面蓋住遊戲 |
| `restoreOffered` | 目前是否正在顯示還原選項 |

## 常見問題

**提示畫面蓋的位置不對，或沒有撐滿畫面？**
檢查傳給 `root` 的元素有沒有設 CSS `position: relative` 或 `position: absolute`。提示畫面是靠它定位的。

**頂端的還原提示條擋到遊戲頁首怎麼辦？**
在 `root` 上設定 CSS 變數 `--hr-game-strip-top`（填入頁首高度），提示條就會從頁首下方開始顯示。

**為什麼關掉遊戲後，輸入列上方沒出現「回到遊戲」？**
直接呼叫 `sdk.stage.close()` 不會發出 `stage:close` 事件，組件也就不會收到關閉通知。改用 `barrier.closeButton()`，它會一併處理關閉與收尾。

**傳了 `onNewGame` 之後，還需要自己做「沒有存檔」的畫面嗎？**
不用。傳入 `onNewGame` 代表還原流程交由這個組件處理，卡片自己不要再顯示「沒有存檔」面板，也不要在背景自動從對話紀錄還原。

**額外 AI 呼叫（`contexts`）失敗時，會跳出提示對話框嗎？**
不會。提示對話框只處理一般對話推進的 AI 回合。額外 AI 呼叫的結果請顯示在卡片自己的狀態列裡，而且只有確認結算為零積分時才標示為免費。

**遊戲核心回報 `newer_progress` 或 `progress_unverified` 時該怎麼處理？**
這代表進度已上鎖，組件會自動收起還原選項。這時卡片只要用純文字請玩家重新整理頁面即可，不要另外放重新整理按鈕。

**這個組件會改到頁面上的其他樣式嗎？**
它只會在 `document.head` 加入一份全域樣式表 `#hr-game-barrier-css`，配色大多從對話頁的主題變數讀取。
