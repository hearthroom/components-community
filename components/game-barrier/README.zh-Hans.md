# 全页返回键与错误提示

全页游戏会盖住整个对话页，连网站的返回键也看不到。这个组件补上玩家需要的几样东西：回到对话的按钮、关掉之后“回到游戏”的入口、AI 没完成时的说明，以及找不到存档时的选择。五种语言都已内置，配色跟着对话页。

它不处理游戏规则，也不显示 AI 思考中的进度。

**什么时候用**：会展开成全页的游戏卡。只在消息里显示小卡片、不展开全页的卡片不需要。

![关掉全页游戏后，输入框上方的“回到游戏”入口](media/back-to-game.webp)

*关掉全页游戏后，输入框上方的“回到游戏”入口*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/game-barrier --dir my-game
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
hearthroom component add community/game-barrier --dir my-game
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
export async function start({ sdk, manifest, url, use }) {
  const { createGame } = await use('game-core');
  const { createBarrier } = await use('game-barrier');
  const { default: definition } = await import(url('game/definition.mjs'));
  const game = createGame(definition, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const stage = sdk.stage.el();
  const root = document.createElement('div');
  root.style.cssText = 'position:relative;height:100dvh;padding:12px';
  stage.replaceChildren(root);

  const view = document.createElement('div');
  view.innerHTML = '<p></p><button style="min-height:44px">收集</button>';
  const [count, button] = view.children;
  const draw = () => {
    count.textContent = game.state.count + ' / 5';
    button.disabled = game.state.count === 5;
  };
  button.onclick = () => {
    if (game.dispatch('collect', {}).ok) game.save.checkpoint();
  };
  game.on('state:change', draw);

  const barrier = createBarrier({
    sdk,
    game,
    root,
    mount: () => { root.append(view); draw(); },
    unmount: () => view.remove(),
    onNewGame: () => game.save.startNew(undefined, { replace: true }),
  });
  root.append(barrier.closeButton());

  if (!(await game.save.restore())) game.save.startNew();
  await barrier.whenPlayable();
  root.append(view);
  draw();
  barrier.mounted();
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：左上角有返回键，下面是“0 / 5”和“收集”。按返回键会回到对话，输入框上方出现“回到游戏”，按下去接着玩。

## API

### `createBarrier(options)`

| 选项 | 必填 | 说明 |
|---|---|---|
| `sdk`、`game` | 是 | 平台接口，以及 `game-core` 创建的游戏。 |
| `root` | 是 | 游戏画面的外层元素，说明画面会盖在它上面。要设 `position: relative` 或 `absolute`。 |
| `mount()`、`unmount()` | 是 | 放上、收起游戏画面。玩家从“回到游戏”回来时会再调用 `mount()`。 |
| `onNewGame()` | 否 | 开新局。传了它，找不到存档时才会出现“从对话记录还原”和“开新的一局”。开不成时返回 `false`。 |
| `onRetry()` | 否 | 普通对话的 AI 回复确定没有发送时，多一个“再试一次”。 |
| `needs` | 否 | 游戏一定要有的功能，默认 `['contexts']`。只用普通对话、不另外调用 AI 的卡片传 `[]`。 |
| `canRestore()` | 否 | 返回 `false` 时，暂时不显示还原的选项。 |
| `onStripChange(height)` | 否 | 上方的还原提示条出现或消失时调用，`height` 是它的高度。 |
| `text` | 否 | 覆盖 `BARRIER_TEXT` 里的文字。 |
| `errorPrefix` | 否 | 错误代码的开头，默认 `HR`。 |

### 返回的对象

| 成员 | 说明 |
|---|---|
| `closeButton({ className, onClose })` | 回到对话的按钮。按下后先执行 `onClose`，再收起游戏。 |
| `await whenPlayable()` | 等到可以玩才继续。不能玩时停在这里并显示说明。 |
| `mounted()` | 告诉组件游戏画面已经放上去了。 |
| `offerRestore()`、`offerHistoryRestore()` | 主动打开还原窗口、显示上方的还原提示条。 |
| `blocked`、`restoreOffered` | 现在有没有说明盖住游戏、有没有在问要不要还原。 |

顺序很重要：`createBarrier` 要在 `game.save.restore()` 之前调用，刷新后还没完成的那一步才接得上。

## 错误处理

组件会帮你处理这些情况，不用自己做画面：

| 情况 | 玩家看到什么 |
|---|---|
| 这张卡或这段对话不能调用 AI | 整页说明和回到对话的按钮。`whenPlayable()` 会一直等。 |
| 普通对话里的 AI 回复失败或结果不确定 | 说明有没有扣积分，以及“回到游戏”。确定没有发送而且有传 `onRetry` 时，多一个“再试一次”。 |
| 找不到这段对话的存档 | “从对话记录还原”和“开新的一局”。`game-core` 1.9.12 以上会先确认接得回来，才显示还原。要传 `onNewGame` 才有。 |
| 对话记录里可能有旧进度 | 上方一条提示，不会打断游戏。 |

每个说明都带一个短代码，例如 `HR-NO-CREDITS`，玩家反馈问题时可以附上。

这两种情况要你自己处理：

- `game.locked` 有值时，用文字请玩家刷新页面。
- 游戏步骤调用 AI 失败（`game.turn.run` 的结果不是 `applied`）不会跳出说明。请在画面上显示，或搭配 `community/game-turn-ux`。

## 限制与常见问题

**说明画面的位置不对，或没有盖满？**
检查 `root` 有没有设 `position: relative` 或 `absolute`，高度是不是整个游戏画面。

**关掉游戏后，没有出现“回到游戏”？**
用了 `sdk.stage.close()` 关闭。请改用 `closeButton()`，它会收好画面并放上入口。

**还原提示条挡住游戏上方的标题？**
在 `root` 设置 CSS 变量 `--hr-game-strip-top`，值是标题的高度。

**为什么没有出现“从对话记录还原”？**
这段对话的记录推算不出完整进度。所有 AI 步骤都设了 `replay: 'none'` 的游戏（例如用 `community/multi-context-table`）不会出现。

**传了 `onNewGame`，还要自己做“没有存档”的画面吗？**
不用。也不要在后台自动还原，否则会和组件的选择冲突。
