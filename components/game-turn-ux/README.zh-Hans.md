# AI 回合状态条

用 `game-core` 做的游戏里，AI 行动时显示一行状态：谁在思考、还要等几秒、为什么失败，以及重试和换模型的按钮。没事的时候它会隐藏。

它也会处理失败：暂时的问题先自动重试，页面重新打开时核对上次没收到结果的回合，不会重复扣积分。AI 要做什么、轮到谁，由你的游戏决定。

**什么时候用**：用 `official/game-core` 跑 AI 回合的游戏。等待时想显示短句和小互动，用 `community/wait-stage`。游戏里没有 AI 回合就不需要它。

![用 game-turn-ux 显示的三种状态：思考中、倒数、失败后可以重试或换模型](media/cover.webp)

*用 game-turn-ux 显示的三种状态：思考中、倒数、失败后可以重试或换模型*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/game-turn-ux --dir my-game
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
hearthroom component add community/game-turn-ux --dir my-game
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
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createTurnUx } = await use('game-turn-ux');

  const game = createGame({
    id: 'turn-demo',
    saveVersion: 1,
    initial: () => ({ coins: 10 }),
    commands: {
      collect: {
        description: 'Take one coin',
        sources: ['player', 'model'],
        schema: { type: 'object', additionalProperties: false },
        validate: (state) => (state.coins > 0 ? null : 'No coins left'),
        apply(state) {
          state.coins -= 1;
          return [{ type: 'coin:taken' }];
        },
      },
    },
    steps: {
      slime: { version: 1, channel: 'context', context: 'starter', tool: 'collect', vars: (state) => ({ coins: state.coins }) },
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div></div><button style="min-height:44px"></button>';
  const [slot, button] = root.children;

  const render = () => {
    button.textContent = `拿一枚金币 · 还剩 ${game.state.coins}`;
    button.disabled = ux.getState().status !== 'ready' || game.state.coins === 0;
  };
  const ux = createTurnUx({ game, sdk, onStatusChange: () => queueMicrotask(render) });
  ux.renderBanner(slot);
  game.on('state:change', render);
  render();

  button.onclick = async () => {
    if (game.dispatch('collect', {}).ok) await game.save.checkpoint();
    if (game.state.coins > 0) await ux.execute([{ step: 'slime', actorLabel: '史莱姆' }]);
  };
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。`manifest` 是素材清单，交给 `game-core` 使用。`game-core` 在新建卡时就已经装好。

`steps` 登记 AI 可以做的一步：`context` 是 `my-game/contexts/` 里的 AI 配置文件，`tool` 是它要调用的指令，`vars` 是给它看的数据。示例用的 `starter` 和 `collect` 是新建卡时就有的；换成自己的指令时，`card.json` 的 `tools` 和 AI 配置文件的 `tools` 也要写上同样的名称。

AI 回合一定要用 `ux.execute()` 执行。直接调用 `game.turn.run()`，状态条不会有反应。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：一个按钮，写着还剩 10 枚。按一下，你拿一枚，AI 也拿一枚，剩 8 枚。本机预览的假 AI 回得太快，看不到“思考中”；预览命令改成 `hearthroom game preview my-game --serve --mode limited-run`，就会看到倒数和自动重试。

## API

### `createTurnUx(options)`

| 选项 | 默认 | 说明 |
|---|---|---|
| `game` | 必填 | `createGame` 创建的游戏。 |
| `sdk` | 无 | 用来读玩家的语言。没给时界面是英文。 |
| `onStatusChange(state)` | 无 | 状态改变时调用，倒数时每秒一次。用来停用操作按钮。 |
| `onSwitchModel(state)` | 无 | 给了才有“换模型”按钮。里面可以调用 `community/ai-player-roster` 的 `pickModel()`。 |
| `onSkip(state)` | 无 | 给了才有“跳过”按钮。在里面让游戏继续，例如由程序代替 AI 走一步。返回 `false` 会保留失败消息。 |
| `onOpenSlots()` | 无 | 给了才有“查看存档”按钮，游戏使用多个存档格时用。 |
| `autoRetry` | 见右 | 自动重试：`{ attempts: 2, toolFailures: 0, delaysMs: [1000, 3000] }`。`attempts` 是连接这类问题的次数，最多 5；`toolFailures` 是 AI 没有按规则行动时的次数。`false` 是全部关闭。 |
| `autoCheck` | `true` | 打开页面、切回标签页或恢复连接时，自动核对没收到结果的回合。 |
| `barrier` | `false` | 同时使用 `community/game-barrier` 时设 `true`，由它显示进度锁定和主对话的失败。没有装就不要开，否则这些情况不会显示。 |
| `dismissible` | `true` | 失败消息能不能关掉。 |
| `locale`、`copy`、`slotsCopy` | 玩家的语言 | 界面语言与文字。 |
| `errorPrefix` | `'HR'` | 错误代码的前缀，以大写英文字母开头，可含数字，最多 8 个字符。不合规定时会用 `HR`。 |
| `seatModel(state)` | 无 | 返回这位 AI 的模型名称，写进错误报告。 |

| 成员 | 说明 |
|---|---|
| `renderBanner(element)` | 把状态条放在这个元素最上方，返回移除用的函数。 |
| `await execute(steps)` | 执行 AI 回合，例如 `[{ step: 'slime', actorLabel: '史莱姆' }]`，可以连续好几步。当前不能执行时返回 `null`。 |
| `getState()` | 当前状态，见下表。 |
| `await retry()`、`stop()` | 重试、停止正在跑的回合。 |
| `await switchModel()`、`await skip()`、`dismiss()` | 等同按下对应的按钮。 |
| `await reconcile()`、`await recheck()`、`await continueFromSave()`、`refresh()` | 核对未确认的回合、重新检查进度、从存档接着玩、重新读取状态。 |
| `setInvalid(message)`、`clearInvalid()` | 显示、清除“内容还不完整”这类提示。 |
| `renderSlots(element, { onClose, label })` | 画出存档面板。游戏要用 `{ slots: true }` 创建。 |
| `reportText()`、`getRunLog()` | 错误报告的文字、这次执行了哪些步骤。 |
| `text`、`slotsText`、`locale` | 当前语言的文字。 |
| `dispose()` | 停用。画面要另外用 `renderBanner` 返回的函数移除。 |

`getState().status`：

| 值 | 意思 |
|---|---|
| `ready` | 可以行动。 |
| `running` | AI 正在行动。 |
| `rate_limited` | 调用太频繁，正在倒数。 |
| `invalid_input` | 显示你用 `setInvalid()` 给的提示。 |
| `insufficient` | 积分不足。 |
| `tool_unsupported` | 当前的模型不能用卡片工具，要换模型。 |
| `needs_reconcile` | 上一步还不知道结果，按“重试”会先核对。 |
| `locked` | 进度已经在别的页面更新，要刷新。 |
| `failed_uncharged`、`failed_charged` | 失败。前者没有扣积分；后者有扣，或还不确定有没有扣。 |

`createTurnUxCore(options)` 是没有画面的版本。另外导出 `STATUSES`、`TURN_ERRORS`、`TURN_TEXT`、`SLOT_TEXT`、`VERSION`，以及 `chargeOf`、`stepChargeOf`、`isToolFailure`、`turnLocale`、`errorCode`、`slotRows`、`slotFailure`。

## 错误处理

AI 失败、积分不足或调用太频繁时，`execute()` 不会抛错，请看 `getState()`。游戏设置不对或连接中断时，它会先更新状态条，再抛出错误，请用 `try` 捕获。

| 消息 | 原因与处理 |
|---|---|
| `game-turn-ux: game with turn.run and turn.pending is required` | 没有传 `game`，或传错东西。 |
| `renderSlots needs a game created with { slots: true }` | 游戏没有打开多个存档格。 |

失败时状态条会附上错误代码，玩家可以复制错误报告给你。报告里没有游戏内容和 AI 的回复。

**存档**

| 代码 | 意思 |
|---|---|
| `HR-SAVE-FULL` | 这局的存档放不下下一步。 |
| `HR-SAVE-WRITE` | 发送前存档没有写进去。 |
| `HR-SAVE-OFF` | 存档功能没有加载。 |
| `HR-SAVE-UNCHECKED` | 暂时无法确认进度。 |
| `HR-NEWER-SAVE` | 别的页面有更新的进度。 |
| `HR-UNSAVED` | 上次存档之后的回合接不回来，可以从存档接着玩。 |
| `HR-SLOTS-FULL` | 存档格都用完了。 |
| `HR-SLOT-BUSY`、`HR-SLOT-UNREADABLE`、`HR-SLOT-CHANGED` | 这一格还有一步在等结果、读不出来、被别的页面改过。 |

**发送之前**

| 代码 | 意思 |
|---|---|
| `HR-NOT-SENT` | 还没有发送就停下。最常见的是 `steps` 里没有这个步骤。 |
| `HR-NOT-READY`、`HR-BUSY` | 游戏还没加载完，或另一个回合正在跑。 |
| `HR-SWITCHED` | 玩家在发送前切换了对话。 |
| `HR-NO-CREDITS`、`HR-STEP-COST` | 积分不足、超过卡片设置的单步上限。 |
| `HR-RATE` | 调用太频繁。 |
| `HR-SIGNED-OUT` | 登录已失效。 |
| `HR-MODEL-TOOLS` | 当前的模型不能用卡片工具，换过模型才会出现“重试”。 |
| `HR-AI-OFF`、`HR-AI-UNAVAILABLE` | 额外的 AI 调用没有开启、找不到这个 AI 设置。 |
| `HR-CHATS-FULL`、`HR-CONTEXT-FULL` | AI 的对话记录满了、超过模型能读的长度。 |
| `HR-MSG-NOT-SENT` | 主对话的那一步没有发送。 |

**AI 的回复**

| 代码 | 意思 |
|---|---|
| `HR-AI-NO-MOVE` | AI 没有调用指定的指令。 |
| `HR-AI-BAD-MOVE` | AI 调用的内容不符合规则。 |
| `HR-AI-TOO-LONG`、`HR-AI-CUT-OFF` | 回复太长被截断、中途断掉。 |
| `HR-AI-FAILED`、`HR-LINE-DOWN` | 没有收到任何内容、模型暂时不能用。 |
| `HR-AI-STOPPED` | 玩家停止了，或对话被回溯。 |
| `HR-AI-BLOCKED` | 内容规范拦下了回复。 |

**结果不明与其他**

| 代码 | 意思 |
|---|---|
| `HR-NETWORK`、`HR-UNKNOWN`、`HR-NO-RECORD` | 没有收到结果。重试会先核对，没完成才重新发送。 |
| `HR-CONFLICT`、`HR-EXPIRED` | 和平台上的记录对不上、这一轮已经过期。 |
| `HR-CARD-UPDATED`、`HR-CARD-ERROR` | 卡片改过这一步、卡片发送的内容不被接受。 |
| `HR-OTHER` | 其他问题，报告里有原始代码。 |

## 限制与常见问题

**AI 没有按规则行动时，会自动重试吗？**
`game-core` 会先请它修正一次。还是不行就停下来，让玩家决定。想自动再试，设置 `autoRetry: { toolFailures: 1 }`，每次都会按用量扣积分。

**没有看到“换模型”按钮？**
要提供 `onSwitchModel`。失败消息里提到换模型时也是一样。

**AI 失败了，状态条却没有显示？**
步骤有写 `fallback` 时，会直接改走它，不当成失败。另外确认是用 `ux.execute()` 执行，也没有误开 `barrier`。

**关掉失败消息后，为什么又出现？**
那一步还没解决，刷新或读档后会再显示。重试、跳过，或让游戏继续就会消失。

**怎么让游戏自动一直进行？**
每次 `execute()` 之后看 `getState().status`，是 `'ready'` 才开始下一回合。倒数和自动重试时不要再调用。
