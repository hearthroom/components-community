# 港口小游戏模板

这个组件（`community/template-harbor`）是一个用 `official/game-core` 写好的完整小游戏。玩家在 6×6 的海面上开船、捡货箱、回码头卖钱，在燃料用完前赚到 10 金币就赢。玩家也可以花一点积分，请 AI 扮演的港务长决定下一段的天气。

代码篇幅短，方便你直接读、照着改。里面演示了动作规则、事件、用种子生成的随机货箱（回放结果一致）、不让游戏卡住的 AI 调用步骤，以及 AI 没给出有效回答时如何改由规则接手。

**什么时候用**：适合当第一张游戏卡的起点，或想看 AI 决定怎么接进游戏回合、测试引擎和发布流程时使用。它是演示模板，不是可以直接上架的完整作品。


![港务长的天气预报生效，海面进入暴风状态](media/forecast.webp)

*港务长的天气预报生效，海面进入暴风状态*

## 安装

```sh
hearthroom component add community/template-harbor --dir my-game
hearthroom media manifest my-game
```

安装时会自动带上 `official/game-core`。要有画面，再装 `official/engine-phaser`（2D）或 `official/engine-three`（3D）；两个引擎组件都附带了 `dist/templates/harbor.mjs`，把港口规则和对应画面打包在同一个模块里。

港务长需要一个额外 AI 调用配置和一个工具：
- 把 `templates/contexts/harbormaster.json` 和它的预设文件复制到卡片的 `contexts/` 文件夹。
- 把 `templates/tools.json` 里的工具加进 `card.json` 的 `tools`。

## 最小示例

```js
const { createGame } = await import(url('core'));
const { harbor, harborScene } = await import(url('engine/harbor'));   // dist/templates/harbor.mjs
const { createPhaserAdapter } = await import(url('engine/adapter'));
const Phaser = (await import(url('engine/phaser'))).default;

const game = createGame(harbor, sdk, { assetManifest: MANIFEST });
await game.save.restore();          // 没有存档时，场景会自己开新局
sdk.stage.open('full');
const adapter = createPhaserAdapter({ Phaser, sdk, scene: harborScene({ boatKey: 'boat', crateKey: 'crate' }) });
await adapter.mount(sdk.stage.el(), game);
```

包含状态栏、付费天气预报和返回提示的完整启动示例，请看本仓库的 `cards/harbor/launch.mjs`。

## API

### `dist/harbor.mjs` 导出

| 导出 | 说明 |
|---|---|
| `harbor` | 传给 `createGame` 的港口游戏定义 |
| `SIZE`、`DOCK`、`GOAL` | 海面边长（6）、码头坐标和过关目标（10 金币） |
| `crateCells(state)` | 返回当前海面上的货箱位置列表 |

### 指令（Commands）

| 指令 | 来源 | 参数与效果 |
|---|---|---|
| `start` | 系统 | 开启新海面：船停在码头、30 单位燃料、随机货箱 |
| `move` | 玩家 | `{ dir: 'n' \| 's' \| 'e' \| 'w' }`，移动一格。平常耗 1 燃料、暴风耗 2；起雾时最多载两箱 |
| `dock` | 玩家 | 在码头卖掉货物（风平浪静时价格加倍），并补 4 单位燃料 |
| `weather` | 模型或系统 | `{ kind: 'calm' \| 'fog' \| 'storm', line? }`，设置下一段天气，可附港务长的一句台词 |

天气预报步骤会请 `harbormaster` 调用 `weather` 工具。工具的参数格式与 `weather` 指令相同，因此 AI 的回答会跟玩家操作一样经过游戏核心校验。

### 事件（Events）

| 事件 | 触发时机 |
|---|---|
| `harbor:started` | 新海面准备完成 |
| `boat:moved` | 船移动了一格 |
| `crate:picked` | 船捡起一个货箱 |
| `cargo:sold` | 在码头卖掉货物 |
| `harbor:over` | 这一局赢了或输了 |
| `weather:changed` | 下一段天气已更新 |

## 常见问题

**天气预报步骤会直接扣玩家积分吗？**
不会。天气预报只在玩家按下按钮时执行；卡片不向玩家显示预估或上限积分，实际花费由平台的卡片操作记录显示。

**AI 没回出有效格式，游戏会卡在等天气吗？**
不会。模型没给出有效回答时，规则会按当前金币数轮换天气，游戏能继续进行。

**这段对话不能使用游戏里的额外 AI 调用时会怎样？**
这个模板依赖额外 AI 调用。搭配 `community/game-barrier` 时，玩家会看到“目前无法游玩”的说明画面和回到对话的按钮。

**示例里的界面文字可以直接拿来正式发布吗？**
`cards/harbor/launch.mjs` 里的文字是英文和繁中的暂用文案，做成正式作品时请换成你自己的文案。
