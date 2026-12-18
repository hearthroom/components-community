# AI Live Narrator & Caster (`community/ai-narrator`)

## 1. When to use / Do NOT use
- Use when: a game needs shoutcasting, snarky commentary on highlights (crits, comebacks, streaks), or an end-of-match recap via lightweight models without touching game state.
- Do NOT use when: you need system turn status / rate-limit banners (use `community/game-turn-ux`) or AI decisions that modify game state (use `community/ai-judge` or `official/game-core` steps).

## 2. Minimal wiring (copy-paste ready, safe by default)
```js
const { createAiNarrator, mountNarratorBar } = await import(url('ai-narrator'));

const narrator = createAiNarrator({
  game,
  context: 'arena_caster', // pure narrative context — NO cardTool bound
  project: (state) => ({ hp: state.hp, bossHp: state.bossHp, combo: state.combo }),
  scoreEvent: (ev) => (ev.type === 'boss:crit' ? 90 : ev.type === 'match:end' ? 100 : 10),
  threshold: 60,
  cooldownMs: 12000,
  cooldownTurns: 2,
  maxCallsPerMatch: 12,
  localFallback: (ev) => (ev.type === 'boss:crit' ? 'Direct hit!' : null),
  onLine: (line) => bar.setLine(line),
});
const bar = mountNarratorBar({ container: el, narrator, speaker: 'Caster', locale: 'en' });
// Manual end-of-match recap: await narrator.trigger('match_end', { winner: 'player' });
// On unmount: narrator.destroy(); bar.destroy();
```

## 3. Core API & defaults
- `createAiNarrator(options)` -> `{ trigger, setEnabled, enabled, resetMatchQuota, abort, getStats, destroy }`
  - `DEFAULT_NARRATOR_OPTIONS`: `{ threshold: 60, cooldownMs: 12000, cooldownTurns: 2, maxCallsPerMatch: 12, overlapPolicy: 'drop', enabled: true, maxLineChars: 360 }`.
  - `DEFAULT_NARRATOR_VOICE`: `'narrative'` (declare `"voice": "narrative"` in `contexts/<id>.json` for natural shoutcasting/narration prose; omitting `voice` defaults to `"dialogue"`).
  - `overlapPolicy`: `'drop'` (ignore new triggers while streaming) or `'abortPrevious'` (cancel owned stream and switch to the new highlight).
  - `trigger(reason, extraVars?, { bypassCooldown = true, bypassQuota = false })`: manual trigger (e.g. match recap).
  - `abort()`: immediately cancels an owned in-flight narration stream.
  - `resetMatchQuota()`: resets per-match call counter and cooldowns on new match.
- `mountNarratorBar({ container, narrator?, speaker?, locale?, copy?, onToggle? })`: optional pure-DOM subtitle bar (`textContent` only, deduplicated `<style id="hr-comp-ai-narrator-css">`, `--chat-*` tokens, `prefers-reduced-motion`, 5 locales).
- `assertNarratorConfigSafe(config)`: asserts pure-narrative config (no `tool`, bounded quota/cooldown).

## 4. Non-negotiable rules & gotchas
- **No `cardTool` binding & narrative voice**: requires only `contexts` capability so lightweight, low-cost models work without tool-calling support. Set `"voice": "narrative"` in `contexts/<id>.json` (no `"tools"` field).
- **`game-core` 1.0.6 independent signal abort**: `ai-narrator` cancels ONLY its own narration `AbortSignal` and never calls `game.turn.cancel()`. With `official/game-core` `^1.0.6`, `game.ai.narrate` is non-blocking (`game.dispatch` and `game.turn.run` stay unblocked, and starting a turn automatically preempts active narration silently). On legacy `1.0.4/1.0.5`, `game.ai.narrate` held `exclusive()` and ignored `options.signal`; upgrade to `1.0.6` for non-blocking streaming and mid-stream abort.
- **Read-only & anti-theft**: `ai-narrator` never calls `game.dispatch` or touches `ctx.rng`. `project()` must return only public facts; forbidden keys (`worldbook`, `systemPrompt`, `secretTruth`, etc.) are rejected.
- **Billing via `game-core`**: always routes through `game.ai.narrate`. Never display credit estimates, caps, or "free" labels; players can silence commentary anytime with `setEnabled(false)`.
- **Cleanup**: always call `narrator.destroy()` (and `bar.destroy()`) on unmount or conversation switch to stop streams and listeners.
