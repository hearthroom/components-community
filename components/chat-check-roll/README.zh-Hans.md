# 掷骰检定

一张掷骰卡片。玩家按下按钮，程序根据角色能力和难度决定成功或失败，再把结果发到对话里，请 AI 按这个结果往下写。结果由程序算，AI 改不了。

支持 d20、2d6、d100 三种规则，也可以和对手比大小，或查你自己的表格。难度默认不让玩家和 AI 看到。

**什么时候用**：跑团、冒险卡里，成败要靠能力和运气决定的时候。只要一个随机数字，用 `community/game-rng-kit` 就够。

![撬锁检定掷出成功的卡片](media/cover.webp)

*撬锁检定掷出成功的卡片*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/chat-check-roll --dir my-game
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
hearthroom component add community/chat-check-roll --dir my-game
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
  const { createCheckRoller } = await use('chat-check-roll');

  sdk.stage.open('content');
  const root = sdk.stage.el();
  root.innerHTML = '<div></div><p></p>';
  const [box, door] = root.children;

  const roller = createCheckRoller({ seed: 'lock-2', sdk });
  roller.mount(box, {
    label: '撬锁',
    system: 'd20',
    stat: 3,
    statLabel: '灵巧',
    modifiers: [{ label: '生锈的工具', value: -1 }],
    dc: 12,
    triggers: {
      success: { effect: '锁开了，没有发出声音', stateDelta: { doorOpen: true } },
      failure: { effect: '锁卡住了' },
    },
  }, {
    onRoll: ({ internal }) => {
      door.textContent = internal.stateDelta?.doorOpen ? '门：开着' : '门：关着';
    },
  });

  sdk.on('dispose', () => roller.destroy());
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：画面上是“撬锁”的检定卡片，写着灵巧 +3、生锈的工具 −1。按“掷骰检定”会得到 13，成功，下方变成“门：开着”。再按“发送检定结果”，会以玩家的身份发送下面这句，请 AI 接着写：

> 【检定结果】撬锁（成功，险些翻盘；锁开了，没有发出声音）

本机预览不会真的发送，也看不到聊天输入框；推到私人卡就看得到。示例固定了种子，所以每次都是同一个结果。

## API

### `createCheckRoller(options)`

| 选项 | 默认 | 说明 |
|---|---|---|
| `seed` | 固定字符串 | 随机种子。不填的话每次打开页面结果都一样，正式卡片请填每段对话不同的值。 |
| `rng` | 无 | 自己的随机来源，要有 `next()` 和 `int(max)`。给了它就不看 `seed`。 |
| `sdk` | 无 | 平台接口。要发送结果或填入输入框就得给。 |
| `locale`、`copy` | 玩家的语言 | 界面语言，以及要覆盖的文字。 |
| `maxHistory` | `50` | 保留几条掷骰记录。 |

| 成员 | 说明 |
|---|---|
| `roll(check)` | 只算结果，不显示卡片。 |
| `mount(element, check, options)` | 在元素里放一张检定卡片。 |
| `formatPrompt(result)` | 生成要发给 AI 的那句话。 |
| `history()` | 掷骰记录，最新的在最后。 |
| `destroy()` | 移除所有卡片。 |

### 检定内容

| 字段 | 说明 |
|---|---|
| `label` | 必填，检定的名称。 |
| `system` | `d20`（默认）、`2d6`、`d100`、`opposed`。`opposed` 和对手比大小，给了 `table` 就改为按掷出的总和取表格里的一行。 |
| `stat`、`statLabel`、`modifiers` | 能力值、名称，以及最多 16 个加减值 `{ label, value }`。 |
| `dc` | 难度。`d20` 要大于或等于它；`d100` 则是技能值，要小于或等于它；`2d6` 是完全成功的门槛，默认 10。 |
| `opponentStat`、`opponentModifiers`、`opponentExpr` | `opposed` 用的对手能力值、加减值和骰子，默认掷 `1d20`。 |
| `stance` | `normal`、`advantage`（优势）、`disadvantage`（劣势）。 |
| `partialMargin`、`partialAt` | 差多少以内算部分成功；`2d6` 的部分成功门槛，默认 7。 |
| `critSuccessOn`、`critFailureOn` | 改掉大成功、大失败的点数，填 `null` 关闭。 |
| `triggers` | 各种结果的 `{ effect, stateDelta }`。`effect` 是给玩家和 AI 看的一句话；`stateDelta` 只给你的程序用。 |
| `firewall` | 默认 `true`，不显示难度。设 `false` 会连难度一起显示和发送。 |

`triggers` 可以写 `critSuccess`、`success`、`partial`、`failure`、`critFailure`。

### 卡片选项

| 选项 | 说明 |
|---|---|
| `onRoll(result)` | 掷完后通知。`result.internal` 有难度和 `stateDelta`，不要拿去显示。 |
| `onSend(prompt)`、`onFill(prompt)` | 发送、填入输入框之后通知。 |
| `fillInput` | 设 `true` 会多一个“填入输入框”，玩家可以改过再发送。 |
| `allowReroll` | 设 `true` 可以重掷。 |
| `rollDurationMs`、`reducedMotion` | 掷骰动画的长度，默认 520 毫秒；是否关掉动画。 |

另外导出 `resolveCheck`、`mountCheckCard`、`formatCheckPrompt`、`createSeededRng`，不需要历史记录时可以单独使用。

## 错误处理

填错设置时会抛出 `TypeError` 或 `RangeError`，消息以 `chat-check-roll:` 开头：

| 消息 | 原因与处理 |
|---|---|
| `check spec requires a non-empty label` | 没有填 `label`。 |
| `unsupported system …`、`unsupported stance …` | 规则或优劣势的名称写错。 |
| `opposed table must be a non-empty array …` | 给了空的 `table`。不用表格就不要写这个字段。 |
| `partialAt cannot exceed dc/fullAt` | 部分成功的门槛比完全成功还高。 |
| `resolveCheck requires options.rng (preferred) or options.seed` | 单独使用 `resolveCheck` 或 `mountCheckCard` 时没有给随机来源。 |

## 限制与常见问题

**为什么每次刷新都掷出一样的结果？**
种子没有变。正式卡片的 `seed` 要带入会变的值，例如对话和回合的编号。

**AI 会知道难度吗？**
默认不会，发出去的只有成败、差距大小和 `effect`。`effect` 会原样发送，不要把没发生的事写进去，例如“没有触发陷阱”会让玩家知道这里有陷阱。

**结果会自动改变游戏状态吗？**
不会。在 `onRoll` 里读 `result.internal.stateDelta`，由你的程序决定怎么改。

**结果会存起来吗？**
不会，刷新后卡片和 `history()` 都会清空。要保留请自己存，例如放进 `game-core` 的状态。
