# Beat-by-beat dialogue reader

Load the bundle from the card's asset manifest to turn streaming AI replies into
one-beat-at-a-time dialogue boxes with fault-tolerant speaker, expression, and
scene-header parsing:

    const { createBeatPager, toAdvKitStep } = await import(url('beat-pager'));

    const pager = createBeatPager({
      sdk,
      parser: {
        speakers: ['Alice', 'Bob'],
        expressions: ['normal', 'smile', 'surprised'],
        expressionAliases: { happy: 'smile', shocked: 'surprised' },
        sceneKeys: { Teahouse: 'teahouse' },
      },
      onBeat: (beat, meta) => {
        // Feed directly into community/adv-kit when paired with a scene director:
        // director.step(toAdvKitStep(beat), () => updateSprite(beat.speaker, beat.expr));
      },
      onEnd: () => { choicesEl.hidden = false; },
    });

    const unmount = pager.mount(document.querySelector('#dialogue-slot'));
    const unbind = pager.bindSdk(sdk);
    // Clean up on dispose: unbind(); unmount(); pager.dispose();

- Streaming safety: call `pager.setPage(messageId, content, { complete: false })`
  on every `message:stream` update, and `{ complete: true }` on `message:done`.
  Keeping the same `messageId` appends new beats without resetting the player's
  current beat index; the trailing incomplete line is held back until a newline
  or `complete: true`.
- Tap semantics: calling `pager.next()` (or clicking the dialogue box) while the
  typewriter is running finishes the current beat first; the next tap advances.
- History replay: when loading an earlier message, pass `{ complete: true, history: true }`
  so the full line renders immediately without typewriter or entrance animations.
- Fault-tolerant parsing: strips trailing `[status]`/`[choices]` blocks, hides
  unclosed `<!--` comments while streaming, normalizes CJK-adjacent punctuation
  and unknown `???` speakers, splits trailing narration after a closing quote
  into the next beat, guards against false speaker matches inside prose quotes,
  and preserves unregistered extras (`knownSpeaker: false`) gracefully.
- Security & theme: all parsed text renders strictly with `textContent` (never
  `innerHTML`), styles live in `@layer hr-comp` using `--chat-*` tokens, and
  keyboard shortcuts (`Space`/`Enter`/`ArrowLeft`/`ArrowRight`) yield whenever
  focus is inside an input or textarea.
- Local check: run `hearthroom game preview <card-dir>` to verify phone (390x844)
  and desktop (1440x900) layouts with zero console errors before pushing.
