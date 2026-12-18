# 回合阶段与冷却状态机

这个组件（`community/game-fsm`）提供有限状态机（把游戏拆成明确阶段、规定哪个阶段能执行哪些操作与条件转移）与回合冷却计时器，而且全程使用纯 JSON 数据、不藏闭包状态。AI 行动中或胜负已分时会自动锁住不该触发的指令，存档与重播哈希 100% 一致。

**什么时候用**：适合有明确回合阶段（例如抽牌、玩家行动、敌方反击、结算）、条件式胜负分支，或需要记录技能冷却与状态持续回合的游戏卡。标题、暂停、结算与加载画面改用 `community/game-flow-shell`；确定性抽牌与随机工具改用 `community/game-rng-kit`；毫秒级受击顿帧与画面反馈改用 `community/game-juice`。

![community/game-fsm 回合阶段流转与冷却计时概念图](media/cover.webp)

*`community/game-fsm` 回合阶段流转与冷却计时概念图*

## 安装

```sh
hearthroom component add community/game-fsm --dir my-game
hearthroom media manifest my-game
```

文件会放在 `assets/components/community/game-fsm@<版本>/`。素材清单默认用路径当键名，建议给 `dist/index.mjs` 起一个短键名（例如 `game-fsm`），以后升级组件就不必改代码。

## 最小示例

```js
const { defineFsm, createTimers, setTimer, isTimerReady, tickTimers } = await import(url('game-fsm'));

const combatFsm = defineFsm({
  initial: 'player',
  states: {
    player: {
      allowedCommands: ['fireball', 'end_turn'],
      on: {
        CAST: [
          { target: 'victory', guard: (state) => state.enemyHp <= 0 },
          { target: 'player' },
        ],
        END_TURN: 'enemy',
      },
    },
    enemy: {
      allowedCommands: ['enemy_act'],
      on: {
        RESOLVED: [
          { target: 'defeat', guard: (state) => state.hp <= 0 },
          { target: 'player' },
        ],
      },
    },
    victory: {},
    defeat: {},
  },
});

const gameDef = {
  id: 'harbor-duel',
  saveVersion: 1,
  initial: () => ({ phase: combatFsm.initial, hp: 20, enemyHp: 18, timers: createTimers() }),
  commands: {
    fireball: {
      schema: { type: 'null' },
      validate: (state) =>
        combatFsm.validateCommand(state.phase, 'fireball') ||
        (!isTimerReady(state.timers, 'fireball') ? '火球术冷却中' : null),
      apply(draft) {
        draft.enemyHp = Math.max(0, draft.enemyHp - 9);
        setTimer(draft.timers, 'fireball', 3);
        draft.phase = combatFsm.transition(draft.phase, 'CAST', draft);
        return [{ type: 'combat:fireball', phase: draft.phase }];
      },
    },
    end_turn: {
      schema: { type: 'null' },
      validate: (state) => combatFsm.validateCommand(state.phase, 'end_turn'),
      apply(draft) {
        draft.phase = combatFsm.transition(draft.phase, 'END_TURN', draft);
        return [{ type: 'phase:enemy' }];
      },
    },
    enemy_act: {
      schema: { type: 'null' },
      validate: (state) => combatFsm.validateCommand(state.phase, 'enemy_act'),
      apply(draft) {
        draft.hp = Math.max(0, draft.hp - 5);
        const expired = tickTimers(draft.timers);
        draft.phase = combatFsm.transition(draft.phase, 'RESOLVED', draft);
        return [{ type: 'combat:enemy', expired, phase: draft.phase }];
      },
    },
  },
};
```

`url(key)` 从卡片的素材清单获取地址，`gameDef` 可直接传给 `official/game-core` 的 `createGame`。

## API

### `defineFsm(definition)`

启动时验证所有阶段、转移目标与条件函数（`guard`），拒绝保留键名并返回无可变状态的冻结状态机对象。每个阶段可设置 `allowedCommands`（支持 `'*'` 万能许可）与 `on` 事件表（字符串目标、单个 `{ target, guard }`，或按顺序取第一个通过条件的分支数组）。

### 状态机对象的成员

| 方法／属性 | 说明 |
|---|---|
| `initial`、`phases` | 初始阶段名称与所有已声明阶段的冻结列表 |
| `hasPhase(phase)` | 判断 `phase` 是否为已声明阶段 |
| `can(phase, event, state?)` | 检查某阶段触发 `event` 时是否有条件通过的合法转移 |
| `transition(phase, event, state?)` | 返回下一个阶段名称；非法阶段、非法事件或条件均未通过时抛出错误 |
| `allowsCommand(phase, cmd)` | 检查 `cmd` 在 `phase` 是否允许执行（适合界面决定按钮是否禁用） |
| `allowedCommands(phase)` | 返回该阶段允许指令的新数组副本 |
| `validateCommand(phase, cmd)` | 合法返回 `null`，不合法返回错误信息，可直接接上 `game-core` 的 `command.validate` |
| `availableEvents(phase, state?)` | 返回当下条件均通过的可用事件列表 |
| `isTerminal(phase)` | 该阶段没有任何外出转移（例如胜负终局）时返回 `true` |

### 回合冷却与计时器函数

| 函数 | 说明 |
|---|---|
| `createTimers(initial?)` | 建立纯 JSON 计时表（`Record<string, number>`），自动略过 0 值 |
| `setTimer(timers, key, turns)` | 设置正整数回合倒数；设为 `0` 会直接清除该键 |
| `getTimer(timers, key)` | 获取剩余回合数（未设置或已归零返回 `0`） |
| `isTimerReady(timers, key)` | 剩余回合为 `0` 时返回 `true` |
| `clearTimer(timers, key)` | 立即移除指定计时键，若原本存在则返回 `true` |
| `tickTimers(timers, delta = 1)` | 所有进行中计时扣除 `delta` 回合，移除到期键并按字典序确定性返回刚到期的键名 |

## 常见问题

**为什么状态机不自己把 `currentPhase` 存在对象里？**
`official/game-core` 会把整份 `game.state` 序列化存档并在重播时验证哈希。把 `phase` 与 `timers` 留在 `game.state` 里、让状态机本身保持无状态，存档还原和回溯就永远不会与内存脱钩。

**可以在 `guard` 里调用 `Math.random()` 或改动 `state` 吗？**
不要这样做。`guard` 应该只读取传入的 `state` 返回布尔值，随机数与状态修改一律放在 `game-core` 的指令 `apply` 里，才能确保重播哈希一致。

**`tickTimers` 为什么会按字典序返回到期键名，并且自动删掉归零的键？**
自动删除 0 值键可保持存档精简且与未设置状态完全同构；按字典序返回到期列表则保证不同引擎下事件顺序完全确定。

**可以用来做 300 毫秒的攻击前摇或画面震动计时吗？**
不适合。这个组件只管回合数等离散整数步进；实时帧率动画、顿帧或震动请改用 `community/game-juice`。
