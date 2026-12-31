# Touch, keyboard, mouse and gamepad controls

Load the bundle from the card's asset manifest and create one input layer over the game:

    const { createVirtualInput } = await import(url('virtual-input'));
    const input = createVirtualInput({ container: stage, storageKey: 'my-game-controls', sdk,
      actions: {
        move: { type: 'axis2d', label: 'Move', touch: 'joystick',
          keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' },
          altKeys: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' } },
        fire: { type: 'button', label: 'Fire', keys: ['Space'], touch: { kind: 'button', slot: 'primary' } },
      } });

- Read input every frame: input.axis('move') gives { x, y, magnitude } inside the unit
  circle; input.pressed('fire') is true while held. on('action', cb) gets
  { action, pressed } on every press and release.
- axis2d keys take one KeyboardEvent.code per direction; put the second key in altKeys.
  Button keys are a list; add mouse: 'left' or 'right' for a mouse button.
- Touch buttons use slot 'primary', 'secondary' or 'aux'. Actions without touch get no
  on-screen control, so a keyboard-only card draws nothing on phones.
- swipe4 actions arrive through on('swipe', ({ action, dir }) => ...); pointer2d actions
  are read with input.pointer(name).
- Give the player a button that calls input.openSettings(); game input pauses while the
  settings are open. Bindings and touch preferences persist under storageKey.
- touchLayout.handedness is 'left-stick' or 'right-stick'; joystickMode is 'floating'
  or 'fixed'. Controls at rest in the bottom-left corner sit at least 144px up, clear
  of the host's floating capsule.
- Keys typed into an input or textarea never trigger actions.
- Pointer lock is separate from gamepad support. Use a focused game container.
- Call input.destroy() when the game view goes away; it removes every listener it added.
- Local preview: run `hearthroom game preview <card-dir>` to inspect both touch
  controls on phone (`390x844`, coarse touch emulated) and keyboard hints on desktop
  (`1440x900`) locally with a synthetic SDK (zero credits) plus console errors
  (add `--serve` for an interactive local URL).

## Share a surface between taps and movement

With dragStick, the floating stick waits until a primary touch moves thresholdPx CSS pixels (default 10). The region is the chosen half (half) or the entire surface (all). At that distance, accept(start, event) returns true to start the stick, false to leave the gesture with the game. A tap stays a tap. Return true from acceptKey(event) to handle a keydown, false to pass it through. Keyup always releases held keys. autoOnly follows the last input and keeps rebinding available without a mode switch. bindings() returns a copy. Read it again on bindings:change.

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

## Standard gamepads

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

- Opt in with `gamepad: { axis?: string, buttons: Record<string, number | 'accept' | 'cancel'>, back?: string, deadzone?: number, accept?: () => boolean }`. Use existing action names. Map each button once. Indices 0–11 are the four face buttons, bumpers, triggers, select/start and stick clicks in standard Gamepad order. The left stick (radial deadzone 0.2) and D-pad drive the axis. Unsupported mappings and denied access leave other inputs available.
- Focus the game when entering it. In automatic mode, press a button to switch. The most recently operated controller wins. Xbox and Switch Pro use A/B for accept/cancel, PlayStation uses ×/○. Unknown devices use south/east. Exports `padFamily(id)` and `padButton(family, index)` resolve a device and its button. Use `input.padHint(action)` for the current label and icon (null if unbound). Refresh hints on `scheme:change`, `gamepad:change` and `bindings:change`.
- `input.padBindings()` returns a copy. `input.rebindPad(action, index): boolean` swaps conflicting actions unless fixed. Control settings use the standard confirm/back pair to navigate even after remapping. `input.customized()` covers keyboard and all controller families. `resetBindings()` restores both. Only bindings are saved, never device identifiers.
- Route `on('navigate', ({dir}) => …)` to menus for up/down/left/right with hold repeat. Buttons emit edges through the usual action channel. Set `back` to the action that leaves a text field. Use `accept` to suspend polling under custom overlays. On blur, disconnect or sleep, release controls and return the stick to center before resuming. Keep live input outside deterministic replays.
