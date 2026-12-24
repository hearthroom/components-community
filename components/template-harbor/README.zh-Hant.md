# 港口小遊戲範本

一個寫好的完整小遊戲，可以直接玩，也可以照著改成自己的。玩家在 6×6 的海面開船、撿貨箱、回碼頭賣錢，燃料用完前賺到 10 枚金幣就贏；中途可以請 AI 扮演的港務長決定下一段天氣。

它只有規則，畫面要自己寫。它是學習用的範本，不是可以直接上架的作品。

**什麼時候用**：第一次做遊戲卡，想看規則、隨機、事件和 AI 步驟怎麼寫在一起。已經有自己的規則時不需要。

![港務長的天氣預報生效，海面進入暴風狀態](media/forecast.webp)

*港務長的天氣預報生效，海面進入暴風狀態*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/template-harbor --dir my-game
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
hearthroom component add community/template-harbor --dir my-game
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

安裝時會一起加上港務長的 AI 設定（`contexts/harbormaster.json`）和 `card.json` 裡的 `weather` 工具，不用自己複製。

**3. 新增 `my-game/assets/game/main.mjs`，貼上這段程式。**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { harbor, SIZE, DOCK, GOAL, crateCells } = await use('template-harbor', 'dist/harbor.mjs');
  const game = createGame(harbor, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = `
    <pre style="font-size:22px;line-height:1.5"></pre>
    <p id="info"></p>
    <button data-dir="n">↑</button> <button data-dir="s">↓</button> <button data-dir="w">←</button> <button data-dir="e">→</button>
    <button id="dock">靠岸賣貨</button> <button id="ask">問港務長天氣</button>
    <p id="line"></p>`;
  const $ = (q) => root.querySelector(q);

  const draw = () => {
    const { boat, coins, cargo, fuel, weather, over } = game.state;
    const crates = crateCells(game.state).map(([x, y]) => x + ',' + y);
    let map = '';
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        if (x === boat.x && y === boat.y) map += '⛵';
        else if (crates.includes(x + ',' + y)) map += '📦';
        else map += x === DOCK.x && y === DOCK.y ? '⚓' : '🌊';
      }
      map += '\n';
    }
    $('pre').textContent = map;
    $('#info').textContent = `金幣 ${coins}/${GOAL}  貨物 ${cargo}  燃料 ${fuel}  天氣 ${weather}  ${over ?? ''}`;
  };
  game.on('state:change', draw);

  for (const button of root.querySelectorAll('[data-dir]')) {
    button.onclick = () => game.dispatch('move', { dir: button.dataset.dir });
  }
  $('#dock').onclick = () => {
    if (game.dispatch('dock', {}).ok) game.save.checkpoint();
  };
  game.on('weather:changed', (event) => { $('#line').textContent = event.line || event.kind; });
  $('#ask').onclick = async () => {
    $('#ask').disabled = true;
    try {
      await game.turn.run([{ step: 'forecast' }]);
    } catch (err) {
      $('#line').textContent = '港務長沒有回答 ' + (err.code ?? '');
    }
    $('#ask').disabled = false;
  };

  if (!(await game.save.restore())) {
    game.save.startNew();
    game.dispatch('start', {});
  }
  draw();
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：一張用圖示排成的海面、金幣和燃料的數字，以及方向鍵。用方向鍵開到貨箱上就會撿起來，回到船錨的位置按「靠岸賣貨」換金幣。按「問港務長天氣」後，天氣和港務長的話會更新。每一局的貨箱位置不同。賣貨和問天氣時會存檔，重新整理會回到那時候。預覽裡的 AI 是模擬的，不花積分。

## API

### `dist/harbor.mjs` 匯出

| 名稱 | 說明 |
|---|---|
| `harbor` | 傳給 `createGame` 的遊戲規則 |
| `SIZE`、`DOCK`、`GOAL` | 海面邊長 6、碼頭座標 `{ x, y }`、過關金幣 10 |
| `crateCells(state)` | 貨箱位置，`[[x, y], …]` |

### 動作

| 動作 | 誰能用 | 說明 |
|---|---|---|
| `start` | 玩家、系統 | 放上第一批貨箱。開新局後要呼叫一次。 |
| `move` | 玩家 | `{ dir }`，`n`、`s`、`e`、`w`。每格用 1 燃料，暴風時用 2；起霧時最多載兩箱。 |
| `dock` | 玩家 | 在碼頭賣掉貨物，並補 4 燃料。天氣平靜（`calm`）時價格加倍。 |
| `weather` | AI、系統 | `{ kind, line }`，`kind` 是 `calm`、`fog`、`storm`，`line` 是港務長的一句話。 |

AI 步驟叫 `forecast`，用 `game.turn.run([{ step: 'forecast' }])` 執行。

### 事件

`harbor:started`、`boat:moved`、`crate:picked`、`cargo:sold`、`weather:changed`、`harbor:over`（`result` 是 `won` 或 `lost`）。

## 錯誤處理

動作不合規則時，`game.dispatch` 會回傳 `{ ok: false, error }`：

| `error` | 原因 |
|---|---|
| `not started`、`not playing` | 還沒呼叫 `start`，或這一局已經結束。 |
| `already started` | `start` 呼叫了兩次。讀到存檔時不要再呼叫。 |
| `off the map` | 開出海面了。 |
| `not at the dock`、`no cargo` | 不在碼頭，或船上沒有貨。 |
| `game over` | 這一局已經結束，請開新局。 |

港務長的回答不合格式時，遊戲會照金幣數換一種天氣，不會卡住。整個呼叫失敗時 `game.turn.run` 會丟錯，像範例那樣用 `try` 接住。

## 限制與常見問題

**想換成 2D 或 3D 畫面？**
再裝 `community/engine-phaser` 或 `community/engine-three`。它們的 `dist/templates/harbor.mjs` 有對應的場景 `harborScene`，並已經包含這份規則。

**怎麼改成自己的遊戲？**
把[規則的原始碼](https://github.com/hearthroom/components-community/blob/main/components/template-harbor/src/harbor.mjs)複製成自己的檔案再改，記得換掉 `id`。直接改安裝進來的檔案，更新時會被蓋掉。

**問天氣會花積分嗎？**
在正式的卡片裡會，每次呼叫照實際用量計算。只在玩家按下按鈕時才呼叫。
