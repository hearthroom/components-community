// official/chat-check-roll: deterministic TRPG & text-adventure skill check engine,
// Information Firewall prompt formatter, and visual dice roll card UI.
export {
  CHECK_SYSTEMS,
  CHECK_TIERS,
  CHECK_STANCES,
  resolveCheck,
  formatCheckPrompt,
} from './engine.mjs';
export {
  CHECK_ROLL_TEXT,
  FORBIDDEN_COPY,
  checkRollLocale,
} from './copy.mjs';
export {
  CHECK_ROLL_CSS_VARS,
  CHECK_TIER_FEEDBACK,
  mountCheckCard,
  createCheckRoller,
} from './ui.mjs';
