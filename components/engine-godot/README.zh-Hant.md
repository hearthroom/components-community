# Godot 4 引擎

把 Godot 匯出的網頁遊戲放進卡片。GDScript 畫場景、接收操作，`official/game-core` 負責規則、AI 回合與存檔。

**什麼時候用** — 適合用 Godot 4.3 以上、GDScript 和 Compatibility 渲染器製作的單執行緒 Web 遊戲。純 JavaScript 遊戲可用網頁遊戲載入器。

![Lantern Pier · Godot 4.8](media/preview.webp)

*Lantern Pier 在 Chrome 的 1600 × 900 實玩畫面。AI 回覆與存檔由本機預覽器模擬，未使用實體手機。*

## 安裝

準備 [Godot 標準版](https://godotengine.org/download/)、同版本的 Web 匯出範本、[Hearthroom CLI](https://cli.hearthroom.club/guides/install/) 與 [Node.js](https://nodejs.org/)。從空資料夾開始。

**1. 安裝組件，把專案複製到卡片資料夾外**

```sh
hearthroom card init my-game --language zh-Hant
hearthroom component add community/engine-godot@1.2.0 --dir my-game
```

先複製，再用 Godot 開啟副本。隱藏資料夾 `.author` 不會進入素材清單。macOS Finder 按 **Command + Shift + .** 就能看到。以下兩種複製方式擇一。

```sh
test ! -e godot-project && cp -R my-game/assets/components/community/engine-godot@1.2.0/.author/templates/starter/godot godot-project
```

Windows PowerShell

```powershell
if (!(Test-Path godot-project)) { Copy-Item -Recurse 'my-game/assets/components/community/engine-godot@1.2.0/.author/templates/starter/godot' 'godot-project' }
```

**2. 匯出 Lantern Pier**

開啟 `godot-project/project.godot`，從「編輯器 → 管理匯出範本」安裝範本。在專案裡建立 `build`，從「專案 → 匯出」選 Web，關閉 **Thread Support**，匯出為 `build/game.html`。若能用 `godot` 指令啟動編輯器，也可在原本的資料夾執行以下指令。

```sh
mkdir -p godot-project/build
godot --headless --path godot-project --export-release Web build/game.html
```

**3. 把遊戲接到新卡**

開啟 [setup-lantern.mjs](https://github.com/hearthroom/components-community/blob/main/components/engine-godot/templates/starter/setup-lantern.mjs)，按 **Download raw file**，把檔案放在與 `my-game` 同一層。只需執行一次。它會把載入程式、WASM、PCK 和匯出的音訊 worklet 複製到 `my-game/assets/godot/`，依鎖定版本接好兩個組件。HTML 留在專案裡。

```sh
node setup-lantern.mjs
hearthroom media manifest my-game
hearthroom game check my-game --offline
hearthroom card check my-game
```

**4. 預覽卡片**

```sh
hearthroom game preview my-game --serve
```

開啟終端機顯示的本機網址。按 **Step North**（N）再按 **Ask Oracle (AI)**。銀魚是模擬回覆，不扣點。按 **Checkpoint**（S），看到 **Saved** 後重新整理，確認進度還在。按 **End Run** 結束遊戲。

**5. 私人試玩**

目前只有測試名單內的帳號能推遊戲卡。若看到「找不到」，請確認帳號資格或等候[開放公告](https://sukisuki.ai/updates)。登入後先用 `hearthroom card push my-game --dry-run` 檢查卡片設定，再用 `hearthroom card push my-game` 推卡。[神諭花費與分享方式（英文）](STARTER-CARD.md)

## 最小範例

自己的專案請把 `.author/addons/hearthroom` 複製到 `res://addons/hearthroom` 並啟用外掛。在素材清單把 `engine/godot` 指向已安裝的 `dist/index.mjs`。檔案要來自同一次匯出，沒產生的 worklet 就移除對應欄位。以下沿用範例的 game 和 SDK。

```js
const { createGodotAdapter } = await import(game.assets.url('engine/godot'));
const adapter = createGodotAdapter({ sdk, files: {
  loader: 'godot/game.js', wasm: 'godot/game.wasm', pck: 'godot/game.pck',
  worklet: 'godot/game.audio.worklet.js',
  positionWorklet: 'godot/game.audio.position.worklet.js'
} });
sdk.stage.open('full');
await game.save.restore();
await adapter.mount(sdk.stage.el(), game);
```

```gdscript
func _on_step_pressed() -> void:
    Hearthroom.dispatch("step", {"direction": "north"})

func _on_ai_pressed() -> void:
    Hearthroom.run_turn([{"step": "ask_oracle"}])
```

### 從 GDScript 呼叫舞台

以 `Hearthroom.has_stage_bridge()` 確認 v1 可用，再用 `Hearthroom.call_platform(method, params, done, on_delta)` 呼叫。要停止就呼叫 `cancel_request(id)`，在原回呼等最後狀態。保留訂閱代號，離開場景時用 `unsubscribe(token)` 解除。既有房間、AI 步驟和存檔方法可照常使用。

[三席推理教學](../../docs/stage-engines/README.zh-Hant.md)使用同一份宣告，示範兩個引擎如何發言、投票和讀回存檔。

## API

| JavaScript | GDScript |
| --- | --- |
| `game.state` / `game.turnNo` | `Hearthroom.get_state()` / `get_turn_no()` |
| `game.dispatch(cmd, args)` | `Hearthroom.dispatch(cmd, args)` → `events_received` |
| `game.turn.run(steps)` | `Hearthroom.run_turn(steps)` → `turn_step`, `turn_completed` |
| `game.save.checkpoint()` / `restore()` | `Hearthroom.checkpoint()` / `restore()` → `save_result` |
| `adapter.rebuild(state)` | `state_rebuilt` |
| `adapter.pause()` / `resume()` / `setMuted(bool)` | `paused_changed` / `muted_changed` |

用 `options.onProgress(loaded, total)` 接收進度，`options.loadTimeoutMs` 預設為 120000 毫秒。版面改變後呼叫 `adapter.resize()`，自行關閉遊戲前呼叫 `adapter.unmount()`。

## 常見問題

**為什麼畫布是空的？**

遇到 `webgl2_unsupported`，請改用支援 WebGL 2 的瀏覽器並開啟硬體加速。遇到 `threads_unsupported`，請關閉 Thread Support 後重新匯出。不支援 C# 專案。

**載入失敗怎麼辦？**

遇到 `asset_missing`，核對錯誤裡的素材鍵名。遇到 `loader_timeout`，檢查載入路徑與網路。整批換上同一次匯出的檔案，再執行 `hearthroom media manifest my-game`。每個檔案上限 100 MiB。

**為什麼更新停住？**

直接開啟安裝目錄下的專案會產生 `.godot` 快取。把整個已安裝的版本資料夾移到卡片外保留修改，執行 `hearthroom component restore my-game` 再更新，以後只編輯副本。

**看到「conflicting sources for game-core」怎麼辦？**

從 1.0.1 或更早版本升級，先備份卡片。先移除 `community/engine-godot`，確認其他組件不再依賴 `community/game-core` 後再移除它。重新加入新版引擎會一併安裝 `official/game-core`。最後更新啟動規則的素材鍵名。

**手機要注意什麼？**

在目標手機測試觸控、點按後的音效與重新載入。記憶體不足時縮小貼圖。編輯器內只有模擬功能，請在 Web 預覽裡驗證互動。

**玩家關掉畫面後，怎麼再回來？**
組件會在輸入區上方顯示「回到遊戲」按鈕。按下後重新打開舞台，並依現在的狀態重畫場景，進度不會少。換到另一段對話後，引擎的按鈕會消失。搭配 `community/game-barrier` 時，入口一律由它管理，換對話後也只保留它的按鈕。卡片有自己的入口，或會在舞台關閉時自己呼叫 `adapter.unmount()`，請傳 `returnEntry: false`。按「回到遊戲」只會重新掛上場景，`await adapter.mount()` 後面的程式不會再跑一次。每次進遊戲都要做的事，請放進場景的 `_ready()`。

**從 1.1.0 升級要改什麼？**
卡片已有自己的入口時，升版請加上 `returnEntry: false`，否則玩家會看到兩個。其他卡不用改。
