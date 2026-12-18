# AI wait stage & recovery

`community/wait-stage` turns the 2–30 second wait for an AI reply into an interactive staging area with live phase guidance (`preparing`, `summarizing`, `thinking`, `writing`), an elapsed timer after 3 seconds, rotating local banters, and clickable idle activities. When a turn fails inside a full-page or overlay card, it draws the platform's native recovery buttons (retry, switch model, switch lane) right inside your stage and invokes `sdk.generation.act` synchronously on tap.

All wait-stage activities run purely locally with zero AI calls and never touch `game-core` state or RNG. Styles follow the play page's light and dark themes, and all five languages (`en`, `zh-Hant`, `zh-Hans`, `ja`, `ko`) are built in.

**When to use it**: Choose this for visual-novel (ADV) shells, dialogue minigames, and full-page AI games that cover the default chat list and want engaging wait staging plus native failure recovery. On cards that already use `official/game-core` and `community/game-turn-ux`, `wait-stage` automatically yields recovery buttons to `community/game-turn-ux` and handles wait staging only; if you only want a compact single-line turn status bar without wait activities, use `community/game-turn-ux` alone.

![AI wait stage rendered with community/wait-stage showing phase progress, elapsed timer, banter, and local interactions.](media/preview.webp)

*AI wait stage rendered with `community/wait-stage`, showing summarizing progress, elapsed timer, custom stage slot, rotating banter, and local interactions.*

## Install

```sh
hearthroom component add community/wait-stage --dir my-card
hearthroom media manifest my-card
```

After running the second command, assign a short key (such as `wait-stage`) to `dist/index.mjs` in your asset manifest.

## Minimal example

```js
const { createWaitStage } = await import(url('wait-stage'));

const waitStage = createWaitStage({
  sdk,
  banters: {
    default: ['The crew is scanning the channel…', 'Steam rises from the teapot.'],
    summarizing: ['Compressing earlier chapters—longer stories take a little longer.'],
  },
  interactions: [
    { id: 'cheer', label: 'Cheer team', reply: 'Your teammate grins and raises a fist!' },
    { id: 'tea', label: 'Pour tea', reply: 'Warm tea poured.' },
  ],
});

const unmount = waitStage.mount(document.querySelector('#wait-slot'), {
  mode: 'card',
});

// Optional: show an instant local reaction the moment the player submits:
// waitStage.start('preparing', { preview: 'Roll succeeded! Bridge reacting…', previewMs: 2200 });

// Clean up when leaving:
// unmount(); waitStage.dispose();
```

## API

### `createWaitStage(options)`

Creates the wait-stage controller and returns a frozen object.

| Option | Required | Default | Description |
|---|---|---|---|
| `sdk` | No | `null` | Automatically binds `sdk.generation.get()`, `generation:phase`, `generation:outcome`, `conversation:switch`, and `dispose` |
| `game` | No | `null` | Optional `official/game-core` instance; reflects `turn:step` / `turn:done` / `turn:needs-attention` without touching `state` or `rng`. Passing `game` automatically disables `wait-stage` recovery buttons under `recovery: 'auto'` so `community/game-turn-ux` stays the single owner |
| `recovery` | No | `'auto'` | Controls whether `wait-stage` renders platform failure recovery buttons: `false` runs wait staging only; `'auto'` yields automatically when `game` is provided or `community/game-turn-ux` (`.hr-turn-bar`) is mounted in the document |
| `locale`, `copy` | No | Auto | Force a locale or override strings in `WAIT_TEXT` |
| `elapsedThresholdSec` | No | `3` | Seconds waited before displaying the elapsed timer |
| `rotateMs` | No | `3800` | Interval in milliseconds for rotating local banter lines |
| `banters` | No | `[]` | Array of lines or phase map (`{ default, preparing, summarizing, thinking, writing }`) |
| `interactions` | No | `[]` | Zero-cost clickable idle activities (`{ id, label, reply?, onTap? }`) |
| `onStateChange(state)` | No | — | Called whenever phase, timer, banter, interaction feedback, or outcome changes |
| `onInteraction(item, ctx)` | No | — | Called when a player clicks a local idle activity |

### Controller methods & exports

| Member | Description |
|---|---|
| `mount(container, { mode?, renderSlot? })` | Mounts the UI (`'card'`, `'overlay'`, or `'bar'`) and optional custom animation slot; returns an unmount function |
| `start(phase?, { since?, preview?, previewMs?, actorLabel? })` | Manually enters a wait state (ideal for instant local reaction on submit) |
| `setPhase(phase, since?)` / `stop()` | Updates the active wait phase or returns to `idle` |
| `setPreview(text, durationMs?)` | Shows a temporary lead-in reaction line before banter rotation resumes |
| `setOutcome(outcome)` / `dismissOutcome()` | Shows or hides a platform failure outcome card |
| `nextBanter()` / `triggerInteraction(id)` | Cycles banter or runs a local activity programmatically |
| `act(action)` | Synchronously invokes `sdk.generation.act(action)` inside the click task and maps refusal codes to readable copy |
| `getState()` / `dispose()` | Reads current snapshot or stops all timers and subscriptions |
| `createWaitStageCore`, `WAIT_PHASES`, `WAIT_TEXT`, `waitLocale`, `phaseCopy`, `mapActionError` | Headless core and localization helpers |

## FAQ

**Who renders retry/recovery buttons when used with `community/game-turn-ux`?**
Single-owner rule: whenever a card uses `official/game-core` and `community/game-turn-ux`, **failure recovery belongs exclusively to `community/game-turn-ux` (and `community/game-barrier`)**, and `community/wait-stage` handles wait-time staging only. With the default `recovery: 'auto'`, passing `{ game }` or mounting `.hr-turn-bar` in the same document suppresses `wait-stage` recovery buttons automatically (or pass `recovery: false` explicitly) so duplicate retry buttons never appear or double-hit the 3/min rate limit. Main-chat ADV cards without `game-core` let `community/wait-stage` own the native `sdk.generation.act` recovery buttons.

**Why must recovery buttons call `act(action)` directly inside a click handler?**
The platform only allows `sdk.generation.act` inside a trusted player click (otherwise it rejects with `UNAUTHORIZED`). `wait-stage` invokes `sdk.generation.act` synchronously on button click with no preceding `await`, and prevents duplicate clicks while an action is running.
