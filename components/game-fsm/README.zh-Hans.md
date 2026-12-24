# 回合阶段与冷却

管理游戏现在是哪个阶段、这个阶段可以做什么，以及技能还要等几回合。你先写好有哪些阶段、怎么切换，它就能拦下不该出现的操作。

它只做判断，不画画面，也不帮你记住当前的阶段；阶段和冷却都放在你的游戏状态里，跟着一起存档。

**什么时候用**：有固定流程的回合制游戏，例如“抽牌、行动、敌人回合”，或技能用过要等几回合。只有一种画面、随时都能按的小游戏不需要它。冷却是按回合计算的，要用秒数倒数，请自己计时。

![用 game-fsm 控制的回合阶段：只有现在能用的操作会亮起来，重击还在冷却](media/cover.webp)

*用 game-fsm 控制的回合阶段：只有现在能用的操作会亮起来，重击还在冷却*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/game-fsm --dir my-game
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
hearthroom component add community/game-fsm --dir my-game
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
  const { defineFsm, createTimers, setTimer, getTimer, isTimerReady, tickTimers } = await use('game-fsm');

  const phases = defineFsm({
    initial: 'player',
    states: {
      player: { allowedCommands: ['attack', 'slam'], on: { NEXT: 'enemy' } },
      enemy: { allowedCommands: ['enemyTurn'], on: { NEXT: 'player' } },
    },
  });

  const command = (name, check, apply) => ({
    description: name,
    schema: { type: 'object', additionalProperties: false },
    validate: (state) => phases.validateCommand(state.phase, name) ?? check(state),
    apply(state) {
      apply(state);
      state.phase = phases.transition(state.phase, 'NEXT', state);
      return [{ type: name }];
    },
  });

  const game = createGame({
    id: 'fsm-demo',
    saveVersion: 1,
    initial: () => ({ phase: phases.initial, enemyHp: 30, cooldowns: createTimers() }),
    commands: {
      attack: command('attack', () => null, (state) => { state.enemyHp -= 3; }),
      slam: command('slam', (state) => (isTimerReady(state.cooldowns, 'slam') ? null : '重击还在冷却'), (state) => {
        state.enemyHp -= 9;
        setTimer(state.cooldowns, 'slam', 2);
      }),
      enemyTurn: command('enemyTurn', () => null, (state) => { tickTimers(state.cooldowns); }),
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<h2></h2><p></p><button data-do="attack">攻击</button> <button data-do="slam">重击</button> <button data-do="enemyTurn">敌人行动</button><p></p>';
  const [title, info, , , , note] = root.children;

  const names = { player: '玩家回合', enemy: '敌人回合' };
  const render = () => {
    title.textContent = names[game.state.phase];
    info.textContent = `敌人体力 ${game.state.enemyHp} · 重击 ${getTimer(game.state.cooldowns, 'slam')}`;
  };
  game.on('state:change', render);
  for (const button of root.querySelectorAll('button')) {
    button.style.minHeight = '44px';
    button.onclick = () => {
      const result = game.dispatch(button.dataset.do, {});
      if (result.ok) game.save.checkpoint();
      note.textContent = result.ok ? '' : result.error;
    };
  }
  render();
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。`manifest` 是素材清单，交给 `game-core` 使用。`game-core` 在新建卡时就已经装好。

重点有三个：`validateCommand` 在操作前检查阶段，`transition` 换到下一个阶段，`tickTimers` 让冷却少一回合。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：标题是“玩家回合”。按“重击”，敌人体力变成 21，换成敌人回合；这时按“攻击”，下方会出现一行英文，说明这个阶段不能用。按“敌人行动”回到玩家回合，再按“重击”会显示还在冷却。

## API

### 阶段

`defineFsm({ initial, states })` 创建流程。`initial` 是第一个阶段，`states` 写每个阶段：

| 字段 | 说明 |
|---|---|
| `allowedCommands` | 这个阶段能用的操作名称。写 `['*']` 是全部都能用，不写就全部不能用。 |
| `on` | 发生什么事件会换到哪个阶段，例如 `{ NEXT: 'enemy' }`。 |

换阶段可以加条件：`{ target: 'win', guard: (state) => state.enemyHp <= 0 }`。给一个列表时，从上到下用第一个符合条件的。

| 成员 | 说明 |
|---|---|
| `validateCommand(phase, name)` | 可以用返回 `null`，不行返回原因。直接放在 `game-core` 指令的 `validate` 里。 |
| `transition(phase, event, state)` | 返回下一个阶段的名称，不能换就抛错。 |
| `can(phase, event, state)` | 能不能换，返回 `true` 或 `false`。 |
| `allowsCommand(phase, name)`、`allowedCommands(phase)` | 某个操作能不能用、能用的操作有哪些，用来开关按钮。 |
| `availableEvents(phase, state)` | 现在可以发生的事件。 |
| `hasPhase(name)`、`isTerminal(phase)` | 有没有这个阶段、是不是最后一个阶段（没有下一步）。 |
| `initial`、`phases` | 第一个阶段、全部阶段的名称。 |

### 冷却与倒数

冷却是普通对象，例如 `{ slam: 2 }`，时间到了就会移除。`setTimer`、`tickTimers` 和 `clearTimer` 会直接修改它。

| 函数 | 说明 |
|---|---|
| `createTimers(initial?)` | 创建一份。 |
| `setTimer(timers, key, turns)` | 设置要等几回合，0 是清除。 |
| `getTimer(timers, key)` | 还剩几回合，没有就是 0。 |
| `isTimerReady(timers, key)` | 可以用了没有。 |
| `tickTimers(timers, turns?)` | 全部减少，默认 1 回合。返回这次到期的名称。 |
| `clearTimer(timers, key)` | 立刻移除，有移除到就返回 `true`。 |

## 错误处理

流程写错时，`defineFsm` 会立刻抛出 `TypeError`：

| 消息 | 原因与处理 |
|---|---|
| `FSM initial phase "…" must exist in states` | `initial` 写的阶段不存在。 |
| `Transition from "…" on "…" points to unknown target "…"` | 要换过去的阶段名称写错。 |
| `Transition guard on "…" must be a function` | `guard` 要是函数。 |
| `… cannot use reserved property name "…"` | 不能用 `constructor` 这类名称。 |

使用时会抛出的错误：

| 消息 | 原因与处理 |
|---|---|
| `Event "…" is not allowed in phase "…"` | 这个阶段没有这个事件。先用 `can()` 检查。 |
| `Transition from "…" on "…" blocked by guard` | 条件不符合。 |
| `Unknown phase "…"` | 传进来的阶段不存在，常见原因是状态里忘了存 `phase`。 |
| `Timer turns must be a non-negative safe integer` | 回合数要是 0 以上的整数。 |
| `timers must be a plain object` | 冷却数据不见了，或传错东西。 |

`validateCommand`、`can` 和 `allowsCommand` 不会抛错。

## 限制与常见问题

**阶段要存在哪里？**
放在游戏状态里，例如 `state.phase`。这个组件不会记住它，所以读档和重播都能回到正确的阶段。

**冷却设 2，实际要等多久？**
看你在哪里调用 `tickTimers`。示例在敌人行动时减 1，所以重击之后，隔一个玩家回合就能再用。

**`guard` 里可以用随机吗？**
不要。它可能被调用很多次，重播时结果会不一样。先在指令里用 `rng` 决定好，存进状态，再让 `guard` 读。

**玩家看到英文的原因怎么办？**
`validateCommand` 的原因是给开发时看的。画面上请用 `allowsCommand` 关掉按钮，或自己写提示。
