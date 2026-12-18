# 觸控與鍵鼠輸入

這個組件（`community/virtual-input`）用同一份動作表同時處理手機觸控與電腦鍵鼠輸入。你宣告遊戲有哪些動作（移動搖桿、主副動作鍵、滑動、指標位置），組件會依裝置自動在手機顯示虛擬搖桿與動作鍵、在電腦顯示可收合的鍵位提示卡，並附帶完整的控制設定畫面（切換方案、浮動／固定搖桿、左右手對調、自訂改鍵與衝突交換）。

所有介面文字都內建繁體中文、簡體中文、英文、日文、韓文五種語言，配色自動跟隨對話頁主題。

**什麼時候用**：適合同時在手機與電腦遊玩、需要搖桿、動作鍵或鍵盤快捷鍵的動作、即時或桌遊卡。如果遊戲完全只靠按鈕點擊（沒有搖桿也沒有鍵盤快捷鍵），就不需要裝。

![使用 community/virtual-input 呈現的虛擬搖桿與觸控動作鍵](media/preview.webp)

*使用 `community/virtual-input` 呈現的虛擬搖桿與觸控動作鍵*

## 安裝

```sh
hearthroom component add community/virtual-input --dir my-game
hearthroom media manifest my-game
```

這個組件不依賴 `official/game-core`。跑完第二行後，在素材清單裡幫 `dist/index.mjs` 取個短鍵名（例如 `virtual-input`）。

## 最小範例

```js
const { createVirtualInput } = await import(url('virtual-input'));

const input = createVirtualInput({
  container: document.querySelector('#stage'),
  storageKey: 'my-game-controls',
  sdk,
  actions: {
    move: {
      type: 'axis2d', label: '移動', touch: 'joystick',
      keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' },
      altKeys: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
    },
    fire: { type: 'button', label: '開火', touch: { kind: 'button', slot: 'primary' }, keys: ['Space'] },
  },
});

// 在遊戲迴圈裡讀取：
const { x, y } = input.axis('move');
if (input.pressed('fire')) shoot();

// 打開控制設定（通常掛在頂欄設定鈕）：
settingsButton.onclick = () => input.openSettings();
// 離開時清理：input.destroy();
```

## API

### `createVirtualInput(options)`

建立輸入層、掛載觸控控制與鍵位提示卡並回傳控制物件。缺少 `container` 或 `storageKey` 會拋出 `TypeError`。

| 參數 | 必填 | 預設值 | 說明 |
|---|---|---|---|
| `container` | 是 | — | 遊戲畫面容器元素，觸控層、提示卡與設定層都會掛在裡面 |
| `storageKey` | 是 | — | 儲存玩家改鍵與搖桿偏好的鍵名 |
| `actions` | 是 | — | 動作定義表，支援 `axis2d`（`keys` 每方向放單一鍵碼字串，第二鍵放 `altKeys`）、`button`（`keys` 為陣列，可加 `mouse: 'left' \| 'right'` 與 `hint: { group?, hidden? }`）、`swipe4`、`pointer2d` |
| `touchLayout` | 否 | `{}` | 觸控版面設定：`joystickMode`（`'floating' \| 'fixed'`）、`handedness`（`'left-stick' \| 'right-stick'`）、`radiusPx`（預設 `52`）、`deadzone`（預設 `0.14`）、`safeBottomPx` |
| `showKeyHints` | 否 | `true` | 電腦方案下是否顯示右下角鍵位提示卡 |
| `sdk` | 否 | `null` | 選填，用來讀取玩家語系 |
| `locale`、`copy` | 否 | 自動偵測 | 指定語系或覆寫 `VIRTUAL_INPUT_TEXT` 裡的任一字串 |
| `storage` | 否 | `localStorage` | 自訂 `{ get(key), set(key, value) }` 儲存介面 |

### 回傳物件與其他匯出

| 成員 | 說明 |
|---|---|
| `scheme` | 目前生效的輸入方案（`'touch'` 或 `'kbm'`） |
| `axis(name)` | 讀取二維軸動作目前數值 `{ x, y }` |
| `pressed(name)` | 讀取按鈕動作目前是否按下 |
| `pointer(name)` | 讀取指標動作的 `{ x, y, nx, ny, down }` |
| `on(event, cb)` | 監聽 `'action'`、`'axis'`、`'swipe'`、`'scheme:change'`、`'bindings:change'`、`'settings'`，回傳取消函式 |
| `openSettings()`、`closeSettings()` | 打開或關閉控制設定層（開著時遊戲輸入會暫停） |
| `resetBindings()` | 恢復全部預設按鍵 |
| `setEnabled(on)` | 啟用或暫停全部輸入 |
| `showMonitor(on)`、`subscribeDebug(cb)` | 顯示單行除錯監看條或訂閱即時輸入快照 |
| `destroy()` | 移除監聽與所有 DOM 元素 |
| `createInputCore`、`keyLabel`、`shapeStick`、`isTextTarget`、`VIRTUAL_INPUT_TEXT`、`inputLocale` | 無介面核心與輔助工具 |

## 常見問題

**為什麼在 AZERTY 或其他非 QWERTY 鍵盤上，鍵帽顯示的是 W／A／S／D？**
按鍵綁定以實體鍵位（`KeyboardEvent.code`）為準，鍵帽顯示名稱固定採 QWERTY 對應，讓不同語系鍵盤的相對位置一致。

**支援遊戲手把（Gamepad）或滑鼠指標鎖定（Pointer Lock）嗎？**
不支援。遊戲環境不開放這兩項瀏覽器 API，本組件只處理觸控、鍵盤與一般滑鼠輸入。

**玩家正在輸入框打字時，單鍵快捷鍵會誤觸嗎？**
不會。當焦點落在文字輸入框時，單鍵動作會自動暫停，鍵位膠囊會提示暫停原因，離開輸入框後自動恢復。

**如果卡片只用鍵鼠快捷鍵、沒有觸控搖桿與按鈕會怎樣？**
只要 `actions` 裡沒有宣告 `touch` 欄位，觸控層一個像素都不會畫出來。

**固定搖桿或右手對調後，左下角的按鈕會被平台的狀態膠囊擋到嗎？**
不會。當固定搖桿或右手對調把控制項放在左下角時，組件會自動把底距抬高到 144px 以上，避開左下角區域。
