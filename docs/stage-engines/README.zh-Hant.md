# 在 Unity 與 Godot 做三席推理

使用同一批提供橋接 v1 的 Unity 與 Godot 組件。兩個專案共用 `templates/stage-seats` 的智慧體設定、工具與線索。範例裡，三位 AI 證人依序發言，再投票找出搬走燈塔日誌的人。

兩個引擎都為每位證人設定 `contextBudget: 2048`。每次呼叫的 2,048 個 token 包含指令、線索、先前的發言和回覆，其中最多 256 個留給回覆。

如果要向玩家顯示預估積分，請用 `context.quote` 回傳的 `expectedCharge`。實際扣點依用量而定，可能高於或低於估價。只有在呼叫 `batch.open` 設定批次預算時才使用 `maxCharge`。

## 從能匯出的專案開始

若已經有專案，先裝同版的 Unity UPM 套件或啟用 Godot 外掛，再把腳本與 JSON 放進下列位置。要沿用既有場景時，將呼叫接到場景原有的操作，並把啟動腳本的資源鍵對齊這次匯出。

### Unity 僅供本機預覽

正式站尚未開放上傳 Unity 的 `.data` 檔案。目前可以匯出遊戲、執行離線檢查，並用 CLI 在本機試玩。請保留同一次建置的四個檔案，先不要上傳卡片。

準備 Unity 6000.7.1f1 與 Web Build Support、Node.js 和 Hearthroom CLI 0.13.52。用一份新的組件原始碼，從倉庫根目錄執行下列指令。

```sh
set -e
test ! -e Starter
cp -R components/engine-unity/templates/Starter Starter
mkdir -p Starter/Assets/Resources
mv Starter/Assets/Scripts/FiveStars.cs Starter/FiveStars.cs.txt
cp templates/stage-seats/unity/StageSeats.cs Starter/Assets/Scripts/
cp templates/stage-seats/stage-seats-case.json Starter/Assets/Resources/
```

在 Unity 開啟 `Starter`，切換到 Web，選 **Five Stars → Build Web**。回到倉庫根目錄執行下一段。第一次初始化可能會下載 game-core，Unity 組件則直接取用這份原始碼的打包檔。

請保留 `components/engine-unity/templates/rules.json` 的啟動規則。它在內嵌清單裡宣告了 `"stars/Stars.data":{"path":"stars/Stars.data"}`。CLI 0.13.52 掃描媒體時會略過這個檔案。若清空內嵌清單，即使離線檢查通過，啟動時仍會出現 `asset_missing`。

```sh
set -e
hearthroom game init witnesses --engine dom
engine=components/engine-unity
sample=templates/stage-seats
build=Starter/Build/Stars/Build
mkdir -p witnesses/assets/components/community/engine-unity@0.5.0/dist witnesses/assets/stars witnesses/assets/game witnesses/contexts
cp "$engine/dist/index.mjs" witnesses/assets/components/community/engine-unity@0.5.0/dist/
cp "$engine/templates/rules.json" witnesses/rules.json
cp "$engine/templates/main.mjs" "$sample/card/definition.mjs" witnesses/assets/game/
cp "$build/Stars.loader.js" "$build/Stars.framework.js" "$build/Stars.wasm" "$build/Stars.data" witnesses/assets/stars/
cp "$sample"/card/contexts/*.json witnesses/contexts/
node --input-type=module <<'JS'
import { readFileSync, writeFileSync } from 'node:fs'
const path = 'witnesses/card.json'
const card = JSON.parse(readFileSync(path, 'utf8'))
const sample = JSON.parse(readFileSync('templates/stage-seats/card/card.json', 'utf8'))
card.tools = [...(card.tools ?? []), ...sample.tools]
writeFileSync(path, JSON.stringify(card, null, 2) + '\n')
JS
cd witnesses
hearthroom media manifest .
hearthroom game check . --offline
hearthroom game preview . --serve
```

### Godot

複製引擎組件的 Godot Starter，保留已啟用的 Hearthroom 外掛，將 `res://stage_seats.tscn` 設為主場景。Starter 已包含場景腳本、共用的 `stage-seats-case.json` 和該檔案的 Web 匯出篩選設定。用同版本匯出範本輸出 Web，保留 Starter 的啟動腳本。將同一次匯出的 `game.js`、`game.wasm`、`game.pck` 及產生的 audio worklet 放進 `assets/godot`。

#### 套用 Godot 三席宣告並試玩

使用獨立的本機遊戲目錄，保留原本引擎與託管設定。將 `templates/stage-seats/card/card.json` 裡的 `tools` 合入自己的 `card.json`，把 `card/contexts/` 四個 JSON 檔複製至 `contexts/`，再從遊戲目錄執行下列指令。

```sh
hearthroom media manifest .
hearthroom game check . --offline
hearthroom game preview . --serve
```

## 兩端共用的驗證步驟

打開預覽網址後按 **Start three witnesses**。等三位證人發言並投票，確認 **Restore saved result** 能在同一段對話讀回完成的結果。本機會模擬 AI、工具和存檔，平台模型選單在本機可能不可用。

## 從自己的場景呼叫

| 要做的事 | Unity | Godot |
|---|---|---|
| 呼叫平台 | `stage.Call(method, paramsJson, done, onDelta)` | `Hearthroom.call_platform(method, params, done, on_delta)` |
| 停止這次呼叫 | `stage.Cancel(requestId)` | `Hearthroom.cancel_request(requestId)` |
| 監聽切換對話 | `stage.Subscribe("conversation:switch", handler)` | `Hearthroom.subscribe("conversation:switch", handler)` |
| 釋放監聽 | 釋放訂閱與 StageClient | 離開場景時解除訂閱 |
| 顯示動態文字 | `stage.ShowText(text, "top")` | `Hearthroom.show_text(text, "top")` |

在玩家點擊的當下開啟模型選單。取消選擇就保留模型。重連後先讀當前狀態，等玩家發起下一個動作。收到終值再繼續或計票。「停止」對目前的 context 發出停止意圖，程式等它回傳最後狀態。請在一段專用的新對話試範例，按開始會重設該段對話的事件串流位置。每局使用獨立 context 實例，完成後把本局結果與檢查點一起存。跨對話的檢查點讀取會失敗。

三份 context 的 audience 各選 `all+A`、`all+B`、`all+C`。發言不指定 `options.tool`，直接取正文。兩個已宣告工具 `seat_statement` 與 `seat_vote` 讓省略工具時回正文。自己的場景若要結構化發言，可以明確選 `seat_statement`。取得發言終值後才將它寫入 `all`，投票全數收到以前保持私密。收到投票時依工具名稱、`toolCall.valid`、候選名單及當前投票順序驗證。若橋接或事件串流不可用，範例會顯示本機線索。

在原始碼根目錄執行 `node templates/stage-seats/verify.mjs` 可核對宣告。將本機 CLI 的 `internal/preview/assets/game-sdk.js` 路徑傳給 `node templates/stage-seats/verify-preview.mjs`，可核對預覽 SDK 組出的輸入，包含故意寫錯可見名單必須失敗的案例。這份證據限於預覽 SDK。模型仍可能說出它已看過的資訊，所以驗可見名單時請使用合成線索。
