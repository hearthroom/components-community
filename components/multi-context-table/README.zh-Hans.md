# 多 AI 各自记忆

让多位 AI 坐在同一桌，各自只记得自己看到、听到的事。你把每件事记下来并标明谁看得到，轮到某一位时，它只会收到上次之后、自己看得到的新内容。这样卧底不会说出不该知道的事，对局变长也不用每次重新发送全部记录。

它只管谁知道什么，发言顺序和胜负由你的游戏规则决定。

**什么时候用**：狼人杀、卧底、谈判桌这类各有秘密的多人游戏。只有一位 AI，或大家看到的都一样时不需要。

![同一桌的两位 AI 看到不同的记录，只有 AI 1 知道秘密](media/cover.webp)

*同一桌的两位 AI 看到不同的记录，只有 AI 1 知道秘密*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/multi-context-table --dir my-game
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
hearthroom component add community/multi-context-table --dir my-game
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

这个示例有两位 AI，要多准备几个文件。

新建 `my-game/contexts/ai-1.json`；再复制一份叫 `ai-2.json`，把里面的 `ai-1` 改成 `ai-2`、`AI 1` 改成 `AI 2`。每位 AI 要有自己的文件，`history` 要是 `append`，它才会记得自己之前的回合：

```json
{ "id": "ai-1", "name": "AI 1", "preset": "contexts/table.preset.json", "history": "append", "assembly": "platform", "playerLore": "deny", "playerPersona": "omit", "tools": ["speak"] }
```

新建 `my-game/contexts/table.preset.json`，两位 AI 共用这份指示：

```json
{
  "schemaVersion": "hearthroom.st-preset.v1",
  "st": {
    "prompts": [
      { "identifier": "main", "role": "system", "content": "You are one player at a table. The input is JSON: delta lists what you have heard since your last turn. Answer in character by calling speak once, with one or two sentences in the language of the other players." },
      { "identifier": "chatHistory", "marker": true },
      { "identifier": "input", "role": "user", "content": "{{lastUserMessage}}" }
    ],
    "prompt_order": [{ "character_id": 0, "order": [{ "identifier": "main", "enabled": true }, { "identifier": "chatHistory", "enabled": true }, { "identifier": "input", "enabled": true }] }]
  },
  "selection": { "profileId": 0 }
}
```

把下面这个工具放进 `my-game/card.json` 的 `tools` 数组，接在原有的 `collect` 后面：

```json
{
  "name": "speak",
  "description": "Say one or two sentences to the table.",
  "schema": {
    "type": "object",
    "additionalProperties": false,
    "required": [
      "text"
    ],
    "properties": {
      "text": {
        "type": "string",
        "maxLength": 200
      }
    }
  }
}
```

**3. 新建 `my-game/assets/game/main.mjs`，粘贴这段代码。**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createTableState, attachTable, defineTableStep, deriveRunId } = await use('multi-context-table');

  const speak = {
    type: 'object', additionalProperties: false, required: ['text'],
    properties: { text: { type: 'string', maxLength: 200 } },
  };
  const seatStep = (seatId, context) => defineTableStep({ seatId, context, tool: 'speak', purpose: 'speak' });

  const game = createGame({
    id: 'table-demo',
    saveVersion: 1,
    initial(seed) {
      const state = {
        table: createTableState({
          runId: deriveRunId(seed, 1),
          seats: [
            { seatId: 's1', isHuman: true, label: '你', channels: ['public'] },
            { seatId: 's2', isHuman: false, contextId: 'ai-1', label: 'AI 1', channels: ['public', 'secret'] },
            { seatId: 's3', isHuman: false, contextId: 'ai-2', label: 'AI 2', channels: ['public'] },
          ],
        }),
      };
      attachTable(state.table).pushEvent({ round: 1, phase: 'day', channel: 'secret', speaker: 'system', text: '只有你知道：钥匙在花盆底下。' });
      return state;
    },
    commands: {
      say: {
        description: 'The player speaks to the whole table',
        sources: ['player'],
        schema: speak,
        apply(state, { text }) {
          attachTable(state.table).pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 's1', text });
          return [{ type: 'table:said' }];
        },
      },
      turnOf: {
        description: 'Give the turn to one AI seat',
        sources: ['system'],
        schema: { type: 'object', additionalProperties: false, required: ['seat'], properties: { seat: { type: 'string' } } },
        apply(state, { seat }) {
          attachTable(state.table).beginSeatTurn(seat);
          return [{ type: 'table:turn' }];
        },
      },
      speak: {
        description: 'The AI seat whose turn it is speaks',
        sources: ['model'],
        schema: speak,
        apply(state, { text }) {
          const table = attachTable(state.table);
          table.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: table.requireActiveSeat(), text });
          table.endSeatTurn({ advanceCursor: true });
          return [{ type: 'table:said' }];
        },
      },
    },
    steps: { speak_s2: seatStep('s2', 'ai-1'), speak_s3: seatStep('s3', 'ai-2') },
  }, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<ul></ul><button data-seat="s2">AI 1</button> <button data-seat="s3">AI 2</button><h3>他们各自听到什么</h3><p id="s2"></p><p id="s3"></p>';
  const $ = (q) => root.querySelector(q);

  const draw = () => {
    const table = attachTable(game.state.table);
    $('ul').replaceChildren(...table.publicView().events.map((event) => {
      const line = document.createElement('li');
      line.textContent = `${event.speaker}: ${event.text}`;
      return line;
    }));
    for (const seat of ['s2', 's3']) {
      $('#' + seat).textContent = `${table.getSeat(seat).label}: ${table.getPrivateTranscript(seat).map((event) => event.text).join(' / ')}`;
    }
  };
  game.on('state:change', draw);

  for (const button of root.querySelectorAll('button')) {
    button.onclick = async () => {
      const { seat } = button.dataset;
      game.dispatch('turnOf', { seat }, { source: 'system' });
      await game.turn.run([attachTable(game.state.table).buildTurnStep(seat, { step: 'speak_' + seat })]);
    };
  }

  if (!(await game.save.restore())) {
    game.save.startNew();
    game.dispatch('say', { text: '大家早，昨晚有人听到声音吗？' });
  }
  draw();
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：最上面是大家都看得到的发言，接着是两个按钮。按“AI 1”或“AI 2”，那一位就会发言。下方“他们各自听到什么”里，AI 1 的记录多了一句钥匙的秘密，AI 2 没有。这一区是为了让你看清楚差别，正式游戏不要显示。预览里的 AI 是模拟的，发言固定是“preview”，不花积分。

## API

### 创建

| 函数 | 说明 |
|---|---|
| `createTableState({ runId, seats, limits })` | 创建一桌的数据，放进 `game-core` 的开局状态。每个座位有 `seatId`、`isHuman`、`label`、`channels`，AI 座位另外要有 `contextId`。 |
| `attachTable(state.table)` | 获取操作这一桌的对象。每个动作里都要重新获取。 |
| `defineTableStep({ seatId, context, tool, purpose, … })` | 创建这个座位的 AI 步骤，放进 `steps`。 |
| `deriveRunId(seed, matchNo)` | 生成这一局的编号。不要自己写死，否则新的一局会接到旧记忆。 |

### 记录与发言

| 成员 | 说明 |
|---|---|
| `pushEvent({ round, phase, channel, speaker, text })` | 记下一件事。有这个频道的座位看得到；`visibleTo` 可以直接指定座位。 |
| `pushThought(seatId, { round, phase, text })` | 记下只有这个座位知道的想法。 |
| `recordVote({ round, voter, target, privateReason })`、`getVotes(round)` | 记下、读取公开投票，`target` 是 `null` 表示弃票。 |
| `beginSeatTurn(seatId)` | 轮到这个 AI 座位。 |
| `requireActiveSeat()` | 在 AI 用的动作里获取现在是谁，不要相信 AI 自己报的座位。 |
| `endSeatTurn({ advanceCursor: true })` | 这一轮完成，下次只给它更新的内容。用备用结果时传 `false`。 |
| `buildTurnStep(seatId, { step, input })` | 生成给 `game.turn.run` 的步骤。 |

### 读取与管理

| 成员 | 说明 |
|---|---|
| `publicView()` | 只有公开发言、投票和座位状态，画面用这个。 |
| `getPrivateTranscript(seatId)` | 某个座位知道的全部，赛后回顾用。 |
| `getSeats()`、`getAliveSeats()`、`validateSeatTarget(…)` | 读取座位，检查 AI 选的对象能不能选。 |
| `eliminateSeat(seatId)`、`setSeatChannels(seatId, channels)` | 出局；改变之后看得到的频道。 |
| `resetRun(runId)`、`branchRun(runId)` | 开新的一局；加载存档后换新编号接着玩。 |
| `snapshot()`、`restore(data)` | 导出、还原。放在 `game-core` 状态里时不用自己做。 |

搭配 `community/ai-player-roster` 时，用 `seatsFromRoster(roster)` 直接生成座位。

`limits` 可以调整保留的量：`maxEvents`（120）、`maxStateBytes`（32768）、`maxTextChars`（240）、`maxThoughtChars`（160）。超过时从最旧的开始移除，太长的文字会截断。

直播式的共用记录（`tableChannel`、`pushBrief`、`channelOutbox`）、测试用的检查函数和其他选项，见[开发说明](https://github.com/hearthroom/components-community/blob/main/components/multi-context-table/AGENTS.md)（英文）。

## 错误处理

用法不对时会直接抛错，动作里抛出的错会让这个动作不生效：

| 消息 | 原因与处理 |
|---|---|
| `seats must list at least one seat` | 没有座位。 |
| `seat … needs boolean isHuman` | 每个座位都要写 `isHuman: true` 或 `false`。 |
| `no active seat turn in progress — call beginSeatTurn(seatId)…` | 没有先调用 `beginSeatTurn`。 |
| `human seat "…" does not run an AI turn` | 真人座位不能叫 AI 发言。 |
| `eliminated seat "…" cannot begin an AI turn` | 这个座位已经出局。 |
| `StepDef must set replay: "none"…` | 步骤请用 `defineTableStep` 创建。 |

**更新旧卡时出现 `conflicting sources for game-core`**：1.5.1 以前的版本用的是社区版核心，和现在的不能并存。依次执行下面三行就好。在这之前卡片没有被改动，照常能用。

```sh
hearthroom component remove community/multi-context-table --dir my-game
hearthroom component remove community/game-core --dir my-game
hearthroom component add community/multi-context-table --dir my-game
```

## 限制与常见问题

**AI 还是说出了不该知道的事？**
先用 `getPrivateTranscript(seatId)` 看它到底收到什么。常见原因是频道给错，或把秘密写进共用的指示里。

**每位 AI 都要有自己的文件吗？**
对，`contexts/` 里每位一份。指示可以共用同一份 preset。

**玩家看得到秘密吗？**
画面只用 `publicView()` 就不会显示。但整份状态在玩家的浏览器里，懂技术的人找得到，不要放一旦被看到就会坏事的内容。

**对局很长时，AI 会忘记开头吗？**
这里只保留最近的 120 件事，但 AI 自己的对话记录还在。重要的事可以在新的一天再记一次。
