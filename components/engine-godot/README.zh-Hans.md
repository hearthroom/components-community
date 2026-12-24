# Godot 4 游戏引擎

这个组件（`community/engine-godot`）让你在全页卡片画面里运行 Godot 4.3 及以上版本导出的单线程网页游戏。规则、AI 回合与存档由 `official/game-core` 管理，Godot 项目负责绘制场景与操作交互，并通过随附的 GDScript 插件（Autoload `Hearthroom`）收发指令与状态。画布缩放、导出文件地址映射、切到后台暂停、首次点击解锁音效，以及退出时释放 WebGL 2 资源，都由这个组件代管。

Godot 的 `.js` 加载器、`.wasm`、`.pck` 与音频 Worklet 必须来自同一次 Godot 版本导出，因此这个组件不内置 `.wasm` 程序文件，而是由你把导出文件放进卡片的 `assets/`。组件内含 JavaScript 衔接层（`dist/index.mjs`）、入门启动模块（`dist/templates/starter.mjs`）、GDScript 插件（`.author/addons/hearthroom/`），以及一份最小的 Godot 4 入门项目（`.author/templates/starter/godot/`）。

**什么时候用**：适合想用 Godot 4 编辑器与 GDScript 制作 RPG、探索地图、战棋或视觉交互场景，并在游戏里接上 AI 角色与回合规则的作者。仅支持以 GDScript 编写、关闭 **Thread Support**（单线程）并选用 **Compatibility** 渲染器的 Web 导出；C# 项目与多线程导出无法在卡片环境中运行。如果你直接用 JavaScript 写 2D 或 3D 画面，改用 `community/engine-phaser` 或 `community/engine-three` 会更轻量。

## 安装与导出

游戏功能目前只向测试名单内的账号开放，开放消息会发布在[更新说明](https://sukisuki.ai/updates)。

使用 [Hearthroom CLI](https://cli.hearthroom.club/guides/install/) v0.13.36 或更新版本，以及 [Godot 标准编辑器](https://godotengine.org/download/) 4.3 或更新版本。在 **Editor → Manage Export Templates** 安装相同版本的导出模板。

**先把 `.author/templates/starter/godot/` 复制到卡片文件夹外，再用 Godot 打开。**

```sh
hearthroom auth login
hearthroom card init my-game --language zh-Hans
hearthroom component add community/engine-godot@1.0.3 --dir my-game
cp -R my-game/assets/components/community/engine-godot@1.0.3/.author/templates/starter/godot godot-project
```

有些文件管理器会隐藏 `.author`。在 macOS Finder 按 **Command + Shift + .** 显示隐藏文件。在 Windows PowerShell 中使用下面的复制命令。

```powershell
Copy-Item -Recurse 'my-game/assets/components/community/engine-godot@1.0.3/.author/templates/starter/godot' 'godot-project'
```

安装时也会添加 `official/game-core`。版本文件夹包含游玩时载入的适配程序和作者在本地编辑用的文件。素材清单只收录游玩所需文件。

如果直接打开已安装的项目，`component update` 可能因 `.godot/` 等额外文件停下。把整个已安装的版本文件夹移到卡片文件夹外，保留你的修改。执行 `hearthroom component restore my-game` 恢复已验证的组件，再更新。之后在外部项目继续编辑。

导出前，先按 [Lantern Pier 卡片配置（英文）](STARTER-CARD.md) 配置新卡。示例会创建游戏声明、素材键、启动规则和 AI context。

1. 已有 Godot 项目时，把组件的 `.author/addons/hearthroom/` 复制到项目的 `addons/hearthroom/`，再到 **Project → Project Settings → Plugins** 启用 **Hearthroom Bridge**，注册 `Hearthroom` Autoload。
2. 在项目设置中将渲染器设为 **Compatibility**（`gl_compatibility`），并开启 **ETC2/ASTC** 贴图压缩以降低移动设备与 Safari 的显存占用。
3. 新建 **Web** 导出配置，关闭 **Thread Support**（`variant/thread_support=false`），导出为 `game.html`，再把生成的 `game.js`、`game.wasm`、`game.pck`（以及若有生成的 `game.audio.worklet.js`、`game.audio.position.worklet.js`）放进卡片的 `assets/godot/`。
4. 推送前更新素材清单并检查卡片。

```sh
hearthroom media manifest my-game
hearthroom game check my-game
hearthroom card check my-game
```

站内素材库（`library`）与 GitHub 托管（`github`）都支持单文件 100 MiB 以内的 `.js`、`.wasm` 与 `.pck`。由于 Godot 的 `.wasm` 未压缩约 30 MiB，建议大型项目在 `card.json` 中选用 `github` 托管，避免占用 2 GiB 的素材库空间。入门示例会使用 CLI 生成的素材键。自行编写启动规则时，可以给 `dist/index.mjs` 指定 `engine/godot` 等短键名。

## 最小示例

卡片启动脚本（JavaScript）：

```js
const { createGodotAdapter } = await import(url('engine/godot'));

sdk.stage.open('full');
const adapter = createGodotAdapter({
  sdk,
  files: {
    loader: 'godot/game.js',
    wasm: 'godot/game.wasm',
    pck: 'godot/game.pck',
    worklet: 'godot/game.audio.worklet.js',
    positionWorklet: 'godot/game.audio.position.worklet.js',
  },
  options: {
    onProgress(loaded, total) {
      // 在这里更新你的加载进度条
    },
  },
});
await adapter.mount(sdk.stage.el(), game);
```

`url(key)` 从卡片的素材清单获取地址（例如 `game.assets.url(key)`），`game` 是 `official/game-core` 的 `createGame` 创建的实例。如果你的 Godot 版本没有生成音频 Worklet 文件，省略 `worklet` 或 `positionWorklet` 即可。

Godot 场景脚本（GDScript，可直接对照 `.author/templates/starter/godot/main.gd`）：

```gdscript
extends Control

func _ready() -> void:
	Hearthroom.events_received.connect(_on_events)
	Hearthroom.state_rebuilt.connect(_on_state_rebuilt)
	Hearthroom.turn_completed.connect(_on_turn_completed)
	_render(Hearthroom.get_state())

func _on_move_pressed() -> void:
	Hearthroom.dispatch("step", {"direction": "north"})

func _on_ask_ai_pressed() -> void:
	Hearthroom.run_turn([{"step": "ask_oracle", "input": {"prompt": "Listen to the harbor bell."}}])

func _on_save_pressed() -> void:
	Hearthroom.checkpoint({"scene": "pier"})

func _on_events(_events: Array) -> void:
	_render(Hearthroom.get_state())

func _on_state_rebuilt(state: Dictionary) -> void:
	_render(state)

func _on_turn_completed(_req_id: String, result: Dictionary) -> void:
	if result.get("ok", false):
		_render(result.get("state", Hearthroom.get_state()))

func _render(state: Dictionary) -> void:
	pass
```

在 Godot 桌面编辑器中直接点击运行预览时，`Hearthroom` 会自动切换为本地模拟模式，方便先调试场景与界面交互。

## API

### `createGodotAdapter({ sdk, files, options })`

创建 Godot 画面控制器，连接导出文件清单、环境 SDK 与 `official/game-core`。

| 参数 | 必填 | 说明 |
|---|---|---|
| `sdk` | 是 | 游戏环境提供的 SDK 对象，用来接收关闭与清理事件 |
| `files` | 是 | 素材清单键名对象：必填 `loader`（`.js`）、`wasm`（`.wasm`）、`pck`（`.pck`）；选填 `worklet`（`.audio.worklet.js`）、`positionWorklet`（Godot 4.8+ 的 `.audio.position.worklet.js`）与 `extra`（`{ 文件别名: 素材键名 }`） |
| `options` | 否 | 加载与运行设置：`executableName`（默认 `'game'`）、`loadTimeoutMs`（默认 `120000` 毫秒）、`muted`（默认 `false`）、`focusCanvas`（默认 `true`）、`onProgress(loaded, total)`、`onPrint`、`onPrintError`、`onContextLost`、`onContextRestored`、`onAudioUnlock`、`engineConfig` |

`dist/index.mjs` 另导出 `computeCanvasMetrics(width, height, devicePixelRatio?)`；`dist/templates/starter.mjs` 导出 `starterGameDef`、`defaultGodotFiles` 与 `mountGodotStarter({ sdk, game, files?, options? })`。

### 返回对象的成员

| 成员 | 说明 |
|---|---|
| `mount(el, game, mountOpts?)` | 在容器元素 `el` 内创建画布、检查 WebGL 2、配置素材地址映射并启动 Godot；环境不支持 WebGL 2 时抛出 `code: 'webgl2_unsupported'`，误用多线程导出时抛出 `code: 'threads_unsupported'` |
| `unmount()` | 通知 Godot 退出、解除事件与地址映射、释放 WebGL 2 环境并移除画布 |
| `pause()`、`resume()` | 暂停或恢复，并通过 `paused_changed` 通知 GDScript |
| `resize()` | 立刻按容器尺寸重新计算画布大小（设备像素比上限 `2`、总像素上限 `2,400,000`） |
| `setMuted(on)` | 切换静音状态，并通过 `muted_changed` 通知 GDScript |
| `snapshotTransient()`、`restoreTransient(data)` | 读取或还原 GDScript 随 `checkpoint` 附带的临时画面数据 |
| `canvas`、`engine`、`paused`、`muted` | 只读属性，获取当前的画布元素、Godot 实例与暂停、静音状态 |

### GDScript `Hearthroom` Autoload

| 方法或信号 | 说明 |
|---|---|
| `dispatch(command, args = {}) -> Dictionary` | 发出玩家动作到 `game.dispatch`，返回 `{ "ok": true, "events": [...] }` 或错误原因 |
| `get_state() -> Dictionary`、`get_turn_no() -> int` | 读取当前的游戏状态快照与回合数 |
| `get_locked() -> String`、`get_capabilities() -> Dictionary` | 读取进度锁定原因（未锁定时为空字符串）与卡片支持的能力列表 |
| `run_turn(steps: Array) -> String` | 直接执行 1 至 16 个 AI 步骤，返回 `req_id`；结果通过 `turn_step` 与 `turn_completed` 送达。实际花费显示在卡片的操作记录中，模型选择由全页控制栏与 `card.json` 的 `model.prefer` 管理 |
| `get_pending()`、`resume_pending(manual = false)`、`cancel_turn()` | 查询未完成回合、在玩家点击核对时传 `manual = true` 继续确认结果，或取消执行中的回合 |
| `checkpoint(transient = {}, label = "") -> String`、`restore() -> String` | 写入或读取对话存档（可附带临时画面数据与标签），结果通过 `save_result` 送达 |
| `is_web_platform() -> bool`、`is_connected_to_host() -> bool` | 判断是否在网页环境运行，以及是否已连上卡片环境 |
| Signal `events_received(events)`、`state_rebuilt(state)` | 动作产生事件，或启动连接、读档、回溯、切换对话还原进度后触发 |
| Signal `turn_step(row)`、`turn_completed(req_id, result)` | AI 回合单步更新与整轮完成时触发 |
| Signal `save_result(req_id, result)` | 存档或还原完成时触发 |
| Signal `paused_changed(paused)`、`muted_changed(muted)`、`capability_missing(info)` | 页面切换暂停、静音切换或缺少所需卡片能力时触发 |

## 常见问题

**为什么不能导出 C# 项目或多线程版本？**
Godot 4 官方不支持将 C# 项目导出为网页版；多线程网页版则需要跨源隔离（`SharedArrayBuffer`），卡片沙箱未开启这项设置，挂载时会直接报错 `threads_unsupported`。请在 Godot 4.3 及以上版本使用 GDScript 开发，导出时关闭 **Thread Support** 并选用 **Compatibility** 渲染器。

**可以把游戏状态只放在 GDScript 变量里，不经过 `dispatch` 吗？**
请把规则与正式状态交给 `official/game-core`，所有状态变更都通过 `Hearthroom.dispatch(command, args)` 发出，再由 `events_received` 与 `state_rebuilt` 更新节点画面。这样本地运行 `hearthroom game test` 回放与浏览器实玩的结果才会一致，刷新页面或切换对话时也能完整还原进度。

**怎样避免在 Safari 与手机上卡住或显存不足？**
请使用 **Compatibility** 渲染器并开启 **ETC2/ASTC** 贴图压缩；较长的背景音乐在导入或播放器设置中改用 `PLAYBACK_TYPE_STREAM`，短音效保持 `Sample`，可减少单线程下的音频卡顿。首次下载约 30 MiB 的 `.wasm` 需要几秒钟，建议用 `options.onProgress` 显示加载进度条（默认下载超时为 120 秒）。

**GDScript 能不能读到卡片里未公开的世界书（Lorebook）、响应格式规则或提示词？**
不能。世界书、提示词与响应格式规则都在服务器端组装；浏览器内的桥接对象已冻结，只传递 JSON 格式的动作、步骤输入与状态快照，不会向 GDScript 暴露原始 `sdk`、`window.parent` 或 `postMessage`。

**用自己的按钮关掉全页游戏时，为什么没有释放资源？**
直接调用 `sdk.stage.close()` 不会发出 `stage:close` 事件。改用 `community/game-barrier` 的关闭按钮，它会一并触发退出与 WebGL 资源清理；布局变动时也请调用 `adapter.resize()`。
