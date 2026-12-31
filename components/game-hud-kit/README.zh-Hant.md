# 遊戲頂欄

全頁遊戲上方的一條頂欄：遊戲名稱、目前階段、設定、音效，以及「組件」按鈕，打開後列出這張卡用了哪些組件。另外可以顯示操作提示和階段橫幅。

它不顯示分數或血量，也不會播放聲音；按下音效按鈕時，它通知你的程式去靜音。

**什麼時候用**：想要統一頂欄的全頁遊戲。標題、暫停和結算畫面用 `community/game-flow-shell`。

![用 game-hud-kit 顯示的遊戲頂欄與打開的組件清單](media/cover.webp)

*用 game-hud-kit 顯示的遊戲頂欄與打開的組件清單*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/game-hud-kit --dir my-game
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
hearthroom component add community/game-hud-kit --dir my-game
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
  const { createGameHud } = await use('game-hud-kit');

  sdk.stage.open('full');
  const root = document.createElement('div');
  root.style.height = '100dvh';
  sdk.stage.el().append(root);

  const hud = createGameHud({
    container: root,
    sdk,
    title: '星港操縱場',
    audio: { muted: false, onToggle: (muted) => console.log(muted) },
    components: [
      { id: 'community/game-hud-kit', name: '遊戲頂欄', role: '這條頂欄與組件清單。' },
    ],
  });
  hud.setPhase('第 1 波');
  hud.showTip('按右上角的「組件」看看', { autoHideMs: 0 });
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：上方是頂欄，寫著遊戲名稱和「第 1 波」，下面有一則提示。按「組件」打開清單，每一項都能複製安裝指令。

## API

### `createGameHud(options)`

| 選項 | 預設 | 說明 |
|---|---|---|
| `container` | 必填 | 頂欄放在最上方，組件清單會蓋滿它，所以要有高度。 |
| `title` | 空白 | 遊戲名稱。 |
| `components` | `[]` | 組件清單：`{ id, name, role }`，由你填寫。`id` 要寫完整，例如 `community/game-hud-kit`。 |
| `barrier` | 無 | `community/game-barrier` 的 `createBarrier()` 建立的物件。給了才有返回鍵。 |
| `field` | 同 `container` | 提示和橫幅顯示在哪個元素裡。 |
| `settingsAction` | 無 | `{ onClick, label }`，給了才有設定按鈕。 |
| `audio` | 無 | `{ muted, onToggle(muted) }`，給了才有音效按鈕。 |
| `drawerToggle` | 無 | 清單最上方的一個開關：`{ label, checked, onChange }`。 |
| `header`、`buttons` | 全部顯示 | `header` 設成 `false` 隱藏整條；`buttons` 用 `{ sound: false }` 隱藏某一顆。 |
| `icons` | 內建 | 換圖示，可以是 SVG 文字或元素。 |
| `sdk`、`locale`、`copy` | 玩家的語言 | 介面語言與文字。`sdk` 和 `locale` 都沒給時是英文。 |

| 成員 | 說明 |
|---|---|
| `setTitle(text)`、`setPhase(text)` | 改名稱、改階段，空白就隱藏階段。 |
| `setMuted(on)` | 更新音效按鈕的樣子。 |
| `showTip(text, { autoHideMs, dismissOnAction, inline, host })` | 顯示提示，一次一則，最多兩行。預設 5 秒收起，0 是不自動收。 |
| `hideTip()`、`playerActed()` | 收起提示。玩家有動作時呼叫 `playerActed()`，提示會自己收起來。 |
| `showBanner(text, subtitle?, ms?)` | 顯示橫幅，預設 1.2 秒。 |
| `openComponentsDrawer()`、`closeComponentsDrawer()`、`drawerOpen` | 打開、關閉清單，以及現在有沒有打開。 |
| `statusSlot` | 頂欄下方的空位，可以放自己的狀態列，例如 `community/game-turn-ux`。 |
| `destroy()` | 移除。 |

另外匯出 `guardPointerClick`、`placeCallout`、`installCommand(id)`、`componentUrl(id, options)`、`guideUrl(options)`、`drawerItems`、`copyText`、`siteOf`、`headerButtons`、`iconSource`、`hudLocale`，以及 `HUD_TEXT`、`HUD_BUTTONS`、`HUD_CSS_VARS`（可以改的顏色變數，例如 `--hr-hud-bg`）。

### `guardPointerClick(root, surface?, signal?)`

當按下按鈕 A 就立刻在同位置出現新彈層或新按鈕 B 時，防止同一指觸控或滑鼠點擊把新按鈕 B 一併按下去。鍵盤、讀屏與程式觸發的 `click`（`detail === 0`）在兩種用法下都不受影響。

有兩種用法：

- **只傳 `root`——`guardPointerClick(root)` 或 `guardPointerClick(root, signal)`**：安全預設模式。只聽 `click` 的普通按鈕無論手指或滑鼠都照常生效；只在「按下的是 A、緊接著的 `click`（`detail > 0`）卻落到剛出現的 B（或 A 已被移除）」時攔截。
- **明確指定 `surface`——`guardPointerClick(root, surface, signal?)`**：用在按鈕本身於 `pointerup` 就執行的區域。凡是在 `surface` 內主鍵 `pointerup` 後緊跟的合成 `click`（`detail > 0`）一律攔截，區域外的按鈕不受影響。

可以只引入這一個函式，不帶進整條頂欄與樣式：

```js
const { guardPointerClick } = await use('game-hud-kit', 'dist/guard-pointer-click.mjs');
// 只傳 root：普通 click 按鈕照常，只擋 A -> B 穿透
const dispose = guardPointerClick(stageRoot, abortController.signal);
// 若某層的按鈕都在 pointerup 就執行，明確傳入該層：
// const dispose = guardPointerClick(stageRoot, hudLayer, abortController.signal);
```

| 參數 | 預設 | 說明 |
|---|---|---|
| `root` | 必填 | 外層容器，在 capture 階段攔截 `pointerdown`、`pointercancel` 與 `click`。 |
| `surface` | 省略（目標切換模式） | 選填，以 `pointerup` 提交按鈕的區域；省略時可直接傳 `AbortSignal`。 |
| `signal` | 無 | 選填 `AbortSignal`，中止時自動移除監聽。 |

回傳可重複呼叫的 `dispose()` 清理函式。

### `createAndroidFullscreen(options?)`

在 Android 手機與平板（包含開啟「電腦版網站」的 Android 平板）上，於玩家第一次點擊時自動觸發宿主原本的全螢幕按鈕（`[data-lt="fullscreen"]`），讓平台彈層留在全螢幕內。iOS、桌面瀏覽器或主畫面 PWA 獨立視窗下不會動作。玩家若主動退出全螢幕會記住設定、不再強制切回；切 App、鎖螢幕或頂欄重繪不會誤判成退出。

可以只引入這個小模組，不帶進整條頂欄與樣式：

```js
const { createAndroidFullscreen, fullscreenLabel } = await use('game-hud-kit', 'dist/android-fullscreen.mjs');
const fs = createAndroidFullscreen({ target: stageRoot, onChange: (s) => renderToggle(s) });
// 只在 fs.supported() 為 true 時顯示設定開關，標籤用 fullscreenLabel(locale)
```

| 選項 | 預設 | 說明 |
|---|---|---|
| `target` | `doc` | 監聽玩家首次點擊的容器元素。 |
| `storageKey` | `'lt.android.fullscreen.v1'` | 記住玩家主動退出設定的 `localStorage` 鍵名。 |
| `selector` | `'[data-lt="fullscreen"]'` | 宿主全螢幕按鈕的選擇器。 |
| `onChange` | 無 | 狀態變更時回呼 `{ supported, enabled, active }`。 |
| `signal` | 無 | 選填 `AbortSignal`，中止時自動清理。 |

回傳 `{ supported(), enabled, isActive(), setEnabled(on), sync(), dispose() }`；同檔案也匯出 `isAndroidDevice(win?)`、`isStandaloneDisplay(win?)`、`fullscreenLabel(locale?)` 與 `FULLSCREEN_LABELS`（皆同步從 `dist/index.mjs` 匯出）。

### `placeCallout(input)`

算出一個提示框放哪裡才不會擋到臉、操作區或已經放好的框。這是純函式：不讀 DOM、不量文字，也不決定誰先說話。框的大小由作者量好實測值後傳入，一個框算一次。

可以只引入這個函式，不帶進整條頂欄與樣式：

```js
const { placeCallout } = await use('game-hud-kit', 'dist/place-callout.mjs');
```

| 輸入 | 預設 | 說明 |
|---|---|---|
| `bounds` | 必填 | 同一畫面座標下的可用矩形 `{ x, y, width, height }`。 |
| `anchor` | `null` | 這個框屬於誰：臉之類的矩形 `{ x, y, width, height }`、點 `{ x, y }`，或 `null`。在畫面外視為不可見；矩形只露出一部分時，用露出的部分計算。 |
| `size` | 必填 | 實測框大小 `{ width, height }`。 |
| `avoid` | `[]` | 臉與操作區等禁區矩形。 |
| `placed` | `[]` | 畫面上已經放好的框。 |
| `order` | `['top', 'bottom', 'left', 'right']` | 候選方向次序。 |

它照 `order` 依序試上、下、左、右，先把框沿畫面邊緣收回可用範圍內，再檢查框與尾巴有沒有撞到 `avoid` 或 `placed`。框在所選方向與錨點相距 8 像素。錨點是矩形時從邊上算起，所以同一張臉的矩形可以同時傳給 `anchor` 和 `avoid`：上方沒空間時，框會改放到臉的下方或側邊。

放得下時回傳 `{ ok: true, side, box, from, tail }`：`box` 是 `{ x, y, width, height }`，`from` 是尾巴從錨點出發的位置，`tail` 是尾巴接在框邊上的端點（從 `from` 畫到 `tail`）；錨點是 `null` 或在畫面外時 `from` 和 `tail` 都是 `null`，不對畫外的人指。全部方向都撞到時回傳 `{ ok: false, side: null, box: null, from: null, tail: null, bounds }`，附上可用範圍。

**推理遊戲的證詞。** 證詞先排在證人臉的上方；矮橫螢幕上方擠不下就放到臉的下方，兩邊都放不下再放側邊。證人在畫面外就不畫尾巴；全部放不下時改用保留的閱讀區並允許捲讀，必讀內容不能消失。

```js
const pos = placeCallout({
  bounds: readingArea,
  anchor: speakerVisible ? faceRect : null,
  size: measuredLineSize,
  avoid: [faceRect, ...otherFaces, controlsRect],
  placed: placedTestimonies,
});
if (pos.ok) drawCallout(pos.box, pos.from, pos.tail); // pos.tail 為 null 時不畫尾巴
else showReservedReadingArea(pos.bounds); // 用保留的閱讀區捲讀，必讀內容不能消失
```

**即時戰術的警報。** 鎖定目標的警報先排；排好後把它的框放進 `placed`，再排隊友短句。短句無解時暫時隱藏，不能擋住警報與指令。

```js
const alert = placeCallout({ bounds: safeArea, anchor: targetPoint, size: alertSize, avoid: [commandBar] });
const chatter = placeCallout({
  bounds: safeArea, anchor: allyPoint, size: chatterSize,
  avoid: [commandBar], placed: alert.ok ? [alert.box] : [],
});
if (alert.ok) drawCallout(alert.box, alert.from, alert.tail);
if (chatter.ok) drawCallout(chatter.box, chatter.from, chatter.tail);
else hideChatter();
```

## 錯誤處理

| 訊息或情況 | 原因與處理 |
|---|---|
| `createGameHud needs a container` | 容器不存在。 |
| `guardPointerClick needs a root target`／`guardPointerClick needs a surface target` | 傳入有效的 DOM 元素或 `EventTarget`。 |
| `placeCallout needs ...` | 傳入有效的 `bounds`、`size`、`anchor`（或 `null`），以及由 `top`、`bottom`、`left`、`right` 組成的 `order`。 |
| `Component ids look like official/<name>` | 某個組件的 `id` 沒有寫 `official/` 或 `community/`。這個錯誤在按下「組件」時才會出現，請先自己按一次。 |
| `components must be an array` | `components` 不是陣列。同樣在按下「組件」時才會出現。 |
| 複製失敗 | 不丟錯，畫面會改成可以選取的文字。 |

## 限制與常見問題

**為什麼沒有返回鍵？**
返回鍵由 `community/game-barrier` 提供。安裝這個組件時會一起裝好，建立後把它傳給 `barrier`。

**清單會自動找出卡片裝了哪些組件嗎？**
不會，請自己填 `components`。

**清單打開時，遊戲會停嗎？**
不會。在遊戲迴圈裡檢查 `hud.drawerOpen`。

**可以中途換語言嗎？**
要先 `destroy()`，再用新的 `locale` 建立一次。
