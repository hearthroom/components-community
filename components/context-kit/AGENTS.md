# AI Character & Context Kit (`community/context-kit`)

## 1. When to use / Do NOT use
- Use when: a game or interactive card needs one or more AI sub-contexts (tabletop seats, 1-on-1 NPCs, AI judges, narrators, or pure-JSON calculators) that speak naturally, keep prompt-prefix cache hit rates high, and avoid breaking forced tool JSON.
- Do NOT use when: your card only uses the default `main` chat with no `contexts/` folder.

## 2. Minimal wiring (copy-paste ready, safe by default)
Run in a Node build script or one-liner to emit `contexts/<id>.json` and `contexts/<id>.preset.json` directly into your card folder:

```js
import { mkdirSync, writeFileSync } from 'node:fs';
import { createContext, assertContextSafe } from './components/context-kit/dist/index.mjs';

// One-sentence persona -> ready-to-chat multi-turn NPC
const npc = createContext({
  template: 'npc-chat', // 'seat-speaker' | 'npc-chat' | 'judge' | 'narrator' | 'compute'
  id: 'tavern_keeper',
  name: 'Tavern Keeper',
  persona: 'Sharp-tongued midnight tavern keeper who teases regulars yet pours an extra half-cup of hot tea.',
});
assertContextSafe(npc, { failOnWarn: true });

mkdirSync('contexts', { recursive: true });
for (const [path, content] of Object.entries(npc.files)) {
  writeFileSync(path, content, 'utf8');
}
```

## 3. Five templates & defaults
| Template | `voice` | `history` | `thinking` | `stream` | `playerPersona` | Default `maxOutputTokens` | Use case |
|---|---|---|---|---|---|---|---|
| `seat-speaker` | `"dialogue"` | `"none"` | `"off"` | `false` | `"omit"` | `240` (`160–320`) | Stateless tabletop AI seat (werewolf, roulette) |
| `npc-chat` | `"dialogue"` | `"append"` | `"off"` | `true` | `"include"` | `360` (`240–512`) | Multi-turn 1-on-1 NPC (`contextBudget >= 8000`, default `16000`) |
| `judge` | `"dialogue"` | `"none"` | `"off"` | `false` | `"omit"` | `320` (`240–400`) | AI judge / secret-truth host (`community/ai-judge`) |
| `narrator` | `"narrative"` | `"none"` | `"off"` | `true` | `"include"` | `900` (`600–1500`) | ADV/TRPG narrator & live caster (`community/ai-narrator`) |
| `compute` | `"none"` | `"none"` | `"off"` | `false` | `"omit"` | `256` (`128–512`) | Pure JSON settlement / state machine (zero voice tokens) |

## 4. Core API & static lint guards
- `createContext(opts)` -> `{ id, template, declarationPath, presetPath, declaration, preset, files, warnings }`
  - Optional `voiceSlot`: `false` (default — platform injects `voice` in the cache-stable pre-history prefix) or `true | 'before-rules' | 'after-rules' | 'after-persona' | 'end'` to place `{{voiceSlot}}` at a custom spot in `main`.
  - Optional `locale`: `'auto' | 'zh-Hant' | 'zh-Hans' | 'en'`.
- `createContexts(items)` -> `{ contexts, files, warnings }` (batch generator, rejects duplicate IDs/paths, max 32).
- `lintContext({ declaration, preset, rules?, persona? })` -> `Array<{ code, severity, field, message }>`
  - Core guards:
    1. `thinking-budget-risk`: `maxOutputTokens <= 300` while `thinking !== "off"`.
    2. `hardcoded-seat-address`: hardcoded English labels (`Seat 1`, `Player A`) in rules/preset.
    3. `writing-style-slot-conflict`: `{{writingStyleSlot}}` inside a sub-context preset.
  - Extra guards: `append-budget-low` (`history: "append"` with `contextBudget < 8000`), `voice-slot-with-none`, `unknown-preset-macro` (`severity: "error"`), `cooling-analysis-phrase`, `dynamic-state-in-static-prompt`.
- `assertContextSafe(result, { failOnWarn = false })`: throws on `error` (or `warn` when `failOnWarn: true`).

## 5. Pairing with official components & non-negotiable rules
- **`official/multi-context-table`**: use `template: 'seat-speaker'` with `history: 'append'` (automatically raises `contextBudget` to `16000`), then verify with `assertContextConfig(seat.declaration, stepDef)`.
- **`community/ai-judge`**: use `template: 'judge'` with `tools: ['judge_soup']`; keep hidden truth ONLY in `rules` (written to server-side `contexts/<id>.preset.json`), never in frontend JS or `game.state`.
- **`community/ai-narrator`**: use `template: 'narrator'` with no `tools` so lightweight models stream prose directly.
- **Never put `{{writingStyleSlot}}` in sub-contexts**: it triggers `main`'s 5-slot narrative flow and skips `voice`. Use `declaration.voice` (and optionally `{{voiceSlot}}`).
- **Keep `main` 100% static**: pass per-turn HP, round numbers, and recent logs via `input` (`{{lastUserMessage}}`) so prefix caching stays near 100%.
