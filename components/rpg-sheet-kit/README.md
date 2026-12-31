# Inventory, relations, quests

Adds a character panel to text adventure cards: stats, inventory and gear, relationships, quests and countdowns. When the player presses a button on an item, the matching action text goes into the chat input box, and the player decides whether to send it.

It can also check changes the AI proposes, such as picking up an item or gaining affection, and records only the reasonable ones. It does not save anything itself. After a reload, changes from the AI can be worked out again from the chat (see “Letting the AI update the panel”); everything else returns to its starting value. To keep progress, see the FAQ.

**When to use it**: Text adventure and tabletop-style cards that track items, stats, affection or quests. To make the panel follow rewinds and branches, pair it with `community/chat-state-sync`. A card with none of this to track does not need it.

![A character panel made with rpg-sheet-kit, showing stats, inventory, relationships and quests](media/cover.webp)

*A character panel made with rpg-sheet-kit, showing stats, inventory, relationships and quests*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/rpg-sheet-kit --dir my-game
hearthroom media manifest my-game
```

Then connect three files. You do this once per card, not once per component.

1. `rules.json`: if the card has none, use the whole file from the minimal example. If it has one, add the `game-launch` rule to `rules` and set `pageMode` to `sandbox`. If it was `classic`, check your existing styles afterwards.
2. `welcome.md`: add a line with `⟦hearthroom-game-launch⟧`. Players do not see it. Add it to each alternate opening too.
3. `assets/game/main.mjs`: your code, written like the minimal example. If the example also has files in `contexts/` or a tool for `card.json`, add those too.

When the files are in place, refresh the asset list and open the preview. Do this again whenever you add, change or remove a file under `assets/`:

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

The error `Cannot read properties of undefined (reading 'url')` means the asset list has not been refreshed. If the opening shows `⟦hearthroom-game-launch⟧`, first make sure `rules.json` has the `game-launch` rule, then refresh the asset list. Check an existing card with `hearthroom card check`; `game check` is only for cards made with `game init`.

New to the `hearthroom` command? See the [install guide](https://cli.hearthroom.club/guides/install/).

## Minimal example

These steps start from an empty folder and give you something running in the local preview. No credits are used.

**1. Create a card and install the component.**

```sh
hearthroom game init my-game --engine dom --language en
hearthroom component add community/rpg-sheet-kit --dir my-game
```

**2. Replace the whole of `my-game/rules.json`.** This rule starts your code and only needs to be written once.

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

**3. Create `my-game/assets/game/main.mjs` with this code.**

```js
export async function start({ sdk, use }) {
  const { createRpgSheet, createRpgSheetPanel } = await use('rpg-sheet-kit');
  const { locale } = sdk.user.get();

  const sheet = createRpgSheet({
    stats: [{ id: 'hp', label: 'HP', value: 18, max: 20 }],
    inventory: {
      items: [
        { id: 'key', name: 'Brass key', actionDraft: '{name} in hand, I try the cellar door.' },
        { id: 'tonic', name: 'Sedative', qty: 2, consumable: true, actionDraft: 'I drink a bottle of {name}.' },
      ],
    },
    quests: {
      quests: [{
        id: 'cellar',
        title: 'Investigate the cellar',
        steps: [{ id: 's1', label: 'Find the key', status: 'past' }, { id: 's2', label: 'Open the cellar door', status: 'now' }],
      }],
    },
  }, { locale });

  sdk.stage.open('content');
  createRpgSheetPanel({ container: sdk.stage.el(), sheet, sdk, locale });

  sheet.applyOps([{ op: 'stat.adjust', id: 'hp', delta: -3 }]);
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** The character panel shows HP at 15/20. The inventory holds the Brass key and two bottles of Sedative, and the Quests tab has one active quest. Press “Insert action” and the draft appears in the chat input box. The local preview has no real chat input box. Push the card to a private card of your own to see the draft.

## API

### `createRpgSheet(initial, { locale })`

Creates the character data. `initial` has four parts, all optional:

| Part | Contents |
|---|---|
| `stats` | A list of stats: `{ id, label, value, min, max, unit }`. Without `max` there is no upper limit. |
| `inventory` | `items` holds the items: `{ id, name, qty, category, slot, consumable, modifiers, description, actionDraft }`. `equipped` is the gear worn from the start, such as `{ armor: 'coat' }`. |
| `relations` | `axes` are the kinds of relationship, `characters` are the people and their values, and `meters` are proportion bars. |
| `quests` | `quests` are the quests and `timeline` is the schedule. |

The draft text `actionDraft` can use `{name}` and `{qty}`. The `display` setting of a relationship kind decides how much the player sees: `exact` shows the number, `band` shows only the stage name, and `fuzzy` shows only a rough range.

| Member | Description |
|---|---|
| `applyOps(ops, options?)` | Applies a batch of changes. Returns `{ ok, applied, rejected, publicSummary }`. Unreasonable changes go into `rejected` and the rest still apply. |
| `setStat(id, value)`, `adjustStat(id, delta)`, `getStats()`, `setStats(list)` | Read and write stats. |
| `inventory`, `relations`, `quests` | The operations for each of the three parts, listed below. |
| `getSnapshot()`, `loadSnapshot(data)` | Take out and restore all the data, for saving. |
| `getPublicSummary()` | A summary you can show the AI. It leaves out hidden exact values. |
| `onChange(fn)` | Called when the data changes. |

| Part | Common functions |
|---|---|
| `inventory` | `add`, `remove`, `consume`, `setQty`, `equip`, `unequip`, `getModifiers`, `list`, `get` |
| `relations` | `defineAxis`, `setCharacter`, `setValue`, `adjust`, `getPublicView`, `setMeters` |
| `quests` | `addQuest`, `updateQuest`, `advanceStep`, `completeQuest`, `failQuest`, `tickCountdown`, `setTimeline`, `advanceTimeline` |

Changes that `applyOps` understands:

| Kind | Names |
|---|---|
| Items | `item.add`, `item.remove`, `item.consume`, `item.setQty`, `item.equip`, `item.unequip` |
| Stats | `stat.adjust`, `stat.set` |
| Relationships | `relation.adjust`, `relation.set` |
| Quests | `quest.add`, `quest.advance`, `quest.complete`, `quest.fail`, `quest.tick`, `timeline.advance` |

Options of `applyOps`: `maxOps` (default 32), `maxStatDelta` and `maxRelationDelta` (the most a single change can move a value, unlimited by default), `allowedOps` (which kinds to accept) and `allowNewStats` (whether new stats can be added, off by default).

### `createRpgSheetPanel(options)`

| Option | Default | Description |
|---|---|---|
| `container`, `sheet` | Required | Where to put the panel and which data to use. |
| `sdk` | None | Needed to put drafts into the input box. |
| `locale`, `title`, `copy` | The player’s language | Interface language and text. |
| `tabs`, `initialTab` | Three tabs | Which tabs to show: `inventory`, `relations`, `quests`. |
| `allowUse`, `allowEquip` | `true` | Whether to show the “Use” and “Equip” buttons. |
| `draftMode` | `'set'` | `'set'` replaces what is in the input box, `'append'` adds to the end, `'insert'` inserts at the cursor. |
| `slotLabels` | `{}` | Names of the gear slots, such as `{ armor: 'Armor' }`. |
| `onDraft`, `onUseItem`, `onEquipChange`, `onTabChange` | None | Notifications after the player does something. |

Returns `root`, `render()`, `setTab()`, `getTab()`, `setFeedback()` and `destroy()`.

### Letting the AI update the panel

Four steps. The item and quest IDs are the ones in `main.mjs` above.

**1. Teach the AI the format.** Paste this at the end of `my-game/definition.md`:

````text
When the story changes a stat, an item or a quest, add this block at the end of your reply. Leave it out when nothing changes.

```rpg-ops
{ "ops": [
  { "op": "stat.adjust", "id": "hp", "delta": -2 },
  { "op": "item.add", "id": "lamp", "name": "Oil lamp" },
  { "op": "quest.advance", "id": "cellar" }
] }
```

IDs: hp is HP, key is the Brass key, tonic is the Sedative, cellar is the "Investigate the cellar" quest. Give a new item a new ID in English.
````

**2. The AI’s reply will look like this:**

````text
You push the door open. The stairs are thick with dust. A loose board scratches your hand, and an oil lamp hangs on the wall.

```rpg-ops
{ "ops": [
  { "op": "stat.adjust", "id": "hp", "delta": -2 },
  { "op": "item.add", "id": "lamp", "name": "Oil lamp" }
] }
```
````

**3. Apply it when the reply arrives.** In `main.mjs`, add `parseSheetOpsBlock` inside the braces on the first `const` line, then paste this after `createRpgSheetPanel(…)`:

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

The same reply can arrive more than once, so `applied` keeps it from being counted twice. When the page is opened again, the platform sends the old messages again in order, so the panel is rebuilt from the conversation. Amounts the player used up with “Use” are not kept. To keep them, see the FAQ.

**4. Hide the block.** Without this rule, players see the JSON in the reply. Add it to `rules` in `my-game/rules.json`:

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

To try it in the local preview, create `my-game/preview/game-replies.json` containing `{ "main": "…" }`, put the reply from step 2 inside the quotation marks (write line breaks as `\n` and double quotes as `\"`), then run `sdk.message.send('Open the door')` in the browser console. The local preview does not send old messages again, so the panel returns to its initial values when you reload.

You can also use a card tool, which makes the AI less likely to get the format wrong: build the definition with `buildSheetToolSchema(sheet, { maxOps: 16 })`, put it in `tools` in `card.json`, name it when you send a message with `sdk.message.send(text, { tool: 'update_rpg_sheet' })`, and read `message.toolCall.args.ops` from the result.

| Function | Description |
|---|---|
| `parseSheetOpsBlock(text, tag?)` | Reads the `rpg-ops` block and returns `{ ok, ops, cleanText, reason }`. `cleanText` is the text with the block removed. |
| `buildSheetToolSchema(sheet, { name, maxOps, allowedOps })` | Builds the definition of a card tool. It holds no item IDs, so to let the AI change existing items, give it `getPublicSummary()` as well. |

### `createSlotBag(options?, initial?)`

A pure-data, fixed-slot bag where the same item overflows into another slot once a stack reaches its limit. Existing `createInventory` and `createRpgSheet` behavior is unchanged.

```js
const { createSlotBag } = await use('rpg-sheet-kit');
const bag = createSlotBag({ size: 6, defaultMaxStack: 5, stackLimits: { arrow: 20 } });
bag.add('arrow', 25);       // slot 0: arrow x20, slot 1: arrow x5
bag.takeAt(0, 3);           // take 3 from slot 0, leaving 17
bag.swapOrMerge(1, 0);      // same item: slot 0 is x20 again, slot 1 is x2
bag.totalOf('arrow');       // 22
```

| Option | Default | Description |
|---|---|---|
| `size` | `8` | Fixed number of slots (positive integer). |
| `defaultMaxStack` | `99` | Default max stack size per slot (positive integer). |
| `stackLimits` | `{}` | Per-item stack limits, e.g. `{ arrow: 20, potion: 3 }`. |
| `slots` / `initial` | Empty | Optional initial slot array or snapshot `{ slots }` to restore. Reflows if limits shrank; throws `TypeError` if corrupted. |
| `onOverflow` | None | Callback `(items) => void` for constructor `initial`/`slots` leftovers that cannot fit. Without it, overflowing `initial` throws `RangeError` (`err.overflow`). |

| Member | Description |
|---|---|
| `add(itemId, qty?, { partial? })` | Fills half-full stacks first, then empty slots. Fails atomically with `bag_full` unless `{ partial: true }` is set. |
| `remove(itemId, qty?)` | Removes across slots (draining later stacks first), or fails atomically with `insufficient_qty`. |
| `takeAt(index, qty?)`, `discardAt(index, qty?)`, `clear()` | Takes or discards from a specific slot (`discardAt(index)` clears the whole slot), or clears the whole bag. |
| `swap(from, to)`, `merge(from, to)`, `swapOrMerge(from, to)` | Swaps two slots, merges matching stacks up to `maxStack`, or does whichever fits. If both slots hold the same item and the target is full, it returns `stack_full` and changes nothing. |
| `getSlot(i)`, `getSlots()`, `totalOf(id)`, `usedSlots()`, `emptySlots()`, `isFull()`, `maxStackOf(id)`, `freeSpaceFor(id)`, `canAdd(id, qty?)`, `size` | Inspect slot state and remaining capacity. |
| `toJSON()`, `fromJSON(snapshot)`, `onChange(fn)` | Save/restore JSON snapshots without losing items: `fromJSON` reflows excess into free slots and returns `{ ok: true, repacked, overflow, snapshot }`, or `{ ok: false, reason: 'invalid_snapshot', errors, overflow: [], snapshot }` while leaving existing slots untouched. |

Other exports: `applySheetOps`, `createInventory`, `createSlotBag`, `createRelations`, `createQuestLedger`, `fillInputDraft`, `renderCrossingMeter`, `renderTimelineTrack`, `normalizeSegments`, and the constants `SHEET_OPS`, `SHEET_CSS_VARS`, `SHEET_TEXT`. To change colors, set variables such as `--hr-sheet-accent` on an outer element. `SHEET_CSS_VARS` has the full list.

## Errors

A failed operation usually does not throw. It returns `{ ok: false, reason }`:

| `reason` | Cause and fix |
|---|---|
| `not_found` | There is no such item or quest, or no such stat when you call `adjustStat` directly. Check the ID. |
| `unknown_stat`, `unknown_character`, `unknown_axis` | `applyOps` cannot find the stat, character or relationship kind. Check the ID. |
| `insufficient_qty` | Not enough of the item. Nothing was taken. |
| `not_consumable`, `not_equippable` | The item has no `consumable` or `slot` setting. |
| `stack_full`, `bag_full` | Over the stack limit or the number of bag slots. |
| `invalid_slot`, `empty_slot`, `same_slot`, `different_item`, `invalid_snapshot` | `createSlotBag` slot index is out of range, empty, identical to target, holds a different item during `merge`, or `fromJSON` received a corrupted save (existing bag stays untouched). |
| `too_many_ops` | Too many changes at once. Raise `maxOps`. |

A `TypeError` is thrown for `createRpgSheetPanel needs a container`, `createRpgSheetPanel needs a sheet`, invalid `createSlotBag` `size`/`defaultMaxStack` or corrupted constructor `initial`, and a name that `buildSheetToolSchema` does not allow (overflowing constructor `initial` without `onOverflow` throws `RangeError` with `err.overflow`). Entries in `createInventory` starting data with no `id` or a wrong quantity are skipped without a warning.

## Limits and FAQ

**How do I save?**
Store `sheet.getSnapshot()` yourself and restore it with `loadSnapshot()` when the page opens. To follow chat rewinds, use `community/chat-state-sync`.

**What happens when the player presses “Use”?**
The quantity drops by one right away and the draft is filled in, even if the player never sends it. If you don’t want that, set `allowUse: false` and take the item away in the story instead.

**Are gear bonuses added to the stats?**
No. `inventory.getModifiers()` gives you the totals, and you decide how to apply them.

**Can the AI add new items by itself?**
Yes. `item.add` accepts any new ID, and with an existing ID it can even change the name. To prevent that, leave it out of `allowedOps`.

**Are the numbers really hidden with `band` and `fuzzy`?**
The screen, `getPublicSummary()` and the result of `applyOps()` hold no exact values. `getSnapshot()` does, so don’t show it to the player or the AI. If `fuzzRadius` is too small, the range gets narrow enough to guess.
