# Touch joystick and keys

Use touch, keyboard, mouse and gamepads with one action map and adjustable buttons.

**When to use it**: Games with real-time controls, such as moving, jumping or shooting. Cards with only menus and buttons do not need it.

![The same game: a stick and buttons on a phone, key hints on a computer](media/cover.webp)

*The same game: a stick and buttons on a phone, key hints on a computer*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/virtual-input --dir my-game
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
hearthroom component add community/virtual-input --dir my-game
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
export async function start({ sdk, use }) {
  const { createVirtualInput } = await use('virtual-input');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = `
    <div id="field" style="position:relative;height:100dvh;overflow:hidden;background:#1b2440">
      <button id="keys" style="position:absolute;top:12px;right:12px;min-height:44px">Controls</button>
      <div id="ship" style="position:absolute;left:50%;top:40%;font-size:32px">▲</div>
    </div>`;
  const field = root.querySelector('#field');
  const ship = root.querySelector('#ship');

  const input = createVirtualInput({
    container: field,
    storageKey: 'my-game-controls',
    sdk,
    actions: {
      move: {
        type: 'axis2d', label: 'Move', touch: 'joystick',
        keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' },
        altKeys: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
      },
      boost: { type: 'button', label: 'Boost', keys: ['Space'], touch: { kind: 'button', slot: 'primary' } },
    },
  });
  root.querySelector('#keys').onclick = () => input.openSettings();

  let x = 0;
  let y = 0;
  let frame = 0;
  const step = () => {
    const speed = input.pressed('boost') ? 6 : 3;
    const move = input.axis('move');
    x += move.x * speed;
    y += move.y * speed;
    ship.style.transform = `translate(${x}px, ${y}px)`;
    frame = requestAnimationFrame(step);
  };
  step();

  sdk.on('dispose', () => {
    cancelAnimationFrame(frame);
    input.destroy();
  });
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** A triangle in the middle of the screen. On a phone, move it with the joystick at the bottom left, and hold “Boost” to go faster. On a computer, move with WASD or the arrow keys and hold the space bar to boost; key hints appear in a corner. Press “Controls” to change the keys.

## API

### `createVirtualInput(options)`

| Option | Required | Description |
|---|---|---|
| `container` | Yes | The element of the game screen, where the joystick and buttons go. Set `position: relative` on it. |
| `storageKey` | Yes | The name under which the player’s key changes are saved. Use a different one for each game. |
| `actions` | Yes | Your actions, described in the table below. |
| `touchLayout` | No | The touch layout: `joystickMode` (`floating` follows the finger, `fixed` stays put), `handedness` (`left-stick`, `right-stick`), `radiusPx` (52), `deadzone` (0.14), `safeBottomPx` (16). Set `dragStick` for tap-to-select, drag-to-move; see the last section. |
| `gamepad` | No | Turns on controllers. Its fields are listed below. |
| `showKeyHints` | No | Whether to show key hints on computers. On by default. |
| `autoOnly` | No | Always follow the last input used and hide the mode switch. Keys can still be changed. Off by default. |
| `acceptKey` | No | A function that receives the key event. Return `true` to use the key, `false` to leave it to the game or browser. Releasing a key always ends the press. |
| `sdk`, `locale`, `copy` | No | The interface language and text. Pass `sdk` to use the player’s language. |
| `storage` | No | Your own storage `{ get, set }`. By default the browser stores it. |

### `gamepad` fields

| Field | Description |
|---|---|
| `axis` | The name of the `axis2d` action driven by the left stick and D-pad. |
| `buttons` | Which button triggers each action, as `{ action: button }`: `'accept'`, `'cancel'` or a standard index 0–11. Use each button once. |
| `deadzone` | How far the stick must move before it counts, from 0 up to but not including 1. Default 0.2. |
| `back` | The action that leaves a text box while the player is typing. Without it, the controller’s own back button does this. |
| `accept` | A function. Return `false` to stop reading the controller, for example while your own menu covers the game. |

### Action types

Every action needs `type` and `label`:

| `type` | Use | Settings |
|---|---|---|
| `axis2d` | Movement | `keys: { up, down, left, right }`, one key code each, with a second set in `altKeys`; `touch: 'joystick'`. |
| `button` | Press or hold | `keys` is an array of key codes; `mouse: 'left'` or `'right'`; `touch: { kind: 'button', slot: 'primary' }`. |
| `pointer2d` | Aiming, picking a spot | No keys to set. |
| `swipe4` | Swiping up, down, left or right | Receive it with `on('swipe', …)`. |

Key codes are the browser’s `KeyboardEvent.code`, such as `KeyW`, `Space` and `ArrowUp`.

### The returned object

| Member | Description |
|---|---|
| `axis(name)` | The movement direction `{ x, y }`, each from -1 to 1. Down is positive. |
| `pressed(name)` | Whether the button is held down. |
| `pointer(name)` | The pointer position `{ x, y, nx, ny, down }`, where `nx` and `ny` are ratios from 0 to 1. |
| `scheme` | `touch` / `kbm` / `gamepad` |
| `padHint(action)` | Button label and icon, or null for an unbound action. |
| `bindings()` | A copy of the active keyboard and mouse bindings. Read it again on `bindings:change`. |
| `padBindings()` | A copy of the active controller bindings. |
| `rebindPad(action, index)` | Swap buttons for this controller family. Returns false for invalid or fixed bindings. |
| `customized()` | True if keyboard or controller bindings differ from defaults. |
| `on(event, fn)` | Listens for `action`, `axis`, `swipe`, `navigate`, `gamepad:change`, `scheme:change`, `bindings:change` or `settings`, and returns a function that stops listening. |
| `openSettings()`, `closeSettings()` | Open and close the control settings. While open, the game receives no input. |
| `resetBindings()` | Restores the default keys. |
| `setEnabled(on)` | Pauses or resumes all input, for example during a story scene. |
| `showMonitor(on)`, `subscribeDebug(fn)` | Show the current input values, for debugging. |
| `destroy()` | Removes all elements and listeners. |

`createInputCore`, which has no visuals, is also exported, along with `keyLabel`, `shapeStick`, `isTextTarget`, `inputLocale` and `VIRTUAL_INPUT_TEXT`.

## Errors

With wrong settings, `createVirtualInput` throws a `TypeError`:

| Message | Cause and fix |
|---|---|
| `container must be an element` | The element is not on the page yet, or the selector is wrong. |
| `storageKey is required` | `storageKey` is missing. |
| `actions must name at least one action` | `actions` is empty. |
| `action "…" needs a type and a label` | This action has no `label`. |
| `action "…" keys need up, down, left and right` | List all four directions for `axis2d`; put `null` for those you do not want. |
| `action "…" keys must be a list of key codes` | The `keys` of a `button` must be an array, such as `['Space']`. |

When the browser cannot save, there is no error; the keys just go back to the defaults after a reload.

## Limits and FAQ

**The joystick goes off screen or sits in the wrong place?**
`container` does not have `position: relative`, or it has no height.

**Do I need to read it every frame?**
For movement and holding, yes: read `axis()` and `pressed()` in your game loop. If you only need to know about a single press, use `on('action', …)`.

**Will the character move while the player types in a text box?**
No. While a text box has focus, keys do not count as game input.

**Are gamepads supported?**
Yes. Focus the game and press a button. Xbox, PlayStation and Nintendo Switch Pro controllers need a browser that exposes a standard mapping. Unknown standard devices use position symbols.

The left stick and D-pad share movement. Confirm and back follow the controller (A/B or ×/○). In automatic mode, hints follow the last input. In Controls, select an action and press another button to swap. Changes are saved separately for each family.

If the browser blocks access or provides no standard mapping, use touch or keyboard and mouse.

```js
const input = createVirtualInput({
  container: field, storageKey: 'my-controls', autoOnly: true,
  actions: {
    move: { type: 'axis2d', label: 'Move', touch: 'joystick',
      keys: { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD' } },
    use: { type: 'button', label: 'Use', keys: ['Space'] },
    back: { type: 'button', label: 'Back', keys: ['Escape'] }
  },
  gamepad: { axis: 'move', buttons: { use: 'accept', back: 'cancel' }, back: 'back' }
})
input.on('gamepad:change', () => { field.title = input.padHint('use').label })
```

## Share a surface between taps and movement

Set `touchLayout.dragStick` and the floating stick waits for a drag. A tap stays with your game.

| Field | Description |
|---|---|
| `region` | Where a drag can start: `'half'` is the stick’s half of the screen, `'all'` is the whole surface. Default `'half'`. |
| `thresholdPx` | How far the finger must move, in CSS pixels, before it counts as a drag. Default 10. |
| `accept` | `(start, event)`, called once at that distance. Return `true` to start the stick, `false` to leave the drag to your game. Without it, every drag starts the stick. |

```js
const pad = createVirtualInput({
  container: field, storageKey: 'controls', autoOnly: true,
  actions: { move: { type: 'axis2d', label: 'Move', touch: 'joystick',
    keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' } } },
  touchLayout: { dragStick: { region: 'all', thresholdPx: 10,
    accept: (start, event) => start.target === field && event.isPrimary } },
  acceptKey: event => !event.isComposing && !event.ctrlKey && !event.metaKey,
})
const refresh = () => { field.title = pad.bindings().move.up.filter(Boolean).join(' / ') }
refresh()
pad.on('bindings:change', refresh)
```
