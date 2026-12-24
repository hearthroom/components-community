# 擲骰檢定

一張擲骰卡片。玩家按下按鈕，程式依角色能力和難度決定成功或失敗，再把結果送進對話，請 AI 照這個結果往下寫。結果由程式算，AI 改不了。

支援 d20、2d6、d100 三種規則，也可以和對手比大小，或查你自己的表格。難度預設不讓玩家和 AI 看到。

**什麼時候用**：跑團、冒險卡裡，成敗要靠能力和運氣決定的時候。只要一個隨機數字，用 `community/game-rng-kit` 就夠。

![撬鎖檢定擲出成功的卡片](media/cover.webp)

*撬鎖檢定擲出成功的卡片*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/chat-check-roll --dir my-game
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
hearthroom component add community/chat-check-roll --dir my-game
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
  const { createCheckRoller } = await use('chat-check-roll');

  sdk.stage.open('content');
  const root = sdk.stage.el();
  root.innerHTML = '<div></div><p></p>';
  const [box, door] = root.children;

  const roller = createCheckRoller({ seed: 'lock-2', sdk });
  roller.mount(box, {
    label: '撬鎖',
    system: 'd20',
    stat: 3,
    statLabel: '靈巧',
    modifiers: [{ label: '生鏽的工具', value: -1 }],
    dc: 12,
    triggers: {
      success: { effect: '鎖開了，沒有發出聲音', stateDelta: { doorOpen: true } },
      failure: { effect: '鎖卡住了' },
    },
  }, {
    onRoll: ({ internal }) => {
      door.textContent = internal.stateDelta?.doorOpen ? '門：開著' : '門：關著';
    },
  });

  sdk.on('dispose', () => roller.destroy());
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：畫面上是「撬鎖」的檢定卡片，寫著靈巧 +3、生鏽的工具 −1。按「擲骰檢定」會得到 13，成功，下方變成「門：開著」。再按「送出檢定結果」，會以玩家的身分送出下面這句，請 AI 接著寫：

> 【檢定結果】撬鎖（成功，險些翻盤；鎖開了，沒有發出聲音）

本機預覽不會真的送出，也看不到聊天輸入框；推到私人卡就看得到。範例固定了種子，所以每次都是同一個結果。

## API

### `createCheckRoller(options)`

| 選項 | 預設 | 說明 |
|---|---|---|
| `seed` | 固定字串 | 隨機種子。不填的話每次打開頁面結果都一樣，正式卡片請填每段對話不同的值。 |
| `rng` | 無 | 自己的隨機來源，要有 `next()` 和 `int(max)`。給了它就不看 `seed`。 |
| `sdk` | 無 | 平台介面。要送出結果或填入輸入框就得給。 |
| `locale`、`copy` | 玩家的語言 | 介面語言，以及要覆寫的文字。 |
| `maxHistory` | `50` | 保留幾筆擲骰紀錄。 |

| 成員 | 說明 |
|---|---|
| `roll(check)` | 只算結果，不顯示卡片。 |
| `mount(element, check, options)` | 在元素裡放一張檢定卡片。 |
| `formatPrompt(result)` | 產生要送給 AI 的那句話。 |
| `history()` | 擲骰紀錄，最新的在最後。 |
| `destroy()` | 移除所有卡片。 |

### 檢定內容

| 欄位 | 說明 |
|---|---|
| `label` | 必填，檢定的名稱。 |
| `system` | `d20`（預設）、`2d6`、`d100`、`opposed`。`opposed` 和對手比大小，給了 `table` 就改成依擲出的總和取表格裡的一列。 |
| `stat`、`statLabel`、`modifiers` | 能力值、名稱，以及最多 16 個加減值 `{ label, value }`。 |
| `dc` | 難度。`d20` 要大於或等於它；`d100` 則是技能值，要小於或等於它；`2d6` 是完全成功的門檻，預設 10。 |
| `opponentStat`、`opponentModifiers`、`opponentExpr` | `opposed` 用的對手能力值、加減值和骰子，預設擲 `1d20`。 |
| `stance` | `normal`、`advantage`（優勢）、`disadvantage`（劣勢）。 |
| `partialMargin`、`partialAt` | 差多少以內算部分成功；`2d6` 的部分成功門檻，預設 7。 |
| `critSuccessOn`、`critFailureOn` | 改掉大成功、大失敗的點數，填 `null` 關閉。 |
| `triggers` | 各種結果的 `{ effect, stateDelta }`。`effect` 是給玩家和 AI 看的一句話；`stateDelta` 只給你的程式用。 |
| `firewall` | 預設 `true`，不顯示難度。設 `false` 會連難度一起顯示和送出。 |

`triggers` 可以寫 `critSuccess`、`success`、`partial`、`failure`、`critFailure`。

### 卡片選項

| 選項 | 說明 |
|---|---|
| `onRoll(result)` | 擲完後通知。`result.internal` 有難度和 `stateDelta`，不要拿去顯示。 |
| `onSend(prompt)`、`onFill(prompt)` | 送出、填入輸入框之後通知。 |
| `fillInput` | 設 `true` 會多一顆「填入輸入框」，玩家可以改過再送。 |
| `allowReroll` | 設 `true` 可以重擲。 |
| `rollDurationMs`、`reducedMotion` | 擲骰動畫的長度，預設 520 毫秒；是否關掉動畫。 |

另外匯出 `resolveCheck`、`mountCheckCard`、`formatCheckPrompt`、`createSeededRng`，不需要歷史紀錄時可以單獨使用。

## 錯誤處理

填錯設定時會丟出 `TypeError` 或 `RangeError`，訊息以 `chat-check-roll:` 開頭：

| 訊息 | 原因與處理 |
|---|---|
| `check spec requires a non-empty label` | 沒有填 `label`。 |
| `unsupported system …`、`unsupported stance …` | 規則或優劣勢的名稱打錯。 |
| `opposed table must be a non-empty array …` | 給了空的 `table`。不用表格就不要寫這個欄位。 |
| `partialAt cannot exceed dc/fullAt` | 部分成功的門檻比完全成功還高。 |
| `resolveCheck requires options.rng (preferred) or options.seed` | 單獨使用 `resolveCheck` 或 `mountCheckCard` 時沒有給隨機來源。 |

## 限制與常見問題

**為什麼每次重新整理都擲出一樣的結果？**
種子沒有變。正式卡片的 `seed` 要帶入會變的值，例如對話和回合的編號。

**AI 會知道難度嗎？**
預設不會，送出去的只有成敗、差距大小和 `effect`。`effect` 會原樣送出，不要把沒發生的事寫進去，例如「沒有觸發陷阱」會讓玩家知道這裡有陷阱。

**結果會自動改變遊戲狀態嗎？**
不會。在 `onRoll` 裡讀 `result.internal.stateDelta`，由你的程式決定怎麼改。

**結果會存起來嗎？**
不會，重新整理後卡片和 `history()` 都會清空。要保留請自己存，例如放進 `game-core` 的狀態。
