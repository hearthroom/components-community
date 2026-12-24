# 标题与结算画面

小游戏都会用到的四种画面：标题、暂停、结算和加载。按钮、难度选择、玩法说明、导出导入存档码、复制战绩都已经做好。

它只负责画面。游戏怎么玩、怎么计分、什么时候暂停，由你的程序决定。

**什么时候用**：有开局和结局的全页游戏。要在游戏中显示顶栏，搭配 `community/game-hud-kit`。纯聊天的卡片不需要它。

![用 game-flow-shell 显示的游戏标题画面，有难度、玩法与开始按钮](media/cover.webp)

*用 game-flow-shell 显示的游戏标题画面，有难度、玩法与开始按钮*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/game-flow-shell --dir my-game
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
hearthroom component add community/game-flow-shell --dir my-game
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
  const { createFlowShell } = await use('game-flow-shell');

  sdk.stage.open('full');
  const root = document.createElement('div');
  root.style.height = '100dvh';
  sdk.stage.el().append(root);
  root.innerHTML = '<p></p><button data-act="pause" style="min-height:44px">暂停</button> <button data-act="end" style="min-height:44px">结束这局</button>';
  const score = root.querySelector('p');

  let points = 0;
  const play = () => {
    points = Math.ceil(Math.random() * 100);
    score.textContent = `分数 ${points}`;
  };

  const shell = createFlowShell({
    container: root,
    sdk,
    title: '灯塔守卫战',
    subtitle: '守到天亮',
    rules: ['每回合可以行动两次。'],
    onStart: play,
    onRestart: play,
  });

  root.querySelector('[data-act=pause]').onclick = () => shell.openPause();
  root.querySelector('[data-act=end]').onclick = () => shell.showResult({
    outcome: 'victory',
    stats: [{ label: '分数', value: points }],
  });
  shell.showTitle();
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：标题画面。按“开始游戏”会出现一个分数，按“暂停”打开暂停菜单，按“结束这局”显示结算，可以再玩一次。

## API

### `createFlowShell(options)`

| 选项 | 默认 | 说明 |
|---|---|---|
| `container` | 必填 | 画面会盖满这个元素，它要有高度。 |
| `onStart({ mode, difficulty })` | 必填 | 玩家按开始。`mode` 是 `'new'` 或 `'continue'`。完成后画面自动关闭。 |
| `onRestart()` | 必填 | 玩家按重新开始或再玩一次。 |
| `title`、`subtitle` | 空白 | 游戏名称与副标题。 |
| `rules` | `[]` | 玩法说明，最多显示三条。 |
| `difficulties`、`defaultDifficulty` | 无、第一个 | 难度：`[{ id, label }]`。 |
| `game` | 无 | `game-core` 的游戏。给了才有“继续游戏”和存档码。 |
| `sdk`、`locale`、`copy` | 玩家的语言 | 界面语言与文字。`sdk` 和 `locale` 都没给时是英文。 |
| `canContinue` | 看有没有存档 | 自己决定要不要显示“继续游戏”。 |
| `autoRestore` | `true` | 按“继续游戏”时先读取存档。 |
| `confirmRestart` | `true` | 重新开始前先问一次。 |
| `showSaveTransfer`、`showBackToTitle` | `true` | 要不要有存档码、回到标题。 |
| `onPauseChange(paused)` | 无 | 暂停菜单打开或关闭。 |
| `onOpenSettings()` | 无 | 给了才会有设置按钮。 |
| `onSaveImport()` | 无 | 导入存档码之后。 |

| 成员 | 说明 |
|---|---|
| `showTitle()` | 显示标题。 |
| `openPause()`、`closePause()` | 打开、关闭暂停菜单。 |
| `showResult({ outcome, headline, grade, stats, summary, shareText })` | 显示结算。`outcome` 必填：`'victory'`、`'defeat'`、`'complete'`。`stats` 是 `[{ label, value }]`，有 `shareText` 才有复制按钮。 |
| `showLoading({ tip, progress })` | 显示加载，`progress` 是 0 到 100，`null` 表示不知道进度。 |
| `await loadAssetGroup(group, options?)` | 加载一组素材并显示进度。选项有 `tips`、`tipIntervalMs`、`loader(report)`、`onLoaded()`、`waitForRetry`。 |
| `hideAll()` | 关掉画面。 |
| `setGame(game)`、`setLocale(locale)` | 换游戏、换语言。 |
| `screen`、`paused`、`difficulty` | 当前是哪个画面、有没有暂停、选了哪个难度。 |
| `destroy()` | 移除。 |

另外导出小工具 `normalizeProgress`、`sanitizeOutcome`、`hasAvailableSave`、`formatResultStats`、`copyPlainText`、`flowLocale`，以及 `FLOW_TEXT`、`OUTCOMES`、`FLOW_CSS_VARS`（可以改的颜色变量）。

## 错误处理

| 消息或情况 | 原因与处理 |
|---|---|
| `createFlowShell requires a container element` | 容器不存在，先确认它已经在页面上。 |
| `createFlowShell requires an onStart callback`、`… onRestart callback` | 少了必填的函数。 |
| `showResult outcome must be one of victory, defeat, complete` | `outcome` 写错。 |
| `loadAssetGroup` 失败 | 画面会有“重新加载”，但你的 `await` 会立刻抛错。加上 `waitForRetry: true`，就会等玩家重试成功再往下走。 |
| `onStart`、`onRestart` 抛错 | 不会往外抛，画面显示“这项操作没有完成，请再试一次。” |

存档码不对、找不到存档时，画面会直接告诉玩家。

## 限制与常见问题

**暂停菜单打开了，游戏还在跑？**
在 `onPauseChange` 里停下你的游戏。标题和结算打开时不会调用它，请一并检查 `shell.screen !== 'none'`。

**按 Esc 可以打开暂停吗？**
Esc 只会关掉暂停菜单。要用按键打开，请自己监听并调用 `openPause()`。

**在 `onStart` 里加载素材，画面没有关掉？**
显示过加载画面后就不会自动关闭，加载完请调用 `hideAll()`。

**画面没有出现？**
容器没有高度，或直接用了 `sdk.stage.el()`。在它里面多放一层元素并设置高度，像示例那样。
