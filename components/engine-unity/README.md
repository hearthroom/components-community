# Unity 6 Web game engine

Experimental player for Unity 6 Web builds with C# controls for AI turns and saves.

**When to use it** — Use this for a single-threaded Web build. For JS games, use the Web game loader. Check your Unity license.

![Unity 6 Web game engine](media/cover.webp)

*Unity 6 Web game engine · WebGL 2*

Local stage, Chrome 159, Unity 6000.7.1f1, WebGL 2. AI and saves were simulated. No physical phone was tested.

## Install

**Uploads do not yet accept `.data`. Complete steps 1 and 2 locally and continue with step 3 when uploads are available.**

[templates/Starter](https://github.com/hearthroom/components-community/tree/main/components/engine-unity/templates/Starter) · [C#](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-interactingwithbrowserscripting.html) · [Web](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-templates.html)

**1. Export the project**

From the component directory, copy the starter and open it in Unity 6000.7.1f1 with Web Build Support. Switch to Web and select **Five Stars → Build Web** to create the scene and export the game.

```sh
test ! -e Starter && cp -R templates/Starter Starter
```

**2. Play locally**

The starter contains two games. The home page opens Five Stars. Open `/runner.html` for Beacon Run, a side-view action sample with simulated AI and tab-local saves.

Move with A/D or the arrow keys, jump with Space and strike with X. Hold a direction while jumping and attacking. On a touch screen, use the left buttons to move and the right buttons to jump and strike. Break the red sentry, press I for AI to light the beacon and reach the tower. S saves your location and gate progress, L loads. AI, SAVE and LOAD also work by tapping the top row.

```sh
cp dist/index.mjs templates/action/definition.mjs templates/action/runner.html Starter/Build/Stars/ &&
python3 -m http.server 8096 --bind 127.0.0.1 --directory Starter/Build/Stars
# http://127.0.0.1:8096/runner.html
# http://127.0.0.1:8096/
```

**3. Add the game to a new card**

For Beacon Run use `example=templates/action` below. For Five Stars change that line to `example=templates`. Keep the matching launcher and the four files from the same build.

```sh
example=templates/action
test ! -e my-game &&
hearthroom game init my-game --engine dom &&
hearthroom component add community/engine-unity --dir my-game &&
cp "$example/rules.json" my-game/rules.json &&
cp templates/main.mjs "$example/definition.mjs" my-game/assets/game/ &&
mkdir -p my-game/assets/stars &&
cp Starter/Build/Stars/Build/Stars.loader.js Starter/Build/Stars/Build/Stars.framework.js Starter/Build/Stars/Build/Stars.wasm Starter/Build/Stars/Build/Stars.data my-game/assets/stars/ &&
hearthroom media manifest my-game &&
node -e "const a=require('./my-game/assets/manifest.json').assets; for(const ext of ['loader.js','framework.js','wasm','data']) if(!a['stars/Stars.'+ext]) throw Error('Missing Stars.'+ext)"
```

**4. Preview the card**

Stop if any of the four keys is missing, since checks can skip `.data`. Play a round, save, load, exit and reopen the game.

```sh
hearthroom game check my-game
hearthroom game preview my-game --serve
```

**5. Push a trial card**

After previewing, push a private trial card. Open the returned link, save and reopen to verify the saved progress.

```sh
hearthroom card push my-game
```

## Minimal example

For your own game, copy `ai.sukisuki.hearthroom` into `Packages` and open the bridge before the first scene loads.

Use the included launcher or map engine/unity to the installed entry. Game rules, AI steps and saves belong to game-core. Read the updated state in your callback.

```js
const { createUnityAdapter } = await import(game.assets.url('engine/unity'));
const adapter = createUnityAdapter({ sdk, files: {
  loader: 'stars/Stars.loader.js', framework: 'stars/Stars.framework.js',
  wasm: 'stars/Stars.wasm', data: 'stars/Stars.data'
} });
sdk.stage.open('full');
if (!(await game.save.restore())) await game.save.startNew();
await adapter.mount(sdk.stage.el(), game);
```

```cs
var bridge = Hearthroom.Web.HearthroomBridge.Open();
bridge.Ask("aiCollect", reply => {
    if (reply.ok) { /* update the scene from reply.state */ }
});
```

## API

| JavaScript | C# |
| --- | --- |
| `adapter.mount(target, game)` | `HearthroomBridge.Open()` |
| `game.dispatch(command, args)` | `bridge.Dispatch(command, args, done)` |
| `game.turn.run([{step}])` | `bridge.Ask(step, done)` |
| `game.save.checkpoint()` / `restore()` | `bridge.Save(done)` / `Load(done)` |
| `adapter.resize()` / `pause()` / `resume()` / `unmount()` | `bridge.Changed += OnChange` |
| `options.onProgress(0…1)` / `options.timeoutMs` | `Reply.ok` / `code` / `state` / `rows` |

## FAQ

**Why does touch raise SuspendError?**

We reproduced this in the native Unity 6000.7.1f1 touch callback in Chrome 159. Five Stars uses `tapOnly` for simple clicks. Beacon Run uses `options.controls` to track separate Pointer Events and keep raw touch events off the Unity canvas handler. Native touch processing stays unchanged without either option. For an in-game menu, pause before opening and resume after closing. Holding a key across a pause requires pressing it again.

**How do I handle sound and performance?**

The first trusted press unlocks effects. Pause or hide the tab to mute them. Exit to release the audio context. Use one input read per Update, keep physics in Unity and checkpoint on demand. On the target phone compare frame time, input delay and memory before and after ten minutes. Reduce texture sizes and canvas pixels if needed. [Unity Web Audio](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/develop/audio)

**Why is the canvas empty?**

Use WebGL 2, no threads, compression disabled and no data caching. Use four files from one build, up to 100 MiB each. Extra StreamingAssets and .br, .gz or .unityweb files are unsupported. [WebGL](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-technical-overview.html) · [Compression](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-deploying.html)

**What about phones?**

Test iOS Safari 15+ and Android Chrome 58+ on actual devices. Start with typical measured heap usage, reduce textures and uncompressed data, and avoid relying on iframe IndexedDB. [Browsers](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/browsercompatibility) · [Memory](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-memory.html)

**Why bridge_unavailable?**

Run the Web build on the supplied page or card. Editor Play has no web bridge.
