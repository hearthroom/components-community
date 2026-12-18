# Chat skill checks and visual dice roller

This component (`community/chat-check-roll`) brings deterministic tabletop RPG skill checks (`d20`, `d100`, `2d6`, and opposed or custom-table rolls) to text-adventure cards. Code resolves the check behind an information firewall (keeping secret target numbers and untriggered traps inside script memory), plays a rolling dice animation, and sends only the verified outcome line back to chat so the AI narrates actual consequences without fudging rolls.

All card labels come built in across five languages, follow the host chat theme in light and dark modes, and respect reduced-motion preferences automatically.

**When to use it**: Choose this when a text-adventure or TRPG card needs a visual dice-check card (`d20`, `d100`, `2d6`, or opposed tables), advantage/disadvantage modifiers, and hidden difficulty checks. If you only need headless RNG math (weighted drops, pity counters, card decks, or raw dice formulas) with no UI card, use `community/game-rng-kit` directly.

![Visual dice-check card with modifiers and verified outcome rendered by community/chat-check-roll.](media/preview.webp)

*Visual dice-check card with modifiers and verified outcome rendered by `community/chat-check-roll`.*

## Install

```sh
hearthroom component add community/chat-check-roll --dir my-card
hearthroom media manifest my-card
```

This also installs `community/game-rng-kit` and has no dependency on `official/game-core`. After running the second command, give `dist/index.mjs` a short key (such as `chat-check-roll`) in your asset manifest.

## Minimal example

```js
const { createCheckRoller } = await import(url('chat-check-roll'));

const roller = createCheckRoller({
  seed: 'antiques-night-1',
  sdk,
  sfx,   // optional: community/sfx-synth
  juice, // optional: community/game-juice
});

roller.mount(container, {
  label: 'Lockpicking',
  system: 'd20',
  stat: 3,
  statLabel: 'DEX',
  modifiers: [{ label: 'Rusted pick', value: -1 }],
  dc: 14,
  firewall: true,
  triggers: {
    success: { effect: 'The lock clicks open', stateDelta: { doorOpen: true } },
    failure: { effect: 'Trap not triggered' },
    critFailure: { effect: 'Needle trap springs', stateDelta: { hpDelta: -4 } },
  },
}, {
  onRoll: ({ internal }) => applyLocalState(internal.stateDelta),
});

sdk.on('dispose', () => roller.destroy());
```

## API

### `createCheckRoller(options)` and `mountCheckCard(options)`

`createCheckRoller` manages a shared deterministic RNG stream, public check history, and mounted cards. `mountCheckCard` mounts a single dice card directly.

| Parameter | Where | Required | Description |
|---|---|---|---|
| `seed`, `rng` | Both | No | Seed string or seeded RNG stream used for deterministic rolls |
| `sdk` | Both | No | Used to detect locale, fill input drafts, or send the result synchronously on click |
| `sfx`, `juice` | Both | No | Optional `community/sfx-synth` and `community/game-juice` instances for tier-matched sound and shake |
| `locale`, `copy` | Both | No | Override locale or any string in `CHECK_ROLL_TEXT` |
| `maxHistory` | `createCheckRoller` | No | Maximum public check entries retained in `roller.history` |
| `container` | `mountCheckCard` | Yes | Target DOM element for the dice card |
| `check`, `resolution` | `mountCheckCard` | Yes | Check specification to roll on click, or an already resolved check result |
| `allowReroll`, `fillInput` | `mountCheckCard` | No | Allow re-rolling, or fill `sdk.input` instead of sending immediately |
| `onRoll`, `onSend`, `onFill` | `mountCheckCard` | No | Callbacks receiving `{ publicResult, promptText, internal }` |

### Pure check engine and supported systems

`resolveCheck(spec, { rng?, seed?, locale?, copy? })` evaluates a check without touching the DOM and returns `{ publicResult, promptText, internal }`. `formatCheckPrompt(resolution, { locale?, copy?, marginMode? })` formats the localized chat line (`marginMode`: `'band'`, `'exact'`, or `'none'`).

| `spec.system` | Rules supported |
|---|---|
| `'d20'` | `1d20`, `'advantage'` (`2d20kh1`), `'disadvantage'` (`2d20kl1`), natural 20 / 1 criticals, optional `partialMargin` |
| `'d100'` | Roll-under skill check with `'regular'`, `'hard'` (1/2), and `'extreme'` (1/5) thresholds, `bonusDice` / `penaltyDice` (`0`–`3`), `<50` fumble at `96`–`100` and `>=50` at `100` |
| `'2d6'` | Tiered bands (`6-` failure, `7`–`9` partial, `10+` success), advantage (`3d6kh2`), disadvantage (`3d6kl2`), optional `12+` / `2` criticals |
| `'opposed'` | Contested roll against a hidden opponent (`opponentExpr` + `opponentStat`) or a custom outcome `table` |

### Returned objects and constants

| Member / Export | Description |
|---|---|
| `roller.roll(spec)` | Resolves a check on the roller's RNG stream and appends `publicResult` to `roller.history` |
| `roller.mount(container, spec, cardOptions?)` | Mounts a dice card bound to the roller and returns `{ element, roll, result, destroy }` |
| `roller.formatPrompt(resolution, options?)` | Formats a check outcome in the roller's active locale |
| `roller.destroy()` | Destroys all mounted cards managed by the roller |
| `CHECK_SYSTEMS`, `CHECK_STANCES`, `CHECK_TIERS`, `CHECK_TIER_FEEDBACK`, `CHECK_ROLL_CSS_VARS`, `CHECK_ROLL_TEXT`, `checkRollLocale` | System/tier enums (`'critSuccess'`, `'success'`, `'partial'`, `'failure'`, `'critFailure'`), audio-visual pairings, CSS variables, and locale helpers |

## FAQ

**Can players deduce a hidden `dc` from the total and the margin shown in chat?**
Not with the default `firewall: true`. Hidden `dc`, `threshold`, `opponentStat`, custom `table`, and untriggered `triggers` stay inside `internal` (never entering `publicResult` or `promptText`), and `marginMode` defaults to `'band'` rather than `'exact'` so players cannot add or subtract to reconstruct the target number.

**Does the tumbling dice animation consume numbers from the gameplay RNG?**
No. Visual tumbling runs on an isolated animation loop and never reads your gameplay `rng`. When used inside `official/game-core`, resolve the check in your command with `resolveCheck(spec, { rng: ctx.rng })` and pass `{ resolution }` to `mountCheckCard`.

**Why should sending to chat use the card's built-in send button?**
`sdk.message.send(promptText)` must run synchronously inside a user click gesture. The built-in button invokes it directly on click without an `await` in between; if you prefer letting players edit before sending, pass `fillInput: true`.

**Does this component make AI calls or read private card settings?**
No. It runs locally in the card, makes zero AI calls of its own, and never reads private card definitions or Lorebooks.
