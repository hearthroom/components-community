# Game header, tips and components drawer

Load the bundle from the card's asset manifest and create the header once the barrier exists:

    const { createGameHud } = await import(url('game-hud-kit'));
    const hud = createGameHud({ container: root, barrier, sdk, field: playArea, title: 'My Game',
      components: [{ id: 'community/virtual-input', name: 'Virtual input', role: 'Drives the joystick and keys.' }],
      settingsAction: { onClick: () => input.openSettings() },
      audio: { muted: false, onToggle: (muted) => adapter.setMuted(muted) } });

- container is the card's root inside the stage; the 44px header and an empty
  hud.statusSlot are put at its top. Pass the game-barrier controller as barrier so the
  back button is the barrier's own close button.
- field is the element the play area fills; tips and banners are placed over it.
- The ⚙ button appears only with settingsAction, the sound button only with audio; the
  Components button is always there and opens the drawer.
- components lists what the card uses: id is the catalog id, name and role are text for
  the player in their language. Each row gets a copy-install button and a link to the
  component's page on the site the card runs on.
- drawerToggle adds one switch at the top of the drawer, for example a debug monitor.
- hud.showTip(text, { autoHideMs, inline, host }) shows one tip; autoHideMs 0 keeps it
  until hud.playerActed() or its close button. hud.showBanner(text, subtitle, ms) shows
  a short centred phase banner.
- hud.drawerOpen tells the game to pause while the drawer covers it. Esc closes the
  drawer and stops there, provided the hud was created before your input components;
  otherwise check hud.drawerOpen in your own Esc handler.
- The host's control row already shows the model, credits and record button: do not
  add them to this header.
- Restyle with CSS variables on the card root: --hr-hud-bg, --hr-hud-fg, --hr-hud-muted,
  --hr-hud-border, --hr-hud-surface, --hr-hud-accent, --hr-hud-font, --hr-hud-radius,
  --hr-hud-height (keep 44px or more). Unset ones follow the chat theme.
- buttons: { settings: false, sound: false, components: false } hides a right-hand
  button; icons: { settings, sound, muted, components } takes SVG markup or an element.
  header: false draws no header: place barrier.closeButton() and a button that calls
  hud.openComponentsDrawer() yourself. The back button cannot be hidden otherwise.
- Call hud.destroy() when the game view goes away.
- Standalone touch/mouse ghost-click guard (zero HUD code or CSS loaded):

    const { guardPointerClick } = await use('game-hud-kit', 'dist/guard-pointer-click.mjs');
    // 1-arg (safe default): keeps ordinary click-only buttons working; blocks A->B ghost clicks
    const dispose = guardPointerClick(stageRoot, controller.signal);
    // 2-arg (explicit pointerup surface): suppresses trailing click after any pointerup on hudLayer
    const disposeSurface = guardPointerClick(stageRoot, hudLayer, controller.signal);

  Two modes:
  - Without `surface` (`guardPointerClick(root)` or `guardPointerClick(root, signal)`):
    ordinary `click`-only buttons continue working for both touch and mouse; only suppresses
    a trailing synthesized `click` (`detail > 0`) when its target switched away from the pressed
    control (e.g. pressing A mounted a new overlay button B over the same point).
  - With `surface` (`guardPointerClick(root, surface, signal?)`): explicitly for areas whose
    controls commit on `pointerup`—suppresses the trailing synthesized `click` (`detail > 0`)
    after any primary-button `pointerup` inside `surface`.
  In both modes, keyboard, screen-reader and programmatic activations (`detail === 0`) pass
  through untouched. Also re-exported from `dist/index.mjs`; returns an idempotent `dispose()`.
- Standalone Android auto-fullscreen helper (zero HUD code or CSS loaded):

    const { createAndroidFullscreen, fullscreenLabel } = await use('game-hud-kit', 'dist/android-fullscreen.mjs');
    const fs = createAndroidFullscreen({ target: stageRoot, onChange: syncSettings, signal: controller.signal });

  Clicks the host's own `[data-lt="fullscreen"]` control once on the player's first tap on
  Android phones/tablets (including tablets requesting Desktop site) so host dialogs stay
  inside fullscreen, without calling `requestFullscreen()` directly. Remembers explicit player
  exits in `localStorage` (`lt.android.fullscreen.v1`), ignores transient button unmount,
  app switch (`doc.hidden`), `pagehide`, or `dispose`, and stays silent on iOS/desktop/PWA.
  Exposes `supported()`, `enabled`, `isActive()`, `setEnabled(on)`, `sync()`, `dispose()`,
  plus `isAndroidDevice(win?)`, `isStandaloneDisplay(win?)`, `fullscreenLabel(locale?)`,
  and `FULLSCREEN_LABELS`. Also re-exported from `dist/index.mjs`.
- Standalone DOM-free callout placement (zero HUD code or CSS loaded):

    const { placeCallout } = await use('game-hud-kit', 'dist/place-callout.mjs');
    const pos = placeCallout({
      bounds: { x, y, width, height }, anchor: faceRect /* { x, y, width, height }, a point { x, y }, or null */,
      size: { width, height }, avoid: [faceRect, ...otherFaces, controlsRect], placed: placedBoxes,
      order: ['top', 'bottom', 'left', 'right'],
    });

  Pure function: no DOM, no text measurement, no speaking order. Tries `order` sides,
  clamps the box inward inside `bounds`, then rejects a side when the box or its tail hits
  `avoid` or `placed`; the box sits 8 px from the anchor. For a rect anchor the distance is
  measured from the chosen edge, so pass the same face rect as `anchor` and in `avoid`; the
  box then falls below or beside the face when there is no room above. A partly visible rect
  counts only for its visible part. Returns
  `{ ok: true, side, box: { x, y, width, height }, from: { x, y } | null, tail: { x, y } | null }`.
  Draw the tail from `from` to `tail`; both are `null` when `anchor` is null or off screen.
  When nothing fits, returns
  `{ ok: false, side: null, box: null, from: null, tail: null, bounds }` with the usable bounds.
  Also re-exported from `dist/index.mjs`. Call it once per box, feeding earlier boxes into
  `placed`; on no solution keep required text in a reserved scrolling area.
- Local preview: run `hearthroom game preview <card-dir>` to render the full-page
  game locally with a synthetic SDK (zero credits), capture phone (`390x844`) and
  desktop (`1440x900`) screenshots, and report console errors (add `--serve` for an
  interactive URL or `--theme both` for dark and light shots).
