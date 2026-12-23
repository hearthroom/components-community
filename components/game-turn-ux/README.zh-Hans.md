# AI 回合状态条

这个组件（`community/game-turn-ux`）把 AI 回合的各种状态（思考中、输入未完成、冷却倒计时、积分不足、模型不支持工具、需核对进度、进度锁定和执行失败）整理成一条固定放在内容区最上方的状态条。待命（`ready`）时完全隐藏；出现时只用一句话告诉玩家现在发生了什么，并自动附上对应操作按钮（状态不明时显示“核对进度”、可重试失败显示“重试”、有换模型入口时显示“换模型”，传入 `onSkip` 时一并显示“跳过”）。

状态条不显示金额或试算，实际花费以画面上方的“记录”为准。五种语言（繁、简、英、日、韩）皆已内置，配色自动跟随对话页主题。

**什么时候用**：适合有 AI 步骤、需要把执行中、冷却倒计时和失败结果清楚呈现给玩家的游戏卡。搭配 `official/game-core` 使用；如果卡片完全没有 AI 调用步骤，就不需要装。

![使用 community/game-turn-ux 在内容区上方呈现的 AI 回合状态条](media/preview.webp)

*使用 `community/game-turn-ux` 在内容区上方呈现的 AI 回合状态条*

## 安装

```sh
hearthroom component add community/game-turn-ux --dir my-game
hearthroom media manifest my-game
```

安装时会一并带上 `official/game-core`。跑完第二行后，在素材清单里给 `dist/index.mjs` 起个短键名（例如 `turn-ux`）。

## 最小示例

```js
const { createTurnUx } = await import(url('turn-ux'));

const turnUx = createTurnUx({
  game,
  sdk,
  barrier: true,                                      // 与 community/game-barrier 并用时避免重复显示锁定条
  onStatusChange: (state) => {
    playButton.disabled = ['running', 'needs_reconcile', 'locked', 'rate_limited'].includes(state.status);
  },
  onSwitchModel: () => roster.pickModel(currentSeatId), // 选填：只换失败那一席的模型
  onSkip: () => playRulebookFallback(currentSeatId),    // 选填：不传就不显示“跳过”键
});

const removeBanner = turnUx.renderBanner(document.querySelector('#content'));

playButton.onclick = async () => {
  await turnUx.execute(steps).catch(() => {});
};

// 离开时清理：removeBanner(); turnUx.dispose();
```

## API

### `createTurnUx(options)`

创建回合状态控制器并返回冻结对象。

| 参数 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `game` | 是 | — | `official/game-core` 创建的游戏实例 |
| `sdk` | 否 | `null` | 用来自动检测玩家语系 |
| `barrier` | 否 | `false` | 与 `community/game-barrier` 并用时设为 `true`，开页锁定和核对交给 `game-barrier` |
| `onStatusChange(state)` | 否 | — | 状态切换时调用，用来同步禁用或启用卡片主按钮 |
| `onSwitchModel(state)` | 否 | — | 玩家按下“换模型”时调用（例如直接接 `community/ai-player-roster` 的 `roster.pickModel(seatId)`） |
| `onSkip(state)` | 否 | — | 失败状态的“跳过”键回调；未提供时不显示“跳过”。返回 `false` 可保留失败提示 |
| `onOpenSlots()` | 否 | — | 使用存档格时：只剩一格或没有空格，状态栏会在回合之间提示一次，附「查看存档」按钮调用这个函数；在这里打开存档面板。存档格全满而停住的回合也会给同一个按钮 |
| `autoRetry` | 否 | `2` | AI 步骤失败时先自动重试的次数（间隔 1 秒、3 秒）；也可传 `{ attempts, delaysMs }`，`0` 关闭。积分不足、模型不支持工具、被拒绝的步骤不会自动重试 |
| `autoCheck` | 否 | `true` | 页面打开、切回前台或恢复连接时，如果有一步等着核对，状态条会自己核对，并把那一回合接着走完；不会替卡片开始下一回合。设为 `false` 则由玩家自己按。需要 game-core 1.9.8 |
| `dismissible` | 否 | `true` | 自动推进的牌桌卡可设为 `false` 隐藏关闭按钮 |
| `locale`、`copy` | 否 | 自动检测 | 指定语系或覆盖 `TURN_TEXT` 里的任意字符串 |
| `errorPrefix` | 否 | `'HR'` | 错误代码的前缀，例如 `'WG'` 会显示 `WG-SAVE-FULL` |

### 返回对象与其他导出

| 成员 | 说明 |
|---|---|
| `renderBanner(container)` | 把状态条插入 `container` 最上方并返回移除函数 |
| `renderSlots(container, { onClose, label })` | 游戏用 `{ slots: true }` 创建时：把存档面板（列表、另存、读取、开新局、删除，替换或删除前先确认）画进 `container`，返回移除函数 |
| `execute(steps)` | 执行一轮 AI 步骤，按进度和结果自动切换状态条；若 `game.turn.run` 抛错，会先更新状态条再把错误往外抛 |
| `stop()` | 给卡片自己的停止键用（需要 game-core 1.7.0 以上）：停掉发出中的调用、自动重试前的等待和倒数。结清前状态条显示“正在停止…”。玩家操作前不会再发；除非默认动作已把那一步走完，状态条会显示“重试”。没有东西在进行时返回 `false` |
| `retry()` | 调用 `game.turn.retry()` 在同一回合安全重试失败步骤 |
| `switchModel()` | 执行 `onSwitchModel(state)` 或打开平台模型菜单 |
| `skip()` | 在失败状态调用 `onSkip(state)`；除非返回 `false`，执行后自动收起失败条 |
| `recheck()` | 只对结果不明的步骤有效（`state.canRecheck`）。游戏还保留着的那一步会被确认；保留的失败回合会改为显示“重试”。其他情况下，状态条回到 `ready`，由卡片照常开始下一回合，game-core 发出前会先核对座位。结果不明的步骤不提供“跳过” |
| `saveAgain()` | 用在 `state.unsaved`（`{ reason: 'full' \| 'write', saving? }`，任何状态都可能带着）：上一回合算数，但还没存上。游戏会自动再存，状态条在回合之间显示提示和“再存一次”。存好时返回 `true`。存好之前玩家开始的下一步可能不会送出：状态条会说明，存好后由玩家重试。`state.savesWaiting` 表示写入正在等平台的次数限制。需要 game-core 1.10.0 |
| `reconcile()` | 联网核对上一轮尚未确认的进度（玩家按下“核对进度”时调用；状态条也会自己做，见 `autoCheck`）。确认后，同一回合后面确定没有送出的步骤会接着进行，照常计费；只要有一步无法确定，就停下并显示“重试” |
| `refresh()` | 按本地游戏状态重算当前状态条，不主动发网络请求 |
| `setInvalid(message?)`、`clearInvalid()` | 显示或清除卡片自定义的输入未完成提示 |
| `dismiss()` | 关闭当前的失败提示，回到 `ready` |
| `getState()`、`getRunLog()` | 读取当前状态对象或本次执行记录 |
| `dispose()` | 停止倒计时计时器并移除事件监听 |
| `reportText()` | 当前失败的错误报告文本（没有失败时是空字符串），可以放进卡片自己的反馈表单 |
| `createTurnUxCore`、`STATUSES`、`chargeOf`、`TURN_TEXT`、`turnLocale`、`TURN_ERRORS`、`errorCode`、`VERSION` | 无界面核心和辅助工具 |

## 错误代码

失败时状态条会多一行“错误代码 HR-…”，点开是错误详情和“复制错误报告”。报告只有代码、失败的步骤和座位标签、平台返回的代码、异常消息（截短）、对话模型名称、组件版本和时间，不含游戏状态、输入或模型回复。`errorPrefix` 可以把 `HR` 换成自己的前缀（A–Z、0–9，最多 8 个字符）。`community/game-barrier` 的面板用同一套代码。状态条显示失败时，`getState().error` 是 `{ key, code, step, actorLabel, raw, reason, sent, name, message, attempts }`。

| 代码 | 意思 | 重试按钮 |
|---|---|---|
| `HR-SAVE-FULL` | 这局的存档放不下下一步 | 无 |
| `HR-SAVE-WRITE` | 送出前存档没写进去（限频、网络） | 有 |
| `HR-SLOTS-FULL` | 存档格都用完了 | 有，另附「查看存档」；删掉一格后自动再试一次 |
| `HR-SLOT-BUSY` | 这一格还有一步在等结算 | 无 |
| `HR-SLOT-UNREADABLE` | 这一格读不出来（损坏，或是较新版本存的） | 无 |
| `HR-SAVE-OFF` | 存档功能没有加载 | 有 |
| `HR-AI-OFF` | AI 功能（contexts）没有加载 | 有 |
| `HR-NOT-READY` | 游戏还没加载或要先处理未完成的回合 | 有 |
| `HR-BUSY` | 另一个回合或还原正在进行 | 有 |
| `HR-SWITCHED` | 玩家在送出前切换了对话 | 无 |
| `HR-NOT-SENT` | 其他送出前就停下的原因 | 有 |
| `HR-NO-CREDITS` | 积分不足 | 有 |
| `HR-STEP-COST` | 这一步超过卡片设置的单步积分 | 无 |
| `HR-CHATS-FULL` | 这段对话的 AI 角色或记录已满 | 有 |
| `HR-CONTEXT-FULL` | AI 席位的记录超过所选模型能读的长度（事件流历史） | 没有；有「换模型」，以及「查看存档」可开新局 |
| `HR-RATE` | 调用太频繁，倒数后重试 | 有 |
| `HR-MODEL-TOOLS` | 当前模型不支持工具 | 有 |
| `HR-AI-UNAVAILABLE` | 平台找不到或停用了这个 AI 角色 | 有 |
| `HR-CONFLICT` | 这一步和平台上的记录对不上 | 有 |
| `HR-EXPIRED` | 这一轮的组合已关闭或过期 | 有 |
| `HR-SIGNED-OUT` | 登录失效 | 无 |
| `HR-MSG-NOT-SENT` | 主对话那一步没有送出 | 有 |
| `HR-AI-NO-MOVE` | 模型没有调用指定的工具 | 有 |
| `HR-AI-BAD-MOVE` | 工具名称、参数或规则检查不通过 | 有 |
| `HR-AI-TOO-LONG` | 输出超过长度被截断 | 有 |
| `HR-AI-FAILED` | 调用结束时没有收到任何内容（平台没有说明是否超时） | 有 |
| `HR-LINE-DOWN` | AI 模型的线路暂时不能用，没有收到任何内容；“换模型”会排在最前面 | 有 |
| `HR-AI-CUT-OFF` | 已经收到一部分内容，调用中途中断 | 有 |
| `HR-AI-STOPPED` | 调用被停止：玩家在 AI 调用面板按了停止，或对话回溯、分支时由平台停止；不会自动再发送 | 有 |
| `HR-AI-BLOCKED` | 内容规范拦下回复 | 有 |
| `HR-NO-RECORD` | 平台没有这一步的记录（无法证明已送出） | 有 |
| `HR-NETWORK` | 服务器没有响应；重试会先确认这一步，没有完成才重新发送 | 有 |
| `HR-UNKNOWN` | 送出了，但结果未知 | 有 |
| `HR-CARD-UPDATED` | 卡片在失败后改了这一步 | 无 |
| `HR-CARD-ERROR` | 卡片送出的计划或参数不被接受 | 无 |
| `HR-NEWER-SAVE` | 别的页面有更新的进度 | 无 |
| `HR-SAVE-UNCHECKED` | 暂时无法确认进度 | 无 |
| `HR-SLOT-CHANGED` | 读取之后，另一个页面存过这一格 | 无 |
| `HR-UNSAVED` | 上次存档之后的付费回合接不回来 | 无，改为「从存档接着玩」 |
| `HR-OTHER` | 没列在表上的代码（报告里附原始代码） | 有 |

## 常见问题

**加载页面时，状态条会自动联网核对未完成的回合吗？**
离开页面时还有一步在等回复，就会。核对本身不计费；那一步如果已经完成，同一回合还没送出的步骤会接着进行，照常计费。结果仍然不明、有一步失败或被停止、下一步是主聊天消息，同一个浏览器有别的标签页正在跑这一回合，或这一回合是在别的设备上开始的，会留给玩家决定。`autoCheck: false` 可关闭。

**和 `community/game-barrier` 同时装的时候，两条提示会重叠吗？**
不会。创建时传入 `barrier: true` 就不会重复显示锁定和开页核对；只要放状态条的容器在 `game-barrier` 的 `root` 里面，提示条出现时状态条就会自动让位到下方。

**失败提示会自动消失吗？**
不会。失败消息会留在状态条上，直到玩家按右侧关闭按钮，或开始下一次操作才回到 `ready`。

**玩家按下“跳过”时，状态条会自己帮 AI 代打吗？**
不会。组件不会自己决定怎么代打；没传 `onSkip` 时不会显示“跳过”键，传入 `onSkip` 后由卡片自己执行规则代打或跳过这一步。

**为什么状态条里不显示花了多少积分？**
实际花费统一由画面上方的“记录”呈现，状态条只在确定没有扣积分时说明未扣积分，已扣或未确认时则引导玩家查看上方“记录”。

**AI 失败时会自动重试吗？**
会。上游错误、超时、网络中断或模型修正后仍没调对工具时，状态条先显示“第 1 次重试中…”并自动重试，默认最多 2 次，都失败才显示“重试”“换模型”“跳过”。重试沿用 `game.turn.retry()`，已套用的结果不会重复套用，每次重试按实际用量计费。`autoRetry: 0` 可关闭。玩家按停止的调用不会自动重试。修正途中按的停止，game-core 1.6.0 起才能识别。
