# AI 等待画面

等 AI 回复时，在你指定的位置显示等待面板：当前在做什么、等了几秒、轮流出现的短句，以及可以点着玩的小按钮。回复失败时，换成平台提供的重试、换模型等按钮。

它不会发送消息，也不会自动重试。短句和小按钮的内容由你提供。

**什么时候用**：会让玩家等 AI 回复的全页卡片。用 `official/game-core` 跑 AI 回合、只需要一行状态时，用 `community/game-turn-ux`。普通聊天页平台已经有等待提示，不需要它。

![用 wait-stage 显示的等待画面，有秒数、短句与小按钮](media/cover.webp)

*用 wait-stage 显示的等待画面，有秒数、短句与小按钮*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/wait-stage --dir my-game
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
hearthroom component add community/wait-stage --dir my-game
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
export async function start({ sdk, use }) {
  const { createWaitStage } = await use('wait-stage');
  const waitStage = createWaitStage({
    sdk,
    banters: ['炉火劈啪作响。', '远处传来钟声。'],
    interactions: [{ id: 'tea', label: '倒一杯茶', reply: '茶香慢慢散开。' }],
  });

  sdk.stage.open('content');
  const root = sdk.stage.el();
  waitStage.mount(root);

  const button = document.createElement('button');
  button.textContent = '模拟等待 8 秒';
  button.style.minHeight = '44px';
  button.onclick = () => {
    waitStage.start('thinking');
    setTimeout(() => waitStage.stop(), 8000);
  };
  root.append(button);
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。正式使用时，传了 `sdk` 就会在 AI 开始回复时自动出现、结束时收起，不用自己调用 `start()` 和 `stop()`。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：一个按钮。按下去，上方出现“AI 正在思考”，三秒后开始显示秒数，按“倒一杯茶”会出现一句回应，八秒后收起。

## API

### `createWaitStage(options)`

所有选项都可以不填。

| 选项 | 默认 | 说明 |
|---|---|---|
| `sdk` | 无 | 用来得知 AI 什么时候开始和结束。`sdk` 和 `game` 都没给时，只能手动 `start()`、`stop()`。 |
| `game` | 无 | `game-core` 的游戏，跟着它的 AI 回合显示。 |
| `recovery` | `'auto'` | 失败时要不要显示平台的按钮。`'auto'`：有传 `game` 时不显示。 |
| `banters` | `[]` | 轮流显示的短句。也可以按阶段分开：`{ default, preparing, summarizing, thinking, writing }`，该阶段有写就只用那一组。 |
| `interactions` | `[]` | 小按钮：`{ id, label, reply, onTap }`。`reply` 是点了之后的回应，可以是文字或函数。 |
| `elapsedThresholdSec` | `3` | 等几秒后才显示秒数。 |
| `rotateMs` | `3800` | 短句多久换一次。 |
| `locale`、`copy` | 玩家的语言 | 界面语言与文字。 |
| `onStateChange(state)`、`onInteraction(item, ctx)` | 无 | 状态改变、玩家点了小按钮。 |

| 成员 | 说明 |
|---|---|
| `mount(container, { mode, renderSlot })` | 画出等待面板，返回移除用的函数。`mode` 是 `'card'`（竖排）、`'bar'`（横排）或 `'overlay'`（竖排加阴影）。`renderSlot(element, state)` 让你放自己的内容，等待时每秒调用一次。 |
| `start(phase, options?)`、`stop()` | 手动显示与收起。阶段有 `preparing`、`summarizing`、`thinking`、`writing`。 |
| `setPhase(phase)`、`setPreview(text, ms)` | 换阶段、短暂显示一句话。 |
| `setOutcome(outcome)`、`dismissOutcome()` | 显示或收起失败画面。 |
| `nextBanter()`、`triggerInteraction(id)` | 换下一句、触发小按钮。 |
| `await act(action)` | 执行失败画面上的动作，要在玩家点击时调用。 |
| `getState()`、`dispose()` | 当前状态、停用。 |

`createWaitStageCore(options)` 是没有画面的版本。

## 错误处理

`act()` 不抛错，失败时返回 `{ ok: false, code }`。平台返回的失败也会显示在画面上，`RECOVERY_DISABLED` 和 `INVALID_ARGS` 只会返回：

| `code` | 原因与处理 |
|---|---|
| `BUSY` | 上一个动作还没完成。 |
| `NOT_SUPPORTED` | 平台没有提供这个动作。 |
| `RATE_LIMITED` | 按太多次，稍等再试。 |
| `RECOVERY_DISABLED` | 传了 `game` 或关掉了 `recovery`。需要平台按钮就设 `recovery: true`。 |
| `INVALID_ARGS` | 没有指定动作，或组件已经停用。 |

`mount()` 传入不存在的元素会抛出 `TypeError`。`renderSlot`、`onTap` 里的错误会直接往外抛。

## 限制与常见问题

**挂载后为什么什么都看不到？**
没有在等的时候是隐藏的，AI 开始回复才会出现。

**等待面板一直不收起来？**
手动 `start()` 之后要自己 `stop()`。发送消息时用 `try { … } finally { waitStage.stop() }`，被拦下来时也会收起。失败画面要用 `dismissOutcome()` 收。

**`'overlay'` 为什么没有盖住画面？**
它只多了阴影和层级。要盖住整页，请让外层容器用 `position: fixed`。

**`renderSlot` 的内容越叠越多？**
它每秒调用一次，请覆盖原有内容，不要一直新增元素。

**离开时要做什么？**
调用 `mount` 返回的函数，再调用 `dispose()`。
