# Multi-AI Independent Memory

Load the bundle from the card's asset manifest and keep its plain-JSON state inside `community/game-core`:

    const {
      createTableState, attachTable, defineTableStep, deriveRunId,
      validateSeatTarget, assertAllStepsIsolated,
    } = await import(url('table'));

    // Inside game-core initial(seed): derive runId from seed so new matches never reuse instanceKeys.
    const table = createTableState({
      runId: deriveRunId(seed, 1),
      seats: [
        { seatId: 'seat_1', isHuman: true, channels: ['public'], label: 'You' },
        { seatId: 'seat_2', isHuman: false, contextId: 'ai_1', channels: ['public', 'private:seat_2'], label: 'Seer' },
        { seatId: 'seat_5', isHuman: false, contextId: 'ai_4', channels: ['public', 'wolves', 'private:seat_5'], label: 'Wolf' },
      ],
    });
    // Expose only public state in game-core project(state):
    //   project: (state) => attachTable(state.table).publicView()

    // Before a single-step AI turn, bind the acting seat via a system command:
    //   attachTable(draft.table).beginSeatTurn(args.actor);
    // Inside the model tool command apply(draft, args, ctx):
    const t = attachTable(draft.table);
    const actor = t.requireActiveSeat(); // never trust seatId or lastSeenSeq from model tool args
    t.pushThought(actor, { round: draft.round, phase: 'night', text: args.privateNote, target: checked.target });
    t.endSeatTurn({ advanceCursor: true }); // model commit advances ONLY actor's visible cursor
    // Inside the fallback command (source: 'system'):
    //   const actor = t.getActiveSeat(); if (actor) { ... } t.endSeatTurn({ advanceCursor: false });

- Store `createTableState(...)` directly in `game.state` (plain JSON, deterministic, no `Date.now` or `Math.random`). Mutate it inside `game-core` command `apply(draft)` via `attachTable(draft.table)` so saves and `game.replay()` reproduce identically.
- Derive `runId` deterministically from `seed` and match count via `deriveRunId(seed, matchNo)` (never hardcode a constant runId). `makeInstanceKey(runId, seatId)` encodes length-prefixed collision-free keys matching server `^[A-Za-z0-9_-]{1,64}$`. Call `resetRun(deriveRunId(seed, nextMatchNo))` on a new match so AI seats never inherit prior-match history.
- Never let model tool args supply `seatId` or `lastSeenSeq`. For single-step turns, bind the acting AI seat with `beginSeatTurn(seatId)` (system command), read it with `requireActiveSeat()` in the model command, and close with `endSeatTurn({ advanceCursor: true })` (closes quietly even if the seat eliminated itself during its turn). On fallback, read `getActiveSeat()` and call `endSeatTurn({ advanceCursor: false })` (never throws even if `beginSeatTurn` was missed) so retries receive the same unseen delta.
- For multi-step `game.turn.plan([stepA, stepB])`, pass an explicit `seatId` on each `defineTableStep` (with per-seat tool/command so model args still never supply `seatId`). Omitting `seatId` uses `activeSeat` and is for single-step turns only (`vars` throws a clear error if `activeSeat` is not bound; `fallback` passes `seatId: null` and never throws).
- `recordTurnCursor(seatId, lastSeenSeq, { source })` requires explicit `{ source }`: only `source: 'model'` advances (clamped to that seat's own visible ceiling); non-model sources leave the cursor unchanged.
- Keep secrets inside the table: never place private targets, roles, or thoughts into public command events, public `draft` fields, or UI state. Expose only `table.publicView()` (or `redactTableState(state.table)`) in `GameDefinition.project(state)` and UI renderers.
- Two input modes. Delta (default): the context declares `history: "append"` and each call sends only the seat's unseen `delta` via `buildVars`. Snapshot: pass `input: 'snapshot'` with `brief(state, input, { table, seatId })` and `now(...)` to `defineTableStep` (no `extraVars`); the context declares `history: "none"` and each call sends `{ brief, chronicle, now }` from `table.buildSeatInput(seatId, { brief, now, row?, chronicleStep? })`. Prefer snapshot when a seat uses more than one tool: the platform sends only the step's own tool, so a delta history stops matching the prompt cache when the tool changes.
- Snapshot layout is cache-friendly by default: the platform sorts input keys, and `brief` (fixed all match: role, persona, board, rules) < `chronicle` (visible events, append-only) < `now` (task, day, living seats, `unseen`, `olderOmitted`). Put nothing that changes per turn into `brief`; put no timestamps or random values anywhere. Eviction moves the chronicle start only every `chronicleStep` (default 24) events, so up to `chronicleStep - 1` of the oldest events still in state are left out early; raise `maxEvents` if a summary line must survive longer. Tell the model in the preset that the last `now.unseen` chronicle lines are new.
- Every delta-mode AI context must declare `history: "append"` (snapshot mode: `"none"`), and every step in `GameDefinition.steps` (including non-table steps if any command args carry private data) must set `replay: "none"`. Use `defineTableStep(...)` and run `assertContextConfig(contextDecl, stepDef)` plus `assertAllStepsIsolated(def.steps)` in tests.
- Privacy is frozen at write time (`pushEvent` resolves `audience` immediately; `setSeatChannels` never exposes earlier events). Private thoughts (`pushThought` / `kind: "thought"`) are locked strictly to `[speaker]` on `private:<speaker>`.
- Author content protection: `buildVars(seatId, extra)` rejects `FORBIDDEN_VAR_KEYS` (`systemPrompt`, `worldbook`, `lorebook`, `preset`, `definition`, `regexes`, `displayRules`, etc.) and unsafe prototype keys (`__proto__`, `constructor`, `prototype`), and protects reserved table keys. `getPrivateTranscript(seatId)` reads only game-recorded events visible to that seat up to elimination.
- Call `eliminateSeat(seatId)` when a player leaves play so they stop receiving deltas and cannot start new turns while preserving their transcript up to elimination.
- Use `validateSeatTarget(target, allowedSeatIds, { selfSeatId, excludeSelf, aliveSeatIds, rng: ctx.rng, allowAbstain, fallback })` for deterministic recovery from invalid, dead, or missing model targets.
- Pair with `community/game-turn-ux` via `table.buildTurnStep(seatId, { step, input, actorLabel })` and with `community/ai-player-roster` via `seatsFromRoster(roster.getState(), { runId, channelsForSeat })`. Omit `fallback` on `defineTableStep` by default so AI failures leave `activeSeat` and cursor intact for `game.turn.retry()` instead of silently substituting rules; provide `fallback` only when deterministic rule substitution is explicitly desired. Never display quotes, charge limits, or free labels.
- Default state bounds keep saves safely under `game-core`'s 64 KiB budget: `maxEvents: 120`, `maxStateBytes: 32768` (UTF-8 JSON byte cap, FIFO eviction sets `evictedThroughSeq` and `deltaTruncated` in `buildVars`), `maxTextChars: 240`, `maxThoughtChars: 160`, `maxMetaBytes: 512`. `phase`/`kind`/`action.kind` are bounded to 48 chars, `seat.label` to 64 chars, and non-null `target` must be a known `seatId`.
- Save slots (game-core 1.1.0 `{ slots: true }`): loading an earlier save replays from it. With `history: "append"`, give the game definition `branch: (state, { execution }) => { attachTable(state.table).branchRun(deriveRunId(execution)); return state; }` so AI seats move to new instances and hear the kept events again instead of remembering the replaced turns. The re-sent delta follows the table's own limits: events the table has already evicted, or that exceed one delta, reach the new instance truncated, the same as any long gap. Each load uses new instances (see the limits below). Snapshot seats need nothing.
- Card stream (1.4.0, needs `community/game-core` 1.3.0 with `{ slots: true }`): `createTableState({ ..., channel: true })`, `definition.channel = tableChannel({ row? })`, and `defineTableStep({ input: 'channel', now })`. Each AI seat has its own `contextId` and declaration `history: { from: "channel", select: { audience: ["public", "<its id>"] }, render: "{{text}}" }`, `assembly: "platform"`, no `fold`; `assertContextConfig` checks it. Public events go out tagged `public`, others with the context ids of the AI seats that could see them; human-only events are not sent. Give each seat its match brief with `table.pushBrief(seatId, brief)` (never evicted, re-sent on a fresh stream). game-core writes the outbox before each AI call and pins, restores, empties or drops the stream on save, load, new game and delete; seats keep one instance (`channelInstanceKey(contextId)`), so `branchRun` only changes `runId` unless `rotate: true`. The table's `events` stay for UI and rules under `limits`; they are not the seats' memory. The platform never compacts a stream history and refuses a call past `contextBudget` before charging (row `reason: 'context_full'`): size `contextBudget` for the longest match. Without `sdk.capabilities().channels` the step uses `withoutChannel` (`'delta'` default, `'snapshot'` only for a declaration that is still `history: "none"`).
- Rewind note: `game-core` does not call `sdk.context.truncate` on checkpoint rewind. If your card supports rewinding while using `history: "append"`, call `sdk.context.truncate` for each AI seat or rotate `runId` via `resetRun` (mindful of the platform limit of 64 instances per declaration / 256 per conversation).
- Admission cost note: `history: "append"` seats do not reserve memory compaction on fresh or short histories below the compaction threshold, so starter-credit players can take AI turns normally. Near the compaction threshold, admission adds a compaction estimate scaled to each context's declared `contextBudget` and current history length (not the model's full window); size `contextBudget` to fit match length (e.g. `12000`–`16000` for short tabletop matches).
