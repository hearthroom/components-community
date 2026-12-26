# Multiplayer seat management (`community/multiplayer-seats`)

## 1. When to use / Do NOT use
- **Use when**: your multiplayer room card assigns human and stand-in seats, supports spectators joining or queueing for the next room, hands offline seats to stand-in control and returns control on the next turn, or needs zero-leak offline privacy (`hideOffline`).
- **Do NOT use when**: your room is open group chat with no seats (use `community/multiplayer-chat` alone).
- This component does not call AI directly; when `sdk.capabilities().roomAi` is `true` your card can use `sdk.room.ai`, otherwise decide what a stand-in seat does in card code.

## 2. Minimal wiring
```js
const { createRoomSeats } = await use('multiplayer-seats');

const seats = createRoomSeats({
  sdk,
  count: 6,
  hiddenInfo: true,       // defaults hideOffline: true and room presence: 'lead'
  handback: 'next-turn',  // returning humans wait until applyReturns()
});

seats.subscribe((snap) => renderSeats(snap));

// Lobby
await seats.sit();                // spectators automatically call spectate(false) first
await seats.lock({ aiFill: true });

// Authoritative lead turn boundary
if (sdk.room.lead.get().self) {
  const handedBack = await seats.applyReturns();
  const truth = seats.leadState(); // real control/takeover state on lead
}
```

## 3. Exports & API
- `DEFAULT_KEY_PREFIX`: `'seats'`
- `createRoomSeats({ sdk, keyPrefix?, seatIds?, count?, hiddenInfo?, hideOffline?, aiFill?, takeoverOnOffline?, handback?, autoSeat?, carryover?, missingPolicy?, openNextRoom?, restorePresenceOnRoundEnd?, now? })`:
  - `snapshot()`: synchronous player-safe view (`ready`, `locked`, `aiFill`, `hideOffline`, `capacity`, `seats[]`, `spectators[]`, `seatedMemberIds`, `selfSeat`, `selfNotice`, `selfTakeover`, `selfPendingReturn`, `canSit`, `canSpectate`, `nextRoundQueue`, `selfQueuedNext`, `hostId`, `lead`, `rematch` with `nextRoomCode`, `canStartRematch`, `canFollowRematch`, `canRequestRematch`, `wishes`, `selfWantsRematch`, `fundingReset`).
  - `leadState()`: authoritative state on the current lead (`null` on non-lead).
  - `subscribe(fn)` -> unsubscribe function; `sync()`, `destroy()`.
  - Seating: `sit(seatId?)`, `stand()`, `spectate()`, `configure({ seatIds?, count?, aiFill?, hideOffline? })` (shrinking relocates displaced seated humans or refuses shrinking below seated human count), `setAi(seatId, on, { label? })`, `assignSeat(seatId, memberId)`, `lock({ aiFill? })` (defaults to configured `snapshot().aiFill`), `unlock({ clearTakeover?, restorePresence? })`, `finishRound({ restorePresence?, clearTakeover? })` (defaults `restorePresence: true` so host disconnect at result screen hands over normally).
  - Privacy & Takeover: `setHideOffline(on)`, `setTakeover(seatId, on)` (works when `host !== lead`), `applyReturns(eligibleSeatIds?)` (lead-only).
  - Rematch: `queueForNextRound(on?, { memberId? })`, `wantRematch(on?)` (non-host player wish routed `to: [host]`, auto re-sent if host changes; spectators `NOT_ALLOWED`), `buildCarryover({ missingPolicy? })`, `startRematch({ missingPolicy?, openNextRoom?, nextOptions? })` (host-only to open; follows once `info.next` or `room:end.next` exists), `joinRematch({ missingPolicy? })`, `followRematch({ previousMemberId })`, `finalizeCarryover({ missingPolicy? })`.

## 4. Known platform boundary & invariants
- **Lead device visibility**: authoritative logic runs on the current room lead's device, so the lead's device receives `<prefix>.lead` and `presence: 'lead'` data (inspectable via DevTools on that device). `snapshot()` still returns the player-safe masked view (`takeover: null`, `presence: null`, frozen `hostId`) even on the lead's own screen when `hideOffline` is true so the lead player's UI does not accidentally expose hidden states.
- **Zero side-channel leak**: under `hideOffline: true`, `<prefix>.public` is not rewritten on disconnect, AI takeover, reconnect, or handback; returning notices go only to `<prefix>.self.<memberId>`.
- **Rematch across version reloads**: `sdk.room.next()` may reload pages if a newer card version was published; store `previousMemberId` in `sdk.cache` before calling `startRematch()` and pass `carryover` into the new room so reserved seats live in the new room's `sdk.room.data`. Funding consent is never carried over (`fundingReset: true`).
