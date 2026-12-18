# AI wait stage & recovery

Load the bundle from the card's asset manifest to turn AI wait time into an
interactive staging area and surface the platform's native recovery buttons
whenever a turn fails inside a full-page or overlay card:

    const { createWaitStage } = await import(url('wait-stage'));

    const waitStage = createWaitStage({
      sdk,
      banters: {
        default: ['The crew is checking the radar…', 'A kettle whistles in the back room.'],
        summarizing: ['Archiving earlier chapters—longer stories take a little longer.'],
      },
      interactions: [
        { id: 'cheer', label: 'Cheer', reply: 'Your teammate grins and waves back!' },
        { id: 'tea', label: 'Pour tea', reply: 'Warm tea poured.' },
      ],
    });

    const unmount = waitStage.mount(document.querySelector('#wait-slot'), {
      mode: 'card', // 'card' | 'overlay' | 'bar'
      renderSlot: (el, state) => { el.textContent = state.phase === 'summarizing' ? 'Packing logs…' : 'Listening…'; },
    });

    // Optional: show an instant local reaction the moment the player submits:
    // waitStage.start('preparing', { preview: 'Check passed! The bridge erupts in cheers…', previewMs: 2200 });
    // Clean up on dispose: unmount(); waitStage.dispose();

- Automatic platform binding: reads `sdk.generation.get()` on load and listens to
  `generation:phase` (`idle`/`preparing`/`summarizing`/`thinking`/`writing`),
  `generation:outcome`, `conversation:switch`, and `dispose`. Degrades safely on
  older pages without `sdk.generation`.
- Elapsed timer: stays quiet under 3 seconds (`elapsedThresholdSec: 3`) so short
  turns do not flash a counter, then shows live seconds while silencing repeated
  screen-reader announcements.
- Native recovery buttons: when `generation:outcome` arrives, renders the host's
  `label`, `sub`, and `actions` buttons directly inside your stage. Clicking any
  button calls `sdk.generation.act(action)` synchronously inside the click handler
  so the trusted user gesture is never lost (`UNAUTHORIZED`). Duplicate clicks are
  blocked while an action is in flight to protect the 3/min rate limit.
- Zero-cost isolation: wait-stage banters, previews, and local interactions make
  zero AI calls and never read or mutate `game-core` `game.state` or `ctx.rng`.
  Never display estimated credits, caps, or "free" labels in custom copy.
- Single-owner boundary with `official/game-core` / `community/game-turn-ux`:
  - **Main-chat cards (no `game-core`)**: `wait-stage` owns both wait-time staging
    and platform recovery buttons (`recovery: 'auto'` resolves to `true`).
  - **Full-page `game-core` cards (with `community/game-turn-ux`)**: failure recovery
    buttons belong strictly to `community/game-turn-ux` (and `community/game-barrier`);
    `wait-stage` handles **wait-time staging only** so two sets of retry buttons never
    appear or double-hit the 3/min rate limit. `recovery` defaults to `'auto'`
    (automatically disabled whenever `{ game }` is passed or `.hr-turn-bar` is mounted
    in the document; you may also pass `recovery: false` explicitly). Wrap turns in
    `waitStage.start('preparing'); try { await turnUx.execute(steps); } finally { waitStage.stop(); }`
    so pre-flight rejections never leave the stage open.
- Local check: run `hearthroom game preview <card-dir>` to verify phone (390x844)
  and desktop (1440x900) layouts with zero console errors before pushing.
