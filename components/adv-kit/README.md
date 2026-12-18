# Visual novel toolkit

This component (`community/adv-kit`) provides the runtime building blocks that sit around AI story text in a visual-novel card: scene transitions with fades and place/day captions, blinking and talking character portraits, scene-driven background music, an unlock gallery that only counts pictures the player actually saw, and rewind, branching, save slots, and read-position tracking.

Your card owns the story parser, images, text, and DOM rendering. This kit handles timing, sequencing, duplicate prevention, and guards against stale writes.

**When to use it**: Best for story cards that parse AI replies into scenes, dialogue lines, and headers (day, place, time) shown page by page with backgrounds and portraits, especially when offering rewind, save slots, or an unlock gallery. For coded rules, scores, or AI moves, use `official/game-core`. For 2D or 3D canvas rendering, use `official/engine-phaser` or `official/engine-three`.

![Scene caption, portrait, and archive bar driven by community/adv-kit.](media/preview.webp)

*Scene caption, portrait, and archive bar driven by `community/adv-kit`.*

## Install

```sh
hearthroom component add community/adv-kit --dir my-game
hearthroom media manifest my-game
```

This component has no dependency on `official/game-core` and ships as a single bundled `dist/index.mjs`. After running the second command, give `dist/index.mjs` a short key (such as `adv-kit`) in your asset manifest.

## Minimal example

```js
const { createSceneTable, createSceneDirector, createMusicBinding, createRewindHost, createGallery } =
  await import(url('adv-kit'));

const table = createSceneTable({
  backgrounds: { 'cafe@day': url('bg-cafe-day'), 'cafe@night': url('bg-cafe-night'), park: url('bg-park') },
  places: ['cafe', 'park'],
});
const music = createMusicBinding({ scenes: { cafe: 'calm', park: 'bright' } });
music.connect(() => myPlayerAdapter);          // { unlock(), music(scene, mix), stop() }, written by the card

const director = createSceneDirector({
  table,
  later: (fn, ms) => setTimeout(fn, ms), cancelLater: clearTimeout,
  paint: (file, ms) => crossfadeBackground(file, ms),
  veil: (on, ms) => setBlackout(on, ms),
  card: (text) => showCaption(text),
  hook: (name, detail) => { if (name === 'scene') music.scene(detail); },
});
// For each page of a parsed reply:
director.step({ pre: [{ t: 'head', head: { day: 1, place: 'Cafe', time: '20:00' } }, { t: 'scene', key: 'cafe' }], b: beat },
  () => renderDialogue(beat));

// Gallery: count a picture only once it was really shown on a finished page.
const { host, producer } = createRewindHost({ on: (name, cb) => sdk.on(name, cb), isAllowed: (id, actor) => id === 'cg-1' && actor === 'mio' });
const gallery = createGallery(store, [{ id: 'cg-1', actor: 'mio' }], { key: 'gallery' });  // store: { get(key, fallback), set(key, value) }
host.on('performed', (e) => gallery.recordPerformed(e, host.getContext()));
```

## API

Every constructor throws `TypeError` if a required port or option is missing.

### Scenes and transitions

| Export | Description and key parameters |
|---|---|
| `createSceneTable(spec)` | Maps places and times (`place@time`, `place`) to background files. Required: `backgrounds`, `places`; optional: `specials`, `alternates`, `timeWords`, `hourOf` (defaults to `clockHour`), `skipOf`, `moodOf` |
| `createSceneDirector(options)` | Sequences scene changes (instant first scene, 600 ms crossfade, 500/300/500 ms blackout for new place, 800/1000/800 ms for new day or time skip; shortened for reduced motion or fast-forward) and drives captions and hooks. Required: `table`, `later`, `cancelLater`, `paint`, `veil`, `card`; optional: `load`, `apply`, `cardText`, `hook`, `reduced`, `fast`, `hidden`, `durations`, `fallbackFile` |
| `createCoverTransition(options)` | The only piece that creates DOM: adds a full-cover `<button>` with a bottom-right skip pill (skippable via click, Enter, Space, or Escape). Required: `root`, `label`; optional: `prefix`, `coverMs`, `revealMs`, `instant`, `media` |
| `transitionCss(config?)` | Generates CSS for `createCoverTransition` |
| `DURATIONS`, `clockHour(text)` | Default transition timings and default `HH:MM` hour extractor |

### Portraits and music

| Export | Description and key parameters |
|---|---|
| `createSpriteDiff(env?)` | Overlays blink and talk frames after a portrait `<img>` (blinks every 2.5–5.5 s for 110 ms; mouth flips every 115 ms while talking). Returns `{ bind, unbind, talk, dispose, frame }` |
| `createMusicBinding(options)` | Maps scene updates to music changes, with temporary overlays (`overlay`) and audio unlock on first tap or key press. Required: `scenes`; call `connect(load)` with a card-provided `{ unlock(), music(scene, mix), stop?() }` |

### Gallery, switching, and rewind saves

| Export | Description and key parameters |
|---|---|
| `createGallery(store, allowedEntries, options)` | Records seen CGs or events (up to 64 items, 8192 bytes, lowercase IDs) and returns `status` without throwing; when `store.set` returns a Promise, `recordPerformed` returns a Promise resolving to the same status (`'write-error'` on failure), and IDs removed from the list are skipped on read while preserved in storage. Pair with `performed` events from `createRewindHost` |
| `createSwitch(ports)` | Coordinates panel/view switches (works with `createCoverTransition`) while respecting IME composition. Required: `has`, `load`, `commit`, `clear` |
| `createRewindHost(options)` | Tracks the active chat and reply, emitting `performed` when a page finishes displaying. Required: `on`, `isAllowed`; optional: `archive`, `copySnapshot`, `snapshotModes`, `onError` |
| `startIdentitySeed({ archive?, producer, host })` | Seeds the initial conversation ID from `archive.list()` when exactly one entry has `isCurrent` |
| `createViewSync(options)` | Computes and syncs stable reply keys (`reply-sha256:…` or `opening-sha256:…`) |
| `createArchiveSession(host, scope, ports?)` | Runs two-step confirmed archive actions (`prepare` → `confirm`) for `save` (title up to 100 chars), `open`, `start`, `fork`, `rename`, and `remove`, keeping calls synchronous inside click handlers |
| `createHistoryReader(config)` | Pages through chat history (200 per page, up to 100,000 rows) and reduces state, retrying once on revision changes |
| `logRows(list, parse, { decodeUser, unitOf? })`, `latestOf(list, parse, maxChars?)` | Builds backlog rows with chips or save-slot summaries (day, place, time, last line) |
| `createSlotMeta(store, options)` | Tracks metadata for up to 20 save slots (truncating place/time to 16 chars and last line to 40) |
| `createShardStore(options)` | Shards long-run saves across up to 6 keys (60,000 bytes each; keeps latest 8 turns plus every-10th-turn checkpoints), trimming the oldest runs first when full |
| `createReadPosition(options)`, `onLeave(doc, win, fn)` | Remembers read page for the latest 20 replies (writing after 6 s idle) and runs cleanup on hide or page leave |

## FAQ

**Do I need to write my own story parser?**
Yes. This kit is format-agnostic: your card parses AI replies into scenes, headers, and beats, then passes them to `createSceneDirector` and `logRows`.

**Can I pass `official/adaptive-music` directly to `createMusicBinding`?**
Write a thin wrapper first. `createMusicBinding` expects a player with `{ unlock(), music(scene, mix), stop?() }` methods that forward to your music engine.

**What happens if a background is missing for a specific time of day?**
`createSceneDirector` falls back automatically: first another time of day for the same place, then any image for that place, and finally `fallbackFile`. Unknown scene keys keep the previous scene.

**Can a streaming image be counted twice or unlocked before the page finishes?**
No. `createGallery` only records an entry once the page finishes rendering and the conversation, generation, reply ID, and actor permission all match.

**Do gallery, history, or shard-store errors crash the card?**
No. `createGallery` and `createHistoryReader.refresh()` return status values instead of throwing. `createShardStore` shrinks its byte limit (down to 20,000 bytes) and retries on size errors, retries after 5 s on rate limits, and notifies your card once via `onWarn`.

**What happens on screen after a save, open, start, or fork?**
Each of these switches the player to another conversation: `save` stores the current one under its title and continues in a copy. Treat both `status: 'ok'` and `status: 'stale'` with `settled: 'resolved'` as success; which one you get depends on whether the platform's reply or the switch arrives first, and `value` holds the platform's return value in both. After the switch the old archive session still belongs to the previous conversation and answers every call with `stale`, and the panel overlay has been cleared. In your `conversation:switch` handler, dispose the old session, set the panel overlay again if the panel stays open, and create a new `createArchiveSession`. The platform also closes your card's stage on every switch and emits `stage:close`, so call `sdk.stage.open()` from the same handler. Only one archive action can run at a time (others fail with `BUSY`), and calls refused as `BUSY` still count toward the 10 writes a minute.
