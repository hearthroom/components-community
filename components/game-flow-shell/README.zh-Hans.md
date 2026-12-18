# 标题、暂停、结算与加载画面

这个组件（`community/game-flow-shell`）为游戏卡补齐四个常见覆盖层画面：素材加载进度条、标题开局页（开始、继续存档、难度与玩法说明）、暂停菜单（继续、重新开始确认、设置、存档码导出与导入），以及胜负结算战报（评级、数据卡与一键复制纯文字战绩）。覆盖层打开时会自动把背景设为不可操作（`inert`）、关闭时还原键盘焦点，并自动跟随深浅色主题、手机桌机版面与五种语言。

**什么时候用**：适合几乎所有需要开局、暂停、结算或加载画面的游戏卡，省去重复编写弹层与无障碍焦点管理的样板代码。游玩中的 44px 顶栏与组件抽屉改用 `community/game-hud-kit`；系统级回对话与能力挡板改用 `community/game-barrier`；纯回合阶段与冷却逻辑改用 `community/game-fsm`。

![使用 community/game-flow-shell 显示的《灯塔守卫战》标题开局画面](media/flow-shell-preview.webp)

*使用 `community/game-flow-shell` 显示的《灯塔守卫战》标题开局画面*

## 安装

```sh
hearthroom component add community/game-flow-shell --dir my-game
hearthroom media manifest my-game
```

文件会放在 `assets/components/community/game-flow-shell@<版本>/`。素材清单默认用路径当键名，建议给 `dist/index.mjs` 起一个短键名（例如 `game-flow-shell`），以后升级组件就不必改代码。

## 最小示例

```js
const { createFlowShell } = await import(url('game-flow-shell'));

const shell = createFlowShell({
  container: stageRoot,
  game, // 可选：自动对接 game.save 继续／导出导入与 game.assets.preload
  sdk,  // 可选：自动读取玩家语系
  title: '港湾战术',
  subtitle: '在船体归零前击退 3 波敌军',
  rules: [
    '轮到你时选择一个技能出手',
    '强力技能施放后会进入回合冷却',
    '击退全部敌军即可过关',
  ],
  difficulties: [
    { id: 'normal', label: '普通' },
    { id: 'hard', label: '困难' },
  ],
  onStart({ mode, difficulty }) {
    if (mode === 'new') startNewMatch(difficulty);
    renderGame();
  },
  onRestart() {
    startNewMatch(shell.difficulty);
    renderGame();
  },
  onPauseChange(paused) {
    setAudioPaused(paused);
  },
  onSaveImport() {
    renderGame();
  },
});

game.on('state:change', () => renderGame()); // 存档还原、导入存档码与指令执行后同步重绘

await shell.loadAssetGroup('boot', { tips: ['提示：举盾可以吸收下一回合敌人的重击。'] });
shell.showTitle();
```

`url(key)` 从卡片的素材清单获取地址，`game` 是 `official/game-core` 的 `createGame` 创建的实例（可选）。

## API

### `createFlowShell(options)`

在指定容器内建立分层覆盖层骨架，并返回冻结的控制对象。

| 参数 | 必填 | 说明 |
|---|---|---|
| `container` | 是 | 覆盖层挂载的容器元素，组件会挂上 `.hr-flow-root` 与绝对定位遮罩层 |
| `onStart` | 是 | 点「开始游戏」「开新的一局」或「继续游戏」后执行的回调，收到 `{ mode: 'new' \| 'continue', difficulty? }` |
| `onRestart` | 是 | 点暂停页「确认重新开始」或结算页「再玩一次」后执行的回调 |
| `title` | 否 | 显示于标题页与暂停／结算副标处的游戏名称 |
| `subtitle` | 否 | 标题页副标 |
| `rules` | 否 | 玩法说明字符串数组（最多显示 3 条），同时出现在标题页与暂停页的玩法折叠区 |
| `difficulties` | 否 | 难度选项数组 `[{ id, label }]`，支持键盘左右键切换 |
| `defaultDifficulty` | 否 | 默认难度 `id`（未填时取数组第一项） |
| `game` | 否 | `official/game-core` 实例，用来检测存档槽、自动还原、存档码导出导入与预载素材分组 |
| `sdk` | 否 | 游戏环境 SDK，未手动指定 `locale` 时自动读取 `sdk.user.get().locale` |
| `locale` | 否 | 界面语言（`zh-Hant`、`zh-Hans`、`en`、`ja`、`ko`） |
| `onPauseChange` | 否 | 暂停状态变更时对称触发 `(paused: boolean) => void` |
| `onOpenSettings` | 否 | 提供时会在标题页与暂停页显示「设置」按钮，点击前自动解除 `.hr-vi` 的 `inert` |
| `onSaveImport` | 否 | 暂停菜单成功调用 `game.save.import()` 后触发的回调，方便重绘或清理计时器 |
| `canContinue`、`autoRestore`、`confirmRestart`、`showSaveTransfer`、`showBackToTitle`、`copy` | 否 | 控制继续按钮显示、是否自动调用 `save.restore()`、重开二次确认、存档码面板、回标题按钮与自定义文案覆盖 |

### 返回对象的成员

| 方法／属性 | 说明 |
|---|---|
| `showLoading({ tip?, progress? })` | 显示或更新加载进度条（`progress` 为 `0..100`，省略时为不定进度条） |
| `loadAssetGroup(group, { tips?, tipIntervalMs?, loader?, onLoaded?, waitForRetry? })` | 预载 `game.assets.preload(group)` 或自定义 `loader`，支持轮播提示与失败重试 |
| `showTitle()` | 打开标题页；检测到 `game.save.slots()` 有存档时自动显示「继续游戏」与「开新的一局」 |
| `openPause()`、`closePause()` | 开关暂停菜单，支持 `Escape` 或点击遮罩关闭 |
| `showResult({ outcome, headline?, grade?, stats, summary?, shareText? })` | 显示 `victory`、`defeat` 或 `complete` 结算战报，支持评级、数据卡与一键复制战绩 |
| `hideAll()` | 关闭覆盖层、解除背景 `inert` 并还原焦点 |
| `setGame(nextGame)` | 开新局或切换难度重建 `game` 实例时更新绑定，无需销毁重建 `shell` |
| `setLocale(locale)` | 实时切换五种界面语言并重绘当前画面 |
| `screen`、`paused`、`difficulty` | 只读属性，分别为当前画面（`'none' \| 'loading' \| 'title' \| 'pause' \| 'result'`）、是否暂停、已选难度 |
| `destroy()` | 移除覆盖层节点、键盘监听与所有计时器 |

### 样式变量与工具导出

可在卡片根节点覆盖 `FLOW_CSS_VARS` 中的 12 个 CSS 变量（`--hr-flow-bg`、`--hr-flow-backdrop`、`--hr-flow-surface`、`--hr-flow-fg`、`--hr-flow-muted`、`--hr-flow-border`、`--hr-flow-accent`、`--hr-flow-accent-fg`、`--hr-flow-danger`、`--hr-flow-font`、`--hr-flow-radius`、`--hr-flow-top-offset`）；未设置时自动跟随沙盒 `--chat-*` 深浅色。模块另导出 `FLOW_TEXT`、`OUTCOMES`、`flowLocale`、`normalizeProgress`、`sanitizeOutcome`、`hasAvailableSave`、`formatResultStats`、`copyPlainText`。

## 常见问题

**在 `onStart` 或 `onRestart` 里换了新的 `createGame` 实例，需要销毁重建 `shell` 吗？**
不要销毁重建，直接调用 `shell.setGame(nextGame)`。在 `onStart` 内重建并重调 `showTitle()` 会把新开的对局锁回标题页。

**为什么暂停菜单导入存档显示成功，背景画面却没变？**
`game.save.import()` 会更新内存状态并发出 `state:change` 事件，请在初始化时订阅 `game.on('state:change', render)`，或把重绘逻辑传入 `onSaveImport`。

**会和顶栏、系统挡板或虚拟摇杆的 `Escape` 键冲突吗？**
不会。覆盖层样式放在 `@layer hr-comp`、`z-index: 18`（低于 `game-barrier` 的 20 与 `game-hud-kit` 抽屉的 30），按 `Escape` 时会自动礼让已打开的上层弹层；搭配 `community/virtual-input` 时，传入 `onPauseChange: (paused) => input.setEnabled(!paused)` 与 `onOpenSettings: () => input.openSettings()` 即可无缝共存。

**结算画面里的 `summary` 会把 AI 返回的文字当成 HTML 执行吗？**
不会。所有规则、数据与战报摘要都只通过 `textContent` 写入，也不会读写 `ctx.rng` 或修改 `game.state`。
