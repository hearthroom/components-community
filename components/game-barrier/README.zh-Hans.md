# 全页游戏返回与提示

全页游戏展开后会盖住整个对话页，网站原本的返回按钮也会被遮住。这个组件（`community/game-barrier`）为全页游戏准备好五个常用界面：回到对话的按钮、离开游戏后的“回到游戏”入口、AI 回合没完成时的提示、找不到存档时的还原选项，以及游戏需要的 AI 调用暂时不可用时的说明画面。

所有画面都内置繁体中文、简体中文、英文、日文、韩文五种语言，配色大多跟随对话页的主题和深浅色自动切换。

**什么时候用**：只要你的游戏卡会展开成全页画面（基于 `official/game-core`），就建议装这个组件。如果游戏只在对话消息里以小卡片呈现、不展开全页，就不需要装。

## 安装

```sh
hearthroom component add community/game-barrier --dir my-game
hearthroom media manifest my-game
```

安装时会自动带上 `official/game-core`。跑完第二行后，可以在素材清单里给 `dist/index.mjs` 起个短键名（例如 `barrier`），方便在代码里引用。

## 最小示例

```js
const { createBarrier } = await import(url('barrier'));

const barrier = createBarrier({
  sdk, game, root,                          // root：游戏画面里设置了定位的容器元素
  mount: () => adapter.mount(host, game),   // 玩家点“回到游戏”时会再调用一次
  unmount: () => adapter.unmount(),
  onNewGame: () => startNewGame(),          // 提供这个函数，才会开启从对话记录还原进度
});
header.prepend(barrier.closeButton({ onClose: saveDraft }));

await game.save.restore();
await barrier.whenPlayable();               // 对话变只读或额外 AI 调用暂停时，会停在这里显示说明
await adapter.mount(host, game);
barrier.mounted();
```

`createBarrier` 要在 `game.save.restore()` 和 `game.turn.resume()` 之前调用。这样玩家刷新页面时，如果上一回合的 AI 步骤还没跑完，提示画面就能立刻接手。

## 玩家会看到的画面

| 场景 | 玩家看到的画面 |
|---|---|
| 游戏需要的 AI 调用不可用（例如卡片设为私密、受限或已无法使用时打开旧对话，或平台暂时关闭额外 AI 调用） | 整页说明，带回到对话的按钮 |
| AI 回合失败或结果未确定 | 弹窗提供“回到游戏”；若该步确定没发出且传了 `onRetry`，多一颗“再试一次” |
| 这段对话找不到存档 | 选择“从对话记录还原”或“开新的一局” |
| 对话记录里可能有旧进度 | 画面顶端出现一条不打断游戏的还原提示条 |
| 玩家关掉全页游戏 | 对话输入栏上方出现“回到游戏”入口 |

每种整页提示画面的左上角都会自动放上回到对话的按钮；提示画面盖住游戏时，游戏原本的关闭按钮会暂时藏起来。

![游戏里的 AI 暂时不可用时的“目前无法游玩”画面](media/cant-play.webp)

*游戏里的 AI 暂时不可用时的“目前无法游玩”画面*

![AI 回合未完成时的“这一步没有完成”提示框（提供“再试一次”和“回到游戏”）](media/not-finished.webp)

*AI 回合未完成时的“这一步没有完成”提示框（提供“再试一次”和“回到游戏”）*

![这段对话找不到存档时，选择“从对话记录还原”或“开新的一局”](media/restore.webp)

*这段对话找不到存档时，选择“从对话记录还原”或“开新的一局”*

![画面顶端的“这段对话有先前的进度”还原提示条](media/restore-strip.webp)

*画面顶端的“这段对话有先前的进度”还原提示条*

![关掉全页游戏后，对话输入框上方的“回到游戏”入口](media/back-to-game.webp)

*关掉全页游戏后，对话输入框上方的“回到游戏”入口*

## API

### `createBarrier(options)`

创建界面控制器，绑定游戏状态并返回控制对象。

| 参数 | 必填 | 说明 |
|---|---|---|
| `sdk` | 是 | 游戏环境提供的 SDK 对象 |
| `game` | 是 | `official/game-core` 创建的游戏实例 |
| `root` | 是 | 游戏画面里设置了定位的容器元素，提示画面会盖在它上面 |
| `mount()` | 是 | 把游戏画面放上页面的函数，玩家从“回到游戏”回来时会再调用一次 |
| `unmount()` | 是 | 把游戏画面从页面收起的函数 |
| `onNewGame()` | 否 | 在这段对话开新局的函数；游戏核心拒绝开局时返回 `false`。传入后才会启用从对话记录还原 |
| `onRetry()` | 否 | AI 回合确定没发出时，在弹窗里多放一颗“再试一次”按钮 |
| `needs` | 否 | 游戏需要的功能清单，默认为 `['contexts']`；只用普通 AI 对话、不需要额外 AI 调用的卡传 `[]` |
| `canRestore()` | 否 | 卡片自定义的还原检查，返回 `false` 时暂不显示还原选项 |
| `onStripChange(height)` | 否 | 顶端还原提示条出现或消失时调用，传入提示条高度 |
| `text` | 否 | 覆盖导出常量 `BARRIER_TEXT` 里的任意一句文字 |
| `errorPrefix` | 否 | 每个面板显示的短错误代码前缀（默认 `HR`，代码与 `community/game-turn-ux` 相同，例如 `HR-NO-CREDITS`） |

### 返回对象的成员

| 成员 | 说明 |
|---|---|
| `whenPlayable()` | 等当前环境满足 `needs` 里的所有功能后才 resolve；首次加载也会等对话记录旧进度查询（最多约 3 秒） |
| `mounted()` | 通知组件你的游戏画面已经放上页面 |
| `closeButton({ className, onClose })` | 返回一颗回到对话的按钮；点击后先跑 `onClose`，再关掉全页画面并收起游戏 |
| `offerRestore()` | 手动打开“从对话记录还原 / 开新的一局”弹窗 |
| `offerHistoryRestore()` | 手动显示顶端的还原提示条 |
| `blocked` | 当前是否有整页提示画面盖住游戏 |
| `restoreOffered` | 当前是否正在显示还原选项 |

## 常见问题

**提示画面盖的位置不对，或者没有撑满画面？**
检查传给 `root` 的元素有没有设 CSS `position: relative` 或 `position: absolute`。提示画面是靠它定位的。

**顶端的还原提示条挡到游戏页头怎么办？**
在 `root` 上设置 CSS 变量 `--hr-game-strip-top`（填入页头高度），提示条就会从页头下方开始显示。

**为什么关掉游戏后，输入栏上方没出现“回到游戏”？**
直接调用 `sdk.stage.close()` 不会发出 `stage:close` 事件，组件也就收不到关闭通知。改用 `barrier.closeButton()`，它会一并处理关闭和收尾。

**传了 `onNewGame` 之后，还需要自己做“没有存档”的画面吗？**
不用。传入 `onNewGame` 代表还原流程交给这个组件处理，卡片自己不要再显示“没有存档”面板，也不要在后台自动从对话记录还原。

**额外 AI 调用（`contexts`）失败时，会弹出提示弹窗吗？**
不会。提示弹窗只处理普通对话推进的 AI 回合。额外 AI 调用的结果请显示在卡片自己的状态栏里，而且只有确认结算为零积分时才标示为免费。

**游戏核心返回 `newer_progress` 或 `progress_unverified` 时怎么处理？**
这代表进度已上锁，组件会自动收起还原选项。这时卡片只要用纯文字提示玩家刷新页面即可，不要另外放刷新按钮。

**这个组件会影响页面上的其他样式吗？**
它只会在 `document.head` 加入一份全局样式表 `#hr-game-barrier-css`，配色大多从对话页的主题变量读取。
