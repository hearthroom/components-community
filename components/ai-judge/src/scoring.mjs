// Tamper-proof scoring, grading, and verdict normalization for official/ai-judge.
// All totals, grades, and pass/fail flags are computed strictly in code.

import {
  DEFAULT_LIMITS,
  assertId,
  assertPositiveInt,
  fail,
  isForbiddenJudgeKey,
  isPlainObject,
  sanitizePlainText,
} from './guard.mjs';

export const VERDICT_TAGS = Object.freeze(['yes', 'no', 'irrelevant', 'partial', 'solved']);
const VERDICT_TAG_SET = new Set(VERDICT_TAGS);

export const DEFAULT_GRADE_THRESHOLDS = Object.freeze({
  S: 90,
  A: 80,
  B: 70,
  C: 60,
});

export const DEFAULT_QA_TAG_SCORES = Object.freeze({
  solved: 100,
  partial: 50,
  yes: 30,
  no: 10,
  irrelevant: 0,
});

export function normalizeCriteria(criteria, { required = false } = {}) {
  if (criteria === undefined || criteria === null) {
    if (required) fail('rubric mode requires a non-empty criteria array');
    return [];
  }
  if (!Array.isArray(criteria)) fail('criteria must be an array');
  if (required && criteria.length === 0) fail('rubric mode requires at least one criterion');
  const seen = new Set();
  return criteria.map((c, index) => {
    if (!isPlainObject(c)) fail(`criteria[${index}] must be an object`);
    const id = assertId(c.id, `criteria[${index}].id`);
    if (isForbiddenJudgeKey(id)) {
      fail(`criteria[${index}].id "${id}" collides with a reserved secret/author key; choose a rubric dimension name instead`);
    }
    if (seen.has(id)) fail(`duplicate criterion id "${id}"`);
    seen.add(id);
    if (typeof c.label !== 'string' || !c.label.trim() || c.label.trim().length > 80) {
      fail(`criteria[${index}].label must be 1..80 characters`);
    }
    if (typeof c.weight !== 'number' || !Number.isFinite(c.weight) || c.weight <= 0) {
      fail(`criteria[${index}].weight must be a positive finite number`);
    }
    const maxScore = c.maxScore === undefined ? 10 : c.maxScore;
    if (typeof maxScore !== 'number' || !Number.isFinite(maxScore) || maxScore <= 0) {
      fail(`criteria[${index}].maxScore must be a positive finite number`);
    }
    return Object.freeze({
      id,
      label: c.label.trim(),
      weight: c.weight,
      maxScore,
    });
  });
}

export function normalizeAllowedClueIds(allowedClueIds) {
  if (allowedClueIds === undefined || allowedClueIds === null) return [];
  if (!Array.isArray(allowedClueIds)) fail('allowedClueIds must be an array');
  const out = [];
  const seen = new Set();
  for (let i = 0; i < allowedClueIds.length; i += 1) {
    const id = assertId(allowedClueIds[i], `allowedClueIds[${i}]`);
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

export function normalizeGradeThresholds(thresholds = DEFAULT_GRADE_THRESHOLDS) {
  if (!isPlainObject(thresholds)) fail('gradeThresholds must be an object');
  const S = thresholds.S ?? DEFAULT_GRADE_THRESHOLDS.S;
  const A = thresholds.A ?? DEFAULT_GRADE_THRESHOLDS.A;
  const B = thresholds.B ?? DEFAULT_GRADE_THRESHOLDS.B;
  const C = thresholds.C ?? DEFAULT_GRADE_THRESHOLDS.C;
  for (const [k, v] of Object.entries({ S, A, B, C })) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) {
      fail(`gradeThresholds.${k} must be a finite number in [0, 100]`);
    }
  }
  if (!(S >= A && A >= B && B >= C)) {
    fail('gradeThresholds must satisfy S >= A >= B >= C');
  }
  return Object.freeze({ S, A, B, C });
}

export function gradeFromScore(totalScore, thresholds = DEFAULT_GRADE_THRESHOLDS) {
  if (totalScore >= thresholds.S) return 'S';
  if (totalScore >= thresholds.A) return 'A';
  if (totalScore >= thresholds.B) return 'B';
  if (totalScore >= thresholds.C) return 'C';
  return 'F';
}

function clamp(val, min, max) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

/**
 * Computes a tamper-proof JudgeVerdict strictly in code.
 * Any model-supplied `totalScore`, `grade`, or `passed` properties are ignored.
 */
export function computeVerdict(rawArgs, config) {
  if (!isPlainObject(config)) fail('computeVerdict requires a config object');
  const mode = config.mode;
  if (mode !== 'rubric' && mode !== 'qa-secret') fail('mode must be "rubric" or "qa-secret"');
  const criteria = normalizeCriteria(config.criteria, { required: mode === 'rubric' });
  const allowedClueIds = normalizeAllowedClueIds(config.allowedClueIds);
  const allowedSet = new Set(allowedClueIds);
  const passThreshold = config.passThreshold ?? DEFAULT_LIMITS.passThreshold;
  if (typeof passThreshold !== 'number' || !Number.isFinite(passThreshold) || passThreshold < 0 || passThreshold > 100) {
    fail('passThreshold must be a finite number in [0, 100]');
  }
  const gradeThresholds = normalizeGradeThresholds(config.gradeThresholds);
  const maxCommentChars = assertPositiveInt(config.maxCommentChars ?? DEFAULT_LIMITS.maxCommentChars, 'maxCommentChars', { min: 1, max: 1000 });
  const maxUnlockedCluesPerTurn = assertPositiveInt(
    config.maxUnlockedCluesPerTurn ?? DEFAULT_LIMITS.maxUnlockedCluesPerTurn,
    'maxUnlockedCluesPerTurn',
    { min: 0, max: 50 },
  );

  const src = isPlainObject(rawArgs) ? rawArgs : {};
  const rawScores = isPlainObject(src.scores) ? src.scores : {};
  const scores = {};
  let totalScore = 0;

  if (criteria.length > 0) {
    let weightedRatioSum = 0;
    let totalWeight = 0;
    for (const c of criteria) {
      const clamped = clamp(rawScores[c.id], 0, c.maxScore);
      // Keep clean precision without floating-point noise
      const cleanScore = Math.round(clamped * 100) / 100;
      scores[c.id] = cleanScore;
      weightedRatioSum += (cleanScore / c.maxScore) * c.weight;
      totalWeight += c.weight;
    }
    totalScore = Math.min(100, Math.max(0, Math.round((weightedRatioSum / totalWeight) * 100)));
  }

  let verdictTag;
  let unlockedClueIds;
  if (mode === 'qa-secret') {
    verdictTag = typeof src.verdictTag === 'string' && VERDICT_TAG_SET.has(src.verdictTag)
      ? src.verdictTag
      : 'irrelevant';
    const rawClues = Array.isArray(src.unlockedClueIds) ? src.unlockedClueIds : [];
    const seen = new Set();
    unlockedClueIds = [];
    for (const item of rawClues) {
      if (typeof item !== 'string' || !allowedSet.has(item) || seen.has(item)) continue;
      seen.add(item);
      unlockedClueIds.push(item);
      if (unlockedClueIds.length >= maxUnlockedCluesPerTurn) break;
    }
    if (criteria.length === 0) {
      totalScore = DEFAULT_QA_TAG_SCORES[verdictTag] ?? 0;
    }
  }

  const grade = gradeFromScore(totalScore, gradeThresholds);
  const passed = mode === 'qa-secret'
    ? (criteria.length > 0 ? verdictTag === 'solved' && totalScore >= passThreshold : verdictTag === 'solved')
    : totalScore >= passThreshold;

  const comment = sanitizePlainText(src.comment, maxCommentChars, { fallbackText: '' });

  const verdict = {
    scores,
    totalScore,
    grade,
    passed,
    comment,
  };
  if (mode === 'qa-secret') {
    verdict.verdictTag = verdictTag;
    verdict.unlockedClueIds = unlockedClueIds;
  }
  return verdict;
}
