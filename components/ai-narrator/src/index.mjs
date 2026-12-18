// official/ai-narrator: salience-filtered, triple-throttled live AI commentator
// built on official/game-core game.ai.narrate (no cardTool needed, never mutates state).

export {
  FORBIDDEN_NARRATOR_KEYS,
  RESERVED_NARRATOR_VAR_KEYS,
  DEFAULT_NARRATOR_VOICE,
} from './guard.mjs';

export {
  DEFAULT_NARRATOR_OPTIONS,
  createAiNarrator,
  assertNarratorConfigSafe,
} from './narrator.mjs';

export { mountNarratorBar } from './bar.mjs';
