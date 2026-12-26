# Multiplayer lobby (`community/multiplayer-lobby`)

## 1. When to use / do not use
- This component does not call AI directly; when `sdk.capabilities().roomAi` is `true` your card can use `sdk.room.ai`, otherwise decide what a stand-in seat does in card code.
- **Use when** several people play one card in a `sdk.room` and you need the screens around the game.
- **Do not use** for the game itself, for inviting, reporting or paying: those panels belong to the platform and open through `sdk.room.open()`.

## 2. Wiring
```js
const { createRoomSeats } = await use('multiplayer-seats');
const { createRoomTurns } = await use('multiplayer-turns');
const { createRoomUi } = await use('multiplayer-lobby');

const seats = createRoomSeats({ sdk, count: 6 });
const turns = createRoomTurns({ sdk });
const ui = createRoomUi({ sdk, seats, turns, capacity: 6, sizes: [6, 8, 12] });

ui.mount(before, { title: 'Werewolf', intro: 'Find the wolves before dawn.', art: url('cover'), seatArt: (seat) => url(`seat-${seat.seatId}`), onAlone: startAlone });
ui.mountStrip(stripSlot);   // under your top bar
ui.mountHold(holdSlot);     // right above your input
ui.mountAi(aiSlot);         // next to it, when your card uses sdk.room.ai
ui.mountRecap(recapSlot, { describe: (step) => ({ label: 'AI said', text: step.action.say }) });
ui.mountWatch(holdSlot);    // for people who only watch
ui.mountRematch(resultSlot); // under your result; pass over: () => matchIsOver to createRoomUi
```

Give `before` the full height of the page. It is hidden while `view.phase` is `'play'`.

## 3. API
`createRoomUi(options)`:
- `sdk`, `seats` (from `createRoomSeats`), `turns` (optional; without it there is no waiting bar and no recap).
- `capacity`: room size for a new room. `sizes`: table sizes the host can choose; leave out to hide the choice.
- `choices`: your own settings, `[{ key, label, value, options: (size) => [{ value, label }] }]`. The host picks, everyone sees it in the lobby; `value` is what a new room begins with. Read the result with `ui.choice(key)` when you start the game on the lead's device.
- `minPlayers` (2): people needed before Start works.
- `ai` (true): whether this page can play AI in a room, or a function that tells: `() => sdk.capabilities().roomAi === true`. When the host's page has none, the lobby offers no AI and Start waits until every seat is taken. Pass the same as `aiFill` to `createRoomSeats`. Return `'always'` when AI has a part even with a person on every seat, such as a narrator.
- `failed`: `{ read(), retry() }`, when your card uses `sdk.room.ai`. `read()` is true on every page while the game waits because AI gave no answer, so keep that in the room's data; `retry()` is called on the lead's device only and asks again.
- `idle`: `{ read(), resume() }`, when your card finds out itself that nobody is playing. `read()` gives `{ status: 'active' | 'prompting' | 'paused', promptDeadlineAt }` on the clock of `sdk.room.now()`. Left out, `turns` has it.
- `openSeats` (false): friends may sit down after the start. Then also pass `onStart()` and `started()`, and call `ui.refresh()` when `started()` changes.
- `over()`: true while your result is on the page. `mountRematch` shows itself only then. Call `ui.refresh()` when it changes.
- `missed`: `{ items(), clear() }`, when your card keeps what AI did for an absent player itself. Left out, `turns` has it.
- `locale`, `copy`: language (default: the player's) and replacement words by key.

Returns:
- `create()`: what "Play with friends" on the opening does, for a button of your own elsewhere. Needs `mount`.
- `mount(el, { title, intro, art, seatArt, seatName, layout: 'grid' | 'ring', roomOptions, onAlone, onLeave, autoJoin, ended })`, `mountStrip(el)`, `mountHold(el)`, `mountAi(el)`, `mountRecap(el, { describe })`, `mountWatch(el)`, `mountRematch(el, { onNext, onLeave })`: each returns a function that removes it. `seatName(seat, index)` lets the card provide a localized character name for AI-filled seats. `autoJoin: false` keeps the invite link on the page from bringing a player back in; pass it when you mount again after they left. `ended`: the `view().endReason` of the room before, to say on the opening why it is over.
- `choice(key)`: what holds for one of your `choices` at the present table size.
- `view()`, `subscribe(fn)`, `refresh()`, `destroy()`. `view.phase` is `'none' | 'lobby' | 'play' | 'replaced'`; `view.online` is false while reconnecting: keep the player's draft and disable your send button.
- Actions, if you draw your own buttons: `invite`, `members`, `member(id)`, `sit`, `stand`, `leave`, `start`, `resize(n)`, `fill(on)`, `choose(key, value)`, `takeOver`, `wantNext(on)`, `next()`, `resume()`, `pay()`, `askAgain()`, `closeRecap`, `useHere`.

## 4. Rules to keep
- Use seat ids as the actor ids of `turns.startStep()`. The waiting bar finds the seat by that id.
- "Stop waiting" only marks the seat as played by AI. Your lead code reacts to it: `turns.updateActorOwner(seatId, null, { humanMemberId })`, then `turns.submitForAi(...)`.
- Room AI is paid by whoever in the room takes it on, on the platform's page: your card never learns who, and shows no amounts. Start opens that page when AI has a part and nobody pays yet; `mountAi` stays until somebody does. Do not open it yourself as well. At a table that hides who dropped and has a person on every seat, neither the page nor the bar appears, not even after somebody drops: it would tell who. If nobody pays, make the default move for the absent player yourself, without a word. The bar reads `sdk.room.ai.status()`; your card stops asking while that is not `'ready'` and goes on when `room:ai` says it is.
- When nobody has played for a round, multiplayer-turns holds AI and the waiting bar asks whether anyone is there. That needs the players' moves to go through `turns`; if yours do not, pass `idleRoundsBeforePause: null` to `createRoomTurns`.
- Before each turn the lead calls `seats.applyReturns([seatId])`, and before the first turn `seats.applyReturns()`. Otherwise a player who dropped in the lobby and came back is still played by AI.
- Another game is another room. Only the host opens it; the others get a button to follow, and nobody is moved by themselves. Every component of the old room is finished then: when `sdk.room.info().code` changes, `destroy()` them and create them again, `multiplayer-lobby` last. Member ids change too.
- While your card hides presence, do not show `sdk.room.info().host` or a member's presence yourself; read `ui.view()` or `seats.snapshot()`.
- Names come from other players. Put them in with `textContent`.

## 5. Look
Set these on any ancestor. Set the ones on the same line together, or text may end up unreadable on your colour.

| Variables | For | When not set |
|---|---|---|
| `--hr-room-bg`, `--hr-room-face`, with `--hr-room-ink`, `--hr-room-sub` | page, panels, text, quieter text | `--chat-bg`, `--chat-surface`, `--chat-text`; `sub` is mixed from `ink` and `bg` |
| `--hr-room-go` with `--hr-room-on` | main button and its text | `ink` on `bg`, reversed |
| `--hr-room-bar` with `--hr-room-bar-ink` | top bar and its text | `face` and `ink` |
| `--hr-room-soft`, `--hr-room-line` | other buttons, dividers | mixed from `ink` |
| `--hr-room-r`, `--hr-room-r-btn` | corners of panels and buttons | `12px`, `22px` |

These names, meanings and defaults do not change; new ones may be added. All rules sit in `@layer hr-comp`, so your own rules win. The reconnecting line and the waiting bar keep their own warning colours whatever you set here; a rule of your own can still restyle them. Invite, member list and report are the platform's screens and do not follow these.

Your own rules win over the component's. If your card resets every button (`button{background:none}`), leave the component out: `button:where(:not(.hr-room *))`.
