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

- `createUnityAdapter({sdk, returnEntry?:boolean, files:{loader,framework,wasm,data}, options?:{onProgress?:(fraction:number)=>void,timeoutMs?:number,bridge?:boolean,tapOnly?:boolean,roomGame?:boolean,createRoomTurns?:Function,controls?:{keys?:Record<string,number>,hitTest?:(x:number,y:number,w:number,h:number,phase:string,compact:boolean)=>number},companyName?:string,productName?:string,productVersion?:string}})` returns a game adapter. All four files are manifest keys. No inferred sibling URLs. Do not push if any key is missing. Map engine/unity to the installed entry or use templates/main.mjs. No StreamingAssets or extra workers.
- `mount(target,game):Promise<void>` resolves after the player starts. `resize(), pause(), resume(), setMuted(bool), onEvents(events), rebuild(state), unmount()` are available. The adapter already watches size, visibility, context loss, stage close and disposal. The single-file bundle embeds the Web adapter and also exports createWebAdapter. Rebuild from this component directory with `node build-runtime.mjs`.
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

## Rooms (0.3.0)

Follow [the room API](https://sukisuki.ai/developers/stage/rooms). The multiplayer starter uses the same Unity build. Use `templates/rooms/rules.json`, `templates/rooms/definition.mjs` and `templates/main.mjs` with `community/multiplayer-turns@1.0.0` installed in the card. The launcher loads the turn factory only on a room-capable page. The opt-in `options.roomGame` selects Tide & Timber in this starter. It is independent of the room API. Keep other games on their original launcher and controls. No stage code or Unity export is included.

For your own scene, open the bridge once. Subscribe to Changed before Watch. Dispose your listener in OnDestroy. A single watch starts event delivery for this mount. For touch buttons use `options.tapOnly: true`.

```cs
var bridge = Hearthroom.Web.HearthroomBridge.Open();
var rooms = new Hearthroom.Web.RoomClient(bridge);
rooms.Watch(reply => {
    if (!reply.ok || !reply.room.available) return; // Offer solo play.
    // Draw using reply.room and do not auto-create a room.
});
```

- Each method takes an `Action<Reply>` callback named `done`. Check `ok`, then `room` for a snapshot, `json` for the serialized SDK result and `version` for a data read or write. Errors carry `code`. On ROOM_CHANGED discard the old result. Handle only packets whose kind starts with `room:` as room events. The synthetic `room:tap` carries x and y in normalized top-left canvas coordinates. Handle taps separately from state. All other room events carry the visible SDK payload in `json`.
- In that tap callback call `Create(capacity,done,manual=false)`, `Join(code,done)`, `Invite(done)` or `Ask(context,varsJson,step,done,retry=null)` synchronously. A pending invitation or reconnection wins over the supplied code. A page may reload. `Link(done)` reads the invitation URL and `Leave(done)` leaves the room. Unmount removes local listeners without leaving on behalf of the user.
- Observe `room:change`, `room:lead`, `room:end`, `room:ai`, `room:data` and `room:message`. Rebuild from current members, visible data and message history on a change. Use `Text(text,done,to="everyone",members=null)` for player text and `Action(json,done,to="everyone",members=null)` for structured moves. `Messages(after,done)` reads up to 200 visible messages. Start at 0 and advance by the last seq while more is true. Ignore duplicate non-null seq values.
- `Read(key,done)`, `Write(key,json,version,done,readers=null)`, `Remove(key,version,done)` use room synchronization. Use the version from Read, null for an absent key. Read again on OUTDATED. Keep private data scoped to specific member IDs from the first write. An empty recipient list is an error. Discard removed values. A room cannot be saved as a session.
- Check `room.connection` before sending. Follow `room.lead.self` and `room.lead.term` separately from `room.host`. Use `Pass(memberId,done)`, `Release(done)` and `Claim(done)` for handover. With `options.createRoomTurns` set to the turn component factory, `StartTurn(memberIds,done)` starts simultaneous hidden choices. `Submit(stepId,json,done)` sends one pick. Render the current turn from `room.turn`. Wait for resolved picks. A submitted action is not a result.
- Declare shared or personal contexts as in the room guide. `Run(context,varsJson,step,done,retry=null,to="everyone",members=null)` is lead-only. Check roomAi and aiStatus for Run, roomAsk separately for Ask. Personal answers are callback-only. Never broadcast them. Read complete AI results, without streaming. Reuse the original step and arguments across reconnects. Do not retry automatically. The CLI can simulate shared AI only. Trial cards on the site cannot create rooms.
- Tide & Timber uses original rectangular pixel glyphs in TideAndTimber.cs under the component license. The two players each control their own member directly. The turn component synchronizes and resolves their moves. Use multiplayer-seats for assigned seats, multiplayer-chat for a conversation feed, or multiplayer-lobby for a fuller lobby.

## Loading and release (0.4.0)

Copy the complete package including Frames.jspre, then rebuild. The starter targets Unity 6000.7.1f1, with size LTO, small IL2CPP code and High stripping. Preserve reflection-only types and exercise every scene after a change. The example draws its own small textures and synthesizes effects on demand. Keep Unity data caching off. Do not assume that HTTP caching or persistent storage is available.

Use the shared launcher for progress, translated startup errors and retry. In custom launchers keep the same game on retry. Treat out_of_memory as an allocation failure and suggest closing other tabs before retrying. Do not display raw loader messages. On platform stage:close or dispose the adapter unmounts itself. If your own code closes the stage, call adapter.unmount() before sdk.stage.close(). Do not reuse a detached canvas.

## Existing games (0.4.0)

See [the local import guide](IMPORT.md). Set `options.bridge: false` only for a standalone Web game without the Hearthroom receiver. It uses the game's own controls and does not connect AI, saves, rooms, pause or mute messages. A stage close still disposes the player. Keep the editor script and export outside published assets.

- **Way back into the game**: after the player's back button closes the stage, the adapter shows a "Back to game" button above the composer; pressing it opens the stage and mounts the game again from `game.state`. It stays away when the card creates a `community/game-barrier`, after a conversation switch, and when the card calls `adapter.unmount()` itself. A card with its own way back passes `returnEntry: false`. `sdk.stage.close()` from the card shows no button. When updating a card from 0.5.0 that has its own way back, add `returnEntry: false`, or players see two. The button only mounts the game again: code after `await adapter.mount()` does not run a second time, so anything needed on every entry belongs in the scene's `Start()`. The bundled main.mjs already has greeting buttons and disables this fallback.
