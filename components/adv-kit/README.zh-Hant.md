# 視覺小說劇情套件

這個組件（`community/adv-kit`）提供視覺小說與劇情卡圍繞 AI 文字所需的常用零件：換場景時的淡入淡出與黑幕轉場（附地點／天數標題卡）、角色立繪自動眨眼與說話動嘴、跟場景切換的背景音樂、只在玩家真的看過那一頁後才記錄的圖鑑，以及回溯、分支、多格存檔與閱讀位置記憶。

劇情解析器、圖片素材、對話文字和畫面繪製都由你的卡片自己掌控；這套工具幫你管好轉場節奏、步驟順序、防重複計算，以及避免過時狀態覆寫。

**什麼時候用**：適合把 AI 回覆解析成場景、對話行與時間地點標頭，逐頁搭配背景與立繪呈現的劇情卡，特別是需要回溯、多格存檔或圖鑑解鎖的作品。要做有程式規則、分數或 AI 走棋的遊戲，改用 `official/game-core`；要用 2D 或 3D 畫布引擎，改用 `official/engine-phaser` 或 `official/engine-three`。

![由 community/adv-kit 驅動的場景標題卡、角色立繪與回溯存檔列](media/preview.webp)

*由 `community/adv-kit` 驅動的場景標題卡、角色立繪與回溯存檔列*

## 安裝

```sh
hearthroom component add community/adv-kit --dir my-game
hearthroom media manifest my-game
```

這個組件不依賴 `official/game-core`，所有模組已打包成單一 `dist/index.mjs`。跑完第二行後，在素材清單裡幫 `dist/index.mjs` 取個短鍵名（例如 `adv-kit`），方便在程式裡引用。

## 最小範例

```js
const { createSceneTable, createSceneDirector, createMusicBinding, createRewindHost, createGallery } =
  await import(url('adv-kit'));

const table = createSceneTable({
  backgrounds: { 'cafe@day': url('bg-cafe-day'), 'cafe@night': url('bg-cafe-night'), park: url('bg-park') },
  places: ['cafe', 'park'],
});
const music = createMusicBinding({ scenes: { cafe: 'calm', park: 'bright' } });
music.connect(() => myPlayerAdapter);          // 卡片自寫的 { unlock(), music(scene, mix), stop() }

const director = createSceneDirector({
  table,
  later: (fn, ms) => setTimeout(fn, ms), cancelLater: clearTimeout,
  paint: (file, ms) => crossfadeBackground(file, ms),
  veil: (on, ms) => setBlackout(on, ms),
  card: (text) => showCaption(text),
  hook: (name, detail) => { if (name === 'scene') music.scene(detail); },
});
// 針對解析後的每一頁劇情呼叫：
director.step({ pre: [{ t: 'head', head: { day: 1, place: 'Cafe', time: '20:00' } }, { t: 'scene', key: 'cafe' }], b: beat },
  () => renderDialogue(beat));

// 圖鑑：只在該頁完成顯示後記錄玩家真的看過的圖片
const { host, producer } = createRewindHost({ on: (name, cb) => sdk.on(name, cb), isAllowed: (id, actor) => id === 'cg-1' && actor === 'mio' });
const gallery = createGallery(store, [{ id: 'cg-1', actor: 'mio' }], { key: 'gallery' });  // store: { get(key, fallback), set(key, value) }
host.on('performed', (e) => gallery.recordPerformed(e, host.getContext()));
```

## API

所有建構函式在缺少必填參數時都會拋出 `TypeError`。

### 場景與轉場

| 匯出 | 說明與重點參數 |
|---|---|
| `createSceneTable(spec)` | 建立地點與時段（如 `place@time`、`place`）對應的背景表。必填 `backgrounds`、`places`；選填 `specials`、`alternates`、`timeWords`、`hourOf`（預設 `clockHour`）、`skipOf`、`moodOf` |
| `createSceneDirector(options)` | 排程換景動畫（首景直切、換背景 600 ms 淡入淡出、換地點黑幕 500/300/500 ms、換日或跳時黑幕 800/1000/800 ms，開啟減少動態或快進時自動縮短）並觸發音樂與標題卡。必填 `table`、`later`、`cancelLater`、`paint`、`veil`、`card`；選填 `load`、`apply`、`cardText`、`hook`、`reduced`、`fast`、`hidden`、`durations`、`fallbackFile` |
| `createCoverTransition(options)` | 唯一會建立 DOM 的轉場零件：加入附右下角「跳過」按鈕的全頁遮罩（支援點擊、Enter、Space、Esc 跳過）。必填 `root`、`label`；選填 `prefix`、`coverMs`、`revealMs`、`instant`、`media` |
| `transitionCss(config?)` | 產生 `createCoverTransition` 搭配使用的 CSS 字串 |
| `DURATIONS`、`clockHour(text)` | 預設轉場時間常數，以及從文字擷取 `HH:MM` 小時數的預設函式 |

### 立繪與場景配樂

| 匯出 | 說明與重點參數 |
|---|---|
| `createSpriteDiff(env?)` | 在卡片的立繪 `<img>` 後疊加眨眼與說話差分圖（預設每 2.5–5.5 秒眨眼 110 ms、說話每 115 ms 切換嘴型）。回傳 `{ bind, unbind, talk, dispose, frame }` |
| `createMusicBinding(options)` | 把場景變化轉成配樂切換，支援臨時插播（`overlay`）與首次點擊／按鍵解鎖音效。必填 `scenes`；透過 `connect(load)` 接上卡片提供的 `{ unlock(), music(scene, mix), stop?() }` |

### 圖鑑、切換與回溯存檔

| 匯出 | 說明與重點參數 |
|---|---|
| `createGallery(store, allowedEntries, options)` | 記錄玩家看過的 CG 或事件（上限 64 項、8192 位元組，ID 限小寫英數與連字號），以 `status` 回報結果不拋例外；`store.set` 回傳 Promise 時 `recordPerformed` 也會回傳 Promise（失敗為 `'write-error'`），已不在清單的 ID 讀取時略過不計但仍保留在存檔。搭配 `createRewindHost` 的 `performed` 事件使用 |
| `createSwitch(ports)` | 管理畫面或面板切換（可接 `createCoverTransition`），並在輸入法組字期間避開誤觸。必填 `has`、`load`、`commit`、`clear` |
| `createRewindHost(options)` | 追蹤目前對話與回覆，並在頁面完成顯示時送出 `performed` 事件。必填 `on`、`isAllowed`；選填 `archive`、`copySnapshot`、`snapshotModes`、`onError` |
| `startIdentitySeed({ archive?, producer, host })` | 當 `archive.list()` 恰有一筆 `isCurrent` 時，自動填入初始對話 ID |
| `createViewSync(options)` | 計算並同步目前回覆的穩定識別鍵（`reply-sha256:…` 或 `opening-sha256:…`） |
| `createArchiveSession(host, scope, ports?)` | 以兩段式確認（`prepare` → `confirm`）執行存檔欄的 `save`（標題上限 100 字）、`open`、`start`、`fork`、`rename`、`remove`，讓呼叫同步留在點擊事件內 |
| `createHistoryReader(config)` | 分頁讀取對話歷史（每次 200 筆、上限 10 萬筆）並透過 `reduce` 還原進度，支援版本變動重試 |
| `logRows(list, parse, { decodeUser, unitOf? })`、`latestOf(list, parse, maxChars?)` | 把歷史紀錄轉成回顧清單（含分組標籤）或存檔摘要（日期、地點、時間、最後一句） |
| `createSlotMeta(store, options)` | 管理最多 20 格存檔的摘要資訊（地點／時間截斷至 16 字、最後一句 40 字） |
| `createShardStore(options)` | 把長篇進度分片存進最多 6 個鍵（每片上限 60,000 位元組，每輪留最新 8 回合與每 10 回合檢查點），滿載時先裁剪最久沒玩的輪次 |
| `createReadPosition(options)`、`onLeave(doc, win, fn)` | 記住最近 20 則回覆的閱讀頁數（靜止 6 秒寫入），以及在頁面隱藏或離開時執行收尾 |

## 常見問題

**需要自己寫劇本解析器嗎？**
需要。這個組件不綁定特定文字格式，卡片要把 AI 回覆解析成場景、時間地點標頭和對話段落（beats），再交給 `createSceneDirector` 與 `logRows`。

**可以直接把 `official/adaptive-music` 傳給 `createMusicBinding` 嗎？**
需要先寫一層小包裝。`createMusicBinding` 預期播放器有 `{ unlock(), music(scene, mix), stop?() }` 方法，把音樂引擎對應到這幾個方法即可。

**背景少了某個時段的圖（例如只有白天、沒有夜晚）會怎樣？**
`createSceneDirector` 會自動回退：先找同一地點的其他時段，再找該地點的任意背景圖，最後才退到 `fallbackFile`。遇到未知的場景鍵時，會維持上一個場景。

**玩家還在串流輸出時看到的圖片，會被重複或提前記進圖鑑嗎？**
不會。`createGallery` 只在該頁完成顯示，且對話、世代與回覆 ID 都吻合、又符合該角色允許清單時才記錄一次。

**圖鑑、歷史掃描或分片存檔出錯時會中斷遊戲嗎？**
不會。`createGallery` 與 `createHistoryReader.refresh()` 都不會拋出例外，而是回傳狀態供卡片處理；`createShardStore` 遇到容量上限會自動縮減每片上限（最低 20,000 位元組）並重試，遇到頻率限制會於 5 秒後重試，並透過 `onWarn` 提醒一次。

**存檔、讀檔、開新檔或分叉之後，畫面會怎樣？**
這四個動作都會把玩家切換到另一段對話：`save` 把目前這段以標題存起來，再在副本裡接著玩。`confirm` 回 `status: 'ok'`，或回 `status: 'stale'` 加 `settled: 'resolved'`，兩種都算成功；拿到哪一種，看平台的回傳和切換事件誰先到，兩種的 `value` 都是平台的回傳值。切換之後，原本的存檔工作階段仍屬於上一段對話，之後每個呼叫都回 `stale`，面板標記也已被清掉。請在 `conversation:switch` 的處理裡結束舊的工作階段；面板若還開著，就重新設定面板標記，再建立新的 `createArchiveSession`。平台每次切換也會關閉卡片舞台並發出 `stage:close`，請在同一個處理裡再呼叫一次 `sdk.stage.open()`。存檔動作一次只能進行一個，其餘會收到 `BUSY`，而被 `BUSY` 擋下的呼叫也算進每分鐘 10 次。
