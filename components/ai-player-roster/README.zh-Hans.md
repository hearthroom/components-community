# 开局座位表

开局前的座位列表：玩家坐哪一席、要几位 AI、每位 AI 用什么模型和风格，也可以让全部座位都是 AI，自己在旁边看。

它只安排座位，不会开始游戏，也不会调用 AI。座位和风格不会存档，重新打开就回到默认；模型的选择由平台记住。

**什么时候用**：有好几位 AI 一起玩的桌游、牌局或推理局。只有一位 AI 对手，或玩家不需要挑模型时，不需要它。

![用 ai-player-roster 显示的开局座位，每位 AI 可以选模型与风格](media/cover.webp)

*用 ai-player-roster 显示的开局座位，每位 AI 可以选模型与风格*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/ai-player-roster --dir my-game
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
hearthroom component add community/ai-player-roster --dir my-game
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

**再新建两个文件，每位 AI 一个。** `my-game/contexts/bot-2.json`：

```json
{ "id": "bot-2", "name": "AI 2", "preset": "contexts/starter.preset.json", "history": "none" }
```

`my-game/contexts/bot-3.json` 照样写，把 `2` 都换成 `3`。`starter.preset.json` 是建卡时就有的文件；正式的卡片请给每位 AI 写自己的设定，可以用 `community/context-kit` 生成。

**3. 新建 `my-game/assets/game/main.mjs`，粘贴这段代码。**

```js
export async function start({ sdk, use }) {
  const { createRoster } = await use('ai-player-roster');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div></div><button style="min-height:44px">开始</button><p></p>';
  const [lobby, begin, note] = root.children;

  let bots = '';
  const roster = createRoster({
    sdk,
    minPlayers: 2,
    maxPlayers: 3,
    slots: [
      { seatId: 's1' },
      { seatId: 's2', contextId: 'bot-2' },
      { seatId: 's3', contextId: 'bot-3' },
    ],
    personas: [{ id: 'bold', label: '大胆' }, { id: 'calm', label: '冷静' }],
    onChange: (state) => {
      begin.disabled = state.seats.filter((seat) => seat.kind !== 'empty').length < 2;
      // AI 席名单变了才重读模型，避免无限循环
      const now = state.seats.filter((seat) => seat.kind === 'bot').map((seat) => seat.seatId).join();
      if (now !== bots) {
        bots = now;
        queueMicrotask(() => roster.syncFromHost());
      }
    },
  });

  await roster.mount(lobby);
  begin.onclick = () => {
    note.textContent = roster.getState().seats.map((seat) => `${seat.seatId}: ${seat.kind}`).join(' / ');
  };
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：两个座位：你和 AI 1。可以按“加入 AI 玩家”加第三席、给 AI 换风格和模型。按“开始”，下方列出当前的座位安排。

## API

### `createRoster(config)`

| 选项 | 默认 | 说明 |
|---|---|---|
| `slots` | 必填 | 座位列表：`{ seatId, contextId, allowHuman }`。有 `contextId` 的座位才能放 AI。玩家坐第一席，要换位置就把要坐的那一席设成 `allowHuman: true`、第一席设成 `false`。最多一位真人。 |
| `minPlayers`、`maxPlayers` | 必填 | 人数下限与上限。 |
| `personas` | 必填 | 风格：`{ id, label, hint, promptVars }`，可以是空数组。 |
| `sdk` | 无 | 用来读取与更换模型。 |
| `defaultActiveBots` | `1` | 一开始有几位 AI。 |
| `allowSpectate` | `true` | 要不要有观战开关。 |
| `requiresTools` | `false` | 游戏需要 AI 使用卡片工具时设 `true`，不支持的模型会停用。只对组件自己的菜单有效。 |
| `locale`、`copy` | 玩家的语言 | 界面语言与文字。 |
| `onChange(state)` | 无 | 座位改变时调用。创建时每放进一位 AI 也会调用一次。 |

座位与画面：

| 成员 | 说明 |
|---|---|
| `await mount(element)` | 画出座位列表，会清空这个元素原本的内容。 |
| `getState()` | `{ spectating, seats }`。每一席有 `seatId`、`kind`（`human`、`bot`、`empty`）、`name`、`modelName`、`personaId` 等。 |
| `addBot(seatId?)`、`removeBot(seatId)` | 加入或移除 AI，成功返回 `true`。 |
| `setSpectating(on)`、`setSeatPersona(seatId, personaId)` | 切换观战、换风格。 |
| `seatVars(seatId)` | 这位 AI 的风格数据，调用 AI 时一起传过去。 |
| `markSeatError(seatId, code)` | 在座位上标示“这个模型不能玩这一步”，传 `null` 清除。 |
| `unmount()` | 收起画面并停用，之后不能再用。 |

模型（都要 `await`）：

| 成员 | 说明 |
|---|---|
| `syncFromHost()` | 重新读取每位 AI 当前的模型。 |
| `pickModel(seatId)` | 打开模型菜单，玩家选完才返回。要在玩家点击时调用。 |
| `setSeatModel(seatId, modelId)`、`listModels(seatId)` | 直接指定模型、列出可用的模型。`null` 是跟随主对话。 |
| `randomizeSeatModels()`、`clearSeatModels()` | 全部随机、全部改回跟随。 |

`createRosterCore(config)` 是没有画面的版本。另外导出 `groupModels`、`rosterView`、`modelMenuView`、`rosterLocale`、`rosterCopy`、`ROSTER_TEXT`，自己画座位表时才会用到。

## 错误处理

设置不对时立刻抛出 `TypeError`，消息以 `ai-player-roster:` 开头：

| 消息 | 原因与处理 |
|---|---|
| `slots must list at least one seat`、`slot N needs a unique seatId` | 没有座位、代号重复，或代号用了英文字母、数字、`_`、`-` 以外的字符。 |
| `need 1 <= minPlayers <= maxPlayers <= number of slots` | 人数范围不对。 |
| `personas need id and label` | 风格少了代号或名称。 |
| `mount needs an element` | 传进去的元素不存在。 |

加减座位失败时返回 `false`。跟模型有关的操作不抛错，返回 `{ ok: false, error }`：

| `error` | 原因与处理 |
|---|---|
| `INVALID_ARGS` | 这一席不是 AI、没有 `contextId`，或已经 `unmount()`。 |
| `NOT_SUPPORTED` | 平台不能给个别 AI 换模型。 |
| `NO_MODELS` | 没有可用的模型。 |
| `MODEL_UNSUPPORTED` | 这个模型不能用，座位上会显示提示。 |

`pickModel()` 返回 `cancelled: true` 是玩家自己关掉菜单。

## 限制与常见问题

**AI 的模型一直显示“读取中”？**
要调用 `syncFromHost()`。加入新的 AI 之后也要再调用一次，示例里的写法会自动处理。不要每次 `onChange` 都调用，会无限循环。

**游戏开始后还能换模型吗？**
可以，但不要先 `unmount()`。把座位列表藏起来，之后再调用 `pickModel(seatId)`。

**移除一位 AI 后，其他 AI 的名字变了？**
名字是按顺序编号的。要记住是哪一位，请用 `seatId`。

**观战会怎么安排？**
玩家那一席换成 AI，没有 `contextId` 就变空席，再补到至少两位 AI；`minPlayers` 更多时，补到那个人数。关掉观战后，补进来的 AI 会留着。
