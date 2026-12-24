# Touch joystick and keys

One setup that supports both touch on phones and keyboard and mouse on computers. Phones get a joystick and buttons; computers use keys and show key hints, and players can change the keys themselves. Your code only asks “which way to move, and is boost pressed”, whatever device the player uses.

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
| `touchLayout` | No | The touch layout: `joystickMode` (`floating` follows the finger, `fixed` stays put), `handedness` (`left-stick`, `right-stick`), `radiusPx` (52), `deadzone` (0.14), `safeBottomPx` (16). |
| `showKeyHints` | No | Whether to show key hints on computers. On by default. |
| `sdk`, `locale`, `copy` | No | The interface language and text. Pass `sdk` to use the player’s language. |
| `storage` | No | Your own storage `{ get, set }`. By default the browser stores it. |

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
| `scheme` | Whether the player is using `touch` or `kbm` right now. |
| `on(event, fn)` | Listens for `action`, `axis`, `swipe`, `scheme:change`, `bindings:change` or `settings`, and returns a function that stops listening. |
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
Not at present.
