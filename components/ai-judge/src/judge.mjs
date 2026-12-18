// Core factory, JSON schema generator, and security assertion helpers for official/ai-judge.

import {
  DEFAULT_LIMITS,
  assertId,
  assertNoForbiddenKeys,
  assertPositiveInt,
  canonicalJson,
  cloneJson,
  createDeterministicRng,
  fail,
  formatPlayerSubmission,
  isPlainObject,
  sanitizePlainText,
  sanitizeProjectedVars,
} from './guard.mjs';
import {
  VERDICT_TAGS,
  computeVerdict,
  normalizeAllowedClueIds,
  normalizeCriteria,
  normalizeGradeThresholds,
} from './scoring.mjs';

/**
 * Generates a strict JSON Schema for the judge cardTool.
 * Intentionally omits `totalScore`, `grade`, and `passed` so the model can never dictate totals.
 */
export function buildJudgeToolSchema(opts) {
  if (!isPlainObject(opts)) fail('buildJudgeToolSchema requires an options object');
  const mode = opts.mode;
  if (mode !== 'rubric' && mode !== 'qa-secret') fail('mode must be "rubric" or "qa-secret"');
  const criteria = normalizeCriteria(opts.criteria, { required: mode === 'rubric' });
  const allowedClueIds = normalizeAllowedClueIds(opts.allowedClueIds);
  const maxCommentChars = assertPositiveInt(opts.maxCommentChars ?? DEFAULT_LIMITS.maxCommentChars, 'maxCommentChars', { min: 1, max: 1000 });
  const maxUnlockedCluesPerTurn = assertPositiveInt(
    opts.maxUnlockedCluesPerTurn ?? DEFAULT_LIMITS.maxUnlockedCluesPerTurn,
    'maxUnlockedCluesPerTurn',
    { min: 0, max: 50 },
  );

  const properties = {
    comment: {
      type: 'string',
      minLength: 1,
      maxLength: maxCommentChars,
    },
  };
  const required = ['comment'];

  if (criteria.length > 0) {
    const scoreProps = {};
    const scoreRequired = [];
    for (const c of criteria) {
      scoreProps[c.id] = {
        type: 'number',
        minimum: 0,
        maximum: c.maxScore,
      };
      scoreRequired.push(c.id);
    }
    properties.scores = {
      type: 'object',
      properties: scoreProps,
      required: scoreRequired,
      additionalProperties: false,
    };
    required.push('scores');
  }

  if (mode === 'qa-secret') {
    properties.verdictTag = {
      type: 'string',
      enum: [...VERDICT_TAGS],
    };
    required.push('verdictTag');

    if (allowedClueIds.length > 0 && maxUnlockedCluesPerTurn > 0) {
      properties.unlockedClueIds = {
        type: 'array',
        items: { type: 'string', enum: [...allowedClueIds] },
        maxItems: maxUnlockedCluesPerTurn,
        uniqueItems: true,
      };
    } else {
      properties.unlockedClueIds = {
        type: 'array',
        maxItems: 0,
      };
    }
  }

  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  };
}

function toRawToolArgs(verdictOrArgs, config) {
  const verdict = computeVerdict(verdictOrArgs, config);
  const args = {
    comment: verdict.comment || '—',
  };
  if (config.criteria.length > 0) {
    args.scores = verdict.scores;
  }
  if (config.mode === 'qa-secret') {
    args.verdictTag = verdict.verdictTag;
    args.unlockedClueIds = verdict.unlockedClueIds;
  }
  return args;
}

/**
 * Creates a safe-by-default AI judge wired to official/game-core.
 * - Computes weighted totals, grades, and pass/fail strictly in code.
 * - Enforces replay: 'none' and server-side secret isolation for qa-secret mode.
 * - Wraps player free-text in an explicit untrusted data boundary with length limits.
 * - Supports game-core repair (default 1) and deterministic fallback.
 */
export function createAiJudge(opts) {
  if (!isPlainObject(opts)) fail('createAiJudge requires an options object');
  // Fail fast if a caller accidentally puts secret truth or author prompts inside client options
  assertNoForbiddenKeys(opts, 'options');

  const id = assertId(opts.id, 'id');
  const mode = opts.mode;
  if (mode !== 'rubric' && mode !== 'qa-secret') fail('mode must be "rubric" or "qa-secret"');
  const context = assertId(opts.context, 'context');
  const tool = assertId(opts.tool, 'tool');
  if (typeof opts.applyVerdict !== 'function') fail('applyVerdict must be a function');
  if (opts.fallbackVerdict !== undefined && opts.fallbackVerdict !== null && typeof opts.fallbackVerdict !== 'function') {
    fail('fallbackVerdict must be a function when provided');
  }
  if (opts.projectContext !== undefined && typeof opts.projectContext !== 'function') {
    fail('projectContext must be a function when provided');
  }
  if (opts.selectInput !== undefined && typeof opts.selectInput !== 'function') {
    fail('selectInput must be a function when provided');
  }

  const criteria = normalizeCriteria(opts.criteria, { required: mode === 'rubric' });
  const allowedClueIds = normalizeAllowedClueIds(opts.allowedClueIds);
  const allowedSet = new Set(allowedClueIds);
  const passThreshold = opts.passThreshold ?? DEFAULT_LIMITS.passThreshold;
  if (typeof passThreshold !== 'number' || !Number.isFinite(passThreshold) || passThreshold < 0 || passThreshold > 100) {
    fail('passThreshold must be a finite number in [0, 100]');
  }
  const gradeThresholds = normalizeGradeThresholds(opts.gradeThresholds);
  const maxInputChars = assertPositiveInt(opts.maxInputChars ?? DEFAULT_LIMITS.maxInputChars, 'maxInputChars', { min: 1, max: 4000 });
  const maxCommentChars = assertPositiveInt(opts.maxCommentChars ?? DEFAULT_LIMITS.maxCommentChars, 'maxCommentChars', { min: 1, max: 1000 });
  const maxUnlockedCluesPerTurn = assertPositiveInt(
    opts.maxUnlockedCluesPerTurn ?? DEFAULT_LIMITS.maxUnlockedCluesPerTurn,
    'maxUnlockedCluesPerTurn',
    { min: 0, max: 50 },
  );
  const repair = opts.repair === undefined
    ? DEFAULT_LIMITS.repair
    : assertPositiveInt(opts.repair, 'repair', { min: 0, max: 2 });
  const stepVersion = opts.version === undefined
    ? 1
    : assertPositiveInt(opts.version, 'version', { min: 1, max: 1000 });

  // Safe default: replay: 'none' prevents command args from leaking into hg replay packets.
  // In qa-secret mode, replay: 'commands' is forbidden outright.
  const replay = opts.replay ?? 'none';
  if (replay !== 'none' && replay !== 'commands') fail('replay must be "none" or "commands"');
  if (mode === 'qa-secret' && replay !== 'none') {
    fail('qa-secret mode requires replay: "none" so secret-related turns never enter replay envelopes');
  }

  const config = Object.freeze({
    id,
    mode,
    criteria,
    allowedClueIds,
    passThreshold,
    gradeThresholds,
    maxInputChars,
    maxCommentChars,
    maxUnlockedCluesPerTurn,
  });

  const toolSchema = buildJudgeToolSchema(config);

  const boundComputeVerdict = (rawArgs) => computeVerdict(rawArgs, config);
  const boundFormatSubmission = (input) => formatPlayerSubmission(input, { maxInputChars });

  const buildVars = (state, input) => {
    const rawInput = opts.selectInput ? opts.selectInput(state, input) : input;
    const playerSubmission = boundFormatSubmission(rawInput);
    const extra = opts.projectContext ? sanitizeProjectedVars(opts.projectContext(state, rawInput)) : {};
    const vars = {
      ...extra,
      judgeMode: mode,
      playerSubmission,
    };
    if (criteria.length > 0) {
      vars.rubric = criteria.map((c) => ({ id: c.id, label: c.label, maxScore: c.maxScore }));
    }
    if (mode === 'qa-secret') {
      vars.allowedClueIds = [...allowedClueIds];
    }
    return cloneJson(vars, 'judgeVars');
  };

  const command = {
    description: opts.description ?? `Apply verified ${mode} judge verdict for ${id}`,
    sources: ['model', 'system'],
    schema: cloneJson(toolSchema, 'toolSchema'),
    validate(_state, args) {
      if (!isPlainObject(args)) return 'Verdict payload must be an object';
      try {
        assertNoForbiddenKeys(args, 'verdictArgs');
      } catch (err) {
        return err instanceof Error ? err.message : 'Forbidden key in verdict payload';
      }
      const cleanedComment = sanitizePlainText(args.comment, maxCommentChars, { fallbackText: '' });
      if (!cleanedComment) return 'comment must be a non-empty plain-text string';

      if (criteria.length > 0) {
        if (!isPlainObject(args.scores)) return 'scores object is required';
        for (const c of criteria) {
          const v = args.scores[c.id];
          if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > c.maxScore) {
            return `scores.${c.id} must be a finite number in [0, ${c.maxScore}]`;
          }
        }
      }
      if (mode === 'qa-secret') {
        if (!VERDICT_TAGS.includes(args.verdictTag)) {
          return `verdictTag must be one of: ${VERDICT_TAGS.join(', ')}`;
        }
        if (args.unlockedClueIds !== undefined) {
          if (!Array.isArray(args.unlockedClueIds)) return 'unlockedClueIds must be an array';
          if (args.unlockedClueIds.length > maxUnlockedCluesPerTurn) {
            return `unlockedClueIds may unlock at most ${maxUnlockedCluesPerTurn} clues per turn`;
          }
          const seen = new Set();
          for (const cid of args.unlockedClueIds) {
            if (typeof cid !== 'string' || !allowedSet.has(cid)) {
              return `unlockedClueIds contains unauthorized clue "${String(cid)}"`;
            }
            if (seen.has(cid)) return `unlockedClueIds contains duplicate clue "${cid}"`;
            seen.add(cid);
          }
        }
      }
      return null;
    },
    apply(draft, args, ctx) {
      const verdict = boundComputeVerdict(args);
      const meta = Object.freeze({
        id,
        mode,
        rawArgs: cloneJson(args, 'rawArgs'),
      });
      const events = opts.applyVerdict(draft, verdict, meta, ctx);
      if (!Array.isArray(events)) {
        fail('applyVerdict must return an array of GameEvent objects');
      }
      return events;
    },
  };

  const step = {
    version: stepVersion,
    channel: 'context',
    context,
    tool,
    purpose: opts.purpose ?? `ai_judge_${id}`,
    replay,
    repair,
    vars(state, input) {
      return buildVars(state, input);
    },
    ...(typeof opts.fallbackVerdict === 'function'
      ? {
          fallback(state, input) {
            const safeInput = opts.selectInput ? opts.selectInput(state, input) : input;
            const seedKey = canonicalJson({
              id,
              mode,
              state: cloneJson(state, 'fallbackState'),
              submission: boundFormatSubmission(safeInput),
            });
            const rng = createDeterministicRng(seedKey);
            const rawFallback = opts.fallbackVerdict(state, safeInput, rng);
            if (!rawFallback) return null;
            assertNoForbiddenKeys(rawFallback, 'fallbackVerdict');
            return {
              name: tool,
              args: toRawToolArgs(rawFallback, config),
            };
          },
        }
      : {}),
  };

  return Object.freeze({
    id,
    mode,
    commandName: tool,
    stepName: id,
    command,
    commands: Object.freeze({ [tool]: command }),
    step,
    steps: Object.freeze({ [id]: step }),
    toolSchema: cloneJson(toolSchema, 'toolSchema'),
    computeVerdict: boundComputeVerdict,
    buildVars,
    formatSubmission: boundFormatSubmission,
  });
}

/**
 * Verifies a StepDef satisfies ai-judge safety invariants (channel, tool, fallback, replay).
 */
export function assertJudgeStepSafe(stepDef, { mode = 'qa-secret' } = {}) {
  if (!isPlainObject(stepDef)) fail('stepDef must be a plain object');
  if (stepDef.channel !== 'context') {
    throw new Error('ai-judge: judge step must use channel: "context"');
  }
  if (typeof stepDef.context !== 'string' || !stepDef.context) {
    throw new Error('ai-judge: judge step must declare a context id');
  }
  if (typeof stepDef.tool !== 'string' || !stepDef.tool) {
    throw new Error('ai-judge: judge step must bind a structured cardTool');
  }
  if (stepDef.fallback !== undefined && typeof stepDef.fallback !== 'function') {
    throw new Error('ai-judge: fallback must be a function when provided');
  }
  if (mode === 'qa-secret' && stepDef.replay !== 'none') {
    throw new Error('ai-judge: qa-secret step must set replay: "none" so secret-related turns cannot leak into replay packets');
  }
  return true;
}

/**
 * Asserts that none of the provided secret tokens or forbidden keys appear in
 * game.state, game.log(), game.save.export(), or captured outbound context vars.
 */
export function assertJudgeNoSecretLeak(evidence, secretTokens = []) {
  if (!isPlainObject(evidence)) fail('evidence must be an object');
  const tokens = Array.isArray(secretTokens)
    ? secretTokens.filter((t) => typeof t === 'string' && t.trim().length > 0)
    : [];

  const buckets = [
    ['state', evidence.state],
    ['log', evidence.log],
    ['saveExport', evidence.saveExport],
    ['sentVars', evidence.sentVars],
  ];

  for (const [name, value] of buckets) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'object') {
      assertNoForbiddenKeys(value, name);
    } else if (typeof value === 'string') {
      let parsed;
      try { parsed = JSON.parse(value); } catch { parsed = null; }
      if (parsed && typeof parsed === 'object') {
        assertNoForbiddenKeys(parsed, name);
      }
    }
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    for (const token of tokens) {
      if (serialized.includes(token)) {
        throw new Error(`ai-judge: secret leak detected in ${name}`);
      }
    }
  }
  return true;
}
