# AI Judge & Scoring (`community/ai-judge`)

## 1. When to use / Do NOT use
- Use when: players type free text (lateral-thinking / turtle-soup questions, customs persuasion, spell chanting, debate arguments) and AI must judge against weighted rubric criteria or a hidden server-side truth.
- Do NOT use when: you need multi-AI tabletop seats with separate private channels (use `official/multi-context-table`) or pure commentary that does not change game state (use `community/ai-narrator`).

## 2. Minimal wiring (copy-paste ready, safe by default)
```js
// manifest comes from /*hr:manifest*/ injected by `hearthroom media manifest`; url maps asset keys.
const url = (key) => manifest.assets[key].url;
const { createAiJudge, assertJudgeStepSafe } = await import(url('ai-judge'));

// Secret truth lives ONLY in contexts/soup_host.preset.json — never in JS or state.
const soupJudge = createAiJudge({
  id: 'ask_soup',
  mode: 'qa-secret', // or 'rubric' with criteria: [{ id, label, weight, maxScore }]
  allowedClueIds: ['clue_blind', 'clue_blackout'],
  context: 'soup_host',   // contexts/soup_host.json -> contexts/soup_host.preset.json (holds hidden truth)
  tool: 'judge_soup',     // copy soupJudge.toolSchema into card.json tools[] (see buildJudgeToolSchema)
  projectContext: (state) => ({ caseId: state.caseId, unlockedClueIds: state.clues }),
  applyVerdict: (draft, verdict) => {
    for (const cid of verdict.unlockedClueIds) if (!draft.clues.includes(cid)) draft.clues.push(cid);
    if (verdict.passed) draft.solved = true;
    return [{ type: 'soup:verdict', tag: verdict.verdictTag, solved: draft.solved }];
  },
  // Omit fallbackVerdict by default so failures show Retry via community/game-turn-ux.
});
// Register in GameDefinition: commands: { ...soupJudge.commands }, steps: { ...soupJudge.steps }
// Run directly via game-core: await game.turn.run([{ step: 'ask_soup', input: { text } }]);
assertJudgeStepSafe(soupJudge.step, { mode: 'qa-secret' });
```
Generate the `card.json` `tools` entry in one command:
```sh
node -e "import('./components/ai-judge/dist/index.mjs').then(m => console.log(JSON.stringify({ name: 'judge_soup', description: 'Return yes/no verdict and whitelisted clue IDs', schema: m.buildJudgeToolSchema({ mode: 'qa-secret', allowedClueIds: ['clue_blind', 'clue_blackout'] }) }, null, 2)))"
```

## 3. Core API & named constants
- `createAiJudge(opts)` -> `{ id, mode, commandName, stepName, command, commands, step, steps, toolSchema, computeVerdict, buildVars, formatSubmission }`
  - `mode`: `'rubric'` (requires non-empty `criteria`) or `'qa-secret'` (optional `criteria`, enforces `replay: 'none'`).
  - `VERDICT_TAGS`: `'yes' | 'no' | 'irrelevant' | 'partial' | 'solved'`.
  - `DEFAULT_GRADE_THRESHOLDS`: `{ S: 90, A: 80, B: 70, C: 60 }` (below `C` is `'F'`).
  - `DEFAULT_LIMITS`: `{ maxInputChars: 300, maxCommentChars: 240, maxUnlockedCluesPerTurn: 3, passThreshold: 60, repair: 1 }`.
- `buildJudgeToolSchema(opts)`: strict JSON Schema for `card.json` `tools[].schema` (omits `totalScore`, `grade`, `passed`; `additionalProperties: false`).
- `computeVerdict(rawArgs, config)`: recomputes weighted `totalScore` (0–100), `grade`, `passed`, clamps scores, whitelist-filters `unlockedClueIds`, sanitizes `comment`.
- `formatPlayerSubmission(input, { maxInputChars })`: wraps untrusted text in `{ untrustedUserInput: true, text, charCount, truncated }`.
- `assertJudgeStepSafe(stepDef, { mode })` / `assertJudgeNoSecretLeak({ state, log, saveExport, sentVars }, secretTokens)`: CI test guards.

## 4. Non-negotiable rules & gotchas
- **Server-side secrets only**: put the hidden answer ONLY in `contexts/<id>.preset.json` (never in JS options, `projectContext`, `game.state`, or command args). `qa-secret` throws on `replay: 'commands'` or forbidden keys (`secretTruth`, `truth`, `solution`, `soupBase`, `worldbook`, `systemPrompt`, etc.).
- **Code owns the math**: `toolSchema` excludes `totalScore`, `grade`, and `passed`; `computeVerdict` ignores any model-injected totals.
- **Billing via `game-core`**: always run via `game.turn.run([{ step, input }])`. Never display credit estimates, caps, or "free" labels; actual charges appear in the host record drawer.
- **`fallbackVerdict` is opt-in**: omit it by default so upstream failures or exhausted repairs let the player retry via `community/game-turn-ux` + `game.turn.retry()`; pass deterministic `fallbackVerdict` (seeded `rng`, zero `Math.random`/`Date.now`) only when rule-based substitution is explicitly desired.
- **Plain-text rendering**: display `verdict.comment` via `textContent` only, never `innerHTML`.
