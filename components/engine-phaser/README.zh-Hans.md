# Phaser 2D 引擎

用 Phaser 4 做全页 2D 游戏画面。它把 Phaser 接到游戏规则上：你根据状态画出图案，玩家的点击变成动作。缩放、切到后台时暂停、手机第一次点击才能出声、离开时清理，这些都已经处理好。Phaser 本体也包含在内，不用另外下载。

分数、规则和存档由 `game-core` 负责，这个组件只画画面。

**什么时候用**：有角色移动、碰撞、动画的 2D 游戏。只有文字和按钮的游戏用普通网页元素就好，3D 请用 `community/engine-three`。

![用 engine-phaser 画的港口小游戏](media/harbor-2d.webp)

*用 engine-phaser 画的港口小游戏*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/engine-phaser --dir my-game
hearthroom media manifest my-game
```

接着设置三个文件。每张卡片只要做一次，之后再装别的组件不用重做。

1. `rules.json`：没有这个文件，就用最小示例里的整份内容；已经有的话，把 `game-launch` 那条加进 `rules`，并把 `pageMode` 设为 `sandbox`。原来是 `classic` 的话，改完要再看一遍原有的样式。
2. `welcome.md`：加一行 `⟦hearthroom-game-launch⟧`，玩家看不到它。有备选开场白时，每一条都要加。
3. `assets/game/main.mjs`：放你的代码，写法照最小示例。示例里还有 `contexts/` 的文件或 `card.json` 的工具时，也要一起放进来。

三个文件放好后，更新素材清单再打开预览。之后 `assets/` 里的文件有增减或修改，也要重做这一步：

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

出现 `Cannot read properties of undefined (reading 'url')`，就是素材清单还没更新。开场白露出 `⟦hearthroom-game-launch⟧` 时，先看 `rules.json` 有没有 `game-launch` 那条，再更新素材清单。检查现有的卡片用 `hearthroom card check`；`game check` 只适用于 `game init` 建的卡。

还没有 `hearthroom` 命令的话，见[安装说明](https://cli.hearthroom.club/zh-Hans/)。

## 最小示例

照下面四步，从空文件夹做到在本机预览里跑起来，过程不花积分。

**1. 新建一张卡，并安装组件。**

```sh
hearthroom game init my-game --engine dom --language zh-Hans
hearthroom component add community/engine-phaser --dir my-game
```

**2. 把 `my-game/rules.json` 整份换成下面的内容。** 这条规则负责启动你的程序，只要设置一次。

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "Launch game",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

新卡已经自带 `game-core`，不用另外安装。

**3. 新建 `my-game/assets/game/main.mjs`，粘贴这段代码。**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createPhaserAdapter } = await use('engine-phaser');
  const { default: Phaser } = await use('engine-phaser', 'dist/phaser.esm.min.js');

  const game = createGame({
    id: 'coin-demo',
    saveVersion: 1,
    initial: () => ({ coins: 0 }),
    commands: {
      collect: {
        description: 'Collect one coin',
        schema: { type: 'object', additionalProperties: false },
        apply(state) {
          state.coins += 1;
          return [{ type: 'coin:collected' }];
        },
      },
    },
  }, sdk, { assetManifest: manifest });

  const scene = {
    create(ctx) {
      const { width, height } = ctx.scene.scale;
      ctx.label = ctx.scene.add.text(20, 20, '', { fontSize: '24px', color: '#ffffff' });
      ctx.coin = ctx.scene.add.circle(width / 2, height / 2, 48, 0xf2c14e).setInteractive();
      ctx.coin.on('pointerdown', () => ctx.dispatch('collect', {}));
      ctx.label.setText('金币 ' + ctx.game.state.coins);
    },
    onEvents(ctx) {
      ctx.game.save.checkpoint();
      ctx.label.setText('金币 ' + ctx.game.state.coins);
      ctx.scene.tweens.add({ targets: ctx.coin, scale: 1.2, duration: 90, yoyo: true });
    },
  };

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div style="position:relative;height:100dvh"></div>';

  if (!(await game.save.restore())) game.save.startNew();
  const adapter = createPhaserAdapter({ Phaser, sdk, scene, config: { backgroundColor: '#1b2440' } });
  await adapter.mount(root.firstChild, game);
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。第二个参数指定组件里的其他文件，Phaser 本体在 `dist/phaser.esm.min.js`。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：深蓝色画面中央一枚金币，左上角“金币 0”。每点一次金币，数字加一，金币弹一下，并存档一次。刷新后数字还在。

## API

### `createPhaserAdapter(options)`

| 选项 | 必填 | 说明 |
|---|---|---|
| `Phaser` | 是 | 从 `dist/phaser.esm.min.js` 加载的 Phaser。 |
| `sdk` | 是 | 平台接口。 |
| `scene` | 是 | 你的场景，见下表。 |
| `config` | 否 | 加进 Phaser 设置的选项，例如 `backgroundColor`。缩放方式固定跟着容器。 |
| `returnEntry` | 否 | 传 `false` 就不显示玩家关掉画面后的“回到游戏”按钮，默认 `true`。 |

### 场景

| 函数 | 什么时候执行 |
|---|---|
| `create(ctx)` | 必填。根据 `ctx.game.state` 画出东西。 |
| `preload(ctx)` | 在 `create` 之前，用 `ctx.load(key)` 加载素材。 |
| `onEvents(ctx, events)` | 动作完成后，收到它生成的事件。 |
| `update(ctx, time, delta)` | 每一帧，暂停时不执行。 |
| `rebuild(ctx, state)` | 读档或回溯之后。没写就清空场景，重新执行 `create`。 |
| `snapshotTransient(ctx)`、`restoreTransient(ctx, data)` | 保留不属于游戏状态的效果。不会自动执行：收起前调用 `adapter.snapshotTransient()` 获取数据，再打开后用 `adapter.restoreTransient(data)` 放回。 |

`ctx` 里有 `scene`（Phaser 场景）、`Phaser`、`game`、`adapter`、`dispatch(name, args)`、`url(key)`、`load(key, kind?)`。

### 返回的对象

| 成员 | 说明 |
|---|---|
| `await mount(element, game)`、`unmount()` | 在元素里开始、收掉。元素要有高度。 |
| `pause()`、`resume()` | 暂停、继续。 |
| `resize()` | 立刻配合容器的大小。 |
| `setMuted(on)` | 静音。 |

## 错误处理

| 消息 | 原因与处理 |
|---|---|
| `createPhaserAdapter: Phaser is required` | 没传 `Phaser`，或加载的不是 `dist/phaser.esm.min.js`。要用它的 `default`。 |
| `createPhaserAdapter: scene.create is required` | 场景没有 `create` 函数。 |
| `engine-phaser: unsupported asset kind …` | `ctx.load` 只支持 `image`、`audio`、`json`。其他文件用 `ctx.url(key)` 获取网址自己加载。 |

图片或音效加载失败不会让游戏停下，场景的 `onEvents` 会收到 `asset:error` 事件。

**更新旧卡时出现 `conflicting sources for game-core`**：`hearthroom` 0.13.42 以前的版本才会这样，升级 `hearthroom` 后再运行一次就好。在这之前卡片没有被改动，照常能用。

```sh
hearthroom upgrade
hearthroom component update community/engine-phaser --dir my-game
```

## 限制与常见问题

**画面一片空白？**
放画面的元素没有高度。示例用 `height:100dvh` 撑满整页。

**可以在场景里直接改 `game.state` 吗？**
不行，用 `ctx.dispatch` 发送动作。直接改的内容不会存档，也不会通知画面。

**图片放哪里？**
放在 `assets/` 底下，执行 `hearthroom media manifest my-game`，再用素材清单里的名称调用 `ctx.load`。

**自己的关闭按钮按了，游戏还在后台运行？**
`sdk.stage.close()` 不会通知组件。请用 `community/game-barrier` 的 `closeButton()`。

**玩家关掉画面后，怎么再回来？**
组件会在输入区上方显示“回到游戏”按钮。按下后重新打开舞台，并按现在的状态重画场景，进度不会少。切换对话后，引擎的按钮会消失。使用 `community/game-barrier` 时，入口由它管理，切换对话后也只保留它的按钮。卡片有自己的入口，或会在舞台关闭时自己调用 `adapter.unmount()`，请传 `returnEntry: false`。按“回到游戏”只会重新挂上场景，`await adapter.mount()` 后面的代码不会再跑一次。每次进游戏都要做的事，请放进 `scene.create`。

**从 1.0 升级要改什么？**
卡片已有自己的入口时，升级请加上 `returnEntry: false`，否则玩家会看到两个。其他卡不用改。
