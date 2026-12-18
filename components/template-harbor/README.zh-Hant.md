# 港口小遊戲範本

這個組件（`community/template-harbor`）是一個用 `official/game-core` 寫好的完整小遊戲。玩家在 6×6 的海面上開船、撿貨箱、回碼頭賣錢，在燃料用完前賺到 10 金幣就贏。玩家也可以花一點積分，請 AI 扮演的港務長決定下一段的天氣。

程式碼篇幅短，方便你直接讀、照著改。裡面示範了動作規則、事件、用種子產生的隨機貨箱（重播結果一致）、不讓遊戲卡住的 AI 呼叫步驟，以及 AI 沒給出有效回答時如何改由規則接手。

**什麼時候用**：適合當第一張遊戲卡的起點，或想看 AI 決定怎麼接進遊戲回合、測試引擎與發布流程時使用。它是示範範本，不是可以直接上架的完整作品。


![港務長的天氣預報生效，海面進入暴風狀態](media/forecast.webp)

*港務長的天氣預報生效，海面進入暴風狀態*

## 安裝

```sh
hearthroom component add community/template-harbor --dir my-game
hearthroom media manifest my-game
```

安裝時會自動帶上 `official/game-core`。要有畫面，再裝 `official/engine-phaser`（2D）或 `official/engine-three`（3D）；兩個引擎組件都附了 `dist/templates/harbor.mjs`，把港口規則和對應畫面打包在同一個模組裡。

港務長需要一個額外 AI 呼叫設定和一個工具：
- 把 `templates/contexts/harbormaster.json` 和它的預設檔複製到卡片的 `contexts/` 資料夾。
- 把 `templates/tools.json` 裡的工具加進 `card.json` 的 `tools`。

## 最小範例

```js
const { createGame } = await import(url('core'));
const { harbor, harborScene } = await import(url('engine/harbor'));   // dist/templates/harbor.mjs
const { createPhaserAdapter } = await import(url('engine/adapter'));
const Phaser = (await import(url('engine/phaser'))).default;

const game = createGame(harbor, sdk, { assetManifest: MANIFEST });
await game.save.restore();          // 沒有存檔時，場景會自己開新局
sdk.stage.open('full');
const adapter = createPhaserAdapter({ Phaser, sdk, scene: harborScene({ boatKey: 'boat', crateKey: 'crate' }) });
await adapter.mount(sdk.stage.el(), game);
```

包含狀態列、付費天氣預報與返回提示的完整啟動範例，請看本倉庫的 `cards/harbor/launch.mjs`。

## API

### `dist/harbor.mjs` 匯出

| 匯出 | 說明 |
|---|---|
| `harbor` | 傳給 `createGame` 的港口遊戲定義 |
| `SIZE`、`DOCK`、`GOAL` | 海面邊長（6）、碼頭座標與過關目標（10 金幣） |
| `crateCells(state)` | 回傳目前海面上的貨箱位置清單 |

### 指令（Commands）

| 指令 | 來源 | 參數與效果 |
|---|---|---|
| `start` | 系統 | 開啟新海面：船停在碼頭、30 單位燃料、隨機貨箱 |
| `move` | 玩家 | `{ dir: 'n' \| 's' \| 'e' \| 'w' }`，移動一格。平常耗 1 燃料、暴風耗 2；起霧時最多載兩箱 |
| `dock` | 玩家 | 在碼頭賣掉貨物（風平浪靜時價格加倍），並補 4 單位燃料 |
| `weather` | 模型或系統 | `{ kind: 'calm' \| 'fog' \| 'storm', line? }`，設定下一段天氣，可附港務長的一句台詞 |

天氣預報步驟會請 `harbormaster` 呼叫 `weather` 工具。工具的參數格式與 `weather` 指令相同，因此 AI 的回答會跟玩家操作一樣經過遊戲核心檢查。

### 事件（Events）

| 事件 | 觸發時機 |
|---|---|
| `harbor:started` | 新海面準備完成 |
| `boat:moved` | 船移動了一格 |
| `crate:picked` | 船撿起一個貨箱 |
| `cargo:sold` | 在碼頭賣掉貨物 |
| `harbor:over` | 這一局贏了或輸了 |
| `weather:changed` | 下一段天氣已更新 |

## 常見問題

**天氣預報步驟會直接扣玩家積分嗎？**
不會。天氣預報只在玩家按下按鈕時執行；卡片不向玩家顯示預估或上限積分，實際花費由平台的卡片操作紀錄顯示。

**AI 沒回出有效格式，遊戲會卡在等天氣嗎？**
不會。模型沒給出有效回答時，規則會依目前金幣數輪換天氣，遊戲能繼續進行。

**這段對話不能使用遊戲裡的額外 AI 呼叫時會怎樣？**
這個範本依賴額外 AI 呼叫。搭配 `community/game-barrier` 時，玩家會看到「目前無法遊玩」的說明畫面和回到對話的按鈕。

**範例裡的介面文字可以直接拿來正式發布嗎？**
`cards/harbor/launch.mjs` 裡的文字是英文與繁中的暫用文案，做成正式作品時請換成你自己的文案。
