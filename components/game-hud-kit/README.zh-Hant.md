# 遊戲頂欄與組件抽屜

這個組件（`community/game-hud-kit`）幫全版遊戲卡做出自己的頂欄：返回鍵、遊戲標題、可選的控制設定與音效按鈕，以及一個「組件」按鈕。按下後打開抽屜，列出這張卡用到的官方組件；每列都有一鍵複製的安裝指令與組件頁連結，玩家如果也是作者，就能把剛玩到的功能直接拿去用。另外還提供回合狀態列的位置、場上單行引導條與短暫的階段橫幅。

所有介面文字內建繁體中文、簡體中文、英文、日文、韓文五種語言，配色跟隨對話頁主題，深淺色都適用。

**什麼時候用**：適合全版遊戲卡，特別是值得把組件介紹給其他作者的示範卡與範本卡。卡片已經自己畫頂欄，或只在對話裡運作、不開全版畫面時，就不需要裝。

![使用 community/game-hud-kit 呈現的全版遊戲頂欄與組件抽屜](media/preview.webp)

*使用 `community/game-hud-kit` 呈現的全版遊戲頂欄與組件抽屜*

## 安裝

```sh
hearthroom component add community/game-hud-kit --dir my-game
hearthroom media manifest my-game
```

需要 `community/game-barrier`（頂欄的返回鍵就是它的關閉鍵）。跑完第二行後，在素材清單裡幫 `dist/index.mjs` 取個短鍵名（例如 `game-hud-kit`）。

## 最小範例

```js
const { createGameHud } = await import(url('game-hud-kit'));

const hud = createGameHud({
  container: root,          // 卡片在舞台內的根元素
  barrier,                  // 來自 community/game-barrier
  sdk,
  field: playArea,          // 引導條與橫幅疊在這個元素上
  title: '星港操縱場',
  components: [
    { id: 'community/virtual-input', name: '虛擬輸入', role: '一套動作表同時驅動搖桿、衝刺鍵與改鍵。' },
    { id: 'official/game-core', name: '遊戲核心', role: '記錄輸入，局末重播軌跡。' },
  ],
  settingsAction: { onClick: () => input.openSettings() },
  audio: { muted: false, onToggle: (muted) => adapter.setMuted(muted) },
});

hud.showTip('按 WASD 移動飛船，吃掉前方核心', { autoHideMs: 0 });
// 玩家第一次操作時：
hud.playerActed();
// 抽屜開著時暫停遊戲迴圈：
if (hud.drawerOpen) return;
```

## API

### `createGameHud(options)`

在 `container` 頂端插入頂欄與狀態列位置，回傳控制物件。缺少 `container` 時丟出 `TypeError`。

| 參數 | 必填 | 預設 | 說明 |
|---|---|---|---|
| `container` | 是 | — | 卡片根元素；頂欄與 `statusSlot` 放在最上方，抽屜蓋住整個元素 |
| `title` | 否 | `''` | 頂欄顯示的遊戲標題 |
| `components` | 否 | `[]` | `[{ id, name, role, installCmd? }]`：目錄 ID，加上玩家語言的名稱與一句話說明它在這張卡負責什麼 |
| `barrier` | 否 | — | `community/game-barrier` 的控制物件；它的關閉鍵會成為頂欄的返回鍵 |
| `field` | 否 | `container` | 遊戲場地元素；引導條與橫幅疊在它上面 |
| `settingsAction` | 否 | — | `{ onClick, label? }`：顯示 ⚙ 按鈕，通常用來開控制設定 |
| `audio` | 否 | — | `{ muted, onToggle(muted) }`：顯示音效按鈕 |
| `drawerToggle` | 否 | — | `{ label, checked, onChange(on) }`：抽屜最上方的一個開關 |
| `header` | 否 | `true` | `false` 不畫頂欄；自己放 `barrier.closeButton()` 與呼叫 `openComponentsDrawer()` 的按鈕 |
| `buttons` | 否 | `{}` | `{ settings?, sound?, components? }`：設 `false` 隱藏該鍵（返回鍵不能隱藏） |
| `icons` | 否 | `{}` | `{ settings?, sound?, muted?, components? }`：SVG 字串或元素，取代內建圖示 |
| `sdk`、`locale`、`copy` | 否 | 自動偵測 | 語言來源、指定語言，或覆寫 `HUD_TEXT` 裡任何字串 |
| `hostname` | 否 | `location.hostname` | 組件頁與指南連結用的網站 |

### 回傳物件與其他匯出

| 成員 | 說明 |
|---|---|
| `statusSlot` | 頂欄下方的空元素，放回合狀態列（`community/game-turn-ux`） |
| `setTitle(text)`、`setPhase(text)` | 改標題，或在標題後顯示短短的階段名 |
| `setMuted(on)` | 更新音效按鈕，不觸發 `onToggle` |
| `showTip(text, { autoHideMs?, dismissOnAction?, inline?, host? })` | 場上顯示一條引導（預設 5 秒，`0` 表示不自動收）；`inline` 改放在 `host` 最上方 |
| `hideTip()`、`playerActed()` | 收起引導；`playerActed` 會收起，除非顯示時帶 `dismissOnAction: false` |
| `showBanner(text, subtitle?, ms?)` | 置中的階段橫幅，顯示 `ms` 毫秒（預設 1200）；減少動態時改為靜態淡出 |
| `openComponentsDrawer()`、`closeComponentsDrawer()`、`drawerOpen` | 開關抽屜，或查詢抽屜是否蓋著遊戲 |
| `destroy()` | 移除它加上的所有元素與監聽 |
| `HUD_CSS_VARS`、`headerButtons`、`iconSource`、`HUD_BUTTONS` | 主題變數名稱，以及 `buttons`、`icons` 背後的工具 |
| `siteOf`、`componentUrl`、`guideUrl`、`drawerItems`、`installCommand`、`copyText`、`HUD_TEXT`、`hudLocale` | 抽屜使用的連結產生器與工具 |

### 自訂外觀與按鈕

用 CSS 自訂屬性改組件的外觀。變數照頁面層疊讀取，所以卡片可以在自己的深淺色選擇器底下各設一組值。

```css
/* Set on the card root or any ancestor; anything left unset follows the chat theme. */
.my-game {
  --hr-hud-bg: #10192b;        /* header background */
  --hr-hud-fg: #f4f1e8;        /* header text and icons */
  --hr-hud-muted: #9aa6bd;     /* phase text, muted sound button */
  --hr-hud-border: #2b3954;    /* header line and button borders */
  --hr-hud-surface: #18233a;   /* header buttons */
  --hr-hud-accent: #ffb547;    /* focus rings, drawer links and switch */
  --hr-hud-font: "Noto Sans TC", system-ui, sans-serif;
  --hr-hud-radius: 8px;        /* header buttons */
  --hr-hud-height: 48px;       /* keep 44px or more for touch */
}
```

用 `buttons` 關掉任一右側按鈕，或用 `icons` 換掉圖示（`settings`、`sound`、`muted`、`components`）。返回鍵屬於 `community/game-barrier`，只要頂欄顯示就一定保留。設 `header: false` 時不畫頂欄，狀態列位置、引導條、橫幅與抽屜照常可用。

```js
createGameHud({
  container: root, barrier, sdk, title, components,
  audio: { muted: false, onToggle },
  buttons: { sound: false },                       // hide one right-hand button
  icons: { components: '<svg viewBox="0 0 18 18">…</svg>' },  // SVG markup or an element
});

// No header at all: place your own entry points.
const hud = createGameHud({ container: root, sdk, components, header: false });
myBar.append(barrier.closeButton());
myMenuItem.onclick = () => hud.openComponentsDrawer();
```

## 常見問題

**頂欄為什麼沒有模型、點數或錄製按鈕？**
卡片上方的宿主控制列已經顯示這些資訊。頂欄再放一份，玩家會看到兩個可能不一致的地方。

**組件連結會開到哪裡？**
開到卡片目前所在網站的組件頁，並依玩家語言切換。在本機預覽時改開公開網站。

**剪貼簿被擋時會怎樣？**
該列會改顯示唯讀欄位，裡面是已選取的安裝指令，玩家可以手動複製。

**抽屜開著時，Esc 會傳到遊戲嗎？**
不會。Esc 先關掉抽屜並在這裡停住，輸入層裡綁在 Esc 的動作不會同時觸發。同一目標上的監聽照加入順序執行，所以請先建立頂欄再建立輸入組件，或在自己的 Esc 處理裡先檢查 `hud.drawerOpen`。
