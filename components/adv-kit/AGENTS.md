# Visual novel toolkit

Load the bundle from the card's asset manifest. The kit times and guards things;
your card parses the AI reply and draws every image and line itself.

    const { createSceneTable, createSceneDirector, createGallery } = await import(url('adv-kit'));

- Parse each reply into pages first: headers (day, place, time), scene keys and
  dialogue beats. Feed each page to director.step({ pre, b }, render); it waits
  for the transition before calling render.
- Backgrounds are looked up as place, then place@time for the current time, then other times. A missing key keeps the
  previous scene; pass fallbackFile to createSceneDirector for an unknown place.
- createCoverTransition is the only piece that adds DOM: a full-cover skip button.
  Inject transitionCss() once into document.head.
- Count a picture in the gallery only from createRewindHost's 'performed' event,
  so streaming or unfinished pages never unlock it. With an async store
  (sdk.save.set) recordPerformed returns a promise; await it.
- createMusicBinding needs a player object { unlock(), music(scene, mix), stop() }.
  Wrap your own music player in a small adapter with these three functions.
- Save slots and rewind use sdk.archive (declare the archive capability). Archive
  writes are limited to 10 a minute, save count has a limit (LIMIT_REACHED), and
  outside a click the platform asks the player first: run archive actions from a
  click handler through createArchiveSession's prepare then confirm.
- save, open, start and fork switch to another conversation. Success is either
  status 'ok' or 'stale' with settled 'resolved' (whichever of reply and switch
  arrives first); both carry the platform's value. After a switch the old
  archive session answers stale and the panel overlay is cleared: on
  conversation:switch dispose it, set the overlay again if the panel stays open,
  create a new session, and reopen the stage with sdk.stage.open() (the platform
  closes it on every switch). One archive action runs at a time; BUSY refusals
  count toward the 10 a minute.
- createHistoryReader needs sdk.history; check history.capabilities().available
  before using it and keep the card playable without it.
