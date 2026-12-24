# 逐句对话框

把一段 AI 回复拆成一句一句，画成视觉小说那种对话框：有名牌、表情标签、前面几句，以及上一句、下一句和自动阅读按钮。玩家点一下补完当前这句，再点一下看下一句。

它只管对话框。背景、立绘、选项和音效由你的卡片决定，也不会帮你记住读到哪里。

**什么时候用**：回复比较长，想让玩家一句一句读的剧情卡。要换背景和立绘，搭配 `community/adv-kit`。如果玩家习惯一次看完整段文字，就不需要它。

![用 beat-pager 逐句显示对话，画面上有名牌、表情与翻页按钮](media/cover.webp)

*用 beat-pager 逐句显示对话，画面上有名牌、表情与翻页按钮*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/beat-pager --dir my-game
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
hearthroom component add community/beat-pager --dir my-game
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
  const { createBeatPager } = await use('beat-pager');
  const pager = createBeatPager({
    sdk,
    parser: {
      speakers: ['小春'],
      expressions: ['normal', 'smile'],
      expressionAliases: { '微笑': 'smile' },
    },
    onEnd: () => console.log('last line'),
  });

  sdk.stage.open('content');
  pager.mount(sdk.stage.el());

  pager.setPage('demo', [
    '雨还在下。',
    '小春（微笑）：「你来了。」',
    '她把一杯热茶推到你面前。',
  ].join('\n'));
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。想让它自动接收 AI 回复，把最后的 `pager.setPage(...)` 换成 `pager.bindSdk(sdk)`。

AI 照下面的写法回复，组件才认得出是谁在说话。请把写法粘贴进 `my-game/definition.md`：

| 写法 | 显示成 |
|---|---|
| `小春（微笑）：「你来了。」`、`小春：「你来了。」` | 小春的台词，微笑变成表情标签 |
| `【第1天・茶馆・20:00】` | 场景标题，不单独成一句，数据挂在下一句的 `beat.pre` |
| `【系统】…` | 系统消息 |
| 其他文字 | 旁白 |

回复里从 `[status]` 或 `[choices]` 开始的内容不会显示。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：对话框先打出“雨还在下。”，下方是 1 / 3。打完后点一下，出现小春的名牌、“微笑”标签和台词。

## API

### `createBeatPager(options)`

所有选项都可以不填。

| 选项 | 默认 | 说明 |
|---|---|---|
| `sdk` | 无 | 用来读玩家的语言。接收回复仍要调用 `bindSdk(sdk)`。 |
| `locale` | 玩家的语言 | 界面语言。`sdk` 和 `locale` 都没给时是繁体中文。 |
| `parser` | `{}` | 要识别哪些人物与表情，见下表。 |
| `speakerColors` | `{}` | 名牌颜色，例如 `{ '小春': '#e88' }`。 |
| `showExpressionTag` | `true` | 要不要显示表情标签。 |
| `backlogLines` | `2` | 上方保留前面几句，0 为不显示。 |
| `charsPerSecond` | `72` | 每秒打出几个字。 |
| `autoPlayDelayMs` | `1400` | 自动阅读时每句停多久。 |
| `streamBuffer` | `1` | 回复还在生成时，先保留最后几句不显示。 |
| `keyboard` | `true` | 空格键、Enter、→ 往前，← 往回。 |
| `reducedMotion` | `'auto'` | 系统打开“减少动态效果”时不播打字效果。 |
| `copy` | `{}` | 改按钮文字：`prev`、`next`、`finish`、`autoOn`、`autoOff` 等。 |
| `onBeat(beat, meta)` | 无 | 每换一句时调用，用来换立绘或音效。`meta.isHistory` 为 `true` 表示是旧回复。 |
| `onEnd(meta)` | 无 | 最后一句显示完，玩家再点一次时调用，适合在这时打开选项。 |
| `onFinish(beat, meta)`、`onTypeTick(visible, full, beat)`、`onStateChange(state)` | 无 | 一句打完、每打出几个字、状态改变时调用。 |

`parser` 常用的字段：

| 字段 | 说明 |
|---|---|
| `speakers` | 人物名单。填了比较不会把旁白误认成台词。 |
| `speakerAliases` | 别名，例如 `{ '小春姐': '小春' }`。 |
| `expressions`、`expressionAliases` | 你有的表情，以及 AI 可能写的说法。名单外的用 `defaultExpression`（默认 `'normal'`）。 |
| `sceneKeys` | 地点名称对应到场景代号，交给 `adv-kit` 用。 |
| `maxLineLength` | 旁白太长时，大约每几个字分一段，默认 110。 |

`createBeatPager` 返回的对象：

| 成员 | 说明 |
|---|---|
| `mount(container)` | 画出对话框，返回移除用的函数。 |
| `bindSdk(sdk, options?)` | 开始接收 AI 回复，返回停止接收的函数。 |
| `setPage(key, text, { complete, startAt, history })` | 自己放一段文字。`key` 换了才会从头开始。 |
| `next()`、`prev()`、`goTo(index)`、`skipToEnd()` | 翻页。 |
| `finishTyping()`、`setAutoPlay(on)`、`toggleAutoPlay()` | 立刻补完、自动阅读。 |
| `getState()`、`getBeats()` | 当前读到哪里、全部的句子。 |
| `reset()`、`dispose()` | 清空、停用。 |

### 其他函数

| 函数 | 说明 |
|---|---|
| `parseBeatScript(text, options?)` | 只拆句子不画画面，返回 `{ beats, tail, sceneHint }`。选项与 `parser` 相同。 |
| `toAdvKitStep(beat)` | 把一句转成 `adv-kit` 场景导演要的格式，只带场景标题与场景代号。 |
| `createBeatPagerCore(options)` | 没有画面的版本，想自己画对话框时用。 |

## 错误处理

这个组件没有自己的错误代码。看不懂的文字会当成旁白，不会中断。

| 情况 | 处理 |
|---|---|
| `mount()` 抛出 `TypeError` | 传进去的元素不存在。先确认容器已经在页面上。 |
| 台词变成旁白 | 台词要有引号。名字含空格或 `-` 时认不出来，请改用没有空格的名字。 |
| `onBeat` 里抛出的错误 | 会直接往外抛，请自己用 `try` 接住。 |

## 限制与常见问题

**回复还在生成时，为什么画面慢一句？**
最后一句可能还没写完，所以先保留，等下一句出现或回复结束才显示。把 `streamBuffer` 设成 0 可以少等一句。

**重新打开页面时会发生什么？**
平台会重新发送旧消息，`onBeat` 会对每条旧回复的第一句各调用一次。播音效或换景之前，先看 `meta.isHistory`。

**离开时要做什么？**
调用 `mount` 和 `bindSdk` 返回的两个函数，再调用 `dispose()`。
