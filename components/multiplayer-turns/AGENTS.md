# Multiplayer turns and countdown (`community/multiplayer-turns`)

## 1. When to use / Do NOT use
- **Use when**: your multiplayer room card needs sequential turns or simultaneous choices with an authoritative countdown, timeout fallback actions, failover-safe execution across lead changes, hidden/sealed picks, or per-player offline action recaps.
- **Do NOT use when**: your room is free-form chat with no turns or countdowns (use `community/multiplayer-chat` alone).
- This component does not call AI directly; when `sdk.capabilities().roomAi` is `true` your card can use `sdk.room.ai`, otherwise decide what a stand-in seat does in card code.

## 2. Minimal wiring
```js
const { createRoomTurns } = await use('multiplayer-turns');

const turns = createRoomTurns({
  sdk,
  hiddenInfo: true,
  secretPicks: true,
  defaultAction: () => ({ choice: 'pass' }),
  onStepComplete: (resolution) => applyResolution(resolution),
});

turns.subscribe((snap) => renderCountdown(snap));

// Lead starts a simultaneous step using actor/member mapping from card or multiplayer-seats output
await turns.startStep({
  mode: 'simultaneous',
  actors: [{ id: 'p1', memberId: m1 }, { id: 'p2', memberId: m2 }],
  durationMs: 30_000,
});

// Any player submits their own action
await turns.submit({ choice: 'ready' });
```

## 3. Exports & API
- `DEFAULT_KEY_PREFIX`: `'turns'`
- `createRoomTurns({ sdk, keyPrefix?, hiddenInfo?, hideOffline?, secretPicks?, hideSubmitted?, publishPicks?, defaultAction?, maxRecap?, idleRoundsBeforePause?, idlePromptMs?, onStepComplete?, onIdleChange?, now?, schedule?, cancelSchedule? })`:
  - `snapshot()`: synchronous player-safe view (`ready`, `round`, `hideOffline`, `stepId`, `mode`, `status`, `actors`, `activeActorId`, `submitted`, `missing`, `picks`, `startedAt`, `deadlineAt`, `remainingMs(at?)`, `meta`, `myActorId`, `mySubmitted`, `canSubmit`, `myMissedSteps`, `lastResolution`, `idleStatus` (`'active'|'prompting'|'paused'`), `idleReason` (`null|'no_human_action'`), `idlePromptDeadlineAt`, `idlePromptRemainingMs(at?)`, `paused`, `aiPaused`, `canResume`, `lead`).
  - `leadState()`: authoritative state on current lead (`null` on non-lead), including real `sources` (`'human'|'ai-takeover'|'ai-seat'|'timeout'`), `timedOut`, and `idle`.
  - `startStep({ mode, actors, durationMs?, round?, roundEnd?, meta?, secretPicks?, hideOffline?, hideSubmitted?, publishPicks? })`: lead-only (throws `ROOM_PAUSED` while paused).
  - `completeRound()`: lead-only explicit round boundary for multi-step rounds so idle evaluation runs immediately at round end.
  - `resume()`: callable by any viewer in the room (seated, eliminated, or spectator) to dismiss the idle prompt or unpause without revealing who clicked it.
  - `submit(action, { actorId?, stepId? })`: human submission via `to: 'lead'`.
  - `submitForAi(actorId, action, { stepId?, source? })`: lead-only submission for `memberId === null` actors (throws `ROOM_PAUSED` while paused).
  - `updateActorOwner(actorId, memberId, { humanMemberId?, control? })`: lead-only mid-step handover (updates `turns.lead` only).
  - `clearRecap()`, `reset({ clearRecaps?, round? })`, `tick()`, `subscribe(fn)`, `destroy()`.

## 4. Known platform boundary & invariants
- **Lead device visibility**: the current room lead executes step resolution on their device and therefore receives `<prefix>.lead` (inspectable via DevTools on that device). `snapshot()` still returns the player-safe view (`submitted: []`, `missing: []`, `timedOut: null`, `sources: null` when `hideOffline` is true) even on the lead's screen.
- **Authoritative time & single-commit**: `deadlineAt` is stored in shared room data using `sdk.room.now()`. On lead failover, the new lead catches up queued messages first, keeps the exact same `deadlineAt`, and resolves timeouts atomically via `ifVersion` so a step never resets or double-fires.
- **Personal offline recap**: every step resolved via `'ai-takeover'` or `'timeout'` for a human actor is appended to that member's private `<prefix>.recap.<memberId>` key (`readers: [memberId]`) and exposed as `snapshot().myMissedSteps` without leaking to other players.
- **Late submissions after disconnect**: because `sdk.room.send()` queues while offline, `submit()` resolving only confirms the message reached the room. If a player disconnects right after pressing and reconnects after the deadline, the step is already resolved by fallback/AI; lead records `{ reason: 'missed-deadline', lateSubmit: true, attemptedAction }` in that player's private `myMissedSteps` so UI can tell them their choice did not arrive in time.
- **No-human idle safeguard**: after `idleRoundsBeforePause` consecutive full rounds with zero `'human'` actions (default `1`, author-configurable, or `null`/`0` to disable), `idleStatus` enters `'prompting'` (`idleReason: 'no_human_action'`) for `idlePromptMs` (default `15000` ms) using the shared room clock, then transitions to `'paused'` if nobody responds. While `aiPaused` (`'prompting'` or `'paused'`), cards hold AI calls; while `'paused'`, `submitForAi()` and `startStep()` throw `ROOM_PAUSED`. Any viewer in the room—including eliminated players and spectators—can call `resume()` to continue; public state never reveals who is offline, who is AI-taken-over, or who clicked continue. Note: cards whose human actions bypass `multiplayer-turns` (e.g., submitted directly over `sdk.room.send`) must pass `idleRoundsBeforePause: null`, otherwise rounds will appear to have zero human actions.
