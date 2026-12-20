# Multi-AI Independent Memory

This component (`community/multi-context-table`) puts several AI characters at one table to speak and act in turns while each knows only what it is supposed to know. Whether you are building Werewolf night chat, hidden auction bids, backroom negotiations, or palace intrigue, roles stay in character without leaking secrets across seats, and players can review each AI's private memory and reasoning after the match.

Under the hood, each AI seat runs on its own declared context (`history: "append"`) with a match-scoped `instanceKey`, receiving only new events allowed by its channel whitelist. Table state is plain JSON that lives directly inside `community/game-core` state and updates inside command `apply(draft)` handlers with full save and replay support. It touches no DOM and makes no network requests.

**When to use it**: Use it whenever two or more AI characters need separate secrets, team-only chat, turn-by-turn decisions, or post-game memory review. Pairs with `community/game-core`, `community/game-turn-ux`, and optionally `community/ai-player-roster`. Skip it if all game information is public or your card uses a single shared AI context.

![Four AI seats receiving shared broadcasts while keeping separate private memories with community/multi-context-table.](media/cover.webp)

*Four AI seats receiving shared broadcasts while keeping separate private memories with `community/multi-context-table`.*

## Install

```sh
hearthroom component add community/multi-context-table --dir my-game
hearthroom media manifest my-game
```

This also installs `community/game-core`. After running the second command, give `dist/index.mjs` a short key (such as `table`) in your asset manifest.

## Minimal example

```js
const {
  createTableState,
  attachTable,
  defineTableStep,
  deriveRunId,
  validateSeatTarget,
  assertAllStepsIsolated,
} = await import(url('table'));

const def = {
  id: 'werewolf-demo',
  saveVersion: 1,
  requires: ['contexts', 'cardTools', 'saves'],
  initial(seed) {
    const table = createTableState({
      runId: deriveRunId(seed, 1),
      seats: [
        { seatId: 'seat_1', isHuman: true, channels: ['public'], label: 'You' },
        { seatId: 'seat_2', isHuman: false, contextId: 'ai_1', channels: ['public', 'private:seat_2'], label: 'Seer' },
        { seatId: 'seat_5', isHuman: false, contextId: 'ai_4', channels: ['public', 'wolves', 'private:seat_5'], label: 'Wolf' },
      ],
    });
    return { round: 1, matchNo: 1, seed, table };
  },
  project(state) {
    return attachTable(state.table).publicView();
  },
  commands: {
    begin_turn: {
      description: 'Bind the acting AI seat before running its step',
      schema: { type: 'object', required: ['actor'], additionalProperties: false, properties: { actor: { type: 'string' } } },
      sources: ['system'],
      apply(draft, args) {
        attachTable(draft.table).beginSeatTurn(args.actor);
        return [{ type: 'turn:bound', actor: args.actor }];
      },
    },
    night_act: {
      description: 'Record the active AI seat night decision',
      schema: { type: 'object', required: ['target'], additionalProperties: false, properties: { target: { type: ['string', 'null'] }, privateNote: { type: 'string' } } },
      sources: ['model'],
      apply(draft, args, ctx) {
        const t = attachTable(draft.table);
        const actor = t.requireActiveSeat();
        const allowed = t.getAliveSeats().map((s) => s.seatId);
        const checked = validateSeatTarget(args.target, allowed, {
          selfSeatId: actor,
          excludeSelf: true,
          rng: ctx.rng,
        });
        if (args.privateNote) {
          t.pushThought(actor, { round: draft.round, phase: 'night', text: args.privateNote, target: checked.target });
        }
        t.endSeatTurn({ advanceCursor: true });
        return [{ type: 'night:acted', seatId: actor }];
      },
    },
    night_fallback: {
      description: 'Fallback on failed AI turn without advancing the cursor',
      schema: { type: 'object', additionalProperties: false, properties: {} },
      sources: ['system'],
      apply(draft, _args, ctx) {
        const t = attachTable(draft.table);
        const actor = t.getActiveSeat();
        if (actor) {
          validateSeatTarget(null, t.getAliveSeats().map((s) => s.seatId), { selfSeatId: actor, excludeSelf: true, rng: ctx.rng });
        }
        t.endSeatTurn({ advanceCursor: false });
        return [{ type: 'night:fallback', seatId: actor }];
      },
    },
  },
  steps: {
    wolf_night: defineTableStep({
      context: 'ai_4',
      tool: 'night_act',
      purpose: 'wolf_night',
      extraVars: (state) => ({ round: state.round }),
      fallback: () => ({ name: 'night_fallback', args: {} }),
    }),
  },
};

assertAllStepsIsolated(def.steps);

// When running a turn with community/game-turn-ux:
game.dispatch('begin_turn', { actor: 'seat_5' }, { source: 'system' });
const table = attachTable(game.state.table);
await turnUx.execute([table.buildTurnStep('seat_5', { step: 'wolf_night' })]);
```

## Input modes and prompt caching

- **Delta (default, `input: 'delta'`)**: the context sets `history: "append"`. Each call sends only the events this seat has not seen, and the platform keeps the seat's own history.
- **Snapshot (`input: 'snapshot'`)**: the context sets `history: "none"`. Each call sends everything this seat could see this match. Use it when a seat calls several tools (night action, speech, vote): the platform sends only the step's own tool, so a delta history stops matching the cache whenever the tool changes.

- **Card stream (`input: 'channel'`, 1.4.0, with `community/game-core` 1.3.0)**: the table records into the conversation's card stream and each AI seat's memory lives on the platform: no copy of the match in its save, nothing summarized or dropped by the table, and a loaded save brings every seat back to that moment. See [Card stream](#card-stream).

The component lays a snapshot out as `brief` (fixed all match: role, persona, rules), `chronicle` (visible events, only ever appended to) and `now` (what changes each turn: the task, living seats, `unseen` new lines). The platform sorts input keys before sending; these three top-level keys sort in that order and your keys live inside them, so they cannot jump ahead. A seat's next request starts exactly like its previous one, and routes with prompt caching bill that part at the cached rate. When old events are evicted, the chronicle's first line moves only every 24 events, flagged by `now.olderOmitted`. Nothing to configure.

```js
steps[`speak_${ctx}`] = defineTableStep({
  context: ctx, tool: 'day_speak', purpose: 'An AI seat speaks', input: 'snapshot',
  brief: (s, _input, { seatId }) => ({ role: s.roles[seatId], persona: s.personas[seatId] }),
  now: (s) => ({ task: 'speak', day: s.day }),
});
```

## Card stream

Create the table with `createTableState({ runId, seats, channel: true })` and give the game definition `channel: tableChannel()`. Before each AI call `game-core` writes the events the stream does not have yet; on save, load, new game and delete it pins, restores, empties or drops the stream. On a host without the stream (`sdk.capabilities().channels` false) the step falls back to `withoutChannel` (default `'delta'`).

- Every AI seat needs its own `contextId` (one declaration per seat, never `public`) and keeps one instance across loads and new games. A channel table seats at most 16 AI seats.
- An event every AI seat could see when it was recorded goes out with audience `["public"]`; any other goes out with the context ids of the AI seats that could see it. So each seat's declaration is `history: { from: "channel", select: { audience: ["public", "<its id>"] }, render: "{{text}}" }` with `assembly: "platform"`, and no `fold`.
- Each event's text is one JSON line from `row` (default `defaultChronicleRow`), or the string `row` returns, cut to 2,048 bytes.
- `table.pushBrief(seatId, brief)` gives a seat its role and persona for the match as one private event; briefs are never evicted, so a fresh stream gets them again.
- `resetRun` starts the next match, and the stream starts over with it. For loads, give the definition `branch` as in the example: on a host without the stream, `rotate: !channels` still moves the seats to new instances.
- The table's own `events` stay for the screen and the rules (`publicView`, `getVotes`) and follow `limits` as before; they are no longer the seats' memory. They still pass through the table on the way out: an event evicted before the next AI call never reaches the stream, and text is cut to `maxTextChars` (default 240). Set `limits` so a whole round between two AI calls fits, for example `{ maxTextChars: 600, maxStateBytes: 48000 }` for 500-character player speeches.
- The platform does not compact a stream history: a seat whose history no longer fits its `contextBudget` is refused before anything is charged (`game-core` marks the row `reason: 'context_full'`). Size `contextBudget` for the longest match.

```js
const definition = {
  // ...
  initial: (seed) => ({ table: createTableState({ runId: deriveRunId(seed), seats, channel: true }) }),
  channel: tableChannel({ row: (e) => `D${e.round} ${e.phase} ${e.from}: ${e.text}` }),
  branch: (state, { execution, channels }) => {
    attachTable(state.table).branchRun(deriveRunId(execution), { rotate: !channels });
    return state;
  },
  steps: {
    speak_ai_1: defineTableStep({ seatId: 's3', context: 'ai_1', tool: 'day_speak', purpose: 'speak',
      input: 'channel', now: (s) => ({ task: 'speak', day: s.day }) }),
  },
};
```

## API

### State creation and attachment

| Function | Description |
|---|---|
| `createTableState({ runId, seats, limits?, channel? })` | Creates a plain-JSON `TableState` ready for `game-core` `initial(seed)`; `channel: true` records into the card stream |
| `attachTable(tableState)` | Attaches table methods directly to an existing `TableState` or `apply(draft)` mutable draft |
| `createMultiContextTable(configOrState)` | Creates a standalone table from config or attaches to an existing `TableState` |
| `restoreMultiContextTable(snapshot)` | Deep-clones and validates a saved `TableSnapshot` (checking seats, cursors, and private-channel audiences) into a new handle |

### Table methods

| Member | Description |
|---|---|
| `pushEvent(event)` | Records an event (`round`, `phase`, `channel`, `speaker`, `text`, optional `kind`, `target`, `visibleTo`, `action`) and freezes its visible audience at write time |
| `pushBrief(seatId, brief)` | Channel tables: a seat's private brief for the match (object or string, at most 2,048 bytes), never evicted |
| `channelOutbox(afterSeq, { row?, at? })` | Channel tables: the events after table seq `afterSeq` as `sdk.channel.append` events, with `seqs`, `ids`, `through` and `tail`; `stale` says the table no longer holds the line `at` names (another match or a replaced state). `game-core` calls it through `tableChannel()` |
| `pushThought(seatId, { round, phase, text, target?, action? })` | Records a private reasoning note locked to `[seatId]` on `private:<seatId>`; never enters another seat's delta or transcript |
| `recordVote({ round, phase?, voter, target, text?, privateReason? })` | Records a public vote (`voter -> target`, or `null` to abstain; validate alive targets first with `validateSeatTarget`) plus an optional private vote reason |
| `getVotes(round?)` | Returns structured public votes `[{ seq, round, phase, voter, target, text }]` for the given round, or all rounds when omitted |
| `getVisibleDelta(seatId)` | Returns frozen new events visible to `seatId` since its last cursor (empty array for eliminated seats) |
| `recordTurnCursor(seatId, lastSeenSeq, { source })` | Advances `seatId`'s read cursor monotonically within events visible to `seatId`; requires `source` and advances only when `source === 'model'` |
| `beginSeatTurn(seatId)`, `getActiveSeat()`, `requireActiveSeat()`, `endSeatTurn({ advanceCursor? })`, `advanceCursor(seatId)` | Binds the acting AI seat in state so model tools cannot spoof another seat, advances the cursor only on committed model turns (pass `advanceCursor: false` on fallback), and lets `endSeatTurn` close quietly on self-elimination or unbound fallback |
| `buildVars(seatId, extra?)` | Builds plain-JSON `vars` with `seatId`, `runId`, `instanceKey`, `alive`, `aliveSeats`, `cursor`, `lastSeenSeq`, `evictedThroughSeq`, `deltaTruncated`, `delta`, and card-provided `extra` (rejects author-secret and unsafe prototype keys) |
| `buildSeatInput(seatId, { brief?, now?, row?, chronicleStep? })` | Builds snapshot input `{ brief, chronicle, now }`: `chronicle` is the events the seat could see (up to elimination; `row` shapes each line), `now` adds `alive`, `aliveSeats` and `unseen`; author-secret keys are refused here too |
| `buildTurnStep(seatId, { step, input?, actorLabel? })` | Builds `{ step, input?, instance, actorLabel }` for `community/game-turn-ux` and `game.turn.run`; throws on human or eliminated seats |
| `getPrivateTranscript(seatId, opts?)` | Returns chronological events visible to `seatId` (up to elimination) for post-game review (`opts`: `privateOnly`, `kinds`, `round`, `phase`) |
| `publicView()` | Returns a public-only projection (public events, votes, seat status) safe for UI and `game-core` `project(state)` without exposing private channels or notes |
| `eliminateSeat(seatId)` | Marks a seat eliminated: stops future deltas and turn steps while keeping its transcript up to elimination |
| `setSeatChannels(seatId, channels)` | Updates `seatId`'s channel whitelist for future events only (never widens past events) |
| `resetRun(newRunId, newSeats?)` | Starts a fresh match with a new `runId`, clearing events and cursors and rotating every AI `instanceKey` (a channel table keeps its instances) |
| `branchRun(newRunId, { rotate? })` | Continues the same match under a new `runId` after a save is loaded: keeps the events, gives every AI seat a new `instanceKey` and resets cursors so each seat hears what it can see again, without the turns the load replaced. Call it from game-core `definition.branch`. A channel table only takes the new `runId` (its seats follow the stream) unless `rotate: true`; pass `rotate: !channels` from game-core's `branch` |
| `snapshot()`, `restore(snapshot)` | Exports or restores a deep-cloned plain-JSON snapshot |
| `getSeat(seatId)`, `getSeats()`, `getAliveSeats()`, `getInstanceKey(seatId)`, `getCursor(seatId)`, `getRunId()`, `getEvictedThroughSeq()`, `validateSeatTarget(...)` | Read-only getters and table-bound target validation |

### Standalone helpers

| Export | Description |
|---|---|
| `tableChannel({ selectTable?, row? })` | The `game-core` `definition.channel` for a channel table |
| `defineTableStep(options)` | Creates a `game-core` `StepDef` (with `input: 'snapshot'`, pass `brief` and `now` and `vars` comes from `buildSeatInput`; with `input: 'channel'`, `vars` is `now` plus `seatId`, `alive` and `aliveSeats`, or `withoutChannel` when the host has no stream) locked to `channel: 'context'` and `replay: 'none'`, wiring `vars` and `fallback` to `TableState`, and passing `repairHint(state, input, spec)` on to game-core (1.5.0, the step's own line when a call must be repaired, e.g. which kind and fields) (uses `activeSeat` for single-step turns, pass explicit `seatId` for multi-step `game.turn.plan([stepA, stepB])`; `fallback` degrades without throwing) |
| `deriveRunId(seed, matchNo?)` | Deterministically derives a server-safe `runId` from `seed` and match number so consecutive matches never collide |
| `redactTableState(tableState)` | Standalone shortcut for `attachTable(tableState).publicView()` |
| `validateSeatTarget(target, allowedSeatIds, options?)` | Checks that a target is alive, allowed, and non-self, falling back deterministically via `ctx.rng` (or `'abstain'` / `'first'`) |
| `seatsFromRoster(rosterState, { runId?, channelsForSeat? })` | Converts `community/ai-player-roster` `getState()` into `TableSeatConfig[]` (skips empty seats and omits `promptVars`) |
| `assertContextConfig(contextDecl, stepDef?)`, `assertAllStepsIsolated(steps)` | Asserts in tests that `contextDecl.history` fits the step (`'append'` for delta steps, `'none'` for snapshot steps, a stream selecting `public` and the seat for channel steps) and every step in `def.steps` sets `replay: 'none'` |
| `makeInstanceKey(runId, seatId)`, `channelInstanceKey(contextId)`, `DEFAULT_LIMITS`, `FORBIDDEN_VAR_KEYS`, `TABLE_STATE_VERSION`, `CHANNEL_PUBLIC_TAG`, `CHANNEL_TEXT_MAX_BYTES`, `CHANNEL_APPEND_MAX` | Collision-free server-safe `instanceKey` builder (`^[A-Za-z0-9_-]{1,64}$`) and constants |

### State size bounds

To fit reliably within `community/game-core`'s 64 KiB save storage, `TableState` applies deterministic count and byte limits by default (configurable via `limits` in `createTableState`):

| Limit | Default | Behavior |
|---|---|---|
| `maxEvents` | `120` | Drops oldest events FIFO while keeping `seq` monotonic and updating `evictedThroughSeq` |
| `maxStateBytes` | `32768` | Enforces a UTF-8 JSON byte limit on `TableState`, dropping oldest events FIFO and flagging `deltaTruncated` in `buildVars` |
| `maxTextChars` | `240` | Truncates event text cleanly with `…` without splitting surrogate pairs |
| `maxThoughtChars` | `160` | Truncates private note text cleanly with `…` |
| `maxMetaBytes` | `512` | Rejects oversized `action.meta` objects (`phase`/`kind`/`action.kind` <= 48 chars, `seat.label` <= 64 chars, non-null `target` must be a known `seatId`) |

## FAQ

**Does widening a seat's channels mid-game reveal earlier private messages?**
No. Every event freezes its allowed audience when `pushEvent` writes it. Changing a seat's channels later only applies to new events.

**Can post-game memory review or replay expose private roles, notes, Lorebooks, or card prompts?**
No, provided you keep secrets inside the table: expose only `publicView()` to UI and `project(state)`, never put private targets or notes in public command events or public state, and keep `replay: 'none'` on every step (`assertAllStepsIsolated(def.steps)`). `buildVars` also rejects author-secret keys (see `FORBIDDEN_VAR_KEYS`).

**How do I keep a new match or checkpoint rewind from inheriting old AI memory?**
Derive each match's `runId` with `deriveRunId(seed, matchNo)` and call `resetRun(nextRunId)` on a new match so every AI seat gets a fresh collision-free `instanceKey`. `community/game-core` does not call `sdk.context.truncate` on checkpoint rewind, so cards that rewind with `history: "append"` should call `sdk.context.truncate` per AI seat or rotate `runId` with `resetRun` (up to 64 instances per context declaration).

**Does `history: "append"` block new players with starter credits at admission?**
No. On fresh seats and turns whose history is still below the memory compaction threshold, platform admission only checks the current request itself and adds no compaction allowance, so new players with only starter credits can take AI turns normally. Once a seat's history approaches the compaction threshold, admission includes a compaction allowance scaled to that context's declared `contextBudget` and current history length rather than the model's full window, and final billing always settles on actual usage. For short tabletop matches, setting a right-sized `contextBudget` per seat (such as `12000`–`16000` instead of the `64000` default) keeps compaction turns light on player balances.
