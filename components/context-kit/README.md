# AI role config generator

Generates settings files for the separate AI roles in a card, such as an NPC, a judge, a narrator or an AI that only does calculations. Pick a template and fill in a name and persona to get the two JSON files the platform needs, with common mistakes checked.

It runs on your computer to produce files. It does not call the AI, and it does not need to run inside the card.

**When to use it**: Your card needs an AI besides the main chat and you do not want to write the settings files from scratch. A card that only uses the main chat does not need it.

![The five context-kit templates: seat speaker, NPC chat, judge, narrator and compute](media/cover.webp)

*The five context-kit templates: seat speaker, NPC chat, judge, narrator and compute*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/context-kit --dir my-game
hearthroom media manifest my-game
```

## Minimal example

These three steps start from an empty folder and produce the settings files for one NPC. You need Node.js 24 or later. No credits are used.

**1. Create a card and install the component.**

```sh
hearthroom game init my-game --engine dom --language en
hearthroom component add community/context-kit --dir my-game
```

**2. Create `my-game/make-contexts.mjs` with this code.**

```js
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const here = (path) => new URL(path, import.meta.url);
const { components } = JSON.parse(await readFile(here('./hearthroom.lock.json'), 'utf8'));
const kit = components.find(({ id }) => id === 'community/context-kit');
const { createContext, assertContextSafe } = await import(here(`./${kit.dir}/dist/index.mjs`));

const keeper = createContext({
  template: 'npc-chat',
  id: 'tavern_keeper',
  name: 'Tavern Keeper',
  persona: 'A woman who runs a late-night tavern. She has a sharp tongue and a soft heart, and speaks briefly.',
  locale: 'en',
});
assertContextSafe(keeper, { failOnWarn: true });

await mkdir(here('./contexts/'), { recursive: true });
for (const [path, text] of Object.entries(keeper.files)) {
  await writeFile(here(`./${path}`), text);
  console.log(path);
}
```

`hearthroom.lock.json` is created when you install a component. The code finds the component location in it, so updating the component does not change your code.

**3. Run it, then check the card.**

```sh
node my-game/make-contexts.mjs
hearthroom media manifest my-game
hearthroom game check my-game
```

**What you see:** the terminal lists `contexts/tavern_keeper.json` and `contexts/tavern_keeper.preset.json`, and the check result is `Game checks passed.`. After that, talk to her from your card code with `sdk.context.run('tavern_keeper', { message: 'Hello' })`. That step uses credits.

## API

### `createContext(options)`

| Option | Default | Description |
|---|---|---|
| `template` | Required | The template; see the table below. |
| `id` | Required | The ID: English letters, digits, `_` or `-`, up to 64 characters. It cannot be `main`. |
| `name` | Required | The name players see, up to 100 characters. |
| `persona`, `rules` | Built into the template | Persona and rules. |
| `outputConstraints` | None | Extra requirements for the output. |
| `locale` | `'auto'` | Language of the built-in text: `'zh-Hant'`, `'zh-Hans'` or `'en'`. Automatic detection never picks Simplified Chinese, so set it yourself for a Simplified Chinese card. |
| `history` | By template | `'none'` makes each call independent, `'append'` remembers earlier messages, `'window'` remembers only recent ones. |
| `voice` | By template | Which writing voice the platform adds: `'dialogue'`, `'narrative'` or `'none'`. |
| `voiceSlot` | `false` | Sets where the voice text goes: `'before-rules'`, `'after-rules'`, `'after-persona'` or `'end'`. |
| `thinking` | `'off'` | Whether the model thinks first. `'default'` follows the model default. |
| `playerPersona`, `playerLore` | By template, `'deny'` | Whether it can see the player persona and lorebook. |
| `stream`, `visible` | By template | Whether text shows as it is generated, and whether players can see this conversation. |
| `contextBudget`, `maxOutputTokens`, `maxChargePerCall` | By template | Limits on length and on the cost of one call. |
| `tools`, `worldbooks`, `include`, `model`, `input` | None | Available tools and lorebooks, reading other conversations, choosing a model, input format. |
| `preset` | Generated | Use your own prompt instead. When you pass it, `rules` and `persona` are not written into it. |

| Template | Use | Remembers history | Visible to players | Reply length limit |
|---|---|---|---|---|
| `seat-speaker` | An AI in a tabletop seat that says a line or two at a time | No | No | 240 |
| `npc-chat` | An NPC that remembers what was said before | Yes | Yes | 360 |
| `judge` | Judging and scoring | No | No | 320 |
| `narrator` | Narration and match reports | No | Yes | 900 |
| `compute` | Returns data only, no role-play | No | No | 256 |

Returns `files` (paths mapped to file contents), `declaration`, `preset`, `warnings` and more.

### Other functions

| Function | Description |
|---|---|
| `createContexts([options, …])` | Generates up to 32 at once and returns `{ contexts, files, warnings }`. |
| `assertContextSafe(context, { failOnWarn })` | Throws an error if the check fails. Good to run before writing the files. |
| `lintContext(context)` | The same check, but only returns the list of problems. |
| `formatContextBundle(result)` | Arranges the result into files plus a summary. |
| `getTemplateSpec(id)`, `listTemplates()` | Show the template defaults. |

Constants such as `TEMPLATE_IDS`, `WARNING_CODES` and `KNOWN_PRESET_MACROS` are exported too.

## Errors

Wrong options throw a `TypeError`. The message starts with `context-kit:`:

| Message | Cause and fix |
|---|---|
| `unknown template "…"` | The template name is misspelled. |
| `id must match …`, `id cannot be "main"` | The ID breaks the rules. |
| `name must be 1..100 characters` | The name is empty or too long. |
| `maxOutputTokens (…) cannot exceed contextBudget (…)` | The reply length is larger than the total length. |
| `duplicate context id "…"` | Two IDs are the same when generating several at once. |

`assertContextSafe` throws `unsafe context configuration`, followed by codes:

| Code | Meaning |
|---|---|
| `unknown-preset-macro` | The prompt contains a `{{…}}` that the platform does not recognize. |
| `thinking-budget-risk` | The reply length is short but thinking is on, so it may stop before finishing. |
| `hardcoded-seat-address` | A seat number such as "Player 2" is written in, and the AI may say it aloud. |
| `voice-slot-with-none`, `writing-style-slot-conflict` | The voice settings contradict each other. |
| `append-budget-low` | It should remember history, but the length is not enough. |
| `cooling-analysis-phrase` | The prompt for a talking character contains words like "objectively and calmly", which makes it sound like a report. |
| `dynamic-state-in-static-prompt` | The prompt still contains an unreplaced `${…}`. |

A misspelled option name raises no error and is simply ignored.

## Limits and FAQ

**Does `createContext` stop when it finds a problem?**
No, it only adds it to `warnings`. To block it, call `assertContextSafe(context, { failOnWarn: true })`. Without that option, only `unknown-preset-macro` is blocked.

**How do I check many generated at once?**
Check them one by one: `result.contexts.forEach((item) => assertContextSafe(item, { failOnWarn: true }))`. Passing the whole result in does not check the contents.

**Can I edit the object after generating it?**
Edits do not carry over to `files` and are not checked again. Change the options and generate again.

**Can I put secrets in `rules`?**
`rules` goes into the prompt. The AI can see it, so it may say it. Leave out anything the AI does not need to know.
