# 游戏规则与存档

游戏卡的规则与存档。你写好开局状态和每个动作的规则，它负责检查动作合不合法、更新状态、通知画面重画，并把进度存在这段对话里。玩家按按钮和 AI 走一步，走的是同一套规则，所以 AI 不能乱改分数。

它不画画面。画面用普通网页元素写，或搭配 `community/engine-phaser`（2D）、`community/engine-three`（3D）。

这个社区版和 `official/game-core` 在同一张卡只能留一个，其他组件搭配哪一个都可以（需要 `hearthroom` 0.13.43 以上）。

**什么时候用**：有分数、回合、胜负、存档，或要让 AI 按规则行动的卡片。只靠 AI 写文字推进、没有程序规则的卡片不需要。

![玩家和 AI 用同一套规则捡金币，重新打开页面后进度还在](media/cover.webp)

*玩家和 AI 用同一套规则捡金币，重新打开页面后进度还在*

## 安装

用 `hearthroom game init` 建的新卡已经自带官方版，不用另外安装。要换成社区版，直接安装就会取代官方版：

```sh
hearthroom component add community/game-core --dir my-game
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
hearthroom component remove official/game-core --dir my-game
hearthroom component add community/game-core --dir my-game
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

`contexts/starter.json` 和 `card.json` 里的 `collect` 工具是建卡时就有的。做自己的游戏时，工具名称要和动作名称一样。

**3. 新建 `my-game/assets/game/main.mjs`，粘贴这段代码。**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const game = createGame({
    id: 'token-demo',
    saveVersion: 1,
    initial: () => ({ tokens: 0 }),
    commands: {
      collect: {
        description: 'Collect one token',
        sources: ['player', 'model'],
        schema: { type: 'object', additionalProperties: false },
        validate: (state) => (state.tokens < 5 ? null : 'Round complete'),
        apply(state) {
          state.tokens += 1;
          return [{ type: 'token:collected' }];
        },
      },
    },
    steps: {
      aiCollect: { version: 1, channel: 'context', context: 'starter', tool: 'collect', vars: (state) => ({ tokens: state.tokens }) },
    },
  }, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<p id="count"></p><button id="me">捡一枚</button> <button id="ai">请 AI 捡一枚</button><p id="note"></p>';
  const $ = (id) => root.querySelector('#' + id);

  const draw = () => {
    $('count').textContent = game.state.tokens + ' / 5';
    $('me').disabled = $('ai').disabled = game.state.tokens >= 5;
  };
  game.on('state:change', draw);

  $('me').onclick = () => {
    const move = game.dispatch('collect', {});
    if (move.ok) game.save.checkpoint();
    $('note').textContent = move.ok ? '' : move.error;
  };
  $('ai').onclick = async () => {
    $('ai').disabled = true;
    try {
      const { rows } = await game.turn.run([{ step: 'aiCollect' }]);
      $('note').textContent = rows[0].status === 'applied' ? 'AI 捡了一枚' : 'AI 这一步没有完成';
    } catch (err) {
      $('note').textContent = 'AI 这一步没有完成 (' + err.code + ')';
    }
    draw();
  };

  if (!(await game.save.restore())) game.save.startNew();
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

**会看到什么**：“0 / 5”和两个按钮。按“捡一枚”数字加一；按“请 AI 捡一枚”，AI 也按同一条规则加一，下方出现“AI 捡了一枚”。到 5 之后两个按钮都停用。刷新后数字还在。预览里的 AI 是模拟的，不花积分。

## API

### `createGame(definition, sdk, options)`

`definition` 是游戏的规则：

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | 是 | 游戏代号。存档跟着它，发布后不要改。 |
| `saveVersion` | 是 | 存档版本，正整数。状态的格式改了就加一，并提供 `migrate`。 |
| `initial(seed)` | 是 | 返回开局状态。状态只能放可以转成 JSON 的东西。 |
| `commands` | 是 | 动作。每个动作有 `description`、`schema`（参数格式）、`sources`（谁能用：`player`、`model`、`system`）、选填的 `validate(state, args)`（返回字符串就是拒绝的原因），以及 `apply(state, args, ctx)`。 |
| `steps` | 否 | AI 回合的步骤：`version`、`channel`、`context`、`tool`、`vars(state, input)`，选填 `fallback`。 |
| `derive(state)`、`project(state)` | 否 | 算出不用存的值；决定哪些内容可以公开。 |

`apply` 直接修改收到的 `state`，并且一定要返回事件数组，没有事件就返回 `[]`。随机请用 `ctx.rng`，不要用 `Math.random()`，重播才会得到同样的结果。

`options`：`assetManifest` 是素材清单；`seed` 固定随机种子；`slots: true` 打开多格存档，`slots: { label, max }` 可以替存档取名、限制格数（1 到 10）。

### 游戏进行

| 成员 | 说明 |
|---|---|
| `game.state` | 当前的状态，只拿来读。 |
| `game.dispatch(name, args)` | 执行一个动作，返回 `{ ok, error }`。 |
| `game.on(event, fn)` | 监听事件，返回取消函数。`state:change` 在状态改变或读档后发出；动作返回的事件也用这个收。 |
| `game.locked` | 进度被锁住的原因，没锁是空值。 |
| `game.log()`、`game.replay(log)`、`hashState(state)` | 导出动作记录、重播、比对状态，找问题用。 |

### AI 回合

| 成员 | 说明 |
|---|---|
| `await game.turn.run([{ step, input }])` | 执行 1 到 16 个步骤，返回 `{ rows, charged }`。每一行的 `status` 是 `applied`（完成）、`fallback`（改用备用结果）、`failed`、`stopped` 或 `unknown`（结果还不确定）。 |
| `game.turn.stop()` | 停止正在跑的 AI，已生成的部分按用量扣积分。 |
| `game.turn.retryable()`、`game.turn.retry()` | 查看并重做失败的步骤，已完成的不会重做。 |
| `game.turn.pending()`、`game.turn.resume({ manual: true })` | 查看还没确定结果的步骤，并在玩家按下按钮时核对。 |

### 存档与素材

| 成员 | 说明 |
|---|---|
| `await game.save.restore()` | 读取这段对话的存档，读到返回 `true`。 |
| `game.save.startNew(seed?, { replace })` | 开新局。自己做的“开新局”按钮请传 `replace: true`，才会覆盖已有的存档。 |
| `await game.save.checkpoint()` | 存档，返回 `{ ok, reason }`。AI 回合会自己存；玩家自己的动作不会，要在过关、结束回合这类时机调用。 |
| `await game.save.restorable()` | 能不能从对话记录把游戏接回来：`true`、`false`，不确定时是 `null`。1.9.12 起才有。是 `true` 才显示还原按钮，按下时调用 `game.save.restore(undefined, { manual: true })`。 |
| `game.save.continueFromSave()` | 出现 `unsaved_progress` 时，改从存档接着玩。 |
| `game.slots.list()`、`saveAs(key?)`、`load(key)`、`startNew()`、`remove(key)`、`usage()` | 多格存档：列出、另存、加载、开新局、删除、用量。要打开 `slots`。 |
| `game.assets.url(key)`、`game.assets.preload(group)` | 获取素材网址、预先加载一组素材。 |

显示次日前先暂停操作，调用 `await game.save.checkpoint(undefined, { critical: true })`。只在 `ok` 时继续。失败时显示 `code`，重试同一份状态，别再发一次奖励。`SAVE_TIMEOUT` 表示八秒内未确认，写入仍可能完成。同一局等待中的普通无名存档可以合并，成功后用 `requestedRevision` 与 `savedRevision` 对照请求与实存版本。具名存档和付费记录分开保存。

存档格、多位 AI 的记忆与断线后的核对，细节在[开发说明](https://github.com/hearthroom/components-community/blob/main/components/game-core/AGENTS.md)（英文）。

## 错误处理

动作不合规则时不会抛错，`game.dispatch` 会返回 `{ ok: false, error }`：

| `error` | 原因与处理 |
|---|---|
| `Unknown command` | 动作名称写错，或没有写在 `commands`。 |
| `Command source is unavailable` | `sources` 没有列出这个来源，例如 AI 用的动作少了 `model`。 |
| `Command arguments do not match the schema` | 参数不符合 `schema`。 |
| 你在 `validate` 写的字符串 | 规则不允许，可以直接显示给玩家。 |
| `Command must return an array of typed events`、`Expected a JSON value` | `apply` 没有返回事件数组，或状态里放了不能转成 JSON 的东西。 |

`game.turn.run`、`retry` 失败时会抛错，用 `err.code` 判断。`err.sent === false` 表示这一步没有发给 AI。

| `err.code` | 原因与处理 |
|---|---|
| `BUSY` | 上一步还在跑。执行中先停用按钮。 |
| `not_ready` | 还没读档或开新局。先完成 `restore()` 或 `startNew()`。 |
| `invalid_plan` | 步骤名称不存在，或数量不在 1 到 16 之间。 |
| `capability_missing` | 这张卡或这段对话不能用 AI 或存档，看 `err.data.capability`。 |
| `save_unavailable`、`save_over_budget` | 存档读写不了，或这一局太大。后者请玩家删掉不要的存档。 |
| `conversation_changed` | 玩家换了对话，这一步作废。 |
| `newer_progress` | 1.9.12 起。另一个标签页有更新的进度，这一步没有发送。请玩家刷新。 |
| `unsaved_progress` | 存档之后的进度接不回来。让玩家按按钮调用 `game.save.continueFromSave()`。 |
| `slots_full`、`slot_busy`、`slot_unreadable` | 存档格满了、那一格还有结果没确定、那一格读不出来。 |

`game.locked` 有值时，请玩家刷新页面。不想自己做这些提示，可以装 `community/game-barrier` 和 `community/game-turn-ux`。

安装时出现 `conflicting sources for game-core`，表示 `hearthroom` 是 0.13.42 以前的版本。运行 `hearthroom upgrade` 后再装一次。卡片没有被改动，照常能用。

## 限制与常见问题

**刷新后，为什么少了几步，或回到开局？**
玩家的动作之后没有调用 `game.save.checkpoint()`。操作很频繁的游戏不要每次都存，停手约 2 秒存一次，一直在动就约 10 秒存一次，因为平台限制了每分钟的写入次数。另外，打开页面时要先 `await game.save.restore()`，返回 `false` 才开新局。

**同一份记录重播，结果为什么不一样？**
规则里用了 `Math.random()` 或现在时间。随机改用 `ctx.rng`，时间改由动作参数传入。

**隐藏信息会不会被 AI 看到？**
AI 只会看到 `vars` 返回的内容，不要把答案放进去。步骤的参数本身就是秘密时，再加上 `replay: 'none'`。

**换了游戏 `id`，旧存档会怎样？**
读不到，等于另一个游戏。只是改规则或状态格式，请保留 `id`，提高 `saveVersion` 并提供 `migrate`。

**存档不见了，还能从对话记录接回来吗？**
有机会。进度要能完整从 AI 回合的记录推算出来才行；最后一次 AI 回合之后才做的动作，以及设了 `replay: 'none'` 的步骤，不在记录里。

**多格存档可以存几格？**
每张卡 10 格，一格一局。`saveAs()` 存的是副本，之后的回合不会改到它；`load()` 会替换这段对话正在玩的那一局。
