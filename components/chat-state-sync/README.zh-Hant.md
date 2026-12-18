# 對話與規則狀態同步

這個組件（`community/chat-state-sync`）負責把聊天流裡的變數和卡片的程式規則帳本保持同步，玩家回溯、開分支、重生回覆或切換對話時，數值不會錯位或打架。組件會自動讀取 `variables.json`（卡片的聊天變數區，相容一般物件與 MVU 格式）、`[status]` 區塊（AI 回覆裡的結構化狀態文字）與 `sdk.state` 中的模型欄位，同時把血量、道具、任務進度這類確定性數值牢牢鎖在程式端。鎖定 `revision` 的歷史分頁讀取、單一鑰匙 64 KiB 存檔預算控制與換局寫入排空，都由這個組件代管。

每個宣告的欄位只有一位擁有者：標成 `'code'` 的欄位只能透過程式（`applyOps` 或 `applyCodePatch`）改寫，標成 `'model'` 的欄位則跟隨聊天流更新。AI 回覆如果試圖偷改 `'code'` 欄位，這筆改寫會被直接攔截並上報，程式帳本不受影響。

**什麼時候用**：適合以聊天為主的文字冒險、跑團或混合卡片——需要 AI 演戲，又要讓程式規則（例如搭配 `community/rpg-sheet-kit`）在回溯、重生、開分支時同步還原。要做全頁指令驅動的遊戲，改用 `official/game-core`；要做視覺小說頁面書籤，改用 `community/adv-kit`；如果卡片只需要讀聊天文字與 `variables.json`、沒有確定性規則帳本，就不需要這個組件。

![使用 community/chat-state-sync 運作的雙軌狀態同步示範畫面](media/demo-preview.webp)

*使用 `community/chat-state-sync` 運作的雙軌狀態同步示範畫面*

## 安裝

```sh
hearthroom component add community/chat-state-sync --dir my-game
hearthroom media manifest my-game
```

檔案會放在 `assets/components/community/chat-state-sync@<版本>/`。素材清單預設用路徑當鍵名，建議幫 `dist/index.mjs` 取個短鍵名（例如 `chat-state-sync`），以後升級組件就不必改程式碼。

## 最小範例

```js
const { createChatStateSync } = await import(url('chat-state-sync'));

const sync = createChatStateSync({
  sdk: window.sdk,
  schema: {
    hp: { owner: 'code', initial: 20, min: 0, max: 20, aliases: ['體力'] },
    clues: { owner: 'code', initial: () => [] },
    mood: { owner: 'model', initial: '平靜', aliases: ['心情'] },
    location: { owner: 'model', initial: '古董店大廳', aliases: ['地點'] },
  },
  onViolation(v) {
    console.warn('攔截越權改寫：', v.key, v.reason);
  },
});

sync.onChange((state, meta) => {
  renderHud(state, meta);
});

await sync.start();

// 用原子操作改程式欄位，加上 idempotencyKey 防止重掛載重複扣血或重複拿道具：
sync.applyOps([
  { op: 'add', path: 'hp', delta: -4 },
  { op: 'push', path: 'clues', value: '銅鑰匙', unique: true },
], { idempotencyKey: 'turn-drawer-trap' });
```

`url(key)` 從卡片的素材清單取得網址。

### 搭配 `community/rpg-sheet-kit`

```js
const { createRpgSheet, parseSheetOpsBlock } = await import(url('rpg-sheet-kit'));
const { createChatStateSync, createRpgSheetAdapter } = await import(url('chat-state-sync'));

const sheet = createRpgSheet(initialSheetData);
const sync = createChatStateSync({
  sdk: window.sdk,
  adapter: createRpgSheetAdapter(sheet, { field: 'sheet' }),
  schema: {
    sheet: { owner: 'code', initial: () => sheet.getSnapshot() },
    mood: { owner: 'model', initial: '平靜', aliases: ['心情'] },
  },
});

await sync.start();

const parsed = parseSheetOpsBlock(aiReplyText);
sync.applyOps([
  ...parsed.ops,
  { op: 'item.consume', id: 'tonic', qty: 1 },
  { op: 'stat.adjust', id: 'san', delta: 6 },
  { op: 'quest.advanceStep', id: 'cellar' },
], { idempotencyKey: 'use-tonic-3' });

// 只含公開欄位與角色表防劇透摘要（自動略過 private: true 欄位）
const publicSlice = sync.getPublicState();
```

## API

### `createChatStateSync(options)`

建立綁定平台 SDK 與欄位所有權表的時間軸狀態同步器。

| 參數 | 必填 | 說明 |
|---|---|---|
| `sdk` | 是 | 遊戲環境提供的 SDK 物件（`sdk.history`、`sdk.save`，選用 `sdk.state`） |
| `schema` | 是 | 欄位所有權表，每個欄位宣告 `{ owner: 'code' \| 'model', initial, aliases?, min?, max?, private?, syncToState?, validate? }` |
| `adapter` | 否 | 透過 `createRpgSheetAdapter(sheet, opts?)` 建立的角色表橋接器 |
| `saveKey` | 否 | 存檔桶使用的 `sdk.save` 鍵名，預設 `DEFAULT_SAVE_KEY`（`'chat_state_sync'`） |
| `maxBytes` | 否 | 存檔桶位元組上限，預設 `DEFAULT_MAX_BYTES`（`58000`） |
| `debounceMs` | 否 | 寫入快照的防抖毫秒數 |
| `statusBlock` | 否 | 自訂 `[status]` 區塊解析設定，填 `false` 則停用回覆區塊解析 |
| `onViolation` | 否 | 攔截到越權改寫（例如 AI 回覆試圖改寫 `'code'` 欄位）時的回呼 |

### 回傳物件的成員

| 方法 | 說明 |
|---|---|
| `start()` | 先訂閱 `sdk.history.onChange` 與 SDK 生命週期事件，再執行首次同步 |
| `syncNow()` | 鎖定 `revision` 讀取歷史快照，重新對齊程式狀態與模型狀態 |
| `getState()` | 取得合併後的程式欄位與模型欄位複本 |
| `getCodeState()`、`getModelState()` | 分別只取 `'code'` 或 `'model'` 欄位 |
| `getPublicState()` | 取得防劇透公開投影（略過 `private: true` 欄位，有橋接角色表時呼叫 `sheet.getPublicSummary()`） |
| `getMeta()` | 取得同步中繼資訊（`status`、`transition`、`revision`、`anchorOrder`、`bucketBytes`、`violationsCount` 等） |
| `applyOps(ops, opts?)` | 原子執行結構化操作（`set`、`add`／`delta`、`push`、`remove`、`merge`、`delete`、自訂 `opHandlers` 與 `rpg-sheet-kit` 操作），支援 `idempotencyKey` 與 `opOptions` |
| `applyCodePatch(patch, opts?)` | 直接修補 `'code'` 欄位；拒絕 `'model'` 與未宣告鍵名 |
| `ingestModelState(input)` | 手動匯入一般／MVU 物件或含 `[status]` 區塊的回覆文字 |
| `checkpoint()`、`flush()` | 立即寫入當前檢查點，或排空在途的 `sdk.save` 寫入 |
| `onChange(fn)` | 訂閱狀態或時間軸轉換事件，回傳取消訂閱函式 |
| `dispose()` | 解除監聽並安全排空當前所有權標記 |

### 獨立工具函式

| 匯出 | 說明 |
|---|---|
| `defineOwnership(schema)` | 驗證單一所有者宣告、別名與上下限，並拒絕私有卡片鍵名（`FORBIDDEN_PRIVATE_KEYS`） |
| `createRpgSheetAdapter(sheet, { field?, opOptions? })` | `community/rpg-sheet-kit` 零依賴橋接器；整批委派 `sheet.applyOps()` 並提供原子回滾與回溯／分支／重生自動還原 |
| `applyStateOps(state, ownership, ops, opts?)` | 純函式原子操作求值器 |
| `readHistorySnapshot(history, opts?)` | 鎖定 `revision` 的 `sdk.history.list` 分頁讀取器，含提交邊界覆核與 `HISTORY_STALE`／`HISTORY_LIMIT` 重試 |
| `createSnapshotStore(opts?)` | 單一鑰匙、64 KiB 預算內滾動淘汰的快照桶，含序列寫入與換局排空 |
| `parseStatusBlock(text, opts?)`、`extractVariablesData(raw, opts?)` | `[status]` 區塊與 `variables.json`（`plain`／`mvu`）解析器 |

## 常見問題

**AI 可以透過 `[status]` 區塊或 `variables.json` 偷改 `'code'` 欄位嗎？**
不行。所有模型匯入路徑都會過白名單檢查，越權欄位會被直接丟棄並通知 `onViolation`，不會動到程式帳本。

**玩家用 `archive.fork()` 開分支時，帳本怎麼繼承母線進度？**
快照同時以雜湊後的 `(conversation, message, contentVersion)` 與內容前綴 `chainHash` 索引。剛開出來的新分支還沒有自己的快照時，會自動沿前綴繼承母線檢查點；而只共享開場白的全新開局不會誤承舊局進度。

**玩家回溯或重生最新一輪 AI 回覆時會發生什麼事？**
回溯會把程式帳本還原到目標訊息的快照並清掉過期的未來檢查點；重生則會先退回上一輪快照，乾淨撤銷作廢回覆所觸發的操作，再吃進新回覆的模型欄位。

**這個組件會佔用多少 `sdk.save` 鑰匙和容量？**
只佔 10 把 `sdk.save` 鑰匙裡的 1 把（預設 `chat_state_sync`），並把整個快照桶壓在 `58000` 位元組以內（64 KiB 平台上限內）。超預算時優先淘汰最久沒玩的舊局，絕不淘汰目前活著的最新節點。

**它會讀取卡片的私有設定，或把原始對話 ID 寫進存檔嗎？**
不會。私有鍵名（`definition`、`lorebook`、`worldbook`、`regex`、`systemPrompt`、`secretTruth` 等）一律拒絕；所有對話與訊息識別碼寫入前都會雜湊化，且全程零 AI 呼叫。

**為什麼腳本要透過素材清單載入？**
從素材清單載入，同一張遊戲卡不管放在站內素材庫還是 GitHub 託管都能正常跑。
