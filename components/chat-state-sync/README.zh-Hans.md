# 聊天状态同步

玩家回溯、重新生成、开分支或换对话时，让卡片里的数值跟着回到正确的状态。你先给每个字段指定由谁负责：体力、道具这类由程序改，心情、地点这类由 AI 的回复决定，两边不会互相覆盖。

它只管数据，没有画面，也不会调用 AI。

**什么时候用**：在聊天里记录数值、又希望回溯时数值跟着退回去的卡。全页游戏已经用 `official/game-core` 存档的，不需要它。要现成的角色面板，搭配 `community/rpg-sheet-kit`。

![用 chat-state-sync 同步的数值：左边是对话，右边是程序与 AI 各自负责的字段](media/cover.webp)

*用 chat-state-sync 同步的数值：左边是对话，右边是程序与 AI 各自负责的字段*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/chat-state-sync --dir my-game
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
hearthroom component add community/chat-state-sync --dir my-game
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
export async function start({ sdk, use }) {
  const { createChatStateSync } = await use('chat-state-sync');
  const sync = createChatStateSync({
    sdk,
    schema: {
      hp: { owner: 'code', initial: 20, min: 0, max: 20 },
      mood: { owner: 'model', initial: '平静', aliases: ['心情'] },
    },
    onWarn: (info) => console.warn(info.code),
  });

  sdk.stage.open('content');
  const root = sdk.stage.el();
  root.innerHTML = '<p></p><button style="min-height:44px">受伤 −4</button>';
  const [view, button] = root.children;

  const render = () => {
    const { hp, mood } = sync.getState();
    const { status } = sync.getMeta();
    view.textContent = `体力 ${hp} · 心情 ${mood} · ${status}`;
    button.disabled = status !== 'ready';
  };
  sync.onChange(render);
  button.onclick = () => sync.applyOps([{ op: 'add', path: 'hp', delta: -4 }]);

  await sync.start();
  render();
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。AI 回复里有这一段时，心情会改变，体力不会，因为体力由程序负责：

```
[status]
心情：开心
hp: 1
[/status]
```

请在 `my-game/definition.md` 告诉 AI，每次回复都附上这个区块。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：一行字：体力、心情，以及 `ready`。按“受伤 −4”，体力变成 16；在正式的对话里回溯，体力会跟着退回去。

## API

### `createChatStateSync(options)`

| 选项 | 默认 | 说明 |
|---|---|---|
| `sdk` | 无 | 没给就不会同步，也不会存档。 |
| `schema` | 必填 | 每个字段的设置，见下表。 |
| `onWarn(info)` | 无 | 发生问题时调用，看 `info.code`。 |
| `adapter` | 无 | 接上角色面板，用 `createRpgSheetAdapter()` 创建。 |
| `opHandlers` | `{}` | 自定义的操作：`(draft, op) => { … }`。 |
| `statusBlock` | `'status'` | 回复里区块的名称，`false` 是不读。 |
| `modelSourcePriority` | `'state-first'` | 卡片变量和区块都有值时先用谁，另一个是 `'status-first'`。 |
| `extractModelState(item, current)` | 无 | 用自己的方式从回复读出数值。 |
| `saveKey` | `'chat_state_sync'` | 存档用的名称。 |
| `maxBytes` | `58000` | 存档大小上限，最多 65000。 |
| `keepRecent`、`milestoneEvery`、`maxMilestones` | `12`、`10`、`6` | 每段对话保留最近几个存档点，以及更早的每隔几条留一个、最多几个。 |
| `debounceMs` | `300` | 改变后多久写入存档。 |
| `pushCodeToState` | `true` | 要不要把标了 `syncToState` 的字段写回卡片变量。 |

`schema` 每个字段：

| 属性 | 说明 |
|---|---|
| `owner` | 必填。`'code'` 由程序改，`'model'` 由 AI 回复决定。 |
| `initial` | 初始值。 |
| `min`、`max` | 数值范围，超出会自动收回范围内。 |
| `aliases` | 其他写法，例如 `['心情']`。 |
| `private` | 不放进 `getPublicState()`。 |
| `syncToState` | 同步写回卡片变量，让 AI 也看得到。 |
| `validate(value)` | 自己检查，返回 `true` 才接受。 |

| 成员 | 说明 |
|---|---|
| `await start()` | 开始同步。 |
| `getState()`、`getCodeState()`、`getModelState()`、`getPublicState()` | 读取当前的值。 |
| `applyOps(ops, options?)` | 由程序改数值，见下。 |
| `applyCodePatch(patch)` | 直接指定几个字段的新值。 |
| `ingestModelState(input)` | 暂时应用 AI 给的值，下一次同步会重新计算。 |
| `getMeta()` | 状态信息。`status` 是 `'ready'` 才能放心改数值。 |
| `onChange(fn)` | 值改变时调用，`fn` 收到 `{ state, meta, transition, … }`，返回取消用的函数。 |
| `await syncNow()`、`checkpoint()`、`await flush()` | 立刻同步、留一个存档点、立刻写入存档。 |
| `dispose()` | 停用，不会先存档。 |

### 改数值

`applyOps` 收到一组操作：

| 操作 | 说明 |
|---|---|
| `{ op: 'set', path, value }` | 设成某个值。 |
| `{ op: 'add', path, delta }` | 加减。 |
| `{ op: 'push', path, value, unique }`、`{ op: 'remove', path, value }` | 向列表加入、从列表移除。 |
| `{ op: 'merge', path, value }`、`{ op: 'delete', path }` | 合并对象、删除。 |

默认只要有一条不合格，整组都不应用；`{ atomic: false }` 改成只跳过不合格的。给 `idempotencyKey`，同一组操作就不会重复应用。返回 `{ ok, applied, rejected, state }`。

### 接上角色面板

```js
const adapter = createRpgSheetAdapter(sheet, { field: 'sheet' });
const sync = createChatStateSync({
  sdk,
  adapter,
  schema: { sheet: { owner: 'code' } },
});
```

`sheet` 是 `rpg-sheet-kit` 的 `createRpgSheet()` 创建的。接上之后，`applyOps` 也接受 `item.add`、`stat.adjust` 这些操作。

其他导出：`defineOwnership`、`applyStateOps`、`readHistorySnapshot`、`createSnapshotStore`、`parseStatusBlock(text, blockName?)`、`extractVariablesData`、`unwrapMvuValue`，以及计算标识符用的小函数。

## 错误处理

`schema` 写错时，创建时会抛出 `TypeError`：

| 消息 | 原因与处理 |
|---|---|
| `Field "…" must declare owner as "code" or "model"` | 字段没写 `owner`。 |
| `Invalid or forbidden schema field key: …` | 名称不能用，例如 `rules`、`truth`、`solution`、`preset`。换一个名字。 |
| `Alias "…" collides across fields` | 两个字段用了同样的别名。 |

操作失败不抛错，原因在 `rejected[].reason`：`undeclared`（没有这个字段）、`owned_by_model`（这个字段由 AI 负责）、`invalid_value`、`validation_failed`、`unknown_op`。

`onWarn` 常见的 `code`：

| `code` | 原因与处理 |
|---|---|
| `OWNERSHIP_VIOLATION` | AI 想改程序负责的字段，或反过来。已经拦下，字段名在 `info.violations`。 |
| `SNAPSHOT_TOO_LARGE` | 数据太大存不下，减少字段内容。 |
| `HOST_DENIED` | 平台不允许存档，例如玩家没登录。 |
| `HISTORY_INVALID`、`HISTORY_LIMIT` | 读不到完整的对话记录，这次没有同步。 |

## 限制与常见问题

**刚打开页面就改数值，为什么又变回去？**
对话记录还没读完。等 `getMeta().status` 是 `'ready'`，示例里的按钮就是这样做的。

**退到很早以前，数值不对？**
每段对话只保留最近 12 个存档点，加上更早的几个。退得更远时会用更早的存档点，再早就是初始值。需要更准确时调高 `keepRecent`，但存档会变大。

**关掉画面前要做什么？**
先 `await sync.flush()`，再 `dispose()`，刚改的数值才不会遗失。

**`min` 和 `max` 什么时候有效？**
用 `set`、`add` 或 `applyCodePatch` 改整个字段时，以及 AI 给的值。`push`、`merge` 和字段内层的值不会检查。

**心情写成“开心，有点累”，为什么变成别的？**
逗号和顿号会被当成列表。请 AI 只写一个词，或用 `extractModelState` 自己读。
