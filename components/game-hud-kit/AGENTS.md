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
- Local preview: run `hearthroom game preview <card-dir>` to render the full-page
  game locally with a synthetic SDK (zero credits), capture phone (`390x844`) and
  desktop (`1440x900`) screenshots, and report console errors (add `--serve` for an
  interactive URL or `--theme both` for dark and light shots).
