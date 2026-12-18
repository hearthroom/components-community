# AI Character & Context Kit

This component (`community/context-kit`) generates sub-context files (`contexts/<id>.json` and `contexts/<id>.preset.json`) for game cards in one function call. A sub-context is an extra AI role—such as an AI tabletop seat, a 1-on-1 NPC, a judge, a narrator, or a JSON calculator—that runs alongside the main chat. Each template configures the platform `voice` guide (built-in speaking style rules applied on the server without exposing private prompt text), keeps the static prompt prefix stable for prompt caching, and runs static checks before push.

The package is pure ES2022 with zero external dependencies, zero DOM requirements, and zero network calls, so it runs in both Node build scripts and browser card code.

**When to use it**: Add this component whenever your game card declares one or more AI sub-contexts under `contexts/`—tabletop AI seats (paired with `official/multi-context-table`), 1-on-1 NPCs, AI judges (paired with `community/ai-judge`), live narrators (paired with `community/ai-narrator`), or pure-JSON compute steps. Skip it if your card only uses the default `main` chat and has no `contexts/` folder.

![Overview of the five standard sub-context templates provided by community/context-kit: seat-speaker, npc-chat, judge, narrator, and compute.](media/cover.webp)

*Overview of the five standard sub-context templates provided by `community/context-kit`: `seat-speaker`, `npc-chat`, `judge`, `narrator`, and `compute`.*

## Install

```sh
hearthroom component add community/context-kit --dir my-game
```

This component has no other component dependencies. Files land under `assets/components/community/context-kit@<version>/` and are recorded in `hearthroom.lock.json`. Import `dist/index.mjs` from a Node build script to generate and verify your `contexts/` files.

## Minimal example

```js
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  createContext,
  assertContextSafe,
} from './assets/components/community/context-kit@1.0.0/dist/index.mjs';

const npc = createContext({
  template: 'npc-chat',
  id: 'tavern_keeper',
  name: 'Tavern Keeper',
  persona: 'Sharp-tongued midnight tavern keeper who teases regulars yet pours an extra half-cup of hot tea.',
});

// Fail fast in build or CI if any error or warning is found
assertContextSafe(npc, { failOnWarn: true });

mkdirSync('contexts', { recursive: true });
for (const [filePath, content] of Object.entries(npc.files)) {
  writeFileSync(filePath, content, 'utf8');
}
```

Then call `sdk.context.run('tavern_keeper', { message: 'Rough night—got anything warm?' })` from your card. The platform injects the matching language's `dialogue` voice guide into the static prefix automatically.

## API

### `createContext(options)`

Generates a sub-context declaration, a server-side preset, ready-to-write file strings, and static lint warnings.

| Parameter | Required | Description |
|---|---|---|
| `template` | Yes | One of `'seat-speaker'`, `'npc-chat'`, `'judge'`, `'narrator'`, or `'compute'` |
| `id` | Yes | Unique context ID matching `^[A-Za-z0-9_-]{1,64}$` (`'main'` is reserved) |
| `name` | Yes | Display name (1–100 single-line characters) |
| `rules` | No | Game rules, win conditions, or server-only hidden truths placed in the static prefix |
| `persona` | No | Character personality, speaking quirks, or role background |
| `tools` | No | Up to 32 unique tool IDs that this context may call |
| `voice` | No | Overrides the template's `'dialogue'`, `'narrative'`, or `'none'` voice mode |
| `history` | No | `'none'`, `'append'`, or `'window'`; setting `'append'` raises default `contextBudget` to at least `16000` |
| `thinking` | No | `'off'` (default across all templates) or `'default'` |
| `maxOutputTokens` | No | Output token cap; defaults depend on the template |
| `contextBudget` | No | Total prompt token budget (`1`–`2000000`) |
| `stream`, `visible` | No | Overrides streaming output and visibility defaults |
| `playerPersona`, `playerLore` | No | `'include'` / `'omit'` for player persona; `'deny'` / `'allow'` for player lore |
| `voiceSlot` | No | Set `true` (`'after-persona'`) or `'before-rules'` / `'after-rules'` / `'after-persona'` / `'end'` to insert `{{voiceSlot}}` explicitly |
| `input`, `include`, `worldbooks`, `model`, `maxChargePerCall` | No | Optional declaration fields validated against server schema rules |
| `outputConstraints`, `locale`, `preset` | No | Extra output rules, skeleton language (`'zh'` / `'en'`), or a custom preset object |

### Returned object

| Member | Description |
|---|---|
| `id`, `template` | Validated context ID and template ID |
| `declarationPath`, `presetPath` | Relative paths (`contexts/<id>.json` and `contexts/<id>.preset.json`) |
| `declaration`, `preset` | Plain JSON objects ready for inspection or serialization |
| `files` | Map of `{ [relativePath]: jsonString }` ready for `writeFileSync` |
| `warnings` | Static lint findings from `lintContext` |

### Five standard templates

| Template | Use case | `voice` | `history` | `thinking` | `stream` | `playerPersona` | Default `maxOutputTokens` |
|---|---|---|---|---|---|---|---|
| `seat-speaker` | Tabletop AI seats, werewolf debates, roulette banter | `'dialogue'` | `'none'` | `'off'` | `false` | `'omit'` | `240` (`160–320`) |
| `npc-chat` | Shopkeepers, companions, or suspects with multi-turn memory | `'dialogue'` | `'append'` | `'off'` | `true` | `'include'` | `360` (`240–512`) |
| `judge` | AI judges, sharp verdicts, mystery hosts (`community/ai-judge`) | `'dialogue'` | `'none'` | `'off'` | `false` | `'omit'` | `320` (`240–400`) |
| `narrator` | ADV/TRPG narration, scene transitions, live casters (`community/ai-narrator`) | `'narrative'` | `'none'` | `'off'` | `true` | `'include'` | `900` (`600–1500`) |
| `compute` | Pure-JSON settlement, numeric checks, tool routers | `'none'` | `'none'` | `'off'` | `false` | `'omit'` | `256` (`128–512`) |

### Batch and inspection helpers

| Function | Description |
|---|---|
| `createContexts(items)` | Generates 1–32 contexts in one call, rejecting duplicate IDs or output paths; returns `{ contexts, files, warnings }` |
| `formatContextBundle(result)` | Produces `{ files, summary }` for build scripts and CLI logs |
| `getTemplateSpec(templateId)` | Returns the frozen default spec for one template |
| `listTemplates()` | Returns all five template specs in order |

### `lintContext(target)` and `assertContextSafe(target, options?)`

`lintContext` checks either a `createContext` result or a hand-authored `{ declaration, preset }` pair and returns an array of `{ code, severity, field, message }`. `assertContextSafe(target, { failOnWarn = false })` throws on any `error` finding (and on `warn` findings when `failOnWarn: true`).

| Code | Severity | What it catches |
|---|---|---|
| `thinking-budget-risk` | `warn` | `maxOutputTokens <= 300` while `thinking !== 'off'`, which can starve output and truncate tool JSON |
| `hardcoded-seat-address` | `warn` | Hardcoded English labels like `Seat 1` or `Player A` that leak into non-English speech |
| `writing-style-slot-conflict` | `warn` | `{{writingStyleSlot}}` inside a sub-context preset, which bypasses sub-context `voice` injection |
| `unknown-preset-macro` | `error` | Unsupported or misplaced `{{...}}` macros that the server preset compiler rejects |
| `append-budget-low` | `warn` | `history: 'append'` with `contextBudget < 8000` |
| `voice-slot-with-none` | `warn` | `{{voiceSlot}}` placed in a preset while `voice` is `'none'` |
| `cooling-analysis-phrase` | `warn` | Analytical or "stay objective" wording fighting `voice: 'dialogue'` |
| `dynamic-state-in-static-prompt` | `warn` | Template expressions like `${turn}` inside the static prefix, breaking prompt caching |

## FAQ

**Do I need to put `{{voiceSlot}}` or `{{writingStyleSlot}}` in my preset?**
No. Default skeletons omit both macros so the platform injects `voice` in the cache-stable static prefix before chat history. Only pass `voiceSlot` if you want to pin the voice guide to a specific spot inside `main`. Never put `{{writingStyleSlot}}` in a sub-context preset.

**When should I use `history: 'append'` vs `history: 'none'`?**
Use `history: 'append'` when an NPC or tabletop seat needs its own multi-turn memory—`createContext` automatically ensures `contextBudget >= 16000`. If the AI only needs the last few public turns, keep `history: 'none'` and pass a compact `recent` array in `input` for lower cost and steadier replies.

**Can players read my hidden puzzle answers from `contexts/<id>.preset.json`?**
No. Files under `contexts/` stay on the server and are never shipped to the browser or `game.state`. Keep hidden truths in `rules` inside the preset rather than in client-side code.

**Does this component ship private platform voice text?**
No. The platform owns spoken delivery, anti-robotic phrasing, natural addressing, and JSON-safe formatting. Your preset only needs game rules, win conditions, character persona, and tool constraints.

**How does it pair with `official/multi-context-table`, `community/ai-judge`, and `community/ai-narrator`?**
Use `seat-speaker` with `history: 'append'` (or `buildSeatContextOptions` from `official/multi-context-table`), `judge` (or `buildJudgeContextOptions` from `community/ai-judge`), and `narrator` with no `tools` for `community/ai-narrator`.
