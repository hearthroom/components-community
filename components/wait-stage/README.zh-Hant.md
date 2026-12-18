# AI 等待期互動與錯誤恢復

`community/wait-stage` 把等 AI 回覆的 2～30 秒空窗轉成玩家有戲看、有事做的互動舞台，自動承接主對話 `sdk.generation` 的四個等待階段（`preparing`、`summarizing`、`thinking`、`writing`）、超過 3 秒開始讀秒、輪播過場吐槽與提供純本地小互動；生成失敗時，直接在覆蓋層內畫出平台官方的恢復按鈕（重試、切換模型、切換線路等），並在點擊同步任務內呼叫 `sdk.generation.act`。

所有等待期小戲碼與互動都在本機執行，不呼叫 AI，也不讀寫 `game-core` 的狀態與隨機種子。配色跟隨對話頁深淺主題，內建五種語言（繁、簡、英、日、韓）。

**什麼時候用**：適合覆蓋原聊天頁的視覺小說（ADV）、對話內嵌小遊戲與全頁 AI 遊戲，把等 AI 的時間填滿過場演出，並在生成中斷或過濾時讓玩家不用退出舞台就能恢復。如果卡片已經使用 `official/game-core` 與 `community/game-turn-ux`，失敗恢復鈕會自動交由 `community/game-turn-ux` 單獨處理，本組件只負責等待演出；如果只需要精簡單行回合狀態列而不做等待互動，直接用 `community/game-turn-ux` 即可。

![使用 community/wait-stage 呈現的等待期階段演出、讀秒與本地小互動](media/preview.webp)

*使用 `community/wait-stage` 呈現的等待期舞台，顯示壓縮階段讀秒、自訂過場插槽、輪播吐槽與本機小互動*

## 安裝

```sh
hearthroom component add community/wait-stage --dir my-card
hearthroom media manifest my-card
```

跑完第二行後，在素材清單裡幫 `dist/index.mjs` 取一個短鍵名（例如 `wait-stage`）。

## 最小範例

```js
const { createWaitStage } = await import(url('wait-stage'));

const waitStage = createWaitStage({
  sdk,
  banters: {
    default: ['艦橋正在確認通訊訊號…', '茶壺冒出淡淡熱氣。'],
    summarizing: ['伺服器正在壓縮前面的章節，故事越長需要越久。'],
  },
  interactions: [
    { id: 'cheer', label: '替隊友打氣', reply: '隊友朝你揮了揮手！' },
    { id: 'tea', label: '倒一杯熱茶', reply: '熱茶已經倒好，香氣四溢。' },
  ],
});

const unmount = waitStage.mount(document.querySelector('#wait-slot'), {
  mode: 'card',
});

// 選用：玩家送出行動的當下立刻先播本地判定或過場反應：
// waitStage.start('preparing', { preview: '檢定通過！艦橋響起一陣歡呼…', previewMs: 2200 });

// 離開時清理：
// unmount(); waitStage.dispose();
```

## API

### `createWaitStage(options)`

建立等待期舞台控制器並回傳凍結物件。

| 參數 | 必填 | 預設值 | 說明 |
|---|---|---|---|
| `sdk` | 否 | `null` | 自動讀取 `sdk.generation.get()` 並監聽 `generation:phase`、`generation:outcome`、`conversation:switch` 與 `dispose` |
| `game` | 否 | `null` | 選配 `official/game-core` 實例，監聽 `turn:step`／`turn:done`／`turn:needs-attention` 自動更新與收合（不碰 `state` 與 `rng`）；傳入時 `recovery: 'auto'` 會自動關閉恢復鈕，把失敗恢復交給 `community/game-turn-ux` |
| `recovery` | 否 | `'auto'` | 是否由 `wait-stage` 繪製平台失敗恢復鈕：`false` 只做等待演出；`'auto'` 在傳入 `game` 或頁面已掛載 `community/game-turn-ux`（`.hr-turn-bar`）時自動讓位，避免出現兩組重試鈕 |
| `locale`、`copy` | 否 | 自動偵測 | 指定語系或覆寫 `WAIT_TEXT` 內的任一介面字串 |
| `elapsedThresholdSec` | 否 | `3` | 等待超過幾秒才顯示讀秒計時器 |
| `rotateMs` | 否 | `3800` | 本地過場吐槽的輪播間隔毫秒數 |
| `banters` | 否 | `[]` | 吐槽陣列，或依階段分組的物件（`default`、`preparing`、`summarizing`、`thinking`、`writing`） |
| `interactions` | 否 | `[]` | 等待期可點擊的本地小互動（`{ id, label, reply?, onTap? }`） |
| `onStateChange(state)` | 否 | — | 階段、讀秒、吐槽、互動回饋或失敗結果變動時呼叫 |
| `onInteraction(item, ctx)` | 否 | — | 玩家點擊等待期小互動時呼叫 |

### 控制方法與匯出

| 成員 | 說明 |
|---|---|
| `mount(container, { mode?, renderSlot? })` | 掛載等待介面（`'card'`、`'overlay'` 或 `'bar'`）與選用自訂演出插槽，回傳移除函式 |
| `start(phase?, { since?, preview?, previewMs?, actorLabel? })` | 手動拉起等待舞台（適合送出當下立刻播先行反應） |
| `setPhase(phase, since?)`／`stop()` | 切換等待階段或回到 `idle` 隱藏 |
| `setPreview(text, durationMs?)` | 播放短暫先行反應句，時間到後自動接續輪播吐槽 |
| `setOutcome(outcome)`／`dismissOutcome()` | 顯示或收起平台失敗恢復卡 |
| `nextBanter()`／`triggerInteraction(id)` | 手動切下一句吐槽或觸發指定本地互動 |
| `act(action)` | 於點擊同步任務內轉呼叫 `sdk.generation.act(action)`，並把拒絕碼轉為易讀五語提示 |
| `getState()`／`dispose()` | 讀取目前狀態快照，或停止所有計時器與事件監聽 |
| `createWaitStageCore`、`WAIT_PHASES`、`WAIT_TEXT`、`waitLocale`、`phaseCopy`、`mapActionError` | 無介面狀態機與五語輔助函式 |

## 常見問題

**和 `community/game-turn-ux` 同時掛載時，誰畫失敗恢復按鈕？**
單一擁有者原則：只要卡片用了 `official/game-core` 與 `community/game-turn-ux`，**失敗恢復按鈕一律歸 `community/game-turn-ux`（與 `community/game-barrier`）負責**，`community/wait-stage` 只做等待期演出（傳入 `game` 或同頁偵測到 `.hr-turn-bar` 時 `recovery: 'auto'` 會自動關閉恢復鈕，也可顯式傳 `recovery: false`），絕不會出現兩組重試鈕或雙擊撞上每分鐘 3 次的頻率限制。純主對話 ADV 卡（未掛 `game-core`）則由 `community/wait-stage` 直接承接官方恢復鈕。

**為什麼點擊恢復按鈕一定要同步呼叫 `sdk.generation.act`？**
平台規定 `sdk.generation.act` 只能在玩家的實際點擊手勢內同步發起，否則會回 `UNAUTHORIZED`。本組件在按鈕 `click` 事件內不經任何 `await` 直接轉呼叫，並在執行中鎖住連點，避免浪費每分鐘 3 次的操作額度。
