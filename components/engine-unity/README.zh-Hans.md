# Unity 6 游戏引擎

实验版。让 Unity 6 网页游戏在卡片中运行，用 C# 调用 AI 和存读档。

**什么时候用** — 适合单线程 Web 导出。纯 JS 游戏可用网页游戏加载器。请自行确认 Unity 授权。

![Unity 6 游戏引擎](media/cover.webp)

*Unity 6 游戏引擎 · WebGL 2*

本地舞台使用 Chrome 159、Unity 6000.7.1f1 和 WebGL 2。AI 和存档服务采用模拟，尚未测试手机真机。

## 安装

**目前还不能上传 `.data`，请先完成第 1、2 步。开放上传后再从第 3 步继续。**

[templates/Starter](https://github.com/hearthroom/components-community/tree/main/components/engine-unity/templates/Starter) · [C#](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-interactingwithbrowserscripting.html) · [Web](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-templates.html)

**1. 导出项目**

从组件目录复制起步项目，用装有 Web Build Support 的 Unity 6000.7.1f1 打开副本。切换到 Web，选择 **Five Stars → Build Web** 生成场景并导出。

```sh
test ! -e Starter && cp -R templates/Starter Starter
```

**2. 在本地试玩**

同一个起步项目包含两款游戏。首页是 Five Stars，打开 `/runner.html` 可玩横版动作示例 Beacon Run。两者都使用模拟 AI，存档只在当前标签页有效。

按 A、D 或左右方向键移动，空格键跳跃，X 攻击，可以同时按住。触屏时左手按方向，右手按跳跃和攻击。击破红色守卫后按 I 请 AI 点灯，跑到塔前过关。按 S 保存位置和守卫进度，按 L 读档，也可以直接点上排的 AI、SAVE、LOAD。

```sh
cp dist/index.mjs templates/action/definition.mjs templates/action/runner.html Starter/Build/Stars/ &&
python3 -m http.server 8096 --bind 127.0.0.1 --directory Starter/Build/Stars
# http://127.0.0.1:8096/runner.html
# http://127.0.0.1:8096/
```

**3. 放进新卡片**

下面的 `example=templates/action` 选择 Beacon Run。要玩 Five Stars，改成 `example=templates`。启动文件和导出的四个文件要用同一版。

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

**4. 预览卡片**

四个文件缺任何一个就停止，检查通过仍可能漏掉 `.data`。预览时试玩一轮，确认可以存档、读档、退出和重开。

```sh
hearthroom game check my-game
hearthroom game preview my-game --serve
```

**5. 推送试玩卡**

预览正常后再推送私密试玩卡。打开返回的链接，存档再重开，确认存档进度。

```sh
hearthroom card push my-game
```

## 最小示例

自己的游戏可将 `ai.sukisuki.hearthroom` 复制到 `Packages`，并在首个场景加载前打开桥接。

沿用附带的启动文件，或把安装入口映射到 engine/unity。规则、AI 步骤和存档由 game-core 管理，从回调读取更新后的状态。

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

**为什么触控会出现 SuspendError？**

在 Chrome 159 实测，Unity 6000.7.1f1 原生触控回调会出现这个错误。Five Stars 用 `tapOnly` 接收点按。Beacon Run 用 `options.controls` 分别跟踪每根手指的 Pointer Events，让原始触控事件不再进入 Unity 回调。两者都不设置时保留原生操作。游戏内菜单打开前请暂停，关闭后恢复，原本按住的键需要重新按下。

**如何处理音效和性能？**

第一次实际点击或按键后才启用音效。暂停或切到后台会静音，退出时释放音频资源。每次 Update 只读取一次输入，物理运算留在 Unity，按需存档。用目标手机连续玩十分钟，比较前后的每帧耗时、操作延迟和内存，必要时缩小贴图和画布像素。 [Unity Web Audio](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/develop/audio)

**为什么画布是空的？**

选 WebGL 2，关闭多线程、压缩和数据缓存。四个文件来自同一次构建，每个文件最多 100 MiB。不支持额外的 StreamingAssets、.br、.gz 或 .unityweb。 [WebGL](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-technical-overview.html) · [Compression](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-deploying.html)

**手机怎么测？**

用 iOS Safari 15+、Android Chrome 58+ 真机测试。初始内存依平常实测用量设置，缩小贴图和解压后的数据，避免依赖 iframe 内的 IndexedDB。 [Browsers](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/browsercompatibility) · [Memory](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-memory.html)

**为什么出现 bridge_unavailable？**

请用附带的网页或卡片运行 Web 版本。编辑器播放模式无法连接网页。
