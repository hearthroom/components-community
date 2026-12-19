// official/multi-context-table: headless multi-context turn table and strict privacy
// isolation core for multi-AI tabletop games (Werewolf, juries, secret-role councils).
// Zero DOM, zero network, pure JSON state compatible with official/game-core.

export {
  TABLE_STATE_VERSION,
  DEFAULT_LIMITS,
  DEFAULT_CHRONICLE_STEP,
  defaultChronicleRow,
  createTableState,
  createMultiContextTable,
  attachTable,
  restoreMultiContextTable,
  redactTableState,
  seatsFromRoster,
  defineTableStep,
  tableChannel,
  channelInstanceKey,
  CHANNEL_PUBLIC_TAG,
  CHANNEL_TEXT_MAX_BYTES,
  CHANNEL_APPEND_MAX,
} from './table.mjs';

export { validateSeatTarget } from './target.mjs';

export {
  FORBIDDEN_VAR_KEYS,
  deriveRunId,
  makeInstanceKey,
  assertContextConfig,
  assertAllStepsIsolated,
} from './guard.mjs';
