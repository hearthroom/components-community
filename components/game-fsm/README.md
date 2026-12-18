# Turn Phases & Cooldown State Machine

This component (`community/game-fsm`) provides a finite state machine (splitting a game into explicit phases with allowed commands and guarded transitions) and deterministic turn-based cooldown timers. All runtime state lives as plain JSON inside `game.state` with zero closure state, so commands lock automatically during AI turns or after game over while staying 100% compatible with saves and replay hashes.

**When to use it**: Use this whenever a game has distinct turn phases (such as draw, player action, enemy response, and result), conditional win/loss branches, or turn-based skill cooldowns and buff durations stored in `game.state`. For title, pause, result, and loading overlays, use `community/game-flow-shell`. For deterministic card decks and seeded rolls, use `community/game-rng-kit`. For millisecond hitstop and screen feedback, use `community/game-juice`.

![Diagram of turn phases and cooldown timers in community/game-fsm.](media/cover.webp)

*Turn phase transitions and cooldown timer flow in `community/game-fsm`.*

## Install

```sh
hearthroom component add community/game-fsm --dir my-game
hearthroom media manifest my-game
```

Files land under `assets/components/community/game-fsm@<version>/`. Give `dist/index.mjs` a short key in your asset manifest (for example `game-fsm`) so future component upgrades do not require code changes.

## Minimal example

```js
const { defineFsm, createTimers, setTimer, isTimerReady, tickTimers } = await import(url('game-fsm'));

const combatFsm = defineFsm({
  initial: 'player',
  states: {
    player: {
      allowedCommands: ['fireball', 'end_turn'],
      on: {
        CAST: [
          { target: 'victory', guard: (state) => state.enemyHp <= 0 },
          { target: 'player' },
        ],
        END_TURN: 'enemy',
      },
    },
    enemy: {
      allowedCommands: ['enemy_act'],
      on: {
        RESOLVED: [
          { target: 'defeat', guard: (state) => state.hp <= 0 },
          { target: 'player' },
        ],
      },
    },
    victory: {},
    defeat: {},
  },
});

const gameDef = {
  id: 'harbor-duel',
  saveVersion: 1,
  initial: () => ({ phase: combatFsm.initial, hp: 20, enemyHp: 18, timers: createTimers() }),
  commands: {
    fireball: {
      schema: { type: 'null' },
      validate: (state) =>
        combatFsm.validateCommand(state.phase, 'fireball') ||
        (!isTimerReady(state.timers, 'fireball') ? 'Fireball is on cooldown' : null),
      apply(draft) {
        draft.enemyHp = Math.max(0, draft.enemyHp - 9);
        setTimer(draft.timers, 'fireball', 3);
        draft.phase = combatFsm.transition(draft.phase, 'CAST', draft);
        return [{ type: 'combat:fireball', phase: draft.phase }];
      },
    },
    end_turn: {
      schema: { type: 'null' },
      validate: (state) => combatFsm.validateCommand(state.phase, 'end_turn'),
      apply(draft) {
        draft.phase = combatFsm.transition(draft.phase, 'END_TURN', draft);
        return [{ type: 'phase:enemy' }];
      },
    },
    enemy_act: {
      schema: { type: 'null' },
      validate: (state) => combatFsm.validateCommand(state.phase, 'enemy_act'),
      apply(draft) {
        draft.hp = Math.max(0, draft.hp - 5);
        const expired = tickTimers(draft.timers);
        draft.phase = combatFsm.transition(draft.phase, 'RESOLVED', draft);
        return [{ type: 'combat:enemy', expired, phase: draft.phase }];
      },
    },
  },
};
```

`url(key)` resolves URLs from your card's asset manifest, and `gameDef` plugs directly into `createGame` from `official/game-core`.

## API

### `defineFsm(definition)`

Validates every phase, target, and guard at startup, rejects reserved prototype keys, and returns a frozen, stateless FSM definition. Each phase accepts `allowedCommands` (supporting `'*'` wildcard) and an `on` transition map whose targets can be a phase name string, `{ target, guard }`, or an ordered array of guarded branches (first matching guard wins).

### FSM object members

| Method / Property | Description |
|---|---|
| `initial`, `phases` | Initial phase name and frozen list of all declared phases |
| `hasPhase(phase)` | Returns `true` if `phase` is declared |
| `can(phase, event, state?)` | Checks whether triggering `event` in `phase` has a valid guarded transition |
| `transition(phase, event, state?)` | Returns the next phase name; throws on unknown phase, invalid event, or failing guards |
| `allowsCommand(phase, cmd)` | Returns whether `cmd` is permitted in `phase` (useful for disabling UI buttons) |
| `allowedCommands(phase)` | Returns a fresh array copy of commands allowed in `phase` |
| `validateCommand(phase, cmd)` | Returns `null` when allowed or an error message otherwise, fitting `game-core`'s `command.validate` |
| `availableEvents(phase, state?)` | Returns events currently enabled from `phase` for `state` |
| `isTerminal(phase)` | Returns `true` when the phase has no outgoing transitions (e.g., victory or defeat) |

### Turn cooldown timer helpers

| Function | Description |
|---|---|
| `createTimers(initial?)` | Creates a clean plain-JSON timer map (`Record<string, number>`), omitting zero entries |
| `setTimer(timers, key, turns)` | Sets a positive integer turn countdown; setting `0` deletes the key |
| `getTimer(timers, key)` | Reads remaining turns (`0` when unset or expired) |
| `isTimerReady(timers, key)` | Returns `true` when remaining turns are `0` |
| `clearTimer(timers, key)` | Removes a timer key immediately and returns `true` if it existed |
| `tickTimers(timers, delta = 1)` | Decrements active timers by `delta`, removes expired keys, and returns expired keys in deterministic lexicographical order |

## FAQ

**Why does the FSM not store `currentPhase` inside itself?**
`official/game-core` serializes `game.state` for checkpoints and verifies replay hashes. Keeping `phase` and `timers` in `game.state` while the FSM stays stateless guarantees saves, restores, and rewinds never drift out of sync.

**Can a `guard` function call `Math.random()` or mutate `state`?**
No. Guards should be pure reads of `state` returning a boolean. Keep all randomness (`ctx.rng`) and mutations inside `game-core` command `apply` handlers so replays hash identically.

**Why does `tickTimers` delete zero entries and sort expired keys?**
Removing zero entries keeps snapshots compact and identical to never-set timers, and lexicographical sorting ensures deterministic event payloads across runtimes.

**Can I use this for real-time 300ms attack windups or screen shake timers?**
No. This library tracks discrete turn counts only; use `community/game-juice` for frame-based animations, hitstop, or tweens.
