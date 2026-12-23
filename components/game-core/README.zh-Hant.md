# 遊戲規則與存檔核心

這個組件（`community/game-core`）負責遊戲卡的規則與存檔。你寫好開局狀態和每個動作的規則（例如撿一枚代幣、結束回合），核心會檢查每次操作合不合法、更新 JSON 狀態，再通知畫面重畫。AI 想走一步棋時，也必須經過同一套規則，不能亂改分數。

它同時幫你把進度自動存在這段對話裡：玩家重新整理、換聊天再回來、倒帶對話時，進度都對得上。花積分的 AI 步驟支援先報價再確認，斷線也不會重複扣。

**什麼時候用**：只要你的遊戲卡有程式規則、分數、存檔，或需要讓按鈕、鍵盤和 AI 共用同一套操作檢查，就裝這個組件。其他四個官方組件都會自動帶上它。如果你的卡只靠 AI 文字推進、沒有程式規則（例如純文字冒險），就不需要裝。

![由 community/game-core 統一管理的操作檢查、對話存檔與重播流程](media/cover.webp)

*由 `community/game-core` 統一管理的操作檢查、對話存檔與重播流程*

## 安裝

先登入能存取組件目錄的帳號，從卡片資料夾的上一層執行（把 `my-game` 換成你的資料夾名）：

```sh
hearthroom component add community/game-core --dir my-game
hearthroom component verify my-game
```

CLI 會把安裝版本和目錄記在 `hearthroom.lock.json`，把這份檔案和卡片留在一起，其他人就能裝到同一個版本。

## 最小範例

下面範例需要 Node.js 24 或更新版本。存成 `my-game/demo-counter.mjs`，在本機用空物件代替 SDK，就能直接跑通計數規則：

```js
import { readFile } from 'node:fs/promises';

const lockUrl = new URL('./hearthroom.lock.json', import.meta.url);
const { components } = JSON.parse(await readFile(lockUrl, 'utf8'));
const core = components.find(({ id }) => id === 'community/game-core');
if (!core) throw new Error('Install community/game-core first.');

const { createGame } = await import(new URL(`${core.dir}/dist/index.mjs`, import.meta.url));
const game = createGame({
  id: 'demo-counter',
  saveVersion: 1,
  initial: () => ({ tokens: 0 }),
  commands: {
    collect: {
      description: 'Collect one token',
      schema: { type: 'object', additionalProperties: false },
      apply(state) {
        state.tokens += 1;
        return [{ type: 'token:collected' }];
      },
    },
  },
}, {}, { seed: 'counter-demo' });

const move = game.dispatch('collect', {});
if (!move.ok) throw new Error(move.error);
console.log(game.state.tokens); // 1
```

執行後，終端機會印出 `1`：

```sh
node my-game/demo-counter.mjs
```

### 接到卡片畫面

卡片正式啟動時，環境會提供 `sdk`，建卡流程會產生素材網址清單 `assetManifest`，一起傳進 `createGame(definition, sdk, { assetManifest })` 即可（參考 [港口卡啟動範例](../../cards/harbor/launch.mjs)）。

用 `game.on('state:change', () => render(game.state))` 讓畫面跟著狀態更新。如果遊戲有存檔，先等 `await game.save.restore()` 回傳 `true` 再開放操作；玩家確認開新局時呼叫 `game.save.startNew()`，同樣等回傳 `true` 再開放。開了 `{ slots: true }` 時，玩家按的開新局改用 `await game.slots.startNew()`；`game.save.startNew()` 只留給開頁沒有存檔時，卡片自動開的那一局。

## API

### `createGame(definition, sdk, options)`

建立遊戲實例，綁定規則定義、環境 SDK 與素材清單。

| 參數 | 必填 | 說明 |
|---|---|---|
| `definition` | 是 | 遊戲定義物件，包含 `id`、`saveVersion`、`initial()` 與 `commands` |
| `sdk` | 是 | 遊戲環境提供的 SDK 物件；本機單獨測試規則時可傳 `{}` |
| `options` | 否 | 額外設定，例如本機重播用的 `{ seed }` 或正式啟動用的 `{ assetManifest }`；`{ slots: true }` 改用存檔格（見下方），`{ slots: { label(state) } }` 另外替存檔取名。`{ slots: { max: 8 } }` 讓遊戲少用一些存檔鍵，不用滿 10 把（見常見問題）。 |

### 常用方法與屬性

| 成員 | 說明 |
|---|---|
| `game.dispatch(name, args)` | 驗證並執行一個動作，回傳執行結果（`{ ok, error }`） |
| `game.state` | 讀取目前的遊戲狀態（JSON 物件） |
| `game.on('state:change', fn)` | 狀態變更或還原後觸發回呼，用來更新畫面 |
| `game.log()`、`game.replay(log)`、`hashState(state)` | 匯出操作紀錄、從相同起點重播並比對狀態雜湊，方便排查 bug |
| `game.turn.run(steps)` | 玩家按下行動後直接執行 AI 回合；不向玩家顯示預估或上限積分，實際花費由平台卡片操作紀錄顯示 |
| `game.turn.resume({ manual: true })` | 付費回合送出結果不明時，等玩家點擊核對後繼續確認狀態 |
| `game.turn.stop()` | 給卡片自己的停止鍵用：停掉送出中的呼叫，照已用量扣點，後面不再送出。有預設動作的步驟會照預設動作走完，其他步驟可用 `game.turn.retry()` 從停下的地方繼續。沒有呼叫在跑時回傳 `false`。`ai.call` 沒收到結果、以 `unknown` 結束時，在遊戲狀態沒變的情況下再呼叫一次同樣的內容，就會拿回第一次的結果，不會重複扣點 |
| `game.save.continueFromSave()` | 回合丟出 `unsaved_progress`（存檔之後的付費回合無法重播，例如 `replay: 'none'` 的步驟）時，從存檔接著玩；之後再跑一次該回合 |
| `game.save.restore()`、`game.save.startNew()`、`game.save.checkpoint()` | 讀取目前對話的存檔、開新局，或主動存下一個檢查點 |
| `game.save.failure()`、`game.save.retry()`、`game.save.waiting()` | 已完成的回合就算沒存進平台，結果照樣算數。存好之前 `failure()` 回傳 `{ code, full, message, tries }`，平常是 `null`；遊戲會自動再存，`retry()` 是立刻再存一次。存好之前，下一步可能在送出前被擋下（`error.heldBySave`，不扣點），收到 `save:recovered` 再開始即可。`waiting()` 表示寫入是否在等平台的次數限制。事件：`save:failed`、`save:recovered`、`save:waiting`、`save:caught-up` |
| `game.assets.url(key)`、`game.assets.preload(group)` | 從素材清單查詢網址，或預先載入一整組素材 |
| `game.locked` | 進度因發現較新存檔或無法核對而鎖定時的狀態 |
| `TURN_ERROR_CODES` | `game.turn.run()` 丟出的錯誤代碼（`err.code`）；`err.sent === false` 代表這次呼叫沒有送到模型 |
| `game.slots.list()`、`saveAs(key?)`、`load(key)`、`startNew()`、`remove(key)`、`usage()` | 開了 `{ slots: true }` 才有：列出存檔格、把正在玩的局另存成副本、把存檔載入這段對話的自動存檔、開新局、刪除一格（`'legacy'` 刪除 1.x 存檔）、計算 10 格的用量 |
| `definition.channel` | 開了 `{ slots: true }` 且主機有卡片串流時：AI 席透過平台記憶，存檔、載入與開新局都會帶著記憶一起走（見常見問題） |

更多整合細節見 [整合指南](./AGENTS.md) 與 [TypeScript 型別](../../contracts/game.d.ts)。

## 常見問題

**為什麼用同一份紀錄重播，結果跟原本不一樣？**
狀態和動作參數都必須能序列化成 JSON；規則裡如果需要亂數，改用 `ctx.rng` 而不是 `Math.random()`，重播才會得到完全相同的結果。

**付費 AI 回合需要什麼條件？送出結果不明時怎麼辦？**
付費回合需要可寫入的存檔、已核對的目前對話進度，以及該步驟所需的 SDK 功能。如果送出後結果不明，先保留尚未確認的狀態，等玩家手動按核對再呼叫 `game.turn.resume({ manual: true })`。

**遊戲裡有不想讓 AI 看到的隱藏資訊怎麼辦？**
不要把機密或隱藏資料放進模型輸入。含隱藏資訊的步驟可以設 `replay: 'none'`，並只傳入模型當下需要知道的欄位。

**`game.locked` 上鎖時，畫面該怎麼處理？**
這表示核心偵測到較新的存檔進度，或目前無法核對進度。請用文字提示玩家重新整理網頁，或離開後再重新進入這張卡片。

**組件本身包含遊戲畫面嗎？**
不包含。畫面可以直接用一般網頁元素（HTML/DOM）寫，也可以搭配 `official/engine-phaser`（2D）或 `official/engine-three`（3D）。

**卡片換成另一個遊戲，舊存檔會怎樣？**
存檔跟著定義裡的遊戲 `id`。換成 `id` 不同的遊戲後，舊遊戲的存檔會被略過，新遊戲第一次存檔時覆蓋。想讓玩家保留進度，請沿用同一個 `id`，並提高 `saveVersion`、提供 `migrate`。

**AI 席的歷史不放在存檔裡，要怎麼記得？（1.3.0）**
遊戲定義加上 `channel`（桌遊用 `community/multi-context-table` 1.4.0 的 `tableChannel()`），並開啟 `{ slots: true }`。每次 AI 呼叫前，核心會把遊戲後來記錄的內容寫進這段對話的卡片串流，各席的 context 從串流讀自己的那一份。`saveAs` 會在副本中固定這段串流；`load` 讓每一席回到該存檔（來自別段對話的存檔，或固定點已被擠掉的存檔，各席會從遊戲自己的紀錄重新開始）；開新局會得到空的串流；刪除或覆寫存檔會一併釋放它的固定點，所以沒有任何存檔指向的內容不會被保留。某席的歷史超出模型能容納的範圍時，會在扣費前被拒絕，並標示 `row.reason === 'context_full'`。主機沒有串流時，一切照舊。

**存檔格怎麼運作？**
用 `createGame(definition, sdk, { slots: true })`。每段對話玩一格，就是它的自動存檔，每回合都寫入。`game.slots.saveAs()` 把這局複製到另一格，之後的回合不會改動它；`game.slots.load(key)` 把存檔複製回這段對話的自動存檔，存檔本身不變，可以在任何對話重複載入。每格壓縮存放，一格一局，每張卡 10 格。1.x 的舊存檔在清單裡是一列，玩家可以刪除，不能接著玩。不開這個選項時行為完全不變。`game-turn-ux` 的 `renderSlots` 提供現成的存檔面板。`{ slots: { label: (state) => '第 2 天晚上' } }` 每次存檔時依遊戲狀態取名，自動存檔和從它另存的存檔都顯示這個名字，不顯示回合數。`{ slots: { max: 8 } }` 讓這張卡用到 8 把存檔鍵後就不再新增存檔格，卡片自己用的鍵也算在內；`usage()` 和「已滿」都照這個數字，已經有的存檔照樣能用。設在 8 以下，存檔全滿時頁面在呼叫途中消失，回來仍有位置接回那次結果。已發布的卡要調低時，請先告訴玩家。付費結果遺失，或最後一則對話回覆被刪除、重寫時，遊戲可能無法繼續：玩家重新整理頁面後，讀取另存的存檔或開新局，就能在同一段對話接著玩。停住的那一局，自動存檔無法接著玩，請提醒玩家不時另存一份。遊戲已經走不下去時，這要在頁面打開後兩分鐘內做；超過時 `load()` 和 `startNew()` 會拒絕，請玩家再重新整理一次，然後馬上讀檔。還能玩的遊戲沒有這個時間限制。還在等結果時，請玩家先按重試。
