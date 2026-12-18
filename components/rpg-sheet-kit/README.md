# RPG inventory, relations and quest sheet

This component (`community/rpg-sheet-kit`) gives text-adventure, TRPG, and hybrid cards a ready-to-use character sheet: an item bag with stacking, consumables, and equipment bonuses; multi-axis character relationship meters that support non-spoiler bands and fuzzy ranges; and a quest ledger with step checklists, countdowns, and a horizontal day-track timeline.

Tapping an item or quest fills an editable action draft into the player's chat input (`sdk.input`) without sending a message automatically. When the AI says you picked up a knife or gained trust, `buildSheetToolSchema` and `sheet.applyOps` let the model propose structured changes while code validates every rule (missing items cannot be consumed, stats clamp to bounds, unknown IDs are rejected). The pure-data core has zero DOM or third-party dependencies, makes zero AI calls, and follows the host chat theme in light and dark modes across five languages.

**When to use it**: Choose this for text-adventure, mystery, palace-intrigue, or TRPG cards where tracking inventory, equipment bonuses, relationships, or timed objectives in plain chat bubbles becomes error-prone. Cross-rewind and fork chat synchronization belongs to `community/chat-state-sync`; this kit stops at `applyOps` and `buildSheetToolSchema`. If your card has no items, relationships, or quests to track, skip it.

![Character stats, inventory gear, and three-tab ledger panel from community/rpg-sheet-kit.](media/preview.webp)

*Character stats, inventory gear, and three-tab ledger panel from `community/rpg-sheet-kit`.*

## Install

```sh
hearthroom component add community/rpg-sheet-kit --dir my-card
hearthroom media manifest my-card
```

After updating the manifest, give `dist/index.mjs` a short key (for example `rpg-sheet-kit`).

## Minimal example

```js
const { createRpgSheet, createRpgSheetPanel } = await import(url('rpg-sheet-kit'));

const sheet = createRpgSheet({
  stats: [
    { id: 'hp', label: 'HP', value: 18, min: 0, max: 20, tone: 'positive' },
    { id: 'san', label: 'Sanity', value: 64, min: 0, max: 99, tone: 'warn' },
  ],
  inventory: {
    items: [
      { id: 'copper-key', name: 'Copper Key', qty: 1, category: 'Key', actionDraft: 'I try the {name} on the cellar lock.' },
      { id: 'tonic', name: 'Calming Tonic', qty: 2, category: 'Consumable', consumable: true, actionDraft: 'I drink a {name}.' },
      { id: 'coat', name: 'Heavy Coat', qty: 1, category: 'Gear', slot: 'armor', modifiers: { def: 2 } },
    ],
  },
  relations: {
    axes: [
      {
        id: 'trust',
        label: 'Trust',
        min: 0,
        max: 100,
        display: 'band',
        bands: [
          { min: 0, max: 39, label: 'Wary', tone: 'danger' },
          { min: 40, max: 69, label: 'Cautious', tone: 'mid' },
          { min: 70, max: 100, label: 'Trusted', tone: 'high' },
        ],
      },
      { id: 'favor', label: 'Estimated Favor', min: 0, max: 100, display: 'fuzzy', fuzzRadius: 10 },
    ],
    characters: [
      { id: 'lin', name: 'Shopkeeper Lin', role: 'Antique dealer', values: { trust: 58, favor: 63 } },
    ],
    meters: [
      {
        id: 'tension',
        title: 'District Balance',
        segments: [
          { label: 'Calm', value: 45, tone: 'positive' },
          { label: 'Rumors', value: 35, tone: 'warn' },
          { label: 'Panic', value: 20, tone: 'danger' },
        ],
      },
    ],
  },
  quests: {
    timeline: {
      title: 'Investigation Schedule',
      currentIndex: 1,
      nodes: [{ label: 'Arrival' }, { label: 'Clues' }, { label: 'Confront' }, { label: 'Dawn' }],
    },
    quests: [
      {
        id: 'cellar',
        title: 'Inspect the cellar',
        priority: 'main',
        steps: [
          { id: 's1', label: 'Find the copper key', status: 'past' },
          { id: 's2', label: 'Unlock the cellar door', status: 'now' },
        ],
        countdown: { remaining: 3, total: 5, unit: 'turns', onExpire: 'fail' },
      },
    ],
  },
}, { locale: sdk?.user?.get?.()?.locale });

const panel = createRpgSheetPanel({
  container: sheetHost,
  sheet,
  sdk,
  slotLabels: { armor: 'Armor', weapon: 'Weapon' },
});
```

### Updating the sheet from AI replies

At authoring/build time, export `buildSheetToolSchema(sheet)` as static JSON into `card.json` `tools[]` (default name `update_rpg_sheet`). At runtime, guard `msg.role === 'ai'`, deduplicate replayed `message:done` events by `msg.serverId ?? msg.id`, and pass `toolCall.args.ops` (or a `parseSheetOpsBlock` fallback) into `sheet.applyOps`:

```js
const { buildSheetToolSchema, parseSheetOpsBlock } = await import(url('rpg-sheet-kit'));

// Authoring/build step: copy toolDecl into card.json -> tools[]
const toolDecl = buildSheetToolSchema(sheet, { maxOps: 16 });
const TOOL_NAME = 'update_rpg_sheet';

// 1) Chat card runtime: guard AI role and deduplicate replayed replies
const appliedTurns = new Set();
sdk.on('message:done', (msg) => {
  if (msg?.role && msg.role !== 'ai') return;
  const turnKey = msg?.serverId ?? msg?.id;
  if (turnKey && appliedTurns.has(turnKey)) return;
  let ops = null;
  if (msg?.toolCall?.name === TOOL_NAME && msg.toolCall.valid) {
    ops = msg.toolCall.args?.ops;
  } else if (typeof msg?.content === 'string') {
    const parsed = parseSheetOpsBlock(msg.content); // ```rpg-ops { "ops": [...] } ```
    if (parsed.ok) ops = parsed.ops;
  }
  if (!ops) return;
  if (turnKey) appliedTurns.add(turnKey);
  const { applied, rejected } = sheet.applyOps(ops, { maxStatDelta: 20, maxRelationDelta: 15 });
  // Valid ops apply (clamped); missing items or unknown IDs land in `rejected`.
});

// 2) Full-page official/game-core: inside commands[TOOL_NAME].apply(draft, args)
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

// 3) Rewind/fork/regenerate sync with community/chat-state-sync (shared op names):
// const adapter = createRpgSheetAdapter(sheet, { field: 'sheet' });
// sync.applyOps(ops, { idempotencyKey: String(turnKey) });
```

## API

### Pure-data core (zero DOM dependencies)

| Export | Purpose |
|---|---|
| `createRpgSheet(initial?, options?)` | Unified store combining `stats`, `inventory`, `relations`, and `quests`. Exposes `applyOps(ops, opts?)`, `getSnapshot()` / `loadSnapshot(snap)`, `getPublicSummary()`, `setStat()` / `adjustStat()`, and `onChange(fn)`. |
| `applySheetOps(sheet, ops, options?)` | Validates and applies AI-proposed ops (`item.add`/`remove`/`consume`/`setQty`/`equip`/`unequip`, `stat.adjust`/`set`, `relation.adjust`/`set`, `quest.add`/`advance`/`complete`/`fail`/`tick`, `timeline.advance`), aligned 1:1 with `community/chat-state-sync`, returning `{ ok, applied, rejected, publicSummary }`. |
| `buildSheetToolSchema(sheet, options?)` | Builds a Hearthroom card tool declaration (`{ name, description, schema }`) from the sheet's public IDs without leaking hidden `band`/`fuzzy` values. |
| `parseSheetOpsBlock(text, tag?)` | Extracts a fenced ```` ```rpg-ops ```` JSON ops block for models running without forced tool calls, returning `{ ok, ops, cleanText }`. |
| `createInventory(initial?, options?)` | Item stacking, slot limits, `add`, `remove`, `consume`, `setQty`, `equip`, `unequip`, `isEquipped`, `getEquipped`, `getModifiers`, `formatActionDraft`, `get`, `list`, `count`, `totalQty`, `toJSON` / `fromJSON`, `onChange`. |
| `createRelations(initial?, options?)` | Multi-character multi-axis relations: `defineAxis`, `setCharacter`, `removeCharacter`, `setValue`, `adjust` (returns `crossedBand`), `getExactValue`, `getPublicView`, `listPublicViews`, `setMeters` / `getMeters`, `toJSON` / `toPublicJSON` / `fromJSON`, `onChange`. |
| `createQuestLedger(initial?, options?)` | Quest tracking and timelines: `addQuest`, `updateQuest`, `removeQuest`, `advanceStep`, `setStepStatus`, `completeQuest`, `failQuest`, `tickCountdown`, `formatActionDraft`, `setTimeline`, `advanceTimeline`, `getTimeline`, `getQuest`, `listQuests`, `toJSON` / `fromJSON`, `onChange`. |
| `normalizeSegments(segments)`, `SHEET_OPS` | Normalizes weighted segments to 100% for multi-segment bars; lists all supported op names. |
| `fillInputDraft(sdk, text, options?)` | Inserts a draft into `sdk.input` (`set` / `append` / `insert`) and focuses it without calling `sdk.message.send()`. Catches IME composition (`INVALID_ARGS`) safely. |

### UI panel and standalone widgets

| Export | Purpose |
|---|---|
| `createRpgSheetPanel(options)` | Renders the tabbed sheet (Inventory, Relations, Quests), stats bar, filters, `slotLabels`, draft actions, and empty states. Returns `{ root, render, setTab, getTab, setFeedback, destroy }`. |
| `renderCrossingMeter(doc, meter)` | Renders a standalone multi-segment horizontal proportion bar. |
| `renderTimelineTrack(doc, timeline)` | Renders a standalone `past` / `now` / `future` horizontal schedule track. |
| `SHEET_CSS_VARS`, `SHEET_TEXT`, `sheetLocale`, `formatCopy` | Theme variable names and five-language text helpers. |

### Customizing styles

Override any `--hr-sheet-*` variable on the card root or an ancestor. Unset variables follow `--chat-*` automatically in both light and dark themes.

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

## FAQ

**Why does tapping an item only fill the input box instead of sending immediately?**
Players often want to add context or edit their phrasing before spending a turn. Filling `sdk.input` and focusing it gives immediate convenience without surprising sends.

**How do `band` and `fuzzy` modes prevent players from peeking at exact numbers?**
In `band` mode, only the stage label and step count enter the DOM, `getPublicSummary()`, and `applyOps()` results. In `fuzzy` mode, nearby scores inside the same bucket share the exact same range, midpoint band label, tone, and bar position, so inspecting the page cannot reveal the hidden integer.

**How does this divide work with `community/chat-state-sync`?**
`rpg-sheet-kit` validates and applies proposed updates (`buildSheetToolSchema`, `sheet.applyOps`) and provides `getSnapshot()` / `loadSnapshot()`. Persisting snapshots per message and restoring them across chat rewind or fork belongs to `community/chat-state-sync`.
