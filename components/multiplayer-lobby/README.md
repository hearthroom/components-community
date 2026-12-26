# Multiplayer lobby

The screens around a game that friends play together: the two opening buttons, a lobby with seats and invites, a line that appears while you are reconnecting, a bar while the table waits for someone, and a short list of the moves made for you while you were away. It draws them from `community/multiplayer-seats` and `community/multiplayer-turns`; the rules and the game itself stay in your card.

**When to use it:** Cards that several people play in one room. A single-player card does not need it.

![The lobby across three states: a room just opened, four friends seated around the table, and a guest reconnecting.](media/cover.webp)

*The lobby across three states: a room just opened, four friends seated around the table, and a guest reconnecting.*

## Install

```sh
hearthroom component add community/multiplayer-lobby --dir my-card
hearthroom media manifest my-card
```

## Minimal example

```js
const { createRoomSeats } = await use('multiplayer-seats');
const { createRoomUi } = await use('multiplayer-lobby');
const seats = createRoomSeats({ sdk, count: 6 });
const ui = createRoomUi({ sdk, seats, capacity: 6, sizes: [6, 8, 12] });
ui.mount(document.querySelector('#before'), { title: 'My game', onAlone: startAlone });
ui.mountStrip(document.querySelector('#strip'));
ui.subscribe((view) => { if (view.phase === 'play') showGame(); });
```

`#before` holds everything before the game and hides itself when the game starts. `mountHold` and `mountRecap` need `community/multiplayer-turns`. Colours and corners follow the page; set `--hr-room-*` variables to change them.

## FAQ

**Who sees that someone dropped?** For the first three seconds nobody. After that the player sees a line on their own screen, and friends see a faded face. While the seats hide presence, friends see no change at all.

**Can I draw my own seats?** Yes. `seatArt(seat, document)` returns a picture address or an element for each seat.

**Can friends join after the start?** Pass `openSeats: true` together with your own `onStart` and `started`.
