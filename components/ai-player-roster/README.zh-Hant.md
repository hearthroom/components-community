# 開局座位表

開局前的座位清單：玩家坐哪一席、要幾位 AI、每位 AI 用什麼模型和風格，也可以讓全部座位都是 AI，自己在旁邊看。

它只安排座位，不會開始遊戲，也不會呼叫 AI。座位和風格不會存檔，重新開啟就回到預設；模型的選擇由平台記住。

**什麼時候用**：有好幾位 AI 一起玩的桌遊、牌局或推理局。只有一位 AI 對手，或玩家不需要挑模型時，不需要它。

![用 ai-player-roster 顯示的開局座位，每位 AI 可以選模型與風格](media/cover.webp)

*用 ai-player-roster 顯示的開局座位，每位 AI 可以選模型與風格*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/ai-player-roster --dir my-game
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
hearthroom component add community/ai-player-roster --dir my-game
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

**再新增兩個檔案，每位 AI 一個。** `my-game/contexts/bot-2.json`：

```json
{ "id": "bot-2", "name": "AI 2", "preset": "contexts/starter.preset.json", "history": "none" }
```

`my-game/contexts/bot-3.json` 照樣寫，把 `2` 都換成 `3`。`starter.preset.json` 是建卡時就有的檔案；正式的卡片請替每位 AI 寫自己的設定，可以用 `community/context-kit` 產生。

**3. 新增 `my-game/assets/game/main.mjs`，貼上這段程式。**

```js
export async function start({ sdk, use }) {
  const { createRoster } = await use('ai-player-roster');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div></div><button style="min-height:44px">開始</button><p></p>';
  const [lobby, begin, note] = root.children;

  let bots = '';
  const roster = createRoster({
    sdk,
    minPlayers: 2,
    maxPlayers: 3,
    slots: [
      { seatId: 's1' },
      { seatId: 's2', contextId: 'bot-2' },
      { seatId: 's3', contextId: 'bot-3' },
    ],
    personas: [{ id: 'bold', label: '大膽' }, { id: 'calm', label: '冷靜' }],
    onChange: (state) => {
      begin.disabled = state.seats.filter((seat) => seat.kind !== 'empty').length < 2;
      // AI 席名單變了才重讀模型，避免無限循環
      const now = state.seats.filter((seat) => seat.kind === 'bot').map((seat) => seat.seatId).join();
      if (now !== bots) {
        bots = now;
        queueMicrotask(() => roster.syncFromHost());
      }
    },
  });

  await roster.mount(lobby);
  begin.onclick = () => {
    note.textContent = roster.getState().seats.map((seat) => `${seat.seatId}: ${seat.kind}`).join(' / ');
  };
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：兩個座位：你和 AI 1。可以按「加入 AI 玩家」加第三席、替 AI 換風格和模型。按「開始」，下方列出目前的座位安排。

## API

### `createRoster(config)`

| 選項 | 預設 | 說明 |
|---|---|---|
| `slots` | 必填 | 座位清單：`{ seatId, contextId, allowHuman }`。有 `contextId` 的座位才能放 AI。玩家坐第一席，要換位置就把要坐的那一席設成 `allowHuman: true`、第一席設成 `false`。最多一位真人。 |
| `minPlayers`、`maxPlayers` | 必填 | 人數下限與上限。 |
| `personas` | 必填 | 風格：`{ id, label, hint, promptVars }`，可以是空陣列。 |
| `sdk` | 無 | 用來讀取與更換模型。 |
| `defaultActiveBots` | `1` | 一開始有幾位 AI。 |
| `allowSpectate` | `true` | 要不要有觀戰開關。 |
| `requiresTools` | `false` | 遊戲需要 AI 使用卡片工具時設 `true`，不支援的模型會停用。只對組件自己的選單有效。 |
| `locale`、`copy` | 玩家的語言 | 介面語言與文字。 |
| `onChange(state)` | 無 | 座位改變時呼叫。建立時每放進一位 AI 也會呼叫一次。 |

座位與畫面：

| 成員 | 說明 |
|---|---|
| `await mount(element)` | 畫出座位清單，會清空這個元素原本的內容。 |
| `getState()` | `{ spectating, seats }`。每一席有 `seatId`、`kind`（`human`、`bot`、`empty`）、`name`、`modelName`、`personaId` 等。 |
| `addBot(seatId?)`、`removeBot(seatId)` | 加入或移除 AI，成功回傳 `true`。 |
| `setSpectating(on)`、`setSeatPersona(seatId, personaId)` | 切換觀戰、換風格。 |
| `seatVars(seatId)` | 這位 AI 的風格資料，呼叫 AI 時一起傳過去。 |
| `markSeatError(seatId, code)` | 在座位上標示「這個模型不能玩這一步」，傳 `null` 清除。 |
| `unmount()` | 收起畫面並停用，之後不能再用。 |

模型（都要 `await`）：

| 成員 | 說明 |
|---|---|
| `syncFromHost()` | 重新讀取每位 AI 目前的模型。 |
| `pickModel(seatId)` | 打開模型選單，玩家選完才回傳。要在玩家點擊時呼叫。 |
| `setSeatModel(seatId, modelId)`、`listModels(seatId)` | 直接指定模型、列出可用的模型。`null` 是跟隨主對話。 |
| `randomizeSeatModels()`、`clearSeatModels()` | 全部隨機、全部改回跟隨。 |

`createRosterCore(config)` 是沒有畫面的版本。另外匯出 `groupModels`、`rosterView`、`modelMenuView`、`rosterLocale`、`rosterCopy`、`ROSTER_TEXT`，自己畫座位表時才會用到。

## 錯誤處理

設定不對時立刻丟出 `TypeError`，訊息以 `ai-player-roster:` 開頭：

| 訊息 | 原因與處理 |
|---|---|
| `slots must list at least one seat`、`slot N needs a unique seatId` | 沒有座位、代號重複，或代號用了英文字母、數字、`_`、`-` 以外的字元。 |
| `need 1 <= minPlayers <= maxPlayers <= number of slots` | 人數範圍不對。 |
| `personas need id and label` | 風格少了代號或名稱。 |
| `mount needs an element` | 傳進去的元素不存在。 |

加減座位失敗時回傳 `false`。跟模型有關的操作不丟錯，回傳 `{ ok: false, error }`：

| `error` | 原因與處理 |
|---|---|
| `INVALID_ARGS` | 這一席不是 AI、沒有 `contextId`，或已經 `unmount()`。 |
| `NOT_SUPPORTED` | 平台不能替個別 AI 換模型。 |
| `NO_MODELS` | 沒有可用的模型。 |
| `MODEL_UNSUPPORTED` | 這個模型不能用，座位上會顯示提示。 |

`pickModel()` 回傳 `cancelled: true` 是玩家自己關掉選單。

## 限制與常見問題

**AI 的模型一直顯示「讀取中」？**
要呼叫 `syncFromHost()`。加入新的 AI 之後也要再呼叫一次，範例裡的寫法會自動處理。不要每次 `onChange` 都呼叫，會無限循環。

**遊戲開始後還能換模型嗎？**
可以，但不要先 `unmount()`。把座位清單藏起來，之後再呼叫 `pickModel(seatId)`。

**移除一位 AI 後，其他 AI 的名字變了？**
名字是依序編號的。要記住是哪一位，請用 `seatId`。

**觀戰會怎麼安排？**
玩家那一席換成 AI，沒有 `contextId` 就變空席，再補到至少兩位 AI；`minPlayers` 更多時，補到那個人數。關掉觀戰後，補進來的 AI 會留著。
