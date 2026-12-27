# Godot 4 引擎

把 Godot 导出的网页游戏放进卡片。GDScript 绘制场景、接收操作，`official/game-core` 负责规则、AI 回合和存档。

**什么时候用** — 适合用 Godot 4.3 及以上版本、GDScript 和 Compatibility 渲染器制作的单线程 Web 游戏。纯 JavaScript 游戏可用网页游戏加载器。

![Lantern Pier · Godot 4.8](media/preview.webp)

*Lantern Pier 在 Chrome 中的实机画面，分辨率 1600 × 900。AI 回复和存档由本地预览模拟，未使用实体手机。*

## 安装

准备 [Godot 标准版](https://godotengine.org/download/)、同版本的 Web 导出模板、[Hearthroom CLI](https://cli.hearthroom.club/guides/install/) 和 [Node.js](https://nodejs.org/)。从空文件夹开始。

**1. 安装组件，把项目复制到卡片文件夹外**

```sh
hearthroom card init my-game --language zh-Hans
hearthroom component add community/engine-godot@1.2.0 --dir my-game
```

先复制，再用 Godot 打开副本。隐藏文件夹 `.author` 不会进入素材清单。macOS 访达中按 **Command + Shift + .** 即可显示。以下两种复制方式任选一种。

```sh
test ! -e godot-project && cp -R my-game/assets/components/community/engine-godot@1.2.0/.author/templates/starter/godot godot-project
```

Windows PowerShell

```powershell
if (!(Test-Path godot-project)) { Copy-Item -Recurse 'my-game/assets/components/community/engine-godot@1.2.0/.author/templates/starter/godot' 'godot-project' }
```

**2. 导出 Lantern Pier**

打开 `godot-project/project.godot`，在“编辑器 → 管理导出模板”中安装模板。在项目里创建 `build`，从“项目 → 导出”选择 Web，关闭 **Thread Support**，导出为 `build/game.html`。如果能用 `godot` 命令启动编辑器，也可以在原文件夹运行以下命令。

```sh
mkdir -p godot-project/build
godot --headless --path godot-project --export-release Web build/game.html
```

**3. 把游戏接入新卡**

打开 [setup-lantern.mjs](https://github.com/hearthroom/components-community/blob/main/components/engine-godot/templates/starter/setup-lantern.mjs)，点击 **Download raw file**，把文件放到与 `my-game` 同级的目录。只需运行一次。脚本会把加载器、WASM、PCK 和导出的音频 worklet 复制到 `my-game/assets/godot/`，按锁定版本接好两个组件。HTML 留在项目里。

```sh
node setup-lantern.mjs
hearthroom media manifest my-game
hearthroom game check my-game --offline
hearthroom card check my-game
```

**4. 预览卡片**

```sh
hearthroom game preview my-game --serve
```

打开终端显示的本地网址。点击 **Step North**（N），再点 **Ask Oracle (AI)**。银鱼是模拟回复，不扣点。点击 **Checkpoint**（S），看到 **Saved** 后刷新页面，确认进度还在。点击 **End Run** 结束游戏。

**5. 私人试玩**

目前只有测试名单内的账号能推送游戏卡。若看到“找不到”，请确认账号资格或等待[开放公告](https://sukisuki.ai/updates)。登录后先用 `hearthroom card push my-game --dry-run` 检查卡片设置，再用 `hearthroom card push my-game` 推送。[神谕费用与分享方式（英文）](STARTER-CARD.md)

## 最小示例

自己的项目请把 `.author/addons/hearthroom` 复制到 `res://addons/hearthroom` 并启用插件。在素材清单中将 `engine/godot` 指向已安装的 `dist/index.mjs`。文件要来自同一次导出，没有生成的 worklet 就移除对应字段。以下沿用示例的 game 和 SDK。

```js
const { createGodotAdapter } = await import(game.assets.url('engine/godot'));
const adapter = createGodotAdapter({ sdk, files: {
  loader: 'godot/game.js', wasm: 'godot/game.wasm', pck: 'godot/game.pck',
  worklet: 'godot/game.audio.worklet.js',
  positionWorklet: 'godot/game.audio.position.worklet.js'
} });
sdk.stage.open('full');
await game.save.restore();
await adapter.mount(sdk.stage.el(), game);
```

```gdscript
func _on_step_pressed() -> void:
    Hearthroom.dispatch("step", {"direction": "north"})

func _on_ai_pressed() -> void:
    Hearthroom.run_turn([{"step": "ask_oracle"}])
```

## API

| JavaScript | GDScript |
| --- | --- |
| `game.state` / `game.turnNo` | `Hearthroom.get_state()` / `get_turn_no()` |
| `game.dispatch(cmd, args)` | `Hearthroom.dispatch(cmd, args)` → `events_received` |
| `game.turn.run(steps)` | `Hearthroom.run_turn(steps)` → `turn_step`, `turn_completed` |
| `game.save.checkpoint()` / `restore()` | `Hearthroom.checkpoint()` / `restore()` → `save_result` |
| `adapter.rebuild(state)` | `state_rebuilt` |
| `adapter.pause()` / `resume()` / `setMuted(bool)` | `paused_changed` / `muted_changed` |

用 `options.onProgress(loaded, total)` 接收进度，`options.loadTimeoutMs` 默认为 120000 毫秒。布局改变后调用 `adapter.resize()`，自行关闭游戏前调用 `adapter.unmount()`。

## 常见问题

**为什么画布是空的？**

遇到 `webgl2_unsupported`，请改用支持 WebGL 2 的浏览器并开启硬件加速。遇到 `threads_unsupported`，请关闭 Thread Support 后重新导出。不支持 C# 项目。

**加载失败怎么办？**

遇到 `asset_missing`，核对报错中的素材键名。遇到 `loader_timeout`，检查加载路径和网络。整批换上同一次导出的文件，再执行 `hearthroom media manifest my-game`。每个文件上限 100 MiB。

**为什么更新停住了？**

直接打开安装目录下的项目会产生 `.godot` 缓存。将整个已安装的版本文件夹移到卡片外保留修改，执行 `hearthroom component restore my-game` 再更新，以后只编辑副本。

**看到“conflicting sources for game-core”怎么办？**

从 1.0.1 或更早版本升级，先备份卡片。先移除 `community/engine-godot`，确认其他组件不再依赖 `community/game-core` 后再移除它。重新添加新版引擎会一并安装 `official/game-core`。最后更新启动规则的素材键名。

**手机要注意什么？**

在目标手机测试触控、点击后的音效和刷新页面。内存不足时缩小贴图。编辑器内只有模拟功能，请在 Web 预览里验证交互。

**玩家关掉画面后，怎么再回来？**
组件会在输入区上方显示“回到游戏”按钮。按下后重新打开舞台，并按现在的状态重画场景，进度不会少。切换对话后，引擎的按钮会消失。使用 `community/game-barrier` 时，入口由它管理，切换对话后也只保留它的按钮。卡片有自己的入口，或会在舞台关闭时自己调用 `adapter.unmount()`，请传 `returnEntry: false`。按“回到游戏”只会重新挂上场景，`await adapter.mount()` 后面的代码不会再跑一次。每次进游戏都要做的事，请放进场景的 `_ready()`。

**从 1.1.0 升级要改什么？**
卡片已有自己的入口时，升级请加上 `returnEntry: false`，否则玩家会看到两个。其他卡不用改。
