# Turn Phases & Cooldown State Machine (`community/game-fsm`)

## 1. When to use / Do NOT use
- Use when: your game has turn phases (draw, play, enemy, resolve, victory/defeat), needs to block out-of-phase commands, or tracks deterministic turn-based cooldowns / buff durations in `game.state`.
- Do NOT use when: you need visual start/pause/result/loading overlays (use `community/game-flow-shell`) or real-time millisecond animations/hitstop (use `community/game-juice`).

## 2. Minimal wiring (copy-paste ready)
```js
const url = (key) => manifest.assets[key].url;
const { defineFsm, createTimers, setTimer, isTimerReady, tickTimers } = await import(url('game-fsm'));

const fsm = defineFsm({
  initial: 'player',
  states: {
    player: {
      allowedCommands: ['cast_skill', 'end_turn'],
      on: {
        CAST: [{ target: 'victory', guard: (s) => s.enemyHp <= 0 }, { target: 'player' }],
        END_TURN: 'enemy',
      },
    },
    enemy: {
      allowedCommands: ['enemy_act'],
      on: { DONE: [{ target: 'defeat', guard: (s) => s.hp <= 0 }, { target: 'player' }] },
    },
    victory: {},
    defeat: {},
  },
});

// Inside GameDefinition:
// initial: () => ({ phase: fsm.initial, hp: 20, enemyHp: 18, timers: createTimers() })
// command.validate: (state) => fsm.validateCommand(state.phase, 'cast_skill') || (!isTimerReady(state.timers, 'nova') ? 'Skill on cooldown' : null)
// command.apply: (draft) => { setTimer(draft.timers, 'nova', 3); draft.phase = fsm.transition(draft.phase, 'CAST', draft); return [{ type: 'cast' }]; }
// enemy turn apply: const expired = tickTimers(draft.timers); draft.phase = fsm.transition(draft.phase, 'DONE', draft);
```

## 3. Core API
- `defineFsm(def)` -> frozen FSM object (zero internal mutable state):
  - `fsm.initial`: initial phase string.
  - `fsm.phases`: frozen array of declared phases.
  - `fsm.hasPhase(phase)`: boolean.
  - `fsm.can(phase, event, state?)`: boolean (evaluates guards without throwing).
  - `fsm.transition(phase, event, state?)`: returns next phase or throws a clear error on illegal phase/event/guard.
  - `fsm.allowsCommand(phase, commandName)`: boolean (`'*'` allows any command in that phase).
  - `fsm.allowedCommands(phase)`: fresh string array of allowed command names.
  - `fsm.validateCommand(phase, commandName)`: returns `null` when allowed or an error string (plugs straight into `game-core` `command.validate`).
  - `fsm.availableEvents(phase, state?)`: events whose guard currently passes.
  - `fsm.isTerminal(phase)`: true when the phase has no outgoing transitions.
- Deterministic JSON timers (`Record<string, number>`):
  - `createTimers(initial?)`, `setTimer(timers, key, turns)` (`0` removes key), `getTimer(timers, key)`, `isTimerReady(timers, key)`, `clearTimer(timers, key)`, `tickTimers(timers, delta = 1)` (returns newly expired keys in sorted order).

## 4. Non-negotiable rules & gotchas
- **Pure JSON state only**: store only `phase` (string) and `timers` (plain object) inside `game.state`—never store the `fsm` object in `game.state`.
- **Declare once at module scope**: `defineFsm()` validates all targets at boot so typos fail fast instead of mid-match.
- **Zero `Date.now` / `Math.random`**: timers advance strictly by integer turns inside `game-core` `command.apply` so snapshots and replay hashes stay 100% deterministic.
- **Verify visually before publishing**: run `hearthroom game preview <card-dir> --theme both` to check phone and desktop layout with zero console errors.
