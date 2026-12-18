# Phaser 2D 游戏引擎

这个组件（`community/engine-phaser`）让你用 Phaser（一套常见的 2D 网页游戏引擎）画全页游戏画面。分数、规则和存档交给 `community/game-core`，Phaser 只负责把状态画出来、把玩家点击转成动作。画面缩放、切到后台暂停、手机首次点击解锁音效和离开时清理，都由这个组件代管。

组件内置 Phaser 4.3.0 本体、衔接层，以及一份可以直接玩的港口模板画面（`dist/templates/harbor.mjs`，导出 `harborScene` 和港口游戏定义，详见 `community/template-harbor`）。

**什么时候用**：适合做 2D 游戏，例如图片角色、格子地图、简单物理或补间动画。要做 3D 改用 `community/engine-three`；如果整张卡只有按钮、文字、卡牌这类普通网页元素，两个引擎都不需要，直接用 HTML 写就好。

![使用 community/engine-phaser 绘制的 2D 港口模板画面](media/harbor-2d.webp)

*使用 `community/engine-phaser` 绘制的 2D 港口模板画面*

## 安装

```sh
hearthroom component add community/engine-phaser --dir my-game
hearthroom media manifest my-game
```

安装时会自动带上 `community/game-core`。文件会放在 `assets/components/community/engine-phaser@<版本>/`。素材清单默认用路径当键名，建议给两个主文件起短键名，例如把 `dist/phaser.esm.min.js` 叫 `engine/phaser`、`dist/index.mjs` 叫 `engine/adapter`，以后升级组件就不必改代码。

## 最小示例

```js
const Phaser = (await import(url('engine/phaser'))).default;
const { createPhaserAdapter } = await import(url('engine/adapter'));

const scene = {
  preload(ctx) { ctx.load('boat'); },              // 素材清单里的键名
  create(ctx) {
    const { boat } = ctx.game.state;
    ctx.sprite = ctx.scene.add.image(boat.x * 64, boat.y * 64, 'boat');
    ctx.scene.input.on('pointerdown', (p) => ctx.dispatch('move', { x: p.x, y: p.y }));
  },
  onEvents(ctx, events) {
    for (const e of events) if (e.type === 'boat:moved') ctx.sprite.setPosition(e.x * 64, e.y * 64);
  },
};

sdk.stage.open('full');
const adapter = createPhaserAdapter({ Phaser, sdk, scene });
await adapter.mount(sdk.stage.el(), game);
```

`url(key)` 从卡片的素材清单获取地址，`game` 是 `community/game-core` 的 `createGame` 创建的实例。

## API

### `createPhaserAdapter(options)`

创建 Phaser 画面控制器，绑定你的场景定义和游戏环境。

| 参数 | 必填 | 说明 |
|---|---|---|
| `Phaser` | 是 | 从 `engine/phaser` 导入的 Phaser 4 对象 |
| `sdk` | 是 | 游戏环境提供的 SDK 对象 |
| `scene` | 是 | 你的场景生命周期对象（见下表） |
| `config` | 否 | 合并进 Phaser 游戏配置的选项，例如 `backgroundColor`、`scale.min`、`scale.max`；缩放模式固定随容器调整，图片一律以 CORS 加载 |

### `scene` 对象回调

| 函数 | 调用时机 |
|---|---|
| `create(ctx)` | 必填。根据 `ctx.game.state` 创建画面对象 |
| `preload(ctx)` | `create` 之前执行，用 `ctx.load(key)` 排入素材 |
| `update(ctx, time, delta)` | 没暂停时每一帧执行 |
| `onEvents(ctx, events)` | 动作执行后收到产生的事件列表 |
| `rebuild(ctx, state)` | 加载、回溯或切换对话还原进度后执行；没写时会清空场景再调用一次 `create` |
| `snapshotTransient(ctx)`、`restoreTransient(ctx, data)` | 重新挂载时保留不属于游戏状态的临时效果 |

`ctx` 对象包含 `scene`（Phaser 场景）、`Phaser`、`game`、`adapter`、`dispatch(name, args)`（发出玩家动作）、`url(key)`，以及 `load(key, kind?)`（加载素材清单里的图片、音效或 JSON）。

### 返回对象的成员

| 方法 | 说明 |
|---|---|
| `mount(el, game)` | 在指定容器元素 `el` 里启动 Phaser |
| `unmount()` | 收掉 Phaser 并清理资源 |
| `pause()`、`resume()` | 暂停或恢复游戏循环和音效 |
| `resize()` | 立刻把画布尺寸调整成当前容器大小 |
| `setMuted(on)` | 切换静音状态 |

## 常见问题

**可以在场景里直接改 `game.state` 吗？**
不要直接改，通过 `ctx.dispatch(name, args)` 发出动作。直接改状态会让回放结果跟玩家看到的画面不一致。

**布局变动时，要怎么调整画布大小？**
在开放新一回合输入前调用 `adapter.resize()`，不要自己调用 Phaser 的 `scale.refresh()`。

**切到后台暂停、手机解锁音效和离开清理要自己写吗？**
不用。页面隐藏时会自动暂停，玩家第一次点击时自动解锁音效，收到 `stage:close` 和 `dispose` 时会自动收掉。

**用自己的按钮关掉全页游戏时，为什么画面没有自动收掉？**
直接调用 `sdk.stage.close()` 不会发出 `stage:close` 事件。改用 `community/game-barrier` 的关闭按钮，它会一并做好收尾。

**为什么脚本和图片都要通过素材清单加载？**
从素材清单加载，同一张游戏卡不管放在站内素材库还是 GitHub 托管都能正常跑。
