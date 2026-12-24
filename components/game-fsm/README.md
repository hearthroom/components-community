# Turn phases and cooldowns

Manages which phase the game is in, what can be done in that phase, and how many turns a skill still has to wait. You write down the phases and how they change, and it can then block actions that should not happen.

It only makes the decisions. It draws nothing on screen and does not remember the current phase for you; phases and cooldowns live in your game state and are saved with it.

**When to use it**: Turn-based games with a fixed flow, such as “draw, act, enemy turn”, or skills that need a few turns before they can be used again. A small game with a single screen where everything can be pressed at any time does not need it. Cooldowns are counted in turns. For a countdown in seconds, keep time yourself.

![Turn phases controlled by game-fsm: only the actions available now are lit, and Slam is still on cooldown](media/cover.webp)

*Turn phases controlled by game-fsm: only the actions available now are lit, and Slam is still on cooldown*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/game-fsm --dir my-game
hearthroom media manifest my-game
```

Then connect three files. You do this once per card, not once per component.

1. `rules.json`: if the card has none, use the whole file from the minimal example. If it has one, add the `game-launch` rule to `rules` and set `pageMode` to `sandbox`. If it was `classic`, check your existing styles afterwards.
2. `welcome.md`: add a line with `⟦hearthroom-game-launch⟧`. Players do not see it. Add it to each alternate opening too.
3. `assets/game/main.mjs`: your code, written like the minimal example. If the example also has files in `contexts/` or a tool for `card.json`, add those too.

When the files are in place, refresh the asset list and open the preview. Do this again whenever you add, change or remove a file under `assets/`:

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

The error `Cannot read properties of undefined (reading 'url')` means the asset list has not been refreshed. If the opening shows `⟦hearthroom-game-launch⟧`, first make sure `rules.json` has the `game-launch` rule, then refresh the asset list. Check an existing card with `hearthroom card check`; `game check` is only for cards made with `game init`.

New to the `hearthroom` command? See the [install guide](https://cli.hearthroom.club/guides/install/).

## Minimal example

These steps start from an empty folder and give you something running in the local preview. No credits are used.

**1. Create a card and install the component.**

```sh
hearthroom game init my-game --engine dom --language en
hearthroom component add community/game-fsm --dir my-game
```

**2. Replace the whole of `my-game/rules.json`.** This rule starts your code and only needs to be written once.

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

**3. Create `my-game/assets/game/main.mjs` with this code.**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { defineFsm, createTimers, setTimer, getTimer, isTimerReady, tickTimers } = await use('game-fsm');

  const phases = defineFsm({
    initial: 'player',
    states: {
      player: { allowedCommands: ['attack', 'slam'], on: { NEXT: 'enemy' } },
      enemy: { allowedCommands: ['enemyTurn'], on: { NEXT: 'player' } },
    },
  });

  const command = (name, check, apply) => ({
    description: name,
    schema: { type: 'object', additionalProperties: false },
    validate: (state) => phases.validateCommand(state.phase, name) ?? check(state),
    apply(state) {
      apply(state);
      state.phase = phases.transition(state.phase, 'NEXT', state);
      return [{ type: name }];
    },
  });

  const game = createGame({
    id: 'fsm-demo',
    saveVersion: 1,
    initial: () => ({ phase: phases.initial, enemyHp: 30, cooldowns: createTimers() }),
    commands: {
      attack: command('attack', () => null, (state) => { state.enemyHp -= 3; }),
      slam: command('slam', (state) => (isTimerReady(state.cooldowns, 'slam') ? null : 'Slam is still on cooldown'), (state) => {
        state.enemyHp -= 9;
        setTimer(state.cooldowns, 'slam', 2);
      }),
      enemyTurn: command('enemyTurn', () => null, (state) => { tickTimers(state.cooldowns); }),
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<h2></h2><p></p><button data-do="attack">Attack</button> <button data-do="slam">Slam</button> <button data-do="enemyTurn">Enemy acts</button><p></p>';
  const [title, info, , , , note] = root.children;

  const names = { player: 'Player turn', enemy: 'Enemy turn' };
  const render = () => {
    title.textContent = names[game.state.phase];
    info.textContent = `Enemy HP ${game.state.enemyHp} · Slam ${getTimer(game.state.cooldowns, 'slam')}`;
  };
  game.on('state:change', render);
  for (const button of root.querySelectorAll('button')) {
    button.style.minHeight = '44px';
    button.onclick = () => {
      const result = game.dispatch(button.dataset.do, {});
      if (result.ok) game.save.checkpoint();
      note.textContent = result.ok ? '' : result.error;
    };
  }
  render();
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code. `manifest` is the asset list, passed on to `game-core`. `game-core` is already installed when you create a new card.

Three calls matter most: `validateCommand` checks the phase before an action, `transition` moves to the next phase, and `tickTimers` takes one turn off the cooldowns.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** The heading reads “Player turn”. Press “Slam”: enemy HP drops to 21 and the enemy turn begins. Press “Attack” now and a line in English appears below, saying it cannot be used in this phase. Press “Enemy acts” to return to the player turn, then press “Slam” again: it says it is still on cooldown.

## API

### Phases

`defineFsm({ initial, states })` builds the flow. `initial` is the first phase, and `states` describes each one:

| Field | Description |
|---|---|
| `allowedCommands` | Names of the actions allowed in this phase. `['*']` allows everything; leaving it out allows nothing. |
| `on` | Which event leads to which phase, such as `{ NEXT: 'enemy' }`. |

A phase change can have a condition: `{ target: 'win', guard: (state) => state.enemyHp <= 0 }`. Given a list, the first one that matches, from top to bottom, is used.

| Member | Description |
|---|---|
| `validateCommand(phase, name)` | Returns `null` if the action is allowed, or the reason if not. Put it straight into the `validate` of a `game-core` command. |
| `transition(phase, event, state)` | Returns the name of the next phase, and throws if the change is not possible. |
| `can(phase, event, state)` | Whether the change is possible: `true` or `false`. |
| `allowsCommand(phase, name)`, `allowedCommands(phase)` | Whether an action is allowed, and which actions are. Use them to turn buttons on and off. |
| `availableEvents(phase, state)` | The events that can happen now. |
| `hasPhase(name)`, `isTerminal(phase)` | Whether the phase exists, and whether it is a final one (nothing comes after it). |
| `initial`, `phases` | The first phase, and the names of all phases. |

### Cooldowns and countdowns

Cooldowns are a plain object, such as `{ slam: 2 }`. An entry is removed when its time is up. Only `setTimer`, `tickTimers` and `clearTimer` change the object directly.

| Function | Description |
|---|---|
| `createTimers(initial?)` | Creates one. |
| `setTimer(timers, key, turns)` | Sets how many turns to wait. 0 clears it. |
| `getTimer(timers, key)` | Turns left, or 0 if there is no entry. |
| `isTimerReady(timers, key)` | Whether it can be used yet. |
| `tickTimers(timers, turns?)` | Counts every entry down, by 1 turn unless you say otherwise. Returns the names that ran out this time. |
| `clearTimer(timers, key)` | Removes it at once. Returns `true` if something was removed. |

## Errors

If the flow is written wrong, `defineFsm` throws a `TypeError` straight away:

| Message | Cause and fix |
|---|---|
| `FSM initial phase "…" must exist in states` | The phase named in `initial` does not exist. |
| `Transition from "…" on "…" points to unknown target "…"` | The name of the phase to change to is misspelled. |
| `Transition guard on "…" must be a function` | `guard` must be a function. |
| `… cannot use reserved property name "…"` | Names such as `constructor` cannot be used. |

Errors thrown while the game runs:

| Message | Cause and fix |
|---|---|
| `Event "…" is not allowed in phase "…"` | This phase does not have that event. Check with `can()` first. |
| `Transition from "…" on "…" blocked by guard` | The condition is not met. |
| `Unknown phase "…"` | The phase you passed in does not exist. A common cause is that `phase` was never stored in the state. |
| `Timer turns must be a non-negative safe integer` | The number of turns must be a whole number, 0 or higher. |
| `timers must be a plain object` | The cooldown data is missing, or something else was passed in. |

`validateCommand`, `can` and `allowsCommand` do not throw.

## Limits and FAQ

**Where should the phase be stored?**
In the game state, such as `state.phase`. This component does not remember it, so loading a save and replaying both return to the right phase.

**With a cooldown of 2, how long is the actual wait?**
It depends on where you call `tickTimers`. The example counts down by 1 when the enemy acts, so after a Slam you wait out one player turn and can use it again on the next.

**Can a `guard` use random numbers?**
No. It may be called many times, and a replay would give different results. Decide with `rng` inside a command first, store the outcome in the state, and let the `guard` read it.

**What if players see the reason in English?**
The reason from `validateCommand` is meant for development. On screen, disable buttons with `allowsCommand`, or write your own message.
