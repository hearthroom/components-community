# Multiplayer turns and countdown

Coordinates sequential turns and simultaneous picks in a multiplayer room with a shared room countdown (`sdk.room.now()`), automatic timeout defaults, smooth lead handoff without running a step twice, personal offline recaps (`myMissedSteps`), and a no-human idle pause safeguard.

It only runs the turn clock and step settlement. It draws nothing on screen; pair it with `community/multiplayer-lobby` for countdown hold bars and offline recaps, or render `snapshot()` yourself.

**When to use it**: Multiplayer cards with timed speaking turns, simultaneous voting, secret night choices, or rounds with stand-in seats that should pause if no human is acting. Free-form group chat without turns does not need it—use `community/multiplayer-chat` alone.

![Timed multiplayer night turns across different roles, each showing whose turn it is and the shared countdown before automatic fallback](media/cover.webp)

*Timed multiplayer night turns across different roles, each showing whose turn it is and the shared countdown before automatic fallback*

## Install

To add it to a card you already have, install it first.

```sh
hearthroom component add community/multiplayer-turns --dir my-game
hearthroom media manifest my-game
```

Then connect three files once per card:

1. `rules.json`: set `pageMode` to `sandbox` and include the `game-launch` rule.
2. `welcome.md`: add a line with `⟦hearthroom-game-launch⟧` (and in each alternate opening).
3. `assets/game/main.mjs`: wire `createRoomTurns` like the minimal example below.

Refresh the asset list and open the preview whenever you change files under `assets/`:

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

New to the `hearthroom` command? See the [install guide](https://cli.hearthroom.club/guides/install/).

## Minimal example

**1. Create a card and install the component.**

```sh
hearthroom game init my-game --engine dom --language en
hearthroom component add community/multiplayer-turns --dir my-game
```

**2. Add the standard `game-launch` sandbox rule to `my-game/rules.json`.**

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "Launch game",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

**3. Create `my-game/assets/game/main.mjs`.**

```js
export async function start({ sdk, use }) {
  const { createRoomTurns } = await use('multiplayer-turns');

  const turns = createRoomTurns({
    sdk,
    secretPicks: true,
    defaultAction: () => ({ choice: 'pass' }),
    onStepComplete: (res) => console.log('Step resolved:', res),
  });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  turns.subscribe((snap) => {
    const sec = Math.ceil((snap.remainingMs?.() ?? 0) / 1000);
    root.textContent = `Step ${snap.stepId ?? '-'} · ${snap.status} · ${sec}s left · missed: ${snap.myMissedSteps.length}`;
  });

  if (sdk.capabilities?.().rooms && sdk.room.info() && sdk.room.lead.get()?.self) {
    const self = sdk.room.info().self;
    await turns.startStep({
      mode: 'simultaneous',
      actors: [{ id: 'p1', memberId: self }, { id: 'p2', memberId: null }],
      durationMs: 30_000,
    });
  }
}
```

**4. Refresh the asset list and preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

## API

### `createRoomTurns(options)`

| Option | Default | Description |
|---|---|---|
| `sdk` | required | Sandbox SDK (`protocol >= 2`, `capabilities().rooms === true`). |
| `hiddenInfo` | `false` | Enables `hideOffline: true` so public snapshots hide who timed out or was covered by a stand-in. |
| `secretPicks` | `false` | Keeps submitted choices hidden until the step settles (also defaults `hideSubmitted` to `true`). |
| `hideSubmitted` | `secretPicks` | Hides the `submitted` list while the step is active. |
| `defaultAction` | `() => null` | Fallback action applied by lead when an actor times out. |
| `idleRoundsBeforePause` | `1` | Consecutive full rounds with zero human actions before prompting/pausing (`null`/`0` to disable). |
| `idlePromptMs` | `15000` | Prompt duration on the shared room clock before entering `'paused'`. |
| `onStepComplete` | — | Callback invoked once per settled step with the final result. |
| `keyPrefix` | `'turns'` | Prefix for room data keys (`DEFAULT_KEY_PREFIX`). |

### Methods

| Method | Who can call | Description |
|---|---|---|
| `snapshot()` | Anyone | Player-safe view (`stepId`, `round`, `mode`, `status`, `submitted`, `picks`, `deadlineAt`, `remainingMs(at?)`, `canSubmit`, `myMissedSteps`, `idleStatus`, `paused`, `aiPaused`, `canResume`). |
| `leadState()` | Lead only | Complete step state on the lead device, including actual `sources` (`'human'\|'ai-takeover'\|'ai-seat'\|'timeout'`) and `timedOut` (`null` on other devices). |
| `startStep(spec)` | Lead only | Starts a `'sequential'` or `'simultaneous'` step with `actors` and `durationMs`. Throws `ROOM_PAUSED` while paused. |
| `submit(action, opts?)` | Acting player | Sends the player's action privately to lead (`to: 'lead'`). |
| `submitForAi(actorId, action, opts?)` | Lead only | Submits an action for a stand-in seat. Throws `ROOM_PAUSED` while paused. |
| `updateActorOwner(actorId, memberId, opts?)` | Lead only | Hands an actor over mid-step without resetting the deadline. |
| `completeRound()` | Lead only | Marks a round boundary to trigger no-human idle evaluation. |
| `resume()` | Any viewer | Dismisses the idle prompt or resumes from `'paused'` without revealing who clicked. |
| `clearRecap()` / `reset()` / `tick()` / `subscribe(fn)` / `destroy()` | Varies | Clears personal recap, resets turns, advances clock check, subscribes, or cleans up. |

## Errors

| Code | Cause and handling |
|---|---|
| `NOT_IN_ROOM` | Called outside an active room. Check `sdk.room.info()` first. |
| `NOT_ALLOWED` | Non-lead called `startStep()`, `submitForAi()`, or `completeRound()`. |
| `ROOM_PAUSED` | Lead called `startStep()` or `submitForAi()` while `idleStatus === 'paused'`. Wait for `resume()`. |
| `CONFLICT` | Concurrent room write lost an `ifVersion` race; lead reconciles automatically without double-settling. |

## Limits and FAQ

**What happens if the room lead disconnects right before a deadline?**
The next lead catches up queued messages first, keeps the exact same `deadlineAt` on the shared room clock, and settles the step only once. The timer never resets and the step never runs twice.

**What if a player submits right as their connection drops and reconnects after the deadline?**
The step has already settled by timeout or stand-in; the lead appends `{ reason: 'missed-deadline', lateSubmit: true, attemptedAction }` to that player's private `myMissedSteps` so your UI can explain why their move arrived too late.

**My card handles human moves directly via `sdk.room.send` instead of `turns.submit`.**
Pass `idleRoundsBeforePause: null` so `multiplayer-turns` does not mistake direct room messages for an idle round.
