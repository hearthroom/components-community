# 游戏规则与存档核心

这个组件（`community/game-core`）负责游戏卡的规则与存档。你写好开局状态和每个动作的规则（例如捡一枚代币、结束回合），核心会校验每次操作合不合法、更新 JSON 状态，再通知画面重绘。AI 想走一步棋时，也必须经过同一套规则，不能乱改分数。

它同时帮你把进度自动存在这段对话里：玩家刷新、换聊天再回来、回溯对话时，进度都对得上。花积分的 AI 步骤支持先报价再确认，断线也不会重复扣费。

**什么时候用**：只要你的游戏卡有代码规则、分数、存档，或需要让按钮、键盘和 AI 共用同一套操作校验，就装这个组件。其他四个官方组件都会自动带上它。如果你的卡只靠 AI 文字推进、没有代码规则（例如纯文字冒险），就不需要装。

![由 community/game-core 统一管理的操作校验、对话存档与回放流程](media/cover.webp)

*由 `community/game-core` 统一管理的操作校验、对话存档与回放流程*

## 安装

先登录能访问组件目录的账号，从卡片文件夹的上一层执行（把 `my-game` 换成你的文件夹名）：

```sh
hearthroom component add community/game-core --dir my-game
hearthroom component verify my-game
```

CLI 会把安装版本和目录记在 `hearthroom.lock.json`，把这份文件和卡片留在一起，其他人就能装到同一个版本。

## 最小示例

下面示例需要 Node.js 24 或更新版本。存成 `my-game/demo-counter.mjs`，在本地用空对象代替 SDK，就能直接跑通计数规则：

```js
import { readFile } from 'node:fs/promises';

const lockUrl = new URL('./hearthroom.lock.json', import.meta.url);
const { components } = JSON.parse(await readFile(lockUrl, 'utf8'));
const core = components.find(({ id }) => id === 'community/game-core');
if (!core) throw new Error('Install community/game-core first.');

const { createGame } = await import(new URL(`${core.dir}/dist/index.mjs`, import.meta.url));
const game = createGame({
  id: 'demo-counter',
  saveVersion: 1,
  initial: () => ({ tokens: 0 }),
  commands: {
    collect: {
      description: 'Collect one token',
      schema: { type: 'object', additionalProperties: false },
      apply(state) {
        state.tokens += 1;
        return [{ type: 'token:collected' }];
      },
    },
  },
}, {}, { seed: 'counter-demo' });

const move = game.dispatch('collect', {});
if (!move.ok) throw new Error(move.error);
console.log(game.state.tokens); // 1
```

运行后，终端会打印 `1`：

```sh
node my-game/demo-counter.mjs
```

### 接到卡片画面

卡片正式启动时，环境会提供 `sdk`，建卡流程会生成素材地址清单 `assetManifest`，一起传进 `createGame(definition, sdk, { assetManifest })` 即可（参考 [港口卡启动示例](../../cards/harbor/launch.mjs)）。

用 `game.on('state:change', () => render(game.state))` 让画面跟着状态更新。如果游戏有存档，先等 `await game.save.restore()` 返回 `true` 再开放操作；玩家确认开新局时调用 `game.save.startNew()`，同样等返回 `true` 再开放。开了 `{ slots: true }` 时，玩家点的开新局改用 `await game.slots.startNew()`；`game.save.startNew()` 只留给打开页面没有存档时，卡片自动开的那一局。

## API

### `createGame(definition, sdk, options)`

创建游戏实例，绑定规则定义、环境 SDK 和素材清单。

| 参数 | 必填 | 说明 |
|---|---|---|
| `definition` | 是 | 游戏定义对象，包含 `id`、`saveVersion`、`initial()` 和 `commands` |
| `sdk` | 是 | 游戏环境提供的 SDK 对象；本地单独测试规则时可传 `{}` |
| `options` | 否 | 额外配置，例如本地回放用的 `{ seed }` 或正式启动用的 `{ assetManifest }`；`{ slots: true }` 改用存档格（见下方），`{ slots: { label(state) } }` 另外给存档取名。`{ slots: { max: 8 } }` 让游戏少用一些存档键，不用满 10 个（见常见问题）。 |

### 常用方法与属性

| 成员 | 说明 |
|---|---|
| `game.dispatch(name, args)` | 校验并执行一个动作，返回执行结果（`{ ok, error }`） |
| `game.state` | 读取当前的游戏状态（JSON 对象） |
| `game.on('state:change', fn)` | 状态变更或还原后触发回调，用来更新画面 |
| `game.log()`、`game.replay(log)`、`hashState(state)` | 导出操作记录、从相同起点回放并比对状态哈希，方便排查 bug |
| `game.turn.run(steps)` | 玩家按下行动后直接执行 AI 回合；不向玩家显示预估或上限积分，实际花费由平台卡片操作记录显示 |
| `game.turn.resume({ manual: true })` | 付费回合发出结果不明时，等玩家点击核对后继续确认状态 |
| `game.turn.stop()` | 给卡片自己的停止键用：停掉发出中的调用，按已用量扣点，后面不再发出。有默认动作的步骤会按默认动作走完，其他步骤可用 `game.turn.retry()` 从停下的地方继续。没有调用在跑时返回 `false`。`ai.call` 没收到结果、以 `unknown` 结束时，在游戏状态没变的情况下再调用一次同样的内容，就会拿回第一次的结果，不会重复扣点 |
| `game.save.continueFromSave()` | 回合抛出 `unsaved_progress`（存档之后的付费回合无法重放，例如 `replay: 'none'` 的步骤）时，从存档接着玩；之后再跑一次该回合 |
| `game.save.restore()`、`game.save.startNew()`、`game.save.checkpoint()` | 读取当前对话的存档、开新局，或主动存下一个检查点 |
| `game.save.failure()`、`game.save.retry()`、`game.save.waiting()` | 已完成的回合就算没存进平台，结果照样算数。存好之前 `failure()` 返回 `{ code, full, message, tries }`，平常是 `null`；游戏会自动再存，`retry()` 是立刻再存一次。存好之前，下一步可能在送出前被拦下（`error.heldBySave`，不扣点），收到 `save:recovered` 再开始即可。`waiting()` 表示写入是否在等平台的次数限制。事件：`save:failed`、`save:recovered`、`save:waiting`、`save:caught-up` |
| `game.assets.url(key)`、`game.assets.preload(group)` | 从素材清单查询地址，或预先加载一整组素材 |
| `game.locked` | 进度因发现较新存档或无法核对而锁定时的状态 |
| `TURN_ERROR_CODES` | `game.turn.run()` 抛出的错误代码（`err.code`）；`err.sent === false` 表示这次调用没有送到模型 |
| `game.slots.list()`、`saveAs(key?)`、`load(key)`、`startNew()`、`remove(key)`、`usage()` | 开了 `{ slots: true }` 才有：列出存档格、把正在玩的局另存成副本、把存档读取到这段对话的自动存档、开新局、删除一格（`'legacy'` 删除 1.x 存档）、计算 10 格的用量 |
| `definition.channel` | 开了 `{ slots: true }` 且宿主有卡片流时：AI 席通过平台记忆，存档、读取与开新局都会带着记忆一起走（见常见问题） |

更多整合细节见 [整合指南](./AGENTS.md) 与 [TypeScript 类型](../../contracts/game.d.ts)。

## 常见问题

**为什么用同一份记录回放，结果跟原本不一样？**
状态和动作参数都必须能序列化成 JSON；规则里如果需要随机数，改用 `ctx.rng` 而不是 `Math.random()`，回放才会得到完全相同的结果。

**付费 AI 回合需要什么条件？发出结果不明时怎么办？**
付费回合需要可写入的存档、已核对的当前对话进度，以及该步骤所需的 SDK 功能。如果发出后结果不明，先保留尚未确认的状态，等玩家手动点核对再调用 `game.turn.resume({ manual: true })`。

**游戏里有不想让 AI 看到的隐藏信息怎么办？**
不要把机密或隐藏数据放进模型输入。含隐藏信息的步骤可以设 `replay: 'none'`，并只传入模型当下需要知道的字段。

**`game.locked` 上锁时，画面该怎么处理？**
这表示核心检测到较新的存档进度，或当前无法核对进度。请用文字提示玩家刷新网页，或离开后再重新进入这张卡片。

**组件本身包含游戏画面吗？**
不包含。画面可以直接用普通网页元素（HTML/DOM）写，也可以搭配 `official/engine-phaser`（2D）或 `official/engine-three`（3D）。

**卡片换成另一个游戏，旧存档会怎样？**
存档跟着定义里的游戏 `id`。换成 `id` 不同的游戏后，旧游戏的存档会被跳过，新游戏第一次存档时覆盖。想让玩家保留进度，请沿用同一个 `id`，并提高 `saveVersion`、提供 `migrate`。

**AI 席的历史不放在存档里，要怎么记得？（1.3.0）**
游戏定义里加上 `channel`（桌游用 `community/multi-context-table` 1.4.0 的 `tableChannel()`），并开启 `{ slots: true }`。每次 AI 调用前，内核会把游戏后来记录的内容写进这段对话的卡片流，各席的 context 从流里读自己的那一份。`saveAs` 会在副本中固定这段流；`load` 让每一席回到该存档（来自别段对话的存档，或固定点已被挤掉的存档，各席会从游戏自己的记录重新开始）；开新局会得到空的流；删除或覆盖存档会一并释放它的固定点，所以没有任何存档指向的内容不会被保留。某席的历史超出模型能容纳的范围时，会在扣费前被拒绝，并标记 `row.reason === 'context_full'`。宿主没有卡片流时，一切照旧。

**存档格怎么运作？**
用 `createGame(definition, sdk, { slots: true })`。每段对话玩一格，就是它的自动存档，每回合都写入。`game.slots.saveAs()` 把这局复制到另一格，之后的回合不会改动它；`game.slots.load(key)` 把存档复制回这段对话的自动存档，存档本身不变，可以在任何对话重复读取。每格压缩存放，一格一局，每张卡 10 格。1.x 的旧存档在列表里是一行，玩家可以删除，不能接着玩。不开这个选项时行为完全不变。`game-turn-ux` 的 `renderSlots` 提供现成的存档面板。`{ slots: { label: (state) => '第 2 天晚上' } }` 每次存档时按游戏状态取名，自动存档和从它另存的存档都显示这个名字，不显示回合数。`{ slots: { max: 8 } }` 让这张卡用到 8 个存档键后就不再新增存档格，卡片自己用的键也算在内；`usage()` 和“已满”都照这个数字，已经有的存档照样能用。设在 8 以下，存档全满时页面在调用途中消失，回来仍有位置接回那次结果。已发布的卡要调低时，请先告诉玩家。付费结果丢失，或最后一条对话回复被删除、重写时，游戏可能无法继续：玩家刷新页面后，读取另存的存档或开新局，就能在同一段对话接着玩。停住的那一局，自动存档无法接着玩，请提醒玩家不时另存一份。游戏已经走不下去时，这要在页面打开后两分钟内做；超过时 `load()` 和 `startNew()` 会拒绝，请玩家再刷新一次，然后马上读档。还能玩的游戏没有这个时间限制。还在等结果时，请玩家先点重试。
