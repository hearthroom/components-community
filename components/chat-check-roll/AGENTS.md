# Chat Skill Checks & Visual Dice Roller (`community/chat-check-roll`)

## 1. When to use / Do NOT use
- **Use when:** A text-adventure or TRPG card needs deterministic d20, d100 (CoC regular/hard/extreme), 2d6 (PbtA), or opposed/table skill checks with a visual dice card, hidden-DC Information Firewall, and one-click send back to chat so the AI cannot fudge outcomes.
- **Do NOT use when:** You only need raw headless dice/loot/deck math with no check tiers or UI — use `community/game-rng-kit` directly.

## 2. Minimal wiring (copy-paste ready)
```js
const { createCheckRoller } = await import(url('chat-check-roll'));
const roller = createCheckRoller({ seed: 'investigator-run-1', sdk, sfx, juice });

// Hidden DC stays in script runtime; only the outcome line reaches the AI:
const card = roller.mount(stageEl, {
  label: '撬鎖', system: 'd20', stat: 3, statLabel: '敏捷',
  modifiers: [{ label: '生鏽開鎖器', value: -1 }],
  dc: 14, firewall: true,
  triggers: {
    success: { effect: '門鎖應聲打開', stateDelta: { doorOpen: true } },
    failure: { effect: '未觸發陷阱' },
    critFailure: { effect: '觸發暗箭陷阱', stateDelta: { hpDelta: -4 } },
  },
}, {
  onRoll: ({ internal }) => applyLocalDelta(internal.stateDelta),
});
// Clean up on unmount:
sdk.on('dispose', () => roller.destroy());
```

## 3. Core API & constants
- `resolveCheck(spec, { rng?, seed?, locale?, copy? }) -> { publicResult, promptText, internal }`
  - `spec.system`: `'d20' | 'd100' | '2d6' | 'opposed'` (`CHECK_SYSTEMS`).
  - `spec.stance`: `'normal' | 'advantage' | 'disadvantage'` (`CHECK_STANCES`); d100 also accepts `difficulty: 'regular'|'hard'|'extreme'`, `bonusDice`/`penaltyDice` (`0..3`).
  - Outcome `publicResult.tier`: `'critSuccess' | 'success' | 'partial' | 'failure' | 'critFailure'` (`CHECK_TIERS`).
  - `spec.firewall`: defaults to `true`. Keeps `dc`, `threshold`, `opponentStat`, `table`, and untriggered `triggers` strictly inside `internal` (excluded from `publicResult` and `promptText`), and defaults `marginMode` to `'band'` so players cannot algebraically reconstruct hidden DC from `total` + exact margin (opt in to `marginMode: 'exact'` only when desired).
- `formatCheckPrompt(resolution, { locale?, copy?, marginMode?: 'exact'|'band'|'none' }) -> string`
- `mountCheckCard({ container, check | resolution, rng?, seed?, sdk?, sfx?, juice?, locale?, copy?, reducedMotion?, allowReroll?, fillInput?, onRoll?, onSend?, onFill? }) -> { element, roll, result, destroy }`
- `createCheckRoller({ rng?, seed?, sdk?, sfx?, juice?, locale?, copy?, maxHistory? }) -> { roll, mount, formatPrompt, history, destroy }`
- `CHECK_TIER_FEEDBACK`: built-in `community/sfx-synth` preset pairing (`diceRoll`, `victory`, `confirm`, `stamp`, `alert`, `hurt`) and `community/game-juice` cues.
- `CHECK_ROLL_CSS_VARS`, `CHECK_ROLL_TEXT`, `checkRollLocale`.

## 4. Non-negotiable rules & gotchas
1. **Information Firewall by default:** Never write `resolution.internal` into `game.state`, replay envelopes, or chat messages; only store or send `resolution.publicResult` and `resolution.promptText`.
2. **Synchronous send on click:** Let the card's built-in send button call `sdk.message.send(promptText)` synchronously in the user click handler (never `await` before `sdk.message.send`).
3. **Deterministic RNG isolation:** Visual dice tumbling never reads `rng`. Inside `official/game-core` commands, call `resolveCheck(spec, { rng: ctx.rng })` and pass `{ resolution }` to `mountCheckCard`.
4. **Theme & reduced motion:** Styled in `@layer hr-comp` with `--chat-*` fallbacks (light/dark safe) and auto-honors `prefers-reduced-motion`. Always call `destroy()` on dispose.
5. **Local preview:** Run `hearthroom game preview <card-dir>` to verify phone (`390x844`) and desktop (`1440x900`) layout with zero console errors.
