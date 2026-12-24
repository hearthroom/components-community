# Godot 4 遊戲引擎

這個組件（`community/engine-godot`）讓你在全頁卡片畫面裡執行 Godot 4.3 以上版本匯出的單執行緒網頁遊戲。規則、AI 回合與存檔由 `official/game-core` 管理，Godot 專案負責繪製場景與操作互動，並透過隨附的 GDScript 外掛（Autoload `Hearthroom`）收發指令與狀態。畫布縮放、匯出檔網址對應、切到背景暫停、首次點擊解鎖音效，以及離開時釋放 WebGL 2 資源，都由這個組件代管。

Godot 的 `.js` 載入器、`.wasm`、`.pck` 與音訊 Worklet 必須來自同一次 Godot 版本匯出，因此這個組件不內建 `.wasm` 執行檔，而是由你把匯出檔放進卡片的 `assets/`。組件內含 JavaScript 銜接層（`dist/index.mjs`）、入門啟動模組（`dist/templates/starter.mjs`）、GDScript 外掛（`.author/addons/hearthroom/`），以及一份最小的 Godot 4 入門專案（`.author/templates/starter/godot/`）。

**什麼時候用**：適合想用 Godot 4 編輯器與 GDScript 製作 RPG、探索地圖、戰棋或視覺互動場景，並在遊戲裡接上 AI 角色與回合規則的作者。只支援以 GDScript 編寫、關閉 **Thread Support**（單執行緒）並選用 **Compatibility** 渲染器的 Web 匯出；C# 專案與多執行緒匯出無法在卡片環境執行。如果你直接用 JavaScript 寫 2D 或 3D 畫面，改用 `community/engine-phaser` 或 `community/engine-three` 會更輕量。

## 安裝與匯出

遊戲功能目前只開放給測試名單內的帳號，開放消息會刊登在[更新說明](https://sukisuki.ai/updates)。

使用 [Hearthroom CLI](https://cli.hearthroom.club/guides/install/) v0.13.36 或更新版，以及 [Godot 標準編輯器](https://godotengine.org/download/) 4.3 或更新版。在 **Editor → Manage Export Templates** 安裝同版匯出範本。

**先把 `.author/templates/starter/godot/` 複製到卡片資料夾外，再用 Godot 開啟。**

```sh
hearthroom auth login
hearthroom card init my-game --language zh-Hant
hearthroom component add community/engine-godot@1.0.3 --dir my-game
cp -R my-game/assets/components/community/engine-godot@1.0.3/.author/templates/starter/godot godot-project
```

有些檔案管理員會隱藏 `.author`。在 macOS Finder 按 **Command + Shift + .** 顯示隱藏檔。在 Windows PowerShell 用下方的複製指令。

```powershell
Copy-Item -Recurse 'my-game/assets/components/community/engine-godot@1.0.3/.author/templates/starter/godot' 'godot-project'
```

安裝也會帶入 `official/game-core`。版本資料夾包含遊玩時載入的適配程式和作者在本機編輯用的檔案。素材清單只收遊玩用檔案。

如果直接開啟安裝的專案，`component update` 可能會因 `.godot/` 等額外檔案停下。把整個已安裝的版本資料夾移到卡片資料夾外，保留你的修改。執行 `hearthroom component restore my-game` 還原已驗證的組件後再更新。之後在外部專案繼續編輯。

匯出前，先照 [Lantern Pier 卡片設定（英文）](STARTER-CARD.md) 填好新卡。這份範例會建立遊戲宣告、素材鍵、啟動規則和 AI context。

1. 如果已有 Godot 專案，把組件的 `.author/addons/hearthroom/` 複製到你專案的 `addons/hearthroom/`，再到 **Project → Project Settings → Plugins** 啟用 **Hearthroom Bridge**，註冊 `Hearthroom` Autoload。
2. 在專案設定將渲染器設為 **Compatibility**（`gl_compatibility`），並開啟 **ETC2/ASTC** 貼圖壓縮以降低行動裝置與 Safari 的顯示記憶體用量。
3. 新增 **Web** 匯出設定，關閉 **Thread Support**（`variant/thread_support=false`），匯出為 `game.html`，再把產出的 `game.js`、`game.wasm`、`game.pck`（以及若有產出的 `game.audio.worklet.js`、`game.audio.position.worklet.js`）放進卡片的 `assets/godot/`。
4. 推送前更新素材清單並檢查卡片。

```sh
hearthroom media manifest my-game
hearthroom game check my-game
hearthroom card check my-game
```

站內素材庫（`library`）與 GitHub 託管（`github`）都支援單檔 100 MiB 以內的 `.js`、`.wasm` 與 `.pck`。由於 Godot 的 `.wasm` 未壓縮約 30 MiB，建議大型專案在 `card.json` 選用 `github` 託管，避免佔用 2 GiB 的素材庫空間。入門範例會使用 CLI 產生的素材鍵。自行寫啟動規則時，可以替 `dist/index.mjs` 指定 `engine/godot` 等短鍵名。

## 最小範例

卡片啟動腳本（JavaScript）：

```js
const { createGodotAdapter } = await import(url('engine/godot'));

sdk.stage.open('full');
const adapter = createGodotAdapter({
  sdk,
  files: {
    loader: 'godot/game.js',
    wasm: 'godot/game.wasm',
    pck: 'godot/game.pck',
    worklet: 'godot/game.audio.worklet.js',
    positionWorklet: 'godot/game.audio.position.worklet.js',
  },
  options: {
    onProgress(loaded, total) {
      // 在這裡更新你的載入進度條
    },
  },
});
await adapter.mount(sdk.stage.el(), game);
```

`url(key)` 從卡片的素材清單取得網址（例如 `game.assets.url(key)`），`game` 是 `official/game-core` 的 `createGame` 建立的實例。若你的 Godot 版本沒有產出音訊 Worklet 檔案，省略 `worklet` 或 `positionWorklet` 即可。

Godot 場景腳本（GDScript，可直接對照 `.author/templates/starter/godot/main.gd`）：

```gdscript
extends Control

func _ready() -> void:
	Hearthroom.events_received.connect(_on_events)
	Hearthroom.state_rebuilt.connect(_on_state_rebuilt)
	Hearthroom.turn_completed.connect(_on_turn_completed)
	_render(Hearthroom.get_state())

func _on_move_pressed() -> void:
	Hearthroom.dispatch("step", {"direction": "north"})

func _on_ask_ai_pressed() -> void:
	Hearthroom.run_turn([{"step": "ask_oracle", "input": {"prompt": "Listen to the harbor bell."}}])

func _on_save_pressed() -> void:
	Hearthroom.checkpoint({"scene": "pier"})

func _on_events(_events: Array) -> void:
	_render(Hearthroom.get_state())

func _on_state_rebuilt(state: Dictionary) -> void:
	_render(state)

func _on_turn_completed(_req_id: String, result: Dictionary) -> void:
	if result.get("ok", false):
		_render(result.get("state", Hearthroom.get_state()))

func _render(state: Dictionary) -> void:
	pass
```

在 Godot 桌面編輯器直接按執行預覽時，`Hearthroom` 會自動切換為本機模擬模式，方便先測試場景與介面互動。

## API

### `createGodotAdapter({ sdk, files, options })`

建立 Godot 畫面控制器，連接匯出檔清單、環境 SDK 與 `official/game-core`。

| 參數 | 必填 | 說明 |
|---|---|---|
| `sdk` | 是 | 遊戲環境提供的 SDK 物件，用來接收關閉與清理事件 |
| `files` | 是 | 素材清單鍵名物件：必填 `loader`（`.js`）、`wasm`（`.wasm`）、`pck`（`.pck`）；選填 `worklet`（`.audio.worklet.js`）、`positionWorklet`（Godot 4.8+ 的 `.audio.position.worklet.js`）與 `extra`（`{ 檔名別名: 素材鍵名 }`） |
| `options` | 否 | 載入與執行設定：`executableName`（預設 `'game'`）、`loadTimeoutMs`（預設 `120000` 毫秒）、`muted`（預設 `false`）、`focusCanvas`（預設 `true`）、`onProgress(loaded, total)`、`onPrint`、`onPrintError`、`onContextLost`、`onContextRestored`、`onAudioUnlock`、`engineConfig` |

`dist/index.mjs` 另匯出 `computeCanvasMetrics(width, height, devicePixelRatio?)`；`dist/templates/starter.mjs` 匯出 `starterGameDef`、`defaultGodotFiles` 與 `mountGodotStarter({ sdk, game, files?, options? })`。

### 回傳物件的成員

| 成員 | 說明 |
|---|---|
| `mount(el, game, mountOpts?)` | 在容器元素 `el` 內建立畫布、檢查 WebGL 2、設定素材網址對應並啟動 Godot；環境不支援 WebGL 2 時拋出 `code: 'webgl2_unsupported'`，誤用多執行緒匯出時拋出 `code: 'threads_unsupported'` |
| `unmount()` | 通知 Godot 結束、解除事件與網址對應、釋放 WebGL 2 環境並移除畫布 |
| `pause()`、`resume()` | 暫停或恢復，並透過 `paused_changed` 通知 GDScript |
| `resize()` | 立刻依容器尺寸重新計算畫布大小（裝置像素比上限 `2`、總像素上限 `2,400,000`） |
| `setMuted(on)` | 切換靜音狀態，並透過 `muted_changed` 通知 GDScript |
| `snapshotTransient()`、`restoreTransient(data)` | 讀取或還原 GDScript 隨 `checkpoint` 附帶的暫時畫面資料 |
| `canvas`、`engine`、`paused`、`muted` | 唯讀屬性，取得目前的畫布元素、Godot 實例與暫停、靜音狀態 |

### GDScript `Hearthroom` Autoload

| 方法或訊號 | 說明 |
|---|---|
| `dispatch(command, args = {}) -> Dictionary` | 送出玩家動作到 `game.dispatch`，回傳 `{ "ok": true, "events": [...] }` 或錯誤原因 |
| `get_state() -> Dictionary`、`get_turn_no() -> int` | 讀取目前的遊戲狀態快照與回合數 |
| `get_locked() -> String`、`get_capabilities() -> Dictionary` | 讀取進度鎖定原因（未鎖定為空字串）與卡片支援的能力清單 |
| `run_turn(steps: Array) -> String` | 直接執行 1 至 16 個 AI 步驟，回傳 `req_id`；結果透過 `turn_step` 與 `turn_completed` 送達。實際花費顯示在卡片的操作紀錄，模型選擇由全頁控制列與 `card.json` 的 `model.prefer` 管理 |
| `get_pending()`、`resume_pending(manual = false)`、`cancel_turn()` | 查詢未完成回合、在玩家點擊核對時傳 `manual = true` 繼續確認結果，或取消執行中的回合 |
| `checkpoint(transient = {}, label = "") -> String`、`restore() -> String` | 寫入或讀取對話存檔（可附帶暫時畫面資料與標籤），結果透過 `save_result` 送達 |
| `is_web_platform() -> bool`、`is_connected_to_host() -> bool` | 判斷是否在網頁環境執行，以及是否已連上卡片環境 |
| Signal `events_received(events)`、`state_rebuilt(state)` | 動作產生事件，或啟動連線、讀檔、倒帶、切換對話還原進度後觸發 |
| Signal `turn_step(row)`、`turn_completed(req_id, result)` | AI 回合單步更新與整輪完成時觸發 |
| Signal `save_result(req_id, result)` | 存檔或還原完成時觸發 |
| Signal `paused_changed(paused)`、`muted_changed(muted)`、`capability_missing(info)` | 頁面切換暫停、靜音切換或缺少所需卡片能力時觸發 |

## 常見問題

**為什麼不能匯出 C# 專案或多執行緒版本？**
Godot 4 官方不支援 C# 專案匯出為網頁版；多執行緒網頁版則需要跨來源隔離（`SharedArrayBuffer`），卡片沙箱沒有開啟這項設定，掛載時會直接回報 `threads_unsupported`。請在 Godot 4.3 以上版本用 GDScript 開發，匯出時關閉 **Thread Support** 並選用 **Compatibility** 渲染器。

**可以把遊戲狀態只放在 GDScript 變數裡，不經過 `dispatch` 嗎？**
請把規則與正式狀態交給 `official/game-core`，所有狀態變更都透過 `Hearthroom.dispatch(command, args)` 送出，再由 `events_received` 與 `state_rebuilt` 更新節點畫面。這樣本機跑 `hearthroom game test` 重播與瀏覽器實玩的結果才會一致，重新整理或切換對話時也能完整還原進度。

**要怎麼避免在 Safari 與手機上卡住或記憶體不足？**
請使用 **Compatibility** 渲染器並開啟 **ETC2/ASTC** 貼圖壓縮；較長的背景音樂在匯入或播放器設定改用 `PLAYBACK_TYPE_STREAM`，短音效維持 `Sample`，可減少單執行緒下的音訊卡頓。首次下載約 30 MiB 的 `.wasm` 需要數秒，建議用 `options.onProgress` 顯示載入進度條（預設下載逾時為 120 秒）。

**GDScript 能不能讀到卡片裡沒公開的世界書（Lorebook）、回應格式規則或提示詞？**
不能。世界書、提示詞與回應格式規則都在伺服器端組裝；瀏覽器內的橋接物件已凍結，只傳遞 JSON 格式的動作、步驟輸入與狀態快照，不會對 GDScript 暴露原始 `sdk`、`window.parent` 或 `postMessage`。

**用自己的按鈕關掉全頁遊戲時，為什麼沒有釋放資源？**
直接呼叫 `sdk.stage.close()` 不會發出 `stage:close` 事件。改用 `community/game-barrier` 的關閉按鈕，它會一併觸發退出與 WebGL 資源清理；版面變動時也請呼叫 `adapter.resize()`。
