# Beat-by-beat dialogue reader

`community/beat-pager` turns long streaming AI replies into one-beat-at-a-time dialogue boxes with fault-tolerant speaker, expression, and scene-header parsing. Players tap once to finish the current beat or advance to the next, step back through earlier beats, or turn on auto-read—without losing their place while the reply is still streaming.

All parsed text renders strictly with `textContent`, styles follow the play page's light and dark themes, and all five UI languages (`en`, `zh-Hant`, `zh-Hans`, `ja`, `ko`) are built in.

**When to use it**: Choose this for visual-novel (ADV) cards, story RPGs, and narrative adventures that want tap-to-read dialogue pacing and clean speaker/expression events to feed into `community/adv-kit`. If your card keeps standard chat bubbles without beat-by-beat paging, you do not need this component.

![Beat-by-beat dialogue box rendered with community/beat-pager.](media/preview.webp)

*Beat-by-beat dialogue box rendered with `community/beat-pager`, showing faded backlog, speaker badge, and expression tag.*

## Install

```sh
hearthroom component add community/beat-pager --dir my-card
hearthroom media manifest my-card
```

After running the second command, assign a short key (such as `beat-pager`) to `dist/index.mjs` in your asset manifest.

## Minimal example

```js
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
    // Pair directly with community/adv-kit if your card draws backgrounds and sprites:
    // director.step(toAdvKitStep(beat), () => drawSprite(beat.speaker, beat.expr));
  },
  onEnd: () => {
    choicesPanel.hidden = false;
  },
});

const unmount = pager.mount(document.querySelector('#dialogue-slot'));
const unbind = pager.bindSdk(sdk);

// Clean up when leaving:
// unbind(); unmount(); pager.dispose();
```

## API

### `createBeatPager(options)`

Creates the dialogue reader and returns a frozen controller object.

| Option | Required | Default | Description |
|---|---|---|---|
| `sdk` | No | `null` | Used to detect the player's locale automatically |
| `locale`, `copy` | No | Auto | Force a locale or override strings from `BEAT_TEXT` |
| `parser` | No | `{}` | Options passed to `parseBeatScript` (`speakers`, `speakerAliases`, `expressions`, `expressionAliases`, `defaultExpression`, `sceneKeys`, `maxLineLength`) |
| `speakerColors` | No | `{}` | Map of speaker name to CSS color for the nameplate pill |
| `backlogLines` | No | `2` | Number of faded prior beats shown above the active beat (`0` for single-line ADV) |
| `charsPerSecond` | No | `36` | Typewriter speed when reduced motion is off |
| `autoPlayDelayMs` | No | `1400` | Pause after a beat finishes before advancing in auto-read mode |
| `reducedMotion` | No | `'auto'` | Respects `prefers-reduced-motion` when `'auto'`, or set `true`/`false` |
| `onBeat(beat, meta)` | No | — | Fires whenever the active beat changes (`meta.animate` is `false` on history/back) |
| `onEnd(meta)` | No | — | Fires once when the player finishes the final beat of a complete reply |

### Controller methods & pure exports

| Member | Description |
|---|---|
| `mount(container)` | Renders the dialogue box and controls into `container`; returns an unmount function |
| `bindSdk(sdk, options?)` | Streams `message:stream`/`message:done` assistant replies into the pager and resets on `conversation:switch` |
| `setPage(key, text, { complete?, startAt?, history? })` | Feeds full or streaming text; same `key` appends beats without resetting the reading index; `history: true` skips animations |
| `next()` / `advance()` | Finishes typing if active, otherwise advances one beat or completes the page |
| `prev()` / `goTo(index)` / `skipToEnd()` | Steps backward, jumps to a beat, or jumps to the end without replaying animations |
| `setAutoPlay(enabled)` / `toggleAutoPlay()` | Controls automatic page advancing |
| `finishTyping()` / `reset()` / `dispose()` | Completes current typewriter, resets state, or cleans up all timers |
| `parseBeatScript`, `stripBody`, `normalizePunct`, `splitSpeechBody`, `splitLongProse`, `parseSceneHeader`, `toAdvKitStep`, `createBeatPagerCore` | Pure parser utilities and headless pager state machine |

## FAQ

**Does streaming reset the reader back to the first line?**
No. Calling `setPage` repeatedly with the same message `key` only appends newly completed beats at the end and keeps the player's current beat index intact.

**What happens if the model writes an unregistered extra or mixes halfwidth punctuation?**
Unregistered characters with an expression or colon are parsed as dialogue with `knownSpeaker: false` so your card can show their nameplate without changing the main portrait. CJK-adjacent halfwidth punctuation and unknown `???` speakers are normalized automatically, and narration after a closing quote splits cleanly into the next beat.
