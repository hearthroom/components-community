# 觸控搖桿與按鍵

觸控、鍵鼠與手把共用一套動作，玩家可以自己改鍵。

**什麼時候用**：需要即時操作的遊戲，例如移動、跳躍、射擊。只有選單和按鈕的卡片不需要。

![同一個遊戲：手機用搖桿和按鈕，電腦顯示鍵位提示](media/cover.webp)

*同一個遊戲：手機用搖桿和按鈕，電腦顯示鍵位提示*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/virtual-input --dir my-game
hearthroom media manifest my-game
```

接著設定三個檔案。每張卡片只要做一次，之後再裝別的組件不用重做。

1. `rules.json`：沒有這個檔案，就用最小範例裡的整份內容；已經有的話，把 `game-launch` 那條加進 `rules`，並把 `pageMode` 設成 `sandbox`。原本是 `classic` 的話，改完要再看一次原有的樣式。
2. `welcome.md`：加一行 `⟦hearthroom-game-launch⟧`，玩家看不到它。有備選開場白時，每一則都要加。
3. `assets/game/main.mjs`：放你的程式，寫法照最小範例。範例裡還有 `contexts/` 的檔案或 `card.json` 的工具時，也要一起放進來。

三個檔案放好後，更新素材清單再打開預覽。之後 `assets/` 裡的檔案有增減或修改，也要重做這一步：

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

出現 `Cannot read properties of undefined (reading 'url')`，就是素材清單還沒更新。開場白露出 `⟦hearthroom-game-launch⟧` 時，先看 `rules.json` 有沒有 `game-launch` 那條，再更新素材清單。檢查現有的卡片用 `hearthroom card check`；`game check` 只適用 `game init` 建的卡。

還沒有 `hearthroom` 指令的話，見[安裝說明](https://cli.hearthroom.club/zh-Hant/)。

## 最小範例

照下面四步，從空資料夾做到在本機預覽裡跑起來，過程不花積分。

**1. 建一張新卡，並安裝組件。**

```sh
hearthroom game init my-game --engine dom --language zh-Hant
hearthroom component add community/virtual-input --dir my-game
```

**2. 把 `my-game/rules.json` 整份換成下面的內容。** 這條規則負責啟動你的程式，只要設定一次。

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "Launch game",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

**3. 新增 `my-game/assets/game/main.mjs`，貼上這段程式。**

```js
export async function start({ sdk, use }) {
  const { createVirtualInput } = await use('virtual-input');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = `
    <div id="field" style="position:relative;height:100dvh;overflow:hidden;background:#1b2440">
      <button id="keys" style="position:absolute;top:12px;right:12px;min-height:44px">控制設定</button>
      <div id="ship" style="position:absolute;left:50%;top:40%;font-size:32px">▲</div>
    </div>`;
  const field = root.querySelector('#field');
  const ship = root.querySelector('#ship');

  const input = createVirtualInput({
    container: field,
    storageKey: 'my-game-controls',
    sdk,
    actions: {
      move: {
        type: 'axis2d', label: '移動', touch: 'joystick',
        keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' },
        altKeys: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
      },
      boost: { type: 'button', label: '加速', keys: ['Space'], touch: { kind: 'button', slot: 'primary' } },
    },
  });
  root.querySelector('#keys').onclick = () => input.openSettings();

  let x = 0;
  let y = 0;
  let frame = 0;
  const step = () => {
    const speed = input.pressed('boost') ? 6 : 3;
    const move = input.axis('move');
    x += move.x * speed;
    y += move.y * speed;
    ship.style.transform = `translate(${x}px, ${y}px)`;
    frame = requestAnimationFrame(step);
  };
  step();

  sdk.on('dispose', () => {
    cancelAnimationFrame(frame);
    input.destroy();
  });
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：畫面中間有一個三角形。手機上，用左下方的搖桿移動它，按住「加速」會變快；電腦上用 WASD 或方向鍵移動，按住空白鍵加速，角落有鍵位提示。按「控制設定」可以改鍵。

## API

### `createVirtualInput(options)`

| 選項 | 必填 | 說明 |
|---|---|---|
| `container` | 是 | 遊戲畫面的元素，搖桿和按鈕會放在裡面。要設 `position: relative`。 |
| `storageKey` | 是 | 儲存玩家改鍵的名稱，每個遊戲用不同的。 |
| `actions` | 是 | 你的動作，見下表。 |
| `touchLayout` | 否 | 觸控版面：`joystickMode`（`floating` 跟著手指、`fixed` 固定）、`handedness`（`left-stick`、`right-stick`）、`radiusPx`（52）、`deadzone`（0.14）、`safeBottomPx`（16）。`dragStick` 可以做到輕點選取、拖曳才移動，見最後一節。 |
| `gamepad` | 否 | 啟用手把，欄位見下表。 |
| `showKeyHints` | 否 | 電腦上要不要顯示鍵位提示，預設要。 |
| `autoOnly` | 否 | 一律跟隨最近一次使用的輸入，並隱藏模式切換，玩家仍可改鍵。預設關閉。 |
| `acceptKey` | 否 | 收到按鍵事件的函式。回傳 `true` 就處理這個鍵，`false` 交還遊戲或瀏覽器。放開按鍵時一定會解除按住狀態。 |
| `sdk`、`locale`、`copy` | 否 | 介面語言與文字。給 `sdk` 就會用玩家的語言。 |
| `storage` | 否 | 自己的儲存方式 `{ get, set }`，預設存在瀏覽器裡。 |

### `gamepad` 的欄位

| 欄位 | 說明 |
|---|---|
| `axis` | 左搖桿和十字鍵要控制的 `axis2d` 動作名稱。 |
| `buttons` | 每個動作用哪個按鍵，寫成 `{ 動作: 按鍵 }`。按鍵填 `'accept'`、`'cancel'` 或標準編號 0–11，不能重複。 |
| `deadzone` | 搖桿要推多遠才算數，0 以上、小於 1，預設 0.2。 |
| `back` | 玩家在輸入框打字時，用來離開輸入框的動作。不填就用手把本身的返回鍵。 |
| `accept` | 函式。回傳 `false` 就暫停讀取手把，例如自己的選單蓋住遊戲時。 |

### 動作種類

每個動作都要有 `type` 和 `label`：

| `type` | 用途 | 設定 |
|---|---|---|
| `axis2d` | 移動 | `keys: { up, down, left, right }` 各填一個鍵碼，第二組放 `altKeys`；`touch: 'joystick'`。 |
| `button` | 按一下或按住 | `keys` 是鍵碼陣列；`mouse: 'left'` 或 `'right'`；`touch: { kind: 'button', slot: 'primary' }`。 |
| `pointer2d` | 瞄準、點選位置 | 不用設按鍵。 |
| `swipe4` | 上下左右滑動 | 用 `on('swipe', …)` 接收。 |

鍵碼是瀏覽器的 `KeyboardEvent.code`，例如 `KeyW`、`Space`、`ArrowUp`。

### 回傳的物件

| 成員 | 說明 |
|---|---|
| `axis(name)` | 移動方向 `{ x, y }`，各在 -1 到 1 之間，往下是正。 |
| `pressed(name)` | 按鈕是不是按著。 |
| `pointer(name)` | 指標位置 `{ x, y, nx, ny, down }`，`nx`、`ny` 是 0 到 1 的比例。 |
| `scheme` | `touch` / `kbm` / `gamepad` |
| `padHint(action)` | 回傳按鍵名稱和圖示，未綁定時為 null。 |
| `bindings()` | 目前鍵盤滑鼠按鍵設定的副本。收到 `bindings:change` 後要重新讀取。 |
| `padBindings()` | 目前手把按鍵設定的副本。 |
| `rebindPad(action, index)` | 交換這類手把的按鍵。無效或固定的設定會回傳 false。 |
| `customized()` | 鍵盤或手把按鍵與預設不同時為 true。 |
| `on(event, fn)` | 監聽 `action`、`axis`、`swipe`、`navigate`、`gamepad:change`、`scheme:change`、`bindings:change`、`settings`，回傳取消函式。 |
| `openSettings()`、`closeSettings()` | 打開、關閉控制設定。打開時遊戲收不到操作。 |
| `resetBindings()` | 恢復預設按鍵。 |
| `setEnabled(on)` | 暫停或恢復所有操作，例如播放劇情時。 |
| `showMonitor(on)`、`subscribeDebug(fn)` | 顯示目前的輸入值，除錯用。 |
| `destroy()` | 移除所有元素和監聽。 |

另外匯出沒有畫面的 `createInputCore`，以及 `keyLabel`、`shapeStick`、`isTextTarget`、`inputLocale`、`VIRTUAL_INPUT_TEXT`。

## 錯誤處理

設定不對時，`createVirtualInput` 會丟出 `TypeError`：

| 訊息 | 原因與處理 |
|---|---|
| `container must be an element` | 元素還沒放進頁面，或選擇器寫錯。 |
| `storageKey is required` | 沒有填 `storageKey`。 |
| `actions must name at least one action` | `actions` 是空的。 |
| `action "…" needs a type and a label` | 這個動作少了 `label`。 |
| `action "…" keys need up, down, left and right` | `axis2d` 的四個方向要寫齊，不要的方向填 `null`。 |
| `action "…" keys must be a list of key codes` | `button` 的 `keys` 要是陣列，例如 `['Space']`。 |

瀏覽器不能儲存時不會出錯，只是重新整理後會回到預設按鍵。

## 限制與常見問題

**搖桿跑到畫面外或位置不對？**
`container` 沒有設 `position: relative`，或沒有高度。

**每一幀都要讀嗎？**
移動和按住這類操作要，在遊戲迴圈裡讀 `axis()` 和 `pressed()`。只要知道按了一下，用 `on('action', …)`。

**玩家在輸入框打字時，角色會跟著動嗎？**
不會，焦點在輸入框時按鍵不算遊戲操作。

**支援遊戲手把嗎？**
可以。讓遊戲取得焦點，按一下手把按鍵。瀏覽器提供標準排列時，可使用 Xbox、PlayStation 和 Nintendo Switch Pro。其他標準手把用位置圖示。

左搖桿和十字鍵都能移動。確認與返回依手把使用 A／B 或 ×／○。自動模式會跟著最後操作切換提示。在控制設定中選動作，再按新按鍵即可交換。每種手把分開記住設定。

瀏覽器禁止讀取或沒有標準排列時，仍可使用觸控或鍵鼠。

```js
const input = createVirtualInput({
  container: field, storageKey: 'my-controls', autoOnly: true,
  actions: {
    move: { type: 'axis2d', label: 'Move', touch: 'joystick',
      keys: { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD' } },
    use: { type: 'button', label: 'Use', keys: ['Space'] },
    back: { type: 'button', label: 'Back', keys: ['Escape'] }
  },
  gamepad: { axis: 'move', buttons: { use: 'accept', back: 'cancel' }, back: 'back' }
})
input.on('gamepad:change', () => { field.title = input.padHint('use').label })
```

## 點一下選取，拖曳才移動

設定 `touchLayout.dragStick` 後，手指拖曳才會叫出浮動搖桿，輕點仍由遊戲處理。

| 欄位 | 說明 |
|---|---|
| `region` | 可以開始拖曳的範圍：`'half'` 是搖桿那半邊，`'all'` 是整個畫面。預設 `'half'`。 |
| `thresholdPx` | 手指移動多遠才算拖曳，單位是 CSS 像素，預設 10。 |
| `accept` | `(start, event)`，達到距離時呼叫一次。回傳 `true` 交給搖桿，`false` 留給遊戲。不填就一律交給搖桿。 |

```js
const pad = createVirtualInput({
  container: field, storageKey: 'controls', autoOnly: true,
  actions: { move: { type: 'axis2d', label: 'Move', touch: 'joystick',
    keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' } } },
  touchLayout: { dragStick: { region: 'all', thresholdPx: 10,
    accept: (start, event) => start.target === field && event.isPrimary } },
  acceptKey: event => !event.isComposing && !event.ctrlKey && !event.metaKey,
})
const refresh = () => { field.title = pad.bindings().move.up.filter(Boolean).join(' / ') }
refresh()
pad.on('bindings:change', refresh)
```
