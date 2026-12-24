# 全頁返回鍵與錯誤提示

全頁遊戲會蓋住整個對話頁，連網站的返回鍵也看不到。這個組件補上玩家需要的幾樣東西：回到對話的按鈕、關掉之後「回到遊戲」的入口、AI 沒完成時的說明，以及找不到存檔時的選擇。五種語言都已內建，配色跟著對話頁。

它不處理遊戲規則，也不顯示 AI 思考中的進度。

**什麼時候用**：會展開成全頁的遊戲卡。只在訊息裡顯示小卡片、不展開全頁的卡片不需要。

![關掉全頁遊戲後，輸入框上方的「回到遊戲」入口](media/back-to-game.webp)

*關掉全頁遊戲後，輸入框上方的「回到遊戲」入口*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/game-barrier --dir my-game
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
hearthroom component add community/game-barrier --dir my-game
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
export async function start({ sdk, manifest, url, use }) {
  const { createGame } = await use('game-core');
  const { createBarrier } = await use('game-barrier');
  const { default: definition } = await import(url('game/definition.mjs'));
  const game = createGame(definition, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const stage = sdk.stage.el();
  const root = document.createElement('div');
  root.style.cssText = 'position:relative;height:100dvh;padding:12px';
  stage.replaceChildren(root);

  const view = document.createElement('div');
  view.innerHTML = '<p></p><button style="min-height:44px">收集</button>';
  const [count, button] = view.children;
  const draw = () => {
    count.textContent = game.state.count + ' / 5';
    button.disabled = game.state.count === 5;
  };
  button.onclick = () => {
    if (game.dispatch('collect', {}).ok) game.save.checkpoint();
  };
  game.on('state:change', draw);

  const barrier = createBarrier({
    sdk,
    game,
    root,
    mount: () => { root.append(view); draw(); },
    unmount: () => view.remove(),
    onNewGame: () => game.save.startNew(undefined, { replace: true }),
  });
  root.append(barrier.closeButton());

  if (!(await game.save.restore())) game.save.startNew();
  await barrier.whenPlayable();
  root.append(view);
  draw();
  barrier.mounted();
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：左上角有返回鍵，下面是「0 / 5」和「收集」。按返回鍵會回到對話，輸入框上方出現「回到遊戲」，按下去接著玩。

## API

### `createBarrier(options)`

| 選項 | 必填 | 說明 |
|---|---|---|
| `sdk`、`game` | 是 | 平台介面，以及 `game-core` 建立的遊戲。 |
| `root` | 是 | 遊戲畫面的外層元素，說明畫面會蓋在它上面。要設 `position: relative` 或 `absolute`。 |
| `mount()`、`unmount()` | 是 | 放上、收起遊戲畫面。玩家從「回到遊戲」回來時會再呼叫 `mount()`。 |
| `onNewGame()` | 否 | 開新局。傳了它，找不到存檔時才會出現「從對話紀錄還原」和「開新的一局」。開不成時回傳 `false`。 |
| `onRetry()` | 否 | 一般對話的 AI 回覆確定沒送出時，多一顆「再試一次」。 |
| `needs` | 否 | 遊戲一定要有的功能，預設 `['contexts']`。只用一般對話、不另外呼叫 AI 的卡片傳 `[]`。 |
| `canRestore()` | 否 | 回傳 `false` 時，暫時不顯示還原的選項。 |
| `onStripChange(height)` | 否 | 上方的還原提示條出現或消失時呼叫，`height` 是它的高度。 |
| `text` | 否 | 覆寫 `BARRIER_TEXT` 裡的文字。 |
| `errorPrefix` | 否 | 錯誤代碼的開頭，預設 `HR`。 |

### 回傳的物件

| 成員 | 說明 |
|---|---|
| `closeButton({ className, onClose })` | 回到對話的按鈕。按下後先執行 `onClose`，再收起遊戲。 |
| `await whenPlayable()` | 等到可以玩才繼續。不能玩時停在這裡並顯示說明。 |
| `mounted()` | 告訴組件遊戲畫面已經放上去了。 |
| `offerRestore()`、`offerHistoryRestore()` | 主動打開還原視窗、顯示上方的還原提示條。 |
| `blocked`、`restoreOffered` | 目前有沒有說明蓋住遊戲、有沒有在問要不要還原。 |

順序很重要：`createBarrier` 要在 `game.save.restore()` 之前呼叫，重新整理後還沒完成的那一步才接得上。

## 錯誤處理

組件會替你處理這些情況，不用自己做畫面：

| 情況 | 玩家看到什麼 |
|---|---|
| 這張卡或這段對話不能呼叫 AI | 整頁說明和回到對話的按鈕。`whenPlayable()` 會一直等。 |
| 一般對話裡的 AI 回覆失敗或結果不確定 | 說明有沒有扣積分，以及「回到遊戲」。確定沒送出而且有傳 `onRetry` 時，多一顆「再試一次」。 |
| 找不到這段對話的存檔 | 「從對話紀錄還原」和「開新的一局」。`game-core` 1.9.12 以上會先確認接得回來，才顯示還原。要傳 `onNewGame` 才有。 |
| 對話紀錄裡可能有舊進度 | 上方一條提示，不會打斷遊戲。 |

每個說明都帶一個短代碼，例如 `HR-NO-CREDITS`，玩家回報問題時可以附上。

這兩種情況要你自己處理：

- `game.locked` 有值時，用文字請玩家重新整理頁面。
- 遊戲步驟呼叫 AI 失敗（`game.turn.run` 的結果不是 `applied`）不會跳出說明。請在畫面上顯示，或搭配 `community/game-turn-ux`。

## 限制與常見問題

**說明畫面的位置不對，或沒有蓋滿？**
檢查 `root` 有沒有設 `position: relative` 或 `absolute`，高度是不是整個遊戲畫面。

**關掉遊戲後，沒有出現「回到遊戲」？**
用了 `sdk.stage.close()` 關閉。請改用 `closeButton()`，它會收好畫面並放上入口。

**還原提示條擋到遊戲上方的標題？**
在 `root` 設定 CSS 變數 `--hr-game-strip-top`，值是標題的高度。

**為什麼沒有出現「從對話紀錄還原」？**
這段對話的紀錄推算不出完整進度。所有 AI 步驟都設了 `replay: 'none'` 的遊戲（例如用 `community/multi-context-table`）不會出現。

**傳了 `onNewGame`，還要自己做「沒有存檔」的畫面嗎？**
不用。也不要在背景自動還原，否則會和組件的選擇衝突。
