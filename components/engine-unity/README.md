# Unity 6 Web game engine

Experimental player for Unity 6 Web builds with C# controls for AI turns and saves.

**When to use it** — Use this for a single-threaded Web build. For JS games, use the Web game loader. Check your Unity license.

![Unity 6 Web game engine](media/cover.webp)

*Unity 6 Web game engine · WebGL 2*

Unity 6000.7.1f1 produced four files totaling 16.35 MiB. In one local stage run per size with caching disabled in Chrome 159, the first C# state request received a reply after 3.15 s on desktop (1600×900) and 2.81 s with touch emulation (390×844). AI and save services were simulated. No physical phone was tested.

## Install

**Uploads do not yet accept `.data`. Complete steps 1 and 2 locally and continue with step 3 when uploads are available.**

[templates/Starter](https://github.com/hearthroom/components-community/tree/main/components/engine-unity/templates/Starter) · [C#](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-interactingwithbrowserscripting.html) · [Web](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-templates.html)

**1. Export the project**

From the component directory, copy the starter and open it in Unity 6000.7.1f1 with Web Build Support. Switch to Web and select **Five Stars → Build Web** to create the scene and export the game.

```sh
test ! -e Starter && cp -R templates/Starter Starter
```

**2. Play locally**

Open the URL below, light one star, save, ask AI to light another and load to return to one star. This page simulates AI and keeps saves in this tab.

```sh
python3 -m http.server 8096 --bind 127.0.0.1 --directory Starter/Build/Stars
# http://127.0.0.1:8096/
```

**3. Add the game to a new card**

In a second terminal, return to the component directory and create a fresh card from matching sources. Copy only the four build files and keep the editor project outside the card.

```sh
test ! -e my-game &&
hearthroom game init my-game --engine dom &&
hearthroom component add community/engine-unity --dir my-game &&
cp templates/rules.json my-game/rules.json &&
cp templates/main.mjs templates/definition.mjs my-game/assets/game/ &&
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

After previewing, push a private trial card. Open the returned link, save and reopen to verify the star count.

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

Five Stars uses buttons only. It sets `options.tapOnly: true` to use browser-generated clicks because native Unity touch callbacks raised `SuspendError` in our test. For dragging or multitouch, keep the default `false` and verify on target devices.

## FAQ

**Why is the canvas empty?**

Use WebGL 2, no threads, compression disabled and no data caching. Use four files from one build, up to 100 MiB each. Extra StreamingAssets and .br, .gz or .unityweb files are unsupported. [WebGL](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-technical-overview.html) · [Compression](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-deploying.html)

**What about phones?**

Test iOS Safari 15+ and Android Chrome 58+ on actual devices. Start with typical measured heap usage, reduce textures and uncompressed data, and avoid relying on iframe IndexedDB. [Browsers](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/browsercompatibility) · [Memory](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-memory.html)

**Why bridge_unavailable?**

Run the Web build on the supplied page or card. Editor Play has no web bridge.
