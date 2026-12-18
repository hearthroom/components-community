# Three.js 3D 场景引擎

这个组件（`community/engine-three`）让你用 Three.js（网页上最常见的 3D 绘图库）做全页 3D 游戏场景。分数、规则和存档由 `community/game-core` 管理，Three.js 负责按状态搭出方块、平面和图片贴图对象，并把玩家点击转成动作。渲染器、镜头、点击选取判定和显卡资源释放都由这个组件代管，浏览器丢失 WebGL 环境时也会自动重建。

`dist/index.mjs` 已把 Three.js r187 和衔接层打包成单个模块，另附一份可以直接玩的港口模板画面（`dist/templates/harbor.mjs`，导出 `harborScene` 和港口游戏定义，详见 `community/template-harbor`）。

**什么时候用**：适合 3D 棋盘、地图或小场景（几何形状搭配图片贴图，镜头由你控制）。要做 2D 改用 `community/engine-phaser`。目前不支持加载 3D 模型文件，需要角色模型的游戏建议改用 2D 图片或贴图平面。

![使用 community/engine-three 绘制的 3D 港口模板画面](media/harbor-3d.webp)

*使用 `community/engine-three` 绘制的 3D 港口模板画面*

## 安装

```sh
hearthroom component add community/engine-three --dir my-game
hearthroom media manifest my-game
```

安装时会自动带上 `community/game-core`。文件放在 `assets/components/community/engine-three@<版本>/`。在素材清单里给 `dist/index.mjs` 起个短键名（例如 `engine/three`），以后升级组件就不必改代码。

## 最小示例

```js
const { THREE, createThreeAdapter } = await import(url('engine/three'));

const scene = {
  async create(ctx) {
    ctx.camera.position.set(0, 8, 8);
    ctx.camera.lookAt(0, 0, 0);
    ctx.scene.add(new THREE.HemisphereLight(0xffffff, 0x335577, 2));
    const map = await ctx.texture('crate');            // 素材清单里的键名
    if (!ctx.active()) return;                         // 加载途中玩家已经离开
    ctx.box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ map }));
    ctx.scene.add(ctx.box);
  },
  pick(ctx, hits) { if (hits.length) ctx.dispatch('open', {}); },
  onEvents(ctx, events) { for (const e of events) if (e.type === 'box:opened') ctx.box.rotation.y += 1; },
};

sdk.stage.open('full');
const adapter = createThreeAdapter({ THREE, sdk, scene });
await adapter.mount(sdk.stage.el(), game);
```

`url(key)` 从卡片的素材清单获取地址，`game` 是 `community/game-core` 的 `createGame` 创建的实例。

## API

### `createThreeAdapter(options)`

创建 Three.js 场景控制器，绑定你的场景定义和游戏环境。

| 参数 | 必填 | 说明 |
|---|---|---|
| `THREE` | 是 | 从 `engine/three` 导入的 Three.js 对象 |
| `sdk` | 是 | 游戏环境提供的 SDK 对象 |
| `scene` | 是 | 你的场景生命周期对象（见下表） |
| `options` | 否 | `options.renderer` 传给 `WebGLRenderer`；`options.fov` 设置镜头视角，默认 `50` |

### `scene` 对象回调

| 函数 | 调用时机 |
|---|---|
| `create(ctx)` | 必填。根据 `ctx.game.state` 搭出 3D 场景 |
| `update(ctx, dt)` | 每一帧执行，`dt` 是距上一帧的秒数（上限 `0.1`） |
| `onEvents(ctx, events)` | 动作执行后收到产生的事件列表 |
| `rebuild(ctx, state)` | 加载、回溯或切换对话还原进度后执行；没写时会清空场景再调用一次 `create` |
| `pick(ctx, hits, event)` | 玩家点击画面后触发，带入点击位置的射线命中结果，通常在这里发出动作 |
| `key(ctx, event)` | 画布获得焦点时按下按键触发 |
| `resize(ctx, width, height)` | 游戏画面尺寸改变时触发（单位为 CSS 像素） |
| `dispose(ctx)` | 收掉之前触发，用来释放你自己创建的资源 |

`ctx` 对象包含 `THREE`、`scene`、`camera`、`renderer`、`game`、`adapter`、`dispatch(name, args)`、`url(key)`、`texture(key)`（同一张图片贴图只加载一次）、`audio(key)`（解码游戏核心预先加载好的音效），以及 `active()`（这次挂载结束后会返回 `false`）。

### 返回对象的成员

| 方法 | 说明 |
|---|---|
| `mount(el, game)` | 在指定容器元素 `el` 里启动 Three.js |
| `unmount()` | 收掉 Three.js 并释放显卡资源 |
| `pause()`、`resume()` | 暂停或恢复渲染循环和音效 |
| `resize()` | 立刻把画布尺寸调整成当前容器大小 |
| `setMuted(on)` | 切换静音状态 |

## 常见问题

**可以在场景里直接改 `game.state` 吗？**
不要直接改，通过 `ctx.dispatch(name, args)` 发出动作。直接改状态会让回放结果跟玩家看到的画面不一致。

**异步加载贴图时，玩家中途离开游戏怎么办？**
任何 `await` 之后都先检查 `if (!ctx.active()) return;`，再把对象加进场景，避免操作到已经收掉的实例。

**手机上的 3D 场景有什么性能上限？**
绘图缓冲上限为 240 万像素、设备像素比上限 2。手机上的场景要保持精简，港口模板控制在 24 次绘制调用、2 万个三角形以内。

**关闭游戏或 WebGL 环境丢失时，资源会自动释放吗？**
会。页面隐藏或 WebGL 环境丢失时会自动暂停，环境回来后自动重建；收到 `stage:close` 和 `dispose` 时会释放几何体、材质、贴图和渲染器。

**用自己的按钮关掉全页游戏时，为什么没有触发清理？**
直接调用 `sdk.stage.close()` 不会发出 `stage:close` 事件。改用 `community/game-barrier` 的关闭按钮，它会一并做好收尾；布局变动时也请调用 `adapter.resize()`。
