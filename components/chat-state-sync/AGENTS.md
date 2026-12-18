# Chat & Rule State Sync (`community/chat-state-sync`)

## 1. When to use / Do NOT use
- **Use when**: a chat adventure, TRPG, or hybrid card keeps both narrative chat variables (`variables.json` plain/MVU, `sandbox-kit` `[status]` blocks, `sdk.state`) and deterministic code-owned game ledgers (HP, SAN, items, quest flags, or `community/rpg-sheet-kit`) that must stay aligned across **rewind**, **fork (`archive.fork`)**, **regenerate (`replace`)**, and **conversation switch**.
- **Do NOT use when**: your card is a pure full-page engine game driven exclusively by `official/game-core` commands without a main chat variable stream (use `official/game-core`'s own `hg-*` save log), or you only need visual-novel page bookmarks without chat-vs-code field ownership (use `community/adv-kit`).

## 2. Minimal wiring (copy-paste ready, safe by default)
```js
// manifest comes from /*hr:manifest*/ injected by `hearthroom media manifest`; url maps asset keys.
const url = (key) => manifest.assets[key].url;
const { createChatStateSync } = await import(url('chat-state-sync'));

const sync = createChatStateSync({
  sdk: window.sdk,
  // One owner per field (whitelist): 'code' fields can never be overwritten by AI replies;
  // 'model' fields follow variables.json / sdk.state / [status] blocks.
  schema: {
    hp: { owner: 'code', initial: 20, min: 0, max: 20, syncToState: true, aliases: ['體力'] },
    san: { owner: 'code', initial: 64, min: 0, max: 99, syncToState: true, aliases: ['理智'] },
    clues: { owner: 'code', initial: [] },
    mood: { owner: 'model', initial: '平靜', aliases: ['心情'] },
    location: { owner: 'model', initial: '古董店', aliases: ['地點'] },
  },
});

sync.onChange(({ state, meta }) => {
  // Always render strings via textContent, never innerHTML.
  renderHud(state, meta);
});

await sync.start();

// Deterministic rule update (atomic + idempotent across remounts; auto-restores on rewind/regenerate/fork):
sync.applyOps([
  { op: 'add', path: 'hp', delta: -4 },
  { op: 'push', path: 'clues', value: '銅鑰匙', unique: true },
], { idempotencyKey: 'turn-drawer-trap' });
```

### Wiring `community/rpg-sheet-kit` with `applyOps`
```js
const { createRpgSheet, parseSheetOpsBlock } = await import(url('rpg-sheet-kit'));
const { createChatStateSync, createRpgSheetAdapter } = await import(url('chat-state-sync'));

const sheet = createRpgSheet(initialSheetData);
const adapter = createRpgSheetAdapter(sheet, { field: 'sheet' });

const sync = createChatStateSync({
  sdk: window.sdk,
  adapter,
  schema: {
    sheet: { owner: 'code', initial: () => sheet.getSnapshot() },
    mood: { owner: 'model', initial: '平靜', aliases: ['心情'] },
  },
});

await sync.start();

// Works with direct ops OR parsed `rpg-sheet-kit` toolCall / parseSheetOpsBlock() output:
// Supports `quest.advance` / `quest.advanceStep`, `slotOrId` / `slot` / `id`, and `questId` / `id`.
const parsed = parseSheetOpsBlock(aiReplyText);
sync.applyOps([
  ...parsed.ops,
  { op: 'item.consume', id: 'tonic', qty: 1 },
  { op: 'stat.adjust', id: 'san', delta: 6 },
  { op: 'relation.adjust', characterId: 'lin', axisId: 'trust', delta: 10 },
  { op: 'quest.advanceStep', id: 'cellar' },
], { idempotencyKey: 'use-tonic-turn-3' });

// Pass spoiler-safe summary to prompts (hides band/fuzzy exact numbers and private: true fields):
const promptSlice = sync.getPublicState();
```

## 3. Core API & named constants
- `createChatStateSync(opts)` -> `{ ownership, start, syncNow, getState, getCodeState, getModelState, getPublicState, getMeta, applyCodePatch, applyOps, ingestModelState, checkpoint, flush, onChange, dispose }`
  - Built-in `applyOps` ops: `set`, `add` / `delta`, `push` (`unique?`), `remove`, `merge`, `delete`, plus custom `opHandlers` and `rpg-sheet-kit` adapter ops (`stat.set`, `stat.adjust`, `item.add/remove/consume/setQty/equip/unequip(slotOrId|slot|id)`, `relation.set/adjust`, `quest.add/advance/advanceStep/complete/fail/tick`, `timeline.advance`). Delegates to `sheet.applyOps()` when present, with atomic snapshot rollback.
- `defineOwnership(schema)`: validates single-owner whitelist, aliases, bounds (`min`/`max`), custom `validate`, and rejects `FORBIDDEN_PRIVATE_KEYS` / prototype keys.
- `createRpgSheetAdapter(sheet, { field?, opOptions? })`: duck-typed bridge for `community/rpg-sheet-kit` (zero runtime dependency if unused); `sync.applyOps(ops, { idempotencyKey?, atomic?, opOptions? })` forwards batched ops and per-call `opOptions` (e.g. `maxOps`, `maxStatDelta`, `allowedOps`) to `sheet.applyOps()`.
- `applyStateOps(codeState, ownership, ops, { atomic?, opHandlers? })`: pure atomic op evaluator.
- `readHistorySnapshot(history, { isCurrent?, limit?, maxPages?, maxItems?, maxRetries?, revalidate? })`: revision-pinned paginated `sdk.history.list` reader with commit-boundary revalidation, `HISTORY_STALE` retry, and `HISTORY_LIMIT` shrink retry.
- `createSnapshotStore(opts)`: single-key (`DEFAULT_SAVE_KEY = 'chat_state_sync'`), 64 KiB-budgeted (`DEFAULT_MAX_BYTES = 58000`) LRU-evicting checkpoint bucket with serialized write queue and remount owner drain.
- `parseStatusBlock(text, blockName?)` & `extractVariablesData(raw, { convention? })`: native compatibility with `sandbox-kit` `[status]` blocks and `variables.json` (`plain` / `mvu`).
- `computeChainHashes(items)`, `digestIdentity(value, prefix?)`, `utf8Bytes(text)`, `canonicalJson(value)`, `cloneJson(value)`, `isCompleteItem(item)`.

## 4. Non-negotiable rules & gotchas
- **One owner per value**: never let both the model and code write the same field. If AI needs to see a `code`-owned value in `variables.json`, set `syncToState: true` (pushed via `sdk.state.set` when `sdk.capabilities().contexts` is true; ignored safely when unavailable).
- **Subscribe before checking availability**: always call `await sync.start()` once at boot. It registers `sdk.history.onChange` before probing `history.capabilities().available`, so cold-start `reset` events are never missed.
- **No raw history IDs persisted or logged**: `chat-state-sync` hashes `conversationKey` and message `id` before storing checkpoints in `sdk.save` and uses content-prefix `chainHash` to inherit checkpoints across `archive.fork()`. Never log or pass raw `conversationKey`/`history.id` into share links, QR codes, or prompts.
- **No private card data**: `FORBIDDEN_PRIVATE_KEYS` (`definition`, `lorebook`, `worldbook`, `regex`, `rules`, `systemPrompt`, `preset`, `secretTruth`, etc.) are rejected by `defineOwnership`. Mark any internal code-only state `private: true` so `getPublicState()` omits it.
- **Single save key budget**: occupies 1 of the card's 10 `sdk.save` keys (`chat_state_sync`), coexisting cleanly with `official/game-core`'s 8 `hg-*` keys. Zero AI calls and zero billing UI.
