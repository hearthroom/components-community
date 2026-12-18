// official/chat-state-sync — Bidirectional state synchronizer between Hearthroom
// chat streams (variables.json / [status] / sdk.state / sdk.history) and code-owned
// rule ledgers (including official/rpg-sheet-kit applyOps).

export {
  canonicalJson,
  cloneJson,
  computeChainHashes,
  digestIdentity,
  hashString,
  normalizeContent,
  utf8Bytes,
} from './hash.mjs';

export {
  FORBIDDEN_PRIVATE_KEYS,
  defineOwnership,
  extractVariablesData,
  parseStatusBlock,
  unwrapMvuValue,
} from './ownership.mjs';

export {
  applyStateOps,
  createRpgSheetAdapter,
} from './ops.mjs';

export {
  isCompleteItem,
  readHistorySnapshot,
} from './history-snapshot.mjs';

export {
  DEFAULT_MAX_BYTES,
  DEFAULT_SAVE_KEY,
  createSnapshotStore,
} from './snapshot-store.mjs';

export { createChatStateSync } from './sync.mjs';
