// official/ai-judge: structured free-text judge, weighted rubric scoring, and
// server-side secret-truth QA (e.g. lateral-thinking puzzles) built on official/game-core.
// Zero DOM, zero network, pure ES2022.

export {
  FORBIDDEN_JUDGE_KEYS,
  RESERVED_JUDGE_VAR_KEYS,
  DEFAULT_LIMITS,
  formatPlayerSubmission,
} from './guard.mjs';

export {
  VERDICT_TAGS,
  DEFAULT_GRADE_THRESHOLDS,
  DEFAULT_QA_TAG_SCORES,
  computeVerdict,
  gradeFromScore,
} from './scoring.mjs';

export {
  buildJudgeToolSchema,
  createAiJudge,
  assertJudgeStepSafe,
  assertJudgeNoSecretLeak,
} from './judge.mjs';
