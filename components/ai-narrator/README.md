# AI Live Narrator & Caster

This component (`community/ai-narrator`) listens to the event stream of `official/game-core`, picks out highlight moments—such as critical hits, low-HP comebacks, streaks, or match recaps—and streams in-character live commentary. Built-in cooldowns, turn intervals, and per-match call limits keep commentary crisp without runaway spending. It runs on a plain narrative context (a separate AI prompt channel that does not register any card tools), so lightweight models work smoothly, and it never mutates `game.state` or touches `ctx.rng`.

It also exports an optional lightweight subtitle bar (`mountNarratorBar`) with a live streaming indicator, a mute toggle, and built-in five-language labels that follow the chat page's theme variables.

**When to use it**: Choose this when you want live shoutcasting, snarky reactions to big plays, or end-of-match recaps that add atmosphere without changing game rules. If you need system banners showing that an AI turn is thinking or cooling down, use `community/game-turn-ux`. If the AI needs to return a ruling or score that updates game state, use `community/ai-judge` or a regular `official/game-core` step instead.

![Live commentary bar and throttle counters running in the Spaceport Customs demo with community/ai-narrator.](media/live-commentary.webp)

*Live commentary bar and throttle counters running in the Spaceport Customs demo with `community/ai-narrator`.*

## Install

```sh
hearthroom component add community/ai-narrator --dir my-game
hearthroom media manifest my-game
```

This also installs `official/game-core`. After running the second command, give `dist/index.mjs` a short key (such as `ai-narrator`) in your asset manifest so future component upgrades do not require code changes.

## Minimal example

```js
const { createAiNarrator, mountNarratorBar } = await import(url('ai-narrator'));

const narrator = createAiNarrator({
  game,
  context: 'arena_caster', // pure narrative context, no card tools
  project: (state) => ({ hp: state.hp, bossHp: state.bossHp, combo: state.combo }),
  scoreEvent: (ev) => (ev.type === 'boss:crit' ? 90 : ev.type === 'match:end' ? 100 : 10),
  threshold: 60,
  cooldownMs: 12000,
  cooldownTurns: 2,
  maxCallsPerMatch: 12,
  localFallback: (ev) => (ev.type === 'boss:crit' ? 'Direct hit!' : null),
  onLine: (line) => bar.setLine(line),
});

const bar = mountNarratorBar({ container: subtitleEl, narrator, speaker: 'Caster', locale: 'en' });

// Trigger an end-of-match recap manually:
// await narrator.trigger('match_end', { winner: 'player' });

// Clean up when leaving the screen:
// narrator.destroy();
// bar.destroy();
```

Declare the commentary context in `contexts/arena_caster.json` with `"voice": "narrative"` and no `"tools"` field:

```json
{
  "id": "arena_caster",
  "name": "Arena Caster",
  "preset": "contexts/arena_caster.preset.json",
  "history": "none",
  "assembly": "platform",
  "playerLore": "deny",
  "playerPersona": "omit",
  "voice": "narrative",
  "stream": true
}
```

`url(key)` resolves URLs from your card's asset manifest, and `game` comes from `createGame` in `official/game-core`.

## API

### `createAiNarrator(options)`

Attaches a salience-filtered, throttled AI narrator to an `official/game-core` instance.

| Parameter | Required | Description |
|---|---|---|
| `game` | Yes | The game instance created by `official/game-core` (must expose `on()` and `ai.narrate()`) |
| `context` | Yes | ID of the narrative context declared under `contexts/` |
| `project(state, events)` | Yes | Whitelist function returning only public match facts to send to the model; rejects private/secret keys |
| `scoreEvent(event, state)` | Yes | Returns a salience score (`0`–`100`) for each command event; events below `threshold` are ignored |
| `threshold` | No | Minimum salience score to trigger commentary (default `60`) |
| `cooldownMs` | No | Minimum milliseconds between automatic AI calls (default `12000`) |
| `cooldownTurns` | No | Minimum turns (or commands in real-time games) between automatic AI calls (default `2`) |
| `maxCallsPerMatch` | No | Maximum AI commentary calls per match before falling back to `localFallback` (default `12`) |
| `overlapPolicy` | No | `'drop'` (default) skips new highlights while streaming; `'abortPrevious'` aborts the active stream and speaks the newer highlight |
| `localFallback(event, state, reason)` | No | Returns a plain-text fallback line when muted, out of quota, busy, or when an upstream error occurs |
| `onLine(line)` | No | Receives `{ text, streaming, source, reason, eventType }` on each stream delta, final line, or fallback |
| `enabled` | No | Whether AI commentary starts enabled (default `true`) |
| `maxLineChars` | No | Maximum plain-text length per line (default `360`, range `20`–`2000`) |
| `now()` | No | Custom clock returning milliseconds (defaults to `Date.now`) |

### Returned object

| Member | Description |
|---|---|
| `trigger(reason, extraVars?, triggerOpts?)` | Manually triggers commentary (for example, an end-of-match recap). Defaults to `bypassCooldown: true`, `bypassQuota: false`; returns `{ spoke, source, text, skippedReason? }` |
| `setEnabled(next)` | Enables or disables AI commentary; disabling aborts any active commentary stream |
| `enabled` | Current enabled boolean |
| `resetMatchQuota()` | Resets call count, cooldown timers, and drop counters for a new match |
| `abort()` | Aborts only this narrator's own in-flight `AbortSignal` and clears queued bursts; never calls `game.turn.cancel()` |
| `getStats()` | Returns `{ callsUsed, maxCallsPerMatch, remainingCalls, enabled, inFlight, lastCallAt, lastCallTurn, droppedCount, localFallbackCount }` |
| `destroy()` | Unsubscribes all listeners and cancels queued or active commentary |

### `mountNarratorBar(options)`

Mounts an accessible, `textContent`-only subtitle bar inside `container` with a single deduplicated `<style>` tag (`#hr-comp-ai-narrator-css`).

| Option | Required | Description |
|---|---|---|
| `container` | Yes | DOM element that hosts the subtitle bar |
| `narrator` | No | Narrator instance bound to the bar's mute/unmute toggle button |
| `speaker` | No | Custom speaker badge label (defaults to the localized built-in label) |
| `locale` | No | UI language (`'zh-Hant'`, `'zh-Hans'`, `'en'`, `'ja'`, `'ko'`; default `'zh-Hant'`) |
| `copy` | No | Overrides for `{ speaker, live, mute, unmute, mutedHint }` |
| `onToggle(enabled)` | No | Callback invoked after the player clicks the mute/unmute button |

The returned bar exposes `element`, `setLine(line)`, `setEnabled(next)`, `clear()`, and `destroy()`.

### Helpers and constants

`assertNarratorConfigSafe(config)` validates that a narrator config has a valid context ID, no `tool` binding, and safe throttle limits. The package also exports `DEFAULT_NARRATOR_OPTIONS`, `DEFAULT_NARRATOR_VOICE` (`'narrative'`), `FORBIDDEN_NARRATOR_KEYS`, and `RESERVED_NARRATOR_VAR_KEYS`.

## FAQ

**Does commentary block player actions or cancel a running AI turn?**
With `official/game-core` `^1.0.6`, `game.ai.narrate` runs without blocking `game.dispatch()` or `game.turn.run()`. `narrator.abort()` only aborts this narrator's own `AbortSignal` and never calls `game.turn.cancel()`, so muting or overlapping commentary cannot interrupt a player turn. (On legacy `game-core` `1.0.4`/`1.0.5`, narration used an exclusive lock; upgrade to `1.0.6` for non-blocking streaming.)

**What happens if the player starts a new run, restores a save, or switches chats mid-stream?**
On `route:invalidate`, `dispose`, or `state:change` (`reason: 'restore'`), the narrator synchronously clears queued bursts, timers, and pending streams. Abort and conversation-switch errors are dropped silently without emitting stale `localFallback` lines.

**How does it prevent runaway spending in fast or long matches?**
Every automatic highlight must pass `scoreEvent >= threshold`, `cooldownMs`, `cooldownTurns`, and `maxCallsPerMatch`. Multiple synchronous dispatches in the same tick coalesce to the single highest-scoring event. Players can also mute commentary at any time via `setEnabled(false)`.

**Can commentary change game state, affect replays, or leak hidden card data?**
No. It never calls `game.dispatch()`, mutates `game.state`, or touches `ctx.rng`. Both `project` output and `extraVars` are scanned to reject private or secret keys (such as lorebooks, presets, regexes, or hidden answers), and `mountNarratorBar` renders with `textContent` only.

**Why set `"voice": "narrative"` without `"tools"`, and how is usage billed?**
Commentary only needs plain text output, so omitting `"tools"` lets lightweight models run reliably. All calls go through `official/game-core` (`game.ai.narrate`), follow the card's default model order, and are settled by the platform on actual usage, with spending shown in the host record drawer.
