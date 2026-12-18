# 標題、暫停、結算與載入畫面

這個組件（`community/game-flow-shell`）替遊戲卡補齊四個常見覆蓋層畫面：素材載入進度條、標題開局頁（開始、繼續存檔、難度與玩法說明）、暫停選單（繼續、重新開始確認、設定、存檔碼匯出與匯入），以及勝負結算戰報（評級、數據卡與一鍵複製純文字戰績）。覆蓋層開啟時會自動把背景設為不可操作（`inert`）、關閉時還原鍵盤焦點，並自動跟隨深淺色主題、手機桌機版面與五種語言。

**什麼時候用**：適合幾乎所有需要開局、暫停、結算或載入畫面的遊戲卡，省去重複撰寫彈層與無障礙焦點管理的樣板碼。遊玩中的 44px 頂欄與組件抽屜改用 `community/game-hud-kit`；系統級回對話與能力擋板改用 `community/game-barrier`；純回合階段與冷卻邏輯改用 `community/game-fsm`。

![使用 community/game-flow-shell 顯示的《燈塔守衛戰》標題開局畫面](media/flow-shell-preview.webp)

*使用 `community/game-flow-shell` 顯示的《燈塔守衛戰》標題開局畫面*

## 安裝

```sh
hearthroom component add community/game-flow-shell --dir my-game
hearthroom media manifest my-game
```

檔案會放在 `assets/components/community/game-flow-shell@<版本>/`。素材清單預設用路徑當鍵名，建議幫 `dist/index.mjs` 取一個短鍵名（例如 `game-flow-shell`），以後升級組件就不必改程式碼。

## 最小範例

```js
const { createFlowShell } = await import(url('game-flow-shell'));

const shell = createFlowShell({
  container: stageRoot,
  game, // 可選：自動對接 game.save 繼續／匯出匯入與 game.assets.preload
  sdk,  // 可選：自動讀取玩家語系
  title: '港灣戰術',
  subtitle: '在船體歸零前擊退 3 波敵軍',
  rules: [
    '輪到你時選擇一個技能出手',
    '強力技能施放後會進入回合冷卻',
    '擊退全部敵軍即可過關',
  ],
  difficulties: [
    { id: 'normal', label: '普通' },
    { id: 'hard', label: '困難' },
  ],
  onStart({ mode, difficulty }) {
    if (mode === 'new') startNewMatch(difficulty);
    renderGame();
  },
  onRestart() {
    startNewMatch(shell.difficulty);
    renderGame();
  },
  onPauseChange(paused) {
    setAudioPaused(paused);
  },
  onSaveImport() {
    renderGame();
  },
});

game.on('state:change', () => renderGame()); // 存檔還原、匯入存檔碼與指令執行後同步重繪

await shell.loadAssetGroup('boot', { tips: ['提示：舉盾可以吸收下一回合敵人的重擊。'] });
shell.showTitle();
```

`url(key)` 從卡片的素材清單取得網址，`game` 是 `official/game-core` 的 `createGame` 建立的實例（可選）。

## API

### `createFlowShell(options)`

在指定容器內建立分層覆蓋層骨架，並回傳凍結的控制物件。

| 參數 | 必填 | 說明 |
|---|---|---|
| `container` | 是 | 覆蓋層掛載的容器元素，組件會掛上 `.hr-flow-root` 與絕對定位遮罩層 |
| `onStart` | 是 | 點「開始遊戲」「開新的一局」或「繼續遊戲」後執行的回呼，收到 `{ mode: 'new' \| 'continue', difficulty? }` |
| `onRestart` | 是 | 點暫停頁「確認重新開始」或結算頁「再玩一次」後執行的回呼 |
| `title` | 否 | 顯示於標題頁與暫停／結算副標處的遊戲名稱 |
| `subtitle` | 否 | 標題頁副標 |
| `rules` | 否 | 玩法說明字串陣列（最多顯示 3 條），同時出現在標題頁與暫停頁的玩法摺疊區 |
| `difficulties` | 否 | 難度選項陣列 `[{ id, label }]`，支援鍵盤左右鍵切換 |
| `defaultDifficulty` | 否 | 預設難度 `id`（未填時取陣列第一項） |
| `game` | 否 | `official/game-core` 實例，用來偵測存檔槽、自動還原、存檔碼匯出匯入與預載素材群組 |
| `sdk` | 否 | 遊戲環境 SDK，未手動指定 `locale` 時自動讀取 `sdk.user.get().locale` |
| `locale` | 否 | 介面語言（`zh-Hant`、`zh-Hans`、`en`、`ja`、`ko`） |
| `onPauseChange` | 否 | 暫停狀態變更時對稱觸發 `(paused: boolean) => void` |
| `onOpenSettings` | 否 | 提供時會在標題頁與暫停頁顯示「設定」按鈕，點擊前自動解除 `.hr-vi` 的 `inert` |
| `onSaveImport` | 否 | 暫停選單成功呼叫 `game.save.import()` 後觸發的回呼，方便重繪或清理計時器 |
| `canContinue`、`autoRestore`、`confirmRestart`、`showSaveTransfer`、`showBackToTitle`、`copy` | 否 | 控制繼續按鈕顯示、是否自動呼叫 `save.restore()`、重開二次確認、存檔碼面板、回標題按鈕與自訂文案覆寫 |

### 回傳物件的成員

| 方法／屬性 | 說明 |
|---|---|
| `showLoading({ tip?, progress? })` | 顯示或更新載入進度條（`progress` 為 `0..100`，省略時為不定進度條） |
| `loadAssetGroup(group, { tips?, tipIntervalMs?, loader?, onLoaded?, waitForRetry? })` | 預載 `game.assets.preload(group)` 或自訂 `loader`，支援輪播提示與失敗重試 |
| `showTitle()` | 打開標題頁；偵測到 `game.save.slots()` 有存檔時自動顯示「繼續遊戲」與「開新的一局」 |
| `openPause()`、`closePause()` | 開關暫停選單，支援 `Escape` 或點擊遮罩關閉 |
| `showResult({ outcome, headline?, grade?, stats, summary?, shareText? })` | 顯示 `victory`、`defeat` 或 `complete` 結算戰報，支援評級、數據卡與一鍵複製戰績 |
| `hideAll()` | 關閉覆蓋層、解除背景 `inert` 並還原焦點 |
| `setGame(nextGame)` | 開新局或切換難度重建 `game` 實例時更新綁定，不需銷毀重建 `shell` |
| `setLocale(locale)` | 即時切換五種介面語言並重繪當前畫面 |
| `screen`、`paused`、`difficulty` | 唯讀屬性，分別為目前畫面（`'none' \| 'loading' \| 'title' \| 'pause' \| 'result'`）、是否暫停、已選難度 |
| `destroy()` | 移除覆蓋層節點、鍵盤監聽與所有計時器 |

### 樣式變數與工具匯出

可在卡片根節點覆寫 `FLOW_CSS_VARS` 中的 12 個 CSS 變數（`--hr-flow-bg`、`--hr-flow-backdrop`、`--hr-flow-surface`、`--hr-flow-fg`、`--hr-flow-muted`、`--hr-flow-border`、`--hr-flow-accent`、`--hr-flow-accent-fg`、`--hr-flow-danger`、`--hr-flow-font`、`--hr-flow-radius`、`--hr-flow-top-offset`）；未設定時自動跟隨沙盒 `--chat-*` 深淺色。模組另匯出 `FLOW_TEXT`、`OUTCOMES`、`flowLocale`、`normalizeProgress`、`sanitizeOutcome`、`hasAvailableSave`、`formatResultStats`、`copyPlainText`。

## 常見問題

**在 `onStart` 或 `onRestart` 裡換了新的 `createGame` 實例，需要銷毀重建 `shell` 嗎？**
不要銷毀重建，直接呼叫 `shell.setGame(nextGame)`。在 `onStart` 內重建並重呼 `showTitle()` 會把新開的對局鎖回標題頁。

**為什麼暫停選單匯入存檔顯示成功，背景畫面卻沒變？**
`game.save.import()` 會更新記憶體狀態並發出 `state:change` 事件，請在初始化時訂閱 `game.on('state:change', render)`，或把重繪邏輯傳進 `onSaveImport`。

**會和頂欄、系統擋板或虛擬搖桿的 `Escape` 鍵衝突嗎？**
不會。覆蓋層樣式放在 `@layer hr-comp`、`z-index: 18`（低於 `game-barrier` 的 20 與 `game-hud-kit` 抽屜的 30），按 `Escape` 時會自動禮讓已開啟的上層彈層；搭配 `community/virtual-input` 時，傳入 `onPauseChange: (paused) => input.setEnabled(!paused)` 與 `onOpenSettings: () => input.openSettings()` 即可無縫共存。

**結算畫面裡的 `summary` 會把 AI 回傳的文字當成 HTML 執行嗎？**
不會。所有規則、數據與戰報摘要都只透過 `textContent` 寫入，也不會讀寫 `ctx.rng` 或修改 `game.state`。
