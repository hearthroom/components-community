# Preview your existing Unity game in a card

[繁體中文](IMPORT.zh-Hant.md)

Keep your scenes and controls. This walkthrough makes a **new local preview card** from a Web build. It does not upload the project. When you upload the Web build later, `.data` files are accepted directly. You need the component source folder, Unity 6 with Web Build Support, Node.js 22 or newer, and Hearthroom CLI 0.13.53 or newer with `game init`, `media manifest` and `game preview`. Run the commands below from the folder containing this guide. The first initialization may download game-core.

## 1. Check a copy

1. Back up the project. Open a copy in the editor version listed in `ProjectSettings/ProjectVersion.txt`. If you need to upgrade to Unity 6, migrate the copy first. Fix compilation errors and test your starting scene in Play Mode. We tested 6000.7.1f1.
2. Copy [HearthroomWeb.cs](tools/HearthroomWeb.cs) to `Assets/Editor/` in the copy. Create the folder if needed. In **File → Build Profiles**, switch to **Web**. Use the standard Web profile without Player Settings overrides. Check the scene list and put your starting scene first.
3. Choose **Tools → Hearthroom → Check Web**. Read the Console. **Apply Web Packaging Settings** disables compression, decompression fallback and data caching and checks again. These settings affect future Web builds of this copy. Save the project yourself. The tool does not change scripting backends, threading, scenes, version or plug-ins.
4. If threads are enabled, check that your native plug-ins work on one thread before turning off native C/C++ multithreading under **Player Settings → Web → Publishing Settings**. Use WebGL 2. Turn off **Name Files As Hashes**. See [Unity Web Player settings](https://docs.unity3d.com/6000.0/Documentation/Manual/class-PlayerSettingsWebGL.html).

Before building, copy [Frames.jspre](templates/Starter/Packages/ai.sukisuki.hearthroom/Runtime/Plugins/WebGL/Frames.jspre) into the project copy’s `Assets/Plugins/WebGL/` folder. It releases animation callbacks and audio when the game closes. If the package already includes this plug-in, keep just one copy.

## 2. Build and check

Build into a new empty folder, for example `Web` beside your project. Give the checker the project root and the export folder **containing** `Build/`. Replace the two paths below. No code from the export runs during this check.

```sh
node tools/check-web.mjs "../My Game" "../Web"
```

- Missing files or mixed names? Rebuild together. Expect one matching set such as `Web.loader.js`, `Web.framework.js`, `Web.data` and `Web.wasm` in `Web/Build/`. Remove dependencies on separate workers and StreamingAssets before previewing.
- A version mismatch? Compare the editor version with the project. Rebuild all four files in one run. The checker compares the UnityFS version in the data file with the project. It cannot prove that scripts were produced in the same run.
- Compressed output? Set **Compression Format → Disabled** and rebuild. Renaming a file cannot decompress it.
- Over 100 MiB **per file**? Reduce large textures and audio in the data file. For a large Wasm file, try size optimization. Test reflection and every scene after changing stripping settings.

## 3. Play

Choose a new folder outside your project. The checker runs again and creates the preview only after it passes.

```sh
node tools/check-web.mjs "../My Game" "../Web" --preview my-preview
hearthroom game preview my-preview --serve
```

Click the canvas and use your original controls. Check your first playable scene and a scene change if your game has one. Close the stage and choose **Play** to start again. For another export, use another new folder. If setup fails after initialization, the partial card stays on disk.

The preview copies only the four player files as `web/Game.*` alongside the local adapter and launcher. The launcher names the data file explicitly. Use only trusted builds you have permission to run. The standalone launcher sets `bridge: false`. AI, card saves, rooms and pause/mute messages require the [C# integration](README.md). Test keyboard, touch and audio separately. Keep this preview local.
