# Title, Pause, Result & Loading Screens

This component (`community/game-flow-shell`) provides the four standard overlay screens most finished game cards need: an asset loading bar, a title screen (start, continue save, difficulty picker, and rules), a pause menu (resume, restart confirmation, settings, and save code export/import), and a victory/defeat/complete result screen with one-click plain-text score sharing. While an overlay is open, background elements are marked `inert` so keyboard focus stays trapped inside the dialog, and dark/light themes, phone/desktop layouts, and five languages work out of the box.

**When to use it**: Use this whenever your game needs pre-run title, loading, mid-run pause, or post-run result screens without writing overlay boilerplate by hand. For the 44px in-play top bar or component drawer, use `community/game-hud-kit`. For system chat-return and capability barriers, use `community/game-barrier`. For turn-phase locking and cooldown logic, use `community/game-fsm`.

![Title screen of Lighthouse Guard rendered with community/game-flow-shell.](media/flow-shell-preview.webp)

*Title screen of Lighthouse Guard rendered with `community/game-flow-shell`.*

## Install

```sh
hearthroom component add community/game-flow-shell --dir my-game
hearthroom media manifest my-game
```

Files land under `assets/components/community/game-flow-shell@<version>/`. Give `dist/index.mjs` a short key in your asset manifest (for example `game-flow-shell`) so future component upgrades do not require code changes.

## Minimal example

```js
const { createFlowShell } = await import(url('game-flow-shell'));

const shell = createFlowShell({
  container: stageRoot,
  game, // optional: wires game.save slots/restore/export/import and game.assets.preload
  sdk,  // optional: reads player locale automatically
  title: 'Harbor Tactics',
  subtitle: 'Clear 3 waves before hull reaches zero',
  rules: [
    'Choose a skill on your turn',
    'Heavy skills enter a multi-turn cooldown',
    'Clear all enemy waves to win',
  ],
  difficulties: [
    { id: 'normal', label: 'Normal' },
    { id: 'hard', label: 'Hard' },
  ],
  onStart({ mode, difficulty }) {
    if (mode === 'new') startNewMatch(difficulty);
    renderGame();
  },
  onRestart() {
    startNewMatch(shell.difficulty);
    renderGame();
  },
  onPauseChange(paused) {
    setAudioPaused(paused);
  },
  onSaveImport() {
    renderGame();
  },
});

game.on('state:change', () => renderGame()); // keeps UI in sync on restore, save import, and commands

await shell.loadAssetGroup('boot', { tips: ['Guard raises a shield that absorbs the next enemy hit.'] });
shell.showTitle();
```

`url(key)` resolves URLs from your card's asset manifest, and `game` is an optional `createGame` instance from `official/game-core`.

## API

### `createFlowShell(options)`

Mounts the layered overlay shell inside `container` and returns a frozen controller object.

| Parameter | Required | Description |
|---|---|---|
| `container` | Yes | Host element where the shell mounts (`.hr-flow-root` and its overlay layer) |
| `onStart` | Yes | Called after clicking Start, New run, or Continue with `{ mode: 'new' \| 'continue', difficulty? }` |
| `onRestart` | Yes | Called after confirming Restart from Pause or clicking Play again on Result |
| `title` | No | Game title displayed on the title screen and as secondary context on pause/result |
| `subtitle` | No | Subtitle shown under the title |
| `rules` | No | Array of short rule strings (up to 3 shown on both the title screen and pause rules panel) |
| `difficulties` | No | Array of `{ id, label }` choices with keyboard arrow switching |
| `defaultDifficulty` | No | Initial difficulty `id` (defaults to the first entry) |
| `game` | No | `official/game-core` instance for save detection, auto-restore, save-code export/import, and asset preload |
| `sdk` | No | Card SDK; used to read `sdk.user.get().locale` when `locale` is omitted |
| `locale` | No | UI language (`zh-Hant`, `zh-Hans`, `en`, `ja`, or `ko`) |
| `onPauseChange` | No | Symmetrically invoked with `(paused: boolean)` whenever pause opens or closes |
| `onOpenSettings` | No | Adds a Settings button to title and pause; releases `.hr-vi` `inert` before firing |
| `onSaveImport` | No | Called after `game.save.import()` succeeds in the pause menu so you can re-render or clear timers |
| `canContinue`, `autoRestore`, `confirmRestart`, `showSaveTransfer`, `showBackToTitle`, `copy` | No | Optional toggles for Continue visibility, auto `save.restore()`, restart confirmation, save-code panel, back-to-title button, and copy overrides |

### Returned object

| Method / Property | Description |
|---|---|
| `showLoading({ tip?, progress? })` | Displays or updates the loading bar (`0..100`, or indeterminate when `progress` is omitted) |
| `loadAssetGroup(group, { tips?, tipIntervalMs?, loader?, onLoaded?, waitForRetry? })` | Preloads `game.assets.preload(group)` or a custom `loader` with rotating tips and retry on failure |
| `showTitle()` | Opens the title screen; automatically shows Continue + New run when `game.save.slots()` is non-empty |
| `openPause()`, `closePause()` | Opens or closes the pause menu; supports `Escape` and backdrop clicks |
| `showResult({ outcome, headline?, grade?, stats, summary?, shareText? })` | Shows a `victory`, `defeat`, or `complete` screen with stat cards, plain-text summary, and one-click share copy |
| `hideAll()` | Hides the active overlay, releases background `inert`, and restores focus |
| `setGame(nextGame)` | Rebinds a freshly created `game` instance without destroying and recreating `shell` |
| `setLocale(locale)` | Switches between the five supported locales live |
| `screen`, `paused`, `difficulty` | Read-only current state (`'none' \| 'loading' \| 'title' \| 'pause' \| 'result'`, boolean, selected id) |
| `destroy()` | Removes DOM nodes, window `Escape` listeners, and timers cleanly |

### Styling & helper exports

Override any of the 12 `FLOW_CSS_VARS` (`--hr-flow-bg`, `--hr-flow-backdrop`, `--hr-flow-surface`, `--hr-flow-fg`, `--hr-flow-muted`, `--hr-flow-border`, `--hr-flow-accent`, `--hr-flow-accent-fg`, `--hr-flow-danger`, `--hr-flow-font`, `--hr-flow-radius`, `--hr-flow-top-offset`) on your card root; unset variables follow the sandbox `--chat-*` dark/light palette. The module also exports `FLOW_TEXT`, `OUTCOMES`, `flowLocale`, `normalizeProgress`, `sanitizeOutcome`, `hasAvailableSave`, `formatResultStats`, and `copyPlainText`.

## FAQ

**Should I destroy and recreate `shell` when creating a new `game` instance inside `onStart` or `onRestart`?**
No. Call `shell.setGame(nextGame)` instead. Destroying and recreating `shell` inside `onStart` can leave the title overlay open over the new match.

**Why did the pause menu say the save code was imported while my screen still showed old values?**
`game.save.import()` updates state in memory and emits `state:change`. Subscribe via `game.on('state:change', render)` or pass your redraw function to `onSaveImport`.

**Does the pause `Escape` handler conflict with higher overlays or `community/virtual-input`?**
No. Styles live in `@layer hr-comp` at `z-index: 18` (below `game-barrier` at 20 and `game-hud-kit` drawers at 30), and `Escape` automatically yields when a higher overlay is open. When pairing with `community/virtual-input`, pass `onPauseChange: (paused) => input.setEnabled(!paused)` and `onOpenSettings: () => input.openSettings()`.

**Can `summary` on the result screen execute HTML from an AI narrator?**
No. All rules, stats, and summaries render strictly via `textContent`, and the shell never touches `ctx.rng` or mutates `game.state`.
