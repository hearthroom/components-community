# Three.js 3D 引擎

用 Three.js 在卡片里画 3D 场景。Three.js 已经包在里面，不用另外下载；它帮你处理画布大小、每一帧的更新、点选物体、标签页切到后台时暂停，以及离开时释放资源。

场景里有什么、镜头怎么摆，由你的程序决定。它不能加载 glTF、FBX 这类 3D 模型文件，也没有附带镜头旋转功能。

**什么时候用**：需要立体场景的全页游戏。只要 2D 画面，用 `community/engine-phaser` 比较轻。需要导入 3D 模型或完整的游戏编辑器，用 `community/engine-godot`。

![用 engine-three 做的港口小游戏，有船、货箱和灯塔](media/harbor-3d.webp)

*用 engine-three 做的港口小游戏，有船、货箱和灯塔*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/engine-three --dir my-game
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
hearthroom component add community/engine-three --dir my-game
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

**3. 新建 `my-game/assets/game/main.mjs`，粘贴这段代码。**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { THREE, createThreeAdapter } = await use('engine-three');

  const game = createGame({
    id: 'three-demo',
    saveVersion: 1,
    initial: () => ({ turns: 0 }),
    commands: {
      spin: {
        description: 'Turn the box',
        schema: { type: 'object', additionalProperties: false },
        apply(state) {
          state.turns += 1;
          return [{ type: 'box:spun' }];
        },
      },
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  let box;
  const scene = {
    create(ctx) {
      ctx.scene.background = new THREE.Color('#1b2238');
      ctx.scene.add(new THREE.HemisphereLight('#ffffff', '#445577', 3));
      ctx.camera.position.set(4, 4, 8);
      ctx.camera.lookAt(0, 0, 0);
      box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial({ color: '#ff6b8f' }));
      box.rotation.y = game.state.turns * Math.PI / 4;
      ctx.scene.add(box);
    },
    pick(ctx, hits) {
      if (hits.length && ctx.dispatch('spin', {}).ok) game.save.checkpoint();
    },
    update(ctx, dt) {
      const target = game.state.turns * Math.PI / 4;
      box.rotation.y += (target - box.rotation.y) * Math.min(1, dt * 8);
    },
  };

  sdk.stage.open('full');
  const view = document.createElement('div');
  view.style.height = '100dvh';
  sdk.stage.el().append(view);
  await createThreeAdapter({ THREE, sdk, scene }).mount(view, game);
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。`manifest` 是素材清单，交给 `game-core` 使用。`game-core` 在新建卡时就已经装好。

`create` 放好灯光、镜头和物体；玩家点画面时调用 `pick`；`update` 每一帧调用一次，用来做动画。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：深蓝色背景上有一个粉红色方块。点它一下，它会转 45 度。刷新后，它停在上次的角度。

## API

### `createThreeAdapter({ THREE, sdk, scene, options })`

| 选项 | 说明 |
|---|---|
| `THREE` | 必填，用这个组件导出的那一份。 |
| `scene` | 必填，你的场景，见下表。 |
| `sdk` | 给了之后，玩家关闭画面时会自动收掉场景。 |
| `options.fov` | 镜头视角，默认 50 度。 |
| `options.renderer` | 传给 Three.js 渲染器的设置，例如 `{ alpha: true }`。 |
| `returnEntry` | 传 `false` 就不显示玩家关掉画面后的“回到游戏”按钮，默认 `true`。 |

`scene` 只有 `create` 必填：

| 函数 | 什么时候调用 |
|---|---|
| `create(ctx)` | 开始时，创建场景。可以是 `async`。 |
| `update(ctx, dt)` | 每一帧，`dt` 是距离上一帧的秒数，最多 0.1。 |
| `pick(ctx, hits, event)` | 玩家按下画面。`hits` 是点击结果，由近到远，物体在 `hits[0].object`；点到空白是空数组。 |
| `onEvents(ctx, events)` | 游戏状态改变，收到这次的事件。 |
| `resize(ctx, width, height)` | 画面大小改变，开始时也会调用一次。 |
| `key(ctx, event)` | 画布有焦点时按下键盘。 |
| `rebuild(ctx, state)` | 读档或渲染中断后恢复。不写的话，会清空场景再调用一次 `create`。 |
| `dispose(ctx)` | 结束时，释放你自己创建的东西。 |

`ctx` 里有：

| 成员 | 说明 |
|---|---|
| `scene`、`camera`、`renderer`、`THREE` | Three.js 的场景、镜头、渲染器。 |
| `game`、`dispatch(name, args)` | 游戏，以及发送玩家的操作。 |
| `await texture(key)` | 加载图片当贴图，`key` 是素材清单里的名称。 |
| `await audio(key)`、`listener` | 加载音效。播放用 `new THREE.Audio(ctx.listener).setBuffer(buffer).play()`。 |
| `url(key)`、`active()` | 素材网址、这个场景还在不在。 |

返回的对象：

| 成员 | 说明 |
|---|---|
| `await mount(element, game)` | 开始。元素要有高度。 |
| `unmount()` | 结束并释放资源，之后可以再 `mount`。 |
| `pause()`、`resume()` | 暂停、继续画面更新，不会停掉声音。 |
| `setMuted(on)`、`muted` | 静音。 |
| `resize()`、`renderer` | 立刻重新量大小、当前的渲染器。 |

另外附了一个港口场景模板，文件是 `dist/templates/harbor.mjs`，用 `use('engine-three', 'dist/templates/harbor.mjs')` 加载，导出 `harborScene`。

## 错误处理

| 消息或情况 | 原因与处理 |
|---|---|
| `createThreeAdapter: THREE is required` | 没有传 `THREE`。 |
| `createThreeAdapter: scene.create is required` | 场景没有 `create`。 |
| `Error creating WebGL context` | 玩家的设备不能显示 3D。捕获 `mount` 的错误，改为显示文字说明。 |
| `Scene closed` | 图片或音效还没加载完，玩家就离开了。捕获它，不用处理。 |
| 图片加载失败 | `ctx.texture()` 会抛错，没捕获的话整个场景都打不开。用 `try` 接住，改用单一颜色。 |
| 全黑 | 没有灯光，或镜头还在原点。加一盏灯，并设置 `ctx.camera.position`。 |

`ctx.dispatch()` 不抛错，操作不能用时返回 `{ ok: false, error }`。

**更新旧卡时出现 `conflicting sources for game-core`**：`hearthroom` 0.13.42 以前的版本才会这样，升级 `hearthroom` 后再运行一次就好。在这之前卡片没有被改动，照常能用。

```sh
hearthroom upgrade
hearthroom component update community/engine-three --dir my-game
```

## 限制与常见问题

**可以加载 3D 模型文件吗？**
不行，只有图片和音效的加载功能。用 `THREE` 内置的形状组合，或改用 Godot。

**看不见的物体为什么也会被点到？**
Three.js 会把隐藏的物体也算进去。在 `pick` 里先检查 `hit.object.visible`。

**哪些东西会自动释放？**
还在场景里的形状、材质和贴图，以及 `ctx.texture()` 加载的图。已经从场景拿掉的物体、背景贴图和正在播的声音，要在 `dispose` 自己处理。

**手机会不会太吃力？**
分辨率最高 2 倍，画面总共不超过 240 万像素，会自动调低。画面没有变化时也会一直重画，所以物体不要太多。

**可以不用 `game-core` 吗？**
可以。传一个有 `on` 函数的对象就能开始：`mount(element, { on: () => () => {} })`。要用 `ctx.texture`、`ctx.audio`、`ctx.url` 或 `ctx.dispatch`，还要提供 `assets` 和 `dispatch`。

**玩家关掉画面后，怎么再回来？**
组件会在输入区上方显示“回到游戏”按钮。按下后重新打开舞台，并按现在的状态重画场景，进度不会少。切换对话后，引擎的按钮会消失。使用 `community/game-barrier` 时，入口由它管理，切换对话后也只保留它的按钮。卡片有自己的入口，或会在舞台关闭时自己调用 `adapter.unmount()`，请传 `returnEntry: false`。按“回到游戏”只会重新挂上场景，`await adapter.mount()` 后面的代码不会再跑一次。每次进游戏都要做的事，请放进 `scene.create`。

**从 1.0 升级要改什么？**
卡片已有自己的入口时，升级请加上 `returnEntry: false`，否则玩家会看到两个。其他卡不用改。
