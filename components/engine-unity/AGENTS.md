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

- `createUnityAdapter({sdk, files:{loader,framework,wasm,data}, options?:{onProgress?:(fraction:number)=>void,timeoutMs?:number,tapOnly?:boolean,companyName?:string,productName?:string,productVersion?:string}})` returns a game adapter. All four files are manifest keys. No inferred sibling URLs. Do not push if any key is missing. Map engine/unity to the installed entry or use templates/main.mjs. No StreamingAssets or extra workers.
- `mount(target,game):Promise<void>` resolves after the player starts. `resize(), pause(), resume(), setMuted(bool), onEvents(events), rebuild(state), unmount()` are available. The adapter already watches size, visibility, context loss, stage close and disposal. The single-file bundle embeds the Web adapter and also exports createWebAdapter. Rebuild from this component directory with `cat ../engine-web/dist/index.mjs src/adapter.mjs > dist/index.mjs`.
- Mount can reject with asset_missing, invalid_mount, invalid_loader, loader_failed, invalid_player, webgl2_unsupported, threads_unsupported, load_timeout (default 120 s), load_failed or unmounted. A disposed player cannot send new requests. Do not retry AI automatically.
- In C# call `Hearthroom.Web.HearthroomBridge.Open()` before the first scene starts. It creates the single persistent Hearthroom object. Dispatch<T>(command, args, done), Ask(step, done), State(done), Save(done), Load(done) accept Action<Reply>. Use serializable field-based objects. Replies carry id, ok, code, state (JSON string) and optional rows (JSON string). Check ok, then parse state. Ask runs a declared game step. The step's tool writes the result into state. No direct model context is exposed.
- Subscribe to Changed and unsubscribe on destruction. The packet kind is events, state, pause or mute. On state, replace your view after load, rewind or conversation changes. Only game-core commands own durable state. Keep UI timers and animations out of replay. On route_changed or unmounted discard the old result. In Editor or on a page without the bridge, requests return bridge_unavailable.
- Raw touch input is the default. Five Stars sets `options.tapOnly` to true for button controls because raw touch callbacks raised SuspendError in this build. This mode uses native browser clicks on the mounted canvas and does not provide drag or multitouch input. Test on physical devices before distribution.
