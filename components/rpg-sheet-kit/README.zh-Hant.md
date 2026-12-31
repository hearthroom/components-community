# 背包、關係與任務面板

替文字冒險卡加上角色面板：數值、背包與裝備、人物關係、任務與倒數。玩家按道具上的按鈕，對應的行動文字會填進聊天輸入框，要不要送出由玩家決定。

它也能檢查 AI 提出的變更，例如撿到道具或好感上升，合理的才記進面板。它自己不會存檔：重新整理後，AI 的變更可以照對話重新算出來（見「讓 AI 更新面板」），其他變動會回到初始值；要保存請看常見問題。

**什麼時候用**：需要記道具、數值、好感或任務的文字冒險與跑團卡。要讓面板跟著回溯和分支一起變，搭配 `community/chat-state-sync`。沒有這些資料要記的卡不需要它。

![用 rpg-sheet-kit 顯示的角色面板，有數值、背包、關係與任務](media/cover.webp)

*用 rpg-sheet-kit 顯示的角色面板，有數值、背包、關係與任務*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/rpg-sheet-kit --dir my-game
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
hearthroom component add community/rpg-sheet-kit --dir my-game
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
  const { createRpgSheet, createRpgSheetPanel } = await use('rpg-sheet-kit');
  const { locale } = sdk.user.get();

  const sheet = createRpgSheet({
    stats: [{ id: 'hp', label: '體力', value: 18, max: 20 }],
    inventory: {
      items: [
        { id: 'key', name: '銅鑰匙', actionDraft: '我拿出{name}，試著打開地下室的門。' },
        { id: 'tonic', name: '鎮靜劑', qty: 2, consumable: true, actionDraft: '我喝下一瓶{name}。' },
      ],
    },
    quests: {
      quests: [{
        id: 'cellar',
        title: '查明地下室',
        steps: [{ id: 's1', label: '找到鑰匙', status: 'past' }, { id: 's2', label: '打開地下室的門', status: 'now' }],
      }],
    },
  }, { locale });

  sdk.stage.open('content');
  createRpgSheetPanel({ container: sdk.stage.el(), sheet, sdk, locale });

  sheet.applyOps([{ op: 'stat.adjust', id: 'hp', delta: -3 }]);
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：角色面板上的體力是 15/20，背包裡有銅鑰匙和兩瓶鎮靜劑，任務頁籤有一個進行中的任務。按「填入輸入框」，草稿會出現在聊天輸入框。本機預覽沒有真的聊天輸入框；把卡片推到你自己的私人卡，就看得到草稿。

## API

### `createRpgSheet(initial, { locale })`

建立角色資料。`initial` 有四個部分，都可以不填：

| 部分 | 內容 |
|---|---|
| `stats` | 數值清單：`{ id, label, value, min, max, unit }`。沒填 `max` 就沒有上限。 |
| `inventory` | `items` 是道具：`{ id, name, qty, category, slot, consumable, modifiers, description, actionDraft }`。`equipped` 是一開始就穿著的裝備，例如 `{ armor: 'coat' }`。 |
| `relations` | `axes` 是關係種類，`characters` 是人物與數值，`meters` 是比例條。 |
| `quests` | `quests` 是任務，`timeline` 是日程。 |

草稿文字 `actionDraft` 可以用 `{name}` 和 `{qty}`。關係種類的 `display` 決定玩家看到多少：`exact` 顯示數字，`band` 只顯示階段名稱，`fuzzy` 只顯示大概範圍。

| 成員 | 說明 |
|---|---|
| `applyOps(ops, options?)` | 套用一批變更。回傳 `{ ok, applied, rejected, publicSummary }`；不合理的那幾筆放在 `rejected`，其他照樣生效。 |
| `setStat(id, value)`、`adjustStat(id, delta)`、`getStats()`、`setStats(list)` | 讀寫數值。 |
| `inventory`、`relations`、`quests` | 三個部分各自的操作，見下。 |
| `getSnapshot()`、`loadSnapshot(data)` | 取出與還原全部資料，用來存檔。 |
| `getPublicSummary()` | 可以給 AI 看的摘要，不含隱藏的精確數值。 |
| `onChange(fn)` | 資料改變時呼叫。 |

| 部分 | 常用函式 |
|---|---|
| `inventory` | `add`、`remove`、`consume`、`setQty`、`equip`、`unequip`、`getModifiers`、`list`、`get` |
| `relations` | `defineAxis`、`setCharacter`、`setValue`、`adjust`、`getPublicView`、`setMeters` |
| `quests` | `addQuest`、`updateQuest`、`advanceStep`、`completeQuest`、`failQuest`、`tickCountdown`、`setTimeline`、`advanceTimeline` |

`applyOps` 認得的變更：

| 種類 | 名稱 |
|---|---|
| 道具 | `item.add`、`item.remove`、`item.consume`、`item.setQty`、`item.equip`、`item.unequip` |
| 數值 | `stat.adjust`、`stat.set` |
| 關係 | `relation.adjust`、`relation.set` |
| 任務 | `quest.add`、`quest.advance`、`quest.complete`、`quest.fail`、`quest.tick`、`timeline.advance` |

`applyOps` 選項：`maxOps`（預設 32）、`maxStatDelta` 和 `maxRelationDelta`（每筆最多改多少，預設不限）、`allowedOps`（只接受哪幾種）、`allowNewStats`（可不可以新增數值，預設不行）。

### `createRpgSheetPanel(options)`

| 選項 | 預設 | 說明 |
|---|---|---|
| `container`、`sheet` | 必填 | 放在哪裡、用哪份資料。 |
| `sdk` | 無 | 要把草稿填進輸入框就得給。 |
| `locale`、`title`、`copy` | 玩家的語言 | 介面語言與文字。 |
| `tabs`、`initialTab` | 三個頁籤 | 要顯示哪些：`inventory`、`relations`、`quests`。 |
| `allowUse`、`allowEquip` | `true` | 要不要有「使用」和「裝備」按鈕。 |
| `draftMode` | `'set'` | `'set'` 取代輸入框原本的字，`'append'` 接在後面，`'insert'` 插在游標處。 |
| `slotLabels` | `{}` | 裝備部位的名稱，例如 `{ armor: '防具' }`。 |
| `onDraft`、`onUseItem`、`onEquipChange`、`onTabChange` | 無 | 玩家操作後的通知。 |

回傳 `root`、`render()`、`setTab()`、`getTab()`、`setFeedback()`、`destroy()`。

### 讓 AI 更新面板

分四步。範例的道具和任務代號沿用上面的 `main.mjs`。

**1. 教 AI 怎麼寫。** 把這段貼進 `my-game/definition.md` 的最後：

````text
劇情讓數值、道具或任務改變時，在回覆最後加上這個區塊，沒有改變就不要寫：

```rpg-ops
{ "ops": [
  { "op": "stat.adjust", "id": "hp", "delta": -2 },
  { "op": "item.add", "id": "lamp", "name": "油燈" },
  { "op": "quest.advance", "id": "cellar" }
] }
```

代號：hp 是體力，key 是銅鑰匙，tonic 是鎮靜劑，cellar 是「查明地下室」任務。新道具用新的英文代號。
````

**2. AI 的回覆會像這樣：**

````text
你推開門，樓梯上積滿灰塵。一塊鬆動的木板劃傷了你的手，牆邊掛著一盞油燈。

```rpg-ops
{ "ops": [
  { "op": "stat.adjust", "id": "hp", "delta": -2 },
  { "op": "item.add", "id": "lamp", "name": "油燈" }
] }
```
````

**3. 收到回覆時套用。** 在 `main.mjs` 第一個 `const` 的大括號裡加上 `parseSheetOpsBlock`，再把這段貼在 `createRpgSheetPanel(…)` 後面：

```js
const applied = new Set();
sdk.on('message:done', (message) => {
  const id = message.serverId ?? message.id;
  if (message.role !== 'ai' || applied.has(id)) return;

  const block = parseSheetOpsBlock(message.content ?? '');
  if (!block.ok) return;

  applied.add(id);
  const result = sheet.applyOps(block.ops, {
    maxStatDelta: 5,
    allowedOps: ['stat.adjust', 'item.add', 'item.remove', 'quest.advance'],
  });
  if (result.rejected.length) console.warn(result.rejected);
});
```

同一則回覆可能收到不只一次，`applied` 用來避免重複計算。重新打開頁面時，平台會把舊訊息依序再送一次，所以面板會照對話重新算出來；玩家自己按「使用」扣掉的數量不會保留，要保留請看常見問題。

**4. 把區塊藏起來。** 不加這條規則，玩家會在回覆裡看到那段 JSON。把它加進 `my-game/rules.json` 的 `rules`：

```json
{
  "id": "hide-rpg-ops",
  "name": "Hide rpg-ops",
  "find": "/```rpg-ops[\\s\\S]*?```/g",
  "targets": ["ai"],
  "enabled": true,
  "replace": ""
}
```

想在本機預覽試：新增 `my-game/preview/game-replies.json`，內容寫 `{ "main": "…" }`，把第 2 步那則回覆放進引號裡（換行寫成 `\n`，雙引號寫成 `\"`），再到瀏覽器主控台執行 `sdk.message.send('開門')`。本機預覽不會重送舊訊息，重新整理後面板會回到初始值。

也可以改用卡片工具，AI 比較不會寫錯格式：用 `buildSheetToolSchema(sheet, { maxOps: 16 })` 產生定義，放進 `card.json` 的 `tools`，送訊息時指定 `sdk.message.send(text, { tool: 'update_rpg_sheet' })`，收到後讀 `message.toolCall.args.ops`。

| 函式 | 說明 |
|---|---|
| `parseSheetOpsBlock(text, tag?)` | 讀出 `rpg-ops` 區塊，回傳 `{ ok, ops, cleanText, reason }`。`cleanText` 是拿掉區塊後的文字。 |
| `buildSheetToolSchema(sheet, { name, maxOps, allowedOps })` | 產生卡片工具的定義。裡面沒有道具代號，要讓 AI 改既有道具，請把 `getPublicSummary()` 一起給它。 |

### `createSlotBag(options?, initial?)`

純資料的固定格位背包：同一種道具疊滿一格後會自動溢位到下一個空格，不影響原有的 `createInventory` 與 `createRpgSheet`。

```js
const { createSlotBag } = await use('rpg-sheet-kit');
const bag = createSlotBag({ size: 6, defaultMaxStack: 5, stackLimits: { arrow: 20 } });
bag.add('arrow', 25);       // 第 0 格 arrow ×20、第 1 格 arrow ×5
bag.takeAt(0, 3);           // 從第 0 格拿走 3 個，剩 17 個
bag.swapOrMerge(1, 0);      // 同道具合併：第 0 格補回 ×20，第 1 格剩 ×2
bag.totalOf('arrow');       // 22
```

| 選項 | 預設 | 說明 |
|---|---|---|
| `size` | `8` | 固定格數（正整數）。 |
| `defaultMaxStack` | `99` | 單格預設堆疊上限（正整數）。 |
| `stackLimits` | `{}` | 各道具專屬堆疊上限，例如 `{ arrow: 20, potion: 3 }`。 |
| `slots`／`initial` | 空 | 選填，建立時直接還原的格位陣列或快照 `{ slots }`；若上限縮小會自動重排，資料損毀時丟出 `TypeError`。 |
| `onOverflow` | 無 | 選填回呼 `(items) => void`，接收建構子讀檔裝不下的剩餘道具；沒傳且超出容量時丟出 `RangeError`（附 `err.overflow`）。 |

| 成員 | 說明 |
|---|---|
| `add(itemId, qty?, { partial? })` | 先補未滿的舊格，再佔空格；預設裝不下回 `bag_full` 且不改動，傳 `{ partial: true }` 則裝滿可容納的量並回報 `overflow`。 |
| `remove(itemId, qty?)` | 跨格扣除（優先扣後面的格位），數量不足回 `insufficient_qty` 且不改動。 |
| `takeAt(index, qty?)`、`discardAt(index, qty?)`、`clear()` | 從指定格取出或丟棄（`discardAt(index)` 不填數量會清空該格），或清空整個背包。 |
| `swap(from, to)`、`merge(from, to)`、`swapOrMerge(from, to)` | 交換兩格、合併同道具堆疊，或依格位內容自動交換／合併。兩格是同一種道具、目標格又已滿時，回 `stack_full` 且不改動。 |
| `getSlot(i)`、`getSlots()`、`totalOf(id)`、`usedSlots()`、`emptySlots()`、`isFull()`、`maxStackOf(id)`、`freeSpaceFor(id)`、`canAdd(id, qty?)`、`size` | 查詢格位內容、總數與剩餘可放空間。 |
| `toJSON()`、`fromJSON(snapshot)`、`onChange(fn)` | 無損存讀 JSON 快照：`fromJSON` 會在格數或堆疊上限縮小時自動重排進空格，回傳 `{ ok: true, repacked, overflow, snapshot }` 把裝不下的交還給作者；損毀存檔回 `{ ok: false, reason: 'invalid_snapshot', errors, overflow: [], snapshot }` 且保留原有背包內容。 |

其他匯出：`applySheetOps`、`createInventory`、`createSlotBag`、`createRelations`、`createQuestLedger`、`fillInputDraft`、`renderCrossingMeter`、`renderTimelineTrack`、`normalizeSegments`，以及常數 `SHEET_OPS`、`SHEET_CSS_VARS`、`SHEET_TEXT`。改顏色時，在外層元素設定 `--hr-sheet-accent` 這類變數，完整清單在 `SHEET_CSS_VARS`。

## 錯誤處理

操作失敗時大多不丟錯，而是回傳 `{ ok: false, reason }`：

| `reason` | 原因與處理 |
|---|---|
| `not_found` | 沒有這個道具或任務；直接呼叫 `adjustStat` 時也包括數值。檢查代號。 |
| `unknown_stat`、`unknown_character`、`unknown_axis` | `applyOps` 找不到這個數值、人物或關係種類。檢查代號。 |
| `insufficient_qty` | 數量不夠，沒有扣。 |
| `not_consumable`、`not_equippable` | 道具沒有設定 `consumable` 或 `slot`。 |
| `stack_full`、`bag_full` | 超過堆疊上限或背包格數。 |
| `invalid_slot`、`empty_slot`、`same_slot`、`different_item`、`invalid_snapshot` | `createSlotBag` 格位超出範圍、為空、起終點相同、`merge` 兩格道具不同，或 `fromJSON` 讀到損毀存檔（原背包內容不變）。 |
| `too_many_ops` | 一次給太多變更，提高 `maxOps`。 |

會丟出 `TypeError` 的情況：`createRpgSheetPanel needs a container`、`createRpgSheetPanel needs a sheet`、`createSlotBag` 的 `size`／`defaultMaxStack` 不合法或建構子 `initial` 損毀，以及 `buildSheetToolSchema` 的名稱不合規定（建構子 `initial` 超出容量且未傳 `onOverflow` 時丟出帶 `err.overflow` 的 `RangeError`）。`createInventory` 初始資料裡沒有 `id` 或數量不對的項目會直接略過，不會提示。

## 限制與常見問題

**怎麼存檔？**
自己把 `sheet.getSnapshot()` 存起來，打開頁面時用 `loadSnapshot()` 還原。要跟著對話回溯，用 `community/chat-state-sync`。

**按「使用」會發生什麼？**
數量馬上減一，再填入草稿，玩家沒送出也一樣。不想要就設 `allowUse: false`，改在劇情裡扣。

**裝備的加成會加到數值上嗎？**
不會。`inventory.getModifiers()` 給你合計，要怎麼套用由你決定。

**AI 能自己新增道具嗎？**
可以。`item.add` 接受任何新代號，用既有代號還能改掉名稱。不想開放，就不要把它列進 `allowedOps`。

**`band` 和 `fuzzy` 真的看不到數字嗎？**
畫面、`getPublicSummary()` 和 `applyOps()` 的結果都不含精確值。`getSnapshot()` 有，不要拿給玩家或 AI 看。`fuzzRadius` 設得太小，範圍會窄到猜得出來。
