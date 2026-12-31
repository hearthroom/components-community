# Unity 6 游戏引擎

实验版。让 Unity 6 网页游戏在卡片中运行，用 C# 调用 AI 和存读档。

**什么时候用** — 适合单线程 Web 导出。纯 JS 游戏可用网页游戏加载器。请自行确认 Unity 授权。

![Unity 6 游戏引擎](media/cover.webp)

*Unity 6 游戏引擎 · WebGL 2*

本地舞台使用 Chrome 159、Unity 6000.7.1f1 和 WebGL 2。AI 和存档服务采用模拟，尚未测试手机真机。

## 安装

**`.data` 文件可以直接上传。** 请使用 0.13.53 或以上版本的 Hearthroom CLI，完成第 1–4 步并预览卡片后，再照常推送或上传。

[templates/Starter](https://github.com/hearthroom/components-community/tree/main/components/engine-unity/templates/Starter) · [C#](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-interactingwithbrowserscripting.html) · [Web](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-templates.html)

**1. 导出项目**

从组件目录复制起步项目，用装有 Web Build Support 的 Unity 6000.7.1f1 打开副本。切换到 Web，选择 **Five Stars → Build Web** 生成场景并导出。

```sh
test ! -e Starter && cp -R templates/Starter Starter
```

**文件大小与加载**　起步项目使用 Disk Size with LTO、IL2CPP Optimize Size 和 High 代码裁剪，构建可能更久，下载量更小。如果游戏按名称加载类，请保留这些类并用网页版实测。请连同 Web 插件一起重新导出，以便退出时释放画面刷新回调和音频。启动时显示进度，失败后可以重试。若提示内存不足，请先关闭其他标签页或应用。再次打开仍可能需要下载四个文件。 [Unity Web](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/building-distribution/web-optimization/c-sharp)

**2. 在本地试玩**

直接打开网页时有两种单人玩法。首页是 Five Stars，打开 `/runner.html` 可玩横版动作示例 Beacon Run。两者都使用模拟 AI，存档只在当前标签页有效。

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

四个文件缺任何一个就停止，确认四个索引都出现在素材清单。预览时试玩一轮，确认可以存档、读档、退出和重开。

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

### 用 Tide & Timber 和朋友对战

两人各自选一张符文，双方都出招后才一起揭晓。潮水克火焰，火焰克树林，树林克潮水。范例用 `community/multiplayer-turns` 管理回合。页面不支持房间时，会直接进入单人练习。

**本机双人预览**　先照第 1 步导出 Starter。从组件源代码目录运行下列指令，使用有 `game preview --players` 的 CLI 和支持 SharedWorker 的浏览器。这张预览卡会拷贝本机的组件程序。启动设置已写明原始 `.data` 路径。导出文件留在本机即可。

```sh
test ! -e duel &&
hearthroom game init duel --engine dom &&
hearthroom component add community/multiplayer-turns@1.0.0 --dir duel &&
mkdir -p duel/assets/components/community/engine-unity@0.6.1/dist duel/assets/stars &&
cp dist/index.mjs duel/assets/components/community/engine-unity@0.6.1/dist/ &&
cp templates/rooms/rules.json duel/rules.json &&
cp templates/main.mjs templates/rooms/definition.mjs duel/assets/game/ &&
cp Starter/Build/Stars/Build/Stars.loader.js Starter/Build/Stars/Build/Stars.framework.js Starter/Build/Stars/Build/Stars.wasm Starter/Build/Stars/Build/Stars.data duel/assets/stars/ &&
hearthroom media manifest duel &&
hearthroom game preview duel --players 2
```

1. 打开并排预览链接，一边按 **Create room**，另一边输入十码房号后按 **Join**。若有待接受的邀请或待恢复的连接，会优先处理。
2. 主控按 **Start duel**。先选一张符文，再按 **Pass lead**。用预览控制栏让第一位玩家断线再重连，原本的选择会保留。让另一位玩家出招，两边就能看到结果。
3. 新主控按 **Play again** 可再玩一局。按 **Leave room** 会离房，若有人中途离房，主控待新玩家加入后可开新局。用 `hearthroom game preview duel --serve` 可直接试玩单人练习。

**目前限制**　网站上的试玩卡不能开房。房间不支持存档，AI 回复也不会逐字显示。断线重连只能回到还在进行的房间。CLI 可模拟共同 AI 与邀请操作，无法模拟本人提问的回复。

### 从 C# 操作房间

以下脚本适合只有一个全屏按钮的独立场景。自定义界面时，先用从左上角起算的 `r.x`、`r.y`（各为 0 至 1）判断点到哪个按钮。先订阅事件再进房。开房、加入、邀请和本人提问都要在点击回调里直接调用，延到 Update 或等待其他工作完成后，可能需要重新点击。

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

送出操作前先确认 `state.connection == "online"`。成员或主控改变时重读 `state.members`、`state.self`、`state.host` 与 `state.lead.self`。接手后从可见的数据和消息还原进度。收到 `room:end` 时清空旧局。没有房间功能的页面请保留单人玩法。

| 要做的事 | RoomClient 用法 |
|---|---|
| 进出房间 | `Create(2, Done)`、`Join(code, Done)`、`Invite(Done)`、`Link(Done)`、`Leave(Done)` |
| 传讯与补读 | 玩家文本用 `Text("Hi", Done)`，游戏动作用 `Action("{}", Done, "lead")`。用 `Messages(0, Done)` 补读，以非空序号去重。 |
| 同步进度 | `Read("round", Done)` 取得 `r.json` 和 `r.version`。再用 `Write("round", "1", r.version, Done)` 或 `Remove("round", r.version, Done)`。添加键时版本传 null，收到 OUTDATED 要重读。 |
| 主控交接 | `Pass(memberId, Done)`、`Release(Done)`、`Claim(Done)`。只有 `lead.self` 为真时才推进游戏。 |
| 共同 AI | 先确认 `roomAi`、`aiStatus == "ready"`、`lead.self`。调用 `Run("table_chat", "{}", "round1:opening", Done)`，缺省全房收到。 |
| 本人提问 | 另查 `roomAsk`。玩家点击时调用 `Ask("advisor", "{}", "round1:hint", Done)`，只在本人的回调里读答案。 |

每个操作可另写回调解析 `r.json`。AI 回复先检查 `r.ok` 和结果的 `status`，再读 `text`。重试、重连或换主控时，同一题沿用原本的 step，新问题再换 step。要限定收件人，Text、Action、Run 的 `members` 或 Write 的 `readers` 请传非空的成员代号数组。收到 `room:data` 的移除通知时，清掉画面上的旧值。

网站开房前需要声明房间分摊方式或个人 AI。Run 要用共同 AI，Ask 要用不含共用历史的个人 AI。详见[房间声明、AI 与限制](https://sukisuki.ai/developers/stage/rooms)。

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

**玩家关掉画面后，怎么再回来？**
组件会在输入区上方显示“回到游戏”按钮。按下后重新打开舞台，并按现在的状态重画场景，进度不会少。切换对话后，引擎的按钮会消失。使用 `community/game-barrier` 时，入口由它管理，切换对话后也只保留它的按钮。卡片有自己的入口，或会在舞台关闭时自己调用 `adapter.unmount()`，请传 `returnEntry: false`。按“回到游戏”只会重新挂上场景，`await adapter.mount()` 后面的代码不会再跑一次。每次进游戏都要做的事，请放进场景的 `Start()`。

**从 0.5.0 升级要改什么？**
卡片已有自己的入口时，升级请加上 `returnEntry: false`，否则玩家会看到两个。其他卡不用改。
