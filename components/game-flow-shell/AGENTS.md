# Title, Pause, Result & Loading Screens (`community/game-flow-shell`)

## 1. When to use / Do NOT use
- Use when: your game needs standard overlay screens for asset loading, start/continue title (with rules and difficulty), pause menu (with restart confirm and save code export/import), and victory/defeat/complete result cards.
- Do NOT use when: you need the in-play 44px top header or components drawer (use `community/game-hud-kit`), system chat-return / capability barriers (use `community/game-barrier`), or turn-phase logic (use `community/game-fsm`).

## 2. Minimal wiring (copy-paste ready)
```js
const url = (key) => manifest.assets[key].url;
const { createFlowShell } = await import(url('game-flow-shell'));

const shell = createFlowShell({
  container: stageRoot,
  game, // optional: auto-wires game.save slots/restore/export/import & game.assets.preload
  sdk,  // optional: reads sdk.user.get().locale
  title: 'Harbor Tactics',
  subtitle: 'Clear 3 waves before hull reaches zero',
  rules: ['Pick a skill on your turn', 'Watch skill cooldowns', 'Defeat all enemies to win'],
  difficulties: [{ id: 'normal', label: 'Normal' }, { id: 'hard', label: 'Hard' }],
  onStart: ({ mode, difficulty }) => { if (mode === 'new') startFreshRun(difficulty); render(); },
  onRestart: () => { startFreshRun(shell.difficulty); render(); },
  onPauseChange: (paused) => { setGamePaused(paused); },
  onSaveImport: () => { render(); },
});
game.on('state:change', () => render()); // keeps UI in sync on restore, save-code import, and commands

await shell.loadAssetGroup('boot', { tips: ['Tip: heavy skills have a 2-turn cooldown'] });
shell.showTitle();
// Later when game ends:
// shell.showResult({ outcome: 'victory', grade: 'S', stats: [{ label: 'Score', value: 420 }], shareText: 'Harbor Tactics S 420' });
```

## 3. Core API & CSS custom properties
- `createFlowShell(options)` -> frozen API:
  - Read-only state: `shell.screen` (`'none' | 'loading' | 'title' | 'pause' | 'result'`), `shell.paused`, `shell.difficulty`.
  - `shell.showLoading({ tip?, progress? })`: show/update loading bar (`progress`: `0..100` or omitted for indeterminate).
  - `shell.loadAssetGroup(group, { tips?, tipIntervalMs?, loader?, onLoaded?, waitForRetry? })`: preload `game.assets.preload(group)` with rotating tips and retry on failure (`waitForRetry: true` keeps the promise pending until retry succeeds).
  - `shell.showTitle()`: shows Continue + New Run automatically when `game.save.slots()` is non-empty (or `canContinue` is true).
  - `shell.openPause()` / `shell.closePause()`: fires `onPauseChange(true/false)` symmetrically; `Escape` or backdrop click closes pause (yields automatically to higher `game-barrier`, `game-hud-kit`, and `virtual-input` overlays); save-code import fires `onSaveImport()` after `game.save.import()` succeeds.
  - `shell.showResult({ outcome: 'victory' | 'defeat' | 'complete', headline?, grade?, stats, summary?, shareText? })`: plain-text `summary` and one-click `shareText` copy with clipboard fallback.
  - `shell.hideAll()`, `shell.setGame(nextGame)` (rebind when creating a new `game` instance in `onStart`/`onRestart`—do not destroy/recreate `shell` inside `onStart`), `shell.setLocale(locale)`, `shell.destroy()`.
- `FLOW_CSS_VARS`: `--hr-flow-bg`, `--hr-flow-backdrop`, `--hr-flow-surface`, `--hr-flow-fg`, `--hr-flow-muted`, `--hr-flow-border`, `--hr-flow-accent`, `--hr-flow-accent-fg`, `--hr-flow-danger`, `--hr-flow-font`, `--hr-flow-radius`, `--hr-flow-top-offset`.
- `FLOW_TEXT`, `flowLocale(locale)`, `OUTCOMES`, `normalizeProgress`, `hasAvailableSave`, `copyPlainText`.

## 4. Non-negotiable rules & gotchas
- **Coexists with host & sibling overlays**: styles live in `@layer hr-comp` at `z-index: 18` (below `game-barrier` 20 and `game-hud-kit` drawer 30), automatically yields to `--hr-game-strip-h` and the bottom-left capsule, and never adds model pickers, credit estimates, caps, or "free" labels. When pairing with `community/virtual-input`, pass `onPauseChange: (paused) => input.setEnabled(!paused)` and `onOpenSettings: () => input.openSettings()`.
- **Pure presentation**: never consumes `ctx.rng` or mutates `game.state` directly; all user/AI strings (`summary`, `stats`, `rules`) render via `textContent` only.
- **Always call `shell.destroy()`** on unmount/dispose so window `Escape` listeners and loading timers are cleaned up.
- **Verify visually before publishing**: run `hearthroom game preview <card-dir> --theme both` to verify 390px phone and 1440px desktop in both dark and light themes with zero errors.
