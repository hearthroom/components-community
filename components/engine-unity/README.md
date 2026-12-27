# Unity 6 Web game engine

Experimental player for Unity 6 Web builds with C# controls for AI turns and saves.

[Preview an existing Unity project in a card](IMPORT.md)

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

**Build size and loading.** The starter uses Disk Size with LTO, IL2CPP Optimize Size and High managed stripping. This trades build time for a smaller download. If your game loads types by name, preserve those types and test the Web build. Keep the Web plug-ins together and export again to release frame callbacks and audio on exit. The launcher shows progress and offers Retry if startup fails. On a memory warning, close other tabs or apps first. A second visit can still download all four files. [Unity Web](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/building-distribution/web-optimization/c-sharp)

**2. Play locally**

The plain Web preview has two solo modes. The home page opens Five Stars. Open `/runner.html` for Beacon Run, a side-view action sample with simulated AI and tab-local saves.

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

### Use the Stage bridge from C#

Create a `StageClient(HearthroomBridge.Open())` and check `stage.Available`. Use `Call(method, paramsJson, done, onDelta)` for public Stage methods. `Cancel(id)` stops the active request when supported and the original callback receives the final status. Dispose subscriptions and the client when leaving the scene. Existing `RoomClient`, AI steps and saves keep their original entry points.

Follow the [three-witness tutorial](../../docs/stage-engines/README.md) to install the shared declarations and preview speaking, voting and restoring a saved result in either engine.

## API

| JavaScript | C# |
| --- | --- |
| `adapter.mount(target, game)` | `HearthroomBridge.Open()` |
| `game.dispatch(command, args)` | `bridge.Dispatch(command, args, done)` |
| `game.turn.run([{step}])` | `bridge.Ask(step, done)` |
| `game.save.checkpoint()` / `restore()` | `bridge.Save(done)` / `Load(done)` |
| `adapter.resize()` / `pause()` / `resume()` / `unmount()` | `bridge.Changed += OnChange` |
| `options.onProgress(0…1)` / `options.timeoutMs` | `Reply.ok` / `code` / `state` / `rows` |

### Two players with Tide & Timber

Two friends choose a rune in secret. Tide beats Ember, Ember beats Grove, and Grove beats Tide. Both choices appear together. The game uses `community/multiplayer-turns` for the simultaneous move. With no room support it opens a practice match against the computer.

For a **local preview**, build the Starter as in step 1. From this component's source folder, use a CLI with `game preview --players` and a browser with SharedWorker. This copies the local player into a disposable card. The launcher names the original `.data` file explicitly so preview also works when the manifest scanner skips it. Keep the export local.

```sh
test ! -e duel &&
hearthroom game init duel --engine dom &&
hearthroom component add community/multiplayer-turns@1.0.0 --dir duel &&
mkdir -p duel/assets/components/community/engine-unity@0.6.0/dist duel/assets/stars &&
cp dist/index.mjs duel/assets/components/community/engine-unity@0.6.0/dist/ &&
cp templates/rooms/rules.json duel/rules.json &&
cp templates/main.mjs templates/rooms/definition.mjs duel/assets/game/ &&
cp Starter/Build/Stars/Build/Stars.loader.js Starter/Build/Stars/Build/Stars.framework.js Starter/Build/Stars/Build/Stars.wasm Starter/Build/Stars/Build/Stars.data duel/assets/stars/ &&
hearthroom media manifest duel &&
hearthroom game preview duel --players 2
```

1. Open the side-by-side link. Choose **Create room** on one side. Enter the ten-character code on the other side and choose **Join**. An invitation or pending reconnection takes priority over a typed code.
2. Choose **Start duel**. Pick a rune on the first side, then **Pass lead**. Disconnect and reconnect the first player using the preview controls. The first pick stays locked. Choose on the other side to see the result.
3. The new lead can choose **Play again**. Leaving ends your membership. If a player leaves mid-turn, the lead can start a fresh duel with a replacement. Run `hearthroom game preview duel --serve` without players to try solo practice.

**Limits.** Trial cards cannot create rooms on the site. Rooms have no session saves or streaming AI text. A reconnect restores the current room only. The CLI simulates shared AI and the invitation panel. It does not answer personal questions.

### Use rooms from C#

Attach this example to a separate scene with a single full-canvas button. In your own UI, check the normalized tap coordinates `r.x` and `r.y` from the top left before acting. Subscribe before joining. Call Create, Join, Invite and Ask directly in the tap callback. An Update loop or delayed callback can lose the gesture.

```cs
using Hearthroom.Web;
using UnityEngine;

public sealed class RoomButton : MonoBehaviour
{
    HearthroomBridge bridge;
    RoomClient client;
    RoomState state;
    bool busy;

    void Start() {
        bridge = HearthroomBridge.Open();
        client = new RoomClient(bridge);
        bridge.Changed += Receive;
        client.Watch(Done);
    }
    void OnDestroy() { if (bridge != null) bridge.Changed -= Receive; }

    void Done(Reply r) {
        busy = false;
        if (r.ok) state = r.room;
        else Debug.LogWarning(r.code);
    }
    void Receive(Reply r) {
        if (r.kind == "room:tap") {
            if (busy || state == null || !state.available) return;
            busy = true;
            if (!string.IsNullOrEmpty(state.code)) client.Invite(Done);
            else if (!string.IsNullOrEmpty(state.pending)) client.Join("", Done);
            else client.Create(2, Done);
        } else if (r.kind.StartsWith("room:")) state = r.room;
    }
}
```

Use `state.connection == "online"` before sending. Read `state.members`, `state.self`, `state.host` and `state.lead.self` again on changes. When control changes, rebuild from visible data and messages. Handle `room:end` by clearing the old board. If rooms are unavailable, keep single-player controls available.

| Goal | RoomClient calls |
|---|---|
| Enter or leave | `Create(2, Done)`, `Join(code, Done)`, `Invite(Done)`, `Link(Done)`, `Leave(Done)` |
| Send and catch up | `Text("Hi", Done)` for player text, `Action("{}", Done, "lead")` for game input, `Messages(0, Done)` for history. Deduplicate non-null sequence numbers. |
| Synchronize | `Read("round", Done)` returns `r.json` and `r.version`. Use `Write("round", "1", r.version, Done)` or `Remove("round", r.version, Done)`. Use null for a new key. On OUTDATED, read again. |
| Transfer control | `Pass(memberId, Done)`, `Release(Done)`, `Claim(Done)`. Only advance the game while `lead.self` is true. |
| Call shared AI | Check `roomAi`, `aiStatus == "ready"` and `lead.self`. Use `Run("table_chat", "{}", "round1:opening", Done)`. The default audience is everyone. |
| Ask privately | Check `roomAsk` separately. Call `Ask("advisor", "{}", "round1:hint", Done)` on a tap. Read the answer only in that callback. |

Use a separate callback to parse `r.json` for each result. Check `r.ok` and the AI result's `status` before using its `text`. Keep the same step for the same question across retries and handovers. A new question needs a new step. For restricted audiences, pass a nonempty `members` array to Text, Action or Run, or `readers` to Write. Remove a cached value on a `room:data` removal event.

For the site, declare a room funding mode or a personal context. Use a shared context for Run, and a personal context without shared history for Ask. See [Room declarations, AI and limits](https://sukisuki.ai/developers/stage/rooms).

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

**After the player closes the screen, how do they get back?**
The component shows a “Back to game” button above the chat input. Pressing it opens the stage and mounts your scene again from the current state, so progress is kept. The engine’s button goes away when the player switches chats. If you use `community/game-barrier`, it manages the only button, including after a switch. If your card has its own way back, or calls `adapter.unmount()` when the stage closes, pass `returnEntry: false`. “Back to game” only mounts the scene again; code after `await adapter.mount()` does not run a second time. Put anything needed on every entry in your scene’s `Start()`.

**What changes when I update from 0.5.0?**
If your card already has its own way back, add `returnEntry: false` when you update, or players will see two. Other cards need no change.
