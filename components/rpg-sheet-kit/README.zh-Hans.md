# RPG 背包、关系与任务账本

这个组件（`community/rpg-sheet-kit`）给文字冒险、跑团与混合游戏卡备齐一整套角色账本：支持数量叠加、消耗与装备加成的背包；支持精确值、隐藏区间与模糊估计的多角色多维关系仪表；以及带步骤清单、倒数期限与横向日程时间轴的任务账本。

点一下背包里的道具或进行中的任务，会把可编辑的行动草稿填入对话输入框（`sdk.input`）并自动聚焦，不会替玩家自动发送消息。当剧情里 AI 说捡到道具或好感变动时，可通过 `buildSheetToolSchema` 与 `sheet.applyOps` 让模型提议变更、再由代码校验记账：没有的道具不能消耗、数值自动夹限、未知 ID 一律拦截。纯数据核心零 DOM 与第三方依赖、不调用 AI，界面内置五种语言并跟随对话页深浅色主题。

**什么时候用**：适合文字冒险、悬疑调查、宫廷养成或跑团卡用来管理道具、装备加减成、人物好感与限时任务，避免只靠聊天气泡记账出错。跨对话回溯与分支的快照同步交给 `community/chat-state-sync`，本组件以 `applyOps` 与 `buildSheetToolSchema` 为界；如果卡片没有道具、关系或任务状态要追踪，就不需要装。

![使用 community/rpg-sheet-kit 呈现的角色数值、背包装备与三页签账本面板](media/preview.webp)

*使用 `community/rpg-sheet-kit` 呈现的角色数值、背包装备与三页签账本面板*

## 安装

```sh
hearthroom component add community/rpg-sheet-kit --dir my-card
hearthroom media manifest my-card
```

跑完第二行后，在素材清单里给 `dist/index.mjs` 取个短键名（例如 `rpg-sheet-kit`）。

## 最小示例

```js
const { createRpgSheet, createRpgSheetPanel } = await import(url('rpg-sheet-kit'));

const sheet = createRpgSheet({
  stats: [
    { id: 'hp', label: '体力', value: 18, min: 0, max: 20, tone: 'positive' },
    { id: 'san', label: '理智', value: 64, min: 0, max: 99, tone: 'warn' },
  ],
  inventory: {
    items: [
      { id: 'copper-key', name: '铜钥匙', qty: 1, category: '线索', actionDraft: '我拿出{name}试探地下室门锁。' },
      { id: 'tonic', name: '镇静剂', qty: 2, category: '消耗品', consumable: true, actionDraft: '我服下一瓶{name}稳住心神。' },
      { id: 'coat', name: '长大衣', qty: 1, category: '装备', slot: 'armor', modifiers: { def: 2 } },
    ],
  },
  relations: {
    axes: [
      {
        id: 'trust',
        label: '信任',
        min: 0,
        max: 100,
        display: 'band',
        bands: [
          { min: 0, max: 39, label: '戒备', tone: 'danger' },
          { min: 40, max: 69, label: '观望', tone: 'mid' },
          { min: 70, max: 100, label: '交心', tone: 'high' },
        ],
      },
      { id: 'favor', label: '揣测好感', min: 0, max: 100, display: 'fuzzy', fuzzRadius: 10 },
    ],
    characters: [
      { id: 'lin', name: '林掌柜', role: '古董店老板', values: { trust: 58, favor: 63 } },
    ],
    meters: [
      {
        id: 'tension',
        title: '局势张力',
        segments: [
          { label: '安全', value: 45, tone: 'positive' },
          { label: '疑云', value: 35, tone: 'warn' },
          { label: '异变', value: 20, tone: 'danger' },
        ],
      },
    ],
  },
  quests: {
    timeline: {
      title: '雨夜调查日程',
      currentIndex: 1,
      nodes: [{ label: '入店' }, { label: '搜证' }, { label: '对质' }, { label: '破晓' }],
    },
    quests: [
      {
        id: 'cellar',
        title: '查明古董店地下室',
        priority: 'main',
        steps: [
          { id: 's1', label: '取得铜钥匙', status: 'past' },
          { id: 's2', label: '打开地下室门锁', status: 'now' },
        ],
        countdown: { remaining: 3, total: 5, unit: '回合', onExpire: 'fail' },
      },
    ],
  },
}, { locale: sdk?.user?.get?.()?.locale });

const panel = createRpgSheetPanel({
  container: sheetHost,
  sheet,
  sdk,
  slotLabels: { armor: '防具', weapon: '武器' },
});
```

### 从 AI 回复更新账本

写卡／构建时把 `buildSheetToolSchema(sheet)` 产出的静态工具定义写进 `card.json` 的 `tools[]`（默认工具名 `update_rpg_sheet`）。运行期只处理 AI 消息并以 `msg.serverId ?? msg.id` 去重防重播重复套用，把 `toolCall.args.ops`（或无工具模型降级的 `parseSheetOpsBlock` 结果）交给 `sheet.applyOps` 校验后再写入账本：

```js
const { buildSheetToolSchema, parseSheetOpsBlock } = await import(url('rpg-sheet-kit'));

// 写卡／构建阶段：把 toolDecl 写成静态 JSON 放进 card.json -> tools[]
const toolDecl = buildSheetToolSchema(sheet, { maxOps: 16 });
const TOOL_NAME = 'update_rpg_sheet';

// 1) 对话卡运行期：检查 AI 身份并去重重播的 message:done
const appliedTurns = new Set();
sdk.on('message:done', (msg) => {
  if (msg?.role && msg.role !== 'ai') return;
  const turnKey = msg?.serverId ?? msg?.id;
  if (turnKey && appliedTurns.has(turnKey)) return;
  let ops = null;
  if (msg?.toolCall?.name === TOOL_NAME && msg.toolCall.valid) {
    ops = msg.toolCall.args?.ops;
  } else if (typeof msg?.content === 'string') {
    const parsed = parseSheetOpsBlock(msg.content); // 解析 ```rpg-ops { "ops": [...] } ```
    if (parsed.ok) ops = parsed.ops;
  }
  if (!ops) return;
  if (turnKey) appliedTurns.add(turnKey);
  const { applied, rejected } = sheet.applyOps(ops, { maxStatDelta: 20, maxRelationDelta: 15 });
  // 合法变更进 applied（自动夹限），幻觉消耗或未知 ID 全部拦在 rejected。
});

// 2) 全页游戏 official/game-core：在 commands[TOOL_NAME].apply(draft, args) 里
// commands: {
//   [TOOL_NAME]: {
//     apply(draft, args) {
//       const s = createRpgSheet(draft.sheet);
//       const res = s.applyOps(args?.ops, { maxStatDelta: 20, maxRelationDelta: 15 });
//       draft.sheet = s.getSnapshot();
//       return [{ type: 'sheet:updated', applied: res.applied.length, rejected: res.rejected.length }];
//     },
//   },
// }

// 3) 跨回溯／分支同步：与 community/chat-state-sync（B1）共用同一套 op 名称
// const adapter = createRpgSheetAdapter(sheet, { field: 'sheet' });
// sync.applyOps(ops, { idempotencyKey: String(turnKey) });
```

## API

### 纯数据核心（零 DOM 依赖）

| 导出 | 说明 |
|---|---|
| `createRpgSheet(initial?, options?)` | 整合 `stats`、`inventory`、`relations` 与 `quests` 的角色表核心；提供 `applyOps(ops, opts?)`、`getSnapshot()`／`loadSnapshot(snap)`、`getPublicSummary()`、`setStat()`／`adjustStat()` 与 `onChange(fn)`。 |
| `applySheetOps(sheet, ops, options?)` | 校验并批量套用 AI 提议的账本变更（`item.add`/`remove`/`consume`/`setQty`/`equip`/`unequip`、`stat.adjust`/`set`、`relation.adjust`/`set`、`quest.add`/`advance`/`complete`/`fail`/`tick`、`timeline.advance`），与 `community/chat-state-sync` 完全对齐，返回 `{ ok, applied, rejected, publicSummary }`。 |
| `buildSheetToolSchema(sheet, options?)` | 依账本当前公开 ID 产出 Hearthroom 卡片工具定义（`{ name, description, schema }`），绝不外泄 `band`／`fuzzy` 隐藏数值。 |
| `parseSheetOpsBlock(text, tag?)` | 给不支持强制工具的模型降级使用：从回复正文抽出 ```` ```rpg-ops ```` 状态块并返回 `{ ok, ops, cleanText }`。 |
| `createInventory(initial?, options?)` | 背包与装备管理：`add`、`remove`、`consume`、`setQty`、`equip`、`unequip`、`isEquipped`、`getEquipped`、`getModifiers`、`formatActionDraft`、`get`、`list`、`count`、`totalQty`、`toJSON`／`fromJSON`、`onChange`。 |
| `createRelations(initial?, options?)` | 多角色多维关系：`defineAxis`、`setCharacter`、`removeCharacter`、`setValue`、`adjust`（含 `crossedBand` 跨区间通知）、`getExactValue`、`getPublicView`、`listPublicViews`、`setMeters`／`getMeters`、`toJSON`／`toPublicJSON`／`fromJSON`、`onChange`。 |
| `createQuestLedger(initial?, options?)` | 任务与倒数时间轴：`addQuest`、`updateQuest`、`removeQuest`、`advanceStep`、`setStepStatus`、`completeQuest`、`failQuest`、`tickCountdown`、`formatActionDraft`、`setTimeline`、`advanceTimeline`、`getTimeline`、`getQuest`、`listQuests`、`toJSON`／`fromJSON`、`onChange`。 |
| `normalizeSegments(segments)`、`SHEET_OPS` | 将多段阵营或张力数值归一化为总和 100% 的比例段；列出所有支持的 op 名称。 |
| `fillInputDraft(sdk, text, options?)` | 通过 `sdk.input`（支持 `set`／`append`／`insert`）填入草稿并聚焦，绝不自动发送消息；遇到输入法组字中会安全回报而不报错。 |

### 界面面板与独立组件

| 导出 | 说明 |
|---|---|
| `createRpgSheetPanel(options)` | 建立含背包、关系、任务三页签与数值列的响应式面板（支持 `slotLabels` 槽位译名）；返回 `{ root, render, setTab, getTab, setFeedback, destroy }`。 |
| `renderCrossingMeter(doc, meter)` | 单独渲染多段横向分区比例条。 |
| `renderTimelineTrack(doc, timeline)` | 单独渲染 `past`／`now`／`future` 日程时间轴。 |
| `SHEET_CSS_VARS`、`SHEET_TEXT`、`sheetLocale`、`formatCopy` | 主题变量清单与五语文本工具。 |

### 自定义外观变量

在卡片根元素或任一父元素设置 `--hr-sheet-*` 即可换色；未设置的变量会自动跟随对话页 `--chat-*` 深浅色主题。

```css
.my-sheet {
  --hr-sheet-bg: #121722;
  --hr-sheet-surface: #1b2232;
  --hr-sheet-fg: #f3f0e6;
  --hr-sheet-muted: #98a4bc;
  --hr-sheet-border: #2c3852;
  --hr-sheet-accent: #f0a848;
  --hr-sheet-positive: #34b37e;
  --hr-sheet-warn: #e5a03b;
  --hr-sheet-danger: #e5484d;
  --hr-sheet-radius: 10px;
}
```

## 常见问题

**为什么点背包里的道具只会填入输入框，不直接发送？**
玩家常会在动作后补一句台词或微调做法；先填进输入框并聚焦，既省打字又不会误触发送。

**`band` 和 `fuzzy` 模式怎么确保不剧透真实数值？**
`band` 模式只在画面、`getPublicSummary()` 与 `applyOps()` 返回值输出区间名称与阶段格点；`fuzzy` 模式把同一个量化桶里的相邻分数对应到完全相同的估计范围、区间标签、色调与光带位置，查看画面也不会反推出精确整数。

**这个组件和 `community/chat-state-sync` 怎么分工？**
本组件负责账本本身与 AI 变更校验（`buildSheetToolSchema`、`sheet.applyOps`、`getSnapshot`／`loadSnapshot`）；把快照按消息轮次保存并在对话回溯或分支时自动还原，则交给 `community/chat-state-sync`。
