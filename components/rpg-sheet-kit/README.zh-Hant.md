# RPG 背包、關係與任務帳本

這個組件（`community/rpg-sheet-kit`）幫文字冒險、跑團與混合遊戲卡備齊一整套角色帳本：支援數量疊加、消耗與裝備加成的背包；支援精確值、隱藏區間與模糊估計的多角色多維關係儀表；以及帶步驟清單、倒數期限與橫向日程時間軸的任務帳本。

點一下背包裡的道具或進行中的任務，會把可編輯的行動草稿填入對話輸入框（`sdk.input`）並自動聚焦，不會替玩家自動送出訊息。當劇情裡 AI 說撿到道具或好感變動時，可透過 `buildSheetToolSchema` 與 `sheet.applyOps` 讓模型提議變更、再由程式驗證記帳：沒有的道具不能消耗、數值自動夾限、未知 ID 一律擋下。純資料核心零 DOM 與第三方依賴、不呼叫 AI，介面內建五種語言並跟隨對話頁深淺色主題。

**什麼時候用**：適合文字冒險、懸疑調查、宮廷養成或跑團卡用來管理道具、裝備加減成、人物好感與限時任務，避免光靠聊天氣泡記帳出錯。跨對話回溯與分支的快照同步交給 `community/chat-state-sync`，本組件以 `applyOps` 與 `buildSheetToolSchema` 為界；如果卡片沒有道具、關係或任務狀態要追蹤，就不需要裝。

![使用 community/rpg-sheet-kit 呈現的角色數值、背包裝備與三頁籤帳本面板](media/preview.webp)

*使用 `community/rpg-sheet-kit` 呈現的角色數值、背包裝備與三頁籤帳本面板*

## 安裝

```sh
hearthroom component add community/rpg-sheet-kit --dir my-card
hearthroom media manifest my-card
```

跑完第二行後，在素材清單裡幫 `dist/index.mjs` 取個短鍵名（例如 `rpg-sheet-kit`）。

## 最小範例

```js
const { createRpgSheet, createRpgSheetPanel } = await import(url('rpg-sheet-kit'));

const sheet = createRpgSheet({
  stats: [
    { id: 'hp', label: '體力', value: 18, min: 0, max: 20, tone: 'positive' },
    { id: 'san', label: '理智', value: 64, min: 0, max: 99, tone: 'warn' },
  ],
  inventory: {
    items: [
      { id: 'copper-key', name: '銅鑰匙', qty: 1, category: '線索', actionDraft: '我拿出{name}試探地下室門鎖。' },
      { id: 'tonic', name: '鎮靜劑', qty: 2, category: '消耗品', consumable: true, actionDraft: '我服下一瓶{name}穩住心神。' },
      { id: 'coat', name: '長大衣', qty: 1, category: '裝備', slot: 'armor', modifiers: { def: 2 } },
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
          { min: 0, max: 39, label: '戒備', tone: 'danger' },
          { min: 40, max: 69, label: '觀望', tone: 'mid' },
          { min: 70, max: 100, label: '交心', tone: 'high' },
        ],
      },
      { id: 'favor', label: '揣測好感', min: 0, max: 100, display: 'fuzzy', fuzzRadius: 10 },
    ],
    characters: [
      { id: 'lin', name: '林掌櫃', role: '古董店老闆', values: { trust: 58, favor: 63 } },
    ],
    meters: [
      {
        id: 'tension',
        title: '局勢張力',
        segments: [
          { label: '安全', value: 45, tone: 'positive' },
          { label: '疑雲', value: 35, tone: 'warn' },
          { label: '異變', value: 20, tone: 'danger' },
        ],
      },
    ],
  },
  quests: {
    timeline: {
      title: '雨夜調查日程',
      currentIndex: 1,
      nodes: [{ label: '入店' }, { label: '搜證' }, { label: '對質' }, { label: '破曉' }],
    },
    quests: [
      {
        id: 'cellar',
        title: '查明古董店地下室',
        priority: 'main',
        steps: [
          { id: 's1', label: '取得銅鑰匙', status: 'past' },
          { id: 's2', label: '打開地下室門鎖', status: 'now' },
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

### 從 AI 回覆更新帳本

寫卡／建置時把 `buildSheetToolSchema(sheet)` 產出的靜態工具定義寫進 `card.json` 的 `tools[]`（預設工具名 `update_rpg_sheet`）。執行期只處理 AI 訊息並以 `msg.serverId ?? msg.id` 去重防重播重複套用，把 `toolCall.args.ops`（或無工具模型降級的 `parseSheetOpsBlock` 結果）交給 `sheet.applyOps` 驗證後才寫入帳本：

```js
const { buildSheetToolSchema, parseSheetOpsBlock } = await import(url('rpg-sheet-kit'));

// 寫卡／建置階段：把 toolDecl 寫成靜態 JSON 放進 card.json -> tools[]
const toolDecl = buildSheetToolSchema(sheet, { maxOps: 16 });
const TOOL_NAME = 'update_rpg_sheet';

// 1) 對話卡執行期：檢查 AI 身分並去重重播的 message:done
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
  // 合法變更進 applied（自動夾限），幻覺消耗或未知 ID 全部擋在 rejected。
});

// 2) 全頁遊戲 official/game-core：在 commands[TOOL_NAME].apply(draft, args) 裡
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

// 3) 跨回溯／分支同步：與 community/chat-state-sync（B1）共用同一套 op 名稱
// const adapter = createRpgSheetAdapter(sheet, { field: 'sheet' });
// sync.applyOps(ops, { idempotencyKey: String(turnKey) });
```

## API

### 純資料核心（零 DOM 依賴）

| 匯出 | 說明 |
|---|---|
| `createRpgSheet(initial?, options?)` | 整合 `stats`、`inventory`、`relations` 與 `quests` 的角色表核心；提供 `applyOps(ops, opts?)`、`getSnapshot()`／`loadSnapshot(snap)`、`getPublicSummary()`、`setStat()`／`adjustStat()` 與 `onChange(fn)`。 |
| `applySheetOps(sheet, ops, options?)` | 驗證並批次套用 AI 提議的帳本變更（`item.add`/`remove`/`consume`/`setQty`/`equip`/`unequip`、`stat.adjust`/`set`、`relation.adjust`/`set`、`quest.add`/`advance`/`complete`/`fail`/`tick`、`timeline.advance`），與 `community/chat-state-sync` 完全對齊，回傳 `{ ok, applied, rejected, publicSummary }`。 |
| `buildSheetToolSchema(sheet, options?)` | 依帳本目前公開 ID 產出 Hearthroom 卡片工具定義（`{ name, description, schema }`），絕不外洩 `band`／`fuzzy` 隱藏數值。 |
| `parseSheetOpsBlock(text, tag?)` | 給不支援強制工具的模型降級使用：從回覆正文抽出 ```` ```rpg-ops ```` 狀態塊並回傳 `{ ok, ops, cleanText }`。 |
| `createInventory(initial?, options?)` | 背包與裝備管理：`add`、`remove`、`consume`、`setQty`、`equip`、`unequip`、`isEquipped`、`getEquipped`、`getModifiers`、`formatActionDraft`、`get`、`list`、`count`、`totalQty`、`toJSON`／`fromJSON`、`onChange`。 |
| `createRelations(initial?, options?)` | 多角色多維關係：`defineAxis`、`setCharacter`、`removeCharacter`、`setValue`、`adjust`（含 `crossedBand` 跨區間通知）、`getExactValue`、`getPublicView`、`listPublicViews`、`setMeters`／`getMeters`、`toJSON`／`toPublicJSON`／`fromJSON`、`onChange`。 |
| `createQuestLedger(initial?, options?)` | 任務與倒數時間軸：`addQuest`、`updateQuest`、`removeQuest`、`advanceStep`、`setStepStatus`、`completeQuest`、`failQuest`、`tickCountdown`、`formatActionDraft`、`setTimeline`、`advanceTimeline`、`getTimeline`、`getQuest`、`listQuests`、`toJSON`／`fromJSON`、`onChange`。 |
| `normalizeSegments(segments)`、`SHEET_OPS` | 將多段陣營或張力數值正規化為總和 100% 的比例段；列出所有支援的 op 名稱。 |
| `fillInputDraft(sdk, text, options?)` | 透過 `sdk.input`（支援 `set`／`append`／`insert`）填入草稿並聚焦，絕不自動送出訊息；遇到輸入法組字中會安全回報而不報錯。 |

### 介面面板與獨立元件

| 匯出 | 說明 |
|---|---|
| `createRpgSheetPanel(options)` | 建立含背包、關係、任務三頁籤與數值列的響應式面板（支援 `slotLabels` 槽位譯名）；回傳 `{ root, render, setTab, getTab, setFeedback, destroy }`。 |
| `renderCrossingMeter(doc, meter)` | 單獨渲染多段橫向分區比例條。 |
| `renderTimelineTrack(doc, timeline)` | 單獨渲染 `past`／`now`／`future` 日程時間軸。 |
| `SHEET_CSS_VARS`、`SHEET_TEXT`、`sheetLocale`、`formatCopy` | 主題變數清單與五語文案工具。 |

### 自訂外觀變數

在卡片根元素或任一父元素設定 `--hr-sheet-*` 即可換色；未設定的變數會自動跟隨對話頁 `--chat-*` 深淺色主題。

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

## 常見問題

**為什麼點背包裡的道具只會填入輸入框，不直接送出？**
玩家常會在動作後補一句台詞或微調做法；先填進輸入框並聚焦，既省打字又不會誤觸送出。

**`band` 和 `fuzzy` 模式怎麼確保不劇透真實數值？**
`band` 模式只在畫面、`getPublicSummary()` 與 `applyOps()` 回傳值輸出區間名稱與階段格點；`fuzzy` 模式把同一個量化桶裡的相鄰分數對應到完全相同的估計範圍、區間標籤、色調與光帶位置，檢視畫面也不會反推出精確整數。

**這個組件和 `community/chat-state-sync` 怎麼分工？**
本組件負責帳本本身與 AI 變更驗證（`buildSheetToolSchema`、`sheet.applyOps`、`getSnapshot`／`loadSnapshot`）；把快照按訊息輪次保存並在對話回溯或分支時自動還原，則交給 `community/chat-state-sync`。
