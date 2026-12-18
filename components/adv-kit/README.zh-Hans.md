# 视觉小说剧情套件

这个组件（`community/adv-kit`）提供视觉小说与剧情卡围绕 AI 文字所需的常用零件：换场景时的淡入淡出和黑幕转场（附地点 / 天数标题卡）、角色立绘自动眨眼和说话动嘴、跟场景切换的背景音乐、只在玩家真的看过那一页后才记录的图鉴，以及回溯、分支、多槽位存档和阅读位置记忆。

剧情解析器、图片素材、对话文字和画面绘制都由你的卡片自己掌控；这套工具帮你管好转场节奏、步骤顺序、防重复计算，以及避免过时状态覆盖。

**什么时候用**：适合把 AI 回复解析成场景、对话行和时间地点标头，逐页搭配背景与立绘呈现的剧情卡，特别是需要回溯、多槽位存档或图鉴解锁的作品。要做有代码规则、分数或 AI 走棋的游戏，改用 `official/game-core`；要用 2D 或 3D 画布引擎，改用 `official/engine-phaser` 或 `official/engine-three`。

![由 community/adv-kit 驱动的场景标题卡、角色立绘与回溯存档栏](media/preview.webp)

*由 `community/adv-kit` 驱动的场景标题卡、角色立绘与回溯存档栏*

## 安装

```sh
hearthroom component add community/adv-kit --dir my-game
hearthroom media manifest my-game
```

这个组件不依赖 `official/game-core`，所有模块已打包成单个 `dist/index.mjs`。跑完第二行后，在素材清单里给 `dist/index.mjs` 起个短键名（例如 `adv-kit`），方便在代码里引用。

## 最小示例

```js
const { createSceneTable, createSceneDirector, createMusicBinding, createRewindHost, createGallery } =
  await import(url('adv-kit'));

const table = createSceneTable({
  backgrounds: { 'cafe@day': url('bg-cafe-day'), 'cafe@night': url('bg-cafe-night'), park: url('bg-park') },
  places: ['cafe', 'park'],
});
const music = createMusicBinding({ scenes: { cafe: 'calm', park: 'bright' } });
music.connect(() => myPlayerAdapter);          // 卡片自写的 { unlock(), music(scene, mix), stop() }

const director = createSceneDirector({
  table,
  later: (fn, ms) => setTimeout(fn, ms), cancelLater: clearTimeout,
  paint: (file, ms) => crossfadeBackground(file, ms),
  veil: (on, ms) => setBlackout(on, ms),
  card: (text) => showCaption(text),
  hook: (name, detail) => { if (name === 'scene') music.scene(detail); },
});
// 针对解析后的每一页剧情调用：
director.step({ pre: [{ t: 'head', head: { day: 1, place: 'Cafe', time: '20:00' } }, { t: 'scene', key: 'cafe' }], b: beat },
  () => renderDialogue(beat));

// 图鉴：只在该页完成显示后记录玩家真的看过的图片
const { host, producer } = createRewindHost({ on: (name, cb) => sdk.on(name, cb), isAllowed: (id, actor) => id === 'cg-1' && actor === 'mio' });
const gallery = createGallery(store, [{ id: 'cg-1', actor: 'mio' }], { key: 'gallery' });  // store: { get(key, fallback), set(key, value) }
host.on('performed', (e) => gallery.recordPerformed(e, host.getContext()));
```

## API

所有构造函数在缺少必填参数时都会抛出 `TypeError`。

### 场景与转场

| 导出 | 说明与重点参数 |
|---|---|
| `createSceneTable(spec)` | 创建地点和时段（如 `place@time`、`place`）对应的背景表。必填 `backgrounds`、`places`；选填 `specials`、`alternates`、`timeWords`、`hourOf`（默认 `clockHour`）、`skipOf`、`moodOf` |
| `createSceneDirector(options)` | 编排换景动画（首景直切、换背景 600 ms 淡入淡出、换地点黑幕 500/300/500 ms、换日或跳时黑幕 800/1000/800 ms，开启减少动态或快进时自动缩短）并触发音乐和标题卡。必填 `table`、`later`、`cancelLater`、`paint`、`veil`、`card`；选填 `load`、`apply`、`cardText`、`hook`、`reduced`、`fast`、`hidden`、`durations`、`fallbackFile` |
| `createCoverTransition(options)` | 唯一会创建 DOM 的转场零件：加入带右下角“跳过”按钮的全页遮罩（支持点击、Enter、Space、Esc 跳过）。必填 `root`、`label`；选填 `prefix`、`coverMs`、`revealMs`、`instant`、`media` |
| `transitionCss(config?)` | 生成 `createCoverTransition` 搭配使用的 CSS 字符串 |
| `DURATIONS`、`clockHour(text)` | 默认转场时间常量，以及从文字提取 `HH:MM` 小时数的默认函数 |

### 立绘与场景配乐

| 导出 | 说明与重点参数 |
|---|---|
| `createSpriteDiff(env?)` | 在卡片的立绘 `<img>` 后叠加眨眼和说话差分图（默认每 2.5–5.5 秒眨眼 110 ms、说话每 115 ms 切换嘴型）。返回 `{ bind, unbind, talk, dispose, frame }` |
| `createMusicBinding(options)` | 把场景变化转成配乐切换，支持临时插播（`overlay`）和首次点击 / 按键解锁音效。必填 `scenes`；通过 `connect(load)` 接上卡片提供的 `{ unlock(), music(scene, mix), stop?() }` |

### 图鉴、切换与回溯存档

| 导出 | 说明与重点参数 |
|---|---|
| `createGallery(store, allowedEntries, options)` | 记录玩家看过的 CG 或事件（上限 64 项、8192 字节，ID 限小写字母数字和连字符），以 `status` 回报结果不抛异常；`store.set` 返回 Promise 时 `recordPerformed` 也会返回 Promise（失败为 `'write-error'`），已不在列表的 ID 读取时略过不计但仍保留在存档。搭配 `createRewindHost` 的 `performed` 事件使用 |
| `createSwitch(ports)` | 管理画面或面板切换（可接 `createCoverTransition`），并在输入法组字期间避开误触。必填 `has`、`load`、`commit`、`clear` |
| `createRewindHost(options)` | 追踪当前对话和回复，并在页面完成显示时发出 `performed` 事件。必填 `on`、`isAllowed`；选填 `archive`、`copySnapshot`、`snapshotModes`、`onError` |
| `startIdentitySeed({ archive?, producer, host })` | 当 `archive.list()` 恰有一条 `isCurrent` 时，自动填入初始对话 ID |
| `createViewSync(options)` | 计算并同步当前回复的稳定标识键（`reply-sha256:…` 或 `opening-sha256:…`） |
| `createArchiveSession(host, scope, ports?)` | 以两段式确认（`prepare` → `confirm`）执行存档槽的 `save`（标题上限 100 字）、`open`、`start`、`fork`、`rename`、`remove`，保证同步留在点击事件内 |
| `createHistoryReader(config)` | 分页读取对话历史（每次 200 条、上限 10 万条）并通过 `reduce` 还原进度，支持版本变动重试 |
| `logRows(list, parse, { decodeUser, unitOf? })`、`latestOf(list, parse, maxChars?)` | 把历史记录转成回顾列表（含分组标签）或存档摘要（日期、地点、时间、最后一句） |
| `createSlotMeta(store, options)` | 管理最多 20 个存档槽的摘要信息（地点 / 时间截断至 16 字、最后一句 40 字） |
| `createShardStore(options)` | 把长篇进度分片存进最多 6 个键（每片上限 60,000 字节，每轮留最新 8 回合与每 10 回合检查点），满载时先裁剪最久没玩的轮次 |
| `createReadPosition(options)`、`onLeave(doc, win, fn)` | 记住最近 20 条回复的阅读页数（静止 6 秒写入），以及在页面隐藏或离开时执行收尾 |

## 常见问题

**需要自己写剧本解析器吗？**
需要。这个组件不绑定特定文字格式，卡片要把 AI 回复解析成场景、时间地点标头和对话段落（beats），再交给 `createSceneDirector` 和 `logRows`。

**可以直接把 `official/adaptive-music` 传给 `createMusicBinding` 吗？**
需要先写一层小包装。`createMusicBinding` 预期播放器有 `{ unlock(), music(scene, mix), stop?() }` 方法，把音乐引擎对应到这几个方法即可。

**背景少了某个时段的图（例如只有白天、没有夜晚）会怎样？**
`createSceneDirector` 会自动回退：先找同一地点的其他时段，再找该地点的任意背景图，最后才退到 `fallbackFile`。遇到未知的场景键时，会维持上一个场景。

**玩家还在流式输出时看到的图片，会被重复或提前记进图鉴吗？**
不会。`createGallery` 只在该页完成显示，且对话、世代和回复 ID 都吻合、又符合该角色允许列表时才记录一次。

**图鉴、历史扫描或分片存档出错时会中断游戏吗？**
不会。`createGallery` 和 `createHistoryReader.refresh()` 都不会抛出异常，而是返回状态供卡片处理；`createShardStore` 遇到容量上限会自动缩减每片上限（最低 20,000 字节）并重试，遇到频率限制会于 5 秒后重试，并通过 `onWarn` 提醒一次。

**存档、读档、开新档或分叉之后，画面会怎样？**
这四个动作都会把玩家切换到另一段对话：`save` 把当前这段以标题存起来，再在副本里接着玩。`confirm` 返回 `status: 'ok'`，或返回 `status: 'stale'` 加 `settled: 'resolved'`，两种都算成功；拿到哪一种，看平台的返回和切换事件谁先到，两种的 `value` 都是平台的返回值。切换之后，原来的存档会话仍属于上一段对话，之后每次调用都返回 `stale`，面板标记也已被清除。请在 `conversation:switch` 的处理里结束旧的会话；面板如果还开着，就重新设置面板标记，再创建新的 `createArchiveSession`。平台每次切换也会关闭卡片舞台并发出 `stage:close`，请在同一个处理里再调用一次 `sdk.stage.open()`。存档动作一次只能进行一个，其余会收到 `BUSY`，而被 `BUSY` 拦下的调用也计入每分钟 10 次。
