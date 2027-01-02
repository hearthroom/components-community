# Submitting Components to the Hearthroom Community Source (Agent Guide)

Read this file end to end when an author asks you to submit a new game component or update an existing component in `hearthroom/components-community`.

## 1. Rules and Hard Limits

- **Repository & ID**: Target `https://github.com/hearthroom/components-community`. Every component ID must be `community/<name>` where `<name>` matches `^[a-z0-9-]{2,48}$`, placed under `components/<name>/` and listed in root `hearthroom-source.json`.
- **Allowed licenses (whitelist)**: The component and every bundled third-party file (code, fonts, images, audio) must use one of:
  - `MIT`
  - `Apache-2.0`
  - `BSD-2-Clause`
  - `BSD-3-Clause`
  - Every third-party file in `files` must declare its own `license` in `component.json` and be credited in root `NOTICE`.
- **Stage as canvas (layering boundary)**:
  - The play stage and sandbox host act only as a canvas providing foundational SDK capabilities; never assume or request changes to shared stage behaviour that would affect other cards.
  - Build gameplay UI and higher-level wrappers (such as an in-game model picker, HUD controls, or turn bars) inside `community/*` components on top of existing SDK capabilities, letting each card decide placement and styling.
  - If a component needs a foundational capability the stage does not yet expose, request that base capability rather than building UI into the stage.
- **Dependencies**:
  - No component has to use `game-core`, and a different core or engine is welcome. If yours uses it, prefer `official/game-core` (e.g. `"official/game-core": "^1.0.0"`) when the stable interface is sufficient. This lets card authors pair the stable official core with community components without installing two copies of `game-core`.
  - Depend on `community/game-core` only when your component genuinely requires an API that has not yet been synced to `official/game-core`.
  - Every declared dependency in `requires.components` must already be published in the `official` or `community` catalog.
- **Security & anti-theft boundaries (reject on violation)**:
  - **Self-contained, no external network calls**: Component code (`.js`, `.mjs`, `.cjs`, `.html`, `.css`) must not call external hosts or load remote scripts (`fetch`, `import`, `WebSocket`, `EventSource`, `importScripts`, `src`, or `href` pointing to `http://`, `https://`, or `//` will fail CI).
  - **No private card content**: Never include another author's private card settings, Lorebooks, prompts, rules, or unlicensed media.
  - **Immutable published versions**: Once a version is listed in `main`'s `hearthroom-index.json` or tagged as `<name>@<version>`, never change its files under the same version number. Always bump SemVer (e.g. `1.0.0` → `1.0.1` or `1.1.0`).
- **Size and format limits**:
  - Entry file (`entry`): ≤ **2 MiB**
  - Total package `files`: ≤ **20 MiB**
  - `cover` and `screenshots` (up to 4): PNG, JPEG, or WebP, ≤ **512 KiB** each
  - Each `README*.md`: ≤ **64 KiB** (plain Markdown only; embedded HTML renders as text)
  - `agentGuide` (`AGENTS.md`): ≤ **64 KiB**

## 2. Required Directory Structure

```text
components/<name>/
├── component.json        # Required: component manifest (component.schema.json)
├── AGENTS.md             # Required: agent-facing API & wiring guide (referenced by agentGuide)
├── README.md             # Required: catalog detail page README (English recommended)
├── README.zh-Hant.md     # Recommended: Traditional Chinese (optional: zh-Hans, en, ja, ko)
├── dist/
│   └── index.mjs         # Required for core/engine-adapter/ui/library: built bundle
├── src/                  # Recommended: source files when dist/ is built
├── test/
│   └── *.test.mjs        # Required: automated tests run by `npm test`
└── media/
    ├── cover.webp        # Required: catalog tile cover (16:9, 1600×900 WebP, ≤ 512 KiB)
    └── preview.webp      # Required for visual components: live 16:9 screenshot (1600×900 WebP, ≤ 512 KiB)
```

### `component.json` Checklist

- `id`: `"community/<name>"`
- `version`: strict SemVer (e.g. `"1.0.0"`)
- `kind`: `"core"` | `"engine-adapter"` | `"ui"` | `"library"` | `"template"` | `"asset-pack"` (use `"library"` for headless code libraries)
- `engine`: `"phaser"` | `"three"` | `"godot"` | `"dom"` | `"none"`
- `license`: one of the 4 allowed SPDX IDs
- `authors`: non-empty unique array of author names
- `title`, `summary`: localized objects containing at least `zh-Hant` and `en` (adding `zh-Hans`, `ja`, `ko` is recommended). Follow [Names and summaries](#names-and-summaries)
- `keywords`: optional array (≤ 20 items, ≤ 40 chars each) so agents can find it via `hearthroom component search`
- `rating`: `"G"` | `"P"` | `"PG12"` | `"PG15"` | `"R"` matching actual content and screenshots
- `cover`: e.g. `"media/cover.webp"`; `screenshots`: e.g. `["media/preview.webp"]` (headless libraries may use `["media/cover.webp"]`)
- `requires`: `{ "protocol": 1, "capabilities": [...], "components": { ... } }` (list only what the component really uses; if it uses the game core, prefer `"official/game-core"`)
- `entry`: relative path to main module (e.g. `"dist/index.mjs"`)
- `files`: populated automatically by `hearthroom component submit` (do not hand-calculate SHA-256 digests)
- `provides`: `{ "commands": [], "events": [], "contexts": [], "tools": [], "variables": null }`
- `saveVersion`: positive integer (`1` by default; increment when save format changes)
- `agentGuide`: `"AGENTS.md"`

### Names and summaries

Authors choose components from a list, so the name has to say what they get. `npm test` checks the items marked *(checked)*.

**The test for any name**: could an author who has never seen your code say what the component does, from the name alone? This is the rule behind Go's [package names](https://go.dev/blog/package-names) and the [Google C++ Style Guide](https://google.github.io/styleguide/cppguide.html#Naming), and it applies here to both the ID and the title.

**`<name>` in the ID**

- Lowercase words joined by hyphens, starting and ending with a letter or digit *(checked)*. Use plain nouns for what it provides: `particle-fx`, `virtual-input`, `wait-stage`.
- Prefer a clear name to a short one. Abbreviate only what most game authors already know, such as `rpg`, `fx` or `sfx`; never drop letters from a word.
- Do not use words that fit any component: `util`, `utils`, `common`, `misc`, `helper`, `helpers`, `shared`, `stuff` *(checked)*. If nothing more precise fits, the component probably does too many things; split it.
- `-ui` and `-kit` say how it is built, not what it is. Name the screen or the job instead.
- Do not repeat what the path already says: no `community-`, `hearthroom-`, `component` or `game-component`.
- Components that belong together share the first word: `engine-phaser`, `engine-three`, `engine-godot`.
- An ID cannot change after it is published. Decide it before the first pull request. Components already published keep the IDs they have.

**`title`**

- The title has to pass the same test as the ID: an author who reads only the title can say what the component does. Name the job, not just the topic: 「擲骰檢定」 rather than 「骰子」.
- A short noun phrase for what the author gets: 「擲骰檢定」 *Dice checks*, 「遊戲頂欄」 *Game top bar*. Not a sentence, a slogan or a list of features.
- At most 14 characters in `zh-Hant` and `zh-Hans`, 16 in `ja` and `ko`, and 32 in `en` *(checked)*. Two things joined by "and" is the most a title should carry.
- No ID, version number or closing punctuation *(checked)*. No two components share a title in the same language *(checked)*.
- Use one word for one thing across related components and all their files. Look at the titles already in the catalog and use the word they use.
- Each language gets the name an author there would search for, not a word-for-word translation. The H1 of each README matches the title in that language.

**`summary`**

- One or two sentences on what the author can do with it. Leave out function names, option names and how it works inside; those belong in the README and `AGENTS.md`.
- Put other words people search for in `keywords`, in every language you support, rather than in the title.

| Avoid | Prefer | Why |
|---|---|---|
| 高效能粒子特效渲染解決方案 | 2D 粒子特效 | Says what it is, without the pitch |
| Dice rolling, checks, and result display | Dice checks | Features go in the summary |
| `sfx-synth` 音效工具 v2 | 音效合成器 | The ID and version are already shown |
| `common-ui`, `game-utils` | `wait-stage`, `particle-fx` | Says which screen, which job |
| 骰子 | 擲骰檢定 | A topic does not say what the component does |
| `ptcl-fx` | `particle-fx` | Nobody searches for dropped letters |

## 3. README and Screenshot Standard (`engine-phaser` Style)

Component detail pages render `README.md` (or the visitor's `README.<lang>.md`) and `screenshots`. Follow this exact structure:

1. **H1 title**: Clear component name.
2. **Opening (1–2 short paragraphs)**: State plainly what the component does, what state it owns or leaves to `game-core`, and what boilerplate it handles for the author.
3. **When to use it** (`**When to use it**:` / `**什麼時候用**：`): One sentence on when to pick it, and one sentence on when not to use it or what to pick instead.
4. **Live screenshot + italic caption**:
   ```markdown
   ![Real scene rendered with community/my-widget.](media/preview.webp)

   *Real scene rendered with `community/my-widget`.*
   ```
   - Use **16:9 (1600×900 recommended) WebP, ≤ 512 KiB** showing the component running for real. Text must be legible with no clipping, overlap, or edge collision.
   - Include the same image in `component.json`'s `screenshots` array.
   - For headless libraries without UI, embed `media/cover.webp` with a clear capability visual.
5. **`## Install`**:
   ```sh
   hearthroom component add community/<name> --dir my-game
   hearthroom media manifest my-game
   ```
   Mention the install path (`assets/components/community/<name>@<version>/`) and remind authors to map entry files to short asset-manifest keys so future upgrades do not break imports.
6. **`## Minimal example`**: Short, runnable snippet importing through `url(key)` from the card's asset manifest (no hard-coded URLs).
7. **`## API`**: Concise tables for entry functions, options/parameters, callbacks, and returned methods.
8. **`## FAQ`**: 3–5 concrete gotchas and answers. **Never include roadmap, TODO, or wishlist sections**—document only what actually ships in this version.
9. **Localized READMEs (optional)**: If providing `README.zh-Hant.md`, `README.zh-Hans.md`, `README.en.md`, `README.ja.md`, or `README.ko.md`, write naturally in each language rather than doing literal sentence-by-sentence translation.

### Writing `components/<name>/AGENTS.md`

`hearthroom component guide` fetches your component's `AGENTS.md` directly for downstream card-building agents. Keep it ≤ 64 KiB and include: exact exports and TypeScript-like signatures, required lifecycle hooks and error events, determinism/state invariants, and a minimal copy-ready wiring example.

## 4. Step-by-Step Submission Workflow

1. **Fork and branch from latest `main`**:
   ```bash
   git clone https://github.com/<your-account>/components-community.git
   cd components-community
   git remote add upstream https://github.com/hearthroom/components-community.git
   git fetch upstream
   git checkout -b feat/<name>-v<version> upstream/main
   ```
2. **Add component files and register in `hearthroom-source.json`**:
   - Place files under `components/<name>/`.
   - Add `"components/<name>"` to `"components"` in root `hearthroom-source.json` (skip if updating an existing component).
   - Add third-party attributions to root `NOTICE` if any bundled file is not original work.
3. **Run automated tests**:
   ```bash
   npm test
   ```
   Every component should ship automated tests under `components/<name>/test/*.test.mjs`. If the component touches game state or RNG, verify deterministic replay.
4. **Pack and run the exact CI checks locally**:
   ```bash
   # Recalculates files[].bytes / sha256, updates hearthroom-index.json, checks online dependencies
   hearthroom component submit --to community components/<name>

   # Runs the exact check enforced by GitHub Actions CI (including immutable version check)
   hearthroom component pack --check --catalog --target community --base "$(git rev-parse upstream/main)"
   ```
   Both commands must exit with code `0`.

   Then try it the way an author gets it: copy only the files listed under `files` in `component.json` to an empty folder and follow your README there. Tests that run next to your source cannot notice a file missing from that list. `components/template-hd2d-scene/test/start.test.mjs` shows one way to automate this.
5. **Commit and open a Pull Request**:
   - Keep one PR scoped to one component addition or version bump. (If component B depends on new component A, merge and publish A first.)
   - Commit all component files plus the updated `components/<name>/component.json` and root `hearthroom-index.json`.
   - Push to your fork and open a PR against `hearthroom/components-community` `main`. Fill out every section of the PR template.
   - **Updating someone else's component**: Open a PR just like your own, and `@`-mention the component's owner (`OWNERS.md`). Their agreement and passing checks are enough; a community maintainer then approves and merges.

## 5. What Happens After Approval

Once CI (`source` and `test`) is green and a community maintainer approves and merges your PR to `main`, GitHub Actions automatically:
1. Creates and pushes the immutable release tag `<name>@<version>` pointing to the merged `main` commit;
2. Indexes the updated source metadata and new component release into the platform catalog using the same pipeline as the official source;
3. Verifies durable readback so authors can immediately run `hearthroom component add community/<name>`.
