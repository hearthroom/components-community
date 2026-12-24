# Separate memory per AI

Seat several AIs at one table, each remembering only what it saw and heard. You record everything that happens and mark who can see it. When an AI’s turn comes, it receives only what is new since last time and visible to it. That way an undercover player does not reveal things it should not know, and a long game does not need the whole record sent again each time.

It only handles who knows what. Your game rules decide the speaking order and the winner.

**When to use it**: Multiplayer games where each side has its own secrets, such as Werewolf, undercover games or negotiations. You do not need it with only one AI, or when everyone sees the same things.

![Two AIs at one table see different records; only AI 1 knows the secret](media/cover.webp)

*Two AIs at one table see different records; only AI 1 knows the secret*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/multi-context-table --dir my-game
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
hearthroom component add community/multi-context-table --dir my-game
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

This example has two AIs, which takes a few more files.

Create `my-game/contexts/ai-1.json`. Then make a copy named `ai-2.json`, and in it change `ai-1` to `ai-2` and `AI 1` to `AI 2`. Each AI needs its own file, and `history` must be `append` so that it remembers its own earlier turns:

```json
{ "id": "ai-1", "name": "AI 1", "preset": "contexts/table.preset.json", "history": "append", "assembly": "platform", "playerLore": "deny", "playerPersona": "omit", "tools": ["speak"] }
```

Create `my-game/contexts/table.preset.json`. Both AIs share these instructions:

```json
{
  "schemaVersion": "hearthroom.st-preset.v1",
  "st": {
    "prompts": [
      { "identifier": "main", "role": "system", "content": "You are one player at a table. The input is JSON: delta lists what you have heard since your last turn. Answer in character by calling speak once, with one or two sentences in the language of the other players." },
      { "identifier": "chatHistory", "marker": true },
      { "identifier": "input", "role": "user", "content": "{{lastUserMessage}}" }
    ],
    "prompt_order": [{ "character_id": 0, "order": [{ "identifier": "main", "enabled": true }, { "identifier": "chatHistory", "enabled": true }, { "identifier": "input", "enabled": true }] }]
  },
  "selection": { "profileId": 0 }
}
```

Add the tool below to the `tools` array in `my-game/card.json`, after the `collect` tool already there:

```json
{
  "name": "speak",
  "description": "Say one or two sentences to the table.",
  "schema": {
    "type": "object",
    "additionalProperties": false,
    "required": [
      "text"
    ],
    "properties": {
      "text": {
        "type": "string",
        "maxLength": 200
      }
    }
  }
}
```

**3. Create `my-game/assets/game/main.mjs` with this code.**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createTableState, attachTable, defineTableStep, deriveRunId } = await use('multi-context-table');

  const speak = {
    type: 'object', additionalProperties: false, required: ['text'],
    properties: { text: { type: 'string', maxLength: 200 } },
  };
  const seatStep = (seatId, context) => defineTableStep({ seatId, context, tool: 'speak', purpose: 'speak' });

  const game = createGame({
    id: 'table-demo',
    saveVersion: 1,
    initial(seed) {
      const state = {
        table: createTableState({
          runId: deriveRunId(seed, 1),
          seats: [
            { seatId: 's1', isHuman: true, label: 'You', channels: ['public'] },
            { seatId: 's2', isHuman: false, contextId: 'ai-1', label: 'AI 1', channels: ['public', 'secret'] },
            { seatId: 's3', isHuman: false, contextId: 'ai-2', label: 'AI 2', channels: ['public'] },
          ],
        }),
      };
      attachTable(state.table).pushEvent({ round: 1, phase: 'day', channel: 'secret', speaker: 'system', text: 'Only you know this: the key is under the flowerpot.' });
      return state;
    },
    commands: {
      say: {
        description: 'The player speaks to the whole table',
        sources: ['player'],
        schema: speak,
        apply(state, { text }) {
          attachTable(state.table).pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 's1', text });
          return [{ type: 'table:said' }];
        },
      },
      turnOf: {
        description: 'Give the turn to one AI seat',
        sources: ['system'],
        schema: { type: 'object', additionalProperties: false, required: ['seat'], properties: { seat: { type: 'string' } } },
        apply(state, { seat }) {
          attachTable(state.table).beginSeatTurn(seat);
          return [{ type: 'table:turn' }];
        },
      },
      speak: {
        description: 'The AI seat whose turn it is speaks',
        sources: ['model'],
        schema: speak,
        apply(state, { text }) {
          const table = attachTable(state.table);
          table.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: table.requireActiveSeat(), text });
          table.endSeatTurn({ advanceCursor: true });
          return [{ type: 'table:said' }];
        },
      },
    },
    steps: { speak_s2: seatStep('s2', 'ai-1'), speak_s3: seatStep('s3', 'ai-2') },
  }, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<ul></ul><button data-seat="s2">AI 1</button> <button data-seat="s3">AI 2</button><h3>What each of them heard</h3><p id="s2"></p><p id="s3"></p>';
  const $ = (q) => root.querySelector(q);

  const draw = () => {
    const table = attachTable(game.state.table);
    $('ul').replaceChildren(...table.publicView().events.map((event) => {
      const line = document.createElement('li');
      line.textContent = `${event.speaker}: ${event.text}`;
      return line;
    }));
    for (const seat of ['s2', 's3']) {
      $('#' + seat).textContent = `${table.getSeat(seat).label}: ${table.getPrivateTranscript(seat).map((event) => event.text).join(' / ')}`;
    }
  };
  game.on('state:change', draw);

  for (const button of root.querySelectorAll('button')) {
    button.onclick = async () => {
      const { seat } = button.dataset;
      game.dispatch('turnOf', { seat }, { source: 'system' });
      await game.turn.run([attachTable(game.state.table).buildTurnStep(seat, { step: 'speak_' + seat })]);
    };
  }

  if (!(await game.save.restore())) {
    game.save.startNew();
    game.dispatch('say', { text: 'Morning, everyone. Did anyone hear a noise last night?' });
  }
  draw();
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** At the top are the messages everyone can see, followed by two buttons. Press “AI 1” or “AI 2” and that one speaks. Under “What each of them heard”, the record of AI 1 has one extra line, the secret about the key, and the record of AI 2 does not. This section is there to show you the difference; do not display it in a real game. The AI in the preview is simulated: it always says “preview” and costs no credits.

## API

### Setup

| Function | Description |
|---|---|
| `createTableState({ runId, seats, limits })` | Creates the data for one table, to put in the opening state of `game-core`. Each seat has `seatId`, `isHuman`, `label` and `channels`; an AI seat also needs `contextId`. |
| `attachTable(state.table)` | Gets the object that operates this table. Get it again inside every action. |
| `defineTableStep({ seatId, context, tool, purpose, … })` | Creates the AI step for this seat, to put in `steps`. |
| `deriveRunId(seed, matchNo)` | Makes the ID of this match. Do not hard-code one, or a new match picks up the old memory. |

### Recording and speaking

| Member | Description |
|---|---|
| `pushEvent({ round, phase, channel, speaker, text })` | Records something that happened. Seats on that channel can see it; `visibleTo` can name seats directly. |
| `pushThought(seatId, { round, phase, text })` | Records a thought only this seat knows. |
| `recordVote({ round, voter, target, privateReason })`, `getVotes(round)` | Record and read public votes. A `target` of `null` means abstaining. |
| `beginSeatTurn(seatId)` | Starts this AI seat’s turn. |
| `requireActiveSeat()` | Gets whose turn it is, inside an action the AI uses. Do not trust the seat the AI reports. |
| `endSeatTurn({ advanceCursor: true })` | Completes the turn; next time the seat gets only newer content. Pass `false` when using a fallback result. |
| `buildTurnStep(seatId, { step, input })` | Builds the step to give to `game.turn.run`. |

### Reading and managing

| Member | Description |
|---|---|
| `publicView()` | Only public messages, votes and seat status. Use this on screen. |
| `getPrivateTranscript(seatId)` | Everything one seat knows, for a recap after the game. |
| `getSeats()`, `getAliveSeats()`, `validateSeatTarget(…)` | Read the seats, and check whether the target an AI picked is allowed. |
| `eliminateSeat(seatId)`, `setSeatChannels(seatId, channels)` | Put a seat out; change which channels it sees from then on. |
| `resetRun(runId)`, `branchRun(runId)` | Start a new match; after loading a save, continue under a new ID. |
| `snapshot()`, `restore(data)` | Export and restore. Not needed when the table lives in the `game-core` state. |

With `community/ai-player-roster`, use `seatsFromRoster(roster)` to create the seats directly.

`limits` changes how much is kept: `maxEvents` (120), `maxStateBytes` (32768), `maxTextChars` (240), `maxThoughtChars` (160). Over the limit, the oldest entries are removed first, and text that is too long is cut off.

For a livestream-style shared record (`tableChannel`, `pushBrief`, `channelOutbox`), check functions for testing and other options, see the [developer notes](https://github.com/hearthroom/components-community/blob/main/components/multi-context-table/AGENTS.md) (in English).

## Errors

Wrong usage throws straight away. An error thrown inside an action means the action does not take effect:

| Message | Cause and fix |
|---|---|
| `seats must list at least one seat` | There are no seats. |
| `seat … needs boolean isHuman` | Every seat needs `isHuman: true` or `false`. |
| `no active seat turn in progress — call beginSeatTurn(seatId)…` | `beginSeatTurn` was not called first. |
| `human seat "…" does not run an AI turn` | You cannot ask the AI to speak for a human seat. |
| `eliminated seat "…" cannot begin an AI turn` | This seat is already out. |
| `StepDef must set replay: "none"…` | Create the step with `defineTableStep`. |

**If updating an old card gives `conflicting sources for game-core`:** versions up to 1.5.1 used the community core, which cannot be installed alongside the current one. Run these three lines in order. Until then the card has not been changed and works as before.

```sh
hearthroom component remove community/multi-context-table --dir my-game
hearthroom component remove community/game-core --dir my-game
hearthroom component add community/multi-context-table --dir my-game
```

## Limits and FAQ

**An AI still said something it should not know?**
First check what it actually received with `getPrivateTranscript(seatId)`. The usual causes are a wrong channel, or a secret written into the shared instructions.

**Does each AI need its own file?**
Yes, one each in `contexts/`. They can share the same preset for instructions.

**Can players see the secrets?**
A screen that uses only `publicView()` does not show them. But the whole state is in the player’s browser, where someone with technical skills can find it. Do not put in anything that would ruin things if it were seen.

**In a long game, will the AI forget the beginning?**
Only the latest 120 entries are kept here, but the AI’s own conversation history is still there. You can record important things again on a new day.
