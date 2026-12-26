# Unity 6 Web player (experimental)

Tested with Unity 6000.7.1f1 on Chrome 159 in a local stage with simulated services, desktop and emulated touch only. Uploads do not yet accept .data. Use a matching single-threaded WebGL 2 build with compression and data caching disabled. Check your Unity license. Keep the editor project outside card assets. The install contains the JavaScript entry. Copy the embedded package and starter from the matching component source.

```js
const { createUnityAdapter } = await import(game.assets.url('engine/unity'));
const adapter = createUnityAdapter({ sdk, files: {
  loader: 'stars/Stars.loader.js', data: 'stars/Stars.data',
  framework: 'stars/Stars.framework.js', wasm: 'stars/Stars.wasm'
}, options: { onProgress: fraction => { /* draw on your own loading surface */ } } });
sdk.stage.open('full');
if (!(await game.save.restore())) await game.save.startNew();
await adapter.mount(sdk.stage.el(), game);
```

- `createUnityAdapter({sdk, files:{loader,framework,wasm,data}, options?:{onProgress?:(fraction:number)=>void,timeoutMs?:number,tapOnly?:boolean,controls?:{keys?:Record<string,number>,hitTest?:(x:number,y:number,w:number,h:number,phase:string,compact:boolean)=>number},companyName?:string,productName?:string,productVersion?:string}})` returns a game adapter. All four files are manifest keys. No inferred sibling URLs. Do not push if any key is missing. Map engine/unity to the installed entry or use templates/main.mjs. No StreamingAssets or extra workers.
- `mount(target,game):Promise<void>` resolves after the player starts. `resize(), pause(), resume(), setMuted(bool), onEvents(events), rebuild(state), unmount()` are available. The adapter already watches size, visibility, context loss, stage close and disposal. The single-file bundle embeds the Web adapter and also exports createWebAdapter. Rebuild from this component directory with `cat ../engine-web/dist/index.mjs src/controls.mjs src/adapter.mjs > dist/index.mjs`.
- Mount can reject with asset_missing, invalid_mount, invalid_loader, loader_failed, invalid_player, webgl2_unsupported, threads_unsupported, load_timeout (default 120 s), load_failed or unmounted. A disposed player cannot send new requests. Do not retry AI automatically.
- In C# call `Hearthroom.Web.HearthroomBridge.Open()` before the first scene starts. It creates the single persistent Hearthroom object. Dispatch<T>(command, args, done), Ask(step, done), State(done), Save(done), Load(done) accept Action<Reply>. Use serializable field-based objects. Replies carry id, ok, code, state (JSON string) and optional rows (JSON string). Check ok, then parse state. Ask runs a declared game step. The step's tool writes the result into state. No direct model context is exposed.
- Subscribe to Changed and unsubscribe on destruction. The packet kind is events, state, pause or mute. On state, replace your view after load, rewind or conversation changes. Only game-core commands own durable state. Keep UI timers and animations out of replay. On route_changed or unmounted discard the old result. In Editor or on a page without the bridge, requests return bridge_unavailable.
- Raw touch input is the default. Five Stars sets `options.tapOnly` to true for button controls because raw touch callbacks raised SuspendError in this build. This mode uses native browser clicks on the mounted canvas and does not provide drag or multitouch input. Test on physical devices before distribution.

## Beacon Run (0.2.0)

Use the matching `templates/Starter` package. The same Web build starts Five Stars without a controls binding and Beacon Run when connected to the action map. Copy `templates/action/runner.html`, `templates/action/definition.mjs` and `dist/index.mjs` next to the generated index and serve that folder over HTTP. Open runner.html. The preview simulates the AI action and keeps checkpoints in this tab. Never ship that preview as the card host.

For a new card use `templates/action/rules.json`, the shared `templates/main.mjs` and `templates/action/definition.mjs`. Preserve the starter context and collect tool. Only pass this action map for a game that implements it. Old cards need no change. Changing from Five Stars to Beacon Run changes the game and requires a new save namespace.

- Use physical key codes and CSS coordinates relative to the canvas. Return a bit mask from 0 to 255. The fifth argument is pointerdown or pointermove. The sixth argument matches ActionInput.Compact so hit areas and the smaller mouse-only layout scale together. Assign movement to both phases, and reserve AI, saving and loading for a direct press. The action map ignores raw canvas touch callbacks, avoiding the SuspendError reproduced in Unity 6000.7.1f1. It supports concurrent fingers, not the Unity native touch API.
- Read `int input = ActionInput.Read();` once per Update. Test `(input & 2) != 0` for held right and `((input >> 8) & 4) != 0` for a jump press. Left, right, jump, strike, AI, save and load use bits 1, 2, 4, 8, 16, 32 and 64. A short press stays queued for one read. Presses of the same action in one frame coalesce. Focus the canvas before playing. Pause before opening a custom overlay and resume after closing it. Losing focus, cancellation and pause clear input.
- The first trusted pointer or mapped key press enables audio. Call `ActionInput.Tone(580, 100)` for a short synthesized effect. Pause and mute silence the effects and the bridge pauses Unity's audio listener. Unmount closes the effect context. Test actual output on your target phones and avoid autoplay assumptions.
- Keep continuous movement in Unity. Send a validated position and gate flag at save or AI turn boundaries. Restore replaces the location and clears vertical motion. Save the game explicitly before leaving. Compare frame intervals, input delay, JS heap and WebAssembly memory after warm-up and after ten minutes. This example has no hardware performance guarantee.
- Original assets under the component license. BeaconRun.cs draws the sky gradient, sun, skyline, ground, tower, sentinel, runner, sword and controls using rectangles and a generated texture. The JS bridge synthesizes the jump, slash, hit and beacon effects without samples. Labels use Unity's built-in GUI skin. FiveStars.cs draws the stars procedurally. Screenshots show the local examples. No third-party art, fonts or audio files are bundled.
