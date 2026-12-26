# Web game loader

Use only a trusted, single-threaded ES module. It runs in the same card sandbox.
Do not pass the SDK, private content or parent-window messages to the game.

```js
const { createWebAdapter } = await import(game.assets.url('engine/web'));
const adapter = createWebAdapter({ sdk, files: { entry: 'game/play.mjs', wasm: 'game/app.wasm' } });
sdk.stage.open('full');
if (!(await game.save.restore())) game.save.startNew();
await adapter.mount(sdk.stage.el(), game);
```

- Export: `createWebAdapter({sdk, files:Record<string,string>, loader?, options?:{timeoutMs?:number,onProgress?:(fraction:number)=>void}})`. Name each asset by manifest key. Each gets a separate URL. Omit wasm if unnecessary. Default timeout 120 s.
- `loader(ctx): Engine | Promise<Engine>` defaults to the entry module's default export. The context contains root, canvas, urls, signal, progress(fraction), instantiate(imports?) returning a promise of WebAssembly.Instance for files.wasm, and message(request). Use the root for HTML elements. Hide the canvas for DOM-only rendering. Abort pending work on signal and release resources in dispose. No global loader or arbitrary HTML injection.
- `mount(target,game):Promise<void>` calls the optional engine hooks resize({cssWidth,cssHeight,width,height,dpr}), rebuild(state), restoreTransient(data), setMuted(bool) and pause() if hidden. Implement onEvents(events), pause(), resume(), snapshotTransient(), dispose() as needed. Call adapter.resize() after a layout change. The adapter also exposes onEvents, rebuild, pause, resume, setMuted, snapshotTransient and restoreTransient. Stage close, disposal and unmount() cancel loading and remove the owned subtree. Device pixel ratio is capped at 2, buffer at 2.4 MP.
- Use `await ctx.message({type:'dispatch',command:'collect',args:{}})` for player input. Run AI only through declared steps with `await ctx.message({type:'turn',steps:[{step:'aiCollect'}]})`. This can spend points. Inspect rows[].status and read the reply from the state written by the step. No automatic retries. Check ok on checkpoint, restore and dispatch. Request state with `{type:'state'}`. The core owns deterministic state. Render from state on rebuild after restore, rewind or conversation change. Never persist graphics handles.
- Failures reject with code, including asset_missing, invalid_loader, wasm_fetch_failed, load_failed, load_timeout, invalid_message, request_failed, route_changed, unmounted and game errors. Ignore stale results, never replay a turn on error. No additional error event.
