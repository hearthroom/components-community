# 背包、关系与任务面板

给文字冒险卡加上角色面板：数值、背包与装备、人物关系、任务与倒数。玩家按道具上的按钮，对应的行动文字会填进聊天输入框，要不要发送由玩家决定。

它也能检查 AI 提出的变更，例如捡到道具或好感上升，合理的才记进面板。它自己不会存档：刷新后，AI 的变更可以按对话重新算出来（见“让 AI 更新面板”），其他变动会回到初始值；要保存请看常见问题。

**什么时候用**：需要记道具、数值、好感或任务的文字冒险与跑团卡。要让面板跟着回溯和分支一起变，搭配 `community/chat-state-sync`。没有这些数据要记的卡不需要它。

![用 rpg-sheet-kit 显示的角色面板，有数值、背包、关系与任务](media/cover.webp)

*用 rpg-sheet-kit 显示的角色面板，有数值、背包、关系与任务*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/rpg-sheet-kit --dir my-game
hearthroom media manifest my-game
```

接着设置三个文件。每张卡片只要做一次，之后再装别的组件不用重做。

1. `rules.json`：没有这个文件，就用最小示例里的整份内容；已经有的话，把 `game-launch` 那条加进 `rules`，并把 `pageMode` 设为 `sandbox`。原来是 `classic` 的话，改完要再看一遍原有的样式。
2. `welcome.md`：加一行 `⟦hearthroom-game-launch⟧`，玩家看不到它。有备选开场白时，每一条都要加。
3. `assets/game/main.mjs`：放你的代码，写法照最小示例。示例里还有 `contexts/` 的文件或 `card.json` 的工具时，也要一起放进来。

三个文件放好后，更新素材清单再打开预览。之后 `assets/` 里的文件有增减或修改，也要重做这一步：

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

出现 `Cannot read properties of undefined (reading 'url')`，就是素材清单还没更新。开场白露出 `⟦hearthroom-game-launch⟧` 时，先看 `rules.json` 有没有 `game-launch` 那条，再更新素材清单。检查现有的卡片用 `hearthroom card check`；`game check` 只适用于 `game init` 建的卡。

还没有 `hearthroom` 命令的话，见[安装说明](https://cli.hearthroom.club/zh-Hans/)。

## 最小示例

照下面四步，从空文件夹做到在本机预览里跑起来，过程不花积分。

**1. 新建一张卡，并安装组件。**

```sh
hearthroom game init my-game --engine dom --language zh-Hans
hearthroom component add community/rpg-sheet-kit --dir my-game
```

**2. 把 `my-game/rules.json` 整份换成下面的内容。** 这条规则负责启动你的程序，只要设置一次。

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

**3. 新建 `my-game/assets/game/main.mjs`，粘贴这段代码。**

```js
export async function start({ sdk, use }) {
  const { createRpgSheet, createRpgSheetPanel } = await use('rpg-sheet-kit');
  const { locale } = sdk.user.get();

  const sheet = createRpgSheet({
    stats: [{ id: 'hp', label: '体力', value: 18, max: 20 }],
    inventory: {
      items: [
        { id: 'key', name: '铜钥匙', actionDraft: '我拿出{name}，试着打开地下室的门。' },
        { id: 'tonic', name: '镇静剂', qty: 2, consumable: true, actionDraft: '我喝下一瓶{name}。' },
      ],
    },
    quests: {
      quests: [{
        id: 'cellar',
        title: '查明地下室',
        steps: [{ id: 's1', label: '找到钥匙', status: 'past' }, { id: 's2', label: '打开地下室的门', status: 'now' }],
      }],
    },
  }, { locale });

  sdk.stage.open('content');
  createRpgSheetPanel({ container: sdk.stage.el(), sheet, sdk, locale });

  sheet.applyOps([{ op: 'stat.adjust', id: 'hp', delta: -3 }]);
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：角色面板上的体力是 15/20，背包里有铜钥匙和两瓶镇静剂，任务标签页有一个进行中的任务。按“填入输入框”，草稿会出现在聊天输入框。本机预览没有真的聊天输入框；把卡片推到你自己的私人卡，就看得到草稿。

## API

### `createRpgSheet(initial, { locale })`

创建角色数据。`initial` 有四个部分，都可以不填：

| 部分 | 内容 |
|---|---|
| `stats` | 数值列表：`{ id, label, value, min, max, unit }`。没填 `max` 就没有上限。 |
| `inventory` | `items` 是道具：`{ id, name, qty, category, slot, consumable, modifiers, description, actionDraft }`。`equipped` 是一开始就穿着的装备，例如 `{ armor: 'coat' }`。 |
| `relations` | `axes` 是关系种类，`characters` 是人物与数值，`meters` 是比例条。 |
| `quests` | `quests` 是任务，`timeline` 是日程。 |

草稿文字 `actionDraft` 可以用 `{name}` 和 `{qty}`。关系种类的 `display` 决定玩家看到多少：`exact` 显示数字，`band` 只显示阶段名称，`fuzzy` 只显示大概范围。

| 成员 | 说明 |
|---|---|
| `applyOps(ops, options?)` | 应用一批变更。返回 `{ ok, applied, rejected, publicSummary }`；不合理的那几条放在 `rejected`，其他照样生效。 |
| `setStat(id, value)`、`adjustStat(id, delta)`、`getStats()`、`setStats(list)` | 读写数值。 |
| `inventory`、`relations`、`quests` | 三个部分各自的操作，见下。 |
| `getSnapshot()`、`loadSnapshot(data)` | 取出与还原全部数据，用来存档。 |
| `getPublicSummary()` | 可以给 AI 看的摘要，不含隐藏的精确数值。 |
| `onChange(fn)` | 数据改变时调用。 |

| 部分 | 常用函数 |
|---|---|
| `inventory` | `add`、`remove`、`consume`、`setQty`、`equip`、`unequip`、`getModifiers`、`list`、`get` |
| `relations` | `defineAxis`、`setCharacter`、`setValue`、`adjust`、`getPublicView`、`setMeters` |
| `quests` | `addQuest`、`updateQuest`、`advanceStep`、`completeQuest`、`failQuest`、`tickCountdown`、`setTimeline`、`advanceTimeline` |

`applyOps` 能识别的变更：

| 种类 | 名称 |
|---|---|
| 道具 | `item.add`、`item.remove`、`item.consume`、`item.setQty`、`item.equip`、`item.unequip` |
| 数值 | `stat.adjust`、`stat.set` |
| 关系 | `relation.adjust`、`relation.set` |
| 任务 | `quest.add`、`quest.advance`、`quest.complete`、`quest.fail`、`quest.tick`、`timeline.advance` |

`applyOps` 选项：`maxOps`（默认 32）、`maxStatDelta` 和 `maxRelationDelta`（每条最多改多少，默认不限）、`allowedOps`（只接受哪几种）、`allowNewStats`（可不可以新增数值，默认不行）。

### `createRpgSheetPanel(options)`

| 选项 | 默认 | 说明 |
|---|---|---|
| `container`、`sheet` | 必填 | 放在哪里、用哪份数据。 |
| `sdk` | 无 | 要把草稿填进输入框就得给。 |
| `locale`、`title`、`copy` | 玩家的语言 | 界面语言与文字。 |
| `tabs`、`initialTab` | 三个标签页 | 要显示哪些：`inventory`、`relations`、`quests`。 |
| `allowUse`、`allowEquip` | `true` | 要不要有“使用”和“装备”按钮。 |
| `draftMode` | `'set'` | `'set'` 替换输入框原有的文字，`'append'` 接在后面，`'insert'` 插在光标处。 |
| `slotLabels` | `{}` | 装备部位的名称，例如 `{ armor: '防具' }`。 |
| `onDraft`、`onUseItem`、`onEquipChange`、`onTabChange` | 无 | 玩家操作后的通知。 |

返回 `root`、`render()`、`setTab()`、`getTab()`、`setFeedback()`、`destroy()`。

### 让 AI 更新面板

分四步。示例的道具和任务代号沿用上面的 `main.mjs`。

**1. 教 AI 怎么写。** 把这段粘贴进 `my-game/definition.md` 的最后：

````text
剧情让数值、道具或任务改变时，在回复最后加上这个区块，没有改变就不要写：

```rpg-ops
{ "ops": [
  { "op": "stat.adjust", "id": "hp", "delta": -2 },
  { "op": "item.add", "id": "lamp", "name": "油灯" },
  { "op": "quest.advance", "id": "cellar" }
] }
```

代号：hp 是体力，key 是铜钥匙，tonic 是镇静剂，cellar 是“查明地下室”任务。新道具用新的英文代号。
````

**2. AI 的回复会像这样：**

````text
你推开门，楼梯上积满灰尘。一块松动的木板划伤了你的手，墙边挂着一盏油灯。

```rpg-ops
{ "ops": [
  { "op": "stat.adjust", "id": "hp", "delta": -2 },
  { "op": "item.add", "id": "lamp", "name": "油灯" }
] }
```
````

**3. 收到回复时应用。** 在 `main.mjs` 第一个 `const` 的大括号里加上 `parseSheetOpsBlock`，再把这段贴在 `createRpgSheetPanel(…)` 后面：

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

同一条回复可能会收到不止一次，`applied` 用来避免重复计算。重新打开页面时，平台会把旧消息依次再发送一次，所以面板会按对话重新算出来；玩家自己按“使用”扣掉的数量不会保留，要保留请看常见问题。

**4. 把区块藏起来。** 不加这条规则，玩家会在回复里看到那段 JSON。把它加进 `my-game/rules.json` 的 `rules`：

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

想在本机预览试：新建 `my-game/preview/game-replies.json`，内容写 `{ "main": "…" }`，把第 2 步那条回复放进引号里（换行写成 `\n`，双引号写成 `\"`），再到浏览器控制台执行 `sdk.message.send('开门')`。本机预览不会重发旧消息，刷新后面板会回到初始值。

也可以改用卡片工具，AI 不容易写错格式：用 `buildSheetToolSchema(sheet, { maxOps: 16 })` 生成定义，放进 `card.json` 的 `tools`，发送消息时指定 `sdk.message.send(text, { tool: 'update_rpg_sheet' })`，收到后读 `message.toolCall.args.ops`。

| 函数 | 说明 |
|---|---|
| `parseSheetOpsBlock(text, tag?)` | 读出 `rpg-ops` 区块，返回 `{ ok, ops, cleanText, reason }`。`cleanText` 是拿掉区块后的文字。 |
| `buildSheetToolSchema(sheet, { name, maxOps, allowedOps })` | 生成卡片工具的定义。里面没有道具代号，要让 AI 改已有道具，请把 `getPublicSummary()` 一起给它。 |

### `createSlotBag(options?, initial?)`

纯数据的固定格位背包：同一种道具叠满一格后会自动溢出到下一个空格，不影响原有的 `createInventory` 与 `createRpgSheet`。

```js
const { createSlotBag } = await use('rpg-sheet-kit');
const bag = createSlotBag({ size: 6, defaultMaxStack: 5, stackLimits: { arrow: 20 } });
bag.add('arrow', 25);       // 第 0 格 arrow ×20、第 1 格 arrow ×5
bag.takeAt(0, 3);           // 从第 0 格拿走 3 个，剩 17 个
bag.swapOrMerge(1, 0);      // 同道具合并：第 0 格补回 ×20，第 1 格剩 ×2
bag.totalOf('arrow');       // 22
```

| 选项 | 默认 | 说明 |
|---|---|---|
| `size` | `8` | 固定格数（正整数）。 |
| `defaultMaxStack` | `99` | 单格默认堆叠上限（正整数）。 |
| `stackLimits` | `{}` | 各道具专属堆叠上限，例如 `{ arrow: 20, potion: 3 }`。 |
| `slots`／`initial` | 空 | 可选，创建时直接还原的格位数组或快照 `{ slots }`；上限缩小时会自动重排，数据损坏时抛出 `TypeError`。 |
| `onOverflow` | 无 | 可选回调 `(items) => void`，接收构造函数读档装不下的剩余道具；未传且超出容量时抛出 `RangeError`（附 `err.overflow`）。 |

| 成员 | 说明 |
|---|---|
| `add(itemId, qty?, { partial? })` | 先补未满的旧格，再占空格；默认装不下返回 `bag_full` 且不改动，传 `{ partial: true }` 则装满可容纳的量并返回 `overflow`。 |
| `remove(itemId, qty?)` | 跨格扣除（优先扣后面的格位），数量不足返回 `insufficient_qty` 且不改动。 |
| `takeAt(index, qty?)`、`discardAt(index, qty?)`、`clear()` | 从指定格取出或丢弃（`discardAt(index)` 不填数量会清空该格），或清空整个背包。 |
| `swap(from, to)`、`merge(from, to)`、`swapOrMerge(from, to)` | 交换两格、合并同道具堆叠，或按格位内容自动交换／合并。两格是同一种道具、目标格又已满时，返回 `stack_full` 且不改动。 |
| `getSlot(i)`、`getSlots()`、`totalOf(id)`、`usedSlots()`、`emptySlots()`、`isFull()`、`maxStackOf(id)`、`freeSpaceFor(id)`、`canAdd(id, qty?)`、`size` | 查询格位内容、总数与剩余可放空间。 |
| `toJSON()`、`fromJSON(snapshot)`、`onChange(fn)` | 无损存读 JSON 快照：`fromJSON` 在格数或堆叠上限缩小时会自动重排进空格，返回 `{ ok: true, repacked, overflow, snapshot }` 把装不下的交还给作者；损坏存档返回 `{ ok: false, reason: 'invalid_snapshot', errors, overflow: [], snapshot }` 且保留原有背包内容。 |

其他导出：`applySheetOps`、`createInventory`、`createSlotBag`、`createRelations`、`createQuestLedger`、`fillInputDraft`、`renderCrossingMeter`、`renderTimelineTrack`、`normalizeSegments`，以及常量 `SHEET_OPS`、`SHEET_CSS_VARS`、`SHEET_TEXT`。改颜色时，在外层元素设置 `--hr-sheet-accent` 这类变量，完整列表在 `SHEET_CSS_VARS`。

## 错误处理

操作失败时大多不抛错，而是返回 `{ ok: false, reason }`：

| `reason` | 原因与处理 |
|---|---|
| `not_found` | 没有这个道具或任务；直接调用 `adjustStat` 时也包括数值。检查代号。 |
| `unknown_stat`、`unknown_character`、`unknown_axis` | `applyOps` 找不到这个数值、人物或关系种类。检查代号。 |
| `insufficient_qty` | 数量不够，没有扣。 |
| `not_consumable`、`not_equippable` | 道具没有设置 `consumable` 或 `slot`。 |
| `stack_full`、`bag_full` | 超过堆叠上限或背包格数。 |
| `invalid_slot`、`empty_slot`、`same_slot`、`different_item`、`invalid_snapshot` | `createSlotBag` 格位超出范围、为空、起终点相同、`merge` 两格道具不同，或 `fromJSON` 读到损坏存档（原背包内容不变）。 |
| `too_many_ops` | 一次给太多变更，提高 `maxOps`。 |

会抛出 `TypeError` 的情况：`createRpgSheetPanel needs a container`、`createRpgSheetPanel needs a sheet`、`createSlotBag` 的 `size`／`defaultMaxStack` 不合法或构造函数 `initial` 损坏，以及 `buildSheetToolSchema` 的名称不合规定（构造函数 `initial` 超出容量且未传 `onOverflow` 时抛出带 `err.overflow` 的 `RangeError`）。`createInventory` 初始数据里没有 `id` 或数量不对的项目会直接跳过，不会提示。

## 限制与常见问题

**怎么存档？**
自己把 `sheet.getSnapshot()` 存起来，打开页面时用 `loadSnapshot()` 还原。要跟着对话回溯，用 `community/chat-state-sync`。

**按“使用”会发生什么？**
数量马上减一，再填入草稿，玩家没发送也一样。不想要就设 `allowUse: false`，改在剧情里扣。

**装备的加成会加到数值上吗？**
不会。`inventory.getModifiers()` 给你合计，要怎么应用由你决定。

**AI 能自己新增道具吗？**
可以。`item.add` 接受任何新代号，用已有代号还能改掉名称。不想开放，就不要把它列进 `allowedOps`。

**`band` 和 `fuzzy` 真的看不到数字吗？**
画面、`getPublicSummary()` 和 `applyOps()` 的结果都不含精确值。`getSnapshot()` 有，不要拿给玩家或 AI 看。`fuzzRadius` 设得太小，范围会窄到猜得出来。
