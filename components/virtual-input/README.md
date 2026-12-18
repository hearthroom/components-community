# Touch and keyboard controls

This component (`community/virtual-input`) handles both mobile touch and desktop keyboard-and-mouse controls from one action map. You declare the actions your game needs (a movement stick, primary and secondary buttons, swipes, or pointer tracking). On phones it draws a virtual joystick and action buttons; on desktop it shows a collapsible key-hint card, plus a full Controls settings overlay (scheme switcher, floating or fixed stick, left/right handedness, key rebinding, and conflict swapping).

All built-in labels come in Traditional Chinese, Simplified Chinese, English, Japanese, and Korean, and colors follow the chat page theme automatically.

**When to use it**: Best for action, real-time, or board games played on both phones and desktops that need a joystick, action buttons, or keyboard shortcuts. Skip it if your card only uses regular clickable UI buttons.

![Touch joystick and action buttons rendered by community/virtual-input.](media/preview.webp)

*Touch joystick and action buttons rendered by `community/virtual-input`.*

## Install

```sh
hearthroom component add community/virtual-input --dir my-game
hearthroom media manifest my-game
```

This component has no dependency on `official/game-core`. After running the second command, give `dist/index.mjs` a short key (such as `virtual-input`) in your asset manifest.

## Minimal example

```js
const { createVirtualInput } = await import(url('virtual-input'));

const input = createVirtualInput({
  container: document.querySelector('#stage'),
  storageKey: 'my-game-controls',
  sdk,
  actions: {
    move: {
      type: 'axis2d', label: 'Move', touch: 'joystick',
      keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' },
      altKeys: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
    },
    fire: { type: 'button', label: 'Fire', touch: { kind: 'button', slot: 'primary' }, keys: ['Space'] },
  },
});

// Read inside your game loop:
const { x, y } = input.axis('move');
if (input.pressed('fire')) shoot();

// Open settings (typically from a top-bar button):
settingsButton.onclick = () => input.openSettings();
// Clean up on exit: input.destroy();
```

## API

### `createVirtualInput(options)`

Creates the input layer, mounts touch controls and key hints, and returns the control object. Throws `TypeError` if `container` or `storageKey` is missing.

| Parameter | Required | Default | Description |
|---|---|---|---|
| `container` | Yes | — | Game container element where touch controls, key hints, and settings mount |
| `storageKey` | Yes | — | Storage key for saving player bindings and touch preferences |
| `actions` | Yes | — | Action definitions: `axis2d` (each direction in `keys` takes a single key code string; put secondary keys in `altKeys`), `button` (`keys` is an array; accepts `mouse: 'left' \| 'right'` and `hint: { group?, hidden? }`), `swipe4`, `pointer2d` |
| `touchLayout` | No | `{}` | Touch options: `joystickMode` (`'floating' \| 'fixed'`), `handedness` (`'left-stick' \| 'right-stick'`), `radiusPx` (`52`), `deadzone` (`0.14`), `safeBottomPx` |
| `showKeyHints` | No | `true` | Shows the bottom-right key hint card in keyboard mode |
| `sdk` | No | `null` | Optional, used to detect the player's locale |
| `locale`, `copy` | No | auto-detected | Override locale or any string in `VIRTUAL_INPUT_TEXT` |
| `storage` | No | `localStorage` | Custom `{ get(key), set(key, value) }` storage |

### Returned object and other exports

| Member | Description |
|---|---|
| `scheme` | Active input scheme (`'touch'` or `'kbm'`) |
| `axis(name)` | Current `{ x, y }` vector for an `axis2d` action |
| `pressed(name)` | Whether a `button` action is currently pressed |
| `pointer(name)` | Current `{ x, y, nx, ny, down }` for a `pointer2d` action |
| `on(event, cb)` | Subscribe to `'action'`, `'axis'`, `'swipe'`, `'scheme:change'`, `'bindings:change'`, or `'settings'`; returns unsubscribe function |
| `openSettings()`, `closeSettings()` | Open or close the Controls overlay (pauses game input while open) |
| `resetBindings()` | Restore all default key bindings |
| `setEnabled(on)` | Enable or pause all input |
| `showMonitor(on)`, `subscribeDebug(cb)` | Toggle the single-line debug bar or subscribe to live input snapshots |
| `destroy()` | Remove all listeners and DOM nodes |
| `createInputCore`, `keyLabel`, `shapeStick`, `isTextTarget`, `VIRTUAL_INPUT_TEXT`, `inputLocale` | Headless core and helpers |

## FAQ

**Why do keycaps show W / A / S / D on AZERTY or other non-QWERTY keyboards?**
Bindings match physical key positions (`KeyboardEvent.code`), and keycap labels use QWERTY names so relative finger positions stay consistent across layouts.

**Are gamepads or Pointer Lock supported?**
No. Those browser APIs are not available in the game environment; this component handles touch, keyboard, and standard pointer input only.

**Will single-key shortcuts fire while the player types in a text field?**
No. Focusing a text input automatically pauses single-key actions, shows a paused status on the collapsed key pill, and resumes once focus leaves.

**What if my card only uses keyboard shortcuts and has no touch controls?**
If no action defines a `touch` field, the touch layer renders nothing at all.

**Will a fixed joystick or right-handed layout overlap the bottom-left status pill?**
No. Whenever a fixed joystick or right-handed swap places controls in the bottom-left corner, the component automatically raises the bottom margin to at least 144px to clear it.
