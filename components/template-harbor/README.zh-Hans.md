# 港口小游戏模板

一个写好的完整小游戏，可以直接玩，也可以照着改成自己的。玩家在 6×6 的海面开船、捡货箱、回码头卖钱，燃料用完前赚到 10 枚金币就赢；中途可以请 AI 扮演的港务长决定下一段天气。

它只有规则，画面要自己写。它是学习用的模板，不是可以直接上架的作品。

**什么时候用**：第一次做游戏卡，想看规则、随机、事件和 AI 步骤怎么写在一起。已经有自己的规则时不需要。

![港务长的天气预报生效，海面进入暴风状态](media/forecast.webp)

*港务长的天气预报生效，海面进入暴风状态*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/template-harbor --dir my-game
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
hearthroom component add community/template-harbor --dir my-game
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

安装时会一起加上港务长的 AI 设置（`contexts/harbormaster.json`）和 `card.json` 里的 `weather` 工具，不用自己复制。

**3. 新建 `my-game/assets/game/main.mjs`，粘贴这段代码。**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { harbor, SIZE, DOCK, GOAL, crateCells } = await use('template-harbor', 'dist/harbor.mjs');
  const game = createGame(harbor, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = `
    <pre style="font-size:22px;line-height:1.5"></pre>
    <p id="info"></p>
    <button data-dir="n">↑</button> <button data-dir="s">↓</button> <button data-dir="w">←</button> <button data-dir="e">→</button>
    <button id="dock">靠岸卖货</button> <button id="ask">问港务长天气</button>
    <p id="line"></p>`;
  const $ = (q) => root.querySelector(q);

  const draw = () => {
    const { boat, coins, cargo, fuel, weather, over } = game.state;
    const crates = crateCells(game.state).map(([x, y]) => x + ',' + y);
    let map = '';
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        if (x === boat.x && y === boat.y) map += '⛵';
        else if (crates.includes(x + ',' + y)) map += '📦';
        else map += x === DOCK.x && y === DOCK.y ? '⚓' : '🌊';
      }
      map += '\n';
    }
    $('pre').textContent = map;
    $('#info').textContent = `金币 ${coins}/${GOAL}  货物 ${cargo}  燃料 ${fuel}  天气 ${weather}  ${over ?? ''}`;
  };
  game.on('state:change', draw);

  for (const button of root.querySelectorAll('[data-dir]')) {
    button.onclick = () => game.dispatch('move', { dir: button.dataset.dir });
  }
  $('#dock').onclick = () => {
    if (game.dispatch('dock', {}).ok) game.save.checkpoint();
  };
  game.on('weather:changed', (event) => { $('#line').textContent = event.line || event.kind; });
  $('#ask').onclick = async () => {
    $('#ask').disabled = true;
    try {
      await game.turn.run([{ step: 'forecast' }]);
    } catch (err) {
      $('#line').textContent = '港务长没有回答 ' + (err.code ?? '');
    }
    $('#ask').disabled = false;
  };

  if (!(await game.save.restore())) {
    game.save.startNew();
    game.dispatch('start', {});
  }
  draw();
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：一张用图标排成的海面、金币和燃料的数字，以及方向键。用方向键开到货箱上就会捡起来，回到船锚的位置按“靠岸卖货”换金币。按“问港务长天气”后，天气和港务长的话会更新。每一局的货箱位置不同。卖货和问天气时会存档，刷新后会回到那时的进度。预览里的 AI 是模拟的，不花积分。

## API

### `dist/harbor.mjs` 导出

| 名称 | 说明 |
|---|---|
| `harbor` | 传给 `createGame` 的游戏规则 |
| `SIZE`、`DOCK`、`GOAL` | 海面边长 6、码头坐标 `{ x, y }`、过关金币 10 |
| `crateCells(state)` | 货箱位置，`[[x, y], …]` |

### 动作

| 动作 | 谁能用 | 说明 |
|---|---|---|
| `start` | 玩家、系统 | 放上第一批货箱。开新局后要调用一次。 |
| `move` | 玩家 | `{ dir }`，`n`、`s`、`e`、`w`。每格用 1 燃料，暴风时用 2；起雾时最多载两箱。 |
| `dock` | 玩家 | 在码头卖掉货物，并补 4 燃料。天气平静（`calm`）时价格加倍。 |
| `weather` | AI、系统 | `{ kind, line }`，`kind` 是 `calm`、`fog`、`storm`，`line` 是港务长的一句话。 |

AI 步骤叫 `forecast`，用 `game.turn.run([{ step: 'forecast' }])` 执行。

### 事件

`harbor:started`、`boat:moved`、`crate:picked`、`cargo:sold`、`weather:changed`、`harbor:over`（`result` 是 `won` 或 `lost`）。

## 错误处理

动作不合规则时，`game.dispatch` 会返回 `{ ok: false, error }`：

| `error` | 原因 |
|---|---|
| `not started`、`not playing` | 还没调用 `start`，或这一局已经结束。 |
| `already started` | `start` 调用了两次。读到存档时不要再调用。 |
| `off the map` | 开出海面了。 |
| `not at the dock`、`no cargo` | 不在码头，或船上没有货。 |
| `game over` | 这一局已经结束，请开新局。 |

港务长的回答不合格式时，游戏会按金币数换一种天气，不会卡住。整个调用失败时 `game.turn.run` 会抛错，像示例那样用 `try` 捕获。

## 限制与常见问题

**想换成 2D 或 3D 画面？**
再装 `community/engine-phaser` 或 `community/engine-three`。它们的 `dist/templates/harbor.mjs` 有对应的场景 `harborScene`，并已经包含这份规则。

**怎么改成自己的游戏？**
把[规则的源代码](https://github.com/hearthroom/components-community/blob/main/components/template-harbor/src/harbor.mjs)复制成自己的文件再改，记得换掉 `id`。直接改安装进来的文件，更新时会被覆盖。

**问天气会花积分吗？**
在正式的卡片里会，每次调用按实际用量计算。只在玩家按下按钮时才调用。
