# 对话分拍阅读器

`community/beat-pager` 把 AI 流式回复自动拆成一拍一拍的对话框和说话人表情，玩家点一下补完当拍、再点一下推进，并支持翻回前拍和自动阅读；回复还在流式输出时只会在末尾追加新拍，不会把玩家拉回第一句。

所有解析文本一律使用纯文本（`textContent`）渲染，不执行任何 HTML；配色跟随对话页深浅主题，内置五种语言（繁、简、英、日、韩）。

**什么时候用**：适合视觉小说（ADV）、剧情向文字冒险和双面混合卡，把长段 AI 回复变成好读的逐拍对话框，并输出标准事件接给 `community/adv-kit` 切换背景和立绘。如果卡片保持普通聊天气泡、不需要分拍推进，就不必安装这个组件。

![使用 community/beat-pager 呈现的分拍对话框与前文回顾](media/preview.webp)

*使用 `community/beat-pager` 呈现的分拍对话框，显示前文回顾、说话人名牌与表情标签*

## 安装

```sh
hearthroom component add community/beat-pager --dir my-card
hearthroom media manifest my-card
```

跑完第二行后，在素材清单里给 `dist/index.mjs` 取一个短键名（例如 `beat-pager`）。

## 最小示例

```js
const { createBeatPager, toAdvKitStep } = await import(url('beat-pager'));

const pager = createBeatPager({
  sdk,
  parser: {
    speakers: ['琴里', '十香'],
    expressions: ['normal', 'smile', 'surprised'],
    expressionAliases: { 得意: 'smile', 惊讶: 'surprised' },
    sceneKeys: { 星港茶馆: 'teahouse' },
  },
  onBeat: (beat, meta) => {
    // 搭配 community/adv-kit 时，直接交给场景导演换景和立绘：
    // director.step(toAdvKitStep(beat), () => drawSprite(beat.speaker, beat.expr));
  },
  onEnd: () => {
    choicesPanel.hidden = false;
  },
});

const unmount = pager.mount(document.querySelector('#dialogue-slot'));
const unbind = pager.bindSdk(sdk);

// 离开时清理：
// unbind(); unmount(); pager.dispose();
```

## API

### `createBeatPager(options)`

创建对话分拍阅读器并返回冻结控制对象。

| 参数 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `sdk` | 否 | `null` | 用于自动检测玩家语系 |
| `locale`、`copy` | 否 | 自动检测 | 指定语系或覆盖 `BEAT_TEXT` 内的任意界面文案 |
| `parser` | 否 | `{}` | 传给 `parseBeatScript` 的解析配置（`speakers`、`speakerAliases`、`expressions`、`expressionAliases`、`defaultExpression`、`sceneKeys`、`maxLineLength`） |
| `speakerColors` | 否 | `{}` | 说话人名牌的颜色对照表 |
| `backlogLines` | 否 | `2` | 当前拍上方显示的淡出前文拍数（设为 `0` 即纯单框模式） |
| `charsPerSecond` | 否 | `36` | 打字机每秒显示字数（开启减少动态时直接显示全文） |
| `autoPlayDelayMs` | 否 | `1400` | 自动阅读模式下每拍播完后的停顿毫秒数 |
| `reducedMotion` | 否 | `'auto'` | `'auto'` 跟随系统 `prefers-reduced-motion`，也可手动指定布尔值 |
| `onBeat(beat, meta)` | 否 | — | 切换至新拍时调用；历史回访或往回翻时 `meta.animate` 为 `false` |
| `onEnd(meta)` | 否 | — | 读完完整回复的最后一拍时调用 |

### 控制方法与纯函数导出

| 成员 | 说明 |
|---|---|
| `mount(container)` | 在 `container` 内绘制对话框和控制栏，并返回移除函数 |
| `bindSdk(sdk, options?)` | 自动接上 `message:stream`、`message:done` 和 `conversation:switch` 重置 |
| `setPage(key, text, { complete?, startAt?, history? })` | 喂入流式或完整回复；相同 `key` 只追加尾拍不重置位置；`history: true` 直接完整显示不播动画 |
| `next()` / `advance()` | 打字中先补完当拍；已显示全文时进下一拍，到尾拍则标记结束 |
| `prev()` / `goTo(index)` / `skipToEnd()` | 退回上一拍、直跳指定拍、或跳到最后一拍（均不重播动画） |
| `setAutoPlay(enabled)` / `toggleAutoPlay()` | 开启或关闭自动阅读 |
| `finishTyping()` / `reset()` / `dispose()` | 立刻补完当拍、清空状态、或清理全部计时器 |
| `parseBeatScript`、`stripBody`、`normalizePunct`、`splitSpeechBody`、`splitLongProse`、`parseSceneHeader`、`toAdvKitStep`、`createBeatPagerCore` | 容错解析器与无界面核心状态机 |

## 常见问题

**流式更新时会不会把阅读位置重置回第一拍？**
不会。只要传入相同的消息 `key`，阅读器只会把新写完的拍追加在末尾，保留玩家当前停住的拍数；正在打字的最后半行也会暂缓到换行或流式完成才出现。

**模型写出未登录的龙套角色、全角半角混杂，或在收引号后直接接旁白会坏掉吗？**
不会。未登录角色只要带表情或冒号仍会正常拆出台词和名牌（`knownSpeaker: false`）；中日文相邻的半角标点和未知说话人 `???` 会自动统一；收引号后的旁白会自动拆成下一拍，也不会把“她没有说‘名字’”误判成有人说话。
