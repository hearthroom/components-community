# 聊天检定与视觉掷骰卡片

这个组件（`community/chat-check-roll`）为文字冒险与桌上角色扮演（TRPG）卡片提供可重现的属性检定（`d20`、`d100`、`2d6` 与对抗 / 自定义区间查表）。代码会在信息防火墙内先算出真实成败（把隐藏难度与未命中的陷阱留在脚本内存里）、播放掷骰动画，再把算好的检定结果发回聊天让 AI 演出，避免模型自己编造点数或暗中放水。

卡片文字内置五种语言，配色跟随对话页深浅色主题，并自动适配系统的减少动态设置。

**什么时候用**：适合聊天冒险或跑团卡需要视觉掷骰检定（`d20`、`d100`、`2d6`、对抗表）、优势 / 劣势修正，以及隐藏目标难度的场合。如果只需要无画面的随机计算（掉落权重、保底计数、牌堆、纯骰子公式），直接装 `community/game-rng-kit` 即可。

![使用 community/chat-check-roll 呈现的视觉掷骰检定卡片与修正明细](media/preview.webp)

*使用 `community/chat-check-roll` 呈现的视觉掷骰检定卡片与修正明细*

## 安装

```sh
hearthroom component add community/chat-check-roll --dir my-card
hearthroom media manifest my-card
```

安装时会一并带上 `community/game-rng-kit`，不依赖 `official/game-core`。跑完第二行后，在素材清单里给 `dist/index.mjs` 起个短键名（例如 `chat-check-roll`）。

## 最小示例

```js
const { createCheckRoller } = await import(url('chat-check-roll'));

const roller = createCheckRoller({
  seed: 'antiques-night-1',
  sdk,
  sfx,   // 选填：community/sfx-synth
  juice, // 选填：community/game-juice
});

roller.mount(container, {
  label: '撬锁',
  system: 'd20',
  stat: 3,
  statLabel: '敏捷',
  modifiers: [{ label: '生锈开锁器', value: -1 }],
  dc: 14,
  firewall: true,
  triggers: {
    success: { effect: '门锁应声打开', stateDelta: { doorOpen: true } },
    failure: { effect: '未触发陷阱' },
    critFailure: { effect: '触发毒针陷阱', stateDelta: { hpDelta: -4 } },
  },
}, {
  onRoll: ({ internal }) => applyLocalState(internal.stateDelta),
});

sdk.on('dispose', () => roller.destroy());
```

## API

### `createCheckRoller(options)` 与 `mountCheckCard(options)`

`createCheckRoller` 统一管理单一确定性随机数流、公开检定记录与挂载卡片；`mountCheckCard` 则可直接单独挂载一张掷骰卡。

| 参数 | 适用函数 | 必填 | 说明 |
|---|---|---|---|
| `seed`、`rng` | 两者皆可 | 否 | 种子字符串或随机数实例，用来保证检定结果可重现 |
| `sdk` | 两者皆可 | 否 | 用来检测语种、填入输入框草稿，或在点击时同步发出检定消息 |
| `sfx`、`juice` | 两者皆可 | 否 | 选接 `community/sfx-synth` 与 `community/game-juice`，按成败档次同步播放音效与震动 |
| `locale`、`copy` | 两者皆可 | 否 | 指定语种或覆盖 `CHECK_ROLL_TEXT` 里的任一字符串 |
| `maxHistory` | `createCheckRoller` | 否 | `roller.history` 保留的公开检定记录条数上限 |
| `container` | `mountCheckCard` | 是 | 挂载掷骰卡片的目标 DOM 容器 |
| `check`、`resolution` | `mountCheckCard` | 是 | 点击时要掷的检定配置，或已先算好的检定结果 |
| `allowReroll`、`fillInput` | `mountCheckCard` | 否 | 是否允许重掷，或改为填入 `sdk.input` 草稿而不直接发送 |
| `onRoll`、`onSend`、`onFill` | `mountCheckCard` | 否 | 事件回调，接收 `{ publicResult, promptText, internal }` |

### 纯函数检定引擎与支持规则

`resolveCheck(spec, { rng?, seed?, locale?, copy? })` 不碰 DOM，直接返回 `{ publicResult, promptText, internal }`；`formatCheckPrompt(resolution, { locale?, copy?, marginMode? })` 生成发回聊天的五语检定摘要（`marginMode` 支持 `'band'`、`'exact'`、`'none'`）。

| `spec.system` | 内置检定规则 |
|---|---|
| `'d20'` | `1d20`、优势 `'advantage'`（`2d20kh1`）、劣势 `'disadvantage'`（`2d20kl1`）、自然 20 / 1 大成功与大失败、选填 `partialMargin` |
| `'d100'` | 向下百分骰检定，支持 `'regular'`、`'hard'`（1/2）、`'extreme'`（1/5）难度门槛、`bonusDice` / `penaltyDice`（`0`–`3` 颗奖励 / 惩罚十位骰），以及技能 `<50` 于 `96`–`100` 大失败、`>=50` 于 `100` 大失败 |
| `'2d6'` | 区间判定（`6-` 失败、`7`–`9` 部分成功、`10+` 成功）、优势（`3d6kh2`）、劣势（`3d6kl2`）、选填 `12+` / `2` 大成功与大失败 |
| `'opposed'` | 与隐藏对手的对抗掷骰（`opponentExpr` + `opponentStat`），或自定义区间查表（`table`） |

### 返回对象与常数

| 成员 / 导出 | 说明 |
|---|---|
| `roller.roll(spec)` | 用共用随机流结算一次检定，并把 `publicResult` 记进 `roller.history` |
| `roller.mount(container, spec, cardOptions?)` | 挂载绑定该随机流的掷骰卡，返回 `{ element, roll, result, destroy }` |
| `roller.formatPrompt(resolution, options?)` | 按当前语种格式化检定结果字符串 |
| `roller.destroy()` | 卸载并清理该控制器管理的所有掷骰卡 |
| `CHECK_SYSTEMS`、`CHECK_STANCES`、`CHECK_TIERS`、`CHECK_TIER_FEEDBACK`、`CHECK_ROLL_CSS_VARS`、`CHECK_ROLL_TEXT`、`checkRollLocale` | 规则与结果档次常数（`'critSuccess'`、`'success'`、`'partial'`、`'failure'`、`'critFailure'`）、音效手感对应表、CSS 变量与语种工具 |

## 常见问题

**玩家能不能从掷骰总和与聊天摘要反推出隐藏的 `dc` 难度？**
默认 `firewall: true` 时不会。隐藏的 `dc`、`threshold`、`opponentStat`、自定义 `table` 与未命中的 `triggers` 都只留在 `internal`（不写入 `publicResult` 与 `promptText`），且 `marginMode` 默认为区间描述 `'band'` 而非精确差值 `'exact'`，无法通过加减反推目标值。

**骰子滚动动画会消耗游戏随机数、导致回放结果改变吗？**
不会。滚动动画使用独立的视觉状态，不会读取游戏的 `rng`。搭配 `official/game-core` 时，请在命令里调用 `resolveCheck(spec, { rng: ctx.rng })`，再把 `{ resolution }` 传给 `mountCheckCard` 显示。

**为什么建议直接用掷骰卡内置的发送按钮回传结果？**
`sdk.message.send(promptText)` 必须在玩家点击的同步手势内调用（中间不能经过 `await`）。内置发送钮已处理好同步调用；如果想让玩家先补台词再发送，可传入 `fillInput: true`。

**这个组件会自己调用 AI 或读取卡片未公开配置吗？**
不会。它完全在卡片本地端运算，不发起任何 AI 调用，也不读取未公开角色配置或 Lorebook。
