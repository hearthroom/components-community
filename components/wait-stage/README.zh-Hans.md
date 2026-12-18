# AI 等待期互动与错误恢复

`community/wait-stage` 把等 AI 回复的 2–30 秒空窗转成玩家有戏看、有事做的互动舞台，自动承接主对话 `sdk.generation` 的四个等待阶段（`preparing`、`summarizing`、`thinking`、`writing`）、超过 3 秒开始读秒、轮播过场吐槽并提供纯本地小互动；生成失败时，直接在覆盖层内画出平台官方的恢复按钮（重试、切换模型、切换线路等），并在点击同步任务内调用 `sdk.generation.act`。

所有等待期演出与互动都在本地执行，不调用 AI，也不读写 `game-core` 的状态与随机种子。配色跟随对话页深浅主题，内置五种语言（繁、简、英、日、韩）。

**什么时候用**：适合覆盖原聊天页的视觉小说（ADV）、对话内嵌小游戏和全页 AI 游戏，把等 AI 的时间填满过场演出，并在生成中断或过滤时让玩家不用退出舞台就能恢复。如果卡片已经使用 `official/game-core` 与 `community/game-turn-ux`，失败恢复按钮会自动交给 `community/game-turn-ux` 单独处理，本组件只负责等待演出；如果只需要精简单行回合状态栏而不做等待互动，直接用 `community/game-turn-ux` 即可。

![使用 community/wait-stage 呈现的等待期阶段演出、读秒与本地小互动](media/preview.webp)

*使用 `community/wait-stage` 呈现的等待期舞台，显示压缩阶段读秒、自定义过场插槽、轮播吐槽与本地小互动*

## 安装

```sh
hearthroom component add community/wait-stage --dir my-card
hearthroom media manifest my-card
```

跑完第二行后，在素材清单里给 `dist/index.mjs` 取一个短键名（例如 `wait-stage`）。

## 最小示例

```js
const { createWaitStage } = await import(url('wait-stage'));

const waitStage = createWaitStage({
  sdk,
  banters: {
    default: ['舰桥正在确认通讯信号…', '茶壶冒出淡淡热气。'],
    summarizing: ['服务器正在压缩前面的章节，故事越长需要越久。'],
  },
  interactions: [
    { id: 'cheer', label: '替队友打气', reply: '队友朝你挥了挥手！' },
    { id: 'tea', label: '倒一杯热茶', reply: '热茶已经倒好，香气四溢。' },
  ],
});

const unmount = waitStage.mount(document.querySelector('#wait-slot'), {
  mode: 'card',
});

// 可选：玩家送出行动的当下立刻先播本地判定或过场反应：
// waitStage.start('preparing', { preview: '检定通过！舰桥响起一阵欢呼…', previewMs: 2200 });

// 离开时清理：
// unmount(); waitStage.dispose();
```

## API

### `createWaitStage(options)`

创建等待期舞台控制器并返回冻结对象。

| 参数 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `sdk` | 否 | `null` | 自动读取 `sdk.generation.get()` 并监听 `generation:phase`、`generation:outcome`、`conversation:switch` 与 `dispose` |
| `game` | 否 | `null` | 可选 `official/game-core` 实例，监听 `turn:step` / `turn:done` / `turn:needs-attention` 自动更新与收合（不碰 `state` 与 `rng`）；传入时 `recovery: 'auto'` 会自动关闭恢复按钮，把失败恢复交给 `community/game-turn-ux` |
| `recovery` | 否 | `'auto'` | 是否由 `wait-stage` 绘制平台失败恢复按钮：`false` 只做等待演出；`'auto'` 在传入 `game` 或同页已挂载 `community/game-turn-ux`（`.hr-turn-bar`）时自动让位，避免出现两组重试按钮 |
| `locale`、`copy` | 否 | 自动检测 | 指定语系或覆盖 `WAIT_TEXT` 内的任意界面文案 |
| `elapsedThresholdSec` | 否 | `3` | 等待超过几秒才显示读秒计时器 |
| `rotateMs` | 否 | `3800` | 本地过场吐槽的轮播间隔毫秒数 |
| `banters` | 否 | `[]` | 吐槽数组，或按阶段分组的对象（`default`、`preparing`、`summarizing`、`thinking`、`writing`） |
| `interactions` | 否 | `[]` | 等待期可点击的本地小互动（`{ id, label, reply?, onTap? }`） |
| `onStateChange(state)` | 否 | — | 阶段、读秒、吐槽、互动反馈或失败结果变动时调用 |
| `onInteraction(item, ctx)` | 否 | — | 玩家点击等待期小互动时调用 |

### 控制方法与导出

| 成员 | 说明 |
|---|---|
| `mount(container, { mode?, renderSlot? })` | 挂载等待界面（`'card'`、`'overlay'` 或 `'bar'`）与可选自定义演出插槽，返回移除函数 |
| `start(phase?, { since?, preview?, previewMs?, actorLabel? })` | 手动拉起等待舞台（适合送出当下立刻播先行反应） |
| `setPhase(phase, since?)` / `stop()` | 切换等待阶段或回到 `idle` 隐藏 |
| `setPreview(text, durationMs?)` | 播放短暂先行反应句，时间到后自动接续轮播吐槽 |
| `setOutcome(outcome)` / `dismissOutcome()` | 显示或收起平台失败恢复卡 |
| `nextBanter()` / `triggerInteraction(id)` | 手动切下一句吐槽或触发指定本地互动 |
| `act(action)` | 在点击同步任务内转调用 `sdk.generation.act(action)`，并把拒绝码转为易读五语文案 |
| `getState()` / `dispose()` | 读取当前状态快照，或停止所有计时器与事件监听 |
| `createWaitStageCore`、`WAIT_PHASES`、`WAIT_TEXT`、`waitLocale`、`phaseCopy`、`mapActionError` | 无界面状态机与五语辅助函数 |

## 常见问题

**和 `community/game-turn-ux` 同时挂载时，谁画失败恢复按钮？**
单一拥有者原则：只要卡片用了 `official/game-core` 和 `community/game-turn-ux`，**失败恢复按钮一律归 `community/game-turn-ux`（与 `community/game-barrier`）负责**，`community/wait-stage` 只做等待期演出（传入 `game` 或同页检测到 `.hr-turn-bar` 时 `recovery: 'auto'` 会自动关闭恢复按钮，也可显式传 `recovery: false`），绝不会出现两组重试按钮或双击撞上每分钟 3 次的频率限制。纯主对话 ADV 卡（未挂 `game-core`）则由 `community/wait-stage` 直接承接官方恢复按钮。

**为什么点击恢复按钮一定要同步调用 `sdk.generation.act`？**
平台规定 `sdk.generation.act` 只能在玩家的实际点击手势内同步发起，否则会返回 `UNAUTHORIZED`。本组件在按钮 `click` 事件内不经任何 `await` 直接转调用，并在执行中锁住连点，避免浪费每分钟 3 次的操作额度。
