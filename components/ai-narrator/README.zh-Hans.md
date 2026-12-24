# AI 实时旁白

让 AI 给游戏配旁白：你决定哪些事件值得讲，组件在事件发生时请 AI 说一句，边生成边显示在字幕条上，也能在结束时写战报。间隔时间和每局次数都有上限，不会一直扣积分。

它只说话，不会改变游戏状态，也不会影响重播。

**什么时候用**：用 `official/game-core` 做的游戏，想要点评、吐槽或结算战报。要让 AI 评分或判断对错，用 `community/ai-judge`。要显示“AI 思考中”，用 `community/game-turn-ux`。

![用 ai-narrator 在游戏画面下方显示 AI 旁白字幕](media/cover.webp)

*用 ai-narrator 在游戏画面下方显示 AI 旁白字幕*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/ai-narrator --dir my-game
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
hearthroom component add community/ai-narrator --dir my-game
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

**再新建两个文件，设置负责旁白的 AI。**

`my-game/contexts/caster.json`：

```json
{ "id": "caster", "name": "旁白", "preset": "contexts/caster.preset.json", "history": "none", "voice": "narrative", "stream": true }
```

`my-game/contexts/caster.preset.json`，第一段 `content` 是给 AI 的指示：

```json
{
  "schemaVersion": "hearthroom.st-preset.v1",
  "st": {
    "prompts": [
      { "identifier": "main", "role": "system", "content": "你是擂台赛评。用一句话点评刚刚发生的事，不要编造数字。" },
      { "identifier": "chatHistory", "marker": true },
      { "identifier": "input", "role": "user", "content": "{{lastUserMessage}}" }
    ],
    "prompt_order": [{ "character_id": 0, "order": [
      { "identifier": "main", "enabled": true },
      { "identifier": "chatHistory", "enabled": true },
      { "identifier": "input", "enabled": true }
    ] }]
  },
  "selection": { "profileId": 0 }
}
```

这两个文件也可以用 `community/context-kit` 生成。

**3. 新建 `my-game/assets/game/main.mjs`，粘贴这段代码。**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createAiNarrator, mountNarratorBar } = await use('ai-narrator');

  const game = createGame({
    id: 'narrator-demo',
    saveVersion: 1,
    initial: () => ({ bossHp: 100 }),
    commands: {
      strike: {
        description: 'Hit the boss',
        schema: { type: 'object', additionalProperties: false },
        validate: (state) => (state.bossHp > 0 ? null : 'The boss is down'),
        apply(state) {
          state.bossHp -= 25;
          return [{ type: state.bossHp > 0 ? 'boss:hit' : 'boss:down' }];
        },
      },
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<button style="min-height:44px"></button><div></div>';
  const [button, slot] = root.children;

  let bar;
  const narrator = createAiNarrator({
    game,
    context: 'caster',
    project: (state) => ({ bossHp: state.bossHp }),
    scoreEvent: (event) => (event.type === 'boss:down' ? 100 : 70),
    localFallback: () => '漂亮的一击！',
    onLine: (line) => bar.setLine(line),
  });
  bar = mountNarratorBar({ container: slot, narrator, locale: sdk.user.get().locale });

  const render = () => { button.textContent = `攻击 ${game.state.bossHp}`; };
  game.on('state:change', render);
  button.onclick = () => {
    if (game.dispatch('strike', {}).ok) game.save.checkpoint();
  };
  render();
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：一个“攻击”按钮和一条字幕。按下去，体力减少，字幕出现一句旁白。本机预览用的是假回复，正式卡片才会调用 AI。

## API

### `createAiNarrator(options)`

| 选项 | 默认 | 说明 |
|---|---|---|
| `game` | 必填 | `createGame` 创建的游戏。 |
| `context` | 必填 | `contexts/` 里旁白 AI 的代号。 |
| `project(state, events)` | 必填 | 返回要给 AI 看的数据，只放玩家也看得到的内容。 |
| `scoreEvent(event, state)` | 必填 | 给事件打分，达到 `threshold` 才会讲。 |
| `threshold` | `60` | 0 到 100。 |
| `cooldownMs` | `12000` | 两次旁白至少隔多少毫秒。 |
| `cooldownTurns` | `2` | 两次旁白至少隔几回合。 |
| `maxCallsPerMatch` | `12` | 每局最多调用几次 AI。 |
| `overlapPolicy` | `'drop'` | 上一句还在播时，`'drop'` 跳过新的，`'abortPrevious'` 改播新的。 |
| `localFallback(event, state, reason)` | 无 | AI 无法使用时改显示的文字，不花积分。 |
| `onLine(line)` | 无 | 有新文字时调用。`line.text` 是当前为止的整句，不是新增的部分。 |
| `enabled`、`maxLineChars` | `true`、`360` | 一开始要不要开、一句最多几个字。 |

| 成员 | 说明 |
|---|---|
| `await trigger(reason, extraVars?, options?)` | 主动说一句，例如结算时的战报。返回 `{ spoke, source, text, skippedReason }`。 |
| `setEnabled(on)`、`enabled` | 开关 AI 旁白。 |
| `resetMatchQuota()` | 开新局时调用，把次数归零。 |
| `await abort()` | 停掉正在讲的这句。 |
| `getStats()` | 用了几次、还剩几次、跳过几次。 |
| `destroy()` | 停止监听。 |

### `mountNarratorBar(options)`

画出字幕条和关闭旁白的按钮。`container` 必填；选填 `narrator`、`speaker`（名牌文字）、`locale`、`copy`、`onToggle(enabled)`。返回 `element`、`setLine(line)`、`setEnabled(on)`、`clear()`、`destroy()`。

`assertNarratorConfigSafe(config)` 检查设置有没有绑到工具、次数上限是否合理，适合放在测试里。

## 错误处理

设置不对时，`createAiNarrator` 会立刻抛出 `TypeError`，消息以 `ai-narrator:` 开头，并写明是哪个选项。

AI 没说话时，`trigger()` 的结果里有 `skippedReason`。改用 `localFallback` 的文字时，`spoke` 仍是 `true`：

| 值 | 原因 |
|---|---|
| `disabled` | 旁白已关闭。 |
| `quota_exhausted` | 这局的次数用完。 |
| `cooldown_ms`、`cooldown_turns` | 还在间隔时间内。`trigger()` 默认不管间隔，加上 `{ bypassCooldown: false }` 才会遇到。 |
| `busy`、`overlap_dropped` | 有 AI 回合在跑，或上一句还在播。 |
| `no_context_capability` | 平台目前不能用额外的 AI 调用。 |
| `aborted` | 被中止，或玩家开始了新回合。 |
| `error` | AI 没有正常回复。 |

旁白一直没出现，又没有错误消息时，先检查 `project` 返回的字段名称：`answer`、`secret`、`truth`、`definition`、`preset` 等名称不能用，自动旁白遇到这些名称会直接跳过，不显示错误。改用 `await narrator.trigger('test')` 就看得到错误。

## 限制与常见问题

**AI 会看到哪些数据？**
`project` 返回的内容，加上 `game-core` 的操作记录，里面有种子、指令名称和参数。要保密的东西不要放进指令参数。

**关掉旁白后，为什么还有字？**
`setEnabled(false)` 只停止调用 AI，`localFallback` 的字照样出现。不想要就不要提供 `localFallback`。

**字幕停在半句？**
旁白被中止时不会再更新字幕，调用 `bar.clear()` 清掉。

**结算战报没有出现？**
上一句还在播时会跳过。先 `await narrator.abort()`，再调用 `trigger('match_end')`。

**会挡住玩家操作吗？**
不会。玩家开始新的 AI 回合时，正在讲的旁白会停下来，这次仍计入次数。
