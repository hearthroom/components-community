# Audio mixer (`community/audio-mixer`)

## 1. When to use / Do NOT use
- **Use when:** A game plays recorded audio files (MP3, OGG, WAV) and needs scene music crossfades, multiple concurrent ambient loops, priority SFX ducking, mobile first-gesture unlock, tab-hide silence, and leak-free teardown.
- **Do NOT use when:** You want zero-file procedural SFX (`community/sfx-synth`).

## 2. Minimal wiring

### With `game-core` (`assets.audioBytes`) and an engine `AudioContext`
```js
const { createAudioMixer } = await use('audio-mixer');

const mixer = createAudioMixer({
  assets: game.assets,            // reuses game-core's audioBytes & releaseAudio
  audioContext: ctx.listener.context, // optional: share Three.js / Phaser AudioContext
  destination: ctx.listener.gain,     // optional: route into engine master bus
  tracks: {
    rain: { gain: 0.7, loopStart: 0.04, loopEnd: 11.92 },
  },
  volumes: { music: 0.7, loops: 0.6, effects: 0.9 },
});

const ac = new AbortController();
mixer.attachUnlock(stageRoot, ac.signal);
mixer.attachLifecycle({ sdk, signal: ac.signal });

// Set desired scene anytime; starts automatically once unlocked on first gesture.
mixer.setScene({ music: 'harbor', loops: ['wind', 'rain'], preload: ['chime', 'coin'] });

// Priority one-shot ducks music + loops and recovers when all priority voices finish.
mixer.play('chime', { priority: true });

// Clean up on unmount (never closes a caller-passed audioContext).
// ac.abort(); mixer.dispose();
```

### Standalone (without `game-core`)
```js
const { createAudioMixer } = await use('audio-mixer');
const mixer = createAudioMixer({
  fetchBuffer: (key) => fetch(url(`audio/${key}`)).then((r) => r.arrayBuffer()),
});
mixer.attachUnlock(root, ac.signal);
mixer.attachLifecycle({ signal: ac.signal });
mixer.setScene({ music: 'tavern', loops: ['hearth'] });
```

## 3. Exports & signatures
- `createAudioMixer(options?)` -> `AudioMixer`
  - `assets?`: `{ audioBytes?(key): Promise<ArrayBuffer>, releaseAudio?(key): void, url?(key): string }`
  - `fetchBuffer?` / `load?`: `(key) => Promise<ArrayBuffer | ArrayBufferView | AudioBuffer>` (if `AudioBuffer` is returned, skips `decodeAudioData`, e.g. `load: (k) => ctx.audio(k)`)
  - `buffers?`: `Map<string, AudioBuffer> | Record<string, AudioBuffer>`
  - `tracks?`: `Record<string, { gain?, loopStart?, loopEnd?, offset?, duration? }>`
  - `audioContext?`: existing `AudioContext` (caller keeps ownership; `dispose()` never closes it)
  - `destination?`: existing `AudioNode` in `audioContext` (throws `TypeError` on context mismatch)
  - `createContext?`: `() => AudioContext` (lazy factory when `audioContext` is omitted)
  - `volumes?`: `{ master?: 0..1, music?: 0..1, loops?: 0..1, effects?: 0..1, muted?: boolean }`
  - `fadeSeconds?` (`0.25`), `duckLevel?` (`0.45`), `duckAttack?` (`0.015`), `duckRelease?` (`0.08`)
  - `boost?` (`1`, `1..16`): raises every sound alike, for files recorded too quietly
  - `maxEffects?` (`16`), `maxCachedBuffers?` (`64`), `retryBaseMs?` (`1500`), `retryMaxMs?` (`30000`), `onError?`: `(error, { key, stage }) => void`
- Methods:
  - `await mixer.unlock(): Promise<boolean>`
  - `mixer.attachUnlock(target?, signal?): () => void`
  - `mixer.attachLifecycle({ document?, window?, sdk?, signal? }?): () => void`
  - `mixer.setScene({ music?, loops?, preload?, fadeSeconds? })` (`music: null` fades out music; `loops: []` fades out loops; omitting a field keeps it unchanged)
  - `await mixer.preload(keys): Promise<void>`
  - `mixer.play(key, { volume?, priority?, delay?, rate?, detune?, offset?, duration?, preload? }?): { stop() } | null`
  - `mixer.setVolumes({ master?, music?, loops?, effects?, muted? })`, `mixer.setMuted(bool)`
  - `mixer.pause()`, `mixer.resume()`, `mixer.stop({ fadeSeconds? }?)`, `mixer.setBuffer(key, buf)`, `mixer.evict(key)`, `mixer.dispose()`
- Getters: `unlocked`, `muted`, `paused`, `disposed`, `context`, `volumes`, `scene`, `activeVoices`, `cachedKeys`.

## 4. Non-negotiable invariants
1. **Pure presentation layer:** Never mutate game state or consume deterministic RNG.
2. **Mobile first-gesture unlock & interruption rescue:** `attachUnlock` listens to `pointerdown`, `pointerup`, `touchend`, and `keydown`, handles `'suspended'` and Safari `'interrupted'`, and **stays attached until `detach()`/`abort`/`dispose()`** so a later mobile OS interruption (such as a phone call) is rescued on the next tap. Calls to `setScene()` before unlock start automatically upon unlock; stale `play()` impacts before unlock are dropped rather than queued.
3. **Zero overlap & gapless slow-network crossfades:** Scene transitions increment a generation counter so late downloads/decodes from superseded scenes never start ghost tracks. Music holds the previous track until the new track finishes decoding, then crossfades both together (pass `music: null` for immediate silence). Unchanged loops stay playing uninterrupted; failed scene downloads retry with exponential backoff, on `online`, or on the next player tap without hammering offline networks.
4. **Shared asset & context ownership:** When `assets.audioBytes` is used, compressed bytes are released via `assets.releaseAudio` after decode or on `dispose()`. When an external `audioContext` or `destination` is passed, `dispose()` disconnects mixer bus nodes and stops all mixer voices without closing the external context.
5. **Silence when hidden & stage close/reopen without stealing the return bar:** `attachLifecycle` silences `visibilityGain` on `visibilitychange` (`hidden`) and `pagehide`, and observes `sdk.stage.el()` (`data-stage`) so closing the stage silences immediately and reopening resumes automatically—without subscribing to `sdk.on('stage:close')` (preserving the platform's "Back to game" bar). It subscribes to `sdk.on('dispose')` and `window` `'online'`; `dispose()` removes all listeners, observers, timers, active/fading voices, pending assets, and internal nodes.
6. **One limited way out:** music and loops share one limiter, effects have another, and the sum is bent under full scale, so stacked sounds never clip and a loud effect hardly lowers the music. The mix is unchanged while music plus loops stay under 0.89, effects under 0.70 and the total under 0.85 of full scale. Everything is 6 ms late, and the limiters take over 0.25 s after the audio graph is made. Do not add a second limiter behind it.
7. **Mute rests the engine:** muting suspends an `AudioContext` the mixer made (never one passed in), ends its running effects and downloads nothing more. Unmuting goes on with music and loops from the same place, or starts the scene set meanwhile. `unlocked` stays `true` while muted. Use `setMuted()` for a sound switch, not `volumes.master = 0`.
