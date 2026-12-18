# Touch and keyboard controls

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
- There is no pointer lock and no gamepad support in the card sandbox.
- Call input.destroy() when the game view goes away; it removes every listener it added.
- Local preview: run `hearthroom game preview <card-dir>` to inspect both touch
  controls on phone (`390x844`, coarse touch emulated) and keyboard hints on desktop
  (`1440x900`) locally with a synthetic SDK (zero credits) plus console errors
  (add `--serve` for an interactive local URL).
