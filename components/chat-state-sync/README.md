# Chat & Rule State Sync

This component (`community/chat-state-sync`) keeps chat variables and your card's rule ledger in sync across rewinds, forks, regenerations, and conversation switches. It reads model-updated fields from `variables.json` (the card's chat variable store, in either plain or MVU format), `[status]` blocks (structured key-value blocks inside AI replies), and `sdk.state`, while keeping deterministic game values such as HP, inventory, or quest flags strictly under your code's control. Revision-pinned history paging, single-key 64 KiB save budgeting, and remount write draining are all handled for you.

Each declared field has exactly one owner: `'code'` fields can only change through your scripts (`applyOps` or `applyCodePatch`), and `'model'` fields follow the chat stream. If an AI reply tries to overwrite a `'code'` field, the update is rejected and reported while your ledger stays intact.

**When to use it**: Choose this for chat-first text adventures, TRPGs, or hybrid cards where AI narration and a rule engine (such as `community/rpg-sheet-kit`) share the same timeline and must stay aligned when players rewind, regenerate, or fork. For full-page command-driven games with their own canvas loop, use `official/game-core`. For visual-novel page bookmarks, use `community/adv-kit`. If your card only displays chat text and `variables.json` without deterministic rules, you do not need this component.

![Interactive dual-track state sync demo running with community/chat-state-sync.](media/demo-preview.webp)

*Interactive dual-track state sync demo running with `community/chat-state-sync`.*

## Install

```sh
hearthroom component add community/chat-state-sync --dir my-game
hearthroom media manifest my-game
```

Files land under `assets/components/community/chat-state-sync@<version>/`. Give `dist/index.mjs` a short manifest key (such as `chat-state-sync`) so future component upgrades do not require code changes.

## Minimal example

```js
const { createChatStateSync } = await import(url('chat-state-sync'));

const sync = createChatStateSync({
  sdk: window.sdk,
  schema: {
    hp: { owner: 'code', initial: 20, min: 0, max: 20, aliases: ['HP'] },
    clues: { owner: 'code', initial: () => [] },
    mood: { owner: 'model', initial: 'calm', aliases: ['Mood'] },
    location: { owner: 'model', initial: 'lobby', aliases: ['Location'] },
  },
  onViolation(v) {
    console.warn('Blocked unauthorized update:', v.key, v.reason);
  },
});

sync.onChange((state, meta) => {
  renderHud(state, meta);
});

await sync.start();

// Update code-owned fields atomically with an idempotency key to prevent duplicates on remount:
sync.applyOps([
  { op: 'add', path: 'hp', delta: -4 },
  { op: 'push', path: 'clues', value: 'copper-key', unique: true },
], { idempotencyKey: 'turn-drawer-trap' });
```

`url(key)` resolves URLs from your card's asset manifest.

### Pairing with `community/rpg-sheet-kit`

```js
const { createRpgSheet, parseSheetOpsBlock } = await import(url('rpg-sheet-kit'));
const { createChatStateSync, createRpgSheetAdapter } = await import(url('chat-state-sync'));

const sheet = createRpgSheet(initialSheetData);
const sync = createChatStateSync({
  sdk: window.sdk,
  adapter: createRpgSheetAdapter(sheet, { field: 'sheet' }),
  schema: {
    sheet: { owner: 'code', initial: () => sheet.getSnapshot() },
    mood: { owner: 'model', initial: 'calm', aliases: ['Mood'] },
  },
});

await sync.start();

const parsed = parseSheetOpsBlock(aiReplyText);
sync.applyOps([
  ...parsed.ops,
  { op: 'item.consume', id: 'tonic', qty: 1 },
  { op: 'stat.adjust', id: 'san', delta: 6 },
  { op: 'quest.advanceStep', id: 'cellar' },
], { idempotencyKey: 'use-tonic-3' });

// Spoiler-safe summary (uses sheet.getPublicSummary() and omits private: true fields)
const publicSlice = sync.getPublicState();
```

## API

### `createChatStateSync(options)`

Creates a timeline-aware state synchronizer bound to the platform SDK and your field ownership schema.

| Parameter | Required | Description |
|---|---|---|
| `sdk` | Yes | The SDK provided by the game environment (`sdk.history`, `sdk.save`, optional `sdk.state`) |
| `schema` | Yes | Field ownership table mapping each field name to `{ owner: 'code' \| 'model', initial, aliases?, min?, max?, private?, syncToState?, validate? }` |
| `adapter` | No | Optional bridge from `createRpgSheetAdapter(sheet, opts?)` |
| `saveKey` | No | Single `sdk.save` bucket key; defaults to `DEFAULT_SAVE_KEY` (`'chat_state_sync'`) |
| `maxBytes` | No | Byte ceiling for the checkpoint bucket; defaults to `DEFAULT_MAX_BYTES` (`58000`) |
| `debounceMs` | No | Debounce interval for persisting checkpoints |
| `statusBlock` | No | Custom `[status]` parser config, or `false` to disable reply block parsing |
| `onViolation` | No | Callback invoked whenever an unauthorized write (such as an AI reply editing a `'code'` field) is blocked |

### Returned object

| Method | Description |
|---|---|
| `start()` | Subscribes to `sdk.history.onChange` and SDK lifecycle events, then runs initial synchronization |
| `syncNow()` | Reads a revision-pinned history snapshot and reconciles code and model state |
| `getState()` | Returns the merged copy of code-owned and model-owned fields |
| `getCodeState()`, `getModelState()` | Returns only `'code'` or `'model'` fields |
| `getPublicState()` | Returns a spoiler-safe projection (omits `private: true` fields and uses `sheet.getPublicSummary()` when adapted) |
| `getMeta()` | Returns sync metadata (`status`, `transition`, `revision`, `anchorOrder`, `bucketBytes`, `violationsCount`, etc.) |
| `applyOps(ops, opts?)` | Applies structured ops (`set`, `add`/`delta`, `push`, `remove`, `merge`, `delete`, custom `opHandlers`, and adapted `rpg-sheet-kit` ops) atomically with optional `idempotencyKey` and `opOptions` |
| `applyCodePatch(patch, opts?)` | Directly patches `'code'` fields; rejects `'model'` and undeclared keys |
| `ingestModelState(input)` | Manually ingests a plain/MVU object or reply string containing a `[status]` block |
| `checkpoint()`, `flush()` | Forces an immediate checkpoint update or drains pending `sdk.save` writes |
| `onChange(fn)` | Subscribes to state or transition changes; returns an unsubscribe function |
| `dispose()` | Unsubscribes listeners and drains the current owner token cleanly |

### Standalone helpers

| Export | Description |
|---|---|
| `defineOwnership(schema)` | Validates single-owner declarations, aliases, bounds, and rejects private card keys (`FORBIDDEN_PRIVATE_KEYS`) |
| `createRpgSheetAdapter(sheet, { field?, opOptions? })` | Zero-dependency bridge for `community/rpg-sheet-kit`; delegates batches to `sheet.applyOps()` with atomic snapshot rollback and automatic restore on rewind, fork, or regenerate |
| `applyStateOps(state, ownership, ops, opts?)` | Pure atomic evaluator for code-owned state ops |
| `readHistorySnapshot(history, opts?)` | Revision-pinned paginated `sdk.history.list` reader with commit-boundary revalidation and retry on `HISTORY_STALE` / `HISTORY_LIMIT` |
| `createSnapshotStore(opts?)` | Single-key, 64 KiB-budgeted LRU checkpoint store with serialized writes and remount drain |
| `parseStatusBlock(text, opts?)`, `extractVariablesData(raw, opts?)` | Parsers for `[status]` blocks and `variables.json` (`plain` or `mvu`) |

## FAQ

**Can the AI overwrite a `'code'` field through a `[status]` block or `variables.json`?**
No. Ownership is enforced on every ingest path. Unauthorized fields are ignored, logged to `onViolation`, and never modify your code ledger.

**How does `archive.fork()` inherit checkpoints from the parent conversation?**
Checkpoints are indexed by both hashed `(conversation, message, contentVersion)` and a content-prefix `chainHash`. When a forked conversation opens with no checkpoints of its own, it matches the parent prefix automatically while fresh runs sharing only the card opening start with a clean ledger.

**What happens when a player rewinds or regenerates the latest AI reply?**
Rewinding restores the saved code snapshot at the target message and prunes dead future checkpoints. Regenerating rolls back the discarded reply's ops to the previous turn before applying the new reply's model fields.

**How many `sdk.save` keys and bytes does this component use?**
It uses 1 of the 10 `sdk.save` keys (`chat_state_sync` by default) and keeps the serialized bucket under `58000` bytes (inside the 64 KiB platform limit) by evicting the least-recently-played runs first without ever dropping the active head.

**Does it read private card settings or store raw conversation IDs?**
No. It blocks private card keys (`definition`, `lorebook`, `worldbook`, `regex`, `systemPrompt`, `secretTruth`, etc.), hashes all conversation and message IDs before saving, and makes zero AI calls.

**Why load this script through the asset manifest?**
Using the manifest keeps the same card working whether assets are hosted in the site library or on GitHub.
