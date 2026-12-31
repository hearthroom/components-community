# RPG inventory, relations and quest sheet

Use `community/rpg-sheet-kit` when a text-adventure, TRPG, or hybrid card needs a deterministic item bag (stacking, consumables, equipment slots and stat bonuses, click-to-draft into `sdk.input`), multi-axis character relationship meters (exact, non-spoiler `band`, or quantized `fuzzy` ranges, plus `crossing-meter` faction bars), a quest ledger with step checklists, countdown ticks, and a `day-track` timeline, and a validated **model-proposes, code-books** update bridge (`sheet.applyOps` + `buildSheetToolSchema` + `parseSheetOpsBlock`). Pure data core has zero DOM or third-party dependencies and makes zero AI calls.

## Minimal working example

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
      { id: 'coat', name: '長大衣', qty: 1, category: '裝備', slot: 'armor', modifiers: { def: 2, sanMax: 5 } },
    ],
  },
  relations: {
    axes: [
      { id: 'trust', label: '信任', min: 0, max: 100, display: 'band',
        bands: [{ min: 0, max: 39, label: '戒備', tone: 'danger' }, { min: 40, max: 69, label: '觀望', tone: 'mid' }, { min: 70, max: 100, label: '交心', tone: 'high' }] },
      { id: 'favor', label: '揣測好感', min: 0, max: 100, display: 'fuzzy', fuzzRadius: 10 },
    ],
    characters: [
      { id: 'boss', name: '林掌櫃', role: '古董店老闆', values: { trust: 58, favor: 63 } },
    ],
    meters: [
      { id: 'tension', title: '局勢張力', segments: [{ label: '安全', value: 45, tone: 'positive' }, { label: '疑雲', value: 35, tone: 'warn' }, { label: '異變', value: 20, tone: 'danger' }] },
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
        steps: [{ id: 's1', label: '取得銅鑰匙', status: 'past' }, { id: 's2', label: '打開地下室門鎖', status: 'now' }],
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

## Letting AI update the sheet (model proposes, code books)

At authoring/build time, export the static tool JSON returned by `buildSheetToolSchema(sheet)` into `card.json` `tools[]` (default name: `'update_rpg_sheet'`; never leaks `band`/`fuzzy` numbers). At runtime, guard AI role and replay deduplication, then validate every model proposal through `sheet.applyOps(ops)` (or pass the same op names directly into `community/chat-state-sync` via `createRpgSheetAdapter(sheet)`):

```js
const { buildSheetToolSchema, parseSheetOpsBlock } = await import(url('rpg-sheet-kit'));

// Authoring/build step: write toolDecl as static JSON into card.json -> tools[]
const toolDecl = buildSheetToolSchema(sheet, { maxOps: 16 });
const TOOL_NAME = 'update_rpg_sheet';

// 1) Chat card runtime: guard role === 'ai' and deduplicate replayed message:done events
const appliedTurns = new Set();
sdk.on('message:done', (msg) => {
  if (msg?.role && msg.role !== 'ai') return;
  const turnKey = msg?.serverId ?? msg?.id;
  if (turnKey && appliedTurns.has(turnKey)) return;
  let ops = null;
  if (msg?.toolCall?.name === TOOL_NAME && msg.toolCall.valid) {
    ops = msg.toolCall.args?.ops;
  } else if (typeof msg?.content === 'string') {
    const fallback = parseSheetOpsBlock(msg.content); // ```rpg-ops { "ops": [...] } ```
    if (fallback.ok) ops = fallback.ops;
  }
  if (!ops) return;
  if (turnKey) appliedTurns.add(turnKey);
  const result = sheet.applyOps(ops, { maxStatDelta: 20, maxRelationDelta: 15 });
  // result.applied: verified mutations booked; result.rejected: blocked hallucinations
});

// 2) Full-page official/game-core: apply inside commands[TOOL_NAME].apply(draft, args)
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

// 3) Rewind/fork/regenerate sync with community/chat-state-sync (B1):
// const adapter = createRpgSheetAdapter(sheet, { field: 'sheet' });
// const sync = createChatStateSync({ sdk, adapter, schema: { sheet: { owner: 'code', initial: () => sheet.getSnapshot() } } });
// sync.applyOps(ops, { idempotencyKey: String(turnKey) }); // 1:1 shared op names (SHEET_OPS)
```

## Key rules and recipes

- **Tapping an item or quest only fills `sdk.input` (never auto-sends)**: `createRpgSheetPanel` calls `fillInputDraft(sdk, draft)` which uses `sdk.input.set` + `sdk.input.focus` and gracefully handles IME composition (`INVALID_ARGS`) or missing `sdk.input`. Do not call `sdk.message.send()` inside an item tap unless the player taps an explicit send control.
- **Spoiler-safe relationships (`band` / `fuzzy`)**:
  - `display: 'band'` renders discrete stage steps and `bandLabel` only; exact numbers never enter the DOM, `getPublicSummary()`, `buildSheetToolSchema()`, or `applyOps()` results.
  - `display: 'fuzzy'` quantizes exact values into coarse buckets (including `bandLabel` and `tone` derived from the bucket midpoint) so players cannot reverse-engineer exact scores.
  - Game logic reads exact numbers with `sheet.relations.getExactValue(charId, axisId)`.
- **Boundary with `community/chat-state-sync` (B1)**: `rpg-sheet-kit` owns in-memory sheet validation (`applyOps`, `buildSheetToolSchema`, `getSnapshot`/`loadSnapshot`). Multi-turn chat rewind/fork synchronization belongs to `community/chat-state-sync`.
- **Headless usage (no DOM)**: import `createInventory`, `createSlotBag`, `createRelations`, `createQuestLedger`, `createRpgSheet`, `applySheetOps`, `buildSheetToolSchema`, `parseSheetOpsBlock`, `normalizeSegments`, or `fillInputDraft` directly in Node or rule engines.
- **Fixed-slot bag with overflow stacking (`createSlotBag`)**:
  - Use `createSlotBag({ size, defaultMaxStack, stackLimits, slots?, onOverflow? }, initial?)` when the same item may span multiple fixed slots instead of failing on `stack_full` (leaves `createInventory` and `createRpgSheet` unchanged).
  - `add(itemId, qty = 1, { partial? })` fills half-full stacks before empty slots; atomic by default (`bag_full` leaves state unchanged), or fills remaining capacity and returns `{ ok: true, partial: true, added, overflow, touchedSlots }` when `partial: true`.
  - Slot ops: `swap(from, to)`, `merge(from, to)`, `swapOrMerge(from, to)`, `takeAt(index, qty = 1)`, `discardAt(index, qty?)`, `remove(itemId, qty = 1)` (drains tail stacks first), `clear()`.
  - Lossless save/load: `fromJSON(snapshot)` validates before mutating—corrupted saves return `{ ok: false, reason: 'invalid_snapshot', errors, overflow: [], snapshot }` without clearing existing items; valid saves reflow excess stacks into free slots when `size` or stack limits shrink and return `{ ok: true, repacked, overflow, snapshot }` with any remaining items that could not fit. Constructor `initial`/`options.slots` throws `TypeError` on corrupted data, calls `onOverflow(items)` on overflow, or throws `RangeError` (with `err.overflow`) if `onOverflow` is omitted.
  - Queries & snapshots: `size`, `getSlot(i)`, `getSlots()`, `totalOf(id)`, `usedSlots()`, `emptySlots()`, `isFull()`, `maxStackOf(id)`, `freeSpaceFor(id)`, `canAdd(id, qty)`, `toJSON()`, `fromJSON(snapshot)`, `onChange(fn)`.
- **Theming**: set `--hr-sheet-bg`, `--hr-sheet-surface`, `--hr-sheet-fg`, `--hr-sheet-muted`, `--hr-sheet-border`, `--hr-sheet-accent`, `--hr-sheet-positive`, `--hr-sheet-warn`, `--hr-sheet-danger`, `--hr-sheet-font`, or `--hr-sheet-radius` on any ancestor. Unset variables follow the host `--chat-*` light/dark theme automatically inside `@layer hr-comp`.
- **Cleanup**: call `panel.destroy()` when unmounting or switching conversations.
- **Local preview**: run `hearthroom game preview <card-dir>` to render the card locally with a synthetic SDK (zero credits), capture phone (`390x844`) and desktop (`1440x900`) screenshots, and report console errors (add `--theme both` for dark and light shots or `--serve` for an interactive URL).
