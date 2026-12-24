# 標題與結算畫面

小遊戲都會用到的四種畫面：標題、暫停、結算和載入。按鈕、難度選擇、玩法說明、匯出匯入存檔碼、複製戰績都已經做好。

它只負責畫面。遊戲怎麼玩、怎麼計分、什麼時候暫停，由你的程式決定。

**什麼時候用**：有開局和結局的全頁遊戲。要在遊戲中顯示頂欄，搭配 `community/game-hud-kit`。純聊天的卡片不需要它。

![用 game-flow-shell 顯示的遊戲標題畫面，有難度、玩法與開始按鈕](media/cover.webp)

*用 game-flow-shell 顯示的遊戲標題畫面，有難度、玩法與開始按鈕*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/game-flow-shell --dir my-game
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
hearthroom component add community/game-flow-shell --dir my-game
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
  const { createFlowShell } = await use('game-flow-shell');

  sdk.stage.open('full');
  const root = document.createElement('div');
  root.style.height = '100dvh';
  sdk.stage.el().append(root);
  root.innerHTML = '<p></p><button data-act="pause" style="min-height:44px">暫停</button> <button data-act="end" style="min-height:44px">結束這局</button>';
  const score = root.querySelector('p');

  let points = 0;
  const play = () => {
    points = Math.ceil(Math.random() * 100);
    score.textContent = `分數 ${points}`;
  };

  const shell = createFlowShell({
    container: root,
    sdk,
    title: '燈塔守衛戰',
    subtitle: '守到天亮',
    rules: ['每回合可以行動兩次。'],
    onStart: play,
    onRestart: play,
  });

  root.querySelector('[data-act=pause]').onclick = () => shell.openPause();
  root.querySelector('[data-act=end]').onclick = () => shell.showResult({
    outcome: 'victory',
    stats: [{ label: '分數', value: points }],
  });
  shell.showTitle();
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：標題畫面。按「開始遊戲」會出現一個分數，按「暫停」打開暫停選單，按「結束這局」顯示結算，可以再玩一次。

## API

### `createFlowShell(options)`

| 選項 | 預設 | 說明 |
|---|---|---|
| `container` | 必填 | 畫面會蓋滿這個元素，它要有高度。 |
| `onStart({ mode, difficulty })` | 必填 | 玩家按開始。`mode` 是 `'new'` 或 `'continue'`。完成後畫面自動關閉。 |
| `onRestart()` | 必填 | 玩家按重新開始或再玩一次。 |
| `title`、`subtitle` | 空白 | 遊戲名稱與副標。 |
| `rules` | `[]` | 玩法說明，最多顯示三條。 |
| `difficulties`、`defaultDifficulty` | 無、第一個 | 難度：`[{ id, label }]`。 |
| `game` | 無 | `game-core` 的遊戲。給了才有「繼續遊戲」和存檔碼。 |
| `sdk`、`locale`、`copy` | 玩家的語言 | 介面語言與文字。`sdk` 和 `locale` 都沒給時是英文。 |
| `canContinue` | 看有沒有存檔 | 自己決定要不要顯示「繼續遊戲」。 |
| `autoRestore` | `true` | 按「繼續遊戲」時先讀取存檔。 |
| `confirmRestart` | `true` | 重新開始前先問一次。 |
| `showSaveTransfer`、`showBackToTitle` | `true` | 要不要有存檔碼、回到標題。 |
| `onPauseChange(paused)` | 無 | 暫停選單打開或關閉。 |
| `onOpenSettings()` | 無 | 給了才會有設定按鈕。 |
| `onSaveImport()` | 無 | 匯入存檔碼之後。 |

| 成員 | 說明 |
|---|---|
| `showTitle()` | 顯示標題。 |
| `openPause()`、`closePause()` | 打開、關閉暫停選單。 |
| `showResult({ outcome, headline, grade, stats, summary, shareText })` | 顯示結算。`outcome` 必填：`'victory'`、`'defeat'`、`'complete'`。`stats` 是 `[{ label, value }]`，有 `shareText` 才有複製按鈕。 |
| `showLoading({ tip, progress })` | 顯示載入，`progress` 是 0 到 100，`null` 表示不知道進度。 |
| `await loadAssetGroup(group, options?)` | 載入一組素材並顯示進度。選項有 `tips`、`tipIntervalMs`、`loader(report)`、`onLoaded()`、`waitForRetry`。 |
| `hideAll()` | 關掉畫面。 |
| `setGame(game)`、`setLocale(locale)` | 換遊戲、換語言。 |
| `screen`、`paused`、`difficulty` | 目前是哪個畫面、有沒有暫停、選了哪個難度。 |
| `destroy()` | 移除。 |

另外匯出小工具 `normalizeProgress`、`sanitizeOutcome`、`hasAvailableSave`、`formatResultStats`、`copyPlainText`、`flowLocale`，以及 `FLOW_TEXT`、`OUTCOMES`、`FLOW_CSS_VARS`（可以改的顏色變數）。

## 錯誤處理

| 訊息或情況 | 原因與處理 |
|---|---|
| `createFlowShell requires a container element` | 容器不存在，先確認它已經在頁面上。 |
| `createFlowShell requires an onStart callback`、`… onRestart callback` | 少了必填的函式。 |
| `showResult outcome must be one of victory, defeat, complete` | `outcome` 打錯。 |
| `loadAssetGroup` 失敗 | 畫面會有「重新載入」，但你的 `await` 會立刻丟錯。加上 `waitForRetry: true`，就會等玩家重試成功再往下走。 |
| `onStart`、`onRestart` 丟錯 | 不會往外丟，畫面顯示「這項操作沒有完成，請再試一次。」 |

存檔碼不對、找不到存檔時，畫面會直接告訴玩家。

## 限制與常見問題

**暫停選單打開了，遊戲還在跑？**
在 `onPauseChange` 裡停下你的遊戲。標題和結算打開時不會呼叫它，請一併檢查 `shell.screen !== 'none'`。

**按 Esc 可以打開暫停嗎？**
Esc 只會關掉暫停選單。要用按鍵打開，請自己監聽並呼叫 `openPause()`。

**在 `onStart` 裡載入素材，畫面沒有關掉？**
顯示過載入畫面後就不會自動關閉，載完請呼叫 `hideAll()`。

**畫面沒有出現？**
容器沒有高度，或直接用了 `sdk.stage.el()`。在它裡面多放一層元素並設定高度，像範例那樣。
