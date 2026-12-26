# Multiplayer seat management

Manages who sits at each seat in a multiplayer room, fills empty seats with stand-ins when the match starts, lets spectators join or queue for the next room, covers offline seats, and gives control back on the next turn. It only switches seat state and tells your card. It calls no model, so your card decides what a stand-in seat does.

**When to use it**: Multiplayer cards with fixed or variable seats, stand-in seats, spectators, or hidden-identity play that must not reveal who went offline (`hiddenInfo: true`). An open group-chat card without seats does not need it—use `community/multiplayer-chat` alone.

![A six-seat multiplayer table filling up from one host to four seated players and a full table ready to start](media/cover.webp)

*A six-seat multiplayer table filling up from one host to four seated players and a full table ready to start*

## Install

To add it to a card you already have, install it first.

```sh
hearthroom component add community/multiplayer-seats --dir my-game
hearthroom media manifest my-game
```

Then connect three files. You do this once per card, not once per component.

1. `rules.json`: if the card has none, use the whole file from the minimal example. If it has one, add the `game-launch` rule to `rules` and set `pageMode` to `sandbox`.
2. `welcome.md`: add a line with `⟦hearthroom-game-launch⟧`. Players do not see it. Add it to each alternate opening too.
3. `assets/game/main.mjs`: your code, written like the minimal example.

When the files are in place, refresh the asset list and open the preview:

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

New to the `hearthroom` command? See the [install guide](https://cli.hearthroom.club/guides/install/).

## Minimal example

**1. Create a card and install the component.**

```sh
hearthroom game init my-game --engine dom --language en
hearthroom component add community/multiplayer-seats --dir my-game
```

**2. Replace `my-game/rules.json` with the standard `game-launch` sandbox rule.**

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
  const { createRoomSeats } = await use('multiplayer-seats');

  const seats = createRoomSeats({
    sdk,
    count: 6,
    hiddenInfo: true,
    handback: 'next-turn',
  });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  const render = (snap) => {
    root.textContent = snap.seats
      .map((s) => `${s.seatId}: ${s.kind === 'human' ? s.name : s.kind}`)
      .join(' | ');
  };
  seats.subscribe(render);

  // In the lobby: sit down, then host locks seats and fills the empty ones
  if (sdk.capabilities?.().rooms && sdk.room.info()) {
    await seats.sit();
    await seats.lock({ aiFill: true });
  }
}
```

**4. Refresh the asset list and preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

## API

### `createRoomSeats(options)`

| Option | Default | Description |
|---|---|---|
| `sdk` | required | Sandbox SDK (`protocol >= 2`, `capabilities().rooms === true`). |
| `count` | `6` | Number of seats when `seatIds` is omitted. |
| `seatIds` | `seat_1..N` | Explicit list of seat IDs. |
| `hiddenInfo` | `false` | Enables `hideOffline: true` and keeps room presence on `'lead'` so peers never see who dropped. |
| `hideOffline` | `hiddenInfo` | Masks offline presence and takeover from other players' `snapshot()`. |
| `aiFill` | `true` | Fills remaining empty seats with stand-ins (`kind: 'ai'`) on `lock()`. |
| `takeoverOnOffline` | `true` | Hands a human seat to a stand-in after the room's grace period expires. |
| `handback` | `'next-turn'` | `'next-turn'` holds returning humans until `applyReturns()`; `'immediate'` returns control right away. |
| `autoSeat` | `true` | Automatically assigns newly joined players to open seats in an unlocked lobby. |
| `keyPrefix` | `'seats'` | Prefix for room data keys (`DEFAULT_KEY_PREFIX`). |

### Methods

| Method | Who can call | Description |
|---|---|---|
| `snapshot()` | Anyone | Player-safe seat view (`seats[]`, `spectators[]`, `locked`, `selfSeat`, `selfTakeover`, `selfPendingReturn`, `selfNotice`, `nextRoundQueue`, `rematch`). |
| `leadState()` | Lead only | Complete seat state on the host/lead device, including actual `control` and `pendingReturn` (`null` on other devices). |
| `subscribe(fn)` | Anyone | Subscribes to snapshot updates and returns an unsubscribe function. |
| `sit(seatId?)` | Anyone | Takes an open seat in an unlocked lobby (automatically leaves spectator mode first). |
| `stand()` | Seated player | Leaves your seat in an unlocked lobby. |
| `lock({ aiFill? })` / `unlock()` | Host / lead | Locks the table to start a match, or unlocks it in the lobby. |
| `applyReturns()` | Lead only | Hands pending returning humans back control at a safe turn boundary; returns their seat IDs. |
| `queueForNextRound(want)` | Spectator | Adds or removes yourself from `nextRoundQueue` for the next room. |
| `wantRematch(want)` / `startRematch()` / `followRematch()` | Members / Host | Coordinates rematch wishes, opens the next room (host only), and moves everyone over. |
| `destroy()` | Anyone | Unsubscribes from `sdk.room` events and clears timers. |

## Errors

| Code | Cause and handling |
|---|---|
| `NOT_IN_ROOM` | Called before joining a room or after the room ended. Check `sdk.room.info()` first. |
| `NOT_ALLOWED` | Non-lead called `applyReturns()` / `setTakeover()`, or non-host tried to lock/start a rematch. |
| `SEAT_TAKEN` / `SEAT_LOCKED` | Target seat is already occupied or the table is locked. Refresh UI from `snapshot()`. |
| `CONFLICT` | Concurrent room data write lost a race; `multiplayer-seats` retries automatically on lead. |

## Limits and FAQ

**Does `hideOffline: true` hide my own takeover notice from me?**
No. `snapshot().selfTakeover`, `selfPendingReturn`, and `selfNotice` are written to your private key and shown only to you; every other player still sees a normal seated player.

**What happens if the room lead disconnects mid-match?**
The platform promotes another online member to lead. `multiplayer-seats` picks up the saved seat and takeover state from `<keyPrefix>.lead` without resetting locked seats or takeovers.

**How does rematch work with spectators?**
Spectators who called `queueForNextRound(true)` are carried over in priority order when the host starts the next room via `startRematch()`.
