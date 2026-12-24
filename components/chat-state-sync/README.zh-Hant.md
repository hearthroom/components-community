# 聊天狀態同步

玩家回溯、重新生成、開分支或換對話時，讓卡片裡的數值跟著回到正確的狀態。你先替每個欄位指定由誰負責：體力、道具這類由程式改，心情、地點這類由 AI 的回覆決定，兩邊不會互相蓋掉。

它只管資料，沒有畫面，也不會呼叫 AI。

**什麼時候用**：在聊天裡記錄數值、又希望回溯時數值跟著退回去的卡。全頁遊戲已經用 `official/game-core` 存檔的，不需要它。要現成的角色面板，搭配 `community/rpg-sheet-kit`。

![用 chat-state-sync 同步的數值：左邊是對話，右邊是程式與 AI 各自負責的欄位](media/cover.webp)

*用 chat-state-sync 同步的數值：左邊是對話，右邊是程式與 AI 各自負責的欄位*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/chat-state-sync --dir my-game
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
hearthroom component add community/chat-state-sync --dir my-game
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
  const { createChatStateSync } = await use('chat-state-sync');
  const sync = createChatStateSync({
    sdk,
    schema: {
      hp: { owner: 'code', initial: 20, min: 0, max: 20 },
      mood: { owner: 'model', initial: '平靜', aliases: ['心情'] },
    },
    onWarn: (info) => console.warn(info.code),
  });

  sdk.stage.open('content');
  const root = sdk.stage.el();
  root.innerHTML = '<p></p><button style="min-height:44px">受傷 −4</button>';
  const [view, button] = root.children;

  const render = () => {
    const { hp, mood } = sync.getState();
    const { status } = sync.getMeta();
    view.textContent = `體力 ${hp} · 心情 ${mood} · ${status}`;
    button.disabled = status !== 'ready';
  };
  sync.onChange(render);
  button.onclick = () => sync.applyOps([{ op: 'add', path: 'hp', delta: -4 }]);

  await sync.start();
  render();
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。AI 回覆裡有這一段時，心情會改變，體力不會，因為體力由程式負責：

```
[status]
心情：開心
hp: 1
[/status]
```

請在 `my-game/definition.md` 告訴 AI，每次回覆都附上這個區塊。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：一行字：體力、心情，以及 `ready`。按「受傷 −4」，體力變成 16；在正式的對話裡回溯，體力會跟著退回去。

## API

### `createChatStateSync(options)`

| 選項 | 預設 | 說明 |
|---|---|---|
| `sdk` | 無 | 沒給就不會同步，也不會存檔。 |
| `schema` | 必填 | 每個欄位的設定，見下表。 |
| `onWarn(info)` | 無 | 發生問題時呼叫，看 `info.code`。 |
| `adapter` | 無 | 接上角色面板，用 `createRpgSheetAdapter()` 建立。 |
| `opHandlers` | `{}` | 自訂的操作：`(draft, op) => { … }`。 |
| `statusBlock` | `'status'` | 回覆裡區塊的名稱，`false` 是不讀。 |
| `modelSourcePriority` | `'state-first'` | 卡片變數和區塊都有值時先用誰，另一個是 `'status-first'`。 |
| `extractModelState(item, current)` | 無 | 用自己的方式從回覆讀出數值。 |
| `saveKey` | `'chat_state_sync'` | 存檔用的名稱。 |
| `maxBytes` | `58000` | 存檔大小上限，最多 65000。 |
| `keepRecent`、`milestoneEvery`、`maxMilestones` | `12`、`10`、`6` | 每段對話保留最近幾個存檔點，以及更早的每隔幾則留一個、最多幾個。 |
| `debounceMs` | `300` | 改變後多久寫入存檔。 |
| `pushCodeToState` | `true` | 要不要把標了 `syncToState` 的欄位寫回卡片變數。 |

`schema` 每個欄位：

| 屬性 | 說明 |
|---|---|
| `owner` | 必填。`'code'` 由程式改，`'model'` 由 AI 回覆決定。 |
| `initial` | 初始值。 |
| `min`、`max` | 數值範圍，超出會自動收回範圍內。 |
| `aliases` | 其他寫法，例如 `['心情']`。 |
| `private` | 不放進 `getPublicState()`。 |
| `syncToState` | 同步寫回卡片變數，讓 AI 也看得到。 |
| `validate(value)` | 自己檢查，回傳 `true` 才接受。 |

| 成員 | 說明 |
|---|---|
| `await start()` | 開始同步。 |
| `getState()`、`getCodeState()`、`getModelState()`、`getPublicState()` | 讀取目前的值。 |
| `applyOps(ops, options?)` | 由程式改數值，見下。 |
| `applyCodePatch(patch)` | 直接指定幾個欄位的新值。 |
| `ingestModelState(input)` | 暫時套用 AI 給的值，下一次同步會重新計算。 |
| `getMeta()` | 狀態資訊。`status` 是 `'ready'` 才能放心改數值。 |
| `onChange(fn)` | 值改變時呼叫，`fn` 收到 `{ state, meta, transition, … }`，回傳取消用的函式。 |
| `await syncNow()`、`checkpoint()`、`await flush()` | 立刻同步、留一個存檔點、立刻寫入存檔。 |
| `dispose()` | 停用，不會先存檔。 |

### 改數值

`applyOps` 收到一組操作：

| 操作 | 說明 |
|---|---|
| `{ op: 'set', path, value }` | 設成某個值。 |
| `{ op: 'add', path, delta }` | 加減。 |
| `{ op: 'push', path, value, unique }`、`{ op: 'remove', path, value }` | 清單加入、移除。 |
| `{ op: 'merge', path, value }`、`{ op: 'delete', path }` | 合併物件、刪除。 |

預設只要有一筆不合格，整組都不套用；`{ atomic: false }` 改成只略過不合格的。給 `idempotencyKey`，同一組操作就不會重複套用。回傳 `{ ok, applied, rejected, state }`。

### 接上角色面板

```js
const adapter = createRpgSheetAdapter(sheet, { field: 'sheet' });
const sync = createChatStateSync({
  sdk,
  adapter,
  schema: { sheet: { owner: 'code' } },
});
```

`sheet` 是 `rpg-sheet-kit` 的 `createRpgSheet()` 建立的。接上之後，`applyOps` 也接受 `item.add`、`stat.adjust` 這些操作。

其他匯出：`defineOwnership`、`applyStateOps`、`readHistorySnapshot`、`createSnapshotStore`、`parseStatusBlock(text, blockName?)`、`extractVariablesData`、`unwrapMvuValue`，以及計算識別碼用的小函式。

## 錯誤處理

`schema` 寫錯時，建立當下會丟出 `TypeError`：

| 訊息 | 原因與處理 |
|---|---|
| `Field "…" must declare owner as "code" or "model"` | 欄位沒寫 `owner`。 |
| `Invalid or forbidden schema field key: …` | 名稱不能用，例如 `rules`、`truth`、`solution`、`preset`。換一個名字。 |
| `Alias "…" collides across fields` | 兩個欄位用了同樣的別名。 |

操作失敗不丟錯，原因在 `rejected[].reason`：`undeclared`（沒有這個欄位）、`owned_by_model`（這個欄位由 AI 負責）、`invalid_value`、`validation_failed`、`unknown_op`。

`onWarn` 常見的 `code`：

| `code` | 原因與處理 |
|---|---|
| `OWNERSHIP_VIOLATION` | AI 想改程式負責的欄位，或反過來。已經擋下，欄位名在 `info.violations`。 |
| `SNAPSHOT_TOO_LARGE` | 資料太大存不下，減少欄位內容。 |
| `HOST_DENIED` | 平台不允許存檔，例如玩家沒登入。 |
| `HISTORY_INVALID`、`HISTORY_LIMIT` | 讀不到完整的對話紀錄，這次沒有同步。 |

## 限制與常見問題

**剛打開頁面就改數值，為什麼又變回去？**
對話紀錄還沒讀完。等 `getMeta().status` 是 `'ready'`，範例裡的按鈕就是這樣做的。

**退到很早以前，數值不對？**
每段對話只保留最近 12 個存檔點，加上更早的幾個。退得更遠時會用更早的存檔點，再早就是初始值。需要更準確時調高 `keepRecent`，但存檔會變大。

**關掉畫面前要做什麼？**
先 `await sync.flush()`，再 `dispose()`，剛改的數值才不會遺失。

**`min` 和 `max` 什麼時候有效？**
用 `set`、`add` 或 `applyCodePatch` 改整個欄位時，以及 AI 給的值。`push`、`merge` 和欄位內層的值不會檢查。

**心情寫成「開心，有點累」，為什麼變成別的？**
逗號和頓號會被當成清單。請 AI 只寫一個詞，或用 `extractModelState` 自己讀。
