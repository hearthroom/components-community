# AI 玩家席位大厅

这个组件（`community/ai-player-roster`）替多人 AI 对战或合玩游戏卡画出开局大厅，也公开 `pickModel(seatId)` 让卡片在对局中随时打开单一席位的模型菜单（例如直接接 `community/game-turn-ux` 的 `onSwitchModel`）。玩家可以在开局前增减 AI 玩家、切换“纯观战（AI 对战）”模式，并帮每一位 AI 单独挑选模型和游玩风格。未单独指定的 AI 席位会跟随画面上方的全卡模型，切换上方模型时只会更新跟随席位，玩家单独挑好的模型会保留原样。

组件只负责开局大厅的座位和菜单，对局中的血量、徽章和“开始游戏”按钮仍由卡片自己画。五种语言（繁、简、英、日、韩）皆已内置，颜色跟随对话页主题。

**什么时候用**：适合有两位以上玩家或 AI 对手（例如桌游、派对推理、棋牌、多角色对战），而且想让玩家为各席 AI 指定不同模型或风格的游戏卡。如果游戏只有单一 AI 角色、没有座位概念，就不需要装。

![使用 community/ai-player-roster 呈现的开局大厅，可为各席 AI 挑选模型与游玩风格](media/preview.webp)

*使用 `community/ai-player-roster` 呈现的开局大厅，可为各席 AI 挑选模型与游玩风格*

## 安装

```sh
hearthroom component add community/ai-player-roster --dir my-game
hearthroom media manifest my-game
```

这个组件不依赖 `official/game-core`，但卡片需要在配置里声明各席对应的 `contexts`。跑完第二行后，在素材清单里给 `dist/index.mjs` 起个短键名（例如 `roster`）。

## 最小示例

```js
const { createRoster } = await import(url('roster'));

const roster = createRoster({
  sdk,
  minPlayers: 2,
  maxPlayers: 4,
  slots: [
    { seatId: 's1', contextId: 'bot-1', allowHuman: true },
    { seatId: 's2', contextId: 'bot-2' },
    { seatId: 's3', contextId: 'bot-3' },
    { seatId: 's4', contextId: 'bot-4' },
  ],
  personas: [
    { id: 'bold', label: '激进', hint: '喜欢冒险抢攻', promptVars: { style: 'aggressive' } },
    { id: 'calm', label: '稳健', hint: '先守后攻', promptVars: { style: 'cautious' } },
  ],
  onChange: (state) => {
    startButton.disabled = state.seats.filter((s) => s.kind !== 'empty').length < 2;
  },
});

await roster.mount(document.querySelector('#lobby'));
// 搭配 community/game-turn-ux 的 onSwitchModel 只换失败那一席：
// const picked = await roster.pickModel(failedSeatId, { title: '换模型' });
// 开局时为每席取得提示词变量：const vars = roster.seatVars('s2');
// 离开大厅时清理：roster.unmount();
```

## API

### `createRoster(config)`

创建大厅控制器并返回冻结对象。

| 参数 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `slots` | 是 | — | 座位清单 `[{ seatId, contextId?, allowHuman? }]` |
| `personas` | 是 | — | 风格清单 `[{ id, label, hint?, promptVars? }]`；只有 `label` 和 `hint` 会显示给玩家，`promptVars` 不会进画面或无障碍文字 |
| `minPlayers`、`maxPlayers` | 是 | — | 开局人数下限和上限 |
| `sdk` | 否 | `null` | 用来读取语系并向环境获取可用模型列表 |
| `container` | 否 | `null` | 不挂载大厅、单独调用 `pickModel()` 时的默认定位容器 |
| `requiresTools` | 否 | `false` | 设为 `true` 时禁用不支持工具调用的模型 |
| `defaultActiveBots` | 否 | `1` | 初始化时启用的 AI 席数 |
| `allowSpectate` | 否 | `true` | 是否显示“纯观战（AI 对战）”开关 |
| `onChange(state)` | 否 | — | 座位、观战、模型或风格变动时调用 |
| `locale`、`copy` | 否 | 自动检测 | 指定语系或覆盖 `ROSTER_TEXT` 里的任意字符串 |

### 返回对象与其他导出

| 成员 | 说明 |
|---|---|
| `mount(el)`、`unmount()` | 把大厅画到容器 `el` 里，或收起并清理监听 |
| `getState()` | 返回 `{ spectating, seats }`；每席包含 `seatId`、`kind`（`'human' \| 'bot' \| 'empty'`）、`contextId`、`name`、`modelKnown`、`modelId`、`modelName`、`modelLane`、`thinkingDepth`、`thinkingDepthLabel`、`personaId`、`error` |
| `addBot()`、`removeBot(seatId)` | 新增或移除 AI 席位 |
| `setSpectating(on)` | 切换纯观战模式（开启时 1 号席会转成可选模型的 AI 席） |
| `setSeatModel(seatId, modelId \| null)` | 指定某席的模型，传 `null` 回到跟随上方模型 |
| `setSeatPersona(seatId, personaId)` | 指定某席的游玩风格 |
| `markSeatError(seatId, code \| null)` | 标记或清除该席的模型错误（例如 `'MODEL_UNSUPPORTED'`） |
| `syncFromHost()` | 从舞台读回每一席的模型、推理深度与名称；页面刚打开、舞台还答不了的席位会自己隔一会儿再读。返回 `{ ok }` |
| `seatVars(seatId)` | 获取该席对应风格的 `promptVars`，供卡片发 AI 调用用 |
| `pickModel(seatId, options?)` | 让玩家为单一 AI 席位选模型，只改该席的 context。`sdk.capabilities().modelPicker` 为 true 时打开舞台原生的模型菜单（系列、线路、推理深度）；否则打开组件自己的菜单，按系列分组、同一模型的线路收在模型下面（不需先 `mount()`）。请在玩家的点击里调用。返回 `{ ok, cancelled, seatId, contextId, modelId, modelName, lane, thinkingDepth?, thinkingDepthLabel?, error }`，`thinkingDepth` 来自舞台菜单；可传 `{ container?, title?, opener? }` |
| `randomizeSeatModels()` | 随机为每个 AI 席位分配模型：每个系列各抽一个之后才重复系列，同一模型的多条线路只算一次，设了 `requiresTools` 时不抽不能调用工具的模型。返回 `{ ok, picks, error? }` |
| `clearSeatModels()` | 让所有 AI 席位改回跟随上方模型 |
| `listModels(seatId)` | 读取该席可选的模型列表 |
| `createRosterCore`、`groupModels`、`rosterView`、`modelMenuView`、`ROSTER_TEXT`、`rosterLocale`、`rosterCopy` | 无界面核心和辅助工具 |

## 常见问题

**玩家从画面上方换了全卡模型，个别 AI 席位选好的模型会被清掉吗？**
不会。未单独指定的“跟随”席会换成新的模型，玩家单独挑好的席位会保留原样。想让某席回到跟随，打开该席的模型菜单选第一行“跟随上方模型”即可。

**风格的 `promptVars` 会暴露给玩家看到吗？**
不会。画面和无障碍属性只会显示你明写在 `personas` 里的 `label` 和 `hint`，`promptVars` 只通过 `seatVars(seatId)` 返回给卡片代码使用。

**不在画面上挂载整套开局大厅，也能只帮失败的那一席开模型菜单吗？**
可以。创建时传入各 AI 席位 `slots`（可搭配 `container: root` 和 `defaultActiveBots`），在 `game-turn-ux` 的 `onSwitchModel` 调用 `await roster.pickModel(seatId, { title })` 即可；菜单用 `sdk.context.models` 完整目录按系列分组，选定后只对该席 context 执行 `setModel`。

**某席选的模型在实际调用时被拒绝怎么办？**
调用 `roster.markSeatError(seatId, 'MODEL_UNSUPPORTED')`，该席的模型标签就会加上红框和更换提示，玩家换成别的模型成功后会自动清除。
