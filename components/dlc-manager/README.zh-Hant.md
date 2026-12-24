# 遊戲內 DLC 管理

`community/dlc-manager` 在遊戲裡列出你替這張卡發布的 DLC，顯示哪些已啟用，玩家不必離開遊戲就能開關。頁面重新載入前，它會先存好遊戲；載入後帶玩家回到原本的畫面，並說明改了什麼。

清單只包含卡片作者自己的 DLC，不列出玩家做的擴充。你可以直接用現成的清單，也可以只取狀態與開關，自己畫介面。

**什麼時候用**：遊戲有人物包、地圖、劇情這類 DLC，想讓玩家在遊玩時就找得到。如果只是要切換某個 DLC 裡的世界書分包，改用 `sdk.workshop.packs`。

![community/dlc-manager 在遊戲設定頁畫出的 DLC 清單](media/preview.webp)

*`community/dlc-manager` 在遊戲設定頁畫出的 DLC 清單*

## 安裝

```sh
hearthroom component add community/dlc-manager --dir my-game
hearthroom media manifest my-game
```

檔案會放在 `assets/components/community/dlc-manager@<版本>/`。建議在素材清單替 `dist/index.mjs` 取一個短鍵名，例如 `dlc-manager`，以後升級就不必改程式碼。

## 最小範例

```js
const { createDlcManager } = await import(url('dlc-manager'));

const dlc = createDlcManager({
  sdk,
  beforeReload: () => (playing ? game.save.checkpoint() : true),  // 存好遊戲；存檔失敗就不會切換
  screen: () => currentScreen,                                    // 小型 JSON 值，重新載入後原樣交還
  onResume: (screen) => openScreen(screen),                       // 剛因為切換 DLC 而重新載入
});

await restoreGame();                                              // 你自己的程式：先讀回存檔
await dlc.load();

// 在設定頁：
const remove = dlc.render(document.querySelector('#dlc'));
```

## API

### `createDlcManager(options)`

| 參數 | 必填 | 說明 |
|---|---|---|
| `sdk` | 是 | 沙盒頁的 `sdk`；一般頁傳 `window.stage` |
| `beforeReload({ id, on })` | 是 | 存好遊戲。丟出錯誤、回傳 `false` 或 `{ ok: false }` 時不會切換。平台最多等 5 秒。還沒開局時 `game.save.checkpoint()` 沒有東西可存、會回報失敗，這時請回傳 `true` |
| `screen()` | 否 | 回傳重新載入後要回到的畫面，格式是小型 JSON 值 |
| `onResume(screen)` | 否 | 重新載入後的頁面讀到清單時呼叫一次，帶回 `screen()` 當時的值 |
| `words(item)` | 否 | 已發布的名稱或簡介太長時，回傳自己的 `{ name, summary }`。`summary: ''` 會不顯示簡介 |
| `locale`、`copy` | 否 | 指定語言，或換成自己的文字。`copy: { title: '船隊補給' }` 會改標題 |
| `store` | 否 | 跨重新載入保存紀錄的 `{ get, set, remove }`，要直接回傳結果，不能用 Promise。預設用這個分頁的 `sessionStorage` |

### 方法

| 方法 | 說明 |
|---|---|
| `render(container, { heading? })` | 畫出清單，回傳移除用的函式。`heading: false` 不顯示標題 |
| `load()` | 讀取清單。頁面開始時呼叫一次；`render()` 也會呼叫 |
| `set(id, on)` | 開關一個 DLC。請直接在點擊處理函式裡呼叫 |
| `getState()`、`subscribe(listener)` | 目前狀態與變動通知；`subscribe` 回傳取消訂閱的函式 |
| `dismiss()`、`dispose()` | 清掉結果訊息；停止全部運作 |

一頁建立一個管理物件就好，`render()` 可以呼叫多次。

### 狀態

| 欄位 | 說明 |
|---|---|
| `phase` | `loading`、`ready`、`error`；平台沒有提供這項功能時是 `unsupported` |
| `scope` | `chat`：只改這段對話。`new`：還沒有對話，會用在之後的新對話 |
| `canChange` | 玩家沒有登入時是 `false` |
| `items` | `{ id, name, summary, coverUrl, rating, kinds, on, state, costs, reloads, confirm, locked }` |
| `busy` | 切換進行中是 `{ id, on, reloading }` |
| `notice` | 最近一次的結果：`{ kind: 'changed', … }` 或 `{ kind: 'failed', key, … }` |

`createDlcCore` 的用法相同，但沒有 `render()`、`locale` 與 `text`。`DLC_TEXT` 是五種語言的文字。

## 出錯時

清單會告訴玩家發生了什麼事。自己畫介面時請讀 `getState()`：切換被拒時，`notice` 是 `{ kind: 'failed', key, … }`。除了連線中斷，DLC 都維持原樣。

| 發生什麼事 | 怎麼判斷 | 你要做什麼 |
|---|---|---|
| 存檔失敗，或超過 5 秒 | `key: 'save'` | 檢查 `beforeReload`：要在 5 秒內完成，存好後不要回傳 `false` |
| `set()` 不是在點擊時直接呼叫 | `key: 'gesture'` | 在點擊處理函式裡直接呼叫，前面不要等待其他工作 |
| AI 還在回覆，或上一次切換還沒完成 | `key: 'busy_reply'`、`'busy_calls'`、`'busy_set'` | 不用處理，玩家稍後再切換 |
| 玩家沒有登入，或還沒確認年齡 | `key: 'login'`、`'adult'` | 不用處理 |
| 切換途中連線中斷 | `key: 'network'` | 可能已經切換成功，不要寫成失敗。下一次 `load()` 會重讀清單並確認結果 |
| 頁面重新載入了，但 DLC 沒有切換 | `key: 'unchanged'` | 不用處理，玩家可以再試一次 |
| 清單讀不到 | `phase: 'error'` | `render()` 會顯示「再試一次」；自己畫介面時再呼叫一次 `load()` |
| 平台在這裡不提供開關 | `phase: 'unsupported'` | 讓遊戲照常進行。清單會請玩家改用對話頁選單裡的「擴充」 |

## 常見問題

**為什麼有些 DLC 沒有開關？**
你設成預設加入的 DLC，要等對話開始後才能停用。在那之前，清單會寫明原因，不放開關。

**切換會影響進行中的遊戲嗎？**
頁面會重新載入，所以要從存檔還原遊戲。如果 DLC 提供人物這類資料，請在開局時把這一局要用的內容抄進遊戲狀態。

**怎麼配合卡片的外觀？**
清單使用卡片的 `--chat-*` 顏色。組件樣式放在 CSS layer 裡，你在卡片裡替 `.hr-dlc-row` 等 `.hr-dlc-*` 寫的一般樣式會優先。

**有個 DLC 沒有名稱和封面，是壞了嗎？**
不是。玩家確認年齡之前，平台不會提供這兩項。清單會標示限 18 歲以上，玩家啟用時由平台開啟年齡確認。
